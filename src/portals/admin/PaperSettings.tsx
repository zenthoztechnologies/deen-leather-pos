import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImageUp, Trash2 } from 'lucide-react';
import type { Letterhead, NumberRule, Outlet, SalesPaper } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { letterheadOf, viewOf } from '../../lib/documents';
import { smallImage } from '../../lib/images';
import { defaultRule, nextSeq, numberFormat, ruleOf, usedNumbers } from '../../lib/numbering';
import { PaperPreview, usePageRows } from '../../components/PaperPages';
import { useShopView } from './shared';
import { Button, Field, Panel, Segmented, useToast } from '../../components/ui';

const Picture: React.FC<{ label: string; value: string; size: [number, number]; onChange: (v: string) => void }> = ({ label, value, size, onChange }) => {
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  return (
    <Field as="div" label={label}>
      <div className="flex items-center gap-3">
        <div className="paper flex h-16 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-brand-100">
          {value ? <img src={value} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-slate-400">None</span>}
        </div>
        <div className="flex flex-col items-start gap-1">
          <Button size="sm" icon={ImageUp} onClick={() => input.current?.click()}>
            Upload
          </Button>
          {value && (
            <Button size="sm" variant="ghost" icon={Trash2} onClick={() => onChange('')}>
              Remove
            </Button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              onChange(await smallImage(file, ...size));
            } catch (err) {
              toast(err instanceof Error ? err.message : 'That file is not a picture', 'error');
            }
          }}
        />
      </div>
    </Field>
  );
};

const Preview: React.FC<{ outlet: Outlet }> = ({ outlet }) => {
  const { settings } = useStore();
  const [kind, setKind] = useState<SalesPaper['kind']>('invoice');
  const view = useMemo(() => {
    const now = new Date();
    const paper: SalesPaper = {
      id: 'sample',
      kind,
      number: numberFormat(ruleOf(outlet, kind)).format(ruleOf(outlet, kind).start),
      outletId: outlet.id,
      date: now.toISOString(),
      until: new Date(now.getTime() + 14 * 86_400_000).toISOString(),
      customerName: 'Customer name',
      customerPhone: '077 000 0000',
      lines: [
        { id: '1', name: 'Sample item', qty: 5, unit: 'meter', price: 1200 },
        { id: '2', name: 'Another item', qty: 2, unit: 'pcs', price: 850 },
      ],
      discount: 0,
      vat: 0,
      status: kind === 'invoice' ? 'unpaid' : 'open',
      slips: [],
      createdBy: '',
      createdAt: now.toISOString(),
    };
    return viewOf(paper, { orders: [], outlets: [outlet], products: [], settings });
  }, [outlet, settings, kind]);
  const { pages, ruler } = usePageRows(view);
  return (
    <div className="min-w-0 space-y-3">
      <Segmented
        size="sm"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'invoice', label: 'Invoice' },
          { value: 'quotation', label: 'Quotation' },
        ]}
      />
      <div className="rounded-2xl bg-slate-100/60 p-2 sm:p-3">
        <PaperPreview view={view} pages={pages} />
      </div>
      {ruler}
    </div>
  );
};

const useShop = () => {
  const { outlets } = useStore();
  const store = useShopView();
  const shops = outlets.filter((o) => !o.isWarehouse && (store === 'all' || o.id === store));
  const [id, setId] = useState(shops[0].id);
  const outlet = shops.find((o) => o.id === id) ?? shops[0];
  const picker = shops.length > 1 && <Segmented size="sm" value={outlet.id} onChange={setId} options={shops.map((o) => ({ value: o.id, label: o.shortName }))} />;
  return { outlet, picker };
};

export const LetterheadPanel: React.FC = () => {
  const { settings } = useStore();
  const { updateOutlet } = useActions();
  const toast = useToast();
  const { outlet, picker } = useShop();
  const [edits, setEdits] = useState<Letterhead>({});
  useEffect(() => setEdits({}), [outlet.id]);

  const draft = useMemo(() => ({ ...outlet, letterhead: { ...outlet.letterhead, ...edits } }), [outlet, edits]);
  const f = letterheadOf(draft, settings);
  const set = (k: keyof Letterhead, v: string) => setEdits((e) => ({ ...e, [k]: v }));
  const text = (k: keyof Letterhead, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <input value={f[k]} onChange={(e) => set(k, e.target.value)} className="field" />
    </Field>
  );
  const area = (k: keyof Letterhead, label: string, hint?: string) => (
    <Field label={label} hint={hint} className="sm:col-span-2">
      <textarea value={f[k]} onChange={(e) => set(k, e.target.value)} rows={2} className="field resize-none" />
    </Field>
  );

  return (
    <Panel title="Letterhead" subtitle="Used on the invoices, quotations and A4 bills of each shop" actions={picker} className="xl:col-span-2">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Picture label="Logo" value={f.logo} size={[600, 400]} onChange={(v) => set('logo', v)} />
            <Picture label="Signature" value={f.signature} size={[600, 240]} onChange={(v) => set('signature', v)} />
            {text('name', 'Name in the header')}
            {text('tagline', 'Line under the name')}
            {text('phone', 'Phone')}
            {text('email', 'Email')}
            {text('website', 'Website')}
            {text('regNo', 'Business reg. or VAT no.')}
            {area('address', 'Address')}
            {text('signedBy', 'Name under the signature')}
            <Field label="Colour">
              <input type="color" value={f.colour} onChange={(e) => set('colour', e.target.value)} className="field h-10 cursor-pointer p-1" />
            </Field>
            {area('footer', 'Footer')}
            {area('bank', 'Bank details', 'On invoices')}
            {area('invoiceTerms', 'Terms on invoices')}
            {area('quotationTerms', 'Terms on quotations')}
          </div>
          {Object.keys(edits).length > 0 && (
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEdits({})}>
                Undo
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  updateOutlet(draft);
                  setEdits({});
                  toast(`${outlet.shortName} letterhead saved`);
                }}
              >
                Save letterhead
              </Button>
            </div>
          )}
        </div>
        <Preview outlet={draft} />
      </div>
    </Panel>
  );
};

/* ---------- Numbers ---------- */

const Rule: React.FC<{ outlet: Outlet; kind: SalesPaper['kind']; label: string }> = ({ outlet, kind, label }) => {
  const { orders, papers, outlets } = useStore();
  const { updateOutlet } = useActions();
  const toast = useToast();
  const own = outlet.numbering?.[kind];
  const [custom, setCustom] = useState(!!own);
  const [f, setF] = useState({ prefix: '', start: '1', digits: '4' });
  useEffect(() => {
    const r = own ?? { prefix: kind === 'invoice' ? 'INV-' : 'QT-', start: 1, digits: 4 };
    setCustom(!!own);
    setF({ prefix: r.prefix, start: String(r.start), digits: String(r.digits) });
  }, [own, kind, outlet.id]);

  const start = Number(f.start);
  const rule: NumberRule = custom ? { prefix: f.prefix.trim(), start, digits: Number(f.digits) } : defaultRule(outlet, kind);
  const used = useMemo(() => usedNumbers({ orders, papers }, kind), [orders, papers, kind]);
  const valid = Number.isSafeInteger(rule.start) && rule.start >= 1 && rule.start < 1e9;
  const { prefix, format } = numberFormat(rule);
  const seq = valid ? nextSeq(rule, used) : 0;
  const clash = custom && outlets.some((o) => !o.isWarehouse && o.id !== outlet.id && numberFormat(ruleOf(o, kind)).prefix === prefix);
  const problem = !valid ? 'The start number must be 1 or more.' : clash ? 'The other shop already uses this beginning. Choose a different one, so no two papers get the same number.' : '';
  const dirty = JSON.stringify(custom ? rule : undefined) !== JSON.stringify(own);

  return (
    <div className="tile space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-slate-800">{label}</span>
        <Segmented
          size="sm"
          value={custom ? 'own' : 'system'}
          onChange={(v) => setCustom(v === 'own')}
          options={[
            { value: 'system', label: 'Automatic' },
            { value: 'own', label: 'My own' },
          ]}
        />
      </div>
      {custom && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_7rem_6rem]">
          <Field label="Begins with" className="col-span-2 sm:col-span-1">
            <input value={f.prefix} onChange={(e) => setF({ ...f, prefix: e.target.value.slice(0, 30) })} className="field" />
          </Field>
          <Field label="Start from">
            <input type="number" min="1" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} className="field" />
          </Field>
          <Field label="Digits">
            <select value={f.digits} onChange={(e) => setF({ ...f, digits: e.target.value })} className="field">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </Field>
        </div>
      )}
      {problem ? (
        <p className="text-sm text-rose-600">{problem}</p>
      ) : (
        <p className="text-sm text-slate-600">
          Next: <strong className="text-slate-900">{format(seq)}</strong>, then {format(seq + 1)}, {format(seq + 2)}
          {custom && seq > rule.start && <span className="block text-xs text-slate-500">Numbers up to {format(seq - 1)} are already used, so it carries on from there.</span>}
        </p>
      )}
      {dirty && (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="primary"
            disabled={!!problem}
            onClick={() => {
              updateOutlet({ ...outlet, numbering: { ...outlet.numbering, [kind]: custom ? rule : undefined } });
              toast(`${outlet.shortName} numbers saved`);
            }}
          >
            Save numbers
          </Button>
        </div>
      )}
    </div>
  );
};

export const NumbersPanel: React.FC = () => {
  const { outlet, picker } = useShop();
  return (
    <Panel title="Invoice Numbers" subtitle="Applies to new papers. Numbers already given stay as they are." actions={picker} className="xl:col-span-2">
      <div className="grid gap-3 lg:grid-cols-2">
        <Rule outlet={outlet} kind="invoice" label="Bills and invoices" />
        <Rule outlet={outlet} kind="quotation" label="Quotations" />
      </div>
      <p className="mt-3 text-xs text-slate-500">
        To put the date in a number, use {'{YYYY}'}, {'{YY}'}, {'{MM}'} or {'{DD}'}. For example, INV-{'{YYYY}'}- gives INV-{new Date().getFullYear()}-0001, and counting goes back to the start number each year.
      </p>
    </Panel>
  );
};
