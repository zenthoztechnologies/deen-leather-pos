import { shopLogo } from '../data/logos';
import type { CartLine, Letterhead, MeasurementUnit, Order, Outlet, PaperLine, PaperStatus, Product, SalesPaper, Settings } from '../types/pos';
import { METHOD_LABEL } from './bills';
import { unitShort } from './conversions';
import { cartTotals, getEffectiveUnitPrice, lineGross, type Totals } from './totals';

/*
 * Invoices and quotations. An invoice either belongs to a sale (a bill), and then always shows that
 * sale's items and payment, or stands on its own. Only the sale counts in stock, reports and tax.
 */

/** What a shop's papers show, with the shop's own details where the owner has not set anything. */
export const letterheadOf = (o: Outlet, settings: Settings): Required<Letterhead> => ({
  // Only the name: the address is on the other side of the header.
  name: o.brand ?? o.name.split(' – ')[0],
  tagline: settings.tagline,
  address: o.address,
  phone: o.phone,
  email: '',
  website: '',
  regNo: '',
  logo: shopLogo(o.id) ?? '',
  signature: '',
  signedBy: '',
  footer: 'Thank you for your business.',
  bank: '',
  invoiceTerms: '',
  quotationTerms: 'Prices are valid until the date shown above.',
  colour: '#9a3412',
  ...Object.fromEntries(Object.entries(o.letterhead ?? {}).filter(([, v]) => v !== undefined)),
});

const isUnit = (u: string): u is MeasurementUnit => ['meter', 'yard', 'foot', 'inch', 'sq.ft', 'pcs', 'pkt', 'roll', 'noz', 'dozen', 'bundle', 'set', 'sheet', 'can', 'spool'].includes(u);

/** A line as the till knows it, so papers and sales are always added up the same way. */
export const toCartLine = (l: PaperLine, products: Product[], vat: number): CartLine => {
  const p = products.find((x) => x.id === l.productId);
  const unit: MeasurementUnit = p?.baseUnit ?? (isUnit(l.unit) ? l.unit : 'pcs');
  return {
    lineId: l.id,
    productId: p?.id ?? `other-${l.id}`,
    name: l.name,
    brand: p?.brand ?? '',
    category: p?.category ?? 'Adhesives & Tools',
    colour: p?.colour,
    imageUrl: p?.imageUrl,
    baseUnit: unit,
    soldUnit: unit,
    inputQty: l.qty,
    qty: l.qty,
    displayQtyString: `${l.qty} ${unitShort(l.unit)}`,
    unitPrice: l.price,
    costPrice: p?.costPrice ?? 0,
    taxRate: vat,
    discountPercent: 0,
  };
};

export interface PaperView {
  number: string;
  paper: SalesPaper;
  head: Required<Letterhead>;
  title: string;
  lines: { name: string; qty: string; rate: number; amount: number }[];
  totals: Totals;
  /** How it was paid, for an invoice of a settled sale. */
  payment?: string;
  /** Still to be paid; not shown on quotations. */
  due?: number;
  status: PaperStatus;
}

/** For an invoice made from a sale, the sale decides whether it is paid. */
export const paperStatus = (paper: SalesPaper, order: Order | undefined): PaperStatus => {
  // Its bill was deleted.
  if (paper.orderId && !order) return 'cancelled';
  if (paper.orderId && order) return order.status === 'pending' ? 'unpaid' : order.status;
  return paper.status;
};

export const paperTotals = (paper: SalesPaper, order: Order | undefined, products: Product[]): Totals =>
  order
    ? { items: order.lines.length, subtotal: order.subtotal, discount: order.discount, tax: order.tax, total: order.total }
    : cartTotals(paper.lines.map((l) => toCartLine(l, products, paper.vat)), { cartDiscountAmount: paper.discount });

export const viewOf = (paper: SalesPaper, data: { orders: Order[]; outlets: Outlet[]; products: Product[]; settings: Settings }, hideNames = false): PaperView => {
  const order = paper.orderId ? data.orders.find((o) => o.id === paper.orderId) : undefined;
  const outlet = data.outlets.find((o) => o.id === paper.outletId) ?? data.outlets[0];
  const totals = paperTotals(paper, order, data.products);
  const status = paperStatus(paper, order);
  const cart = order?.lines ?? paper.lines.map((l) => toCartLine(l, data.products, paper.vat));
  const codeOf = (id: string) => `SKU: ${data.products.find((p) => p.id === id)?.barcode ?? id}`;
  return {
    number: order?.invoiceNo ?? paper.number,
    paper,
    head: letterheadOf(outlet, data.settings),
    title: paper.kind === 'invoice' ? 'INVOICE' : 'QUOTATION',
    lines: cart.map((l) => ({
      name: hideNames ? codeOf(l.productId) : l.colour && !l.name.includes(l.colour) ? `${l.name} (${l.colour})` : l.name,
      qty: l.displayQtyString,
      rate: getEffectiveUnitPrice(l),
      amount: lineGross(l),
    })),
    totals,
    payment: order && order.status !== 'pending' ? METHOD_LABEL[order.method] : undefined,
    due: paper.kind === 'quotation' ? undefined : status === 'paid' || status === 'cancelled' ? 0 : status === 'credit' && order ? order.paid.credit : totals.total,
    status,
  };
};

/** The invoice for a sale, with the bill's own number. */
export const paperForOrder = (o: Order): Omit<SalesPaper, 'id' | 'createdAt'> => ({
  kind: 'invoice',
  number: o.invoiceNo,
  outletId: o.outletId,
  date: o.createdAt,
  customerId: o.customerId,
  customerName: o.customerName ?? '',
  customerPhone: o.customerPhone,
  lines: o.lines.map((l, i) => ({ id: String(i), productId: l.productId, name: l.name, qty: l.qty, unit: l.baseUnit, price: getEffectiveUnitPrice(l) })),
  discount: o.discount,
  vat: 0,
  note: o.note,
  status: 'unpaid',
  orderId: o.id,
  slips: [],
  createdBy: o.cashierName,
});

export const STATUS_LABEL: Record<PaperStatus, string> = {
  unpaid: 'Not paid',
  credit: 'On credit',
  paid: 'Paid',
  cancelled: 'Cancelled',
  open: 'Open',
  accepted: 'Accepted',
};
