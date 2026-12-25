import React, { useMemo, useState } from 'react';
import {
  Banknote,
  Building,
  Calendar,
  CheckCircle,
  CircleAlert,
  CreditCard,
  FileCheck,
  Split,
  Wallet,
} from 'lucide-react';
import type { CartLine, Customer, Order, PaymentBreakdown, PaymentMethod } from '../../types/pos';
import { useActions, useTill } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { lkr, num } from '../../lib/format';
import type { Totals } from '../../lib/totals';
import { Button, cx, Field, Modal, Segmented } from '../../components/ui';

const CARD_TYPES = ['Visa', 'Mastercard', 'Amex', 'LankaPay'];
const round2 = (n: number) => Math.round(n * 100) / 100;
const parse = (s: string) => {
  const n = parseFloat(s.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? round2(n) : 0;
};

const quickCash = (total: number) => {
  const ups = [500, 1000, 2000, 5000, 10000].map((step) => Math.ceil(total / step) * step).filter((v) => v > total);
  return [...new Set(ups)].slice(0, 3);
};

export const PaymentModal: React.FC<{
  totals: Totals;
  lines: CartLine[];
  customer?: Customer;
  onClose: () => void;
  onPaid: (order: Order) => void;
}> = ({ totals, lines, customer, onClose, onPaid }) => {
  const { checkout } = useActions();
  const { outlet } = useTill();
  const { user } = useAuth();
  const total = totals.total;
  const creditRoom = customer ? round2(customer.creditLimit - customer.balance) : 0;

  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [received, setReceived] = useState('');
  const [cardType, setCardType] = useState(CARD_TYPES[0]);
  const [cardRef, setCardRef] = useState('');
  const [bankName, setBankName] = useState('Commercial Bank');
  const [bankRef, setBankRef] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [chequeDueDate, setChequeDueDate] = useState('');
  const [split, setSplit] = useState({ cash: '', card: '', bank: '', credit: '' });
  const [note, setNote] = useState('');

  const cashGiven = received ? parse(received) : total;
  const splitPaid: PaymentBreakdown = {
    cash: parse(split.cash),
    card: parse(split.card),
    bankTransfer: parse(split.bank),
    credit: parse(split.credit),
  };
  const splitSum = round2(splitPaid.cash + splitPaid.card + (splitPaid.bankTransfer || 0) + splitPaid.credit);
  const splitLeft = round2(total - splitSum);

  const problem = useMemo(() => {
    if (method === 'cash' && cashGiven < total) return `${lkr(total - cashGiven)} still to pay`;
    if (method === 'credit' || (method === 'split' && splitPaid.credit > 0)) {
      if (!customer) return 'Please add a customer or workshop to charge on store credit';
      const need = method === 'credit' ? total : splitPaid.credit;
      if (need > creditRoom) return `${customer.name} has only ${lkr(Math.max(0, creditRoom))} credit limit available`;
    }
    if (method === 'bank_transfer' && !bankRef.trim()) {
      return 'Please enter bank transfer reference or transaction ID';
    }
    if (method === 'cheque' && !chequeNo.trim()) {
      return 'Please enter cheque number';
    }
    if (method === 'split' && Math.abs(splitLeft) >= 0.01) {
      return splitLeft > 0 ? `${lkr(splitLeft)} still to allocate` : `${lkr(-splitLeft)} exceeds total`;
    }
    return null;
  }, [method, cashGiven, total, customer, creditRoom, splitPaid.credit, splitLeft, bankRef, chequeNo]);

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (problem) return;

    let paid: PaymentBreakdown;
    let tendered = 0;

    if (method === 'cash') {
      paid = { cash: total, card: 0, credit: 0 };
      tendered = cashGiven;
    } else if (method === 'card') {
      paid = { cash: 0, card: total, credit: 0 };
    } else if (method === 'bank_transfer') {
      paid = { cash: 0, card: 0, bankTransfer: total, credit: 0 };
    } else if (method === 'cheque') {
      paid = { cash: 0, card: 0, cheque: total, credit: 0 };
    } else if (method === 'credit') {
      paid = { cash: 0, card: 0, credit: total };
    } else {
      paid = splitPaid;
      tendered = splitPaid.cash;
    }

    const order = checkout({
      lines,
      outletId: outlet.id,
      customer,
      method,
      paid,
      tendered,
      cardType: (paid.card || 0) > 0 ? cardType : undefined,
      cardRef: (paid.card || 0) > 0 ? cardRef : undefined,
      bankName: (paid.bankTransfer || 0) > 0 ? bankName : undefined,
      bankRef: (paid.bankTransfer || 0) > 0 ? bankRef : undefined,
      chequeNo: (paid.cheque || 0) > 0 ? chequeNo : undefined,
      chequeDueDate: (paid.cheque || 0) > 0 ? chequeDueDate : undefined,
      note,
      customDiscount: totals.customDiscount,
      customTotal: totals.isOverridden ? total : undefined,
      cashierName: user?.name ?? 'Cashier',
    });

    onPaid(order);
  };

  const change = method === 'cash' ? Math.max(0, cashGiven - total) : 0;

  return (
    <Modal
      open
      onClose={onClose}
      width="max-w-xl"
      title="Complete Bill Payment"
      subtitle={customer ? `Customer: ${customer.name} (${customer.companyName || 'Retail'})` : 'Walk-in Customer'}
      icon={Wallet}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="lg"
            disabled={!!problem}
            onClick={() => submit()}
            className="min-w-52 shadow-lg shadow-brand-600/30"
          >
            Confirm & Print Bill
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {/* Total Header Banner */}
        <div className="tile flex items-center justify-between rounded-2xl p-4 bg-gradient-to-r from-brand-50 to-amber-50">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {totals.isOverridden ? 'Negotiated Agreed Total' : 'Total Payable'}
            </div>
            <div className="text-2xl font-bold tracking-tight text-slate-900">{lkr(total)}</div>
            {totals.discount > 0 && (
              <div className="text-[11px] font-semibold text-emerald-700">
                Includes −{lkr(totals.discount)} discount
              </div>
            )}
          </div>
          <div className="text-right text-xs text-slate-500">
            <div>
              {lines.length} item{lines.length === 1 ? '' : 's'}
            </div>
            {customer && (
              <div className="mt-0.5 font-medium text-brand-700">
                Credit Limit: {lkr(customer.creditLimit)}
              </div>
            )}
          </div>
        </div>

        {/* Payment Method Selector */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-600">Choose Payment Method:</label>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {[
              { id: 'cash', label: 'Cash', icon: Banknote },
              { id: 'card', label: 'Card', icon: CreditCard },
              { id: 'bank_transfer', label: 'Bank', icon: Building },
              { id: 'cheque', label: 'Cheque', icon: FileCheck },
              { id: 'credit', label: 'Credit', icon: Wallet },
              { id: 'split', label: 'Split', icon: Split },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setMethod(id as PaymentMethod)}
                className={cx(
                  'flex flex-col items-center justify-center gap-1.5 rounded-2xl p-2.5 text-xs font-bold transition-all',
                  method === id
                    ? 'bg-brand-600 text-white shadow-md shadow-brand-600/30 scale-102'
                    : 'bg-white text-slate-700 ring-1 ring-brand-100 hover:bg-brand-50'
                )}
              >
                <Icon className="size-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Cash Tendered View */}
        {method === 'cash' && (
          <div className="space-y-3 rounded-2xl bg-white/70 p-4 ring-1 ring-brand-100">
            <Field label="Cash Handed Over (LKR)">
              <input
                type="number"
                step="any"
                value={received}
                onChange={(e) => setReceived(e.target.value)}
                placeholder={String(total)}
                className="field h-12 text-lg font-bold"
                autoFocus
              />
            </Field>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setReceived(String(total))}
                className="rounded-xl bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-100"
              >
                Exact ({lkr(total)})
              </button>
              {quickCash(total).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setReceived(String(q))}
                  className="rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                >
                  {lkr(q)}
                </button>
              ))}
            </div>

            {change > 0 && (
              <div className="flex items-center justify-between rounded-xl bg-emerald-50 p-3 text-emerald-900 ring-1 ring-emerald-200">
                <span className="font-semibold text-sm">Change to Return:</span>
                <span className="text-xl font-bold">{lkr(change)}</span>
              </div>
            )}
          </div>
        )}

        {/* Card Terminal View */}
        {method === 'card' && (
          <div className="space-y-3 rounded-2xl bg-white/70 p-4 ring-1 ring-brand-100">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Card Network">
                <select
                  value={cardType}
                  onChange={(e) => setCardType(e.target.value)}
                  className="field h-11"
                >
                  {CARD_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </Field>
              <Field label="Terminal Auth / Approval Code">
                <input
                  value={cardRef}
                  onChange={(e) => setCardRef(e.target.value)}
                  placeholder="e.g. 082914"
                  className="field h-11"
                  autoFocus
                />
              </Field>
            </div>
            <p className="text-xs text-slate-500">
              Swipe or tap card on POS terminal at counter, then enter slip approval number.
            </p>
          </div>
        )}

        {/* Bank Transfer View */}
        {method === 'bank_transfer' && (
          <div className="space-y-3 rounded-2xl bg-white/70 p-4 ring-1 ring-brand-100">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Deposited Bank">
                <input
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="Commercial Bank / Sampath / HNB"
                  className="field h-11"
                />
              </Field>
              <Field label="Transfer Ref / Slip No.">
                <input
                  value={bankRef}
                  onChange={(e) => setBankRef(e.target.value)}
                  placeholder="e.g. TXN-89302"
                  className="field h-11"
                  autoFocus
                />
              </Field>
            </div>
            <p className="text-xs text-slate-500">
              Direct bank transfer or online deposit into Deen Leather account.
            </p>
          </div>
        )}

        {/* Cheque View */}
        {method === 'cheque' && (
          <div className="space-y-3 rounded-2xl bg-white/70 p-4 ring-1 ring-brand-100">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cheque Number">
                <input
                  value={chequeNo}
                  onChange={(e) => setChequeNo(e.target.value)}
                  placeholder="e.g. 883902"
                  className="field h-11"
                  autoFocus
                />
              </Field>
              <Field label="Cheque Realization / Due Date">
                <input
                  type="date"
                  value={chequeDueDate}
                  onChange={(e) => setChequeDueDate(e.target.value)}
                  className="field h-11"
                />
              </Field>
            </div>
          </div>
        )}

        {/* Customer Store Credit View */}
        {method === 'credit' && (
          <div className="space-y-3 rounded-2xl bg-amber-50/70 p-4 ring-1 ring-amber-200">
            {customer ? (
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900">{customer.name}</span>
                  <span className="text-xs font-semibold text-slate-600">
                    Remaining Limit: {lkr(Math.max(0, creditRoom))}
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  Current debt: {lkr(customer.balance)} · After this sale: <strong>{lkr(customer.balance + total)}</strong>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs font-bold text-rose-600">
                <CircleAlert className="size-4" />
                <span>You must select a customer before charging on store credit.</span>
              </div>
            )}
          </div>
        )}

        {/* Split Payment View */}
        {method === 'split' && (
          <div className="space-y-3 rounded-2xl bg-white/70 p-4 ring-1 ring-brand-100">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Cash (LKR)">
                <input
                  type="number"
                  value={split.cash}
                  onChange={(e) => setSplit((s) => ({ ...s, cash: e.target.value }))}
                  placeholder="0"
                  className="field"
                />
              </Field>
              <Field label="Card (LKR)">
                <input
                  type="number"
                  value={split.card}
                  onChange={(e) => setSplit((s) => ({ ...s, card: e.target.value }))}
                  placeholder="0"
                  className="field"
                />
              </Field>
              <Field label="Bank (LKR)">
                <input
                  type="number"
                  value={split.bank}
                  onChange={(e) => setSplit((s) => ({ ...s, bank: e.target.value }))}
                  placeholder="0"
                  className="field"
                />
              </Field>
              <Field label="Credit (LKR)">
                <input
                  type="number"
                  value={split.credit}
                  onChange={(e) => setSplit((s) => ({ ...s, credit: e.target.value }))}
                  placeholder="0"
                  className="field"
                />
              </Field>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Allocated: {lkr(splitSum)}</span>
              <span className={splitLeft === 0 ? 'font-bold text-emerald-600' : 'font-bold text-rose-600'}>
                {splitLeft === 0 ? 'Balanced' : `Remaining: ${lkr(splitLeft)}`}
              </span>
            </div>
          </div>
        )}

        {/* Bill Notes / Remarks */}
        <Field label="Bill Notes / Cutting Instructions" hint="Optional">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Cut 2 pieces of 2ft 2in; Pick up at Katugastota store"
            className="field"
          />
        </Field>

        {problem && (
          <div className="flex items-center gap-2 rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
            <CircleAlert className="size-4 shrink-0" />
            <span>{problem}</span>
          </div>
        )}
      </form>
    </Modal>
  );
};
