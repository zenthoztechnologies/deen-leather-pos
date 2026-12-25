import assert from 'node:assert/strict';
import test from 'node:test';
import { answerFrom, cleanFilters } from '../src/lib/ask.ts';

const line = (productId, name, qty, price, cost) => ({ productId, name, qty, unitPrice: price, costPrice: cost, discountPercent: 0, baseUnit: 'meter', displayQtyString: '', brand: '', category: '' });
const bill = (id, day, outletId, status, method, lines, extra) => ({
  id, invoiceNo: id, createdAt: `${day}T10:00:00`, outletId, status, method, lines, cashierName: 'till',
  total: lines.reduce((s, l) => s + l.qty * l.unitPrice, 0), paid: { cash: 0, card: 0, credit: 0 }, ...extra,
});
const data = {
  settings: { lowStockLevel: 10 },
  outlets: [{ id: 'store-kcc', shortName: 'Deen Leather' }, { id: 'store-katugastota', shortName: 'Liberty Rexine' }, { id: 'store-warehouse', shortName: 'Warehouse', isWarehouse: true }],
  products: [
    { id: 'p1', name: 'Brown Rexine', brand: 'X', category: 'Auto', barcode: '1', baseUnit: 'meter', price: 900, costPrice: 500, stock: { 'store-kcc': 4, 'store-katugastota': 50, 'store-warehouse': 100 } },
    { id: 'p2', name: 'Blue Foam', brand: 'Y', category: 'Foam', barcode: '2', baseUnit: 'sheet', price: 2000, costPrice: 1500, stock: { 'store-kcc': 40, 'store-katugastota': 40, 'store-warehouse': 0 } },
  ],
  orders: [
    bill('B1', '2026-12-24', 'store-kcc', 'paid', 'cash', [line('p1', 'Brown Rexine', 2, 900, 500)]),
    bill('B2', '2026-12-24', 'store-katugastota', 'pending', 'cash', [line('p2', 'Blue Foam', 3, 2000, 1500)], { customerName: 'Rizvi' }),
    bill('B3', '2026-12-20', 'store-katugastota', 'paid', 'split', [line('p1', 'Brown Rexine', 1, 900, 500)], { paid: { cash: 400, card: 500, credit: 0 } }),
    bill('B4', '2026-12-24', 'store-kcc', 'cancelled', 'cash', [line('p1', 'Brown Rexine', 99, 900, 500)]),
  ],
  customers: [{ id: 'c1', name: 'Rizvi', phone: '077', balance: 5000, createdAt: '' }, { id: 'c2', name: 'Nimal', phone: '071', balance: 0, createdAt: '' }],
  suppliers: [], papers: [], expenses: [], purchaseOrders: [],
};
const ask = (raw) => answerFrom(cleanFilters(raw), data);
const ids = (raw) => ask(raw).rows.map((r) => r.id);

test('sales are added up for the right shop and days, without cancelled bills', () => {
  assert.match(ask({ about: 'bills', show: 'total', from: '2026-12-24', to: '2026-12-24' }).answer, /^LKR 7,800\.00 in sales, from 2 bills \(includes LKR 6,000\.00 not paid yet\)$/);
  assert.match(ask({ about: 'bills', show: 'total', shop: 'liberty' }).answer, /^LKR 6,900\.00/);
  assert.match(ask({ about: 'bills', show: 'profit', shop: 'deen' }).answer, /^LKR 800\.00 profit/);
  assert.deepEqual(ids({ about: 'bills', status: 'unpaid' }), ['B2']);
  assert.deepEqual(ids({ about: 'bills', method: 'card' }), ['B3']);
  assert.deepEqual(ids({ about: 'bills', sort: 'highest', limit: 1 }), ['B2']);
});

test('products by words, stock and shop; best sellers by money', () => {
  assert.deepEqual(ids({ about: 'products', text: 'brown rexines' }), ['p1']);
  assert.deepEqual(ids({ about: 'products', stock: 'low' }), ['p1']);
  assert.deepEqual(ids({ about: 'products', stock: 'out', shop: 'warehouse' }), ['p2']);
  assert.match(ask({ about: 'products', show: 'total', shop: 'warehouse' }).answer, /^LKR 50,000\.00 of stock/);
  const top = ask({ show: 'top_products' });
  assert.equal(top.about, 'products');
  assert.deepEqual(top.rows.map((r) => r.id), ['p2', 'p1']);
  assert.deepEqual(ids({ about: 'customers', status: 'credit' }), ['c1']);
});

test('odd replies from the AI are made safe', () => {
  assert.deepEqual(cleanFilters({ about: 'passwords', show: 7, from: '2026-13-99', to: 'x', limit: 1e9, min: -4, text: 'a'.repeat(500) }), {
    about: 'products', show: 'list', text: 'a'.repeat(80), shop: 'all', status: 'any', stock: 'any', method: 'any', from: undefined, to: undefined, min: undefined, max: undefined, sort: 'newest', limit: 50,
  });
  assert.equal(cleanFilters(null).about, 'products');
  assert.equal(cleanFilters({ from: '2026-12-31', to: '2026-12-01' }).from, '2026-12-01');
  assert.equal(ask({ about: 'bills', text: 'nothing like this' }).answer, 'Nothing matches.');
});
