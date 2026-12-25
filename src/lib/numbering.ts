import type { NumberRule, Outlet, SalesPaper, StoreData } from '../types/pos';

/* Numbers of bills, invoices and quotations. A shop's bills and invoices share one series. */

const two = (n: number) => String(n).padStart(2, '0');
const fill = (prefix: string, d: Date) =>
  prefix
    .replace(/\{YYYY\}/g, String(d.getFullYear()))
    .replace(/\{YY\}/g, String(d.getFullYear()).slice(-2))
    .replace(/\{MM\}/g, two(d.getMonth() + 1))
    .replace(/\{DD\}/g, two(d.getDate()));

/** What the system uses when the owner has not chosen a format: it starts again at 001 every day. */
export const defaultRule = (o: Outlet, kind: SalesPaper['kind']): NumberRule => ({
  prefix: `${kind === 'quotation' ? 'QT-' : ''}${o.code}-{YY}{MM}{DD}-`,
  start: 1,
  digits: 3,
});

export const ruleOf = (o: Outlet, kind: SalesPaper['kind']) => o.numbering?.[kind] ?? defaultRule(o, kind);

/** Every number already used for this kind of paper. */
export const usedNumbers = (s: Pick<StoreData, 'orders' | 'papers'>, kind: SalesPaper['kind']) => [
  ...(kind === 'invoice' ? s.orders.map((o) => o.invoiceNo) : []),
  ...s.papers.filter((p) => p.kind === kind && !p.orderId).map((p) => p.number),
];

export const numberFormat = (rule: NumberRule, at = new Date()) => {
  const prefix = fill(rule.prefix, at);
  return { prefix, format: (n: number) => `${prefix}${String(n).padStart(rule.digits, '0')}` };
};

/** The number after the highest one used, but never below the start number. */
export const nextSeq = (rule: NumberRule, used: string[], at = new Date()) => {
  const { prefix } = numberFormat(rule, at);
  const highest = used.reduce((m, no) => {
    const rest = no.startsWith(prefix) ? no.slice(prefix.length) : '';
    return /^\d+$/.test(rest) ? Math.max(m, Number(rest)) : m;
  }, 0);
  return Math.max(rule.start, highest + 1);
};

/** Two devices can hand out the same number while offline; the later one then gets a letter. */
export const unusedNumber = (no: string, used: string[]) => {
  if (!used.includes(no)) return no;
  for (let i = 1; i < 26; i++) {
    const next = `${no}-${String.fromCharCode(65 + i)}`;
    if (!used.includes(next)) return next;
  }
  return no;
};
