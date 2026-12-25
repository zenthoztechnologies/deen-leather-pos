import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Check, Download, FileText, HardDrive, Paperclip, Pencil, Printer, ReceiptText, Share2, X } from 'lucide-react';
import type { SalesPaper } from '../types/pos';
import { useActions, useStore } from '../context/StoreContext';
import { STATUS_LABEL, viewOf } from '../lib/documents';
import { lkr } from '../lib/format';
import { filePaper, openSlip, uploadSlip } from '../lib/papers';
import { makePdf } from '../lib/pdf';
import { directPrinting, printPaperDirect } from '../lib/printer';
import { PaperPages, PaperPreview, PaperRoll, usePageRows } from './PaperPages';
import { Badge, Button, IconButton, Modal, PrintPortal, useToast } from './ui';

export const PaperBadge: React.FC<{ status: SalesPaper['status'] }> = ({ status }) => (
  <Badge tone={status === 'paid' || status === 'accepted' ? 'good' : status === 'unpaid' ? 'bad' : status === 'credit' ? 'warn' : status === 'open' ? 'brand' : 'neutral'}>
    {STATUS_LABEL[status]}
  </Badge>
);

const canShare = () => {
  try {
    return !!navigator.canShare?.({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] });
  } catch {
    return false;
  }
};

/** Shows an invoice or quotation as it will print, with everything that can be done with it. */
export const PaperModal: React.FC<{
  paperId: string;
  onClose: () => void;
  onEdit: (p: SalesPaper) => void;
  onMakeInvoice: (quotation: SalesPaper) => void;
  /** Just saved: also put the PDF in Drive. */
  fresh?: boolean;
}> = (props) => {
  const paper = useStore().papers.find((p) => p.id === props.paperId);
  return paper ? <Loaded {...props} paper={paper} /> : null;
};

const Loaded: React.FC<React.ComponentProps<typeof PaperModal> & { paper: SalesPaper }> = ({ paper, onClose, onEdit, onMakeInvoice, fresh }) => {
  const { orders, outlets, products, settings, customers } = useStore();
  const { savePaper } = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [printing, setPrinting] = useState<'a4' | 'roll' | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const slipInput = useRef<HTMLInputElement>(null);
  const sheets = useRef<HTMLDivElement>(null);
  const view = useMemo(() => viewOf(paper, { orders, outlets, products, settings }), [paper, orders, outlets, products, settings]);
  const { pages, ruler } = usePageRows(view);
  const word = paper.kind === 'invoice' ? 'Invoice' : 'Quotation';
  const customer = customers.find((c) => c.id === paper.customerId);
  // The latest version: a slip can finish uploading after something else was changed.
  const latest = useRef(paper);
  latest.current = paper;

  const run = async (what: string, work: () => Promise<unknown>) => {
    setBusy(what);
    try {
      await work();
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) toast(e instanceof Error ? e.message : 'That did not work', 'error');
    } finally {
      setBusy('');
    }
  };

  const pdf = async () => {
    await Promise.all([...sheets.current!.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
    const slips = await Promise.all(paper.slips.map((s) => openSlip(s.id)));
    return makePdf([...sheets.current!.querySelectorAll<HTMLElement>('[data-page]')], `${word} ${view.number}`, slips);
  };
  const file = async () => new File([await pdf()], `${word} ${view.number}.pdf`, { type: 'application/pdf' });
  const download = async () => {
    const url = URL.createObjectURL(await file());
    const a = document.createElement('a');
    a.href = url;
    a.download = `${word} ${view.number}.pdf`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const toDrive = async () => filePaper(paper, view.number, await pdf(), customer);

  // Filed by itself after saving, and again when a slip is added. Without internet, the button does it later.
  const filed = useRef(fresh ? '' : `${paper.updatedAt}`);
  useEffect(() => {
    const version = `${paper.updatedAt}`;
    if (filed.current === version || !navigator.onLine) return;
    const id = window.setTimeout(() => {
      filed.current = version;
      toDrive().catch(() => toast(`${word} saved here, but not in Drive yet. Use "Save to Drive" to try again.`, 'error'));
    }, 1200);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paper.updatedAt, pages]);

  useEffect(() => {
    if (!printing) return;
    const id = window.setTimeout(() => {
      window.print();
      setPrinting(null);
    }, 150);
    return () => window.clearTimeout(id);
  }, [printing]);

  const printRoll = () => (directPrinting() ? run('roll', () => printPaperDirect(view, settings)) : setPrinting('roll'));

  const addSlips = (files: File[]) =>
    run('slip', async () => {
      for (const f of files) {
        const slip = await uploadSlip(f, view.number);
        savePaper({ ...latest.current, slips: [...latest.current.slips, slip] });
      }
      toast(files.length > 1 ? 'Slips added' : 'Slip added');
    });

  const setStatus = (status: SalesPaper['status'], message: string) => {
    savePaper({ ...paper, status });
    toast(message);
  };
  const live = view.status !== 'cancelled';

  return (
    <Modal
      open
      onClose={onClose}
      width="max-w-5xl"
      icon={FileText}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {word} {view.number} <PaperBadge status={view.status} />
        </span>
      }
      subtitle={`${paper.customerName || 'Customer'} · ${lkr(view.totals.total)}`}
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_15rem]">
        <div className="order-2 min-w-0 rounded-2xl bg-slate-100/60 p-2 sm:p-3 lg:order-1">
          <PaperPreview view={view} pages={pages} />
        </div>

        <div className="order-1 space-y-4 lg:order-2">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
            <Button variant="primary" icon={Download} disabled={!!busy} onClick={() => run('pdf', download)}>
              {busy === 'pdf' ? 'Making PDF…' : 'Download PDF'}
            </Button>
            {canShare() && (
              <Button icon={Share2} disabled={!!busy} onClick={() => run('share', async () => navigator.share({ files: [await file()], title: `${word} ${view.number}` }))}>
                Send PDF
              </Button>
            )}
            <Button icon={Printer} disabled={!!busy} onClick={() => setPrinting('a4')}>
              Print A4
            </Button>
            <Button icon={ReceiptText} disabled={!!busy} onClick={printRoll}>
              Print on roll
            </Button>
            <Button icon={HardDrive} disabled={!!busy} onClick={() => run('drive', async () => (await toDrive(), toast('Saved in Drive')))}>
              {busy === 'drive' ? 'Saving…' : 'Save to Drive'}
            </Button>
          </div>

          <div className="space-y-2 border-t border-brand-100/70 pt-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Slips</span>
              <Button size="sm" variant="ghost" icon={Paperclip} disabled={!!busy} onClick={() => slipInput.current?.click()}>
                {busy === 'slip' ? 'Uploading…' : 'Add slip'}
              </Button>
              <input
                ref={slipInput}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                multiple
                hidden
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = '';
                  if (files.length) void addSlips(files);
                }}
              />
            </div>
            {paper.slips.map((s) => (
              <div key={s.id} className="flex items-center gap-1 rounded-xl bg-white/70 py-1 pr-1 pl-3 text-xs">
                <button
                  className="min-w-0 flex-1 truncate text-left font-medium text-slate-700 hover:text-brand-700"
                  onClick={() =>
                    run('open', async () => {
                      const url = URL.createObjectURL(await openSlip(s.id));
                      window.open(url, '_blank');
                      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
                    })
                  }
                >
                  {s.name}
                </button>
                <IconButton icon={X} label={`Take ${s.name} off`} onClick={() => savePaper({ ...paper, slips: paper.slips.filter((x) => x.id !== s.id) })} />
              </div>
            ))}
            {paper.slips.length === 0 && <p className="text-xs text-slate-500">Slips are added after the last page of the PDF.</p>}
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-brand-100/70 pt-3 lg:grid-cols-1">
            {live && (
              <Button size="sm" icon={Pencil} onClick={() => onEdit(paper)}>
                Edit
              </Button>
            )}
            {paper.kind === 'quotation' && live && (
              <Button size="sm" icon={FileText} onClick={() => onMakeInvoice(paper)}>
                Make invoice
              </Button>
            )}
            {paper.kind === 'invoice' && !paper.orderId && live && (
              <Button
                size="sm"
                icon={Check}
                onClick={() => (paper.status === 'paid' ? setStatus('unpaid', 'Marked as not paid') : setStatus('paid', 'Marked as paid'))}
              >
                {paper.status === 'paid' ? 'Mark not paid' : 'Mark paid'}
              </Button>
            )}
            {!paper.orderId &&
              live &&
              (confirmCancel ? (
                <Button size="sm" variant="danger" onClick={() => setStatus('cancelled', `${word} cancelled`)}>
                  Yes, cancel it
                </Button>
              ) : (
                <Button size="sm" variant="ghost" icon={Ban} className="text-rose-600" onClick={() => setConfirmCancel(true)}>
                  Cancel {word.toLowerCase()}
                </Button>
              ))}
            {paper.orderId && (
              <p className="col-span-2 text-xs text-slate-500 lg:col-span-1">
                {view.status === 'cancelled' ? 'The bill for this invoice was deleted.' : 'Items and payment come from the bill. Change them in Bill History or Unpaid Bills.'}
              </p>
            )}
          </div>
        </div>
      </div>

      {ruler}
      {/* The pages at full size, which the PDF is made from. */}
      <div ref={sheets} aria-hidden style={{ position: 'fixed', left: -10000, top: 0 }}>
        <PaperPages view={view} pages={pages} />
      </div>
      <PrintPortal>
        {printing === 'roll' ? (
          <PaperRoll view={view} width={settings.paperWidth} />
        ) : (
          <>
            <style>{'@page { size: A4; margin: 0 }'}</style>
            <PaperPages view={view} pages={pages} />
          </>
        )}
      </PrintPortal>
    </Modal>
  );
};
