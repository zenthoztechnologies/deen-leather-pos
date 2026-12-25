import type { Order, StoreData } from '../types/pos';
import { api, ApiError, signedIn } from './auth';
import { dateTime, lkr } from './format';
import { getEffectiveUnitPrice, lineNet } from './totals';

/*
 * Saves every bill to Google Drive, in the background. A bill made or changed on this device waits in
 * a list here until it is saved, so nothing is lost while the internet is down. Changing a bill
 * replaces its copy. Bills still waiting for payment are saved once they are settled.
 */

const WAITING = 'deenleather.bills';
const MAX_WAITING = 2000;

/** By bill id. "deleted" holds the last version of a bill that no longer exists. */
type Waiting = Record<string, { at: number; deleted?: Order }>;

const read = (): Waiting => {
  try {
    return JSON.parse(localStorage.getItem(WAITING) ?? '{}') as Waiting;
  } catch {
    return {};
  }
};
const write = (w: Waiting) => {
  try {
    localStorage.setItem(WAITING, JSON.stringify(w));
  } catch {
    // Storage full: the sale itself matters more.
  }
};

export const METHOD_LABEL: Record<Order['method'], string> = {
  cash: 'Cash',
  card: 'Card',
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
  credit: 'Store Credit (Account)',
  split: 'Split Payment',
};

export const queueBill = (id: string, deleted?: Order) => {
  if (!signedIn()) return;
  if (deleted?.status === 'pending') return;
  const w = read();
  if (Object.keys(w).length >= MAX_WAITING && !w[id]) return;
  write({ ...w, [id]: { at: Date.now(), ...(deleted && { deleted }) } });
};

const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const billHtml = (o: Order, data: Pick<StoreData, 'outlets' | 'settings'>, deleted: boolean) => {
  const { settings } = data;
  const outlet = data.outlets.find((x) => x.id === o.outletId) ?? data.outlets[0];
  const shop = outlet.brand ?? settings.businessName;
  const p = o.paid;
  const row = (label: string, value: string, bold = false) =>
    `<tr><td>${bold ? `<b>${esc(label)}</b>` : esc(label)}</td><td align="right">${bold ? `<b>${esc(value)}</b>` : esc(value)}</td></tr>`;
  const paid: [string, number | undefined][] = [
    ['Cash', p.cash],
    [o.cardType ? `Card (${o.cardType})` : 'Card', p.card],
    [o.bankName ? `Bank transfer (${o.bankName})` : 'Bank transfer', p.bankTransfer],
    [o.chequeNo ? `Cheque ${o.chequeNo}` : 'Cheque', p.cheque],
    ['On store credit', p.credit],
  ];
  return `<html><head><meta charset="utf-8"></head><body style="font-family:Arial;font-size:10pt">
${deleted ? '<h2 style="color:#b91c1c">DELETED BILL</h2>' : ''}<h1>${esc(shop)}</h1>
<p>${esc(outlet.address)}<br>Tel: ${esc(outlet.phone)}</p>
<p><b>Invoice ${esc(o.invoiceNo)}</b><br>Date: ${esc(dateTime(o.createdAt))}<br>Cashier: ${esc(o.cashierName)}<br>Customer: ${esc(o.customerName || 'Walk-in customer')}${o.customerPhone ? `<br>Phone: ${esc(o.customerPhone)}` : ''}</p>
<table border="1" cellpadding="5" style="border-collapse:collapse;width:100%"><tr><th align="left">Item</th><th>Quantity</th><th align="right">Rate</th><th align="right">Amount</th></tr>
${o.lines.map((l) => `<tr><td>${esc(l.name)}${l.colour ? ` (${esc(l.colour)})` : ''}</td><td align="center">${esc(l.displayQtyString)}</td><td align="right">${esc(lkr(getEffectiveUnitPrice(l)))}</td><td align="right">${esc(lkr(lineNet(l)))}</td></tr>`).join('\n')}</table>
<p></p><table cellpadding="4" style="width:100%">${row('Subtotal', lkr(o.subtotal))}${o.discount > 0 ? row('Discount', `-${lkr(o.discount)}`) : ''}${o.tax > 0 ? row('VAT', lkr(o.tax)) : ''}${row('TOTAL', lkr(o.total), true)}${row('Payment', METHOD_LABEL[o.method])}${paid.map(([label, n]) => (n && n > 0 ? row(label, lkr(n)) : '')).join('')}</table>
${o.note ? `<p><i>Note: ${esc(o.note)}</i></p>` : ''}<p>${esc(settings.receiptFooter)}</p></body></html>`;
};

const save = (o: Order, data: StoreData, deleted: boolean) => {
  const day = new Date(o.createdAt);
  const customer = data.customers.find((c) => c.id === o.customerId);
  return api('/api/bills', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      order: o.id,
      name: `${o.invoiceNo}${o.customerName ? ` ${o.customerName}` : ''}${deleted ? ' (deleted)' : ''}`,
      month: `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}`,
      ...(customer && { customerId: customer.id, customerName: customer.name }),
      html: billHtml(o, data, deleted),
    }),
  });
};

/** Sends the waiting bills one by one. Only one tab on this device does it at a time. */
export const saveBills = async (getData: () => StoreData) => {
  if (!signedIn() || !navigator.onLine || !Object.keys(read()).length) return;
  await navigator.locks.request('save-bills', { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    for (const [id, item] of Object.entries(read())) {
      const order = item.deleted ?? getData().orders.find((o) => o.id === id);
      try {
        if (order && order.status !== 'pending') await save(order, getData(), !!item.deleted);
      } catch (e) {
        // Only a bill the server cannot accept is given up on; anything else is tried again later.
        if (!(e instanceof ApiError && [400, 413].includes(e.status))) return;
      }
      const w = read();
      // Changed again while it was being sent: keep it waiting.
      if (w[id]?.at === item.at) {
        delete w[id];
        write(w);
      }
    }
  });
};
