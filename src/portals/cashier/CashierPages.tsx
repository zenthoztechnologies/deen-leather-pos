import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Banknote, CreditCard, Lock, Phone, Receipt, Search, ShoppingBag, Sparkles, UserPlus, Users, Wallet } from 'lucide-react';
import type { Order } from '../../types/pos';
import { useActions, useStore, useTill } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { useHideTotals } from '../../context/useHideTotals';
import { initials, lkr, num, time } from '../../lib/format';
import { summarizeShift } from '../../lib/totals';
import { Avatar, Badge, Button, cx, EmptyState, Field, Modal, PageHeader, Panel, Segmented, useToast } from '../../components/ui';
import { PaymentBadge, ReceiptModal } from '../../components/Receipt';
import { CustomerForm } from './CustomerPicker';
import { useCartDispatch } from './cart';
import { AppearancePanel, PrinterPanel, ShortcutsPanel, SyncPanel } from '../../components/DeviceSettings';

const page = 'h-full overflow-y-auto px-3 pb-8 lg:p-0 lg:pr-1 lg:pb-3';

const Stat: React.FC<{ label: string; value: string; icon: React.ElementType }> = ({ label, value, icon: Icon }) => (
  <div className="tile rounded-2xl p-4">
    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
      <Icon className="size-4 text-brand-500" />
      {label}
    </div>
    <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">{value}</div>
  </div>
);

/* ---------- Start shift ---------- */

export const StartShift: React.FC = () => {
  const { openShift } = useActions();
  const { outlet } = useTill();
  const { user } = useAuth();
  const toast = useToast();
  const [float, setFloat] = useState('25000');

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    openShift(user?.name ?? 'Cashier', parseFloat(float) || 0, outlet.id);
    toast('Shift started. Have a great day!');
  };

  return (
    <div className="flex h-full items-center justify-center p-4">
      <form onSubmit={start} className="glass animate-rise w-full max-w-sm rounded-[28px] p-7 text-center">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-amber-500 text-white shadow-lg shadow-brand-600/30">
          <Wallet className="size-7" />
        </div>
        <h2 className="text-xl font-bold text-slate-900">Start your shift</h2>
        <p className="mt-1 text-sm text-slate-500">
          {outlet.shortName} store · Count the cash in the drawer before you begin.
        </p>
        <Field label="Opening cash in drawer (LKR)" className="mt-6 text-left">
          <input value={float} onChange={(e) => setFloat(e.target.value)} inputMode="decimal" className="field h-12 text-lg font-bold" autoFocus />
        </Field>
        <Button type="submit" variant="primary" size="lg" className="mt-5 w-full">
          Open till
        </Button>
      </form>
    </div>
  );
};

/* ---------- Today's sales (this shift) ---------- */

export const SalesToday: React.FC = () => {
  const { orders } = useStore();
  const { shift } = useTill();
  const [open, setOpen] = useState<Order | null>(null);
  const [q, setQ] = useState('');
  const hideTotals = useHideTotals();

  // Newest first (the store keeps orders newest first already).
  const mine = useMemo(() => orders.filter((o) => o.shiftId === shift?.id), [orders, shift?.id]);
  const summary = shift ? summarizeShift(shift, orders) : null;
  const list = mine.filter((o) => !q || o.invoiceNo.toLowerCase().includes(q.toLowerCase()) || o.customerName?.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className={page}>
      <PageHeader title="Sales this shift" subtitle="Tap a sale to view or reprint its receipt." />
      {summary && !hideTotals && (
        <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Stat label="Sales" value={num(summary.orders)} icon={Receipt} />
          <Stat label="Takings" value={lkr(summary.sales)} icon={ShoppingBag} />
          <Stat label="Cash" value={lkr(summary.cash)} icon={Banknote} />
          <Stat label="Card / Bank / Cheque" value={lkr(summary.card + summary.bankTransfer + summary.cheque)} icon={CreditCard} />
        </div>
      )}
      <Panel padded={false}>
        <div className="p-4 pb-2">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by receipt no. or customer" className="field pl-10" />
          </div>
        </div>
        <div className="divide-y divide-brand-100/60">
          {list.map((o) => (
            <button key={o.id} onClick={() => setOpen(o)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/60 sm:gap-4 sm:px-5">
              <div className="hidden w-16 shrink-0 text-sm font-semibold text-slate-500 tabular-nums sm:block">{time(o.createdAt)}</div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-800">{o.customerName ?? 'Walk-in customer'}</div>
                <div className="truncate text-xs text-slate-500">
                  <span className="sm:hidden">{time(o.createdAt)} · </span>
                  {o.invoiceNo} · {o.lines.length} item{o.lines.length === 1 ? '' : 's'}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-4">
                <PaymentBadge order={o} />
                <div className="text-right text-sm font-bold text-slate-900 tabular-nums sm:w-32">{lkr(o.total)}</div>
              </div>
            </button>
          ))}
        </div>
        {list.length === 0 && <EmptyState icon={Receipt} title={mine.length ? 'No matching sales' : 'No sales yet this shift'} />}
      </Panel>
      {open && <ReceiptModal order={open} onClose={() => setOpen(null)} />}
    </div>
  );
};

/* ---------- Customers ---------- */

export const CashierCustomers: React.FC<{ onStartSale: () => void }> = ({ onStartSale }) => {
  const { customers } = useStore();
  const dispatch = useCartDispatch();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const digits = s.replace(/\D/g, '');
    return customers.filter(
      (c) => !s || c.name.toLowerCase().includes(s) || c.companyName?.toLowerCase().includes(s) || (digits && c.phone.replace(/\D/g, '').includes(digits))
    );
  }, [customers, q]);

  const startSale = (id: string) => {
    dispatch({ type: 'customer', customerId: id });
    onStartSale();
  };

  return (
    <div className={page}>
      <PageHeader
        title="Customers"
        subtitle="Look up a customer to see their points, balance and notes."
        actions={
          <Button variant="primary" icon={UserPlus} onClick={() => setAdding(true)}>
            New customer
          </Button>
        }
      />
      <div className="relative mb-4 max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or phone" className="field pl-10" />
      </div>
      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {list.map((c) => (
          <div key={c.id} className="glass flex flex-col rounded-3xl p-4">
            <div className="flex items-center gap-3">
              <Avatar text={initials(c.name)} className="size-11" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-slate-900">{c.name}</div>
                {c.companyName && <div className="truncate text-xs font-medium text-brand-700">{c.companyName}</div>}
                <div className="flex items-center gap-1 text-xs text-slate-500">
                  <Phone className="size-3" />
                  {c.phone}
                </div>
              </div>
              <Badge tone="brand">
                <Sparkles className="size-3" />
                {c.points.toLocaleString()} pts
              </Badge>
            </div>
            {c.notes && <p className="mt-3 rounded-xl bg-white/60 px-3 py-2 text-xs text-slate-600">{c.notes}</p>}
            <div className="mt-3 flex items-center justify-between gap-2 pt-1">
              <span className="text-xs text-slate-500">{c.balance > 0 ? `Owes ${lkr(c.balance)}` : 'No balance owed'}</span>
              <Button size="sm" icon={ShoppingBag} onClick={() => startSale(c.id)}>
                Start sale
              </Button>
            </div>
          </div>
        ))}
      </div>
      {list.length === 0 && <EmptyState icon={Users} title="No customers found" />}
      <Modal open={adding} onClose={() => setAdding(false)} title="New customer" icon={UserPlus} width="max-w-md">
        <CustomerForm onSaved={() => setAdding(false)} onCancel={() => setAdding(false)} />
      </Modal>
    </div>
  );
};

/* ---------- Shift & cash-up ---------- */

export const ShiftPage: React.FC = () => {
  const { orders } = useStore();
  const { shift } = useTill();
  const { recordCash, closeShift } = useActions();
  const toast = useToast();
  const [type, setType] = useState<'in' | 'out'>('out');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [closing, setClosing] = useState(false);
  const [counted, setCounted] = useState('');
  const hideTotals = useHideTotals();

  if (!shift) return null;
  const s = summarizeShift(shift, orders);
  const countedNum = parseFloat(counted) || 0;
  const diff = Math.round((countedNum - s.expectedCash) * 100) / 100;

  const saveMovement = (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseFloat(amount);
    if (!(n > 0) || !reason.trim()) return;
    recordCash(shift.id, type, n, reason.trim());
    toast(type === 'in' ? 'Cash added to drawer' : 'Cash taken out recorded');
    setAmount('');
    setReason('');
  };

  const confirmClose = () => {
    closeShift(shift.id, countedNum);
    setClosing(false);
    toast('Shift closed. Thank you!');
  };

  const Row = ({ label, value, tone }: { label: string; value: number; tone?: 'plus' | 'minus' }) => (
    <div className="flex justify-between py-1.5 text-sm">
      <span className="text-slate-600">{label}</span>
      <span className={cx('font-semibold tabular-nums', tone === 'minus' ? 'text-rose-600' : 'text-slate-800')}>
        {tone === 'minus' ? '−' : tone === 'plus' ? '+' : ''}
        {lkr(value)}
      </span>
    </div>
  );

  return (
    <div className={page}>
      <PageHeader
        title="My shift"
        subtitle={`Opened at ${time(shift.openedAt)} by ${shift.cashierName}`}
        actions={
          <Button variant="primary" icon={Lock} onClick={() => setClosing(true)}>
            Close shift
          </Button>
        }
      />
      {!hideTotals && <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Sales" value={`${num(s.orders)} · ${lkr(s.sales)}`} icon={Receipt} />
        <Stat label="Cash" value={lkr(s.cash)} icon={Banknote} />
        <Stat label="Card" value={lkr(s.card)} icon={CreditCard} />
        <Stat label="Bank / Cheque" value={lkr(s.bankTransfer + s.cheque)} icon={Wallet} />
      </div>}
      <div className="grid gap-4 xl:grid-cols-2">
        {!hideTotals && <Panel title="Cash drawer" subtitle="What should be in the drawer right now">
          <Row label="Opening cash" value={shift.openingFloat} />
          <Row label="Cash sales" value={s.cash} tone="plus" />
          <Row label="Cash added" value={s.cashIn} tone="plus" />
          <Row label="Cash taken out" value={s.cashOut} tone="minus" />
          <div className="mt-2 flex items-baseline justify-between border-t border-brand-100 pt-3">
            <span className="font-bold text-slate-900">Expected in drawer</span>
            <span className="text-xl font-bold text-brand-700">{lkr(s.expectedCash)}</span>
          </div>
        </Panel>}

        <Panel title="Add or take out cash" subtitle="e.g. change top-up, courier or petty cash">
          <form onSubmit={saveMovement} className="space-y-3">
            <Segmented
              className="w-full"
              value={type}
              onChange={setType}
              options={[
                { value: 'out', label: 'Take out', icon: ArrowUpRight },
                { value: 'in', label: 'Add cash', icon: ArrowDownLeft },
              ]}
            />
            <div className="grid gap-2 sm:grid-cols-[1fr_2fr]">
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="Amount" className="field" />
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" className="field" />
            </div>
            <Button type="submit" className="w-full" disabled={!(parseFloat(amount) > 0) || !reason.trim()}>
              Record
            </Button>
          </form>
          {shift.movements.length > 0 && (
            <div className="mt-4 divide-y divide-brand-100/60 border-t border-brand-100/60">
              {shift.movements
                .slice()
                .reverse()
                .map((m, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-slate-600">
                      <span className="text-slate-400">{time(m.at)}</span> · {m.reason}
                    </span>
                    <span className={cx('font-semibold', m.type === 'out' ? 'text-rose-600' : 'text-emerald-700')}>
                      {m.type === 'out' ? '−' : '+'}
                      {lkr(m.amount)}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </Panel>
      </div>

      <Modal
        open={closing}
        onClose={() => setClosing(false)}
        title="Close shift"
        subtitle="Count all the cash in the drawer"
        icon={Lock}
        width="max-w-md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setClosing(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={counted === ''} onClick={confirmClose}>
              Close shift
            </Button>
          </>
        }
      >
        <Field label="Cash counted (LKR)">
          <input value={counted} onChange={(e) => setCounted(e.target.value)} inputMode="decimal" className="field h-14 text-2xl font-bold" placeholder="0.00" />
        </Field>
        {counted !== '' && !hideTotals && (
          <div
            className={cx(
              'animate-fade mt-4 rounded-2xl px-4 py-3 text-sm font-semibold ring-1',
              diff === 0 ? 'bg-emerald-50 text-emerald-800 ring-emerald-200/70' : 'bg-amber-50 text-amber-800 ring-amber-200/70'
            )}
          >
            {diff === 0 ? 'Drawer balances exactly.' : diff > 0 ? `${lkr(diff)} more than expected.` : `${lkr(-diff)} short of expected.`}
          </div>
        )}
        <p className="mt-4 text-xs text-slate-500">Once closed, the till locks until the next shift is opened. The admin sees this cash-up in their reports.</p>
      </Modal>
    </div>
  );
};

/* ---------- Settings (this device) ---------- */

export const CashierSettings: React.FC = () => {
  const { settings } = useStore();
  const { updateSettings } = useActions();
  return (
    <div className={page}>
      <PageHeader title="Settings" />
      <div className="grid gap-4 xl:grid-cols-2">
        <PrinterPanel receipt={settings} onReceiptChange={updateSettings} />
        <div className="space-y-4">
          <SyncPanel />
          <AppearancePanel />
          <ShortcutsPanel />
        </div>
      </div>
    </div>
  );
};
