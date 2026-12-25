import type { StoreData } from '../types/pos';

/*
 * The figures for the owner's emails: this month and the last one per shop, and what is running low.
 * Same rules as Monthly Reports: every bill except cancelled ones, without VAT.
 */

const SENT = 'deenleather.digest';
const EVERY = 15 * 60_000;
const MAX_LOW = 100;
const round2 = (n: number) => Math.round(n * 100) / 100;
const monthOf = (iso: string) => {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export const makeDigest = (data: StoreData, now = new Date()) => {
  const shops = data.outlets.filter((o) => !o.isWarehouse);
  const keys = [new Date(now.getFullYear(), now.getMonth() - 1, 1), now].map((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  const months = Object.fromEntries(
    keys.map((key) => {
      const orders = data.orders.filter((o) => o.status !== 'cancelled' && monthOf(o.createdAt) === key);
      const expenses = data.expenses.filter((e) => monthOf(e.date) === key);
      const sold = new Map<string, { name: string; amount: number }>();
      for (const l of orders.flatMap((o) => o.lines)) {
        const gross = l.qty * (l.customPrice ?? l.unitPrice);
        const net = Math.max(0, gross - (l.discountAmount ? Math.min(gross, l.discountAmount) : gross * (l.discountPercent / 100)));
        const s = sold.get(l.productId) ?? { name: l.name, amount: 0 };
        s.amount = round2(s.amount + net);
        sold.set(l.productId, s);
      }
      return [
        key,
        {
          shops: shops.map((shop) => {
            const mine = orders.filter((o) => o.outletId === shop.id);
            const sales = mine.reduce((s, o) => s + o.total - o.tax, 0);
            return {
              name: shop.shortName,
              bills: mine.length,
              sales: round2(sales),
              profit: round2(sales - mine.reduce((s, o) => s + o.lines.reduce((c, l) => c + l.qty * l.costPrice, 0), 0)),
              expenses: round2(expenses.filter((e) => e.outletId === shop.id).reduce((s, e) => s + e.amount, 0)),
              unpaid: round2(mine.filter((o) => o.status === 'pending').reduce((s, o) => s + o.total, 0)),
            };
          }),
          top: [...sold.values()].sort((a, b) => b.amount - a.amount).slice(0, 5),
        },
      ];
    })
  );
  const low = data.products
    .flatMap((p) =>
      shops
        .filter((o) => (p.stock[o.id] ?? 0) <= (p.reorderLevel ?? data.settings.lowStockLevel))
        .map((o) => ({ key: `${p.id}@${o.id}`, name: p.name, shop: o.shortName, qty: p.stock[o.id] ?? 0, left: `${p.stock[o.id] ?? 0} ${p.baseUnit}` }))
    )
    .sort((a, b) => a.qty - b.qty);
  return { months, low: low.slice(0, MAX_LOW).map(({ qty: _, ...l }) => l), lowCount: low.length };
};

/** Sends the figures when they changed, at most every 15 minutes. Call it only when this device is fully synced. */
export const sendDigest = async (data: StoreData, post: (body: string) => Promise<unknown>) => {
  const last = JSON.parse(localStorage.getItem(SENT) ?? '{}') as { at?: number; body?: string };
  if (last.at && Date.now() - last.at < EVERY) return;
  const body = JSON.stringify(makeDigest(data));
  if (body !== last.body) await post(body);
  localStorage.setItem(SENT, JSON.stringify({ at: Date.now(), body }));
};
