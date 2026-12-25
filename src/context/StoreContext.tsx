import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import type {
  CashMovement,
  Customer,
  Order,
  Outlet,
  PaymentBreakdown,
  PaymentMethod,
  Product,
  Settings,
  Shift,
  StoreData,
  CartLine,
  SalesPaper,
  Supplier,
  SupplierBill,
  OrderStatus,
  GoodsReceipt,
  Expense,
  PurchaseOrder,
  PurchaseOrderStatus,
} from '../types/pos';
import { sendDigest } from '../lib/digest';
import { queueBill, saveBills } from '../lib/bills';
import { nextSeq, numberFormat, ruleOf, unusedNumber, usedNumbers } from '../lib/numbering';
import { createSeed, invoiceDate, OUTLETS, productPhoto, PRODUCTS, RETIRED_PRODUCT_IDS, STORE_VERSION } from '../data/seed';
import { cartTotals, summarizeShift } from '../lib/totals';
import type { ConversionSettings } from '../lib/conversions';
import { weightedCost } from '../lib/purchasing';
import { useAuth } from './AuthContext';
import { api, ApiError, currentUser, onSession } from '../lib/auth';
import {
  getBase,
  getMeta,
  getOutbox,
  joined,
  nextBatch,
  postSnapshot,
  postSync,
  queueEvent,
  requestReset,
  setBase,
  setMeta,
  setOutbox,
  setRunner,
  setStatus,
  syncEnabled,
  takeResetRequest,
  type SyncEvent,
  type SyncResponse,
} from '../lib/sync';

const STORAGE_KEY = 'deenleather.store.v5';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Money taken now (cash, card, bank, cheque) makes a bill paid; only store credit makes it a credit bill. */
export const statusForPayment = (paid: PaymentBreakdown): OrderStatus => {
  const settled = (paid.cash || 0) + (paid.card || 0) + (paid.bankTransfer || 0) + (paid.cheque || 0);
  if (settled > 0) return 'paid';
  if ((paid.credit || 0) > 0) return 'credit';
  return 'pending';
};

type Action =
  | { type: 'hydrate'; data: StoreData }
  | { type: 'addOrder'; order: Order }
  | { type: 'updateOrder'; order: Order }
  | { type: 'editOrder'; order: Order }
  | { type: 'deleteOrder'; orderId: string }
  | { type: 'updateOrderNote'; orderId: string; note: string }
  | {
      type: 'settleOrder';
      orderId: string;
      method: PaymentMethod;
      paid: PaymentBreakdown;
      tendered: number;
      cardType?: string;
      cardRef?: string;
      bankName?: string;
      bankRef?: string;
      chequeNo?: string;
      chequeDueDate?: string;
      note?: string;
    }
  | { type: 'openShift'; shift: Shift }
  | { type: 'cashMovement'; shiftId: string; movement: CashMovement }
  | { type: 'closeShift'; shiftId: string; countedCash: number; expectedCash: number; closedAt: string }
  | { type: 'upsertCustomer'; customer: Customer }
  | { type: 'customerPayment'; customerId: string; amount: number }
  | { type: 'upsertProduct'; product: Product }
  | { type: 'deleteProduct'; productId: string }
  | { type: 'stock'; productId: string; outletId: string; delta?: number; set?: number }
  | { type: 'transfer'; productId: string; from: string; to: string; qty: number }
  | { type: 'upsertSupplier'; supplier: Supplier }
  | { type: 'deleteSupplier'; supplierId: string }
  | { type: 'addSupplierBill'; bill: SupplierBill }
  | { type: 'supplierPayment'; supplierId: string; amount: number }
  | { type: 'upsertPurchaseOrder'; po: PurchaseOrder }
  | { type: 'deletePurchaseOrder'; poId: string }
  | { type: 'receiveGoods'; grn: GoodsReceipt }
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'conversionSettings'; conversions: ConversionSettings }
  | { type: 'addExpense'; expense: Expense }
  | { type: 'deleteExpense'; expenseId: string }
  | { type: 'bulkUpsertProducts'; products: Product[] }
  | { type: 'outlet'; outlet: Outlet }
  | { type: 'savePaper'; paper: SalesPaper }
  | { type: 'deletePaper'; paperId: string };

const reducer = (s: StoreData, a: Action): StoreData => {
  switch (a.type) {
    case 'hydrate':
      return a.data;

    case 'addOrder': {
      const order = { ...a.order, invoiceNo: unusedNumber(a.order.invoiceNo, usedNumbers(s, 'invoice')) };
      // Deduct stock for each product on the order
      const qtyById = new Map<string, number>();
      for (const l of order.lines) {
        qtyById.set(l.productId, (qtyById.get(l.productId) ?? 0) + l.qty);
      }

      const updatedProducts = s.products.map((p) =>
        qtyById.has(p.id)
          ? {
              ...p,
              stock: {
                ...p.stock,
                [order.outletId]: Math.max(0, Math.round(((p.stock[order.outletId] ?? 0) - qtyById.get(p.id)!) * 100) / 100),
              },
            }
          : p
      );

      // If credit purchase, add to customer balance
      const updatedCustomers = order.customerId
        ? s.customers.map((c) =>
            c.id === order.customerId
              ? {
                  ...c,
                  points: c.points + Math.floor((order.total / 100) * (s.settings.pointsPer100 || 1)),
                  balance: Math.round((c.balance + (order.paid.credit || 0)) * 100) / 100,
                }
              : c
          )
        : s.customers;

      return {
        ...s,
        orders: [order, ...s.orders],
        products: updatedProducts,
        customers: updatedCustomers,
      };
    }

    case 'updateOrder': {
      const exists = s.orders.some((o) => o.id === a.order.id);
      return {
        ...s,
        orders: exists ? s.orders.map((o) => (o.id === a.order.id ? a.order : o)) : [a.order, ...s.orders],
      };
    }

    case 'editOrder': {
      const prev = s.orders.find((o) => o.id === a.order.id);
      if (!prev) return s;
      const next = a.order;

      // Put the old bill's items back where they were sold, then take the edited items out.
      const stockDelta = new Map<string, Map<string, number>>();
      const bump = (productId: string, outletId: string, d: number) => {
        const m = stockDelta.get(productId) ?? new Map<string, number>();
        m.set(outletId, (m.get(outletId) ?? 0) + d);
        stockDelta.set(productId, m);
      };
      for (const l of prev.lines) bump(l.productId, prev.outletId, l.qty);
      for (const l of next.lines) bump(l.productId, next.outletId, -l.qty);
      const products = s.products.map((p) => {
        const m = stockDelta.get(p.id);
        if (!m) return p;
        const stock = { ...p.stock };
        for (const [outletId, d] of m) stock[outletId] = Math.max(0, round2((stock[outletId] ?? 0) + d));
        return { ...p, stock };
      });

      // Same for anything owed on store credit, even if the bill moved to another customer.
      const creditDelta = new Map<string, number>();
      if (prev.customerId && prev.paid.credit) creditDelta.set(prev.customerId, -(prev.paid.credit || 0));
      if (next.customerId && next.paid.credit)
        creditDelta.set(next.customerId, (creditDelta.get(next.customerId) ?? 0) + (next.paid.credit || 0));
      const customers = creditDelta.size
        ? s.customers.map((c) => (creditDelta.has(c.id) ? { ...c, balance: Math.max(0, round2(c.balance + creditDelta.get(c.id)!)) } : c))
        : s.customers;

      return {
        ...s,
        products,
        customers,
        orders: s.orders.map((o) => (o.id === next.id ? { ...next, updatedAt: new Date().toISOString() } : o)),
      };
    }

    case 'deleteOrder': {
      const target = s.orders.find((o) => o.id === a.orderId);
      if (!target) return s;

      // Restock the items if order was not cancelled
      const qtyById = new Map<string, number>();
      for (const l of target.lines) {
        qtyById.set(l.productId, (qtyById.get(l.productId) ?? 0) + l.qty);
      }

      const updatedProducts = s.products.map((p) =>
        qtyById.has(p.id)
          ? {
              ...p,
              stock: {
                ...p.stock,
                [target.outletId]: Math.round(((p.stock[target.outletId] ?? 0) + qtyById.get(p.id)!) * 100) / 100,
              },
            }
          : p
      );

      // Revert customer balance if it was charged on credit
      const updatedCustomers = target.customerId && target.paid.credit > 0
        ? s.customers.map((c) =>
            c.id === target.customerId
              ? { ...c, balance: Math.max(0, Math.round((c.balance - target.paid.credit) * 100) / 100) }
              : c
          )
        : s.customers;

      return {
        ...s,
        orders: s.orders.filter((o) => o.id !== a.orderId),
        products: updatedProducts,
        customers: updatedCustomers,
      };
    }

    case 'updateOrderNote': {
      return {
        ...s,
        orders: s.orders.map((o) => (o.id === a.orderId ? { ...o, note: a.note } : o)),
      };
    }

    case 'settleOrder': {
      const target = s.orders.find((o) => o.id === a.orderId);
      if (!target) return s;
      // A credit bill already sits on the customer's account: paying it off must take it back off.
      const creditDelta = round2((a.paid.credit || 0) - (target.paid.credit || 0));
      // Money collected now belongs to the shift that is open now, so the drawer count matches.
      const openShift = s.shifts.find((sh) => sh.outletId === target.outletId && !sh.closedAt);
      const settled: Order = {
        ...target,
        status: statusForPayment(a.paid),
        method: a.method,
        paid: a.paid,
        tendered: a.tendered,
        change: Math.max(0, round2(a.tendered - (a.paid.cash || 0))),
        shiftId: openShift?.id ?? target.shiftId,
        cardType: (a.paid.card || 0) > 0 ? a.cardType : undefined,
        cardRef: (a.paid.card || 0) > 0 ? a.cardRef : undefined,
        bankName: (a.paid.bankTransfer || 0) > 0 ? a.bankName : undefined,
        bankRef: (a.paid.bankTransfer || 0) > 0 ? a.bankRef : undefined,
        chequeNo: (a.paid.cheque || 0) > 0 ? a.chequeNo : undefined,
        chequeDueDate: (a.paid.cheque || 0) > 0 ? a.chequeDueDate : undefined,
        note: a.note ? (target.note ? `${target.note} | ${a.note}` : a.note) : target.note,
        updatedAt: new Date().toISOString(),
      };
      return {
        ...s,
        orders: s.orders.map((o) => (o.id === a.orderId ? settled : o)),
        customers:
          target.customerId && creditDelta !== 0
            ? s.customers.map((c) => (c.id === target.customerId ? { ...c, balance: Math.max(0, round2(c.balance + creditDelta)) } : c))
            : s.customers,
      };
    }

    case 'openShift':
      return { ...s, shifts: [...s.shifts, a.shift] };

    case 'cashMovement':
      return {
        ...s,
        shifts: s.shifts.map((sh) => (sh.id === a.shiftId ? { ...sh, movements: [...sh.movements, a.movement] } : sh)),
      };

    case 'closeShift':
      return {
        ...s,
        shifts: s.shifts.map((sh) =>
          sh.id === a.shiftId ? { ...sh, closedAt: a.closedAt, countedCash: a.countedCash, expectedCash: a.expectedCash } : sh
        ),
      };

    case 'upsertCustomer': {
      const exists = s.customers.some((c) => c.id === a.customer.id);
      return {
        ...s,
        customers: exists ? s.customers.map((c) => (c.id === a.customer.id ? a.customer : c)) : [a.customer, ...s.customers],
      };
    }

    case 'customerPayment':
      return {
        ...s,
        customers: s.customers.map((c) =>
          c.id === a.customerId ? { ...c, balance: Math.max(0, Math.round((c.balance - a.amount) * 100) / 100) } : c
        ),
      };

    case 'upsertProduct': {
      const exists = s.products.some((p) => p.id === a.product.id);
      return {
        ...s,
        products: exists ? s.products.map((p) => (p.id === a.product.id ? a.product : p)) : [a.product, ...s.products],
      };
    }

    case 'deleteProduct':
      return { ...s, products: s.products.filter((p) => p.id !== a.productId) };

    case 'stock':
      return {
        ...s,
        products: s.products.map((p) => {
          if (p.id !== a.productId) return p;
          const current = p.stock[a.outletId] ?? 0;
          const next = a.set !== undefined ? a.set : current + (a.delta ?? 0);
          return { ...p, stock: { ...p.stock, [a.outletId]: Math.max(0, Math.round(next * 100) / 100) } };
        }),
      };

    case 'transfer':
      return {
        ...s,
        products: s.products.map((p) =>
          p.id === a.productId
            ? {
                ...p,
                stock: {
                  ...p.stock,
                  [a.from]: Math.round(((p.stock[a.from] ?? 0) - a.qty) * 100) / 100,
                  [a.to]: Math.round(((p.stock[a.to] ?? 0) + a.qty) * 100) / 100,
                },
              }
            : p
        ),
      };

    case 'upsertSupplier': {
      const exists = (s.suppliers || []).some((sp) => sp.id === a.supplier.id);
      return {
        ...s,
        suppliers: exists
          ? s.suppliers.map((sp) => (sp.id === a.supplier.id ? a.supplier : sp))
          : [a.supplier, ...(s.suppliers || [])],
      };
    }

    case 'deleteSupplier':
      return {
        ...s,
        suppliers: (s.suppliers || []).filter((sp) => sp.id !== a.supplierId),
      };

    case 'addSupplierBill': {
      return {
        ...s,
        supplierBills: [a.bill, ...(s.supplierBills || [])],
        suppliers: (s.suppliers || []).map((sp) => {
          if (sp.id !== a.bill.supplierId) return sp;
          const unpaid = Math.max(0, a.bill.total - a.bill.paid);
          return { ...sp, balance: Math.round((sp.balance + unpaid) * 100) / 100 };
        }),
      };
    }

    case 'supplierPayment': {
      return {
        ...s,
        suppliers: (s.suppliers || []).map((sp) =>
          sp.id === a.supplierId ? { ...sp, balance: Math.max(0, Math.round((sp.balance - a.amount) * 100) / 100) } : sp
        ),
      };
    }

    case 'upsertPurchaseOrder': {
      const exists = s.purchaseOrders.some((p) => p.id === a.po.id);
      return {
        ...s,
        purchaseOrders: exists ? s.purchaseOrders.map((p) => (p.id === a.po.id ? a.po : p)) : [a.po, ...s.purchaseOrders],
      };
    }

    case 'deletePurchaseOrder':
      return { ...s, purchaseOrders: s.purchaseOrders.filter((p) => p.id !== a.poId) };

    case 'receiveGoods': {
      const { grn } = a;
      const qtyById = new Map<string, { qty: number; cost: number }>();
      for (const l of grn.lines) {
        const prev = qtyById.get(l.productId);
        // Two lines of the same product on one delivery: combine them at their average cost.
        qtyById.set(
          l.productId,
          prev ? { qty: prev.qty + l.qty, cost: weightedCost(prev.qty, prev.cost, l.qty, l.unitCost) } : { qty: l.qty, cost: l.unitCost }
        );
      }

      // 1. Stock in at the receiving location, and cost price becomes the moving average.
      const products = s.products.map((p) => {
        const inc = qtyById.get(p.id);
        if (!inc) return p;
        const onHand = Object.values(p.stock).reduce((sum, q) => sum + q, 0);
        return {
          ...p,
          costPrice: weightedCost(onHand, p.costPrice, inc.qty, inc.cost),
          stock: { ...p.stock, [grn.outletId]: round2((p.stock[grn.outletId] ?? 0) + inc.qty) },
        };
      });

      // 2. Tick off what arrived against the purchase order.
      const purchaseOrders = grn.poId
        ? s.purchaseOrders.map((po) => {
            if (po.id !== grn.poId) return po;
            const left = new Map(grn.lines.map((l) => [l.productId, 0] as [string, number]));
            for (const l of grn.lines) left.set(l.productId, (left.get(l.productId) ?? 0) + l.qty);
            const lines = po.lines.map((l) => {
              const avail = left.get(l.productId) ?? 0;
              const take = Math.min(avail, Math.max(0, l.qtyOrdered - l.qtyReceived));
              if (take <= 0) return l;
              left.set(l.productId, avail - take);
              return { ...l, qtyReceived: round2(l.qtyReceived + take) };
            });
            // Over-deliveries are still recorded, on the last line for that product.
            for (const [productId, extra] of left) {
              if (extra <= 0) continue;
              const i = lines.map((l) => l.productId).lastIndexOf(productId);
              if (i >= 0) lines[i] = { ...lines[i], qtyReceived: round2(lines[i].qtyReceived + extra) };
            }
            const done = lines.every((l) => l.qtyReceived >= l.qtyOrdered - 0.001);
            return { ...po, lines, status: (done ? 'received' : 'partial') as PurchaseOrderStatus, updatedAt: grn.createdAt };
          })
        : s.purchaseOrders;

      // 3. The supplier's invoice for this delivery: anything not paid now is owed.
      const unpaid = Math.max(0, round2(grn.total - grn.paid));
      const bill: SupplierBill = {
        id: `sb-${grn.id}`,
        supplierId: grn.supplierId,
        supplierName: grn.supplierName,
        billNo: grn.supplierBillNo || grn.grnNo,
        outletId: grn.outletId,
        date: grn.createdAt,
        items: grn.lines.map((l) => ({ description: l.name, qty: l.qty, unit: l.unit, unitPrice: l.unitCost, total: round2(l.qty * l.unitCost) })),
        total: grn.total,
        paid: grn.paid,
        status: grn.paid >= grn.total ? 'paid' : grn.paid > 0 ? 'partial' : 'pending',
        notes: grn.poNo ? `Received against ${grn.poNo} (${grn.grnNo})` : `Goods received ${grn.grnNo}`,
        createdAt: grn.createdAt,
      };

      return {
        ...s,
        products,
        purchaseOrders,
        goodsReceipts: [grn, ...s.goodsReceipts],
        supplierBills: [bill, ...s.supplierBills],
        suppliers: s.suppliers.map((sp) => (sp.id === grn.supplierId ? { ...sp, balance: round2(sp.balance + unpaid) } : sp)),
      };
    }

    case 'settings':
      return { ...s, settings: { ...s.settings, ...a.patch } };

    case 'conversionSettings':
      return {
        ...s,
        settings: {
          ...s.settings,
          conversions: a.conversions,
        },
      };

    case 'addExpense':
      return { ...s, expenses: [a.expense, ...(s.expenses || [])] };

    case 'deleteExpense':
      return { ...s, expenses: (s.expenses || []).filter((e) => e.id !== a.expenseId) };

    case 'bulkUpsertProducts': {
      const incomingMap = new Map(a.products.map((p) => [p.id, p]));
      const updated = s.products.map((p) => (incomingMap.has(p.id) ? { ...p, ...incomingMap.get(p.id)! } : p));
      const newItems = a.products.filter((p) => !s.products.some((existing) => existing.id === p.id));
      return { ...s, products: [...updated, ...newItems] };
    }

    case 'savePaper': {
      const { paper } = a;
      const isNew = !s.papers.some((p) => p.id === paper.id);
      const number = isNew && !paper.orderId ? unusedNumber(paper.number, usedNumbers(s, paper.kind)) : paper.number;
      return {
        ...s,
        papers: isNew ? [{ ...paper, number }, ...s.papers] : s.papers.map((p) => (p.id === paper.id ? paper : p)),
      };
    }

    case 'deletePaper':
      return { ...s, papers: s.papers.filter((p) => p.id !== a.paperId) };

    case 'outlet':
      return { ...s, outlets: s.outlets.map((o) => (o.id === a.outlet.id ? a.outlet : o)) };
  }
};

/** Fills in lists added after a shop's data was first saved, so upgrades never wipe existing data. */

// Older saves used emoji icons; the app shows photos or a plain placeholder instead.
const EMOJI = /[🀀-🿿☀-➿⬀-⯿]️?s?/gu;
const noEmoji = (s?: string) => (s ? s.replace(EMOJI, '') : s);

// Branch details that were placeholders in earlier saves are replaced with the real ones.
const OLD_OUTLET_VALUES: Record<string, Partial<Outlet>> = {
  'store-kcc': {
    name: 'Deen Leather – Kandy City Centre',
    shortName: 'KCC Branch',
    code: 'KCC',
    address: 'No. 12, Dalada Veediya (KCC Complex), Kandy',
    phone: '+94 81 220 1890',
  },
  'store-katugastota': { name: 'Deen Leather – Katugastota Branch', shortName: 'Katugastota' },
  'store-warehouse': { name: 'Deen Leather Central Warehouse & Depot', shortName: 'Central Warehouse' },
};
const upgradeOutlet = (o: Outlet): Outlet => {
  const old = OLD_OUTLET_VALUES[o.id];
  const current = OUTLETS.find((x) => x.id === o.id);
  if (!old || !current) return o;
  const next = { ...o };
  for (const k of Object.keys(old) as (keyof Outlet)[]) if (o[k] === old[k]) (next as Record<string, unknown>)[k] = current[k];
  return next;
};

const normalize = (data: StoreData): StoreData => ({
  ...data,
  // Built-in products saved before these existed get their photo.
  products: data.products
    .filter((p) => !RETIRED_PRODUCT_IDS.has(p.id))
    .map((p) => ({
      ...p,
      image: '',
      imageUrl: p.imageUrl ?? productPhoto(p.id),
    })),
  orders: data.orders.map((o) => ({ ...o, note: noEmoji(o.note), lines: o.lines.map((l) => ({ ...l, image: '' })) })),
  outlets: data.outlets.map(upgradeOutlet),
  suppliers: data.suppliers ?? [],
  supplierBills: data.supplierBills ?? [],
  purchaseOrders: data.purchaseOrders ?? [],
  goodsReceipts: data.goodsReceipts ?? [],
  expenses: data.expenses ?? [],
  papers: data.papers ?? [],
  settings: {
    hideProductNamesOnBill: false,
    tinNumber: '102849501-7000',
    vatNumber: '102849501-7000-V',
    ...data.settings,
  },
});

/** Shared data plus this device's changes that are still waiting to be sent. */
const replay = (base: StoreData, events: SyncEvent[]) => events.reduce((s, e) => reducer(s, e.action as Action), base);

const load = (): StoreData => {
  try {
    const base = joined() ? getBase<StoreData>() : null;
    if (base) return normalize(replay(normalize(base), getOutbox()));
    localStorage.removeItem('zenstride.store');
    localStorage.removeItem('zenglow.store.v2');
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw) as StoreData;
      if (data.version === STORE_VERSION) return normalize(data);
    }
  } catch {
    // Corrupt or blocked storage: fall back to a fresh store.
  }
  return createSeed();
};

export interface CheckoutInput {
  lines: CartLine[];
  /** Store the bill belongs to; defaults to this till's store. */
  outletId?: string;
  customer?: Customer;
  method: PaymentMethod;
  status?: OrderStatus;
  source?: 'store' | 'remote_owner';
  paid: PaymentBreakdown;
  tendered: number;
  customDiscount?: number;
  customTotal?: number;
  cardType?: string;
  cardRef?: string;
  bankName?: string;
  bankRef?: string;
  chequeNo?: string;
  chequeDueDate?: string;
  note?: string;
  cashierName: string;
  /** For a customer who is not saved. */
  customerName?: string;
  customerPhone?: string;
}

const makeActions = (dispatch: React.Dispatch<Action>, ref: React.RefObject<StoreData>) => {
  // Numbers handed out but possibly not rendered yet, so several documents created in one click never share a number.
  const issued = new Map<string, number>();
  const nextNo = (prefix: string, existing: string[]) => {
    const fromData = existing.reduce((m, no) => (no.startsWith(prefix) ? Math.max(m, Number(no.slice(prefix.length)) || 0) : m), 0);
    const seq = Math.max(fromData, issued.get(prefix) ?? 0) + 1;
    issued.set(prefix, seq);
    return `${prefix}${String(seq).padStart(3, '0')}`;
  };

  const nextPaperNo = (outlet: Outlet, kind: SalesPaper['kind'], now: Date) => {
    const rule = ruleOf(outlet, kind);
    const { prefix, format } = numberFormat(rule, now);
    const seq = Math.max(nextSeq(rule, usedNumbers(ref.current!, kind), now), (issued.get(`${kind} ${prefix}`) ?? 0) + 1);
    issued.set(`${kind} ${prefix}`, seq);
    return format(seq);
  };

  return {
  checkout(input: CheckoutInput): Order {
    const s = ref.current!;
    const outlet = s.outlets.find((o) => o.id === (input.outletId ?? s.settings.tillOutletId)) ?? s.outlets[0];
    const shift = s.shifts.find((sh) => sh.outletId === outlet.id && !sh.closedAt);
    const now = new Date();
    const isRemote = input.source === 'remote_owner';
    const invoiceNo =
      isRemote && !outlet.numbering?.invoice ? nextNo(`${outlet.code}-REMOTE-`, s.orders.map((o) => o.invoiceNo)) : nextPaperNo(outlet, 'invoice', now);
    const totals = cartTotals(input.lines, { cartDiscountAmount: input.customDiscount, customTotal: input.customTotal });

    const status: OrderStatus = input.status ?? statusForPayment(input.paid);

    const order: Order = {
      id: `ord-${now.getTime().toString(36)}`,
      invoiceNo,
      outletId: outlet.id,
      shiftId: isRemote ? 'no-shift' : (shift?.id ?? 'no-shift'),
      cashierName: input.cashierName,
      customerId: input.customer?.id,
      customerName: input.customer?.name ?? input.customerName,
      customerPhone: input.customer?.phone ?? input.customerPhone,
      lines: input.lines,
      subtotal: totals.subtotal,
      discount: totals.discount,
      tax: totals.tax,
      total: totals.total,
      customDiscount: totals.customDiscount,
      isOverridden: totals.isOverridden,
      method: input.method,
      status,
      source: input.source ?? 'store',
      paid: input.paid,
      tendered: input.tendered,
      change: Math.max(0, Math.round((input.tendered - input.paid.cash) * 100) / 100),
      cardType: (input.paid.card || 0) > 0 ? input.cardType : undefined,
      cardRef: (input.paid.card || 0) > 0 && input.cardRef ? input.cardRef : undefined,
      bankName: (input.paid.bankTransfer || 0) > 0 ? input.bankName : undefined,
      bankRef: (input.paid.bankTransfer || 0) > 0 ? input.bankRef : undefined,
      chequeNo: (input.paid.cheque || 0) > 0 ? input.chequeNo : undefined,
      chequeDueDate: (input.paid.cheque || 0) > 0 ? input.chequeDueDate : undefined,
      note: input.note || undefined,
      createdAt: now.toISOString(),
    };
    dispatch({ type: 'addOrder', order });
    return order;
  },

  /** Saves an invoice or quotation; a new one gets its number here. */
  savePaper(paper: Omit<SalesPaper, 'id' | 'number' | 'createdAt'> & Partial<Pick<SalesPaper, 'id' | 'number' | 'createdAt'>>): SalesPaper {
    const s = ref.current!;
    const now = new Date();
    const outlet = s.outlets.find((o) => o.id === paper.outletId) ?? s.outlets[0];
    const full: SalesPaper = {
      ...paper,
      id: paper.id ?? `doc-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      number: paper.number ?? nextPaperNo(outlet, paper.kind, now),
      createdAt: paper.createdAt ?? now.toISOString(),
      ...(paper.id && { updatedAt: now.toISOString() }),
    };
    dispatch({ type: 'savePaper', paper: full });
    return full;
  },

  deletePaper(paperId: string) {
    dispatch({ type: 'deletePaper', paperId });
  },

  updateOrder(order: Order) {
    dispatch({ type: 'updateOrder', order });
  },

  /** Saves changes to an existing bill, adjusting stock and customer credit for the difference. */
  editOrder(order: Order) {
    dispatch({ type: 'editOrder', order });
  },

  deleteOrder(orderId: string) {
    dispatch({ type: 'deleteOrder', orderId });
  },

  updateOrderNote(orderId: string, note: string) {
    dispatch({ type: 'updateOrderNote', orderId, note });
  },

  addExpense(expense: Omit<Expense, 'id' | 'createdAt'>): Expense {
    const newExp: Expense = {
      ...expense,
      id: `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    dispatch({ type: 'addExpense', expense: newExp });
    return newExp;
  },

  deleteExpense(expenseId: string) {
    dispatch({ type: 'deleteExpense', expenseId });
  },

  bulkUpsertProducts(products: Product[]) {
    dispatch({ type: 'bulkUpsertProducts', products });
  },

  quickAddProduct(p: Product) {
    dispatch({ type: 'upsertProduct', product: p });
    return p;
  },

  settleOrder(
    orderId: string,
    method: PaymentMethod,
    paid: PaymentBreakdown,
    tendered: number,
    opts?: { cardType?: string; cardRef?: string; bankName?: string; bankRef?: string; chequeNo?: string; chequeDueDate?: string; note?: string }
  ) {
    dispatch({ type: 'settleOrder', orderId, method, paid, tendered, ...opts });
  },

  openShift(cashierName: string, openingFloat: number, outletId?: string) {
    const s = ref.current!;
    const outlet = s.outlets.find((o) => o.id === (outletId ?? s.settings.tillOutletId)) ?? s.outlets[0];
    const now = new Date();
    dispatch({
      type: 'openShift',
      shift: {
        id: `shift-${outlet.code}-${invoiceDate(now)}-${now.getTime().toString(36)}`,
        outletId: outlet.id,
        cashierName,
        openedAt: now.toISOString(),
        openingFloat,
        movements: [],
      },
    });
  },

  recordCash(shiftId: string, type: 'in' | 'out', amount: number, reason: string) {
    dispatch({ type: 'cashMovement', shiftId, movement: { type, amount, reason, at: new Date().toISOString() } });
  },

  closeShift(shiftId: string, countedCash: number) {
    const s = ref.current!;
    const shift = s.shifts.find((sh) => sh.id === shiftId);
    if (!shift) return;
    const { expectedCash } = summarizeShift(shift, s.orders);
    dispatch({ type: 'closeShift', shiftId, countedCash, expectedCash, closedAt: new Date().toISOString() });
  },

  saveCustomer(customer: Omit<Customer, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): Customer {
    const full: Customer = {
      ...customer,
      id: customer.id ?? `cust-${Date.now().toString(36)}`,
      createdAt: customer.createdAt ?? new Date().toISOString(),
    };
    dispatch({ type: 'upsertCustomer', customer: full });
    return full;
  },

  receiveCustomerPayment(customerId: string, amount: number) {
    dispatch({ type: 'customerPayment', customerId, amount });
  },

  saveProduct(product: Product) {
    dispatch({ type: 'upsertProduct', product });
  },

  deleteProduct(productId: string) {
    dispatch({ type: 'deleteProduct', productId });
  },

  addStock(productId: string, outletId: string, qty: number) {
    dispatch({ type: 'stock', productId, outletId, delta: qty });
  },

  setStock(productId: string, outletId: string, qty: number) {
    dispatch({ type: 'stock', productId, outletId, set: qty });
  },

  transferStock(productId: string, from: string, to: string, qty: number): boolean {
    const p = ref.current!.products.find((x) => x.id === productId);
    if (!p || from === to || qty <= 0 || (p.stock[from] ?? 0) < qty) return false;
    dispatch({ type: 'transfer', productId, from, to, qty });
    return true;
  },

  saveSupplier(supplier: Omit<Supplier, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): Supplier {
    const full: Supplier = {
      ...supplier,
      id: supplier.id ?? `sup-${Date.now().toString(36)}`,
      createdAt: supplier.createdAt ?? new Date().toISOString(),
    };
    dispatch({ type: 'upsertSupplier', supplier: full });
    return full;
  },

  deleteSupplier(supplierId: string) {
    dispatch({ type: 'deleteSupplier', supplierId });
  },

  addSupplierBill(bill: Omit<SupplierBill, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): SupplierBill {
    const full: SupplierBill = {
      ...bill,
      id: bill.id ?? `sb-${Date.now().toString(36)}`,
      createdAt: bill.createdAt ?? new Date().toISOString(),
    };
    dispatch({ type: 'addSupplierBill', bill: full });
    return full;
  },

  recordSupplierPayment(supplierId: string, amount: number) {
    dispatch({ type: 'supplierPayment', supplierId, amount });
  },

  /** Creates or updates a purchase order; new orders get the next PO number. */
  savePurchaseOrder(
    po: Omit<PurchaseOrder, 'id' | 'poNo' | 'createdAt'> & { id?: string; poNo?: string; createdAt?: string }
  ): PurchaseOrder {
    const s = ref.current!;
    const now = new Date();
    const full: PurchaseOrder = {
      ...po,
      id: po.id ?? `po-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      poNo: po.poNo ?? nextNo(`PO-${invoiceDate(now)}-`, s.purchaseOrders.map((p) => p.poNo)),
      createdAt: po.createdAt ?? now.toISOString(),
      updatedAt: po.id ? now.toISOString() : undefined,
    };
    dispatch({ type: 'upsertPurchaseOrder', po: full });
    return full;
  },

  setPurchaseOrderStatus(poId: string, status: PurchaseOrderStatus) {
    const po = ref.current!.purchaseOrders.find((p) => p.id === poId);
    if (po) dispatch({ type: 'upsertPurchaseOrder', po: { ...po, status, updatedAt: new Date().toISOString() } });
  },

  deletePurchaseOrder(poId: string) {
    dispatch({ type: 'deletePurchaseOrder', poId });
  },

  /** Books a delivery in: stock, average cost, PO progress and the supplier's bill, all at once. */
  receiveGoods(input: Omit<GoodsReceipt, 'id' | 'grnNo' | 'createdAt' | 'total'>): GoodsReceipt {
    const s = ref.current!;
    const now = new Date();
    const lines = input.lines.filter((l) => l.qty > 0);
    const total = round2(lines.reduce((sum, l) => sum + l.qty * l.unitCost, 0));
    const grn: GoodsReceipt = {
      ...input,
      lines,
      total,
      paid: Math.min(Math.max(0, input.paid), total),
      id: `grn-${now.getTime().toString(36)}`,
      grnNo: nextNo(`GRN-${invoiceDate(now)}-`, s.goodsReceipts.map((g) => g.grnNo)),
      createdAt: now.toISOString(),
    };
    dispatch({ type: 'receiveGoods', grn });
    return grn;
  },

  updateSettings(patch: Partial<Settings>) {
    dispatch({ type: 'settings', patch });
  },

  updateConversionSettings(conversions: ConversionSettings) {
    dispatch({ type: 'conversionSettings', conversions });
  },

  updateOutlet(outlet: Outlet) {
    dispatch({ type: 'outlet', outlet });
  },

  resetData() {
    issued.clear();
    const data = normalize(createSeed());
    dispatch({ type: 'hydrate', data });
    if (syncEnabled()) requestReset(data);
  },
  };
};

export type StoreActions = ReturnType<typeof makeActions>;

const DataCtx = createContext<StoreData | null>(null);
const ActionsCtx = createContext<StoreActions | null>(null);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, applyAction] = useReducer(reducer, undefined, load);
  // Every change made here is also queued for the other devices (when sync is set up).
  const dispatch = useCallback((a: Action) => {
    // Bills also go to Google Drive; a deleted one is kept there, marked as deleted.
    if ('order' in a) queueBill(a.order.id);
    else if ('orderId' in a) queueBill(a.orderId, a.type === 'deleteOrder' ? stateRef.current.orders.find((o) => o.id === a.orderId) : undefined);
    applyAction(a);
    if (a.type !== 'hydrate' && syncEnabled()) queueEvent(a);
  }, []);
  const stateRef = useRef(state);
  stateRef.current = state;
  const lastWritten = useRef<string | null>(null);

  // Persist shortly after changes
  useEffect(() => {
    const write = () => {
      try {
        const json = JSON.stringify(stateRef.current);
        if (json !== lastWritten.current) {
          localStorage.setItem(STORAGE_KEY, json);
          lastWritten.current = json;
        }
      } catch {
        // Storage full or unavailable: keep working in memory.
      }
    };
    // Saved right away so a power cut loses nothing.
    const t = window.setTimeout(write, 0);
    window.addEventListener('pagehide', write);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('pagehide', write);
    };
  }, [state]);

  // Keep the till and owner portal in sync when both are open in different tabs
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue || e.newValue === lastWritten.current) return;
      try {
        const data = JSON.parse(e.newValue) as StoreData;
        if (data.version !== STORE_VERSION) return;
        lastWritten.current = e.newValue;
        applyAction({ type: 'hydrate', data: normalize(data) });
      } catch {
        // Ignore malformed writes from other tabs.
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Cloud sync: send queued changes, bring back everyone else's, and rebuild what the screens show.
  useEffect(() => {
    let busy = false;
    let reset: unknown;
    const run = async () => {
      if (busy || !syncEnabled()) {
        if (!syncEnabled()) setStatus({ state: 'off' });
        return;
      }
      if (!navigator.onLine) {
        setStatus({ state: 'offline', pending: getOutbox().length });
        return;
      }
      busy = true;
      setStatus({ state: 'syncing' });
      try {
        reset = takeResetRequest();
        let meta = getMeta();
        let base = getBase<StoreData>();
        // A reset replaces the shared data; every device, this one included, then joins it afresh.
        if (reset !== undefined) {
          await postSnapshot(reset, meta.epoch ?? 0);
          reset = undefined;
          meta = { ...meta, epoch: null };
        }
        const joining = meta.epoch == null || !base;
        const request = () => ({ epoch: joining ? null : meta.epoch, cursor: meta.cursor, events: joining ? [] : nextBatch() });

        let res: SyncResponse = await postSync(request());
        // First time ever: what is on the owner's device becomes the shared starting point.
        if (res.needSnapshot) {
          if (currentUser()?.role !== 'admin') throw new Error('The owner needs to sign in first to set up the shop');
          await postSnapshot(stateRef.current, 0);
          res = await postSync(request());
        }

        let changed = false;
        // Received by the server, or refused by it: either way no longer waiting to be sent.
        const confirmed = new Set<string>(res.rejected);
        if (res.rejected?.length) changed = true;
        for (;;) {
          if (res.snapshot !== undefined) {
            base = normalize(res.snapshot as StoreData);
            setOutbox([]);
            changed = true;
          }
          for (const e of res.events) {
            base = reducer(base!, e.action as Action);
            confirmed.add(e.id);
            if (e.deviceId !== meta.deviceId) changed = true;
          }
          meta = { ...meta, epoch: res.epoch, cursor: res.cursor };
          setBase(base);
          setMeta({ epoch: res.epoch, cursor: res.cursor });
          if (!res.more) break;
          res = await postSync({ epoch: meta.epoch, cursor: meta.cursor, events: [] });
        }

        // Changes made on this device while the request was out stay queued.
        const outbox = getOutbox().filter((e) => !confirmed.has(e.id));
        setOutbox(outbox);
        if (changed) applyAction({ type: 'hydrate', data: replay(base!, outbox) });
        const lastSync = new Date().toISOString();
        setMeta({ lastSync });
        setStatus({ state: 'synced', pending: outbox.length, joined: true, lastSync, error: undefined });
        if (nextBatch().length) window.setTimeout(run, 500);
        // Nothing is waiting, so the synced copy is complete. The state on screen can still be a moment behind.
        else if (!outbox.length)
          void sendDigest(base!, (body) => api('/api/digest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).catch(() => {});
      } catch (e) {
        // Try the reset again next time, unless the server refused it.
        if (reset !== undefined && !(e instanceof ApiError)) requestReset(reset);
        reset = undefined;
        // fetch() rejecting means no connection to the server; anything else is a real error.
        const unreachable = !navigator.onLine || e instanceof TypeError || (e instanceof DOMException && e.name === 'TimeoutError');
        setStatus({
          state: unreachable ? 'offline' : 'error',
          pending: getOutbox().length,
          error: e instanceof Error ? e.message : 'Sync failed',
        });
      } finally {
        busy = false;
      }
    };

    setRunner(run);
    run();
    const offSession = onSession(() => void run());
    const every = window.setInterval(run, 15000);
    window.addEventListener('online', run);
    const offline = () => setStatus({ state: 'offline' });
    window.addEventListener('offline', offline);
    return () => {
      setRunner(null);
      offSession();
      window.clearInterval(every);
      window.removeEventListener('online', run);
      window.removeEventListener('offline', offline);
    };
  }, []);

  useEffect(() => {
    const every = window.setInterval(() => void saveBills(() => stateRef.current).catch(() => {}), 20_000);
    return () => window.clearInterval(every);
  }, []);

  const actions = useMemo(() => makeActions(dispatch, stateRef), [dispatch]);

  return (
    <ActionsCtx.Provider value={actions}>
      <DataCtx.Provider value={state}>{children}</DataCtx.Provider>
    </ActionsCtx.Provider>
  );
};

export const useStore = (): StoreData => {
  const ctx = useContext(DataCtx);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
};

export const useActions = (): StoreActions => {
  const ctx = useContext(ActionsCtx);
  if (!ctx) throw new Error('useActions must be used within StoreProvider');
  return ctx;
};

/** The branch this till login sells from, and its open shift (if any). */
export const useTill = () => {
  const { outlets, shifts, settings } = useStore();
  const { user } = useAuth();
  const outletId = user?.outletId ?? settings.tillOutletId;
  return useMemo(() => {
    const outlet = outlets.find((o) => o.id === outletId) ?? outlets[0];
    const shift = shifts.find((s) => s.outletId === outlet.id && !s.closedAt);
    return { outlet, shift };
  }, [outlets, shifts, outletId]);
};
