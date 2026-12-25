import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EyeOff, Printer, Share2, ShoppingBag } from 'lucide-react';
import type { CartLine, Order, Product } from '../types/pos';
import { useStore } from '../context/StoreContext';
import { dateTime } from '../lib/format';
import { getEffectiveUnitPrice, lineNet } from '../lib/totals';
import { directPrinting, openCashDrawer, printReceiptDirect } from '../lib/printer';
import { METHOD_LABEL } from '../lib/bills';
import { paperForOrder, viewOf } from '../lib/documents';
import { PaperPages, PaperPreview, usePageRows } from './PaperPages';
import { Badge, Button, cx, Modal, PrintPortal, useToast } from './ui';

const money = (n: number) => n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const methodLabel = METHOD_LABEL;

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

export const ReceiptView: React.FC<{ order: Order; hideNames?: boolean }> = ({ order, hideNames }) => {
  const { outlets, settings, products } = useStore();
  const outlet = outlets.find((o) => o.id === order.outletId) || outlets[0];

  const Row = ({ l, r, bold }: { l: React.ReactNode; r: React.ReactNode; bold?: boolean }) => (
    <div className={`flex justify-between gap-3 ${bold ? 'font-bold' : ''}`}>
      <span>{l}</span>
      <span className="tabular-nums">{r}</span>
    </div>
  );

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

  const view = useMemo(
    () => viewOf({ ...paperForOrder(order), id: order.id, createdAt: order.createdAt }, { orders: [order], outlets, products, settings }, hideNames),
    [order, outlets, products, settings, hideNames]
  );
  const { pages, ruler } = usePageRows(view);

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
        {format === 'a4' ? <PaperPreview view={view} pages={pages} /> : <ReceiptView order={order} hideNames={hideNames} />}
      </div>

      {format === 'a4' && ruler}
      <PrintPortal>
        {format === 'a4' ? (
          <>
            <style>{'@page { size: A4; margin: 0 }'}</style>
            <PaperPages view={view} pages={pages} />
          </>
        ) : (
          <ReceiptView order={order} hideNames={hideNames} />
        )}
      </PrintPortal>
    </Modal>
  );
};
