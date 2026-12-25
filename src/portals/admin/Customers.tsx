import React, { useDeferredValue, useMemo, useState } from 'react';
import { Download, FileText, HandCoins, Pencil, Receipt, Search, Share2, Sparkles, UserPlus, Users } from 'lucide-react';
import type { Customer } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { date, dateTime, initials, lkr, lkrWhole } from '../../lib/format';
import { downloadCsv } from './shared';
import { lineNet } from '../../lib/totals';
import { Avatar, Badge, Button, EmptyState, Field, IconButton, Modal, PageHeader, Panel, useToast } from '../../components/ui';
import { adminPage } from './shared';
import { findDuplicatePhone } from '../cashier/CustomerPicker';

const CustomerEditor: React.FC<{ customer: Customer | null; onClose: () => void }> = ({ customer, onClose }) => {
  const { saveCustomer } = useActions();
  const { customers } = useStore();
  const toast = useToast();
  const [f, setF] = useState({
    name: customer?.name ?? '',
    companyName: customer?.companyName ?? '',
    phone: customer?.phone ?? '',
    email: customer?.email ?? '',
    address: customer?.address ?? '',
    notes: customer?.notes ?? '',
    creditLimit: String(customer?.creditLimit ?? 0),
  });
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const duplicate = findDuplicatePhone(customers, f.phone, customer?.id);
  const valid = f.name.trim() && f.phone.trim() && !duplicate;

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    saveCustomer({
      ...(customer ?? { balance: 0, points: 0 }),
      name: f.name.trim(),
      companyName: f.companyName.trim() || undefined,
      phone: f.phone.trim(),
      email: f.email.trim() || undefined,
      address: f.address.trim() || undefined,
      notes: f.notes.trim() || undefined,
      creditLimit: Math.max(0, parseFloat(f.creditLimit) || 0),
    });
    toast(customer ? 'Customer updated' : 'Customer added');
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={customer ? 'Edit customer' : 'New customer'}
      icon={customer ? Pencil : UserPlus}
      width="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="customer-form" variant="primary" disabled={!valid}>
            Save
          </Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={save} className="space-y-3">
        <Field label="Customer / Contact Name">
          <input value={f.name} onChange={(e) => set('name', e.target.value)} className="field" placeholder="e.g. Mohamed Rizvi" />
        </Field>
        <Field label="Workshop / Business Name (Optional)">
          <input value={f.companyName} onChange={(e) => set('companyName', e.target.value)} className="field" placeholder="e.g. Rizvi Sofa & Cushion Center" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mobile number">
            <input value={f.phone} onChange={(e) => set('phone', e.target.value)} inputMode="tel" className="field" placeholder="077 123 4567" />
            {duplicate && <span className="mt-1 block text-xs font-semibold text-rose-600">Already used by {duplicate.name}.</span>}
          </Field>
          <Field label="Email" hint="Optional">
            <input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} className="field" />
          </Field>
        </div>
        <Field label="Address in Kandy" hint="Optional">
          <input value={f.address} onChange={(e) => set('address', e.target.value)} className="field" placeholder="e.g. Peradeniya Road, Kandy" />
        </Field>
        <Field label="Credit limit (LKR)" hint="Maximum allowed unpaid credit">
          <input value={f.creditLimit} onChange={(e) => set('creditLimit', e.target.value)} inputMode="decimal" className="field font-bold" />
        </Field>
        <Field label="Material Preferences & Workshop Notes" hint="Optional">
          <textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} rows={2} className="field resize-none" placeholder="e.g. Regular grass carpet & sofa rexine buyer" />
        </Field>
      </form>
    </Modal>
  );
};

const PaymentReceiver: React.FC<{ customer: Customer; onClose: () => void }> = ({ customer, onClose }) => {
  const { receiveCustomerPayment } = useActions();
  const toast = useToast();
  const [amount, setAmount] = useState(String(customer.balance));
  const n = parseFloat(amount) || 0;
  const valid = n > 0 && n <= customer.balance + 0.001;

  const save = () => {
    if (!valid) return;
    receiveCustomerPayment(customer.id, n);
    toast(`${lkr(n)} received from ${customer.name}`);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Receive payment"
      subtitle={customer.name}
      icon={HandCoins}
      width="max-w-sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!valid} onClick={save}>
            Record payment
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600">
        Currently owes <span className="font-bold text-slate-900">{lkr(customer.balance)}</span>
      </p>
      <Field label="Amount paid (LKR)">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} inputMode="decimal" className="field h-12 text-lg font-bold" />
      </Field>
    </Modal>
  );
};


const CustomerStatementModal: React.FC<{
  customer: Customer | null;
  onClose: () => void;
  onReceivePayment: (c: Customer) => void;
}> = ({ customer, onClose, onReceivePayment }) => {
  const { orders, outlets, settings } = useStore();
  if (!customer) return null;

  const customerOrders = orders.filter((o) => o.customerId === customer.id && o.status !== 'cancelled');
  // Bills still owed: on account, or saved as pending and not yet paid.
  const creditOrders = customerOrders.filter((o) => o.status === 'credit' || o.status === 'pending');

  const shareStatementWhatsApp = () => {
    const text =
      `*STATEMENT OF ACCOUNT - ${settings.businessName.toUpperCase()}*\n` +
      `Customer: ${customer.name}${customer.companyName ? ` (${customer.companyName})` : ''}\n` +
      `Phone: ${customer.phone}\n` +
      `Current Balance Due: LKR ${customer.balance.toLocaleString('en-LK')}\n` +
      `Credit Limit: LKR ${customer.creditLimit.toLocaleString('en-LK')}\n\n` +
      `*OUTSTANDING BILLS / INVOICES:*\n` +
      (creditOrders.length > 0
        ? creditOrders
            .map(
              (o) =>
                `• ${o.invoiceNo} (${date(o.createdAt)}): Total LKR ${o.total.toLocaleString('en-LK')} (Credit: LKR ${o.paid.credit.toLocaleString('en-LK')})`
            )
            .join('\n')
        : 'No unpaid invoices on file.') +
      `\n\nThank you for doing business with ${settings.businessName} Kandy!`;

    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  const handleExportCsv = () => {
    downloadCsv(
      `statement-${customer.name.toLowerCase().replace(/\s+/g, '-')}.csv`,
      [
        ['Invoice No', 'Date', 'Outlet', 'Items', 'Total (LKR)', 'Paid Now (LKR)', 'Charged to Credit (LKR)', 'Status'],
        ...customerOrders.map((o) => [
          o.invoiceNo,
          o.createdAt,
          outlets.find((out) => out.id === o.outletId)?.shortName || o.outletId,
          o.lines.map((l) => `${l.name} (${l.displayQtyString})`).join('; '),
          String(o.total),
          String(o.total - (o.paid.credit || 0)),
          String(o.paid.credit || 0),
          o.status,
        ]),
      ]
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Credit Statement: ${customer.name}`}
      subtitle={customer.companyName ? `${customer.companyName} · ${customer.phone}` : customer.phone}
      icon={FileText}
      width="max-w-3xl"
      footer={
        <div className="flex flex-wrap items-center justify-between w-full gap-2">
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="secondary" icon={Download} onClick={handleExportCsv}>
              Export CSV
            </Button>
            <Button size="sm" variant="secondary" icon={Share2} onClick={shareStatementWhatsApp}>
              WhatsApp Statement
            </Button>
          </div>

          <div className="flex items-center gap-2">
            {customer.balance > 0 && (
              <Button
                size="sm"
                variant="primary"
                icon={HandCoins}
                onClick={() => {
                  onClose();
                  onReceivePayment(customer);
                }}
              >
                Receive Payment ({lkr(customer.balance)})
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Customer Balance Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="tile p-3 bg-amber-50/60 rounded-2xl">
            <span className="text-[11px] font-semibold text-slate-500 block">Total Due / Balance</span>
            <span className="text-xl font-bold text-amber-900">{lkr(customer.balance)}</span>
          </div>
          <div className="tile p-3 bg-slate-50 rounded-2xl">
            <span className="text-[11px] font-semibold text-slate-500 block">Credit Limit</span>
            <span className="text-base font-bold text-slate-900">{lkr(customer.creditLimit)}</span>
          </div>
          <div className="tile p-3 bg-slate-50 rounded-2xl">
            <span className="text-[11px] font-semibold text-slate-500 block">Available Credit</span>
            <span className="text-base font-bold text-emerald-700">
              {lkr(Math.max(0, customer.creditLimit - customer.balance))}
            </span>
          </div>
          <div className="tile p-3 bg-slate-50 rounded-2xl">
            <span className="text-[11px] font-semibold text-slate-500 block">Total Orders</span>
            <span className="text-base font-bold text-slate-900">{customerOrders.length}</span>
          </div>
        </div>

        {/* Invoice Breakdown */}
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
            Invoice-Level Breakdown ({customerOrders.length} bills)
          </h4>

          <div className="divide-y divide-brand-100/60 rounded-2xl bg-white ring-1 ring-brand-100/70 overflow-hidden text-xs">
            {customerOrders.map((o) => {
              const outletName = outlets.find((out) => out.id === o.outletId)?.shortName || 'Store';
              const onCredit = o.status === 'credit' || o.status === 'pending';
              return (
                <div key={o.id} className="p-3 transition-colors hover:bg-slate-50/70">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{o.invoiceNo}</span>
                      <span className="text-[11px] text-slate-400">· {outletName}</span>
                      <span className="text-[11px] text-slate-500">· {dateTime(o.createdAt)}</span>
                    </div>
                    <Badge tone={o.status === 'paid' ? 'good' : onCredit ? 'warn' : 'bad'}>
                      {o.status === 'pending' ? `Unpaid: ${lkr(o.total)}` : onCredit ? `Credit: ${lkr(o.paid.credit || o.total)}` : 'Fully Paid'}
                    </Badge>
                  </div>

                  <div className="mt-1 flex items-center justify-between text-slate-600">
                    <div>
                      <span>Total: <strong className="text-slate-900 font-bold">{lkr(o.total)}</strong></span>
                      {o.discount > 0 && <span className="ml-2 text-emerald-700">(−{lkr(o.discount)} discount)</span>}
                    </div>
                    {o.paid.cash + o.paid.card + (o.paid.bankTransfer || 0) + (o.paid.cheque || 0) > 0 && (
                      <div className="text-[11px] text-slate-500">
                        Paid: {o.paid.cash > 0 ? `Cash ${lkr(o.paid.cash)} ` : ''}
                        {o.paid.card > 0 ? `Card ${lkr(o.paid.card)} ` : ''}
                        {o.paid.bankTransfer ? `Bank ${lkr(o.paid.bankTransfer)} ` : ''}
                        {o.paid.cheque ? `Cheque ${lkr(o.paid.cheque)}` : ''}
                      </div>
                    )}
                  </div>

                  <div className="mt-1.5 rounded-lg bg-slate-50 p-2 text-slate-700 space-y-0.5">
                    {o.lines.map((line, idx) => (
                      <div key={idx} className="flex justify-between text-[11px]">
                        <span>• {line.name} ({line.displayQtyString})</span>
                        <span className="font-semibold">{lkr(lineNet(line))}</span>
                      </div>
                    ))}
                  </div>

                  {o.note && <div className="mt-1 text-[11px] italic text-slate-500">Note: {o.note}</div>}
                </div>
              );
            })}

            {customerOrders.length === 0 && (
              <div className="p-8 text-center text-slate-400">
                No orders logged for this customer yet.
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};

export const Customers: React.FC = () => {
  const { customers, orders } = useStore();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Customer | null | 'new'>(null);
  const [paying, setPaying] = useState<Customer | null>(null);
  const [statementCustomer, setStatementCustomer] = useState<Customer | null>(null);
  const dq = useDeferredValue(q);

  const history = useMemo(() => {
    const m = new Map<string, { spent: number; visits: number; last: string }>();
    for (const o of orders) {
      if (!o.customerId || o.status === 'cancelled') continue;
      const e = m.get(o.customerId) ?? { spent: 0, visits: 0, last: o.createdAt };
      e.spent += o.total;
      e.visits += 1;
      if (o.createdAt > e.last) e.last = o.createdAt;
      m.set(o.customerId, e);
    }
    return m;
  }, [orders]);

  const list = useMemo(() => {
    const s = dq.trim().toLowerCase();
    const digits = s.replace(/\D/g, '');
    return customers.filter(
      (c) =>
        !s ||
        c.name.toLowerCase().includes(s) ||
        c.companyName?.toLowerCase().includes(s) ||
        (digits && c.phone.replace(/\D/g, '').includes(digits)) ||
        c.email?.toLowerCase().includes(s)
    );
  }, [customers, dq]);

  const owed = customers.reduce((s, c) => s + c.balance, 0);

  return (
    <div className={adminPage}>
      <PageHeader
        title="Customers"
        subtitle={`${customers.length} customers · ${lkr(owed)} owed to you on account`}
        actions={
          <Button variant="primary" icon={UserPlus} onClick={() => setEditing('new')}>
            New customer
          </Button>
        }
      />
      <div className="relative mb-4 sm:max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, workshop, phone or email" className="field pl-10" />
      </div>

      <Panel padded={false} className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-brand-100/70 bg-white/40 text-left text-xs font-semibold text-slate-500">
                <th className="px-5 py-3">Customer</th>
                <th className="px-3 py-3">Points</th>
                <th className="px-3 py-3 text-right">Spent</th>
                <th className="px-3 py-3">Last visit</th>
                <th className="px-3 py-3 text-right">Owes</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-100/50">
              {list.map((c) => {
                const h = history.get(c.id);
                return (
                  <tr key={c.id} className="transition-colors hover:bg-white/50">
                    <td className="max-w-xs px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar text={initials(c.name)} />
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-800">{c.name}</div>
                          {c.companyName && <div className="truncate text-xs font-medium text-brand-700">{c.companyName}</div>}
                          <div className="truncate text-xs text-slate-500" title={c.notes}>
                            {c.phone}
                            {c.notes ? ` · ${c.notes}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone="brand">
                        <Sparkles className="size-3" />
                        {c.points.toLocaleString()}
                      </Badge>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold whitespace-nowrap text-slate-700 tabular-nums">{h ? lkrWhole(h.spent) : '—'}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-600">{h ? date(h.last) : '—'}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      {c.balance > 0 ? (
                        <span className="font-bold text-amber-700 tabular-nums">{lkr(c.balance)}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                      {c.creditLimit > 0 && <div className="text-[11px] text-slate-400">of {lkrWhole(c.creditLimit)} limit</div>}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1">
                        {c.balance > 0 && (
                          <Button size="sm" icon={HandCoins} onClick={() => setPaying(c)}>
                            Receive
                          </Button>
                        )}
                        <Button size="sm" variant="secondary" icon={FileText} onClick={() => setStatementCustomer(c)}>
                          Statement
                        </Button>
                        <IconButton icon={Pencil} label="Edit customer" onClick={() => setEditing(c)} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {list.length === 0 && <EmptyState icon={Users} title="No customers found" />}
      </Panel>

      {editing && <CustomerEditor customer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {paying && <PaymentReceiver customer={paying} onClose={() => setPaying(null)} />}
      {statementCustomer && (
        <CustomerStatementModal
          customer={statementCustomer}
          onClose={() => setStatementCustomer(null)}
          onReceivePayment={(c) => setPaying(c)}
        />
      )}
    </div>
  );
};
