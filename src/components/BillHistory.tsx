import React, { useDeferredValue, useMemo, useState } from 'react';
import { Eye, FilePlus2, History, Pencil, Printer, Search, Trash2 } from 'lucide-react';
import type { Order } from '../types/pos';
import { useActions, useStore } from '../context/StoreContext';
import { useHideTotals } from '../context/useHideTotals';
import { dateTime, lkr } from '../lib/format';
import { PERIODS, inPeriod, periodStart, useShopView, type Period } from '../portals/admin/shared';
import { Button, EmptyState, IconButton, Modal, PageHeader, Panel, Segmented, useToast } from './ui';
import { PaymentBadge, ReceiptModal } from './Receipt';
import { BillEditor } from './BillEditor';

const PAGE = 40;
type StatusFilter = 'all' | 'paid' | 'pending' | 'credit';

/** Every bill, with view / print / edit / delete. Used by both the till and the owner portal. */
export const BillHistory: React.FC<{
  /** Owner portal: all stores with a store switch. Till: just this store. */
  outletId?: string;
  /** Till: new bills are made on the counter screen instead of the form. */
  onNewBill?: () => void;
}> = ({ outletId, onNewBill }) => {
  const { orders, outlets, settings } = useStore();
  const { deleteOrder } = useActions();
  const toast = useToast();

  const store = useShopView();
  const [period, setPeriod] = useState<Period>('7d');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [viewing, setViewing] = useState<{ order: Order; print: boolean } | null>(null);
  const [editing, setEditing] = useState<Order | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Order | null>(null);
  const dq = useDeferredValue(q);

  const hideTotals = useHideTotals();
  const ownerView = !outletId;
  const storeId = outletId ?? store;

  const list = useMemo(() => {
    const from = periodStart(period);
    const s = dq.trim().toLowerCase();
    const digits = s.replace(/\D/g, '');
    return orders.filter(
      (o) =>
        inPeriod(o, from) &&
        (storeId === 'all' || o.outletId === storeId) &&
        (status === 'all' || o.status === status) &&
        (!s ||
          o.invoiceNo.toLowerCase().includes(s) ||
          o.customerName?.toLowerCase().includes(s) ||
          (digits && o.customerPhone?.replace(/\D/g, '').includes(digits)) ||
          o.cashierName.toLowerCase().includes(s) ||
          o.lines.some((l) => l.name.toLowerCase().includes(s)))
    );
  }, [orders, period, storeId, status, dq]);

  const total = list.filter((o) => o.status !== 'pending' && o.status !== 'cancelled').reduce((s, o) => s + o.total, 0);
  const outletName = (id: string) => outlets.find((o) => o.id === id)?.shortName ?? '';

  return (
    <div className="h-full overflow-y-auto px-3 pb-8 lg:p-0 lg:pr-1 lg:pb-3">
      <PageHeader
        title="Bill History"
        subtitle={hideTotals ? `${list.length} bills` : `${list.length} bills · ${lkr(total)} sold`}
        actions={
          <Button variant="primary" icon={FilePlus2} onClick={() => (onNewBill ? onNewBill() : setEditing('new'))}>
            New bill
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          size="sm"
          value={period}
          onChange={(p) => {
            setPeriod(p);
            setLimit(PAGE);
          }}
          options={PERIODS}
        />
        <Segmented
          size="sm"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'all', label: 'All' },
            { value: 'paid', label: 'Paid' },
            { value: 'pending', label: 'Unpaid' },
            { value: 'credit', label: 'Credit' },
          ]}
        />
      </div>

      <Panel padded={false}>
        <div className="border-b border-brand-100/60 p-3 sm:p-4">
          <div className="relative sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bill no., customer, phone or item" className="field pl-10" />
          </div>
        </div>

        <div className="divide-y divide-brand-100/60">
          {list.slice(0, limit).map((o) => (
            <div key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 sm:flex-nowrap sm:px-5">
              <button onClick={() => setViewing({ order: o, print: false })} className="min-w-0 flex-1 text-left">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-mono text-sm font-bold text-slate-900">{o.invoiceNo}</span>
                  <PaymentBadge order={o} />
                </div>
                <div className="mt-0.5 truncate text-xs text-slate-500">
                  {o.customerName ?? 'Walk-in customer'} · {dateTime(o.createdAt)}
                  {storeId === 'all' && ` · ${outletName(o.outletId)}`}
                </div>
              </button>
              <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
                <div className="text-sm font-bold text-slate-900 tabular-nums sm:w-32 sm:text-right">{lkr(o.total)}</div>
                <div className="flex items-center">
                  <IconButton icon={Eye} label="View bill" onClick={() => setViewing({ order: o, print: false })} />
                  <IconButton icon={Printer} label="Print bill" onClick={() => setViewing({ order: o, print: true })} />
                  <IconButton icon={Pencil} label="Edit bill" onClick={() => setEditing(o)} />
                  <IconButton icon={Trash2} label="Delete bill" tone="danger" onClick={() => setDeleting(o)} />
                </div>
              </div>
            </div>
          ))}
        </div>

        {list.length === 0 && <EmptyState icon={History} title="No bills found" />}
        {list.length > limit && (
          <div className="border-t border-brand-100/60 p-4 text-center">
            <Button onClick={() => setLimit((l) => l + PAGE)}>Show more</Button>
          </div>
        )}
      </Panel>

      {viewing && <ReceiptModal key={viewing.order.id} order={viewing.order} autoPrint={viewing.print} onClose={() => setViewing(null)} />}

      {editing && (
        <BillEditor
          order={editing === 'new' ? undefined : editing}
          outletId={outletId ?? (store !== 'all' ? store : settings.tillOutletId)}
          canChangeStore={ownerView}
          onClose={() => setEditing(null)}
        />
      )}

      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete bill?"
        icon={Trash2}
        width="max-w-sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (!deleting) return;
                deleteOrder(deleting.id);
                toast(`Bill ${deleting.invoiceNo} deleted`);
                setDeleting(null);
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          {deleting?.invoiceNo} will be removed, its items go back into stock and any credit it added is taken off the customer's balance.
        </p>
      </Modal>
    </div>
  );
};
