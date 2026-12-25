import type { CartLine, Order, Outlet, StoreData } from '../types/pos';

/*
 * Answers a question from the filters the AI made of it. Everything is looked up and added up here,
 * from this device's own records. The filters are checked first, since a model can return anything.
 */

const ABOUT = ['products', 'bills', 'customers', 'suppliers', 'papers', 'expenses', 'purchases'] as const;
const SHOW = ['list', 'total', 'count', 'profit', 'top_products'] as const;
const SHOPS = ['all', 'deen', 'liberty', 'warehouse'] as const;
const STATUS = ['any', 'paid', 'unpaid', 'credit'] as const;
const STOCK = ['any', 'low', 'out', 'in'] as const;
const METHOD = ['any', 'cash', 'card', 'bank_transfer', 'cheque'] as const;
const SORT = ['newest', 'oldest', 'highest', 'lowest'] as const;

export interface AskFilters {
  about: (typeof ABOUT)[number];
  show: (typeof SHOW)[number];
  text: string;
  shop: (typeof SHOPS)[number];
  status: (typeof STATUS)[number];
  stock: (typeof STOCK)[number];
  method: (typeof METHOD)[number];
  from?: string;
  to?: string;
  min?: number;
  max?: number;
  sort: (typeof SORT)[number];
  limit?: number;
}
export interface AskRow {
  id: string;
  title: string;
  sub: string;
  right: string;
}
export interface AskAnswer {
  about: AskFilters['about'];
  /** What was understood, so a wrong reading is easy to see. */
  understood: string;
  answer: string;
  rows: AskRow[];
  found: number;
}

const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : undefined);
const amount = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);

export const cleanFilters = (raw: unknown): AskFilters => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  let from = day(r.from);
  let to = day(r.to);
  if (from && to && from > to) [from, to] = [to, from];
  const show = pick(r.show, SHOW, 'list');
  return {
    about: show === 'profit' || show === 'top_products' ? 'bills' : pick(r.about, ABOUT, 'products'),
    show,
    text: typeof r.text === 'string' ? r.text.trim().slice(0, 80) : '',
    shop: pick(r.shop, SHOPS, 'all'),
    status: pick(r.status, STATUS, 'any'),
    stock: pick(r.stock, STOCK, 'any'),
    method: pick(r.method, METHOD, 'any'),
    from,
    to,
    min: amount(r.min),
    max: amount(r.max),
    sort: pick(r.sort, SORT, 'newest'),
    limit: amount(r.limit) ? Math.min(50, Math.ceil(r.limit as number)) : undefined,
  };
};

const SHOP_ID = { deen: 'store-kcc', liberty: 'store-katugastota', warehouse: 'store-warehouse' };
const round2 = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => `LKR ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dayLabel = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const net = (l: CartLine) => {
  const gross = l.qty * (l.customPrice ?? l.unitPrice);
  return Math.max(0, gross - (l.discountAmount ? Math.min(gross, l.discountAmount) : gross * (l.discountPercent / 100)));
};
const profit = (o: Order) => o.lines.reduce((s, l) => s + net(l) - l.qty * l.costPrice, 0) - (o.customDiscount ?? 0);

const STATUS_WORD = { any: '', paid: 'paid', unpaid: 'not paid', credit: 'on credit' };
const NOUN = {
  products: ['product', 'products'],
  bills: ['bill', 'bills'],
  customers: ['customer', 'customers'],
  suppliers: ['supplier', 'suppliers'],
  papers: ['invoice or quotation', 'invoices and quotations'],
  expenses: ['expense', 'expenses'],
  purchases: ['purchase order', 'purchase orders'],
};

export const answerFrom = (f: AskFilters, data: StoreData): AskAnswer => {
  // "rexines" also finds "rexine".
  const words = f.text.toLowerCase().split(/[\s,]+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));
  const has = (...parts: (string | undefined)[]) => {
    const hay = parts.filter(Boolean).join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const inTime = (iso: string) => {
    if (!f.from && !f.to) return true;
    const t = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).getTime();
    return (!f.from || t >= new Date(`${f.from}T00:00:00`).getTime()) && (!f.to || t <= new Date(`${f.to}T23:59:59.999`).getTime());
  };
  const inAmount = (n: number) => (f.min === undefined || n >= f.min) && (f.max === undefined || n <= f.max);
  const shopId = f.shop === 'all' ? undefined : SHOP_ID[f.shop];
  const inShop = (id: string) => !shopId || id === shopId;
  const shopName = (id: string) => data.outlets.find((o: Outlet) => o.id === id)?.shortName ?? '';

  interface Hit extends AskRow {
    at: string;
    value: number;
  }
  let hits: Hit[] = [];
  let valueWord = 'in total';
  /** Part of the bills that is still to be paid; other pages may leave it out. */
  let unpaid = 0;

  if (f.about === 'products') {
    const places = data.outlets.filter((o) => (shopId ? o.id === shopId : true));
    const shops = shopId ? places : places.filter((o) => !o.isWarehouse);
    hits = data.products
      .filter((p) => {
        const total = places.reduce((s, o) => s + (p.stock[o.id] ?? 0), 0);
        const level = p.reorderLevel ?? data.settings.lowStockLevel;
        const stockFits =
          f.stock === 'any' || (f.stock === 'out' && total <= 0) || (f.stock === 'in' && total > 0) || (f.stock === 'low' && shops.some((o) => (p.stock[o.id] ?? 0) <= level));
        return stockFits && inAmount(p.price) && has(p.name, p.brand, p.colour, p.materialType, p.category, p.barcode);
      })
      .map((p) => {
        const qty = round2(places.reduce((s, o) => s + (p.stock[o.id] ?? 0), 0));
        return {
          id: p.id,
          title: p.name,
          sub: places.map((o) => `${o.shortName}: ${p.stock[o.id] ?? 0}`).join(' · '),
          right: `${money(p.price)} / ${p.baseUnit}`,
          at: '',
          // Biggest and smallest go by price; a total is the value of the stock.
          value: f.show === 'total' ? round2(qty * p.costPrice) : p.price,
        };
      });
    valueWord = 'of stock at cost';
  } else if (f.about === 'bills') {
    const bills = data.orders.filter(
      (o) =>
        o.status !== 'cancelled' &&
        inShop(o.outletId) &&
        inTime(o.createdAt) &&
        inAmount(o.total) &&
        (f.status === 'any' || o.status === (f.status === 'unpaid' ? 'pending' : f.status)) &&
        (f.method === 'any' || o.method === f.method || (o.method === 'split' && ({ cash: o.paid.cash, card: o.paid.card, bank_transfer: o.paid.bankTransfer, cheque: o.paid.cheque }[f.method] ?? 0) > 0)) &&
        (f.show === 'top_products' || has(o.invoiceNo, o.customerName, o.customerPhone, o.cashierName, o.note, ...o.lines.map((l) => `${l.name} ${l.colour ?? ''}`)))
    );
    if (f.status === 'any' && f.show !== 'top_products') unpaid = round2(bills.filter((o) => o.status === 'pending').reduce((s, o) => s + o.total, 0));
    if (f.show === 'top_products') {
      const sold = new Map<string, Hit & { qty: number; unit: string }>();
      for (const o of bills)
        for (const l of o.lines) {
          if (!has(l.name, l.brand, l.colour, l.category)) continue;
          const h = sold.get(l.productId) ?? { id: l.productId, title: l.name, sub: '', right: '', at: '', value: 0, qty: 0, unit: l.baseUnit };
          h.value = round2(h.value + net(l));
          h.qty = round2(h.qty + l.qty);
          sold.set(l.productId, h);
        }
      hits = [...sold.values()].map((h) => ({ ...h, sub: `${h.qty} ${h.unit} sold`, right: money(h.value) }));
    } else {
      hits = bills.map((o) => {
        const value = round2(f.show === 'profit' ? profit(o) : o.total);
        return { id: o.id, title: o.invoiceNo, sub: `${o.customerName ?? 'Walk-in customer'} · ${dayLabel(o.createdAt)} · ${shopName(o.outletId)}`, right: money(value), at: o.createdAt, value };
      });
    }
    valueWord = f.show === 'profit' ? 'profit before expenses' : 'in sales';
  } else if (f.about === 'customers') {
    hits = data.customers
      .filter((c) => (f.status === 'any' || f.status === 'paid' ? true : c.balance > 0) && (f.status !== 'paid' || c.balance <= 0) && inAmount(c.balance) && has(c.name, c.companyName, c.phone, c.address, c.notes))
      .map((c) => ({ id: c.id, title: c.companyName ? `${c.name} (${c.companyName})` : c.name, sub: c.phone, right: c.balance > 0 ? `Owes ${money(c.balance)}` : 'Owes nothing', at: c.createdAt, value: c.balance }));
    valueWord = 'owed to you';
  } else if (f.about === 'suppliers') {
    hits = data.suppliers
      .filter((s) => (f.status === 'unpaid' || f.status === 'credit' ? s.balance > 0 : true) && inAmount(s.balance) && has(s.name, s.contactPerson, s.phone, s.materialsSupplied))
      .map((s) => ({ id: s.id, title: s.name, sub: `${s.contactPerson} · ${s.phone}`, right: s.balance > 0 ? `Due ${money(s.balance)}` : 'Settled', at: s.createdAt, value: s.balance }));
    valueWord = 'owed to suppliers';
  } else if (f.about === 'papers') {
    hits = data.papers
      .map((p) => {
        const order = p.orderId ? data.orders.find((o) => o.id === p.orderId) : undefined;
        const lines = p.lines.reduce((s, l) => s + l.qty * l.price, 0);
        const value = round2(order?.total ?? Math.max(0, lines * (1 + p.vat / 100) - p.discount));
        const status = order ? (order.status === 'pending' ? 'unpaid' : order.status) : p.orderId ? 'cancelled' : p.status;
        return { p, value, status, number: order?.invoiceNo ?? p.number };
      })
      .filter(({ p, value, status, number }) => inShop(p.outletId) && inTime(p.date) && inAmount(value) && (f.status === 'any' || status === f.status) && has(number, p.kind, p.customerName, p.customerPhone, ...p.lines.map((l) => l.name)))
      .map(({ p, value, number }) => ({ id: p.id, title: number, sub: `${p.kind === 'invoice' ? 'Invoice' : 'Quotation'} · ${p.customerName || 'Customer'} · ${dayLabel(p.date)}`, right: money(value), at: p.date, value }));
  } else if (f.about === 'expenses') {
    hits = data.expenses
      .filter((e) => inShop(e.outletId) && inTime(e.date) && inAmount(e.amount) && has(e.description, e.category, e.voucherNo))
      .map((e) => ({ id: e.id, title: e.description, sub: `${e.category} · ${dayLabel(e.date)} · ${shopName(e.outletId)}`, right: money(e.amount), at: e.date, value: e.amount }));
    valueWord = 'spent';
  } else {
    hits = data.purchaseOrders
      .filter((o) => o.status !== 'cancelled' && inShop(o.outletId) && inTime(o.createdAt))
      .map((o) => {
        const value = round2(o.lines.reduce((s, l) => s + l.qtyOrdered * l.unitCost, 0));
        const supplier = data.suppliers.find((s) => s.id === o.supplierId)?.name ?? '';
        return { o, value, supplier };
      })
      .filter(({ o, value, supplier }) => inAmount(value) && has(o.poNo, supplier, ...o.lines.map((l) => l.name)))
      .map(({ o, value, supplier }) => ({ id: o.id, title: o.poNo, sub: `${supplier} · ${dayLabel(o.createdAt)}`, right: money(value), at: o.createdAt, value }));
    valueWord = 'ordered';
  }

  const found = hits.length;
  const total = round2(hits.reduce((s, h) => s + h.value, 0));
  const [one, many] = NOUN[f.about];
  const noun = f.show === 'top_products' ? (found === 1 ? 'product sold' : 'products sold') : found === 1 ? one : many;
  const byAmount = f.show === 'top_products' && f.sort !== 'lowest' ? 'highest' : f.sort;
  hits.sort((a, b) => (byAmount === 'highest' ? b.value - a.value : byAmount === 'lowest' ? a.value - b.value : byAmount === 'oldest' ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)));

  const plain = f.show === 'list' && (f.about === 'products' || total === 0);
  const main = !found
    ? 'Nothing matches.'
    : f.show === 'count' || plain
      ? `${found.toLocaleString('en-LK')} ${noun}`
      : f.show === 'list'
        ? `${found.toLocaleString('en-LK')} ${noun}, ${money(total)} ${valueWord}`
        : f.show === 'top_products'
          ? `${hits[0].title} ${byAmount === 'lowest' ? 'sold least' : 'sold most'}, ${hits[0].right}`
          : `${money(total)} ${valueWord}, from ${found.toLocaleString('en-LK')} ${noun}`;

  const answer = unpaid > 0 ? `${main} (includes ${money(unpaid)} not paid yet)` : main;

  const time = f.from && f.to ? (f.from === f.to ? dayLabel(f.from) : `${dayLabel(f.from)} to ${dayLabel(f.to)}`) : f.from ? `since ${dayLabel(f.from)}` : f.to ? `up to ${dayLabel(f.to)}` : '';
  const understood = [
    many[0].toUpperCase() + many.slice(1),
    f.text && `"${f.text}"`,
    f.about !== 'customers' && f.about !== 'suppliers' && (shopId ? shopName(shopId) : ''),
    f.about === 'products' ? { any: '', low: 'running low', out: 'none left', in: 'in stock' }[f.stock] : f.about === 'customers' && f.status === 'credit' ? 'owing money' : STATUS_WORD[f.status],
    f.about === 'bills' && f.method !== 'any' && `paid by ${f.method.replace('_', ' ')}`,
    !['products', 'customers', 'suppliers'].includes(f.about) && time,
    f.min !== undefined && `from ${money(f.min)}`,
    f.max !== undefined && `up to ${money(f.max)}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return { about: f.show === 'top_products' ? 'products' : f.about, understood, answer, found, rows: hits.slice(0, f.limit ?? 20).map(({ id, title, sub, right }) => ({ id, title, sub, right })) };
};
