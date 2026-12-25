import React, { useDeferredValue, useMemo, useState } from 'react';
import { FilePlus2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { CartLine, Order, PaymentBreakdown, PaymentMethod, Product } from '../types/pos';
import { statusForPayment, useActions, useStore } from '../context/StoreContext';
import { useAuth } from '../context/AuthContext';
import { cartTotals, getEffectiveUnitPrice, lineNet } from '../lib/totals';
import { convertToBaseUnit, getAvailableUnitsFor, unitShort } from '../lib/conversions';
import { lkr } from '../lib/format';
import { createLine } from '../portals/cashier/cart';
import { Button, cx, Field, Modal, ProductImage, Segmented, useToast } from './ui';

type PayChoice = PaymentMethod | 'unpaid' | 'keep';

const PAY_OPTIONS: { value: PayChoice; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'credit', label: 'Credit' },
  { value: 'unpaid', label: 'Unpaid' },
];

const initialPay = (o?: Order): PayChoice => {
  if (!o || o.status === 'pending') return o ? 'unpaid' : 'cash';
  if (o.method === 'split') return 'keep';
  return o.method;
};

const toNum = (v: string) => {
  const n = parseFloat(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** One editable row of the bill. */
const LineRow: React.FC<{ line: CartLine; onChange: (l: CartLine) => void; onRemove: () => void; products: Product[] }> = ({
  line,
  onChange,
  onRemove,
  products,
}) => {
  const { settings } = useStore();
  const product = products.find((p) => p.id === line.productId);
  const units = getAvailableUnitsFor(line.baseUnit, product?.isLengthBased ?? ['meter', 'foot', 'yard', 'feet_inches'].includes(line.soldUnit));

  const recalc = (patch: Partial<CartLine>) => {
    const next = { ...line, ...patch };
    const { baseQty, displayQtyString } = convertToBaseUnit(
      next.inputQty,
      next.soldUnit,
      next.inputInches ?? 0,
      next.baseUnit,
      settings.conversions,
      next.packQuantity
    );
    onChange({ ...next, qty: baseQty, displayQtyString });
  };

  return (
    <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-2 py-3">
      <div className="flex size-10 items-center justify-center overflow-hidden rounded-xl bg-amber-50 ring-1 ring-brand-100">
        <ProductImage src={line.imageUrl ?? product?.imageUrl} alt={line.name} />
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-slate-900">{line.name}</div>
        <div className="truncate text-xs text-slate-500">{line.displayQtyString}</div>
      </div>
      <div className="text-right text-sm font-bold text-slate-900 tabular-nums">{lkr(lineNet(line))}</div>
      <button onClick={onRemove} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Remove item">
        <Trash2 className="size-4" />
      </button>

      <div className="col-span-4 flex flex-wrap items-center gap-2 sm:col-span-3 sm:col-start-2">
        <input
          value={line.inputQty}
          onChange={(e) => recalc({ inputQty: toNum(e.target.value) })}
          inputMode="decimal"
          aria-label="Quantity"
          className="field h-9 w-20 px-2.5 text-center font-bold"
        />
        {line.soldUnit === 'feet_inches' && (
          <input
            value={line.inputInches ?? 0}
            onChange={(e) => recalc({ inputInches: toNum(e.target.value) })}
            inputMode="decimal"
            aria-label="Inches"
            className="field h-9 w-16 px-2.5 text-center font-bold"
          />
        )}
        {units.length > 1 ? (
          <select value={line.soldUnit} onChange={(e) => recalc({ soldUnit: e.target.value, inputInches: 0 })} className="field h-9 w-auto px-2.5">
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.short}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-xs font-semibold text-slate-500">{unitShort(line.soldUnit)}</span>
        )}
        <label className="ml-auto flex items-center gap-1.5">
          <span className="text-[11px] font-semibold whitespace-nowrap text-slate-500">Rate/{unitShort(line.baseUnit)}</span>
          <input
            value={getEffectiveUnitPrice(line)}
            onChange={(e) => onChange({ ...line, customPrice: toNum(e.target.value) })}
            inputMode="decimal"
            className="field h-9 w-24 px-2.5 text-right font-semibold"
          />
        </label>
      </div>
    </div>
  );
};

export const BillEditor: React.FC<{
  order?: Order;
  /** Store a new bill is created for. */
  outletId: string;
  /** Owner can move a bill between stores. */
  canChangeStore?: boolean;
  onClose: () => void;
  onSaved?: (o: Order) => void;
}> = ({ order, outletId: defaultOutlet, canChangeStore, onClose, onSaved }) => {
  const { products, customers, outlets, settings } = useStore();
  const { checkout, editOrder } = useActions();
  const { user } = useAuth();
  const toast = useToast();

  const [outletId, setOutletId] = useState(order?.outletId ?? defaultOutlet);
  const [customerId, setCustomerId] = useState(order?.customerId ?? '');
  const [lines, setLines] = useState<CartLine[]>(order?.lines ?? []);
  const [discount, setDiscount] = useState(order?.customDiscount ? String(order.customDiscount) : '');
  const [pay, setPay] = useState<PayChoice>(initialPay(order));
  const [note, setNote] = useState(order?.note ?? '');
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q);

  const totals = useMemo(() => cartTotals(lines, { cartDiscountAmount: toNum(discount) }), [lines, discount]);
  const customer = customers.find((c) => c.id === customerId);
  const retail = outlets.filter((o) => !o.isWarehouse);

  const matches = useMemo(() => {
    const s = dq.trim().toLowerCase();
    if (!s) return [];
    return products.filter((p) => p.name.toLowerCase().includes(s) || p.barcode.includes(s) || p.brand.toLowerCase().includes(s)).slice(0, 8);
  }, [products, dq]);

  const payOptions = order?.method === 'split' && order.status !== 'pending' ? [{ value: 'keep' as PayChoice, label: 'As paid' }, ...PAY_OPTIONS] : PAY_OPTIONS;

  const problem = !lines.length
    ? 'Add at least one item'
    : lines.some((l) => !(l.qty > 0))
    ? 'Every item needs a quantity'
    : pay === 'credit' && !customer
    ? 'Choose a customer for a credit bill'
    : pay === 'keep' && order && Math.abs(order.total - totals.total) > 0.009
    ? 'The total changed: choose how it was paid'
    : null;

  const addProduct = (p: Product) => {
    setLines((ls) => [...ls, createLine(p, p.baseUnit, 1, 0, undefined, settings.conversions)]);
    setQ('');
  };

  const save = () => {
    if (problem) return;
    const total = totals.total;
    let paid: PaymentBreakdown = { cash: 0, card: 0, credit: 0 };
    let tendered = 0;
    if (pay === 'keep' && order) {
      paid = order.paid;
      tendered = order.tendered;
    } else if (pay === 'cash') {
      paid = { cash: total, card: 0, credit: 0 };
      // Keep what the customer handed over when only the bill details changed.
      tendered = order && order.method === 'cash' && order.tendered >= total ? order.tendered : total;
    } else if (pay === 'card') paid = { cash: 0, card: total, credit: 0 };
    else if (pay === 'bank_transfer') paid = { cash: 0, card: 0, bankTransfer: total, credit: 0 };
    else if (pay === 'cheque') paid = { cash: 0, card: 0, cheque: total, credit: 0 };
    else if (pay === 'credit') paid = { cash: 0, card: 0, credit: total };

    const method: PaymentMethod = pay === 'keep' ? (order?.method ?? 'cash') : pay === 'unpaid' ? 'cash' : pay;
    const status = pay === 'unpaid' ? 'pending' : statusForPayment(paid);

    if (order) {
      const updated: Order = {
        ...order,
        outletId,
        customerId: customer?.id,
        customerName: customer?.name,
        customerPhone: customer?.phone,
        lines,
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total,
        customDiscount: totals.customDiscount,
        isOverridden: false,
        method,
        status,
        paid,
        tendered,
        change: Math.max(0, Math.round((tendered - (paid.cash || 0)) * 100) / 100),
        note: note.trim() || undefined,
      };
      editOrder(updated);
      toast(`Bill ${order.invoiceNo} updated`);
      onSaved?.(updated);
    } else {
      const created = checkout({
        lines,
        outletId,
        customer,
        method,
        status,
        source: 'remote_owner',
        paid,
        tendered,
        customDiscount: toNum(discount) || undefined,
        note: note.trim() || undefined,
        cashierName: user?.name ?? 'Admin',
      });
      toast(`Bill ${created.invoiceNo} created`);
      onSaved?.(created);
    }
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      width="max-w-3xl"
      title={order ? `Edit bill ${order.invoiceNo}` : 'New bill'}
      icon={order ? Pencil : FilePlus2}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            <span className="text-slate-500">Total </span>
            <span className="text-lg font-bold text-slate-900 tabular-nums">{lkr(totals.total)}</span>
          </div>
          <div className="flex items-center gap-2">
            {problem && <span className="hidden text-xs font-semibold text-rose-600 sm:inline">{problem}</span>}
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save} disabled={!!problem} title={problem ?? undefined}>
              {order ? 'Save changes' : 'Create bill'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <div className={cx('grid gap-3', canChangeStore && 'sm:grid-cols-2')}>
          {canChangeStore && (
            <Field label="Store">
              <select value={outletId} onChange={(e) => setOutletId(e.target.value)} className="field h-10">
                {retail.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.shortName}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Customer">
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="field h-10">
              <option value="">Walk-in customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.phone}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add item: search name or barcode" className="field pl-10" />
            {matches.length > 0 && (
              <div className="glass-strong absolute inset-x-0 top-full z-10 mt-1.5 max-h-72 overflow-y-auto rounded-2xl p-1.5">
                {matches.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => addProduct(p)}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-brand-50"
                  >
                    <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-amber-50">
                      <ProductImage src={p.imageUrl} alt="" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-slate-800">{p.name}</div>
                      <div className="truncate text-xs text-slate-500">{p.brand}</div>
                    </div>
                    <span className="shrink-0 text-xs font-bold text-slate-700">
                      {lkr(p.price)}/{unitShort(p.baseUnit)}
                    </span>
                    <Plus className="size-4 shrink-0 text-brand-500" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-2 divide-y divide-brand-100/60">
            {lines.map((l, i) => (
              <LineRow
                key={l.lineId ?? i}
                line={l}
                products={products}
                onChange={(nl) => setLines((ls) => ls.map((x, j) => (j === i ? nl : x)))}
                onRemove={() => setLines((ls) => ls.filter((_, j) => j !== i))}
              />
            ))}
            {!lines.length && <p className="py-6 text-center text-sm text-slate-400">No items on this bill</p>}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
          <Field as="div" label="Payment">
            <Segmented size="sm" value={pay} onChange={setPay} options={payOptions} className="w-full" />
          </Field>
          <Field label="Bill discount (LKR)">
            <input value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" placeholder="0" className="field h-10" />
          </Field>
        </div>

        <Field label="Note">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="field resize-none" />
        </Field>

        <div className="space-y-1 rounded-2xl bg-white/50 p-3.5 text-sm ring-1 ring-brand-100">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span className="tabular-nums">{lkr(totals.subtotal)}</span>
          </div>
          {totals.discount > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Discount</span>
              <span className="tabular-nums">-{lkr(totals.discount)}</span>
            </div>
          )}
          {totals.tax > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>VAT</span>
              <span className="tabular-nums">{lkr(totals.tax)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-brand-100 pt-1.5 font-bold text-slate-900">
            <span>Total</span>
            <span className="tabular-nums">{lkr(totals.total)}</span>
          </div>
        </div>
        {problem && <p className="text-xs font-semibold text-rose-600 sm:hidden">{problem}</p>}
      </div>
    </Modal>
  );
};
