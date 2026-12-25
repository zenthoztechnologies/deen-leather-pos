import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultRule, nextSeq, numberFormat, unusedNumber, usedNumbers } from '../src/lib/numbering.ts';

const at = new Date(2026, 11, 25);
const next = (rule, used) => numberFormat(rule, at).format(nextSeq(rule, used, at));

test('automatic numbers start at 001 each day', () => {
  const rule = defaultRule({ code: 'DSV' }, 'invoice');
  assert.equal(next(rule, []), 'DSV-261225-001');
  assert.equal(next(rule, ['DSV-261224-009', 'DSV-261225-004', 'DSV-REMOTE-077']), 'DSV-261225-005');
  assert.equal(next(defaultRule({ code: 'KTG' }, 'quotation'), []), 'QT-KTG-261225-001');
});

test('own numbers begin where asked and carry on from the highest one used', () => {
  const rule = { prefix: 'INV-{YYYY}-', start: 500, digits: 4 };
  assert.equal(next(rule, []), 'INV-2026-0500');
  assert.equal(next(rule, ['INV-2026-0500', 'INV-2026-0731', 'INV-2025-9000', 'INV-2026-0900-B']), 'INV-2026-0732');
  assert.equal(next({ prefix: '', start: 1, digits: 1 }, ['41', 'DSV-261225-900']), '42');
});

test('bills and invoices share one series, and a clash gets a letter', () => {
  const s = {
    orders: [{ invoiceNo: 'A-1' }],
    papers: [{ kind: 'invoice', number: 'A-2' }, { kind: 'invoice', number: 'A-1', orderId: 'o' }, { kind: 'quotation', number: 'Q-1' }],
  };
  assert.deepEqual(usedNumbers(s, 'invoice'), ['A-1', 'A-2']);
  assert.deepEqual(usedNumbers(s, 'quotation'), ['Q-1']);
  assert.equal(unusedNumber('A-2', ['A-1', 'A-2', 'A-2-B']), 'A-2-C');
  assert.equal(unusedNumber('A-3', ['A-1']), 'A-3');
});
