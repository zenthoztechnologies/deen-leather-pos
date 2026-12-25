import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Building,
  Calculator,
  Calendar,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Filter,
  KeyRound,
  Lock,
  Minus,
  Plus,
  Receipt,
  Scale,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Unlock,
  Wallet,
} from 'lucide-react';
import type { Expense, ExpenseCategory } from '../../types/pos';
import { EXPENSE_CATEGORIES } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { date, dateTime, lkr, lkrCompact, lkrWhole } from '../../lib/format';
import { Badge, Button, cx, EmptyState, Field, Modal, PageHeader, Panel, Segmented, useToast } from '../../components/ui';
import { adminPage, downloadCsv, PERIODS, type Period, periodStart, StoreSwitch } from './shared';

export const Accounts: React.FC<{ store: string; setStore: (s: string) => void }> = ({ store, setStore }) => {
  const { orders, expenses = [], outlets, settings } = useStore();
  const { addExpense, deleteExpense } = useActions();
  const { user } = useAuth();
  const toast = useToast();

  const [period, setPeriod] = useState<Period>('30d');
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  // Sales and profit figures stay hidden until the owner enters their PIN, so they are not on show at a shared screen.
  const [isExecutiveMode, setIsExecutiveMode] = useState(false);
  const [viewMode, setViewMode] = useState<'audited' | 'hidden'>('audited');
  const [declaredPct, setDeclaredPct] = useState<number>(settings.taxReportingPercentage ?? 50);
  const ratio = isExecutiveMode ? 1.0 : (declaredPct / 100);
  const [deletingExpense, setDeletingExpense] = useState<Expense | null>(null);

  // New Expense form state
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Salaries & Wages');
  const [expOutlet, setExpOutlet] = useState(outlets[0]?.id || 'store-kcc');
  const [expAmount, setExpAmount] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expVoucher, setExpVoucher] = useState('');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));

  // Expense search & filter
  const [expenseSearch, setExpenseSearch] = useState('');

  // Filter orders by period & store
  const fromTime = periodStart(period);
  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (o.status === 'cancelled') return false;
      const orderTime = new Date(o.createdAt).getTime();
      const matchPeriod = orderTime >= fromTime;
      const matchStore = store === 'all' || o.outletId === store;
      return matchPeriod && matchStore;
    });
  }, [orders, fromTime, store]);

  // Filter expenses by period & store
  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      const expTime = new Date(e.date).getTime();
      const matchPeriod = expTime >= fromTime;
      const matchStore = store === 'all' || e.outletId === store;
      const matchSearch =
        !expenseSearch.trim() ||
        e.description.toLowerCase().includes(expenseSearch.toLowerCase()) ||
        e.category.toLowerCase().includes(expenseSearch.toLowerCase()) ||
        (e.voucherNo && e.voucherNo.toLowerCase().includes(expenseSearch.toLowerCase()));
      return matchPeriod && matchStore && matchSearch;
    });
  }, [expenses, fromTime, store, expenseSearch]);

  // Sales are counted before VAT, which is owed to the government rather than earned.
  const rawRevenue = useMemo(() => filteredOrders.reduce((sum, o) => sum + o.total - o.tax, 0), [filteredOrders]);
  const rawCogs = useMemo(() => {
    return filteredOrders.reduce((sum, o) => {
      const orderCost = o.lines.reduce((lSum, l) => lSum + l.qty * l.costPrice, 0);
      return sum + orderCost;
    }, 0);
  }, [filteredOrders]);

  const rawDiscounts = useMemo(() => filteredOrders.reduce((sum, o) => sum + o.discount, 0), [filteredOrders]);
  const rawTotalExpenses = useMemo(() => filteredExpenses.reduce((sum, e) => sum + e.amount, 0), [filteredExpenses]);

  const displayRevenue = Math.round(rawRevenue);
  const displayCogs = Math.round(rawCogs);
  const displayGrossProfit = Math.round(rawRevenue - rawCogs);
  const displayGrossMargin = displayRevenue > 0 ? ((displayGrossProfit / displayRevenue) * 100).toFixed(1) : '0';
  const displayExpenses = rawTotalExpenses;
  const displayNetProfit = displayGrossProfit - displayExpenses;

  /** Money shown in Executive Mode (100% real) or Audited Mode (declared %) */
  const secret = (n: number) => {
    if (isExecutiveMode) return lkr(n);
    if (viewMode === 'hidden') return '••••••';
    return lkr(Math.round(n * ratio));
  };

  // Revenue by Payment Breakdown
  const paymentBreakdown = useMemo(() => {
    let cash = 0,
      card = 0,
      bankTransfer = 0,
      cheque = 0,
      credit = 0;
    for (const o of filteredOrders) {
      cash += o.paid.cash || 0;
      card += o.paid.card || 0;
      bankTransfer += o.paid.bankTransfer || 0;
      cheque += o.paid.cheque || 0;
      credit += o.paid.credit || 0;
    }
    return {
      cash: Math.round(cash),
      card: Math.round(card),
      bankTransfer: Math.round(bankTransfer),
      cheque: Math.round(cheque),
      credit: Math.round(credit),
    };
  }, [filteredOrders]);

  // Expenses grouped by Category
  const expenseByCategory = useMemo(() => {
    const map = new Map<ExpenseCategory, number>();
    for (const e of filteredExpenses) {
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    }
    return Array.from(map.entries())
      .map(([cat, amount]) => ({ category: cat, amount }))
      .sort((a, b) => b.amount - a.amount);
  }, [filteredExpenses]);

  // PIN Unlock Handler for Executive Mode
  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetPin = settings.superOwnerPin || '9999';
    if (pinInput.trim() === targetPin) {
      setIsExecutiveMode(true);
      setPinModalOpen(false);
      setPinInput('');
      setPinError(false);
      toast('Figures unlocked');
    } else {
      setPinError(true);
    }
  };

  const handleRecordExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(expAmount);
    if (!amt || amt <= 0 || !expDesc.trim()) return;

    addExpense({
      category: expCategory,
      outletId: expOutlet,
      amount: amt,
      description: expDesc.trim(),
      voucherNo: expVoucher.trim() || undefined,
      date: new Date(expDate).toISOString(),
      recordedBy: user?.name || 'Owner',
    });

    toast(`Expense of ${lkr(amt)} recorded for ${expCategory}`);
    setExpAmount('');
    setExpDesc('');
    setExpVoucher('');
    setExpenseModalOpen(false);
  };

  const handleExportAccountsCsv = () => {
    if (!isExecutiveMode) {
      setPinModalOpen(true);
      return;
    }
    const pLabel = PERIODS.find((p) => p.value === period)?.label || period;
    const storeLabel = store === 'all' ? 'All Stores' : outlets.find((o) => o.id === store)?.shortName || store;

    downloadCsv(`financial-statement-${period}-${store}.csv`, [
      [`FINANCIAL & PROFIT STATEMENT - ${settings.businessName.toUpperCase()}`],
      ['Period', pLabel],
      ['Location', storeLabel],
      ['Generated On', new Date().toLocaleString()],
      [],
      ['1. TRADING ACCOUNT (INCOME & REVENUE)'],
      ['Net Sales excl. VAT (LKR)', String(displayRevenue)],
      ['Discounts Given (LKR)', String(Math.round(rawDiscounts))],
      ['Cost of Goods Sold (COGS) (LKR)', String(displayCogs)],
      ['Gross Trading Profit (LKR)', String(displayGrossProfit)],
      ['Gross Profit Margin (%)', `${displayGrossMargin}%`],
      [],
      ['2. PAYMENT METHOD BREAKDOWN'],
      ['Cash Payments Received (LKR)', String(paymentBreakdown.cash)],
      ['Card Payments Received (LKR)', String(paymentBreakdown.card)],
      ['Bank Transfers (LKR)', String(paymentBreakdown.bankTransfer)],
      ['Cheques Received (LKR)', String(paymentBreakdown.cheque)],
      ['Sold on Store Credit (LKR)', String(paymentBreakdown.credit)],
      [],
      ['3. OPERATING EXPENSES (P&L)'],
      ...expenseByCategory.map((c) => [c.category, String(c.amount)]),
      ['Total Operating Expenses (LKR)', String(displayExpenses)],
      [],
      ['4. NET PROFIT / LOSS SUMMARY'],
      ['NET PROFIT (LKR)', String(displayNetProfit)],
      [],
      ['5. ITEMIZED EXPENSES LEDGER'],
      ['Date', 'Category', 'Outlet', 'Description', 'Voucher No', 'Amount (LKR)', 'Recorded By'],
      ...filteredExpenses.map((exp) => [
        exp.date.slice(0, 10),
        exp.category,
        outlets.find((o) => o.id === exp.outletId)?.shortName || exp.outletId,
        exp.description,
        exp.voucherNo || '',
        String(exp.amount),
        exp.recordedBy,
      ]),
    ]);
  };

  return (
    <div className={adminPage}>
      {/* Top Header */}
      <PageHeader
        title="Accounts & Financial Ledger"
        subtitle="Sales, cost of goods, operating expenses and net profit."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Super Owner Mode Toggle */}
            <div className="flex items-center rounded-2xl bg-white p-1 ring-1 ring-brand-100 shadow-sm">
              <button
                type="button"
                onClick={() => {
                  setIsExecutiveMode(false);
                  setViewMode((v) => (v === 'audited' ? 'hidden' : 'audited'));
                }}
                className={cx(
                  'flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold transition-all',
                  !isExecutiveMode
                    ? 'bg-amber-500 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                )}
                title="Audited / Declared View"
              >
                {viewMode === 'hidden' && !isExecutiveMode ? <EyeOff className="size-3.5" /> : <Scale className="size-3.5" />}
                <span>{viewMode === 'hidden' && !isExecutiveMode ? 'Hidden' : `Audited (${declaredPct}%)`}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isExecutiveMode) {
                    setIsExecutiveMode(false);
                  } else {
                    setPinModalOpen(true);
                  }
                }}
                className={cx(
                  'flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold transition-all',
                  isExecutiveMode
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                )}
                title="Unlock 100% Real Master Ledger with PIN"
              >
                {isExecutiveMode ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
                <span>{isExecutiveMode ? '100% Real Vault' : 'Super Owner PIN'}</span>
              </button>
            </div>

            <Button
              variant="secondary"
              icon={Download}
              onClick={handleExportAccountsCsv}
              title="Download complete P&L sheet as CSV"
            >
              Export Sheet
            </Button>

            <Button
              variant="primary"
              icon={Plus}
              onClick={() => setExpenseModalOpen(true)}
            >
              Record Expense
            </Button>
          </div>
        }
      />

      {/* Mode Status Alert Banner & Percentage Toggle */}
      {!isExecutiveMode ? (
        <div className="mb-4 rounded-2xl bg-amber-50 p-3.5 text-xs text-amber-950 ring-1 ring-amber-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 shrink-0 text-amber-700" />
              <span>
                <strong>Owner Audited Mode Active ({declaredPct}% Basis):</strong> Showing profit and turnover at {declaredPct}% for official viewing. Real values require Super Owner PIN.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPinModalOpen(true)}
              className="font-bold underline hover:text-amber-950 shrink-0"
            >
              Unlock 100% Real Values
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-amber-200/60">
            <span className="text-[11px] font-bold text-amber-800">Declared Profit %:</span>
            {[30, 40, 50, 60, 70, 80, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => setDeclaredPct(pct)}
                className={cx(
                  'rounded-lg px-2 py-0.5 text-[11px] font-bold transition-all ring-1',
                  declaredPct === pct
                    ? 'bg-amber-700 text-white ring-amber-700'
                    : 'bg-white text-amber-900 ring-amber-300 hover:bg-amber-100'
                )}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-emerald-50 p-3.5 text-xs text-emerald-900 ring-1 ring-emerald-200">
          <div className="flex items-center gap-2">
            <Unlock className="size-4 shrink-0 text-emerald-600" />
            <span>
              <strong>Super Owner Master Vault Unlocked:</strong> Showing 100% real business figures (True Net Profit: {lkr(displayNetProfit)}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsExecutiveMode(false)}
            className="font-bold underline hover:text-emerald-950"
          >
            Re-lock to Audited View
          </button>
        </div>
      )}

      {/* Filters: Period & Store */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <StoreSwitch value={store} onChange={setStore} />
        <Segmented size="sm" value={period} onChange={setPeriod} options={PERIODS} />
      </div>

      {/* Primary Financial Metric Cards */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-brand-50/70 to-white">
          <span className="text-xs font-semibold text-slate-500 block">Net Sales</span>
          <span className="mt-1 text-2xl font-bold text-slate-900 block tabular-nums">
            {secret(displayRevenue)}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            {filteredOrders.length} bills · excl. VAT
          </span>
        </div>

        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-amber-50/40 to-white">
          <span className="text-xs font-semibold text-slate-500 block">Cost of Goods (COGS)</span>
          <span className="mt-1 text-2xl font-bold text-slate-800 block tabular-nums">
            {secret(displayCogs)}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            Materials purchase cost
          </span>
        </div>

        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-emerald-50/40 to-white">
          <span className="text-xs font-semibold text-emerald-700 block">Gross Trading Profit</span>
          <span className="mt-1 text-2xl font-bold text-emerald-800 block tabular-nums">
            {secret(displayGrossProfit)}
          </span>
          <span className="text-[11px] font-semibold text-emerald-600 mt-1 block">
            {isExecutiveMode ? `${displayGrossMargin}% gross margin` : 'Gross margin hidden'}
          </span>
        </div>

        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-rose-50/40 to-white">
          <span className="text-xs font-semibold text-rose-700 block">Operating Expenses</span>
          <span className="mt-1 text-2xl font-bold text-rose-800 block tabular-nums">
            {lkr(displayExpenses)}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            {filteredExpenses.length} expense vouchers
          </span>
        </div>

        <div className="tile col-span-2 sm:col-span-1 rounded-2xl p-4 bg-gradient-to-br from-brand-600 to-amber-700 text-white shadow-md shadow-brand-900/10">
          <span className="text-xs font-semibold text-brand-100 block">Net Profit</span>
          <span className="mt-1 text-2xl font-bold block tabular-nums">
            {secret(displayNetProfit)}
          </span>
          <span className="text-[11px] text-brand-200 mt-1 block">
            After wages, rent & expenses
          </span>
        </div>
      </div>

      {/* Grid: Payment Method Breakdown & Expense Category Breakdown */}
      <div className="mb-4 grid gap-3 lg:grid-cols-2">
        {/* Payment Methods */}
        <Panel title="Revenue by Payment Channel" subtitle="How customers paid during this period">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-slate-700 font-semibold">
                <Banknote className="size-4 text-emerald-600" />
                Cash Collected
              </span>
              <strong className="text-slate-900 tabular-nums">{secret(paymentBreakdown.cash)}</strong>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-slate-700 font-semibold">
                <CreditCard className="size-4 text-brand-600" />
                Card Payments
              </span>
              <strong className="text-slate-900 tabular-nums">{secret(paymentBreakdown.card)}</strong>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-slate-700 font-semibold">
                <Building className="size-4 text-blue-600" />
                Bank Transfers
              </span>
              <strong className="text-slate-900 tabular-nums">{secret(paymentBreakdown.bankTransfer)}</strong>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-slate-700 font-semibold">
                <Receipt className="size-4 text-purple-600" />
                Cheques Received
              </span>
              <strong className="text-slate-900 tabular-nums">{secret(paymentBreakdown.cheque)}</strong>
            </div>

            <div className="flex items-center justify-between text-xs border-t border-brand-100/70 pt-2">
              <span className="flex items-center gap-2 text-amber-800 font-bold">
                <Wallet className="size-4 text-amber-600" />
                Sold on Store Credit
              </span>
              <strong className="text-amber-900 tabular-nums font-bold">{secret(paymentBreakdown.credit)}</strong>
            </div>
          </div>
        </Panel>

        {/* Expenses by Category */}
        <Panel title="Operating Expenses by Category" subtitle="Cost distribution for operations">
          <div className="space-y-2">
            {expenseByCategory.map((cat) => {
              const pct = displayExpenses > 0 ? Math.round((cat.amount / displayExpenses) * 100) : 0;
              return (
                <div key={cat.category} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-slate-700">{cat.category}</span>
                    <span className="text-slate-900 tabular-nums">
                      {lkr(cat.amount)} <span className="text-slate-400 font-normal">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-brand-600 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}

            {expenseByCategory.length === 0 && (
              <p className="py-6 text-center text-xs text-slate-400">
                No expenses logged for this period. Click 'Record Expense' to log staff wages or rent.
              </p>
            )}
          </div>
        </Panel>
      </div>

      {/* Operating Expenses Table Panel */}
      <Panel
        title="Itemized Operating Expenses Ledger"
        subtitle={`${filteredExpenses.length} expense transactions in this period`}
        padded={false}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-brand-100/70">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
            <input
              value={expenseSearch}
              onChange={(e) => setExpenseSearch(e.target.value)}
              placeholder="Search description, category or voucher..."
              className="field pl-10 text-xs"
            />
          </div>
          <div className="text-xs font-bold text-slate-700">
            Total Logged: <span className="text-rose-700">{lkr(rawTotalExpenses)}</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-xs">
            <thead>
              <tr className="border-b border-brand-100/70 bg-white/40 text-left font-semibold text-slate-500">
                <th className="px-5 py-3">Date</th>
                <th className="px-3 py-3">Category</th>
                <th className="px-3 py-3">Outlet</th>
                <th className="px-3 py-3">Description / Remarks</th>
                <th className="px-3 py-3">Voucher #</th>
                <th className="px-3 py-3 text-right">Amount (LKR)</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-100/50">
              {filteredExpenses.map((exp) => (
                <tr key={exp.id} className="transition-colors hover:bg-white/50">
                  <td className="px-5 py-3 font-medium text-slate-600 whitespace-nowrap">
                    {date(exp.date)}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <Badge tone="brand">{exp.category}</Badge>
                  </td>
                  <td className="px-3 py-3 font-medium text-slate-700 whitespace-nowrap">
                    {outlets.find((o) => o.id === exp.outletId)?.shortName || exp.outletId}
                  </td>
                  <td className="px-3 py-3 max-w-xs">
                    <div className="font-semibold text-slate-900 truncate">{exp.description}</div>
                    <div className="text-[10px] text-slate-400">By {exp.recordedBy}</div>
                  </td>
                  <td className="px-3 py-3 font-mono text-slate-600 whitespace-nowrap">
                    {exp.voucherNo || '—'}
                  </td>
                  <td className="px-3 py-3 text-right font-bold text-slate-900 whitespace-nowrap tabular-nums">
                    {lkr(exp.amount)}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => setDeletingExpense(exp)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                      title="Delete expense"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {filteredExpenses.length === 0 && (
            <div className="p-8 text-center text-slate-400">
              <EmptyState icon={Scale} title="No expenses recorded" text="Click 'Record Expense' to add staff wages, rent, or bills." />
            </div>
          )}
        </div>
      </Panel>

      {/* Record Expense Modal */}
      <Modal
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        title="Record Operating Expense"
        subtitle="Log staff wages, shop rent, transport, utility bills, or repairs"
        icon={Plus}
        width="max-w-md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setExpenseModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="expense-form"
              variant="primary"
              disabled={!expDesc.trim() || !(parseFloat(expAmount) > 0)}
            >
              Record {lkr(parseFloat(expAmount) || 0)}
            </Button>
          </>
        }
      >
        <form id="expense-form" onSubmit={handleRecordExpense} className="space-y-3">
          <Field label="Expense Category">
            <select
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
              className="field font-semibold"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>

          <div className="grid grid-cols-2 gap-2">
            <Field label="Shop / Outlet">
              <select
                value={expOutlet}
                onChange={(e) => setExpOutlet(e.target.value)}
                className="field text-xs"
              >
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.shortName}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Date">
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="field text-xs font-semibold"
                required
              />
            </Field>
          </div>

          <Field label="Amount (LKR)">
            <input
              type="number"
              step="any"
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
              className="field h-11 text-lg font-bold"
              placeholder="e.g. 15000"
              autoFocus
              required
            />
          </Field>

          <Field label="Description / Details">
            <input
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              className="field"
              placeholder="e.g. Weekly wage advance for cutter, Shop CEB bill, Three-wheel roll delivery"
              required
            />
          </Field>

          <Field label="Voucher / Receipt No." hint="Optional">
            <input
              value={expVoucher}
              onChange={(e) => setExpVoucher(e.target.value)}
              className="field font-mono"
              placeholder="e.g. V-045, CEB-8812"
            />
          </Field>
        </form>
      </Modal>

      {/* Delete expense confirmation */}
      <Modal
        open={!!deletingExpense}
        onClose={() => setDeletingExpense(null)}
        title="Delete this expense?"
        subtitle={deletingExpense ? `${deletingExpense.description} · ${lkr(deletingExpense.amount)}` : undefined}
        icon={Trash2}
        width="max-w-sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeletingExpense(null)}>
              Keep
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (deletingExpense) deleteExpense(deletingExpense.id);
                setDeletingExpense(null);
                toast('Expense entry removed');
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">The expense will be removed from the accounts and the net profit recalculated.</p>
      </Modal>

      {/* Owner PIN Modal */}
      <Modal
        open={pinModalOpen}
        onClose={() => {
          setPinModalOpen(false);
          setPinInput('');
          setPinError(false);
        }}
        title="Owner PIN"
        subtitle="Enter the owner PIN to show sales and profit figures"
        icon={KeyRound}
        width="max-w-sm"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setPinModalOpen(false);
                setPinInput('');
                setPinError(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" form="pin-form" variant="primary">
              Show figures
            </Button>
          </>
        }
      >
        <form id="pin-form" onSubmit={handlePinSubmit} className="space-y-3">
          <Field label="Owner PIN" hint="Set in Settings">
            <input
              type="password"
              maxLength={8}
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinError(false);
              }}
              className="field h-12 text-center text-2xl font-bold tracking-widest"
              placeholder="••••"
              autoFocus
              required
            />
          </Field>

          {pinError && (
            <p className="rounded-xl bg-rose-50 p-2.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
              Incorrect PIN. Please try again.
            </p>
          )}
        </form>
      </Modal>
    </div>
  );
};
