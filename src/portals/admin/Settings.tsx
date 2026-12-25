import React, { useEffect, useState } from 'react';
import { Calculator, RotateCcw, Save, Store } from 'lucide-react';
import type { Outlet, Settings as SettingsType } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { Badge, Button, Field, Modal, PageHeader, Panel, Segmented, Toggle, useToast } from '../../components/ui';
import { AppearancePanel, PrinterPanel, ShortcutsPanel, SyncPanel } from '../../components/DeviceSettings';
import { adminPage } from './shared';
import { AccessPanel, StoragePanel } from './AccessPanel';
import { DEFAULT_CONVERSION_SETTINGS, convertToBaseUnit, type ConversionSettings } from '../../lib/conversions';
import { lkr } from '../../lib/format';

const OutletCard: React.FC<{ outlet: Outlet }> = ({ outlet }) => {
  const { updateOutlet } = useActions();
  const toast = useToast();
  const [f, setF] = useState(outlet);
  useEffect(() => setF(outlet), [outlet]);
  const dirty = JSON.stringify(f) !== JSON.stringify(outlet);
  const set = (k: keyof Outlet, v: string) => setF((s) => ({ ...s, [k]: v }));

  return (
    <div className="tile space-y-3 rounded-2xl p-4">
      <div className="flex items-center gap-2">
        <Store className="size-4 text-brand-500" />
        <span className="font-semibold text-slate-800">{outlet.shortName}</span>
        {outlet.isWarehouse ? (
          <Badge>Warehouse & Depot</Badge>
        ) : (
          <Badge tone="brand">Leather House</Badge>
        )}
      </div>
      <Field label="Name on receipts">
        <input value={f.name} onChange={(e) => set('name', e.target.value)} className="field" />
      </Field>
      <Field label="Address in Kandy">
        <input value={f.address} onChange={(e) => set('address', e.target.value)} className="field" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Phone">
          <input value={f.phone} onChange={(e) => set('phone', e.target.value)} className="field" />
        </Field>
        <Field label="VAT / Business Reg No.">
          <input value={f.vatRegNo} onChange={(e) => set('vatRegNo', e.target.value)} className="field" />
        </Field>
      </div>
      {dirty && (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setF(outlet)}>
            Undo
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              updateOutlet(f);
              toast(`${outlet.shortName} details saved`);
            }}
          >
            Save
          </Button>
        </div>
      )}
    </div>
  );
};

export const Settings: React.FC = () => {
  const { settings, outlets } = useStore();
  const { updateSettings, updateConversionSettings, resetData } = useActions();
  const toast = useToast();

  const [f, setF] = useState<SettingsType>(settings);
  const [conv, setConv] = useState<ConversionSettings>(settings.conversions || DEFAULT_CONVERSION_SETTINGS);
  const [resetOpen, setResetOpen] = useState(false);

  // Live Conversion Test Sandbox
  const [testUnit, setTestUnit] = useState<string>('feet_inches');
  const [testQty, setTestQty] = useState('4');
  const [testInches, setTestInches] = useState('4');
  const [testPricePerM, setTestPricePerM] = useState('1850');

  useEffect(() => {
    setF(settings);
    if (settings.conversions) setConv(settings.conversions);
  }, [settings]);

  const dirty =
    JSON.stringify(f) !== JSON.stringify(settings) ||
    JSON.stringify(conv) !== JSON.stringify(settings.conversions);

  const set = <K extends keyof SettingsType>(k: K, v: SettingsType[K]) => setF((s) => ({ ...s, [k]: v }));
  const setConvVal = <K extends keyof ConversionSettings>(k: K, v: ConversionSettings[K]) =>
    setConv((c) => ({ ...c, [k]: v }));

  const retail = outlets.filter((o) => !o.isWarehouse);

  const save = () => {
    updateSettings({ ...f, conversions: conv });
    updateConversionSettings(conv);
    toast('Settings & conversion rates saved');
  };

  // Run live test calculation
  const testNumQty = parseFloat(testQty) || 0;
  const testNumInches = parseFloat(testInches) || 0;
  const testRate = parseFloat(testPricePerM) || 0;
  const testResult = convertToBaseUnit(testNumQty, testUnit, testNumInches, 'meter', conv);
  const testCalculatedTotal = Math.round(testResult.baseQty * testRate * 100) / 100;

  return (
    <div className={adminPage}>
      <PageHeader
        title="Settings & Unit Conversions"
        subtitle="Manage shop details, Kandy stores, and automatic measurement conversion factors."
        actions={
          dirty && (
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setF(settings);
                  setConv(settings.conversions || DEFAULT_CONVERSION_SETTINGS);
                }}
              >
                Discard
              </Button>
              <Button variant="primary" icon={Save} onClick={save}>
                Save Changes
              </Button>
            </div>
          )
        }
      />

      <div className="grid gap-4 xl:grid-cols-2">
        {/* Core Unit Conversion Settings */}
        <Panel
          title="Measurement & Unit Conversion Engine"
          subtitle="Configure how the POS auto-converts customer requests (feet, yards, inches) into base pricing units."
          className="xl:col-span-2"
        >
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="1 Meter = (Feet)" hint="Default: 3.28084 ft">
                <input
                  type="number"
                  step="any"
                  value={conv.meterToFeet}
                  onChange={(e) => setConvVal('meterToFeet', parseFloat(e.target.value) || 3.28084)}
                  className="field font-bold text-slate-800"
                />
              </Field>

              <Field label="1 Meter = (Yards)" hint="Default: 1.09361 yd (1 yd = 0.9144 m)">
                <input
                  type="number"
                  step="any"
                  value={conv.meterToYards}
                  onChange={(e) => setConvVal('meterToYards', parseFloat(e.target.value) || 1.09361)}
                  className="field font-bold text-slate-800"
                />
              </Field>

              <Field label="1 Foot = (Inches)" hint="Default: 12 inches">
                <input
                  type="number"
                  step="any"
                  value={conv.footToInches}
                  onChange={(e) => setConvVal('footToInches', parseFloat(e.target.value) || 12)}
                  className="field font-bold text-slate-800"
                />
              </Field>

              <Field label="1 Meter = (Inches)" hint="Default: 39.3701 inches">
                <input
                  type="number"
                  step="any"
                  value={conv.meterToInches}
                  onChange={(e) => setConvVal('meterToInches', parseFloat(e.target.value) || 39.3701)}
                  className="field font-bold text-slate-800"
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-brand-100/70 pt-3">
              <div className="w-full sm:w-auto sm:max-w-md sm:flex-1">
                <Toggle
                  checked={conv.useStandardRounding}
                  onChange={(v) => setConvVal('useStandardRounding', v)}
                  label="Rounding & Precision"
                  description="Round cut lengths to 2 decimal places for clean, easy counter receipts"
                />
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setConv(DEFAULT_CONVERSION_SETTINGS)}
                >
                  Reset to Standard Factors
                </Button>
              </div>
            </div>

            {/* Interactive Live Conversion Test Sandbox */}
            <div className="rounded-2xl bg-gradient-to-br from-amber-500/10 via-orange-500/5 to-brand-500/10 p-4 ring-1 ring-brand-200">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm mb-3">
                <Calculator className="size-4 text-brand-600" />
                <span>Live Conversion Test Sandbox (Test billing before saving)</span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label="Test Unit" className="col-span-2 sm:col-span-1">
                  <select
                    value={testUnit}
                    onChange={(e) => setTestUnit(e.target.value)}
                    className="field h-10"
                  >
                    <option value="feet_inches">Feet + Inches (e.g. 4 ft 4 in)</option>
                    <option value="foot">Feet (e.g. 3 ft)</option>
                    <option value="yard">Yards (e.g. 8 yd)</option>
                    <option value="meter">Meters (e.g. 2 m)</option>
                  </select>
                </Field>

                {testUnit === 'feet_inches' ? (
                  <>
                    <Field label="Feet">
                      <input
                        type="number"
                        value={testQty}
                        onChange={(e) => setTestQty(e.target.value)}
                        className="field h-10 font-bold"
                      />
                    </Field>
                    <Field label="Inches">
                      <input
                        type="number"
                        value={testInches}
                        onChange={(e) => setTestInches(e.target.value)}
                        className="field h-10 font-bold"
                      />
                    </Field>
                  </>
                ) : (
                  <Field label="Quantity" className="sm:col-span-2">
                    <input
                      type="number"
                      step="any"
                      value={testQty}
                      onChange={(e) => setTestQty(e.target.value)}
                      className="field h-10 font-bold"
                    />
                  </Field>
                )}

                <Field label="Rate (LKR/meter)">
                  <input
                    type="number"
                    value={testPricePerM}
                    onChange={(e) => setTestPricePerM(e.target.value)}
                    className="field h-10 font-bold"
                  />
                </Field>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/90 p-3 text-xs ring-1 ring-brand-100">
                <div>
                  <span className="text-slate-500">Customer asks: </span>
                  <strong className="text-slate-900 font-bold">{testResult.displayQtyString}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Auto-converted to meters: </span>
                  <strong className="text-brand-700 font-bold">{testResult.baseQty} meters</strong>
                </div>
                <div>
                  <span className="text-slate-500">Bill Total: </span>
                  <strong className="text-base text-slate-900 font-bold">{lkr(testCalculatedTotal)}</strong>
                </div>
              </div>
            </div>
          </div>
        </Panel>

        {/* Shop details */}
        <Panel title="Shop & Receipts">
          <div className="space-y-4">
            <Field label="Business Name">
              <input
                value={f.businessName}
                onChange={(e) => set('businessName', e.target.value)}
                className="field font-bold text-slate-900"
              />
            </Field>

            <Field label="Tagline / Subtitle">
              <input
                value={f.tagline}
                onChange={(e) => set('tagline', e.target.value)}
                className="field"
              />
            </Field>

            <Field label="Receipt Footer Note">
              <textarea
                rows={2}
                value={f.receiptFooter}
                onChange={(e) => set('receiptFooter', e.target.value)}
                className="field resize-none"
              />
            </Field>

            <Toggle
              checked={f.hideProductNamesOnBill ?? false}
              onChange={(v) => set('hideProductNamesOnBill', v)}
              label="Print SKU codes instead of material names"
              description="Receipts open in SKU-only mode; it can still be switched per bill"
            />
          </div>
        </Panel>

        {/* Till & Selling */}
        <Panel title="Till & Selling Rules">
          <div className="space-y-4">
            <Field as="div" label="Maximum Cashier Discount">
              <Segmented
                size="sm"
                value={String(f.maxCashierDiscount)}
                onChange={(v) => set('maxCashierDiscount', Number(v))}
                options={['0', '5', '10', '15', '20', '30'].map((v) => ({
                  value: v,
                  label: v === '0' ? 'None' : `${v}%`,
                }))}
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Default Reorder Level" hint="For products without their own">
                <input
                  type="number"
                  value={f.lowStockLevel}
                  onChange={(e) => set('lowStockLevel', Math.max(0, parseInt(e.target.value) || 0))}
                  className="field"
                />
              </Field>
              <Field label="Loyalty Points per LKR 100">
                <input
                  type="number"
                  value={f.pointsPer100}
                  onChange={(e) => set('pointsPer100', Math.max(0, parseInt(e.target.value) || 0))}
                  className="field"
                />
              </Field>
            </div>
          </div>
        </Panel>

        <PrinterPanel receipt={f} onReceiptChange={(patch) => setF((s) => ({ ...s, ...patch }))} />

        <div className="space-y-4">
          <AccessPanel />
          <SyncPanel />
          <StoragePanel />
          <AppearancePanel />
          <ShortcutsPanel />
        </div>

        {/* Tax & Super Owner Dual-Ledger Settings */}
        <Panel title="Tax & Super Owner Dual-Ledger Settings" subtitle="Configure profit declaration percentage and Super Owner access PIN">
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Super Owner PIN" hint="Master PIN to unlock 100% real values (Default: 9999)">
                <input
                  type="text"
                  maxLength={8}
                  value={f.superOwnerPin ?? '9999'}
                  onChange={(e) => set('superOwnerPin', e.target.value)}
                  className="field font-mono font-bold tracking-widest text-base"
                  placeholder="9999"
                />
              </Field>

              <Field label="Default Profit Declaration Basis" hint="Percentage shown on standard Owner/Tax portal (10-100%)">
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={10}
                    max={100}
                    step={5}
                    value={f.taxReportingPercentage ?? 50}
                    onChange={(e) => set('taxReportingPercentage', Math.min(100, Math.max(10, parseInt(e.target.value) || 50)))}
                    className="field font-bold text-base"
                  />
                  <span className="text-sm font-bold text-slate-500">%</span>
                </div>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Inland Revenue TIN Number" hint="Sri Lanka Taxpayer Identification Number">
                <input
                  value={f.tinNumber ?? '102849501-7000'}
                  onChange={(e) => set('tinNumber', e.target.value)}
                  className="field font-mono font-semibold"
                  placeholder="102849501-7000"
                />
              </Field>

              <Field label="VAT Registration Number" hint="Optional if VAT-exempt">
                <input
                  value={f.vatNumber ?? '102849501-7000-V'}
                  onChange={(e) => set('vatNumber', e.target.value)}
                  className="field font-mono font-semibold"
                  placeholder="102849501-7000-V"
                />
              </Field>
            </div>
          </div>
        </Panel>

        {/* Outlets in Kandy */}
        <Panel title="Stores" subtitle="Both stores located in Kandy with central depot" className="xl:col-span-2">
          <div className="grid gap-3 lg:grid-cols-3">
            {outlets.map((o) => (
              <OutletCard key={o.id} outlet={o} />
            ))}
          </div>
        </Panel>

        {/* Data Reset */}
        <Panel title="Start Again" subtitle="Clear all sales and records and go back to the starting product list.">
          <Button icon={RotateCcw} onClick={() => setResetOpen(true)} className="text-rose-600">
            Reset all data
          </Button>
        </Panel>
      </div>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset all data?"
        icon={RotateCcw}
        width="max-w-sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                resetData();
                setResetOpen(false);
                toast('All data was reset');
              }}
            >
              Reset Database
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          This deletes every sale, customer, supplier, purchase and shift on all devices, and puts back the starting product list with no stock. It cannot be
          undone here.
        </p>
      </Modal>
    </div>
  );
};
