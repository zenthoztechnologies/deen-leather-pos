import type { Product, PurchaseLine, PurchaseOrder, Settings } from '../types/pos';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A product's own reorder level, or the shop-wide default from Settings. */
export const reorderLevelOf = (p: Product, settings: Pick<Settings, 'lowStockLevel'>) => p.reorderLevel ?? settings.lowStockLevel;

export const isOpenPo = (po: PurchaseOrder) => po.status === 'ordered' || po.status === 'partial';

export const lineOutstanding = (l: PurchaseLine) => Math.max(0, round2(l.qtyOrdered - l.qtyReceived));

export const poTotal = (po: Pick<PurchaseOrder, 'lines'>) => round2(po.lines.reduce((s, l) => s + l.qtyOrdered * l.unitCost, 0));

/** Quantity already ordered (not yet received) per product for one store or warehouse. */
export const onOrderByProduct = (pos: PurchaseOrder[], outletId: string) => {
  const m = new Map<string, number>();
  for (const po of pos) {
    if (!isOpenPo(po) || po.outletId !== outletId) continue;
    for (const l of po.lines) m.set(l.productId, round2((m.get(l.productId) ?? 0) + lineOutstanding(l)));
  }
  return m;
};

/**
 * How much to order: the product's usual order quantity when set, otherwise enough to bring
 * the store up to three times its reorder level. Stock already on order counts towards it.
 */
export const suggestedOrderQty = (p: Product, stock: number, onOrder: number, settings: Pick<Settings, 'lowStockLevel'>) => {
  if (p.reorderQty && p.reorderQty > 0) return Math.max(0, round2(p.reorderQty - onOrder));
  const target = Math.max(reorderLevelOf(p, settings) * 3, 1);
  return Math.max(0, Math.ceil(target - stock - onOrder));
};

/** Moving weighted-average cost after receiving stock, so profit reports use what stock really cost. */
export const weightedCost = (onHand: number, oldCost: number, qtyIn: number, costIn: number) => {
  const have = Math.max(0, onHand);
  if (have + qtyIn <= 0) return costIn;
  return round2((have * oldCost + qtyIn * costIn) / (have + qtyIn));
};

export const PO_STATUS_LABEL: Record<PurchaseOrder['status'], string> = {
  draft: 'Draft',
  ordered: 'Ordered',
  partial: 'Part received',
  received: 'Received',
  cancelled: 'Cancelled',
};
