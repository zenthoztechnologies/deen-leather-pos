import assert from 'node:assert/strict';
import test from 'node:test';
import { makeDigest } from '../src/lib/digest.ts';

test('the email figures follow the Monthly Reports rules', () => {
  const line = { productId: 'p', name: 'Foam', qty: 2, unitPrice: 100, costPrice: 60, discountPercent: 0 };
  const bill = (createdAt, status, outletId = 'a') => ({ createdAt, status, outletId, total: 220, tax: 20, lines: [line] });
  const d = makeDigest(
    {
      settings: { lowStockLevel: 10 },
      outlets: [{ id: 'a', shortName: 'A' }, { id: 'b', shortName: 'B' }, { id: 'w', shortName: 'W', isWarehouse: true }],
      orders: [bill('2026-12-05T10:00:00', 'paid'), bill('2026-12-06T10:00:00', 'pending'), bill('2026-12-07T10:00:00', 'cancelled'), bill('2027-01-01T09:00:00', 'paid', 'b'), bill('2026-11-01T09:00:00', 'paid')],
      expenses: [{ outletId: 'a', date: '2026-12-31', amount: 50 }],
      products: [{ id: 'p', name: 'Foam', baseUnit: 'sheet', stock: { a: 3, b: 11, w: 0 } }],
    },
    new Date('2027-01-01T12:00:00')
  );
  assert.deepEqual(Object.keys(d.months), ['2026-12', '2027-01']);
  assert.deepEqual(d.months['2026-12'].shops[0], { name: 'A', bills: 2, sales: 400, profit: 160, expenses: 50, unpaid: 220 });
  assert.equal(d.months['2027-01'].shops[1].bills, 1);
  assert.deepEqual(d.low, [{ key: 'p@a', name: 'Foam', shop: 'A', left: '3 sheet' }]);
});
