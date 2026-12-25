import type { CartLine, Order, Shift } from '../types/pos';

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Stable identity of a cart line. New lines carry a unique lineId, so two identical cuts
 * (e.g. two separate 2 m pieces) stay separate and editing a cut keeps the same row.
 * Lines saved before lineId existed fall back to a key built from their contents.
 */
export const lineKey = (l: Pick<CartLine, 'lineId' | 'productId' | 'soldUnit' | 'inputQty' | 'inputInches' | 'customPrice'>) =>
  l.lineId ?? `${l.productId}|${l.soldUnit ?? 'meter'}|${l.inputQty}|${l.inputInches ?? 0}|${l.customPrice ?? ''}`;

export const getEffectiveUnitPrice = (l: CartLine) => (l.customPrice !== undefined && l.customPrice >= 0 ? l.customPrice : l.unitPrice);

export const lineGross = (l: CartLine) => {
  const price = getEffectiveUnitPrice(l);
  return round2(l.qty * price);
};

export const lineDiscount = (l: CartLine) => {
  if (l.discountAmount && l.discountAmount > 0) {
    return round2(Math.min(lineGross(l), l.discountAmount));
  }
  return round2(lineGross(l) * (l.discountPercent / 100));
};
export const lineNet = (l: CartLine) => round2(Math.max(0, lineGross(l) - lineDiscount(l)));
export const lineTax = (l: CartLine) => round2(lineNet(l) * (l.taxRate / 100));
export const lineTotal = (l: CartLine) => round2(lineNet(l) + lineTax(l));

export interface Totals {
  items: number;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  customDiscount?: number;
  isOverridden?: boolean;
}

export const cartTotals = (
  lines: CartLine[],
  options?: { cartDiscountAmount?: number; customTotal?: number }
): Totals => {
  let items = 0, subtotal = 0, lineDisc = 0, tax = 0;
  for (const l of lines) {
    items += 1;
    subtotal += lineGross(l);
    lineDisc += lineDiscount(l);
    tax += lineTax(l);
  }
  subtotal = round2(subtotal);
  lineDisc = round2(lineDisc);
  tax = round2(tax);

  let discount = lineDisc;
  let isOverridden = false;
  let customDiscount = 0;

  if (options?.customTotal !== undefined && options.customTotal >= 0) {
    const standardPreDiscount = round2(subtotal + tax);
    // A bargain can only bring the bill down, never above the normal total.
    const target = round2(Math.min(options.customTotal, round2(subtotal - lineDisc + tax)));
    discount = round2(Math.max(0, standardPreDiscount - target));
    customDiscount = round2(Math.max(0, discount - lineDisc));
    isOverridden = true;
    return {
      items,
      subtotal,
      discount,
      tax,
      total: target,
      customDiscount: customDiscount > 0 ? customDiscount : undefined,
      isOverridden: true,
    };
  } else if (options?.cartDiscountAmount && options.cartDiscountAmount > 0) {
    customDiscount = round2(Math.min(options.cartDiscountAmount, subtotal - lineDisc + tax));
    discount = round2(lineDisc + customDiscount);
  }

  const calculatedTotal = round2(Math.max(0, subtotal - discount + tax));
  return {
    items,
    subtotal,
    discount,
    tax,
    total: calculatedTotal,
    customDiscount: customDiscount > 0 ? customDiscount : undefined,
    isOverridden,
  };
};

/** Profit on an order: net sales (before VAT) minus cost of goods, less any whole-bill discount. */
export const orderProfit = (o: Order) =>
  o.lines.reduce((s, l) => s + lineNet(l) - l.qty * l.costPrice, 0) - (o.customDiscount ?? 0);

export interface ShiftSummary {
  orders: number;
  sales: number;
  cash: number;
  card: number;
  bankTransfer: number;
  cheque: number;
  credit: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
}

export const summarizeShift = (shift: Shift, orders: Order[]): ShiftSummary => {
  let count = 0, sales = 0, cash = 0, card = 0, bankTransfer = 0, cheque = 0, credit = 0;
  for (const o of orders) {
    if (o.shiftId !== shift.id || o.status === 'cancelled') continue;
    count++;
    sales += o.total;
    cash += o.paid.cash || 0;
    card += o.paid.card || 0;
    bankTransfer += o.paid.bankTransfer || 0;
    cheque += o.paid.cheque || 0;
    credit += o.paid.credit || 0;
  }
  const cashIn = shift.movements.filter((m) => m.type === 'in').reduce((s, m) => s + m.amount, 0);
  const cashOut = shift.movements.filter((m) => m.type === 'out').reduce((s, m) => s + m.amount, 0);
  return {
    orders: count,
    sales: round2(sales),
    cash: round2(cash),
    card: round2(card),
    bankTransfer: round2(bankTransfer),
    cheque: round2(cheque),
    credit: round2(credit),
    cashIn: round2(cashIn),
    cashOut: round2(cashOut),
    expectedCash: round2(shift.openingFloat + cash + cashIn - cashOut),
  };
};
