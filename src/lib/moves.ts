import type { Product, StockMove } from '../types/pos';

/*
 * Who moved which stock, and where. It is worked out from the shared list of changes (what the stock was
 * before and after each one), so every device ends up with the same record and nothing can move unseen.
 */

export const MAX_MOVES = 500;
const round2 = (n: number) => Math.round(n * 100) / 100;

type Change = { type: string; set?: number; delta?: number };
const KINDS: Record<string, StockMove['kind']> = {
  addOrder: 'sold',
  editOrder: 'billChanged',
  deleteOrder: 'billDeleted',
  transfer: 'moved',
  receiveGoods: 'delivery',
};
const kindOf = (a: Change, change: number): StockMove['kind'] =>
  KINDS[a.type] ?? (a.type === 'stock' ? (a.set !== undefined ? 'counted' : change > 0 ? 'added' : 'removed') : 'edited');

export const movesBetween = (before: Product[], after: Product[], event: { id: string; user: string; at: string; action: unknown }): StockMove[] => {
  if (before === after) return [];
  const a = event.action as Change;
  const old = new Map(before.map((p) => [p.id, p]));
  const out: StockMove[] = [];
  const add = (p: Product, qty: number, change: number, places: Pick<StockMove, 'from' | 'to'>) =>
    out.push({ id: `${event.id}-${out.length}`, at: event.at, by: event.user, kind: kindOf(a, change), productId: p.id, name: p.name, unit: p.baseUnit, qty, ...places });

  for (const p of after) {
    const was = old.get(p.id);
    if (was === p) continue;
    const changes = [...new Set([...Object.keys(p.stock), ...Object.keys(was?.stock ?? {})])]
      .map((place) => ({ place, change: round2((p.stock[place] ?? 0) - (was?.stock[place] ?? 0)) }))
      .filter((c) => c.change);
    const from = changes.find((c) => c.change < 0);
    const to = changes.find((c) => c.change > 0);
    if (a.type === 'transfer' && from && to) add(p, to.change, to.change, { from: from.place, to: to.place });
    else for (const c of changes) add(p, Math.abs(c.change), c.change, c.change > 0 ? { to: c.place } : { from: c.place });
  }
  return out;
};
