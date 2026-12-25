import assert from 'node:assert/strict';
import test from 'node:test';
import { moveStock } from '../src/lib/stock.ts';

const shop = (a, b = 0) => [{ id: 'foam', stock: { a, b } }, { id: 'glue', stock: { a: 7, b: 7 } }];
const bill = (qty, outletId = 'a', taken) => ({ outletId, lines: [].concat(qty).map((q) => ({ productId: 'foam', qty: q })), ...(taken && { taken }) });
const at = (r, id = 'a') => r.products[0].stock[id];
const make = (products, b) => {
  const r = moveStock(products, undefined, b);
  return { products: r.products, bill: { ...b, taken: r.taken } };
};
const change = (s, b) => {
  const r = moveStock(s.products, s.bill, b);
  return { products: r.products, bill: { ...b, taken: r.taken } };
};

test('deleting a bill puts back only what it took', () => {
  const short = make(shop(3), bill(5));
  assert.equal(at(short), 0);
  assert.deepEqual(short.bill.taken, { foam: 3 });
  assert.equal(at(moveStock(short.products, short.bill, undefined)), 3);

  const normal = make(shop(10), bill([2.5, 1.2]));
  assert.equal(at(normal), 6.3);
  assert.equal(at(moveStock(normal.products, normal.bill, undefined)), 10);
  assert.equal(normal.products[1].stock.a, 7);
});

test('two short bills never add up to more than there was', () => {
  const one = make(shop(3), bill(2));
  const two = make(one.products, bill(2));
  assert.deepEqual([at(two), two.bill.taken.foam], [0, 1]);
  const back = moveStock(two.products, one.bill, undefined);
  assert.equal(at(moveStock(back.products, two.bill, undefined)), 3);
});

test('editing moves only the difference', () => {
  const s = make(shop(3), bill(5));
  // Stock arrives, then only the price or note is changed.
  s.products[0].stock.a = 10;
  assert.equal(at(change(s, bill(5))), 10);
  const more = change(s, bill(7));
  assert.deepEqual([at(more), more.bill.taken.foam], [8, 5]);
  const less = change(s, bill(1));
  assert.deepEqual([at(less), less.bill.taken.foam], [12, 1]);
  const removed = change(s, bill([]));
  assert.deepEqual([at(removed), removed.bill.taken], [13, {}]);
});

test('moving a bill to the other shop, and bills from before this was recorded', () => {
  const s = make(shop(3, 4), bill(5));
  const moved = change(s, bill(5, 'b'));
  assert.deepEqual([at(moved), at(moved, 'b'), moved.bill.taken.foam], [3, 0, 4]);
  assert.equal(at(moveStock(shop(6), bill(4), undefined)), 10);
});
