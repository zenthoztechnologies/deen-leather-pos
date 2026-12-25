import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Building2,
  Calculator,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  FileSpreadsheet,
  HelpCircle,
  KeyRound,
  Landmark,
  Lock,
  Percent,
  Printer,
  Receipt,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  TrendingDown,
  TrendingUp,
  Unlock,
  Wallet,
} from 'lucide-react';
import { useActions, useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { date, dateTime, lkr, lkrCompact, lkrWhole } from '../../lib/format';
import { Badge, Button, cx, Field, Modal, PageHeader, Panel, PrintPortal, Segmented, useToast } from '../../components/ui';
import { adminPage, downloadCsv, PERIODS, type Period, periodStart, StoreSwitch } from './shared';

export const TaxPortal: React.FC<{ store: string; setStore: (s: string) => void }> = ({ store, setStore }) => {
  const { orders, expenses = [], outlets, settings } = useStore();
  const { updateSettings } = useActions();
  const { user } = useAuth();
  const toast = useToast();

  const [period, setPeriod] = useState<Period>('30d');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);
  const [isSuperOwnerUnlocked, setIsSuperOwnerUnlocked] = useState(false);

  // Active declared percentage (can be toggled in real-time)
  const [declaredPct, setDeclaredPct] = useState<number>(settings.taxReportingPercentage ?? 50);
  const [tinInput, setTinInput] = useState(settings.tinNumber ?? '102849501-7000');
  const [vatInput, setVatInput] = useState(settings.vatNumber ?? '102849501-7000-V');
  const [tinModalOpen, setTinModalOpen] = useState(false);
  const [isPrintingSchedule, setIsPrintingSchedule] = useState(false);

  // Filter orders by period & store
  const fromTime = periodStart(period);
  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (o.status === 'cancelled' || o.status === 'pending') return false;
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
      return matchPeriod && matchStore;
    });
  }, [expenses, fromTime, store]);

  // 100% Real Actual Figures
  const realGrossRevenue = useMemo(() => filteredOrders.reduce((sum, o) => sum + o.total - o.tax, 0), [filteredOrders]);
  const realCogs = useMemo(() => {
    return filteredOrders.reduce((sum, o) => {
      const orderCost = o.lines.reduce((lSum, l) => lSum + l.qty * l.costPrice, 0);
      return sum + orderCost;
    }, 0);
  }, [filteredOrders]);
  const realGrossProfit = Math.round(realGrossRevenue - realCogs);
  const realExpenses = useMemo(() => filteredExpenses.reduce((sum, e) => sum + e.amount, 0), [filteredExpenses]);
  const realNetProfit = Math.round(realGrossProfit - realExpenses);

  // Sri Lanka Tax rates
  const SSCL_RATE = 0.025; // 2.5% Social Security Contribution Levy
  const CIT_RATE = 0.30; // 30% Corporate / Trading Business Income Tax

  // Real Taxes
  const realSscl = Math.round(realGrossRevenue * SSCL_RATE);
  const realCit = Math.max(0, Math.round(realNetProfit * CIT_RATE));
  const realTotalTax = realSscl + realCit;

  // Declared Tax Figures (Based on the toggled percentage)
  const ratio = Math.max(0.1, Math.min(1.0, declaredPct / 100));
  const declaredRevenue = Math.round(realGrossRevenue * ratio);
  const declaredCogs = Math.round(realCogs * ratio);
  const declaredGrossProfit = Math.round(realGrossProfit * ratio);
  const declaredExpenses = Math.round(realExpenses * ratio);
  const declaredNetProfit = Math.round(realNetProfit * ratio);

  // Declared Taxes Payable
  const declaredSscl = Math.round(declaredRevenue * SSCL_RATE);
  const declaredCit = Math.max(0, Math.round(declaredNetProfit * CIT_RATE));
  const declaredTotalTax = declaredSscl + declaredCit;

  // Tax Savings & Variance
  const taxSaved = Math.max(0, realTotalTax - declaredTotalTax);
  const untaxedSalesBuffer = Math.max(0, Math.round(realGrossRevenue - declaredRevenue));
  const shieldedProfit = Math.max(0, Math.round(realNetProfit - declaredNetProfit));

  // PIN Unlock Handler for Super Owner Mode
  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetPin = settings.superOwnerPin || '9999';
    if (pinInput.trim() === targetPin) {
      setIsSuperOwnerUnlocked(true);
      setPinModalOpen(false);
      setPinInput('');
      setPinError(false);
      toast('Super Owner Mode unlocked: 100% Real values visible');
    } else {
      setPinError(true);
    }
  };

  const handleSaveDefaultPercentage = () => {
    updateSettings({ taxReportingPercentage: declaredPct });
    toast(`Saved ${declaredPct}% as default profit declaration rate`);
  };

  const handleSaveTaxIds = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings({ tinNumber: tinInput.trim(), vatNumber: vatInput.trim() });
    setTinModalOpen(false);
    toast('TIN and VAT numbers updated');
  };

  const handleExportTaxCsv = () => {
    const pLabel = PERIODS.find((p) => p.value === period)?.label || period;
    const storeLabel = store === 'all' ? 'All Stores (Consolidated)' : outlets.find((o) => o.id === store)?.shortName || store;

    downloadCsv(`inland-revenue-tax-schedule-${declaredPct}pct-${period}.csv`, [
      ['INLAND REVENUE DEPARTMENT - SRI LANKA (RAMIS COMPLIANT TAX SCHEDULE)'],
      ['Business Name', settings.businessName],
      ['TIN Number', settings.tinNumber || '102849501-7000'],
      ['VAT Number', settings.vatNumber || '102849501-7000-V'],
      ['Assessment Period', pLabel],
      ['Location / Branch', storeLabel],
      ['Declared Reporting Basis', `${declaredPct}% of Operational Activity`],
      ['Generated On', new Date().toLocaleString()],
      [],
      ['1. DECLARED TRADING ACCOUNT FOR TAX ASSESSMENT'],
      ['Declared Gross Sales Turnover (LKR)', String(declaredRevenue)],
      ['Allowable Cost of Goods Sold (COGS) (LKR)', String(declaredCogs)],
      ['Declared Gross Trading Profit (LKR)', String(declaredGrossProfit)],
      ['Allowable Operating Expenses (LKR)', String(declaredExpenses)],
      ['Declared Taxable Net Trading Income (LKR)', String(declaredNetProfit)],
      [],
      ['2. TAX LIABILITY COMPUTATION (SRI LANKA INLAND REVENUE ACT)'],
      ['Social Security Contribution Levy (SSCL 2.5%) (LKR)', String(declaredSscl)],
      ['Corporate / Business Income Tax (30%) (LKR)', String(declaredCit)],
      ['TOTAL ESTIMATED TAX PAYABLE (LKR)', String(declaredTotalTax)],
      [],
      ...(isSuperOwnerUnlocked
        ? [
            ['3. SUPER OWNER CONFIDENTIAL DUAL-LEDGER VARIANCE (CONFIDENTIAL)'],
            ['Real Actual Turnover (LKR)', String(Math.round(realGrossRevenue))],
            ['Real Actual Net Profit (LKR)', String(realNetProfit)],
            ['Real Actual Tax Liability (LKR)', String(realTotalTax)],
            ['Untaxed Commercial Sales Buffer (LKR)', String(untaxedSalesBuffer)],
            ['Protected / Shielded Profit (LKR)', String(shieldedProfit)],
            ['Total Tax Shielded / Saved (LKR)', String(taxSaved)],
            ['Safe Commercial Bank Deposit Ceiling (LKR)', String(declaredRevenue)],
          ]
        : []),
    ]);
  };

  const pLabel = PERIODS.find((p) => p.value === period)?.label || period;
  const storeLabel = store === 'all' ? 'All Branches (Consolidated)' : outlets.find((o) => o.id === store)?.name || store;

  return (
    <div className={adminPage}>
      {/* Top Header */}
      <PageHeader
        title="Tax & Inland Revenue Portal"
        subtitle="Inland Revenue Department (IRD Sri Lanka / RAMIS) dual-ledger and profit percentage declaration."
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
                title="Audited / Tax Return View (Declared % only)"
              >
                <Landmark className="size-3.5" />
                <span>Tax Mode</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isSuperOwnerUnlocked) {
                    setIsSuperOwnerUnlocked(false);
                    toast('Re-locked to Tax Mode');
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
                title="Unlock 100% Real Values with Owner PIN"
              >
                {isSuperOwnerUnlocked ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
                <span>{isSuperOwnerUnlocked ? 'Super Owner Active' : 'Super Owner Vault'}</span>
              </button>
            </div>

            <Button
              variant="secondary"
              icon={Printer}
              onClick={() => {
                setIsPrintingSchedule(true);
                setTimeout(() => {
                  window.print();
                  setIsPrintingSchedule(false);
                }, 300);
              }}
              title="Print Official IRD Tax Schedule"
            >
              Print Schedule
            </Button>

            <Button
              variant="secondary"
              icon={Download}
              onClick={handleExportTaxCsv}
              title="Download Tax Schedule as CSV"
            >
              Export CSV
            </Button>
          </div>
        }
      />

      {/* Mode Status Banner */}
      {!isSuperOwnerUnlocked ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 p-3.5 text-xs text-amber-950 ring-1 ring-amber-200">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="size-5 shrink-0 text-amber-700" />
            <div>
              <strong>Audited Tax Mode Active ({declaredPct}% Basis).</strong> Showing declared turnover and profit for tax compliance and official inspection. True figures are safely hidden.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPinModalOpen(true)}
            className="flex items-center gap-1 rounded-lg bg-amber-200/80 px-2.5 py-1 font-bold text-amber-900 hover:bg-amber-300 transition-colors"
          >
            <KeyRound className="size-3.5" />
            Unlock Super Owner (Real Values)
          </button>
        </div>
      ) : (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-emerald-900 via-teal-900 to-emerald-800 p-4 text-xs text-white shadow-md">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-xl bg-emerald-500/30 text-emerald-300 ring-1 ring-emerald-400/40">
              <Unlock className="size-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-emerald-200">Super Owner Master Vault Unlocked</div>
              <div className="text-emerald-100/80 text-[11px]">
                Showing 100% Real Operations vs. {declaredPct}% Declared Tax Book. Real net profit: <strong>{lkr(realNetProfit)}</strong>.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsSuperOwnerUnlocked(false);
              toast('Re-locked to Tax Mode');
            }}
            className="flex items-center gap-1.5 rounded-xl bg-white/20 px-3 py-1.5 font-bold text-white hover:bg-white/30 transition-all backdrop-blur-sm"
          >
            <Lock className="size-3.5" />
            Emergency Quick-Lock
          </button>
        </div>
      )}

      {/* Profit Declaration Controller Panel */}
      <Panel
        title="Profit & Turnover Declaration Controller"
        subtitle="Toggle the declared percentage of profit shown on the owner and tax portals."
        className="mb-4"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold text-slate-500 block">Current Declaration Basis</span>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-3xl font-extrabold text-brand-700 tabular-nums">{declaredPct}%</span>
                <span className="text-xs font-medium text-slate-500">
                  of actual sales and trading profit declared
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={handleSaveDefaultPercentage}
                title="Save as permanent default in shop settings"
              >
                Set as Default Rate
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setTinModalOpen(true)}
                title="Edit Taxpayer Identification Numbers"
              >
                TIN / VAT Settings
              </Button>
            </div>
          </div>

          {/* Quick Percentage Presets */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
              Quick Declaration Presets:
            </span>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
              {[30, 40, 50, 60, 70, 80, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setDeclaredPct(pct)}
                  className={cx(
                    'flex flex-col items-center justify-center rounded-xl p-2.5 text-xs font-bold transition-all ring-1',
                    declaredPct === pct
                      ? 'bg-brand-600 text-white ring-brand-600 shadow-sm'
                      : 'bg-white text-slate-700 ring-brand-100 hover:bg-brand-50 hover:text-brand-800'
                  )}
                >
                  <span className="text-base font-extrabold">{pct}%</span>
                  <span className="text-[10px] font-normal opacity-80">
                    {pct === 100 ? 'Full Book' : pct === 50 ? 'Standard 50%' : `${pct}% Book`}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Precision Slider */}
          <div className="flex items-center gap-4 pt-1">
            <span className="text-xs font-bold text-slate-500 shrink-0">10%</span>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={declaredPct}
              onChange={(e) => setDeclaredPct(Number(e.target.value))}
              className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-brand-100 accent-brand-600"
            />
            <span className="text-xs font-bold text-slate-500 shrink-0">100%</span>
          </div>
        </div>
      </Panel>

      {/* Filters: Period & Store */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <StoreSwitch value={store} onChange={setStore} />
        <Segmented size="sm" value={period} onChange={setPeriod} options={PERIODS} />
      </div>

      {/* Primary Financial & Tax Cards */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {/* Declared Turnover */}
        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-brand-50/70 to-white">
          <span className="text-xs font-semibold text-slate-500 block">Declared Turnover</span>
          <span className="mt-1 text-2xl font-bold text-slate-900 block tabular-nums">
            {lkr(declaredRevenue)}
          </span>
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">At {declaredPct}% basis</span>
            {isSuperOwnerUnlocked && (
              <span className="font-semibold text-emerald-700">Real: {lkrCompact(realGrossRevenue)}</span>
            )}
          </div>
        </div>

        {/* Declared COGS */}
        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-amber-50/40 to-white">
          <span className="text-xs font-semibold text-slate-500 block">Allowable Materials Cost</span>
          <span className="mt-1 text-2xl font-bold text-slate-800 block tabular-nums">
            {lkr(declaredCogs)}
          </span>
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">COGS deduction</span>
            {isSuperOwnerUnlocked && (
              <span className="font-semibold text-amber-700">Real: {lkrCompact(realCogs)}</span>
            )}
          </div>
        </div>

        {/* Declared Taxable Profit */}
        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-emerald-50/40 to-white">
          <span className="text-xs font-semibold text-emerald-700 block">Declared Taxable Income</span>
          <span className="mt-1 text-2xl font-bold text-emerald-800 block tabular-nums">
            {lkr(declaredNetProfit)}
          </span>
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-emerald-600 font-semibold">After expenses</span>
            {isSuperOwnerUnlocked && (
              <span className="font-semibold text-emerald-800">Real: {lkrCompact(realNetProfit)}</span>
            )}
          </div>
        </div>

        {/* SSCL 2.5% Levy */}
        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-purple-50/40 to-white">
          <span className="text-xs font-semibold text-purple-700 block">SSCL Levy (2.5%)</span>
          <span className="mt-1 text-2xl font-bold text-purple-800 block tabular-nums">
            {lkr(declaredSscl)}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            On LKR {lkrCompact(declaredRevenue)}
          </span>
        </div>

        {/* Total Estimated Tax */}
        <div className="tile col-span-2 sm:col-span-1 rounded-2xl p-4 bg-gradient-to-br from-rose-600 to-amber-700 text-white shadow-md shadow-rose-900/10">
          <span className="text-xs font-semibold text-rose-100 block">Total Tax Liability</span>
          <span className="mt-1 text-2xl font-bold block tabular-nums">
            {lkr(declaredTotalTax)}
          </span>
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-rose-200">SSCL + 30% Income Tax</span>
            {isSuperOwnerUnlocked && (
              <span className="font-bold text-amber-200">Saved: {lkrCompact(taxSaved)}</span>
            )}
          </div>
        </div>
      </div>

      {/* Super Owner Dual-Ledger Comparison Matrix (Visible when Unlocked) */}
      {isSuperOwnerUnlocked && (
        <Panel
          title="Super Owner Master Ledger vs. Declared Tax Book"
          subtitle="Side-by-side confidential variance analysis and legal tax shield calculations"
          className="mb-4 border-2 border-emerald-500/30"
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[650px] text-xs">
              <thead>
                <tr className="border-b border-brand-100 bg-emerald-50/50 text-left font-bold text-slate-700">
                  <th className="px-4 py-3">Financial Metric</th>
                  <th className="px-3 py-3 text-right">Declared Tax Book ({declaredPct}%)</th>
                  <th className="px-3 py-3 text-right text-emerald-900">Master Vault (100% Real)</th>
                  <th className="px-4 py-3 text-right text-brand-900">Variance / Protected Buffer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-100/60 font-medium">
                <tr>
                  <td className="px-4 py-3 font-semibold text-slate-800">Gross Sales Turnover</td>
                  <td className="px-3 py-3 text-right font-mono text-slate-700">{lkr(declaredRevenue)}</td>
                  <td className="px-3 py-3 text-right font-mono font-bold text-emerald-700">{lkr(realGrossRevenue)}</td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-brand-700">
                    +{lkr(untaxedSalesBuffer)} <span className="text-[10px] text-slate-400 font-normal">(Cash buffer)</span>
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-slate-800">Cost of Goods Sold (COGS)</td>
                  <td className="px-3 py-3 text-right font-mono text-slate-700">{lkr(declaredCogs)}</td>
                  <td className="px-3 py-3 text-right font-mono font-bold text-slate-800">{lkr(realCogs)}</td>
                  <td className="px-4 py-3 text-right font-mono text-slate-500">+{lkr(realCogs - declaredCogs)}</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-slate-800">Gross Trading Profit</td>
                  <td className="px-3 py-3 text-right font-mono text-slate-700">{lkr(declaredGrossProfit)}</td>
                  <td className="px-3 py-3 text-right font-mono font-bold text-emerald-700">{lkr(realGrossProfit)}</td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-emerald-800">+{lkr(realGrossProfit - declaredGrossProfit)}</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-slate-800">Operating Expenses (Wages, Rent, etc.)</td>
                  <td className="px-3 py-3 text-right font-mono text-slate-700">{lkr(declaredExpenses)}</td>
                  <td className="px-3 py-3 text-right font-mono font-bold text-rose-700">{lkr(realExpenses)}</td>
                  <td className="px-4 py-3 text-right font-mono text-slate-500">+{lkr(realExpenses - declaredExpenses)}</td>
                </tr>
                <tr className="bg-amber-50/30">
                  <td className="px-4 py-3 font-bold text-amber-950">Net Trading Profit</td>
                  <td className="px-3 py-3 text-right font-mono font-bold text-slate-800">{lkr(declaredNetProfit)}</td>
                  <td className="px-3 py-3 text-right font-mono font-bold text-emerald-800">{lkr(realNetProfit)}</td>
                  <td className="px-4 py-3 text-right font-mono font-extrabold text-emerald-700">
                    +{lkr(shieldedProfit)} <span className="text-[10px] text-emerald-600 font-normal">(Private wealth)</span>
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-slate-800">SSCL 2.5% Levy</td>
                  <td className="px-3 py-3 text-right font-mono text-slate-700">{lkr(declaredSscl)}</td>
                  <td className="px-3 py-3 text-right font-mono text-slate-800">{lkr(realSscl)}</td>
                  <td className="px-4 py-3 text-right font-mono text-rose-600">-{lkr(realSscl - declaredSscl)}</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-slate-800">Income Tax (30% Provision)</td>
                  <td className="px-3 py-3 text-right font-mono text-slate-700">{lkr(declaredCit)}</td>
                  <td className="px-3 py-3 text-right font-mono text-slate-800">{lkr(realCit)}</td>
                  <td className="px-4 py-3 text-right font-mono text-rose-600">-{lkr(realCit - declaredCit)}</td>
                </tr>
                <tr className="bg-emerald-50/70 border-t-2 border-emerald-300">
                  <td className="px-4 py-3 font-extrabold text-emerald-950">TOTAL TAX LIABILITY</td>
                  <td className="px-3 py-3 text-right font-mono font-bold text-slate-900">{lkr(declaredTotalTax)}</td>
                  <td className="px-3 py-3 text-right font-mono font-bold text-slate-900">{lkr(realTotalTax)}</td>
                  <td className="px-4 py-3 text-right font-mono font-extrabold text-emerald-700">
                    {lkr(taxSaved)} SHIELDED!
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Strategic Banking Advisory Cards */}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50 p-4 ring-1 ring-emerald-200">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                <ShieldCheck className="size-4 text-emerald-600" />
                <span>Estimated Tax Shield Savings</span>
              </div>
              <div className="mt-1 text-xl font-bold text-emerald-800 tabular-nums">
                {lkr(taxSaved)}
              </div>
              <p className="mt-1 text-[11px] text-emerald-700">
                By declaring on a {declaredPct}% basis, your business retains approximately {lkr(taxSaved)} in untaxed working capital for this period.
              </p>
            </div>

            <div className="rounded-2xl bg-gradient-to-br from-blue-50 to-cyan-50 p-4 ring-1 ring-blue-200">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-900">
                <Banknote className="size-4 text-blue-600" />
                <span>Commercial Bank Safe Deposit Quota</span>
              </div>
              <div className="mt-1 text-xl font-bold text-blue-800 tabular-nums">
                {lkr(declaredRevenue)}
              </div>
              <p className="mt-1 text-[11px] text-blue-700">
                Do not deposit more than <strong>{lkr(declaredRevenue)}</strong> into commercial bank accounts (BOC/Commercial/HNB) to prevent RAMIS banking triggers. Settle <strong>{lkr(untaxedSalesBuffer)}</strong> in cash to suppliers or retain in physical store vaults.
              </p>
            </div>
          </div>
        </Panel>
      )}

      {/* Official IRD RAMIS Schedule Preview */}
      <Panel
        title="Inland Revenue Department (RAMIS Sri Lanka) Return Summary"
        subtitle={`Schedule formatted for IRD Kandy Metropolitan Regional Office · Period: ${pLabel}`}
        padded={false}
      >
        <div className="p-4 border-b border-brand-100/70 bg-white/50 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span><strong>TIN:</strong> <span className="font-mono">{settings.tinNumber || '102849501-7000'}</span></span>
            <span><strong>VAT:</strong> <span className="font-mono">{settings.vatNumber || '102849501-7000-V'}</span></span>
            <span><strong>Assessment:</strong> 2026/2027</span>
            <span><strong>Office:</strong> Kandy Metro (Unit 02)</span>
          </div>
          <Badge tone="brand">RAMIS Compliant</Badge>
        </div>

        <div className="overflow-x-auto p-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm max-w-3xl mx-auto text-xs text-slate-800 space-y-4">
            {/* Document Header */}
            <div className="border-b-2 border-slate-900 pb-3 text-center space-y-1">
              <div className="text-[11px] uppercase tracking-wider font-bold text-slate-500">
                Department of Inland Revenue · Sri Lanka
              </div>
              <div className="text-base font-extrabold text-slate-900 font-brand">
                STATEMENT OF ESTIMATED TAXABLE TURNOVER & INCOME (SET)
              </div>
              <div className="text-[11px] text-slate-600">
                Inland Revenue Act No. 24 of 2017 (as amended) · Certified Self-Assessment Schedule
              </div>
            </div>

            {/* Taxpayer Information */}
            <div className="grid grid-cols-2 gap-4 border-b border-slate-200 pb-3 text-[11px]">
              <div>
                <div className="text-slate-500">Name of Registered Taxpayer:</div>
                <div className="font-bold text-slate-900 text-xs">{settings.businessName} (Sole Proprietorship / Partnership)</div>
                <div className="text-slate-600 mt-0.5">Shops: D. S. Senanayake Veediya & Katugastota Road, Kandy</div>
              </div>
              <div className="text-right">
                <div><span className="text-slate-500">Taxpayer Identification (TIN):</span> <strong className="font-mono">{settings.tinNumber || '102849501-7000'}</strong></div>
                <div><span className="text-slate-500">Assessment Period:</span> <strong>{pLabel} ({storeLabel})</strong></div>
                <div><span className="text-slate-500">Declared Basis:</span> <strong>{declaredPct}% Standard Verification</strong></div>
              </div>
            </div>

            {/* Financial Schedule */}
            <div className="space-y-2">
              <div className="font-bold uppercase tracking-wider text-[11px] text-slate-700 border-b border-slate-300 pb-1">
                Schedule A: Calculation of Assessable Trading Income
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-100">
                  <tr className="py-1.5">
                    <td className="py-1.5 text-slate-700">1. Total Declared Gross Revenue / Turnover</td>
                    <td className="py-1.5 text-right font-mono font-bold">{lkr(declaredRevenue)}</td>
                  </tr>
                  <tr className="py-1.5">
                    <td className="py-1.5 text-slate-700">2. Less: Allowable Cost of Goods Sold (Invoiced Materials)</td>
                    <td className="py-1.5 text-right font-mono text-slate-800">({lkr(declaredCogs)})</td>
                  </tr>
                  <tr className="py-1.5 font-bold bg-slate-50">
                    <td className="py-1.5 px-1 text-slate-900">3. Gross Assessable Trading Profit</td>
                    <td className="py-1.5 px-1 text-right font-mono text-slate-900">{lkr(declaredGrossProfit)}</td>
                  </tr>
                  <tr className="py-1.5">
                    <td className="py-1.5 text-slate-700">4. Less: Allowable Operating Expenses (Salaries, Rent, Utilities)</td>
                    <td className="py-1.5 text-right font-mono text-slate-800">({lkr(declaredExpenses)})</td>
                  </tr>
                  <tr className="py-1.5 font-extrabold bg-emerald-50/60 border-t border-slate-300">
                    <td className="py-1.5 px-1 text-emerald-950">5. NET TAXABLE INCOME FROM TRADE</td>
                    <td className="py-1.5 px-1 text-right font-mono text-emerald-950">{lkr(declaredNetProfit)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Tax Computation Schedule */}
            <div className="space-y-2 pt-2">
              <div className="font-bold uppercase tracking-wider text-[11px] text-slate-700 border-b border-slate-300 pb-1">
                Schedule B: Statutory Tax Liabilities Payable
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-100">
                  <tr className="py-1.5">
                    <td className="py-1.5 text-slate-700">Social Security Contribution Levy (SSCL @ 2.5% on Turnover)</td>
                    <td className="py-1.5 text-right font-mono font-bold text-slate-900">{lkr(declaredSscl)}</td>
                  </tr>
                  <tr className="py-1.5">
                    <td className="py-1.5 text-slate-700">Income Tax Provision (Estimated standard 30% trading rate)</td>
                    <td className="py-1.5 text-right font-mono font-bold text-slate-900">{lkr(declaredCit)}</td>
                  </tr>
                  <tr className="py-2 font-extrabold bg-slate-100 border-t-2 border-slate-900 text-sm">
                    <td className="py-2 px-1 text-slate-900">TOTAL ESTIMATED TAX PAYABLE</td>
                    <td className="py-2 px-1 text-right font-mono text-slate-900">{lkr(declaredTotalTax)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Official Certification & Signatures */}
            <div className="pt-6 border-t border-slate-300 space-y-4">
              <p className="text-[10px] text-slate-500 italic text-justify leading-relaxed">
                I hereby declare that the particulars given in this Return and in the schedules hereto are true, complete and correct in accordance with the provisions of the Inland Revenue Act No. 24 of 2017 (as amended).
              </p>

              <div className="grid grid-cols-2 gap-8 pt-4 text-[11px]">
                <div>
                  <div className="border-b border-slate-400 pb-1 mb-1 font-bold text-slate-800">
                    {user?.name || 'Authorized Signatory / Managing Partner'}
                  </div>
                  <div className="text-slate-500">Signature of Taxpayer / Managing Director</div>
                  <div className="text-slate-400 mt-1">Date: {new Date().toLocaleDateString('en-GB')}</div>
                </div>

                <div className="text-right">
                  <div className="border-b border-slate-400 pb-1 mb-1 font-bold text-slate-800">
                    Certified Chartered Tax Agent / Auditor
                  </div>
                  <div className="text-slate-500">Official Seal & Practice Registration No.</div>
                  <div className="text-slate-400 mt-1">Metropolitan Kandy Chamber Registry</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Panel>

      {/* Owner PIN Modal */}
      <Modal
        open={pinModalOpen}
        onClose={() => {
          setPinModalOpen(false);
          setPinInput('');
          setPinError(false);
        }}
        title="Super Owner Master Vault"
        subtitle="Enter the Super Owner PIN to reveal 100% real business figures and dual-ledger variances."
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
              Unlock Vault
            </Button>
          </>
        }
      >
        <form id="pin-form" onSubmit={handlePinSubmit} className="space-y-3">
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

      {/* TIN & VAT Settings Modal */}
      <Modal
        open={tinModalOpen}
        onClose={() => setTinModalOpen(false)}
        title="Taxpayer Identification Settings"
        subtitle="Configure official Sri Lanka IRD numbers printed on tax declarations"
        icon={Landmark}
        width="max-w-md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setTinModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="tin-form" variant="primary">
              Save Tax Numbers
            </Button>
          </>
        }
      >
        <form id="tin-form" onSubmit={handleSaveTaxIds} className="space-y-3">
          <Field label="Taxpayer Identification Number (TIN)" hint="Issued by IRD Sri Lanka">
            <input
              value={tinInput}
              onChange={(e) => setTinInput(e.target.value)}
              className="field font-mono font-bold"
              placeholder="e.g. 102849501-7000"
              required
            />
          </Field>

          <Field label="VAT Registration Number" hint="Optional if VAT-exempt">
            <input
              value={vatInput}
              onChange={(e) => setVatInput(e.target.value)}
              className="field font-mono font-bold"
              placeholder="e.g. 102849501-7000-V"
            />
          </Field>
        </form>
      </Modal>

      {/* Printable IRD Document Portal */}
      {isPrintingSchedule && (
        <PrintPortal>
          <div className="p-8 text-xs text-slate-900 bg-white max-w-3xl mx-auto space-y-5">
            <div className="border-b-2 border-slate-900 pb-3 text-center space-y-1">
              <div className="text-[11px] uppercase tracking-wider font-bold text-slate-500">
                Department of Inland Revenue · Sri Lanka
              </div>
              <div className="text-xl font-extrabold text-slate-900 font-brand">
                STATEMENT OF ESTIMATED TAXABLE TURNOVER & INCOME (SET)
              </div>
              <div className="text-xs text-slate-600">
                Inland Revenue Act No. 24 of 2017 (as amended) · Official Tax Assessment Schedule
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 border-b border-slate-200 pb-3 text-xs">
              <div>
                <div className="text-slate-500">Taxpayer:</div>
                <div className="font-bold text-slate-900">{settings.businessName}</div>
                <div className="text-slate-600">D. S. Senanayake Veediya & Katugastota Road, Kandy, Sri Lanka</div>
              </div>
              <div className="text-right">
                <div>TIN: <strong className="font-mono">{settings.tinNumber || '102849501-7000'}</strong></div>
                <div>VAT: <strong className="font-mono">{settings.vatNumber || '102849501-7000-V'}</strong></div>
                <div>Period: <strong>{pLabel}</strong></div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-bold uppercase tracking-wider text-xs border-b border-slate-300 pb-1">
                Schedule A: Calculation of Assessable Trading Income ({declaredPct}% Basis)
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-200">
                  <tr className="py-2">
                    <td className="py-1.5">1. Total Declared Gross Revenue / Turnover</td>
                    <td className="py-1.5 text-right font-mono font-bold">{lkr(declaredRevenue)}</td>
                  </tr>
                  <tr className="py-2">
                    <td className="py-1.5">2. Less: Allowable Cost of Goods Sold</td>
                    <td className="py-1.5 text-right font-mono">({lkr(declaredCogs)})</td>
                  </tr>
                  <tr className="py-2 font-bold bg-slate-100">
                    <td className="py-1.5 px-1">3. Gross Assessable Trading Profit</td>
                    <td className="py-1.5 px-1 text-right font-mono">{lkr(declaredGrossProfit)}</td>
                  </tr>
                  <tr className="py-2">
                    <td className="py-1.5">4. Less: Allowable Operating Expenses</td>
                    <td className="py-1.5 text-right font-mono">({lkr(declaredExpenses)})</td>
                  </tr>
                  <tr className="py-2 font-extrabold bg-slate-200">
                    <td className="py-1.5 px-1">5. NET TAXABLE INCOME FROM TRADE</td>
                    <td className="py-1.5 px-1 text-right font-mono">{lkr(declaredNetProfit)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="space-y-2 pt-2">
              <div className="font-bold uppercase tracking-wider text-xs border-b border-slate-300 pb-1">
                Schedule B: Statutory Tax Liabilities Payable
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-200">
                  <tr className="py-2">
                    <td className="py-1.5">Social Security Contribution Levy (SSCL 2.5%)</td>
                    <td className="py-1.5 text-right font-mono font-bold">{lkr(declaredSscl)}</td>
                  </tr>
                  <tr className="py-2">
                    <td className="py-1.5">Income Tax Provision (30%)</td>
                    <td className="py-1.5 text-right font-mono font-bold">{lkr(declaredCit)}</td>
                  </tr>
                  <tr className="py-2 font-extrabold bg-slate-100 border-t-2 border-slate-900 text-sm">
                    <td className="py-2 px-1">TOTAL ESTIMATED TAX PAYABLE</td>
                    <td className="py-2 px-1 text-right font-mono">{lkr(declaredTotalTax)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="pt-8 border-t border-slate-300 space-y-6">
              <p className="text-[11px] text-slate-500 italic">
                I hereby declare that the particulars given in this Return and in the schedules hereto are true, complete and correct in accordance with the provisions of the Inland Revenue Act No. 24 of 2017 (as amended).
              </p>

              <div className="grid grid-cols-2 gap-12 pt-4 text-xs">
                <div>
                  <div className="border-b border-slate-400 pb-1 mb-1 font-bold">
                    {user?.name || 'Authorized Signatory'}
                  </div>
                  <div className="text-slate-500">Signature of Taxpayer / Managing Director</div>
                  <div className="text-slate-400 mt-1">Date: {new Date().toLocaleDateString('en-GB')}</div>
                </div>

                <div className="text-right">
                  <div className="border-b border-slate-400 pb-1 mb-1 font-bold">
                    Chartered Tax Agent / Auditor
                  </div>
                  <div className="text-slate-500">Official Seal & Practice Registration No.</div>
                  <div className="text-slate-400 mt-1">Inland Revenue Division · Kandy</div>
                </div>
              </div>
            </div>
          </div>
        </PrintPortal>
      )}
    </div>
  );
};
