import React, { useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit,
  Eye,
  FileText,
  Filter,
  Pencil,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import type { Order, PaymentBreakdown, PaymentMethod } from '../../types/pos';
import { useHideTotals } from '../../context/useHideTotals';
import { statusForPayment, useActions, useStore } from '../../context/StoreContext';
import { dateTime, isSameDay, lkr } from '../../lib/format';
import { Badge, Button, cx, EmptyState, Field, Modal, PageHeader, Panel, Segmented, useToast } from '../../components/ui';
import { ReceiptModal } from '../../components/Receipt';
import { getEffectiveUnitPrice, lineNet } from '../../lib/totals';
import { openCashDrawer, shouldOpenDrawer } from '../../lib/printer';

/** Unpaid and credit bills. A till passes its branch so it only sees that shop's bills. */
export const PendingBills: React.FC<{ onStartSale?: () => void; outletId?: string }> = ({ onStartSale, outletId }) => {
  const { orders: allOrders, outlets, customers } = useStore();
  const hideTotals = useHideTotals();
  const orders = outletId ? allOrders.filter((o) => o.outletId === outletId) : allOrders;
  const { deleteOrder, updateOrderNote, settleOrder } = useActions();
  const toast = useToast();

  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'credit'>('all');
  const [viewingOrder, setViewingOrder] = useState<Order | null>(null);
  const [editingNoteOrder, setEditingNoteOrder] = useState<Order | null>(null);
  const [noteText, setNoteText] = useState('');
  const [settlingOrder, setSettlingOrder] = useState<Order | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Settlement modal state
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [receivedCash, setReceivedCash] = useState('');
  const [cardType, setCardType] = useState('Visa');
  const [cardRef, setCardRef] = useState('');
  const [bankName, setBankName] = useState('Commercial Bank');
  const [bankRef, setBankRef] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [chequeDueDate, setChequeDueDate] = useState('');

  // Unpaid bills are either 'pending' (draft / remote order not paid yet) or 'credit'
  const unpaidOrders = orders
    .filter((o) => o.status === 'pending' || o.status === 'credit')
    .filter((o) => {
      if (filter === 'pending') return o.status === 'pending';
      if (filter === 'credit') return o.status === 'credit';
      return true;
    })
    .filter((o) => {
      if (!q.trim()) return true;
      const s = q.toLowerCase();
      return (
        o.invoiceNo.toLowerCase().includes(s) ||
        o.customerName?.toLowerCase().includes(s) ||
        o.customerPhone?.includes(s) ||
        o.note?.toLowerCase().includes(s)
      );
    });

  const getOutletName = (id: string) => outlets.find((o) => o.id === id)?.shortName ?? id;

  const pendingList = orders.filter((o) => o.status === 'pending');
  const creditList = orders.filter((o) => o.status === 'credit');
  const today = new Date();
  const settledToday = orders.filter((o) => o.status === 'paid' && isSameDay(new Date(o.updatedAt ?? o.createdAt), today));

  // Store credit is only possible for a named customer, and a credit bill can't be "settled" onto credit again.
  const canUseCredit = !!settlingOrder?.customerId && settlingOrder.status === 'pending';
  const cashGiven = settlingOrder ? (receivedCash.trim() ? parseFloat(receivedCash) || 0 : settlingOrder.total) : 0;
  const settleProblem = !settlingOrder
    ? null
    : payMethod === 'cash' && cashGiven < settlingOrder.total
    ? `${lkr(settlingOrder.total - cashGiven)} still to pay`
    : payMethod === 'cheque' && !chequeNo.trim()
    ? 'Enter the cheque number'
    : payMethod === 'credit' && !canUseCredit
    ? 'Store credit needs a named customer'
    : null;

  const handleOpenNote = (o: Order) => {
    setEditingNoteOrder(o);
    setNoteText(o.note || '');
  };

  const handleSaveNote = () => {
    if (!editingNoteOrder) return;
    updateOrderNote(editingNoteOrder.id, noteText);
    toast('Bill notes updated');
    setEditingNoteOrder(null);
  };

  const handleOpenSettle = (o: Order) => {
    setSettlingOrder(o);
    setPayMethod('cash');
    setReceivedCash(String(o.total));
    setCardRef('');
    setBankRef('');
    setChequeNo('');
    setChequeDueDate('');
  };

  const handleConfirmSettle = () => {
    if (!settlingOrder || settleProblem) return;
    const total = settlingOrder.total;
    let paid: PaymentBreakdown = { cash: 0, card: 0, credit: 0 };
    let tendered = 0;

    if (payMethod === 'cash') {
      paid = { cash: total, card: 0, credit: 0 };
      tendered = cashGiven;
    } else if (payMethod === 'card') {
      paid = { cash: 0, card: total, credit: 0 };
    } else if (payMethod === 'bank_transfer') {
      paid = { cash: 0, card: 0, bankTransfer: total, credit: 0 };
    } else if (payMethod === 'cheque') {
      paid = { cash: 0, card: 0, cheque: total, credit: 0 };
    } else if (payMethod === 'credit') {
      paid = { cash: 0, card: 0, credit: total };
    }

    settleOrder(settlingOrder.id, payMethod, paid, tendered, {
      cardType,
      cardRef,
      bankName,
      bankRef,
      chequeNo,
      chequeDueDate,
      note: payMethod === 'credit' ? `Moved to customer credit on ${dateTime(new Date().toISOString())}` : `Settled on ${dateTime(new Date().toISOString())}`,
    });

    if (shouldOpenDrawer({ ...settlingOrder, paid, status: statusForPayment(paid) })) {
      openCashDrawer().catch((e) => toast(e instanceof Error ? e.message : 'Cash drawer not reachable', 'error'));
    }

    toast(payMethod === 'credit' ? `Bill ${settlingOrder.invoiceNo} moved to customer credit` : `Bill ${settlingOrder.invoiceNo} marked as paid`);
    setSettlingOrder(null);
  };

  const handleDelete = (orderId: string) => {
    deleteOrder(orderId);
    toast('Bill cancelled and stock restored');
    setConfirmDeleteId(null);
  };

  return (
    <div className="h-full overflow-y-auto px-3 pb-8 lg:p-0 lg:pr-1 lg:pb-3">
      <PageHeader
        title="Unpaid & Pending Bills"
        subtitle="Manage remote orders created from home, customer credit bills, and pending shop orders."
        actions={
          onStartSale && (
            <Button variant="primary" icon={Plus} onClick={onStartSale}>
              Create New Bill
            </Button>
          )
        }
      />

      {/* Stats summary */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="tile rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Clock className="size-4 text-amber-500" />
            Unpaid Bills
          </div>
          <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">
            {pendingList.length} bill{pendingList.length === 1 ? '' : 's'}
          </div>
          {!hideTotals && <div className="mt-0.5 text-xs text-slate-500">{lkr(pendingList.reduce((s, o) => s + o.total, 0))} total</div>}
        </div>

        <div className="tile rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Wallet className="size-4 text-brand-500" />
            On Customer Credit
          </div>
          <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">
            {creditList.length} bill{creditList.length === 1 ? '' : 's'}
          </div>
          {!hideTotals && <div className="mt-0.5 text-xs text-slate-500">{lkr(creditList.reduce((s, o) => s + o.total, 0))} outstanding</div>}
        </div>

        <div className="tile col-span-2 rounded-2xl p-4 sm:col-span-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <CheckCircle2 className="size-4 text-emerald-500" />
            Settled Today
          </div>
          <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">{settledToday.length} paid</div>
          {!hideTotals && <div className="mt-0.5 text-xs text-slate-500">{lkr(settledToday.reduce((s, o) => s + o.total, 0))} collected today</div>}
        </div>
      </div>

      <Panel padded={false}>
        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-100/70 p-4">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Find by bill #, customer, phone, notes..."
              className="field pl-10"
            />
          </div>

          <Segmented
            size="sm"
            value={filter}
            onChange={(v) => setFilter(v as any)}
            options={[
              { value: 'all', label: `All (${pendingList.length + creditList.length})` },
              { value: 'pending', label: `Unpaid (${pendingList.length})` },
              { value: 'credit', label: `On Credit (${creditList.length})` },
            ]}
          />
        </div>

        {/* Bills list */}
        <div className="divide-y divide-brand-100/60">
          {unpaidOrders.map((o) => (
            <div
              key={o.id}
              className="flex flex-col gap-3 p-4 transition-colors hover:bg-white/60 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base font-bold text-slate-900">{o.invoiceNo}</span>
                  <Badge tone={o.status === 'pending' ? 'bad' : 'warn'}>
                    {o.status === 'pending' ? 'Not Paid Yet' : 'Customer Credit'}
                  </Badge>
                  {o.source === 'remote_owner' && (
                    <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 ring-1 ring-sky-200">
                      Added by Admin
                    </span>
                  )}
                  <span className="text-xs text-slate-400">· {getOutletName(o.outletId)}</span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="font-semibold text-slate-800 flex items-center gap-1">
                    <User className="size-3.5 text-slate-400" />
                    {o.customerName ?? 'Walk-in Customer'}
                  </span>
                  {o.customerPhone && <span>({o.customerPhone})</span>}
                  <span>· Created: {dateTime(o.createdAt)}</span>
                </div>

                {/* Items summary */}
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {o.lines.map((l, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                    >
                      <span>{l.name}</span>
                      <strong className="text-brand-700 font-bold">({l.displayQtyString})</strong>
                    </span>
                  ))}
                </div>

                {/* Bill note / remark */}
                {o.note && (
                  <div className="mt-2 rounded-xl bg-amber-50/80 p-2 text-xs text-amber-900 ring-1 ring-amber-200/60">
                    <span className="font-bold">Note: </span>
                    {o.note}
                  </div>
                )}
              </div>

              {/* Amount and CRUD actions */}
              <div className="flex shrink-0 flex-col gap-2 border-t border-brand-100/60 pt-2 sm:items-end sm:border-t-0 sm:pt-0">
                <div className="flex items-baseline justify-between gap-2 sm:block sm:text-right">
                  <div className="text-lg font-bold text-slate-900">{lkr(o.total)}</div>
                  <div className="text-xs text-slate-500">{o.lines.length} item{o.lines.length === 1 ? '' : 's'}</div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="primary"
                    icon={CheckCircle2}
                    onClick={() => handleOpenSettle(o)}
                    title="Collect payment and mark as paid"
                    className="flex-1 sm:flex-none"
                  >
                    Settle
                  </Button>

                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Eye}
                    onClick={() => setViewingOrder(o)}
                    title="View and print bill receipt"
                  >
                    View
                  </Button>

                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Pencil}
                    onClick={() => handleOpenNote(o)}
                    title="Add or edit remarks"
                  >
                    Notes
                  </Button>

                  <button
                    onClick={() => setConfirmDeleteId(o.id)}
                    className="flex size-8 items-center justify-center rounded-xl text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                    title="Cancel / Delete bill"
                    aria-label="Cancel bill"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}

          {unpaidOrders.length === 0 && (
            <div className="p-8 text-center">
              <EmptyState
                icon={Receipt}
                title="All bills settled!"
                text="There are no unpaid or pending remote bills right now."
              />
            </div>
          )}
        </div>
      </Panel>

      {/* Bill View Modal */}
      {viewingOrder && (
        <ReceiptModal order={viewingOrder} onClose={() => setViewingOrder(null)} />
      )}

      {/* Edit Note Modal */}
      <Modal
        open={!!editingNoteOrder}
        onClose={() => setEditingNoteOrder(null)}
        title={`Edit Notes for ${editingNoteOrder?.invoiceNo}`}
        icon={Pencil}
        width="max-w-md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditingNoteOrder(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSaveNote}>
              Save Note
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Add special instructions, pickup time, customer requests, or advance payment details.
          </p>
          <Field label="Notes / Remarks">
            <textarea
              rows={3}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              className="field"
              placeholder="e.g. Customer will pick up at Deen Leather at 5pm. Paid 500 advance."
              autoFocus
            />
          </Field>
        </div>
      </Modal>

      {/* Settle Bill Modal */}
      <Modal
        open={!!settlingOrder}
        onClose={() => setSettlingOrder(null)}
        title={`Settle Bill ${settlingOrder?.invoiceNo}`}
        icon={Wallet}
        width="max-w-md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSettlingOrder(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleConfirmSettle} disabled={!!settleProblem}>
              {payMethod === 'credit' ? 'Move to Credit' : 'Confirm Payment'}
            </Button>
          </>
        }
      >
        {settlingOrder && (
          <div className="space-y-4">
            <div className="tile flex items-center justify-between rounded-2xl p-3 bg-brand-50/50">
              <div>
                <div className="text-xs text-slate-500">Total Due</div>
                <div className="text-xl font-bold text-slate-900">{lkr(settlingOrder.total)}</div>
              </div>
              <div className="text-right text-xs text-slate-500">
                <div>{settlingOrder.customerName ?? 'Walk-in Customer'}</div>
                <div>{settlingOrder.lines.length} items</div>
              </div>
            </div>

            <Field as="div" label="Payment Method">
              <Segmented
                size="sm"
                className="w-full"
                value={payMethod}
                onChange={(v) => setPayMethod(v)}
                options={[
                  { value: 'cash' as PaymentMethod, label: 'Cash' },
                  { value: 'card' as PaymentMethod, label: 'Card' },
                  { value: 'bank_transfer' as PaymentMethod, label: 'Bank' },
                  { value: 'cheque' as PaymentMethod, label: 'Cheque' },
                  ...(canUseCredit ? [{ value: 'credit' as PaymentMethod, label: 'Credit' }] : []),
                ]}
              />
            </Field>

            {payMethod === 'cash' && (
              <Field label="Cash Tendered (LKR)">
                <input
                  type="number"
                  value={receivedCash}
                  onChange={(e) => setReceivedCash(e.target.value)}
                  className="field text-lg font-bold"
                  placeholder={String(settlingOrder.total)}
                />
              </Field>
            )}

            {payMethod === 'cash' && cashGiven > settlingOrder.total && (
              <div className="flex items-center justify-between rounded-xl bg-emerald-50 p-3 text-emerald-900 ring-1 ring-emerald-200">
                <span className="text-sm font-semibold">Change to return</span>
                <span className="text-lg font-bold">{lkr(cashGiven - settlingOrder.total)}</span>
              </div>
            )}

            {payMethod === 'cheque' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Cheque No.">
                  <input value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} className="field" placeholder="e.g. 883902" />
                </Field>
                <Field label="Due date">
                  <input type="date" value={chequeDueDate} onChange={(e) => setChequeDueDate(e.target.value)} className="field" />
                </Field>
              </div>
            )}

            {payMethod === 'credit' && settlingOrder.customerName && (
              <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
                {lkr(settlingOrder.total)} will be added to {settlingOrder.customerName}’s account balance.
              </p>
            )}

            {settleProblem && (
              <p className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">{settleProblem}</p>
            )}

            {payMethod === 'card' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Card Type">
                  <select
                    value={cardType}
                    onChange={(e) => setCardType(e.target.value)}
                    className="field"
                  >
                    <option>Visa</option>
                    <option>Mastercard</option>
                    <option>Amex</option>
                    <option>LankaPay</option>
                  </select>
                </Field>
                <Field label="Auth / Ref No.">
                  <input
                    value={cardRef}
                    onChange={(e) => setCardRef(e.target.value)}
                    className="field"
                    placeholder="e.g. 883902"
                  />
                </Field>
              </div>
            )}

            {payMethod === 'bank_transfer' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Bank Name">
                  <input
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    className="field"
                    placeholder="e.g. Commercial Bank"
                  />
                </Field>
                <Field label="Transfer Ref No.">
                  <input
                    value={bankRef}
                    onChange={(e) => setBankRef(e.target.value)}
                    className="field"
                    placeholder="e.g. TXN-29381"
                  />
                </Field>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Delete / Cancel Confirmation Modal */}
      <Modal
        open={!!confirmDeleteId}
        onClose={() => setConfirmDeleteId(null)}
        title="Cancel and Delete Bill?"
        icon={Trash2}
        width="max-w-sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDeleteId(null)}>
              No, Keep Bill
            </Button>
            <Button
              variant="danger"
              onClick={() => confirmDeleteId && handleDelete(confirmDeleteId)}
            >
              Yes, Cancel Bill
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          This permanently cancels the bill, returns its materials to stock and removes any amount it added to the customer’s credit balance.
        </p>
      </Modal>
    </div>
  );
};
