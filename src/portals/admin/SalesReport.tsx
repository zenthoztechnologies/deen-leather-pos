import React, { useDeferredValue, useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Landmark,
  Pencil,
  Percent,
  Receipt,
  Search,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { Order } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { dateTime, lkr, num } from '../../lib/format';
import { orderProfit } from '../../lib/totals';
import { Button, EmptyState, Modal, PageHeader, Panel, Segmented, useToast } from '../../components/ui';
import { PaymentBadge, ReceiptModal } from '../../components/Receipt';
import { adminPage, downloadCsv, inPeriod, PERIODS, periodStart, StoreSwitch, type Period } from './shared';

const Tile: React.FC<{ label: string; value: string; note?: string; icon: React.ElementType }> = ({
  label,
  value,
  note,
  icon: Icon,
}) => (
  <div className="glass rounded-3xl p-4">
    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
      <Icon className="size-4 text-brand-500" />
      {label}
    </div>
    <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">{value}</div>
    {note && <div className="mt-0.5 text-xs text-slate-500">{note}</div>}
  </div>
);

const PAGE = 50;

export const SalesReport: React.FC<{ store: string; setStore: (s: string) => void }> = ({ store, setStore }) => {
  const { orders, outlets } = useStore();
  const { deleteOrder, updateOrderNote } = useActions();
  const toast = useToast();

  const [period, setPeriod] = useState<Period>('30d');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'pending' | 'credit'>('all');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<Order | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const dq = useDeferredValue(q);

  const list = useMemo(() => {
    const from = periodStart(period);
    const s = dq.trim().toLowerCase();
    return orders
      .filter(
        (o) =>
          inPeriod(o, from) &&
          (store === 'all' || o.outletId === store) &&
          (statusFilter === 'all' || o.status === statusFilter) &&
          (!s ||
            o.invoiceNo.toLowerCase().includes(s) ||
            o.customerName?.toLowerCase().includes(s) ||
            o.customerPhone?.includes(s) ||
            o.cashierName.toLowerCase().includes(s) ||
            o.note?.toLowerCase().includes(s))
      );
  }, [orders, period, store, statusFilter, dq]);

  // Revenue and profit only count bills that were actually sold (paid or on credit).
  const t = useMemo(
    () =>
      list
        .filter((o) => o.status !== 'pending' && o.status !== 'cancelled')
        .reduce(
        (a, o) => ({
          total: a.total + o.total,
          tax: a.tax + o.tax,
          discount: a.discount + o.discount,
          net: a.net + o.subtotal - o.discount,
          profit: a.profit + orderProfit(o),
        }),
        { total: 0, tax: 0, discount: 0, net: 0, profit: 0 }
      ),
    [list]
  );

  const outletName = (id: string) => outlets.find((o) => o.id === id)?.shortName ?? '';

  const exportCsv = () => {
    downloadCsv(`deen-leather-sales-${period}.csv`, [
      [
        'Invoice No',
        'Date & Time',
        'Store Location',
        'Cashier',
        'Customer',
        'Status',
        'Items Cut',
        'Paid By',
        'Subtotal',
        'Discount',
        'Net Total',
        'Cash Paid',
        'Card Paid',
        'Bank Transfer',
        'Cheque',
        'Credit Due',
        'Notes',
      ],
      ...list.map((o) => [
        o.invoiceNo,
        dateTime(o.createdAt),
        outletName(o.outletId),
        o.cashierName,
        o.customerName ?? 'Walk-in Retail',
        o.status,
        o.lines.length,
        o.method,
        o.subtotal.toFixed(2),
        o.discount.toFixed(2),
        o.total.toFixed(2),
        (o.paid.cash || 0).toFixed(2),
        (o.paid.card || 0).toFixed(2),
        (o.paid.bankTransfer || 0).toFixed(2),
        (o.paid.cheque || 0).toFixed(2),
        (o.paid.credit || 0).toFixed(2),
        o.note || '',
      ]),
    ]);
  };

  const handleDelete = (id: string) => {
    deleteOrder(id);
    toast('Bill deleted and materials restocked');
    setConfirmDeleteId(null);
  };

  return (
    <div className={adminPage}>
      <PageHeader
        title="Sales & Invoices Report"
        subtitle="Track sales, revenue, gross profit and billing status across all stores."
        actions={
          <Button icon={Download} onClick={exportCsv} disabled={!list.length}>
            Export CSV
          </Button>
        }
      />

      {/* Summary KPI Tiles */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile
          label="Total Revenue"
          value={lkr(t.total)}
          note={`${list.filter((o) => o.status !== 'pending' && o.status !== 'cancelled').length} sold · ${list.length} bills`}
          icon={Receipt}
        />
        <Tile
          label="Gross Profit"
          value={lkr(t.profit)}
          note={t.net > 0 ? `${((t.profit / t.net) * 100).toFixed(0)}% gross margin` : undefined}
          icon={TrendingUp}
        />
        <Tile
          label="Unpaid / Credit Due"
          value={lkr(list.filter((o) => o.status === 'pending' || o.status === 'credit').reduce((s, o) => s + o.total, 0))}
          note={`${list.filter((o) => o.status === 'pending' || o.status === 'credit').length} open bills`}
          icon={Clock}
        />
        <Tile
          label="Discounts Given"
          value={lkr(t.discount)}
          note="Customer trade discounts"
          icon={Percent}
        />
      </div>

      {/* Filter Bar */}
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

        <StoreSwitch value={store} onChange={setStore} />

        <Segmented
          size="sm"
          value={statusFilter}
          onChange={(s) => setStatusFilter(s as any)}
          options={[
            { value: 'all', label: 'All Statuses' },
            { value: 'paid', label: 'Paid' },
            { value: 'pending', label: 'Unpaid' },
            { value: 'credit', label: 'Credit' },
          ]}
        />
      </div>

      <Panel padded={false}>
        {/* Search */}
        <div className="border-b border-brand-100/60 p-4 pb-3">
          <div className="relative sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter by invoice no, customer, phone, notes..."
              className="field pl-10"
            />
          </div>
        </div>

        {/* Sales Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-xs">
            <thead className="bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-brand-100/60">
              <tr>
                <th className="py-3 pl-4 pr-3">Invoice #</th>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">Store</th>
                <th className="px-3 py-3">Customer</th>
                <th className="px-3 py-3">Payment</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3 text-right">Total</th>
                <th className="py-3 pr-4 pl-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-100/60">
              {list.slice(0, limit).map((o) => (
                <tr key={o.id} className="hover:bg-white/60 transition-colors">
                  <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                    <span className="font-mono font-bold text-slate-900">{o.invoiceNo}</span>
                    {o.source === 'remote_owner' && (
                      <span className="ml-1.5 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 ring-1 ring-sky-200">
                        Remote / Home
                      </span>
                    )}
                  </td>

                  <td className="px-3 py-3 whitespace-nowrap text-slate-500">
                    {dateTime(o.createdAt)}
                  </td>

                  <td className="px-3 py-3 whitespace-nowrap font-medium text-slate-700">
                    {outletName(o.outletId)}
                  </td>

                  <td className="px-3 py-3">
                    <div className="font-semibold text-slate-900">{o.customerName ?? 'Walk-in Retail'}</div>
                    {o.lines.length > 0 && (
                      <div className="text-[11px] text-slate-400 truncate max-w-xs">
                        {o.lines.map((l) => `${l.name} (${l.displayQtyString})`).join(', ')}
                      </div>
                    )}
                  </td>

                  <td className="px-3 py-3 whitespace-nowrap">
                    <span className="capitalize font-medium text-slate-700">{o.method.replace('_', ' ')}</span>
                  </td>

                  <td className="px-3 py-3 whitespace-nowrap">
                    <PaymentBadge order={o} />
                  </td>

                  <td className="px-3 py-3 text-right font-bold text-slate-900 whitespace-nowrap">
                    {lkr(o.total)}
                  </td>

                  <td className="py-3 pr-4 pl-3 text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={Eye}
                        onClick={() => setOpen(o)}
                        title="View / Print Receipt"
                      >
                        View
                      </Button>
                      <button
                        onClick={() => setConfirmDeleteId(o.id)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete bill"
                        aria-label="Delete bill"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {list.length === 0 && (
            <div className="p-12 text-center text-slate-400">
              <EmptyState
                icon={Receipt}
                title="No sales in this filter"
                text="Try changing the date range, store filter, or search query."
              />
            </div>
          )}

          {list.length > limit && (
            <div className="p-4 text-center border-t border-brand-100/60">
              <Button onClick={() => setLimit((l) => l + PAGE)}>
                Show more ({list.length - limit} remaining)
              </Button>
            </div>
          )}
        </div>
      </Panel>

      {/* Bill View Modal */}
      {open && <ReceiptModal order={open} onClose={() => setOpen(null)} />}

      {/* Delete Confirmation */}
      <Modal
        open={!!confirmDeleteId}
        onClose={() => setConfirmDeleteId(null)}
        title="Delete Bill?"
        icon={Trash2}
        width="max-w-sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDeleteId(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => confirmDeleteId && handleDelete(confirmDeleteId)}
            >
              Delete Bill
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          This deletes the bill, returns its materials to store stock and removes any amount it added to the customer’s credit balance.
        </p>
      </Modal>
    </div>
  );
};
