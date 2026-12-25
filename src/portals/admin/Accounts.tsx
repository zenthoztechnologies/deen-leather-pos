import React, { useEffect, useMemo, useState } from 'react';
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
  Minus,
  Plus,
  Receipt,
  Scale,
  Search,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { Expense, ExpenseCategory } from '../../types/pos';
import { EXPENSE_CATEGORIES } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { date, dateTime, lkr, lkrCompact, lkrWhole } from '../../lib/format';
import { Badge, Button, EmptyState, Field, Modal, PageHeader, Panel, Segmented, useToast } from '../../components/ui';
import { adminPage, downloadCsv, PERIODS, type Period, periodStart, useShopView, useReportHead } from './shared';

export const Accounts: React.FC = () => {
  const store = useShopView();
  const head = useReportHead(store);
  const { orders, expenses = [], outlets, settings } = useStore();
  const { addExpense, deleteExpense } = useActions();
  const { user } = useAuth();
  const toast = useToast();

  const [period, setPeriod] = useState<Period>('30d');
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  // Lets the owner blank the figures while someone else can see the screen.
  const [hidden, setHidden] = useState(false);
  const [deletingExpense, setDeletingExpense] = useState<Expense | null>(null);

  // New Expense form state
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Salaries & Wages');
  const [expOutlet, setExpOutlet] = useState(store === 'all' ? outlets[0]?.id || 'store-kcc' : store);
  useEffect(() => {
    if (store !== 'all') setExpOutlet(store);
  }, [store]);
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

  const secret = (n: number) => (hidden ? '••••••' : lkr(n));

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
    const pLabel = PERIODS.find((p) => p.value === period)?.label || period;
    const storeLabel = store === 'all' ? 'All Stores' : outlets.find((o) => o.id === store)?.shortName || store;

    downloadCsv(`financial-statement-${period}-${store}.csv`, [
      [`FINANCIAL & PROFIT STATEMENT - ${head.name.toUpperCase()}`],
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
            <Button variant="secondary" icon={hidden ? Eye : EyeOff} onClick={() => setHidden((h) => !h)}>
              {hidden ? 'Show figures' : 'Hide figures'}
            </Button>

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

      {/* Filters: Period & Store */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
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
            {hidden ? 'Gross margin hidden' : `${displayGrossMargin}% gross margin`}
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

    </div>
  );
};
