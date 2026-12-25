import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calculator,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  FileSpreadsheet,
  HelpCircle,
  Landmark,
  Percent,
  Printer,
  Receipt,
  Scale,
  ShieldAlert,
  Sliders,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useActions, useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { date, dateTime, lkr, lkrCompact, lkrWhole } from '../../lib/format';
import { Badge, Button, Field, Modal, PageHeader, Panel, PrintPortal, Segmented, useToast } from '../../components/ui';
import { adminPage, downloadCsv, PERIODS, type Period, periodStart, useShopView } from './shared';

export const TaxPortal: React.FC = () => {
  const store = useShopView();
  const { orders, expenses = [], outlets, settings } = useStore();
  const { updateSettings } = useActions();
  const { user } = useAuth();
  const toast = useToast();

  const [period, setPeriod] = useState<Period>('30d');
  const [tinInput, setTinInput] = useState(settings.tinNumber ?? '102849501-7000');
  const [vatInput, setVatInput] = useState(settings.vatNumber ?? '102849501-7000-V');
  const [tinModalOpen, setTinModalOpen] = useState(false);
  const [isPrintingSchedule, setIsPrintingSchedule] = useState(false);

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
      return matchPeriod && matchStore;
    });
  }, [expenses, fromTime, store]);

  // Sales are counted before VAT. Unpaid bills count too, as in Accounts and Monthly Reports.
  const revenue = useMemo(() => Math.round(filteredOrders.reduce((sum, o) => sum + o.total - o.tax, 0)), [filteredOrders]);
  const cogs = useMemo(() => {
    return Math.round(filteredOrders.reduce((sum, o) => {
      const orderCost = o.lines.reduce((lSum, l) => lSum + l.qty * l.costPrice, 0);
      return sum + orderCost;
    }, 0));
  }, [filteredOrders]);
  const grossProfit = revenue - cogs;
  const operatingExpenses = useMemo(() => Math.round(filteredExpenses.reduce((sum, e) => sum + e.amount, 0)), [filteredExpenses]);
  const netProfit = grossProfit - operatingExpenses;

  // Sri Lanka Tax rates
  const SSCL_RATE = 0.025; // 2.5% Social Security Contribution Levy
  const CIT_RATE = 0.30; // 30% Corporate / Trading Business Income Tax

  const sscl = Math.round(revenue * SSCL_RATE);
  const incomeTax = Math.max(0, Math.round(netProfit * CIT_RATE));
  const totalTax = sscl + incomeTax;

  const handleSaveTaxIds = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings({ tinNumber: tinInput.trim(), vatNumber: vatInput.trim() });
    setTinModalOpen(false);
    toast('TIN and VAT numbers updated');
  };

  const handleExportTaxCsv = () => {
    const pLabel = PERIODS.find((p) => p.value === period)?.label || period;
    const storeLabel = store === 'all' ? 'All Stores (Consolidated)' : outlets.find((o) => o.id === store)?.shortName || store;

    downloadCsv(`inland-revenue-tax-schedule-${period}.csv`, [
      ['INLAND REVENUE DEPARTMENT - SRI LANKA (RAMIS COMPLIANT TAX SCHEDULE)'],
      ['Business Name', settings.businessName],
      ['TIN Number', settings.tinNumber || '102849501-7000'],
      ['VAT Number', settings.vatNumber || '102849501-7000-V'],
      ['Assessment Period', pLabel],
      ['Location / Branch', storeLabel],
      ['Generated On', new Date().toLocaleString()],
      [],
      ['1. DECLARED TRADING ACCOUNT FOR TAX ASSESSMENT'],
      ['Declared Gross Sales Turnover (LKR)', String(revenue)],
      ['Allowable Cost of Goods Sold (COGS) (LKR)', String(cogs)],
      ['Declared Gross Trading Profit (LKR)', String(grossProfit)],
      ['Allowable Operating Expenses (LKR)', String(operatingExpenses)],
      ['Declared Taxable Net Trading Income (LKR)', String(netProfit)],
      [],
      ['2. TAX LIABILITY COMPUTATION (SRI LANKA INLAND REVENUE ACT)'],
      ['Social Security Contribution Levy (SSCL 2.5%) (LKR)', String(sscl)],
      ['Corporate / Business Income Tax (30%) (LKR)', String(incomeTax)],
      ['TOTAL ESTIMATED TAX PAYABLE (LKR)', String(totalTax)],
      [],
    ]);
  };

  const pLabel = PERIODS.find((p) => p.value === period)?.label || period;
  const storeLabel = store === 'all' ? 'All Branches (Consolidated)' : outlets.find((o) => o.id === store)?.shortName || store;

  return (
    <div className={adminPage}>
      {/* Top Header */}
      <PageHeader
        title="Tax & Inland Revenue Portal"
        subtitle="Inland Revenue Department (IRD Sri Lanka / RAMIS) summary, from your recorded sales and expenses."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" icon={Landmark} onClick={() => setTinModalOpen(true)}>
              TIN / VAT numbers
            </Button>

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

      {/* Filters: Period & Store */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented size="sm" value={period} onChange={setPeriod} options={PERIODS} />
      </div>

      {/* Primary Financial & Tax Cards */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {/* Declared Turnover */}
        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-brand-50/70 to-white">
          <span className="text-xs font-semibold text-slate-500 block">Declared Turnover</span>
          <span className="mt-1 text-2xl font-bold text-slate-900 block tabular-nums">
            {lkr(revenue)}
          </span>
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Excl. VAT</span>
          </div>
        </div>

        {/* Declared COGS */}
        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-amber-50/40 to-white">
          <span className="text-xs font-semibold text-slate-500 block">Allowable Materials Cost</span>
          <span className="mt-1 text-2xl font-bold text-slate-800 block tabular-nums">
            {lkr(cogs)}
          </span>
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">COGS deduction</span>
          </div>
        </div>

        {/* Declared Taxable Profit */}
        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-emerald-50/40 to-white">
          <span className="text-xs font-semibold text-emerald-700 block">Declared Taxable Income</span>
          <span className="mt-1 text-2xl font-bold text-emerald-800 block tabular-nums">
            {lkr(netProfit)}
          </span>
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-emerald-600 font-semibold">After expenses</span>
          </div>
        </div>

        {/* SSCL 2.5% Levy */}
        <div className="tile rounded-2xl p-4 bg-gradient-to-br from-purple-50/40 to-white">
          <span className="text-xs font-semibold text-purple-700 block">SSCL Levy (2.5%)</span>
          <span className="mt-1 text-2xl font-bold text-purple-800 block tabular-nums">
            {lkr(sscl)}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            On {lkrCompact(revenue)}
          </span>
        </div>

        {/* Total Estimated Tax */}
        <div className="tile col-span-2 sm:col-span-1 rounded-2xl p-4 bg-gradient-to-br from-rose-600 to-amber-700 text-white shadow-md shadow-rose-900/10">
          <span className="text-xs font-semibold text-rose-100 block">Total Tax Liability</span>
          <span className="mt-1 text-2xl font-bold block tabular-nums">
            {lkr(totalTax)}
          </span>
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-rose-200">SSCL + 30% Income Tax</span>
          </div>
        </div>
      </div>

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
          <Badge tone="brand">Estimate</Badge>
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
                <div className="text-slate-600 mt-0.5">Shops: {outlets.filter((o) => !o.isWarehouse).map((o) => o.shortName).join(' & ')}</div>
              </div>
              <div className="text-right">
                <div><span className="text-slate-500">Taxpayer Identification (TIN):</span> <strong className="font-mono">{settings.tinNumber || '102849501-7000'}</strong></div>
                <div><span className="text-slate-500">Assessment Period:</span> <strong>{pLabel} ({storeLabel})</strong></div>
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
                    <td className="py-1.5 text-right font-mono font-bold">{lkr(revenue)}</td>
                  </tr>
                  <tr className="py-1.5">
                    <td className="py-1.5 text-slate-700">2. Less: Allowable Cost of Goods Sold (Invoiced Materials)</td>
                    <td className="py-1.5 text-right font-mono text-slate-800">({lkr(cogs)})</td>
                  </tr>
                  <tr className="py-1.5 font-bold bg-slate-50">
                    <td className="py-1.5 px-1 text-slate-900">3. Gross Assessable Trading Profit</td>
                    <td className="py-1.5 px-1 text-right font-mono text-slate-900">{lkr(grossProfit)}</td>
                  </tr>
                  <tr className="py-1.5">
                    <td className="py-1.5 text-slate-700">4. Less: Allowable Operating Expenses (Salaries, Rent, Utilities)</td>
                    <td className="py-1.5 text-right font-mono text-slate-800">({lkr(operatingExpenses)})</td>
                  </tr>
                  <tr className="py-1.5 font-extrabold bg-emerald-50/60 border-t border-slate-300">
                    <td className="py-1.5 px-1 text-emerald-950">5. NET TAXABLE INCOME FROM TRADE</td>
                    <td className="py-1.5 px-1 text-right font-mono text-emerald-950">{lkr(netProfit)}</td>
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
                    <td className="py-1.5 text-right font-mono font-bold text-slate-900">{lkr(sscl)}</td>
                  </tr>
                  <tr className="py-1.5">
                    <td className="py-1.5 text-slate-700">Income Tax Provision (Estimated standard 30% trading rate)</td>
                    <td className="py-1.5 text-right font-mono font-bold text-slate-900">{lkr(incomeTax)}</td>
                  </tr>
                  <tr className="py-2 font-extrabold bg-slate-100 border-t-2 border-slate-900 text-sm">
                    <td className="py-2 px-1 text-slate-900">TOTAL ESTIMATED TAX PAYABLE</td>
                    <td className="py-2 px-1 text-right font-mono text-slate-900">{lkr(totalTax)}</td>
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
                {outlets.filter((o) => !o.isWarehouse && (store === 'all' || o.id === store)).map((o) => (
                  <div key={o.id} className="text-slate-600">{o.shortName}: {o.address}</div>
                ))}
              </div>
              <div className="text-right">
                <div>TIN: <strong className="font-mono">{settings.tinNumber || '102849501-7000'}</strong></div>
                <div>VAT: <strong className="font-mono">{settings.vatNumber || '102849501-7000-V'}</strong></div>
                <div>Period: <strong>{pLabel}</strong></div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-bold uppercase tracking-wider text-xs border-b border-slate-300 pb-1">
                Schedule A: Calculation of Assessable Trading Income
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-200">
                  <tr className="py-2">
                    <td className="py-1.5">1. Total Declared Gross Revenue / Turnover</td>
                    <td className="py-1.5 text-right font-mono font-bold">{lkr(revenue)}</td>
                  </tr>
                  <tr className="py-2">
                    <td className="py-1.5">2. Less: Allowable Cost of Goods Sold</td>
                    <td className="py-1.5 text-right font-mono">({lkr(cogs)})</td>
                  </tr>
                  <tr className="py-2 font-bold bg-slate-100">
                    <td className="py-1.5 px-1">3. Gross Assessable Trading Profit</td>
                    <td className="py-1.5 px-1 text-right font-mono">{lkr(grossProfit)}</td>
                  </tr>
                  <tr className="py-2">
                    <td className="py-1.5">4. Less: Allowable Operating Expenses</td>
                    <td className="py-1.5 text-right font-mono">({lkr(operatingExpenses)})</td>
                  </tr>
                  <tr className="py-2 font-extrabold bg-slate-200">
                    <td className="py-1.5 px-1">5. NET TAXABLE INCOME FROM TRADE</td>
                    <td className="py-1.5 px-1 text-right font-mono">{lkr(netProfit)}</td>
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
                    <td className="py-1.5 text-right font-mono font-bold">{lkr(sscl)}</td>
                  </tr>
                  <tr className="py-2">
                    <td className="py-1.5">Income Tax Provision (30%)</td>
                    <td className="py-1.5 text-right font-mono font-bold">{lkr(incomeTax)}</td>
                  </tr>
                  <tr className="py-2 font-extrabold bg-slate-100 border-t-2 border-slate-900 text-sm">
                    <td className="py-2 px-1">TOTAL ESTIMATED TAX PAYABLE</td>
                    <td className="py-2 px-1 text-right font-mono">{lkr(totalTax)}</td>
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
