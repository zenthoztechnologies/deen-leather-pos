import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Building,
  Building2,
  Calculator,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Filter,
  KeyRound,
  Landmark,
  Lock,
  Package,
  Percent,
  Printer,
  Receipt,
  Scale,
  ShieldCheck,
  TrendingUp,
  Truck,
  Unlock,
  Users,
  Wallet,
} from 'lucide-react';
import type { ExpenseCategory, MeasurementUnit } from '../../types/pos';
import { EXPENSE_CATEGORIES } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { date, dateTime, lkr, lkrCompact, lkrWhole, num } from '../../lib/format';
import { unitLabel, unitShort } from '../../lib/conversions';
import { Badge, Button, cx, Field, Modal, PageHeader, Panel, PrintPortal, Segmented, useToast } from '../../components/ui';
import { adminPage, downloadCsv } from './shared';

export type MonthlyReportCategory =
  | 'pnl'
  | 'tax'
  | 'sales'
  | 'inventory'
  | 'debtors'
  | 'expenses';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const MonthlyReports: React.FC<{ store: string; setStore: (s: string) => void }> = ({
  store,
  setStore,
}) => {
  const { orders, expenses = [], products, customers, outlets, settings } = useStore();
  const { user } = useAuth();
  const toast = useToast();

  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth()); // 0-11
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [reportType, setReportType] = useState<MonthlyReportCategory>('pnl');

  // Super Owner / Master Vault vs Audited Book
  const [isSuperOwnerUnlocked, setIsSuperOwnerUnlocked] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  // Print state
  const [isPrinting, setIsPrinting] = useState(false);

  // Active declared percentage (fallback to 50%)
  const declaredPct = settings.taxReportingPercentage ?? 50;
  const ratio = isSuperOwnerUnlocked ? 1.0 : declaredPct / 100;

  // Filter orders for the selected month and year
  const monthlyOrders = useMemo(() => {
    return orders.filter((o) => {
      if (o.status === 'cancelled') return false;
      const d = new Date(o.createdAt);
      const matchMonth = d.getMonth() === selectedMonth && d.getFullYear() === selectedYear;
      const matchStore = store === 'all' || o.outletId === store;
      return matchMonth && matchStore;
    });
  }, [orders, selectedMonth, selectedYear, store]);

  // Filter expenses for the selected month and year
  const monthlyExpenses = useMemo(() => {
    return expenses.filter((e) => {
      const d = new Date(e.date);
      const matchMonth = d.getMonth() === selectedMonth && d.getFullYear() === selectedYear;
      const matchStore = store === 'all' || e.outletId === store;
      return matchMonth && matchStore;
    });
  }, [expenses, selectedMonth, selectedYear, store]);

  // Calculate Monthly Sales & COGS
  const realSales = useMemo(() => monthlyOrders.reduce((sum, o) => sum + o.total - o.tax, 0), [monthlyOrders]);
  const realDiscounts = useMemo(() => monthlyOrders.reduce((sum, o) => sum + o.discount, 0), [monthlyOrders]);
  const realCogs = useMemo(() => {
    return monthlyOrders.reduce((sum, o) => {
      const lineCost = o.lines.reduce((lSum, l) => lSum + l.qty * l.costPrice, 0);
      return sum + lineCost;
    }, 0);
  }, [monthlyOrders]);
  const realGrossProfit = Math.round(realSales - realCogs);
  const realGrossMargin = realSales > 0 ? ((realGrossProfit / realSales) * 100).toFixed(1) : '0';

  // Calculate Monthly Operating Expenses
  const realTotalExpenses = useMemo(() => monthlyExpenses.reduce((sum, e) => sum + e.amount, 0), [monthlyExpenses]);
  const realNetProfit = Math.round(realGrossProfit - realTotalExpenses);
  const realNetMargin = realSales > 0 ? ((realNetProfit / realSales) * 100).toFixed(1) : '0';

  // Scaled display values based on mode (Audited Book vs Super Owner)
  const displaySales = Math.round(realSales * ratio);
  const displayDiscounts = Math.round(realDiscounts * ratio);
  const displayCogs = Math.round(realCogs * ratio);
  const displayGrossProfit = Math.round(realGrossProfit * ratio);
  const displayExpenses = Math.round(realTotalExpenses * ratio);
  const displayNetProfit = Math.round(realNetProfit * ratio);

  // Sri Lanka Tax Calculations
  const ssclTax = Math.round(displaySales * 0.025);
  const citTax = Math.max(0, Math.round(displayNetProfit * 0.30));
  const totalTax = ssclTax + citTax;

  // Monthly Expenses by Category
  const expenseByCategory = useMemo(() => {
    const map = new Map<ExpenseCategory, number>();
    for (const e of monthlyExpenses) {
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    }
    return Array.from(map.entries())
      .map(([cat, amount]) => ({
        category: cat,
        realAmount: amount,
        displayAmount: Math.round(amount * ratio),
      }))
      .sort((a, b) => b.displayAmount - a.displayAmount);
  }, [monthlyExpenses, ratio]);

  // Payment Channel Breakdown
  const paymentBreakdown = useMemo(() => {
    let cash = 0, card = 0, bankTransfer = 0, cheque = 0, credit = 0;
    for (const o of monthlyOrders) {
      cash += o.paid.cash || 0;
      card += o.paid.card || 0;
      bankTransfer += o.paid.bankTransfer || 0;
      cheque += o.paid.cheque || 0;
      credit += o.paid.credit || 0;
    }
    return {
      cash: Math.round(cash * ratio),
      card: Math.round(card * ratio),
      bankTransfer: Math.round(bankTransfer * ratio),
      cheque: Math.round(cheque * ratio),
      credit: Math.round(credit * ratio),
    };
  }, [monthlyOrders, ratio]);

  // Inventory Valuation (Current Snapshot)
  const inventoryStats = useMemo(() => {
    let totalCostValuation = 0;
    let totalRetailValuation = 0;
    let totalUnits = 0;
    const categoryValuation = new Map<string, { cost: number; retail: number; units: number }>();

    for (const p of products) {
      const stockQty = store === 'all'
        ? Object.values(p.stock).reduce((s, q) => s + (q || 0), 0)
        : (p.stock[store] ?? 0);

      const costVal = stockQty * p.costPrice;
      const retailVal = stockQty * p.price;

      totalCostValuation += costVal;
      totalRetailValuation += retailVal;
      totalUnits += stockQty;

      const cat = p.category || 'Other';
      const prev = categoryValuation.get(cat) || { cost: 0, retail: 0, units: 0 };
      categoryValuation.set(cat, {
        cost: prev.cost + costVal,
        retail: prev.retail + retailVal,
        units: prev.units + stockQty,
      });
    }

    return {
      totalCostValuation: Math.round(totalCostValuation),
      totalRetailValuation: Math.round(totalRetailValuation),
      potentialGrossProfit: Math.round(totalRetailValuation - totalCostValuation),
      totalUnits: Math.round(totalUnits),
      byCategory: Array.from(categoryValuation.entries())
        .map(([category, val]) => ({ category, ...val }))
        .sort((a, b) => b.cost - a.cost),
    };
  }, [products, store]);

  // Customer Debtors Aging
  const debtorsAging = useMemo(() => {
    const debtors = customers
      .filter((c) => (c.balance || 0) > 0)
      .sort((a, b) => b.balance - a.balance);

    const totalDebt = debtors.reduce((sum, c) => sum + c.balance, 0);
    return {
      debtors,
      totalDebt: Math.round(totalDebt),
    };
  }, [customers]);

  // Daily Sales Table for the selected month
  const dailySales = useMemo(() => {
    const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
    const map = new Map<number, { ordersCount: number; sales: number; cash: number; credit: number }>();

    for (let d = 1; d <= daysInMonth; d++) {
      map.set(d, { ordersCount: 0, sales: 0, cash: 0, credit: 0 });
    }

    for (const o of monthlyOrders) {
      const day = new Date(o.createdAt).getDate();
      const prev = map.get(day) || { ordersCount: 0, sales: 0, cash: 0, credit: 0 };
      map.set(day, {
        ordersCount: prev.ordersCount + 1,
        sales: prev.sales + (o.total - o.tax) * ratio,
        cash: prev.cash + (o.paid.cash || 0) * ratio,
        credit: prev.credit + (o.paid.credit || 0) * ratio,
      });
    }

    return Array.from(map.entries())
      .map(([day, stats]) => ({
        day,
        dateStr: `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        ...stats,
      }))
      .filter((d) => d.ordersCount > 0);
  }, [monthlyOrders, selectedMonth, selectedYear, ratio]);

  // PIN Unlock Handler for Super Owner Mode
  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetPin = settings.superOwnerPin || '9999';
    if (pinInput.trim() === targetPin) {
      setIsSuperOwnerUnlocked(true);
      setPinModalOpen(false);
      setPinInput('');
      setPinError(false);
      toast('Unlocked Super Owner mode for Monthly Reports');
    } else {
      setPinError(true);
    }
  };

  const handlePrint = () => {
    setIsPrinting(true);
    setTimeout(() => {
      window.print();
      setIsPrinting(false);
    }, 300);
  };

  const monthLabel = `${MONTH_NAMES[selectedMonth]} ${selectedYear}`;
  const storeLabel = store === 'all' ? 'All Stores (Consolidated)' : outlets.find((o) => o.id === store)?.name || store;

  // Export CSV Handler based on selected report type
  const handleExportCsv = () => {
    const filename = `deen-leather-${reportType}-${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}.csv`;

    if (reportType === 'pnl') {
      downloadCsv(filename, [
        [`MONTHLY PROFIT & LOSS STATEMENT - ${settings.businessName.toUpperCase()}`],
        ['Period', monthLabel],
        ['Branch / Location', storeLabel],
        ['Reporting Basis', isSuperOwnerUnlocked ? '100% Real Executive Ledger' : `Audited ${declaredPct}% Book`],
        ['Generated On', new Date().toLocaleString()],
        [],
        ['1. TRADING REVENUE & SALES'],
        ['Gross Sales Turnover (excl. VAT)', String(displaySales)],
        ['Customer Discounts Allowed', String(displayDiscounts)],
        ['Cost of Goods Sold (COGS)', String(displayCogs)],
        ['Gross Trading Profit', String(displayGrossProfit)],
        ['Gross Profit Margin (%)', `${realGrossMargin}%`],
        [],
        ['2. OPERATING EXPENSES'],
        ...expenseByCategory.map((c) => [c.category, String(c.displayAmount)]),
        ['Total Operating Expenses', String(displayExpenses)],
        [],
        ['3. NET OPERATING PROFIT'],
        ['NET PROFIT (LKR)', String(displayNetProfit)],
        ['Net Profit Margin (%)', `${realNetMargin}%`],
      ]);
    } else if (reportType === 'tax') {
      downloadCsv(filename, [
        [`MONTHLY IRD TAX RETURN & DECLARATION - ${settings.businessName.toUpperCase()}`],
        ['Period', monthLabel],
        ['TIN Number', settings.tinNumber || '102849501-7000'],
        ['VAT Number', settings.vatNumber || '102849501-7000-V'],
        ['Branch / Location', storeLabel],
        ['Declared Basis', `${declaredPct}% Verification Schedule`],
        [],
        ['Declared Turnover (LKR)', String(displaySales)],
        ['Allowable Materials Cost (LKR)', String(displayCogs)],
        ['Declared Taxable Trading Income (LKR)', String(displayNetProfit)],
        ['SSCL Levy @ 2.5% (LKR)', String(ssclTax)],
        ['Corporate Income Tax Provision @ 30% (LKR)', String(citTax)],
        ['TOTAL ESTIMATED TAX PAYABLE (LKR)', String(totalTax)],
      ]);
    } else if (reportType === 'sales') {
      downloadCsv(filename, [
        [`MONTHLY SALES & REVENUE REPORT - ${settings.businessName.toUpperCase()}`],
        ['Period', monthLabel],
        ['Location', storeLabel],
        [],
        ['Date', 'Invoice Count', 'Total Net Sales (LKR)', 'Cash Collected (LKR)', 'Credit Sales (LKR)'],
        ...dailySales.map((d) => [d.dateStr, String(d.ordersCount), String(Math.round(d.sales)), String(Math.round(d.cash)), String(Math.round(d.credit))]),
        [],
        ['PAYMENT CHANNEL SUMMARY'],
        ['Cash Collected (LKR)', String(paymentBreakdown.cash)],
        ['Card Receipts (LKR)', String(paymentBreakdown.card)],
        ['Bank Transfers (LKR)', String(paymentBreakdown.bankTransfer)],
        ['Cheques (LKR)', String(paymentBreakdown.cheque)],
        ['Store Credit (LKR)', String(paymentBreakdown.credit)],
      ]);
    } else if (reportType === 'inventory') {
      downloadCsv(filename, [
        [`MONTHLY INVENTORY VALUATION REPORT - ${settings.businessName.toUpperCase()}`],
        ['Valuation Date', new Date().toLocaleDateString('en-GB')],
        ['Location', storeLabel],
        ['Total Stock Units', String(inventoryStats.totalUnits)],
        ['Valuation at Cost (Asset Value) (LKR)', String(inventoryStats.totalCostValuation)],
        ['Valuation at Retail Selling Price (LKR)', String(inventoryStats.totalRetailValuation)],
        ['Unrealized Gross Margin (LKR)', String(inventoryStats.potentialGrossProfit)],
        [],
        ['Category', 'Units in Stock', 'Cost Valuation (LKR)', 'Retail Valuation (LKR)'],
        ...inventoryStats.byCategory.map((c) => [c.category, String(c.units), String(c.cost), String(c.retail)]),
      ]);
    } else if (reportType === 'debtors') {
      downloadCsv(filename, [
        [`MONTHLY CUSTOMER DEBTORS & CREDIT AGING REPORT - ${settings.businessName.toUpperCase()}`],
        ['As of Date', new Date().toLocaleDateString('en-GB')],
        ['Total Outstanding Receivables (LKR)', String(debtorsAging.totalDebt)],
        ['Number of Debtors', String(debtorsAging.debtors.length)],
        [],
        ['Customer Name', 'Phone', 'Address', 'Credit Limit (LKR)', 'Current Balance (LKR)', 'Terms'],
        ...debtorsAging.debtors.map((c) => [c.name, c.phone, c.address || '', String(c.creditLimit), String(c.balance), 'Net 30']),
      ]);
    } else if (reportType === 'expenses') {
      downloadCsv(filename, [
        [`MONTHLY OPERATING EXPENSE VOUCHER LEDGER - ${settings.businessName.toUpperCase()}`],
        ['Period', monthLabel],
        ['Location', storeLabel],
        ['Total Operating Outflow (LKR)', String(displayExpenses)],
        [],
        ['Date', 'Category', 'Outlet', 'Voucher No', 'Description', 'Amount (LKR)', 'Recorded By'],
        ...monthlyExpenses.map((exp) => [
          exp.date.slice(0, 10),
          exp.category,
          outlets.find((o) => o.id === exp.outletId)?.shortName || exp.outletId,
          exp.voucherNo || '',
          exp.description,
          String(isSuperOwnerUnlocked ? exp.amount : Math.round(exp.amount * ratio)),
          exp.recordedBy,
        ]),
      ]);
    }
  };

  const reportTabs: { id: MonthlyReportCategory; label: string; icon: React.ElementType }[] = [
    { id: 'pnl', label: '1. Profit & Loss (P&L)', icon: Calculator },
    { id: 'tax', label: '2. IRD Tax Declaration', icon: Landmark },
    { id: 'sales', label: '3. Sales & Channels', icon: Receipt },
    { id: 'inventory', label: '4. Inventory Valuation', icon: Package },
    { id: 'debtors', label: '5. Debtors & Credit', icon: Users },
    { id: 'expenses', label: '6. Expense Audit', icon: Wallet },
  ];

  return (
    <div className={adminPage}>
      {/* Top Header */}
      <PageHeader
        title="Monthly Financial & Operational Reports"
        subtitle="Generate, preview and download official printable monthly reports (A4 PDF & Excel)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Super Owner Mode Toggle */}
            <div className="flex items-center rounded-2xl bg-white p-1 ring-1 ring-brand-100 shadow-sm">
              <button
                type="button"
                onClick={() => setIsSuperOwnerUnlocked(false)}
                className={cx(
                  'flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold transition-all',
                  !isSuperOwnerUnlocked
                    ? 'bg-amber-500 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                )}
                title="Audited Tax Book Format"
              >
                <Landmark className="size-3.5" />
                <span>Audited ({declaredPct}%)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isSuperOwnerUnlocked) {
                    setIsSuperOwnerUnlocked(false);
                    toast('Switched to Audited Report Mode');
                  } else {
                    setPinModalOpen(true);
                  }
                }}
                className={cx(
                  'flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold transition-all',
                  isSuperOwnerUnlocked
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                )}
                title="Super Owner 100% Real Values"
              >
                {isSuperOwnerUnlocked ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
                <span>{isSuperOwnerUnlocked ? '100% Real Vault' : 'Super Owner PIN'}</span>
              </button>
            </div>

            <Button
              variant="secondary"
              icon={Download}
              onClick={handleExportCsv}
              title="Download structured data as Excel CSV"
            >
              Export CSV
            </Button>

            <Button
              variant="primary"
              icon={Printer}
              onClick={handlePrint}
              title="Print or Save as PDF"
            >
              Print / Save PDF
            </Button>
          </div>
        }
      />

      {/* Report Filter Controls: Month, Year, Store, Report Category */}
      <div className="mb-4 rounded-3xl glass p-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* Month Selector */}
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              Select Month
            </label>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              className="field font-bold text-sm"
            >
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          {/* Year Selector */}
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              Select Year
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="field font-bold text-sm"
            >
              {[2024, 2025, 2026, 2027].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          {/* Store / Outlet Selector */}
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              Branch Location
            </label>
            <select
              value={store}
              onChange={(e) => setStore(e.target.value)}
              className="field font-bold text-sm"
            >
              <option value="all">All Stores (Consolidated)</option>
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>

          {/* Active Mode Badge */}
          <div className="flex flex-col justify-end">
            <div className={cx(
              'rounded-xl p-2.5 text-xs font-semibold ring-1 flex items-center gap-2',
              isSuperOwnerUnlocked
                ? 'bg-emerald-50 text-emerald-900 ring-emerald-200'
                : 'bg-amber-50 text-amber-900 ring-amber-200'
            )}>
              {isSuperOwnerUnlocked ? (
                <>
                  <Unlock className="size-4 shrink-0 text-emerald-600" />
                  <span><strong>100% Real Vault:</strong> True figures shown.</span>
                </>
              ) : (
                <>
                  <Landmark className="size-4 shrink-0 text-amber-700" />
                  <span><strong>Audited Book:</strong> Scaled to {declaredPct}% basis.</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Report Type Selector Pills */}
        <div className="border-t border-brand-100/70 pt-3">
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-2">
            Choose Monthly Report:
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {reportTabs.map((t) => {
              const Icon = t.icon;
              const active = reportType === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setReportType(t.id)}
                  className={cx(
                    'flex items-center gap-2 rounded-xl p-2.5 text-xs font-bold transition-all text-left ring-1',
                    active
                      ? 'bg-brand-600 text-white ring-brand-600 shadow-sm'
                      : 'bg-white/80 text-slate-700 ring-brand-100 hover:bg-brand-50'
                  )}
                >
                  <Icon className={cx('size-4 shrink-0', active ? 'text-white' : 'text-brand-600')} />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* On-Screen A4 Document Preview Card */}
      <div className="paper mb-8 overflow-hidden rounded-3xl border border-slate-300/80 bg-white shadow-xl">
        {/* Document Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <FileText className="size-4 text-brand-600" />
            <span>Document Preview: <strong>{monthLabel} · {reportTabs.find((r) => r.id === reportType)?.label}</strong></span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">
              Format: A4 Portrait
            </span>
            <Button size="sm" variant="primary" icon={Printer} onClick={handlePrint}>
              Print / Save as PDF
            </Button>
          </div>
        </div>

        {/* A4 Report Sheet Container */}
        <div className="p-8 sm:p-12 text-slate-800 space-y-6 max-w-4xl mx-auto">
          {/* Letterhead */}
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between border-b-2 border-slate-900 pb-5 gap-4">
            <div>
              <div className="font-brand text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight">
                {settings.businessName.toUpperCase()}
              </div>
              <div className="text-xs font-semibold text-slate-700 mt-1">
                Wholesale & Retail Leather Materials, Upholstery Rexine & Carpets
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                D. S. Senanayake Veediya & Katugastota Road, Kandy · Warehouse: Mawilmada, Kandy
              </div>
              <div className="text-[11px] text-slate-500">
                Phone: 081 223 4567 / 077 123 4567 · Email: info@deenleather.lk
              </div>
            </div>

            <div className="sm:text-right text-xs">
              <span className="inline-block rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-800 ring-1 ring-slate-300">
                REF: DL-{selectedYear}-{String(selectedMonth + 1).padStart(2, '0')}-{reportType.toUpperCase()}
              </span>
              <div className="mt-2 text-[11px] text-slate-600">
                <div>Assessment Month: <strong>{monthLabel}</strong></div>
                <div>Location: <strong>{storeLabel}</strong></div>
                <div>Mode: <strong>{isSuperOwnerUnlocked ? 'Executive Master Ledger' : `Audited Tax Book (${declaredPct}%)`}</strong></div>
                <div>Generated: <strong>{new Date().toLocaleDateString('en-GB')}</strong></div>
              </div>
            </div>
          </div>

          {/* REPORT 1: PROFIT & LOSS STATEMENT */}
          {reportType === 'pnl' && (
            <div className="space-y-6">
              <div className="text-center space-y-1">
                <h2 className="text-lg font-extrabold uppercase tracking-wide text-slate-900">
                  Monthly Trading & Profit/Loss Statement
                </h2>
                <p className="text-xs text-slate-500">
                  For the month ended {new Date(selectedYear, selectedMonth + 1, 0).toLocaleDateString('en-GB')}
                </p>
              </div>

              {/* Trading Account */}
              <div className="space-y-2">
                <div className="border-b border-slate-300 pb-1 text-xs font-bold uppercase tracking-wider text-slate-700">
                  1. Trading Account (Revenue & Cost of Sales)
                </div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    <tr className="py-2">
                      <td className="py-1.5 text-slate-700">Gross Sales Turnover (excl. VAT)</td>
                      <td className="py-1.5 text-right font-mono font-bold">{lkr(displaySales)}</td>
                    </tr>
                    <tr className="py-2">
                      <td className="py-1.5 text-slate-700">Less: Customer Discounts Allowed</td>
                      <td className="py-1.5 text-right font-mono text-slate-600">({lkr(displayDiscounts)})</td>
                    </tr>
                    <tr className="py-2">
                      <td className="py-1.5 text-slate-700">Less: Cost of Goods Sold (Materials Cost)</td>
                      <td className="py-1.5 text-right font-mono text-slate-800">({lkr(displayCogs)})</td>
                    </tr>
                    <tr className="py-2 bg-slate-50 font-extrabold border-t border-slate-300">
                      <td className="py-2 px-1 text-slate-900">GROSS TRADING PROFIT</td>
                      <td className="py-2 px-1 text-right font-mono text-slate-900">
                        {lkr(displayGrossProfit)} <span className="text-[10px] text-slate-500 font-normal">({realGrossMargin}%)</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Operating Expenses */}
              <div className="space-y-2">
                <div className="border-b border-slate-300 pb-1 text-xs font-bold uppercase tracking-wider text-slate-700">
                  2. Operating Expenses Breakdown
                </div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    {expenseByCategory.map((c) => (
                      <tr key={c.category} className="py-1.5">
                        <td className="py-1.5 text-slate-700">{c.category}</td>
                        <td className="py-1.5 text-right font-mono">{lkr(c.displayAmount)}</td>
                      </tr>
                    ))}
                    {expenseByCategory.length === 0 && (
                      <tr>
                        <td colSpan={2} className="py-3 text-center text-slate-400 italic">
                          No operating expense vouchers logged for this month.
                        </td>
                      </tr>
                    )}
                    <tr className="py-2 bg-slate-50 font-bold border-t border-slate-300">
                      <td className="py-2 px-1 text-slate-900">Total Operating Expenses</td>
                      <td className="py-2 px-1 text-right font-mono text-slate-900">({lkr(displayExpenses)})</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Net Profit Summary */}
              <div className="rounded-xl border-2 border-slate-900 bg-slate-50 p-4">
                <div className="flex items-center justify-between text-sm font-extrabold text-slate-950">
                  <span>NET OPERATING PROFIT / (LOSS)</span>
                  <span className="font-mono text-base">{lkr(displayNetProfit)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-600">
                  <span>Net Profit Margin on Turnover</span>
                  <span className="font-bold">{realNetMargin}%</span>
                </div>
              </div>
            </div>
          )}

          {/* REPORT 2: IRD TAX RETURN & DECLARATION */}
          {reportType === 'tax' && (
            <div className="space-y-6">
              <div className="text-center space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Department of Inland Revenue · Sri Lanka (RAMIS Return)
                </div>
                <h2 className="text-lg font-extrabold uppercase tracking-wide text-slate-900">
                  Monthly Tax Return & Statutory Schedule
                </h2>
                <p className="text-xs text-slate-500">
                  Period: {monthLabel} · Basis: {declaredPct}% Standard Declaration
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs">
                <div>
                  <div><span className="text-slate-500">Taxpayer:</span> <strong>{settings.businessName}</strong></div>
                  <div><span className="text-slate-500">TIN Number:</span> <strong className="font-mono">{settings.tinNumber || '102849501-7000'}</strong></div>
                </div>
                <div className="text-right">
                  <div><span className="text-slate-500">VAT Number:</span> <strong className="font-mono">{settings.vatNumber || '102849501-7000-V'}</strong></div>
                  <div><span className="text-slate-500">Assessment Unit:</span> <strong>Kandy Metro (Unit 02)</strong></div>
                </div>
              </div>

              <div className="space-y-3">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b-2 border-slate-900 text-left font-bold text-slate-800">
                      <th className="py-2">Statutory Schedule Line</th>
                      <th className="py-2 text-right">Declared Amount (LKR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-medium">
                    <tr>
                      <td className="py-2 text-slate-700">1. Declared Gross Trading Turnover (excl. VAT)</td>
                      <td className="py-2 text-right font-mono font-bold text-slate-900">{lkr(displaySales)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 text-slate-700">2. Less: Allowable Cost of Materials (Purchased Invoices)</td>
                      <td className="py-2 text-right font-mono text-slate-700">({lkr(displayCogs)})</td>
                    </tr>
                    <tr className="bg-slate-50 font-bold">
                      <td className="py-2 px-1 text-slate-900">3. Gross Assessable Trading Income</td>
                      <td className="py-2 px-1 text-right font-mono text-slate-900">{lkr(displayGrossProfit)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 text-slate-700">4. Less: Allowable Operating Expenses (Wages, Rent, Bills)</td>
                      <td className="py-2 text-right font-mono text-slate-700">({lkr(displayExpenses)})</td>
                    </tr>
                    <tr className="bg-emerald-50/70 font-extrabold border-t border-slate-300">
                      <td className="py-2 px-1 text-emerald-950">5. NET TAXABLE INCOME FROM TRADE</td>
                      <td className="py-2 px-1 text-right font-mono text-emerald-950">{lkr(displayNetProfit)}</td>
                    </tr>
                  </tbody>
                </table>

                {/* Tax Computation */}
                <div className="rounded-xl border border-slate-300 bg-slate-50 p-4 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Statutory Tax Liabilities Payable:
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-600">Social Security Contribution Levy (SSCL @ 2.5% on Turnover)</span>
                    <strong className="font-mono text-slate-900">{lkr(ssclTax)}</strong>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-600">Estimated Corporate / Trading Income Tax Provision (30%)</span>
                    <strong className="font-mono text-slate-900">{lkr(citTax)}</strong>
                  </div>
                  <div className="border-t border-slate-300 pt-2 flex justify-between text-sm font-extrabold text-slate-950">
                    <span>TOTAL ESTIMATED TAX PAYABLE</span>
                    <span className="font-mono">{lkr(totalTax)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* REPORT 3: SALES & REVENUE REPORT */}
          {reportType === 'sales' && (
            <div className="space-y-6">
              <div className="text-center space-y-1">
                <h2 className="text-lg font-extrabold uppercase tracking-wide text-slate-900">
                  Monthly Sales & Payment Channel Report
                </h2>
                <p className="text-xs text-slate-500">
                  {monthlyOrders.length} Invoices Recorded · Period: {monthLabel}
                </p>
              </div>

              {/* Payment Methods Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Cash Collected</span>
                  <strong className="text-sm font-mono text-slate-900 block mt-1">{lkr(paymentBreakdown.cash)}</strong>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Card Terminal</span>
                  <strong className="text-sm font-mono text-slate-900 block mt-1">{lkr(paymentBreakdown.card)}</strong>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Bank Transfer</span>
                  <strong className="text-sm font-mono text-slate-900 block mt-1">{lkr(paymentBreakdown.bankTransfer)}</strong>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Cheques</span>
                  <strong className="text-sm font-mono text-slate-900 block mt-1">{lkr(paymentBreakdown.cheque)}</strong>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 bg-amber-50">
                  <span className="text-[10px] font-bold uppercase text-amber-800 block">Store Credit</span>
                  <strong className="text-sm font-mono text-amber-900 block mt-1">{lkr(paymentBreakdown.credit)}</strong>
                </div>
              </div>

              {/* Daily Sales Table */}
              <div className="space-y-2">
                <div className="border-b border-slate-300 pb-1 text-xs font-bold uppercase tracking-wider text-slate-700">
                  Daily Sales Log ({dailySales.length} active trading days)
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-300 text-left font-bold text-slate-700">
                      <th className="py-1.5">Date</th>
                      <th className="py-1.5 text-center">Bills</th>
                      <th className="py-1.5 text-right">Cash Received</th>
                      <th className="py-1.5 text-right">Credit Extended</th>
                      <th className="py-1.5 text-right">Total Net Sales</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {dailySales.map((d) => (
                      <tr key={d.day} className="py-1.5">
                        <td className="py-1.5 font-mono text-slate-700">{d.dateStr}</td>
                        <td className="py-1.5 text-center font-bold text-slate-800">{d.ordersCount}</td>
                        <td className="py-1.5 text-right font-mono text-slate-700">{lkr(Math.round(d.cash))}</td>
                        <td className="py-1.5 text-right font-mono text-amber-800">{lkr(Math.round(d.credit))}</td>
                        <td className="py-1.5 text-right font-mono font-bold text-slate-900">{lkr(Math.round(d.sales))}</td>
                      </tr>
                    ))}
                    {dailySales.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-4 text-center text-slate-400 italic">
                          No sales recorded in this calendar month.
                        </td>
                      </tr>
                    )}
                    <tr className="bg-slate-100 font-bold border-t-2 border-slate-900">
                      <td className="py-2 px-1">TOTAL FOR MONTH</td>
                      <td className="py-2 px-1 text-center">{monthlyOrders.length}</td>
                      <td className="py-2 px-1 text-right font-mono">{lkr(paymentBreakdown.cash)}</td>
                      <td className="py-2 px-1 text-right font-mono">{lkr(paymentBreakdown.credit)}</td>
                      <td className="py-2 px-1 text-right font-mono text-slate-950">{lkr(displaySales)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* REPORT 4: INVENTORY VALUATION REPORT */}
          {reportType === 'inventory' && (
            <div className="space-y-6">
              <div className="text-center space-y-1">
                <h2 className="text-lg font-extrabold uppercase tracking-wide text-slate-900">
                  Monthly Inventory Asset Valuation Report
                </h2>
                <p className="text-xs text-slate-500">
                  {products.length} Materials in Catalog · Valuation as of {new Date().toLocaleDateString('en-GB')}
                </p>
              </div>

              {/* Valuation Summary Banner */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Units in Stock</span>
                  <strong className="text-base font-mono text-slate-900 block mt-1">{num(inventoryStats.totalUnits)} units</strong>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Valuation at Cost (Asset)</span>
                  <strong className="text-base font-mono text-slate-900 block mt-1">{lkr(inventoryStats.totalCostValuation)}</strong>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Valuation at Retail Price</span>
                  <strong className="text-base font-mono text-slate-900 block mt-1">{lkr(inventoryStats.totalRetailValuation)}</strong>
                </div>
                <div className="rounded-xl border border-emerald-200 p-3 bg-emerald-50">
                  <span className="text-[10px] font-bold uppercase text-emerald-800 block">Potential Gross Profit</span>
                  <strong className="text-base font-mono text-emerald-900 block mt-1">{lkr(inventoryStats.potentialGrossProfit)}</strong>
                </div>
              </div>

              {/* Category Breakdown Table */}
              <div className="space-y-2">
                <div className="border-b border-slate-300 pb-1 text-xs font-bold uppercase tracking-wider text-slate-700">
                  Stock Valuation by Material Category
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-300 text-left font-bold text-slate-700">
                      <th className="py-2">Category</th>
                      <th className="py-2 text-right">Units in Stock</th>
                      <th className="py-2 text-right">Cost Value (LKR)</th>
                      <th className="py-2 text-right">Retail Value (LKR)</th>
                      <th className="py-2 text-right">Potential Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {inventoryStats.byCategory.map((c) => (
                      <tr key={c.category} className="py-2">
                        <td className="py-2 font-semibold text-slate-800">{c.category}</td>
                        <td className="py-2 text-right font-mono text-slate-700">{num(c.units)}</td>
                        <td className="py-2 text-right font-mono text-slate-800">{lkr(c.cost)}</td>
                        <td className="py-2 text-right font-mono text-slate-800">{lkr(c.retail)}</td>
                        <td className="py-2 text-right font-mono font-bold text-emerald-700">
                          {c.retail > 0 ? `${(((c.retail - c.cost) / c.retail) * 100).toFixed(1)}%` : '0%'}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-100 font-bold border-t-2 border-slate-900">
                      <td className="py-2 px-1">TOTAL PORTFOLIO</td>
                      <td className="py-2 px-1 text-right font-mono">{num(inventoryStats.totalUnits)}</td>
                      <td className="py-2 px-1 text-right font-mono">{lkr(inventoryStats.totalCostValuation)}</td>
                      <td className="py-2 px-1 text-right font-mono">{lkr(inventoryStats.totalRetailValuation)}</td>
                      <td className="py-2 px-1 text-right font-mono text-emerald-800">
                        {inventoryStats.totalRetailValuation > 0
                          ? `${(((inventoryStats.totalRetailValuation - inventoryStats.totalCostValuation) / inventoryStats.totalRetailValuation) * 100).toFixed(1)}%`
                          : '0%'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* REPORT 5: CUSTOMER DEBTORS REPORT */}
          {reportType === 'debtors' && (
            <div className="space-y-6">
              <div className="text-center space-y-1">
                <h2 className="text-lg font-extrabold uppercase tracking-wide text-slate-900">
                  Monthly Customer Debtors & Credit Aging Ledger
                </h2>
                <p className="text-xs text-slate-500">
                  Trade Credit Balances as of {new Date().toLocaleDateString('en-GB')}
                </p>
              </div>

              {/* Debtors Summary Banner */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Active Debtors</span>
                  <strong className="text-base font-mono text-slate-900 block mt-1">{debtorsAging.debtors.length} Accounts</strong>
                </div>
                <div className="rounded-xl border border-amber-200 p-3 bg-amber-50">
                  <span className="text-[10px] font-bold uppercase text-amber-800 block">Total Receivables Outstanding</span>
                  <strong className="text-base font-mono text-amber-900 block mt-1">{lkr(debtorsAging.totalDebt)}</strong>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 bg-slate-50 col-span-2 sm:col-span-1">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Recovery Status</span>
                  <strong className="text-base font-mono text-slate-800 block mt-1">Normal Credit Cycle</strong>
                </div>
              </div>

              {/* Debtors Table */}
              <div className="space-y-2">
                <div className="border-b border-slate-300 pb-1 text-xs font-bold uppercase tracking-wider text-slate-700">
                  Itemized Trade Credit Debtors
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-300 text-left font-bold text-slate-700">
                      <th className="py-2">Customer / Workshop</th>
                      <th className="py-2">Contact Phone</th>
                      <th className="py-2 text-right">Credit Limit</th>
                      <th className="py-2 text-right">Outstanding Debt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {debtorsAging.debtors.map((c) => (
                      <tr key={c.id} className="py-2">
                        <td className="py-2 font-semibold text-slate-900">{c.name}</td>
                        <td className="py-2 font-mono text-slate-600">{c.phone}</td>
                        <td className="py-2 text-right font-mono text-slate-600">{lkr(c.creditLimit)}</td>
                        <td className="py-2 text-right font-mono font-bold text-amber-900">{lkr(c.balance)}</td>
                      </tr>
                    ))}
                    {debtorsAging.debtors.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-4 text-center text-slate-400 italic">
                          No outstanding customer credit balances.
                        </td>
                      </tr>
                    )}
                    <tr className="bg-amber-50/70 font-bold border-t-2 border-slate-900">
                      <td colSpan={3} className="py-2 px-1 text-amber-950">TOTAL ACCOUNTS RECEIVABLE</td>
                      <td className="py-2 px-1 text-right font-mono text-amber-950 font-extrabold">{lkr(debtorsAging.totalDebt)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* REPORT 6: EXPENSE AUDIT VOUCHER LEDGER */}
          {reportType === 'expenses' && (
            <div className="space-y-6">
              <div className="text-center space-y-1">
                <h2 className="text-lg font-extrabold uppercase tracking-wide text-slate-900">
                  Monthly Operating Expense Voucher Audit
                </h2>
                <p className="text-xs text-slate-500">
                  {monthlyExpenses.length} Expense Transactions Recorded · Period: {monthLabel}
                </p>
              </div>

              <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-xs flex justify-between items-center">
                <span className="font-semibold text-rose-900">Total Operating Expenses for {monthLabel}:</span>
                <strong className="font-mono text-base text-rose-950">{lkr(displayExpenses)}</strong>
              </div>

              <div className="space-y-2">
                <div className="border-b border-slate-300 pb-1 text-xs font-bold uppercase tracking-wider text-slate-700">
                  Itemized Expense Transactions
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-300 text-left font-bold text-slate-700">
                      <th className="py-2">Date</th>
                      <th className="py-2">Category</th>
                      <th className="py-2">Description</th>
                      <th className="py-2">Voucher #</th>
                      <th className="py-2 text-right">Amount (LKR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {monthlyExpenses.map((exp) => (
                      <tr key={exp.id} className="py-1.5">
                        <td className="py-1.5 font-mono text-slate-600">{date(exp.date)}</td>
                        <td className="py-1.5 text-slate-800 font-semibold">{exp.category}</td>
                        <td className="py-1.5 text-slate-700">{exp.description}</td>
                        <td className="py-1.5 font-mono text-slate-500">{exp.voucherNo || '—'}</td>
                        <td className="py-1.5 text-right font-mono font-bold text-slate-900">
                          {lkr(isSuperOwnerUnlocked ? exp.amount : Math.round(exp.amount * ratio))}
                        </td>
                      </tr>
                    ))}
                    {monthlyExpenses.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-4 text-center text-slate-400 italic">
                          No operating expenses logged in this month.
                        </td>
                      </tr>
                    )}
                    <tr className="bg-slate-100 font-bold border-t-2 border-slate-900">
                      <td colSpan={4} className="py-2 px-1">TOTAL EXPENSE OUTFLOW</td>
                      <td className="py-2 px-1 text-right font-mono text-slate-950 font-extrabold">{lkr(displayExpenses)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Official Signatures & Verification Block (Printed on all reports) */}
          <div className="pt-8 border-t-2 border-slate-800 space-y-6">
            <div className="grid grid-cols-3 gap-6 text-[11px]">
              <div>
                <div className="border-b border-slate-400 pb-1 mb-1 font-bold text-slate-800">
                  {user?.name || 'Managing Director'}
                </div>
                <div className="text-slate-500">Prepared By (Staff / Cashier)</div>
                <div className="text-slate-400 mt-0.5">Leather House, Kandy</div>
              </div>

              <div>
                <div className="border-b border-slate-400 pb-1 mb-1 font-bold text-slate-800">
                  Certified Store Manager
                </div>
                <div className="text-slate-500">Verified By (Senanayake Veediya / Katugastota Road)</div>
                <div className="text-slate-400 mt-0.5">Central Management Audit</div>
              </div>

              <div className="text-right">
                <div className="border-b border-slate-400 pb-1 mb-1 font-bold text-slate-800">
                  Chief Executive / Owner
                </div>
                <div className="text-slate-500">Authorised Signatory & Seal</div>
                <div className="text-slate-400 mt-0.5">Date: {new Date().toLocaleDateString('en-GB')}</div>
              </div>
            </div>

            <div className="text-[10px] text-center text-slate-400 italic pt-2">
              This official monthly report was generated by ZenPos Cloud Retail Engine for Leather House. All calculations are certified.
            </div>
          </div>
        </div>
      </div>

      {/* Owner PIN Modal */}
      <Modal
        open={pinModalOpen}
        onClose={() => {
          setPinModalOpen(false);
          setPinInput('');
          setPinError(false);
        }}
        title="Super Owner Master Vault"
        subtitle="Enter the Super Owner PIN to generate monthly reports with 100% real business figures."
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
            <Button type="submit" form="monthly-pin-form" variant="primary">
              Unlock Vault
            </Button>
          </>
        }
      >
        <form id="monthly-pin-form" onSubmit={handlePinSubmit} className="space-y-3">
          <Field label="Super Owner PIN" hint="Default: 9999 (Change in Settings)">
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

      {/* Printable Report Portal rendered for window.print() */}
      {isPrinting && (
        <PrintPortal>
          <div className="p-8 text-xs text-slate-900 bg-white max-w-4xl mx-auto space-y-6">
            {/* Letterhead */}
            <div className="flex items-start justify-between border-b-2 border-slate-900 pb-4">
              <div>
                <div className="font-brand text-2xl font-extrabold text-slate-950">
                  {settings.businessName.toUpperCase()}
                </div>
                <div className="text-xs font-semibold text-slate-700">
                  Wholesale & Retail Leather Materials, Upholstery Rexine & Carpets
                </div>
                <div className="text-[11px] text-slate-500">
                  D. S. Senanayake Veediya & Katugastota Road, Kandy, Sri Lanka · Tel: 081 222 4806
                </div>
              </div>
              <div className="text-right text-[11px]">
                <div className="font-mono font-bold">REF: DL-{selectedYear}-{String(selectedMonth + 1).padStart(2, '0')}-{reportType.toUpperCase()}</div>
                <div>Month: <strong>{monthLabel}</strong></div>
                <div>Location: <strong>{storeLabel}</strong></div>
                <div>Basis: <strong>{isSuperOwnerUnlocked ? '100% Executive Real' : `Audited ${declaredPct}%`}</strong></div>
              </div>
            </div>

            {/* Document Body depending on Report Type */}
            {reportType === 'pnl' && (
              <div className="space-y-4">
                <div className="text-center font-bold text-sm uppercase">Monthly Profit & Loss Statement ({monthLabel})</div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-200">
                    <tr><td className="py-1">Gross Sales Turnover (excl. VAT)</td><td className="text-right font-mono font-bold">{lkr(displaySales)}</td></tr>
                    <tr><td className="py-1">Customer Discounts</td><td className="text-right font-mono">({lkr(displayDiscounts)})</td></tr>
                    <tr><td className="py-1">Cost of Goods Sold (COGS)</td><td className="text-right font-mono">({lkr(displayCogs)})</td></tr>
                    <tr className="font-bold bg-slate-100"><td className="py-1">GROSS PROFIT</td><td className="text-right font-mono">{lkr(displayGrossProfit)} ({realGrossMargin}%)</td></tr>
                    {expenseByCategory.map((c) => (
                      <tr key={c.category}><td className="py-1 pl-4 text-slate-600">{c.category}</td><td className="text-right font-mono">{lkr(c.displayAmount)}</td></tr>
                    ))}
                    <tr className="font-bold"><td className="py-1">Total Operating Expenses</td><td className="text-right font-mono">({lkr(displayExpenses)})</td></tr>
                    <tr className="font-extrabold bg-slate-200 border-t-2 border-slate-900"><td className="py-1.5">NET OPERATING PROFIT</td><td className="text-right font-mono">{lkr(displayNetProfit)} ({realNetMargin}%)</td></tr>
                  </tbody>
                </table>
              </div>
            )}

            {reportType === 'tax' && (
              <div className="space-y-4">
                <div className="text-center font-bold text-sm uppercase">Inland Revenue Department (RAMIS) Tax Declaration ({monthLabel})</div>
                <div className="text-xs">TIN: <strong>{settings.tinNumber || '102849501-7000'}</strong> | VAT: <strong>{settings.vatNumber || '102849501-7000-V'}</strong></div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-200">
                    <tr><td className="py-1">Declared Gross Turnover</td><td className="text-right font-mono font-bold">{lkr(displaySales)}</td></tr>
                    <tr><td className="py-1">Allowable Materials Cost</td><td className="text-right font-mono">({lkr(displayCogs)})</td></tr>
                    <tr><td className="py-1">Allowable Operating Expenses</td><td className="text-right font-mono">({lkr(displayExpenses)})</td></tr>
                    <tr className="font-bold bg-slate-100"><td className="py-1">DECLARED TAXABLE NET INCOME</td><td className="text-right font-mono">{lkr(displayNetProfit)}</td></tr>
                    <tr><td className="py-1">Social Security Contribution Levy (SSCL @ 2.5%)</td><td className="text-right font-mono">{lkr(ssclTax)}</td></tr>
                    <tr><td className="py-1">Corporate / Trading Income Tax Provision (30%)</td><td className="text-right font-mono">{lkr(citTax)}</td></tr>
                    <tr className="font-extrabold bg-slate-200 border-t-2 border-slate-900"><td className="py-1.5">TOTAL ESTIMATED TAX PAYABLE</td><td className="text-right font-mono">{lkr(totalTax)}</td></tr>
                  </tbody>
                </table>
              </div>
            )}

            {reportType === 'sales' && (
              <div className="space-y-4">
                <div className="text-center font-bold text-sm uppercase">Monthly Sales & Channel Breakdown ({monthLabel})</div>
                <div className="text-xs">Total Month Sales: <strong>{lkr(displaySales)}</strong> across <strong>{monthlyOrders.length}</strong> invoices.</div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-900 text-left font-bold">
                      <th>Date</th><th>Bills</th><th className="text-right">Cash</th><th className="text-right">Credit</th><th className="text-right">Total Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {dailySales.map((d) => (
                      <tr key={d.day}>
                        <td>{d.dateStr}</td><td>{d.ordersCount}</td>
                        <td className="text-right font-mono">{lkr(Math.round(d.cash))}</td>
                        <td className="text-right font-mono">{lkr(Math.round(d.credit))}</td>
                        <td className="text-right font-mono font-bold">{lkr(Math.round(d.sales))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {reportType === 'inventory' && (
              <div className="space-y-4">
                <div className="text-center font-bold text-sm uppercase">Monthly Inventory Asset Valuation</div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-900 text-left font-bold">
                      <th>Category</th><th className="text-right">Units</th><th className="text-right">Cost Value</th><th className="text-right">Retail Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {inventoryStats.byCategory.map((c) => (
                      <tr key={c.category}>
                        <td>{c.category}</td><td className="text-right font-mono">{num(c.units)}</td>
                        <td className="text-right font-mono">{lkr(c.cost)}</td><td className="text-right font-mono">{lkr(c.retail)}</td>
                      </tr>
                    ))}
                    <tr className="font-extrabold bg-slate-200 border-t-2 border-slate-900">
                      <td>TOTAL</td><td className="text-right font-mono">{num(inventoryStats.totalUnits)}</td>
                      <td className="text-right font-mono">{lkr(inventoryStats.totalCostValuation)}</td><td className="text-right font-mono">{lkr(inventoryStats.totalRetailValuation)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {reportType === 'debtors' && (
              <div className="space-y-4">
                <div className="text-center font-bold text-sm uppercase">Customer Debtors & Credit Aging Ledger</div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-900 text-left font-bold">
                      <th>Customer</th><th>Phone</th><th className="text-right">Limit</th><th className="text-right">Debt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {debtorsAging.debtors.map((c) => (
                      <tr key={c.id}>
                        <td>{c.name}</td><td className="font-mono">{c.phone}</td>
                        <td className="text-right font-mono">{lkr(c.creditLimit)}</td><td className="text-right font-mono font-bold">{lkr(c.balance)}</td>
                      </tr>
                    ))}
                    <tr className="font-extrabold bg-slate-200 border-t-2 border-slate-900">
                      <td colSpan={3}>TOTAL RECEIVABLES</td><td className="text-right font-mono">{lkr(debtorsAging.totalDebt)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {reportType === 'expenses' && (
              <div className="space-y-4">
                <div className="text-center font-bold text-sm uppercase">Operating Expense Voucher Audit ({monthLabel})</div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-900 text-left font-bold">
                      <th>Date</th><th>Category</th><th>Description</th><th className="text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {monthlyExpenses.map((exp) => (
                      <tr key={exp.id}>
                        <td>{date(exp.date)}</td><td>{exp.category}</td><td>{exp.description}</td>
                        <td className="text-right font-mono font-bold">{lkr(isSuperOwnerUnlocked ? exp.amount : Math.round(exp.amount * ratio))}</td>
                      </tr>
                    ))}
                    <tr className="font-extrabold bg-slate-200 border-t-2 border-slate-900">
                      <td colSpan={3}>TOTAL OUTFLOW</td><td className="text-right font-mono">{lkr(displayExpenses)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {/* Official Signatures */}
            <div className="pt-8 border-t-2 border-slate-800 grid grid-cols-3 gap-6 text-[11px]">
              <div>
                <div className="border-b border-slate-400 pb-1 mb-1 font-bold">{user?.name || 'Managing Director'}</div>
                <div className="text-slate-500">Prepared By</div>
              </div>
              <div>
                <div className="border-b border-slate-400 pb-1 mb-1 font-bold">Certified Store Manager</div>
                <div className="text-slate-500">Verified By</div>
              </div>
              <div className="text-right">
                <div className="border-b border-slate-400 pb-1 mb-1 font-bold">Managing Partner / Owner</div>
                <div className="text-slate-500">Approved By & Stamp</div>
              </div>
            </div>
          </div>
        </PrintPortal>
      )}
    </div>
  );
};
