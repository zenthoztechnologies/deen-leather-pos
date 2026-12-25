import type { Order, Product } from '../types/pos';

/*
 * How bills move stock. Stock never goes below zero, so a sale can take less than it sold. Each bill
 * remembers what it really took, and only that goes back when it is changed or deleted.
 */

type Bill = Pick<Order, 'outletId' | 'lines' | 'taken'>;
type Taken = Record<string, number>;

const round2 = (n: number) => Math.round(n * 100) / 100;

const sold = (bill: Bill): Taken => {
  const out: Taken = {};
  for (const l of bill.lines) out[l.productId] = round2((out[l.productId] ?? 0) + l.qty);
  return out;
};
/** Bills made before this was recorded count as having taken everything they sold. */
const takenBy = (bill: Bill): Taken => bill.taken ?? sold(bill);

/** Stock after a bill is made (no "before"), changed, or deleted (no "after"), and what the bill now holds. */
export const moveStock = (products: Product[], before: Bill | undefined, after: Bill | undefined): { products: Product[]; taken: Taken } => {
  const held = before ? takenBy(before) : {};
  const was = before ? sold(before) : {};
  const wants = after ? sold(after) : {};
  const sameShop = before?.outletId === after?.outletId;
  const taken: Taken = {};

  const next = products.map((p) => {
    if (!(p.id in held) && !(p.id in was) && !(p.id in wants)) return p;
    const had = held[p.id] ?? 0;
    const want = wants[p.id] ?? 0;
    const stock = { ...p.stock };
    const at = (id: string) => stock[id] ?? 0;

    if (before && after && sameShop) {
      // Only the difference moves, so changing a note or price leaves the stock alone.
      const more = round2(want - (was[p.id] ?? 0));
      const now = more > 0 ? round2(had + Math.min(more, Math.max(0, at(after.outletId)))) : Math.min(had, want);
      stock[after.outletId] = round2(at(after.outletId) + had - now);
      if (want) taken[p.id] = now;
    } else {
      if (before) stock[before.outletId] = round2(at(before.outletId) + had);
      if (after) {
        const now = Math.min(want, Math.max(0, at(after.outletId)));
        stock[after.outletId] = round2(at(after.outletId) - now);
        if (want) taken[p.id] = now;
      }
    }
    return { ...p, stock };
  });
  return { products: next, taken };
};
