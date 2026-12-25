import type { StockMove, StoreData } from '../types/pos';
import { LOGINS } from '../data/shops';
import { unitShort } from './conversions';

/*
 * What the stock page shows. It opens with only a link, so nothing else goes in here: no prices, costs,
 * customers, suppliers or bill numbers.
 */

const MOVES = 300;

export interface StockView {
  places: { id: string; name: string; warehouse: boolean }[];
  products: { id: string; name: string; colour?: string; unit: string; image?: string; low: number; stock: Record<string, number> }[];
  moves: (Pick<StockMove, 'id' | 'at' | 'by' | 'kind' | 'name' | 'qty' | 'from' | 'to'> & { unit: string })[];
}

export const makeStockView = (data: StoreData): StockView => ({
  places: data.outlets.map((o) => ({ id: o.id, name: o.isWarehouse ? 'Warehouse' : (o.brand ?? o.shortName), warehouse: !!o.isWarehouse })),
  products: data.products.map((p) => ({
    id: p.id,
    name: p.name,
    colour: p.colour,
    unit: unitShort(p.baseUnit),
    image: p.imageUrl?.startsWith('/') ? p.imageUrl : undefined,
    low: p.reorderLevel ?? data.settings.lowStockLevel,
    stock: Object.fromEntries(data.outlets.map((o) => [o.id, p.stock[o.id] ?? 0])),
  })),
  moves: data.moves.slice(0, MOVES).map((m) => ({
    id: m.id,
    at: m.at,
    by: LOGINS.find((l) => l.username === m.by)?.name ?? m.by,
    kind: m.kind,
    name: m.name,
    unit: unitShort(m.unit),
    qty: m.qty,
    from: m.from,
    to: m.to,
  })),
});

let sent = '';
/** Sends it when it changed. Call it only when this device is fully synced. */
export const sendStockView = async (data: StoreData, post: (body: string) => Promise<unknown>) => {
  const body = JSON.stringify(makeStockView(data));
  if (body === sent) return;
  await post(body);
  sent = body;
};
