import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff, Printer, Share2, ShoppingBag } from 'lucide-react';
import type { CartLine, Order, Product } from '../types/pos';
import { useStore } from '../context/StoreContext';
import { dateTime, lkr } from '../lib/format';
import { getEffectiveUnitPrice, lineNet } from '../lib/totals';
import { directPrinting, openCashDrawer, printReceiptDirect } from '../lib/printer';
import { Badge, Button, cx, Modal, PrintPortal, useToast } from './ui';

const money = (n: number) => n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const methodLabel: Record<Order['method'], string> = {
  cash: 'Cash',
  card: 'Card',
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
  credit: 'Store Credit (Account)',
  split: 'Split Payment',
};

/** Name printed for a bill line; in SKU-only mode the product code stands in for the material name. */
const lineLabel = (l: CartLine, products: Product[], hideNames?: boolean) =>
  hideNames ? `SKU: ${products.find((p) => p.id === l.productId)?.barcode ?? l.productId}` : l.name;

const lineDiscountNote = (l: CartLine) =>
  l.discountAmount ? `−${money(l.discountAmount)}` : l.discountPercent > 0 ? `−${l.discountPercent}%` : '';

export const PaymentBadge: React.FC<{ order: Order }> = ({ order }) => (
  <Badge
    tone={
      order.status === 'pending'
        ? 'bad'
        : order.status === 'credit'
        ? 'warn'
        : order.method === 'card'
        ? 'brand'
        : 'good'
    }
  >
    {order.status === 'pending'
      ? 'Unpaid / Pending'
      : order.status === 'credit'
      ? 'On Credit'
      : order.method === 'card'
      ? 'Card'
      : order.method === 'bank_transfer'
      ? 'Bank Transfer'
      : order.method === 'cheque'
      ? 'Cheque'
      : order.method === 'split'
      ? 'Split'
      : 'Cash'}
  </Badge>
);

export const ReceiptView: React.FC<{ order: Order; format?: 'thermal' | 'a4'; hideNames?: boolean }> = ({ order, format = 'thermal', hideNames }) => {
  const { outlets, settings, products } = useStore();
  const outlet = outlets.find((o) => o.id === order.outletId) || outlets[0];

  const Row = ({ l, r, bold }: { l: React.ReactNode; r: React.ReactNode; bold?: boolean }) => (
    <div className={`flex justify-between gap-3 ${bold ? 'font-bold' : ''}`}>
      <span>{l}</span>
      <span className="tabular-nums">{r}</span>
    </div>
  );

  if (format === 'a4') {
    return (
      <div className="mx-auto w-full max-w-2xl min-w-[320px] bg-white p-4 text-xs text-slate-800 shadow-lg sm:p-8 print:m-0 print:p-0 print:shadow-none">
        {/* A4 Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
          <div>
            <h1 className="font-brand text-2xl font-bold tracking-tight text-slate-900">{outlet.brand ?? settings.businessName}</h1>
            <p className="text-slate-500">{settings.tagline || 'Leather, Upholstery & Carpet Specialists'}</p>
            <p className="mt-1 text-slate-600">Address: {outlet.address}</p>
            <p className="text-slate-600">Tel: {outlet.phone}</p>
          </div>
          <div className="text-right">
            <span className="inline-block rounded-lg bg-brand-50 px-3 py-1 font-mono text-sm font-bold text-brand-700 ring-1 ring-brand-200">
              INVOICE / BILL
            </span>
            <div className="mt-2 text-base font-bold text-slate-900">{order.invoiceNo}</div>
            <div className="text-slate-500">Date: {dateTime(order.createdAt)}</div>
            <div className="mt-1 font-semibold text-slate-700">Cashier: {order.cashierName}</div>
          </div>
        </div>

        {/* Customer details */}
        <div className="my-4 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
          <div className="font-bold text-slate-700">Billed To:</div>
          <div className="text-sm font-semibold text-slate-900">{order.customerName || 'Walk-in Retail Customer'}</div>
          {order.customerPhone && <div className="text-slate-500">Phone: {order.customerPhone}</div>}
        </div>

        {/* Line items table */}
        <table className="w-full text-left border-collapse my-4">
          <thead>
            <tr className="border-b border-slate-300 bg-slate-100/70 text-[11px] font-bold uppercase text-slate-600">
              <th className="p-2">Item Description</th>
              <th className="p-2 text-center">Cut / Measurement</th>
              <th className="p-2 text-right">Unit Rate</th>
              <th className="p-2 text-right">Net Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {order.lines.map((l, idx) => (
              <tr key={idx}>
                <td className="p-2">
                  <div className="font-bold text-slate-900">{lineLabel(l, products, hideNames)}</div>
                  {!hideNames && (
                    <div className="text-[11px] text-slate-500">
                      {l.brand} {l.colour ? `· ${l.colour}` : ''}
                    </div>
                  )}
                </td>
                <td className="p-2 text-center">
                  <span className="font-bold text-brand-700">{l.displayQtyString}</span>
                  {l.soldUnit !== l.baseUnit && (
                    <div className="text-[10px] text-slate-400">({l.qty} {l.baseUnit}s)</div>
                  )}
                </td>
                <td className="p-2 text-right tabular-nums">
                  {lkr(getEffectiveUnitPrice(l))}
                  {lineDiscountNote(l) && <span className="text-emerald-600 block text-[10px]">{lineDiscountNote(l)}</span>}
                </td>
                <td className="p-2 text-right font-bold text-slate-900 tabular-nums">
                  {lkr(lineNet(l))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <div className="flex justify-end pt-2">
          <div className="w-64 space-y-1.5 text-right border-t border-slate-300 pt-3">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal:</span>
              <span className="tabular-nums">{lkr(order.subtotal)}</span>
            </div>
            {order.discount > 0 && (
              <div className="flex justify-between text-emerald-600 font-semibold">
                <span>Discount:</span>
                <span className="tabular-nums">−{lkr(order.discount)}</span>
              </div>
            )}
            {order.tax > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>VAT:</span>
                <span className="tabular-nums">{lkr(order.tax)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-900 pt-2 text-base font-bold text-slate-900">
              <span>TOTAL DUE:</span>
              <span className="tabular-nums">{lkr(order.total)}</span>
            </div>
            <div className="flex justify-between text-xs text-slate-600 pt-1">
              <span>Settlement:</span>
              <span className="font-semibold capitalize">{methodLabel[order.method]}</span>
            </div>
          </div>
        </div>

        {order.note && (
          <div className="mt-6 rounded-xl bg-amber-50 p-3 text-xs italic text-amber-900 ring-1 ring-amber-200">
            <strong>Notes / Instructions: </strong> {order.note}
          </div>
        )}

        <div className="mt-8 border-t border-dashed border-slate-300 pt-4 text-center text-xs text-slate-500">
          <p>{settings.receiptFooter}</p>
          <p className="mt-1 font-semibold text-slate-700">Thank you for your business! {outlet.brand ?? settings.businessName}.</p>
        </div>
      </div>
    );
  }

  // Thermal 80mm / 58mm Receipt View
  return (
    <div
      className="mx-auto bg-white px-4 py-5 text-[11px] leading-snug text-black shadow-[0_8px_30px_-12px_rgb(0_0_0/0.25)] print:mx-0 print:shadow-none font-mono"
      style={{ width: settings.paperWidth === '80mm' ? '76mm' : '52mm' }}
    >
      <div className="space-y-0.5 border-b border-dashed border-neutral-400 pb-3 text-center">
        <div className="font-brand text-base font-bold tracking-wide">{outlet.brand ?? settings.businessName}</div>
        {outlet.shortName !== outlet.brand && <div className="text-[10px] uppercase tracking-wider text-neutral-600">{outlet.shortName}</div>}
        <div>Address: {outlet.address}</div>
        <div>Tel: {outlet.phone}</div>
      </div>

      <div className="space-y-0.5 border-b border-dashed border-neutral-400 py-2.5">
        <Row l="Invoice:" r={order.invoiceNo} />
        <Row l="Date:" r={dateTime(order.createdAt)} />
        <Row l="Cashier:" r={order.cashierName} />
        {order.customerName && <Row l="Customer:" r={order.customerName} />}
        {order.status === 'pending' && (
          <div className="my-1 rounded bg-neutral-100 p-1 text-center font-bold text-rose-600 uppercase">
            *** NOT PAID YET ***
          </div>
        )}
      </div>

      {/* Items with cut details */}
      <div className="space-y-2 border-b border-dashed border-neutral-400 py-2.5">
        {order.lines.map((l, i) => (
          <div key={i}>
            <div className="font-semibold line-clamp-1">{lineLabel(l, products, hideNames)}</div>
            <div className="flex justify-between text-neutral-600 text-[10px]">
              <span>
                {l.displayQtyString} @ {money(getEffectiveUnitPrice(l))}
                {lineDiscountNote(l) && ` (${lineDiscountNote(l)})`}
              </span>
              <span className="font-semibold text-black">{money(lineNet(l))}</span>
            </div>
            {l.soldUnit !== l.baseUnit && (
              <div className="text-[9px] text-neutral-500">
                (Equivalent: {l.qty} {l.baseUnit}s)
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="space-y-0.5 border-b border-dashed border-neutral-400 py-2.5">
        <Row l="Subtotal:" r={money(order.subtotal)} />
        {order.discount > 0 && <Row l="Discount:" r={`−${money(order.discount)}`} />}
        {order.tax > 0 && <Row l="VAT:" r={money(order.tax)} />}
        <div className="mt-1.5 flex justify-between border-t border-black pt-1.5 text-[13px] font-bold">
          <span>TOTAL:</span>
          <span className="tabular-nums">LKR {money(order.total)}</span>
        </div>
      </div>

      <div className="space-y-0.5 border-b border-dashed border-neutral-400 py-2.5">
        <Row l="Payment:" r={methodLabel[order.method]} />
        {order.paid.cash > 0 && <Row l="Cash Tendered:" r={money(order.tendered)} />}
        {order.paid.card > 0 && <Row l={`Card (${order.cardType || 'Slip'}):`} r={money(order.paid.card)} />}
        {(order.paid.bankTransfer ?? 0) > 0 && (
          <Row l={`Bank (${order.bankName || 'Direct'}):`} r={money(order.paid.bankTransfer ?? 0)} />
        )}
        {(order.paid.cheque ?? 0) > 0 && (
          <Row l={`Cheque${order.chequeNo ? ` #${order.chequeNo}` : ''}:`} r={money(order.paid.cheque ?? 0)} />
        )}
        {order.paid.credit > 0 && <Row l="On Store Credit:" r={money(order.paid.credit)} />}
        {order.change > 0 && <Row l="Change Given:" r={money(order.change)} bold />}
      </div>

      {order.note && (
        <div className="border-b border-dashed border-neutral-400 py-2 text-[10px] italic">
          <strong>Note: </strong>
          {order.note}
        </div>
      )}

      <p className="pt-3 text-center text-[10px] text-neutral-600">{settings.receiptFooter}</p>
    </div>
  );
};

/** Sends a bill to this device's receipt printer (USB / network), or opens the print dialog. */
export const useReceiptPrinter = () => {
  const { outlets, settings, products } = useStore();
  const toast = useToast();
  return useCallback(
    async (order: Order, opts: { hideNames?: boolean; openDrawer?: boolean; format?: 'thermal' | 'a4' } = {}) => {
      if (opts.format === 'a4' || !directPrinting()) {
        window.print();
        return;
      }
      const outlet = outlets.find((o) => o.id === order.outletId) ?? outlets[0];
      try {
        await printReceiptDirect(order, { outlet, settings, products, hideNames: opts.hideNames }, opts.openDrawer);
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Printer not reachable', 'error');
      }
    },
    [outlets, settings, products, toast]
  );
};

export const ReceiptModal: React.FC<{ order: Order; onClose: () => void; autoPrint?: boolean; openDrawer?: boolean }> = ({
  order,
  onClose,
  autoPrint,
  openDrawer,
}) => {
  const { settings, products, outlets } = useStore();
  const toast = useToast();
  const print = useReceiptPrinter();
  const [format, setFormat] = useState<'thermal' | 'a4'>('thermal');
  const [hideNames, setHideNames] = useState(settings.hideProductNamesOnBill ?? false);

  const handlePrint = () => print(order, { hideNames, format });

  // Right after a sale: print automatically if set, and open the cash drawer when this device has one.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (autoPrint && directPrinting()) {
      print(order, { hideNames, openDrawer });
      return;
    }
    if (autoPrint) window.setTimeout(() => window.print(), 300);
    if (openDrawer) openCashDrawer().catch((e) => toast(e instanceof Error ? e.message : 'Cash drawer not reachable', 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shareWhatsApp = () => {
    const shop = outlets.find((o) => o.id === order.outletId)?.brand ?? settings.businessName;
    const text = `*${shop.toUpperCase()} - BILL RECEIPT*\n` +
      `Invoice: ${order.invoiceNo}\n` +
      `Date: ${dateTime(order.createdAt)}\n` +
      `Customer: ${order.customerName || 'Retail Customer'}\n\n` +
      `*ITEMS:*\n` +
      order.lines.map((l) => `• ${lineLabel(l, products, hideNames)}: ${l.displayQtyString} = LKR ${money(lineNet(l))}`).join('\n') +
      `\n\n*TOTAL: LKR ${money(order.total)}*\n` +
      `Status: ${order.status.toUpperCase()}\n` +
      `Payment: ${methodLabel[order.method]}\n\n` +
      `Thank you for shopping at ${shop}!`;

    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  return (
    <Modal
      open
      onClose={onClose}
      width="max-w-2xl"
      title={`Bill Receipt: ${order.invoiceNo}`}
      icon={ShoppingBag}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setFormat('thermal')}
              className={cx('rounded-lg px-2.5 py-1 text-xs font-bold', format === 'thermal' ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700')}
            >
              Thermal Roll
            </button>
            <button
              onClick={() => setFormat('a4')}
              className={cx('rounded-lg px-2.5 py-1 text-xs font-bold', format === 'a4' ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700')}
            >
              A4 Invoice
            </button>
            <button
              onClick={() => setHideNames((h) => !h)}
              title="Print product codes instead of material names"
              className={cx(
                'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold',
                hideNames ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-700'
              )}
            >
              <EyeOff className="size-3.5" />
              SKU only
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" icon={Share2} onClick={shareWhatsApp}>
              WhatsApp
            </Button>
            <Button size="sm" variant="primary" icon={Printer} onClick={handlePrint}>
              Print Receipt
            </Button>
          </div>
        </div>
      }
    >
      <div className="paper flex justify-center overflow-x-auto rounded-2xl bg-slate-100/50 p-2 sm:p-4">
        <ReceiptView order={order} format={format} hideNames={hideNames} />
      </div>

      <PrintPortal>
        <ReceiptView order={order} format={format} hideNames={hideNames} />
      </PrintPortal>
    </Modal>
  );
};
