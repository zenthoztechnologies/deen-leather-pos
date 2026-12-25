import assert from 'node:assert/strict';
import test from 'node:test';
import { movesBetween } from '../src/lib/moves.ts';

const product = (stock, id = 'foam') => ({ id, name: id, baseUnit: 'meter', stock });
const event = (action, user = 'owner') => ({ id: 'e1', user, at: '2026-12-25T10:00:00Z', action });
const short = (moves) => moves.map(({ kind, by, qty, from, to }) => ({ kind, by, qty, from, to }));

test('a transfer is one movement between two places', () => {
  const before = [product({ shop: 2, wh: 10 }), product({ shop: 1, wh: 1 }, 'glue')];
  const after = [product({ shop: 6.5, wh: 5.5 }), before[1]];
  assert.deepEqual(short(movesBetween(before, after, event({ type: 'transfer' }))), [{ kind: 'moved', by: 'owner', qty: 4.5, from: 'wh', to: 'shop' }]);
});

test('sales, counts and new products say who, where and how much', () => {
  const at = (n) => [product({ shop: n })];
  assert.deepEqual(short(movesBetween(at(5), at(3), event({ type: 'addOrder' }, 'deen-leather'))), [{ kind: 'sold', by: 'deen-leather', qty: 2, from: 'shop', to: undefined }]);
  assert.deepEqual(short(movesBetween(at(3), at(5), event({ type: 'deleteOrder' }))), [{ kind: 'billDeleted', by: 'owner', qty: 2, from: undefined, to: 'shop' }]);
  assert.equal(movesBetween(at(5), at(9), event({ type: 'stock', set: 9 }))[0].kind, 'counted');
  assert.equal(movesBetween(at(5), at(4), event({ type: 'stock', delta: -1 }))[0].kind, 'removed');
  assert.equal(movesBetween([], at(4), event({ type: 'upsertProduct' }))[0].qty, 4);
});

test('a change that moves no stock is not listed', () => {
  assert.deepEqual(movesBetween([product({ shop: 5 })], [{ ...product({ shop: 5 }), name: 'New name' }], event({ type: 'upsertProduct' })), []);
});
