import React, { useDeferredValue, useMemo, useState } from 'react';
import { FilePlus2, FileText, Receipt, Search, Trash2 } from 'lucide-react';
import type { SalesPaper } from '../types/pos';
import { useAuth } from '../context/AuthContext';
import { useHideTotals } from '../context/useHideTotals';
import { useActions, useStore } from '../context/StoreContext';
import { paperForOrder, paperStatus, paperTotals } from '../lib/documents';
import { date, dateTime, lkr } from '../lib/format';
import { useShopView } from '../portals/admin/shared';
import { PaperEditor, type PaperDraft } from './PaperEditor';
import { PaperBadge, PaperModal } from './PaperModal';
import { Button, EmptyState, IconButton, Modal, PageHeader, Panel, Segmented, useToast } from './ui';

const PAGE = 40;

/** Choose a sale to make an invoice for. */
const SalePicker: React.FC<{ outletId?: string; onClose: () => void; onPick: (orderId: string) => void }> = ({ outletId, onClose, onPick }) => {
  const { orders } = useStore();
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const list = orders
    .filter((o) => o.status !== 'cancelled' && (!outletId || o.outletId === outletId) && (!s || o.invoiceNo.toLowerCase().includes(s) || o.customerName?.toLowerCase().includes(s)))
    .slice(0, 50);
  return (
    <Modal open onClose={onClose} title="Invoice from a sale" icon={Receipt} width="max-w-md">
      <div className="space-y-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bill no. or customer" className="field" />
        <div className="max-h-[55vh] space-y-1 overflow-y-auto">
          {list.map((o) => (
            <button key={o.id} onClick={() => onPick(o.id)} className="flex w-full items-center justify-between gap-3 rounded-2xl p-2.5 text-left hover:bg-white/80">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-slate-800">{o.invoiceNo}</div>
                <div className="truncate text-xs text-slate-500">
                  {o.customerName ?? 'Walk-in customer'} · {dateTime(o.createdAt)}
                </div>
              </div>
              <div className="shrink-0 text-sm font-semibold text-slate-800 tabular-nums">{lkr(o.total)}</div>
            </button>
          ))}
          {list.length === 0 && <EmptyState icon={Receipt} title="No sales found" />}
        </div>
      </div>
    </Modal>
  );
};

/** Invoices and quotations: the owner sees every shop, a till its own. */
export const Papers: React.FC<{ outletId?: string }> = ({ outletId }) => {
  const { papers, orders, outlets, products, settings } = useStore();
  const hideTotals = useHideTotals();
  const { savePaper, deletePaper } = useActions();
  const { user } = useAuth();
  const toast = useToast();
  const [kind, setKind] = useState<SalesPaper['kind']>('invoice');
  const store = useShopView();
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<PaperDraft | null>(null);
  const [viewing, setViewing] = useState<{ id: string; fresh: boolean } | null>(null);
  const [deleting, setDeleting] = useState<SalesPaper | null>(null);
  /** The quotation an invoice is being made from. */
  const [source, setSource] = useState<SalesPaper | null>(null);
  const dq = useDeferredValue(q);

  const shopId = outletId ?? store;
  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const list = useMemo(() => {
    const s = dq.trim().toLowerCase();
    return papers
      .filter((p) => p.kind === kind && (shopId === 'all' || p.outletId === shopId))
      .map((p) => {
        const order = p.orderId ? orderById.get(p.orderId) : undefined;
        return { p, number: order?.invoiceNo ?? p.number, status: paperStatus(p, order), total: paperTotals(p, order, products).total };
      })
      .filter(({ p, number }) => !s || number.toLowerCase().includes(s) || p.customerName.toLowerCase().includes(s))
      .sort((a, b) => (a.p.date < b.p.date ? 1 : -1));
  }, [papers, kind, shopId, orderById, products, dq]);

  const word = kind === 'invoice' ? 'invoice' : 'quotation';
  const unpaid = list.filter((x) => x.status === 'unpaid').reduce((s, x) => s + x.total, 0);

  const fromSale = (orderId: string) => {
    setPicking(false);
    const existing = papers.find((p) => p.orderId === orderId);
    if (existing) return setViewing({ id: existing.id, fresh: false });
    const order = orderById.get(orderId)!;
    setViewing({ id: savePaper({ ...paperForOrder(order), createdBy: user?.name ?? '' }).id, fresh: true });
  };

  return (
    <div className="h-full overflow-y-auto px-3 pb-8 lg:p-0 lg:pr-1 lg:pb-3">
      <PageHeader
        title="Invoices & Quotations"
        subtitle={kind === 'invoice' ? `${list.length} ${list.length === 1 ? 'invoice' : 'invoices'}${hideTotals ? '' : ` · ${lkr(unpaid)} not paid`}` : `${list.length} ${list.length === 1 ? 'quotation' : 'quotations'}`}
        actions={
          <>
            {kind === 'invoice' && (
              <Button icon={Receipt} onClick={() => setPicking(true)}>
                From a sale
              </Button>
            )}
            <Button variant="primary" icon={FilePlus2} onClick={() => setEditing({ kind })}>
              New {word}
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          size="sm"
          value={kind}
          onChange={(k) => {
            setKind(k);
            setLimit(PAGE);
          }}
          options={[
            { value: 'invoice', label: 'Invoices' },
            { value: 'quotation', label: 'Quotations' },
          ]}
        />
      </div>

      <Panel padded={false}>
        <div className="border-b border-brand-100/60 p-3 sm:p-4">
          <div className="relative sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Number or customer" className="field pl-10" />
          </div>
        </div>
        <div className="divide-y divide-brand-100/60">
          {list.slice(0, limit).map(({ p, number, status, total }) => (
            <div key={p.id} className="flex items-center gap-2 px-3 py-3 sm:px-5">
              <button onClick={() => setViewing({ id: p.id, fresh: false })} className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-left">
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-bold text-slate-900">{number}</span>
                    <PaperBadge status={status} />
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500">
                    {p.customerName || 'Customer'} · {date(p.date)}
                    {shopId === 'all' && ` · ${outlets.find((o) => o.id === p.outletId)?.shortName ?? ''}`}
                    {p.slips.length > 0 && ` · ${p.slips.length} ${p.slips.length === 1 ? 'slip' : 'slips'}`}
                  </div>
                </div>
                <div className="text-sm font-bold text-slate-900 tabular-nums">{lkr(total)}</div>
              </button>
              {!outletId && <IconButton icon={Trash2} label={`Delete ${number}`} tone="danger" onClick={() => setDeleting(p)} />}
            </div>
          ))}
        </div>
        {list.length === 0 && (
          <EmptyState icon={FileText} title={`No ${word}s yet`} text={kind === 'invoice' ? 'Make one from a sale, or start a new one.' : 'Make one for a customer who asks for prices.'} />
        )}
        {list.length > limit && (
          <div className="border-t border-brand-100/60 p-4 text-center">
            <Button onClick={() => setLimit((l) => l + PAGE)}>Show more</Button>
          </div>
        )}
      </Panel>

      {picking && <SalePicker outletId={shopId === 'all' ? undefined : shopId} onClose={() => setPicking(false)} onPick={fromSale} />}

      {viewing && !editing && (
        <PaperModal
          key={viewing.id}
          paperId={viewing.id}
          fresh={viewing.fresh}
          onClose={() => setViewing(null)}
          onEdit={setEditing}
          onMakeInvoice={(quote) => {
            const { id: _id, number: _number, createdAt: _made, updatedAt: _changed, status: _status, slips: _slips, date: _date, until: _until, ...rest } = quote;
            setSource(quote);
            setEditing({ ...rest, kind: 'invoice' });
          }}
        />
      )}

      {editing && (
        <PaperEditor
          draft={editing}
          outletId={outletId ?? (store !== 'all' ? store : settings.tillOutletId)}
          canChangeShop={!outletId}
          onClose={() => {
            setEditing(null);
            setSource(null);
          }}
          onSaved={(p) => {
            if (source) savePaper({ ...source, status: 'accepted' });
            setSource(null);
            setEditing(null);
            setKind(p.kind);
            setViewing({ id: p.id, fresh: true });
          }}
        />
      )}

      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${word}?`}
        icon={Trash2}
        width="max-w-sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                deletePaper(deleting!.id);
                toast(`${deleting!.number} deleted`);
                setDeleting(null);
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          {deleting?.number} is removed from this list on every device. {deleting?.orderId ? 'The sale itself stays in Bill History. ' : ''}The PDF in Drive stays there.
        </p>
      </Modal>
    </div>
  );
};
