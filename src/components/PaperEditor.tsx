import React, { useMemo, useState } from 'react';
import { FilePlus2, Pencil, Plus, Search, Trash2, UserRound } from 'lucide-react';
import type { PaperLine, SalesPaper } from '../types/pos';
import { useAuth } from '../context/AuthContext';
import { useActions, useStore } from '../context/StoreContext';
import { toCartLine } from '../lib/documents';
import { lkr, num } from '../lib/format';
import { nextSeq, numberFormat, ruleOf, usedNumbers } from '../lib/numbering';
import { unitShort } from '../lib/conversions';
import { cartTotals } from '../lib/totals';
import { CustomerPicker } from '../portals/cashier/CustomerPicker';
import { Button, Field, IconButton, Modal, Segmented, Toggle, useToast } from './ui';

const UNITS = ['pcs', 'meter', 'yard', 'foot', 'sq.ft', 'sheet', 'roll', 'pkt', 'set', 'can', 'dozen', 'bundle'];
const day = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fromDay = (s: string) => new Date(`${s}T12:00:00`).toISOString();
const newId = () => Math.random().toString(36).slice(2, 10);
const toNum = (s: string) => Math.max(0, Number(s) || 0);

type Row = Omit<PaperLine, 'qty' | 'price'> & { qty: string; price: string };
export type PaperDraft = Partial<SalesPaper> & { kind: SalesPaper['kind'] };

export const PaperEditor: React.FC<{
  draft: PaperDraft;
  outletId: string;
  canChangeShop: boolean;
  onClose: () => void;
  onSaved: (p: SalesPaper) => void;
}> = ({ draft, outletId, canChangeShop, onClose, onSaved }) => {
  const { outlets, products, customers, orders, papers } = useStore();
  const { savePaper, checkout } = useActions();
  const { user } = useAuth();
  const toast = useToast();
  const editing = !!draft.id;
  const invoice = draft.kind === 'invoice';
  const linked = !!draft.orderId;
  const word = invoice ? 'invoice' : 'quotation';

  const [shop, setShop] = useState(draft.outletId ?? outletId);
  const [customerId, setCustomerId] = useState(draft.customerId);
  const [who, setWho] = useState({
    name: draft.customerName ?? '',
    phone: draft.customerPhone ?? '',
    email: draft.customerEmail ?? '',
    address: draft.customerAddress ?? '',
  });
  const [date, setDate] = useState(day(draft.date ?? new Date().toISOString()));
  const [until, setUntil] = useState(day(draft.until ?? (editing ? undefined : new Date(Date.now() + 14 * 86_400_000).toISOString())));
  const [rows, setRows] = useState<Row[]>((draft.lines ?? []).map((l) => ({ ...l, qty: String(l.qty), price: String(l.price) })));
  const [discount, setDiscount] = useState(draft.discount ? String(draft.discount) : '');
  const [vat, setVat] = useState(draft.vat ? String(draft.vat) : '');
  const [note, setNote] = useState(draft.note ?? '');
  const [asSale, setAsSale] = useState(true);
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');

  const outlet = outlets.find((o) => o.id === shop) ?? outlets[0];
  const lines: PaperLine[] = rows.map((r) => ({ ...r, name: r.name.trim(), qty: toNum(r.qty), price: toNum(r.price) }));
  const cart = lines.map((l) => toCartLine(l, products, toNum(vat)));
  const totals = cartTotals(cart, { cartDiscountAmount: toNum(discount) });
  const sale = invoice && !editing && asSale;

  const short = useMemo(() => {
    if (!sale) return [];
    const need = new Map<string, number>();
    for (const r of rows) if (r.productId) need.set(r.productId, (need.get(r.productId) ?? 0) + toNum(r.qty));
    return products.filter((p) => (need.get(p.id) ?? 0) > (p.stock[shop] ?? 0));
  }, [sale, rows, products, shop]);

  const found = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return products.filter((p) => words.every((w) => `${p.name} ${p.brand} ${p.colour ?? ''} ${p.barcode}`.toLowerCase().includes(w))).slice(0, 8);
  }, [q, products]);

  const nextNumber = useMemo(() => {
    const rule = ruleOf(outlet, draft.kind);
    return numberFormat(rule).format(nextSeq(rule, usedNumbers({ orders, papers }, draft.kind)));
  }, [outlet, draft.kind, orders, papers]);

  const problem = !date
    ? 'Choose a date'
    : linked
      ? ''
      : !lines.length
        ? 'Add at least one item'
        : lines.some((l) => !l.name || l.qty <= 0)
          ? 'Every item needs a name and a quantity'
          : short.length
            ? `Not enough stock at ${outlet.shortName}: ${short.map((p) => `${p.name} (${num(p.stock[shop] ?? 0)} ${unitShort(p.baseUnit)} left)`).join(', ')}. Add stock, or turn off "Record as a sale".`
            : '';

  const setRow = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const save = () => {
    if (problem) return;
    const customer = customers.find((c) => c.id === customerId);
    const text = (s: string) => s.trim() || undefined;
    const details = {
      kind: draft.kind,
      outletId: shop,
      date: draft.date && day(draft.date) === date ? draft.date : fromDay(date),
      until: until ? fromDay(until) : undefined,
      customerId,
      customerName: who.name.trim(),
      customerPhone: text(who.phone),
      customerEmail: text(who.email),
      customerAddress: text(who.address),
      lines,
      discount: toNum(discount),
      vat: toNum(vat),
      note: text(note),
    };
    let order;
    if (sale)
      order = checkout({
        lines: cart,
        outletId: shop,
        customer,
        customerName: text(who.name),
        customerPhone: text(who.phone),
        method: 'cash',
        status: 'pending',
        paid: { cash: 0, card: 0, credit: 0 },
        tendered: 0,
        customDiscount: toNum(discount) || undefined,
        note: text(note),
        cashierName: user?.name ?? 'Admin',
      });
    const saved = savePaper({
      status: invoice ? 'unpaid' : 'open',
      slips: [],
      createdBy: user?.name ?? '',
      ...draft,
      ...details,
      ...(order && { orderId: order.id, number: order.invoiceNo }),
    });
    toast(`${invoice ? 'Invoice' : 'Quotation'} ${saved.number} saved`);
    onSaved(saved);
  };

  return (
    <Modal
      open
      onClose={onClose}
      width="max-w-3xl"
      icon={editing ? Pencil : FilePlus2}
      title={editing ? `Edit ${word} ${draft.number}` : `New ${word}`}
      subtitle={editing ? undefined : `Next number: ${nextNumber}`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 text-xs font-medium text-rose-600">{problem}</div>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="primary" disabled={!!problem} onClick={save}>
            Save {word}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          {canChangeShop && !editing && (
            <Field as="div" label="Shop" className="sm:col-span-2">
              <Segmented size="sm" value={shop} onChange={setShop} options={outlets.filter((o) => !o.isWarehouse).map((o) => ({ value: o.id, label: o.shortName }))} />
            </Field>
          )}
          <Field label="Customer name">
            <input
              value={who.name}
              onChange={(e) => {
                setWho({ ...who, name: e.target.value });
                setCustomerId(undefined);
              }}
              className="field"
              placeholder="Name or company"
            />
          </Field>
          <Field as="div" label="Saved customers">
            <Button icon={UserRound} className="w-full" onClick={() => setPicking(true)}>
              {customerId ? 'Change customer' : 'Choose a customer'}
            </Button>
          </Field>
          <Field label="Phone">
            <input value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} inputMode="tel" className="field" />
          </Field>
          <Field label="Email">
            <input value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} type="email" className="field" />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <textarea value={who.address} onChange={(e) => setWho({ ...who, address: e.target.value })} rows={2} className="field resize-none" />
          </Field>
          <Field label="Date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field" />
          </Field>
          <Field label={invoice ? 'Pay by' : 'Valid until'}>
            <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="field" />
          </Field>
        </div>

        {linked ? (
          <p className="rounded-2xl bg-slate-100/70 p-3 text-sm text-slate-600">The items and payment come from the bill. Change them in Bill History.</p>
        ) : (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-5 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a product to add" className="field pl-10" />
              {found.length > 0 && (
                <div className="mt-1 max-h-60 overflow-y-auto rounded-2xl border border-brand-100 bg-white p-1">
                  {found.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        setRows((rs) => [...rs, { id: newId(), productId: p.id, name: p.name, qty: '1', unit: p.baseUnit, price: String(p.price) }]);
                        setQ('');
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-brand-50"
                    >
                      <span className="min-w-0 truncate font-medium text-slate-800">{p.name}</span>
                      <span className="shrink-0 text-xs text-slate-500">
                        {lkr(p.price)} · {num(p.stock[shop] ?? 0)} {unitShort(p.baseUnit)} in stock
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {rows.map((r) => (
              <div key={r.id} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2 rounded-2xl bg-white/60 p-3 sm:grid-cols-[1fr_5rem_6.5rem_7rem_7rem_auto]">
                <Field label="Item" className="col-span-4 sm:col-span-1">
                  <input value={r.name} onChange={(e) => setRow(r.id, { name: e.target.value })} className="field" />
                </Field>
                <Field label="Quantity">
                  <input type="number" min="0" step="any" value={r.qty} onChange={(e) => setRow(r.id, { qty: e.target.value })} className="field" />
                </Field>
                <Field label="Unit">
                  {r.productId ? (
                    <div className="field flex items-center bg-slate-50 text-slate-600">{unitShort(r.unit)}</div>
                  ) : (
                    <select value={r.unit} onChange={(e) => setRow(r.id, { unit: e.target.value })} className="field">
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {unitShort(u)}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Rate (LKR)">
                  <input type="number" min="0" step="any" value={r.price} onChange={(e) => setRow(r.id, { price: e.target.value })} className="field" />
                </Field>
                <div className="hidden h-10 items-center justify-end text-sm font-semibold text-slate-800 tabular-nums sm:flex">{lkr(toNum(r.qty) * toNum(r.price)).replace('LKR ', '')}</div>
                <IconButton icon={Trash2} label={`Remove ${r.name || 'item'}`} tone="danger" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} />
              </div>
            ))}
            <Button size="sm" icon={Plus} onClick={() => setRows((rs) => [...rs, { id: newId(), name: '', qty: '1', unit: 'pcs', price: '' }])}>
              Add an item that is not in the product list
            </Button>

            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1.2fr]">
              <Field label="Discount (LKR)">
                <input type="number" min="0" step="any" value={discount} onChange={(e) => setDiscount(e.target.value)} className="field" />
              </Field>
              <Field label="VAT %">
                <input type="number" min="0" max="100" step="any" value={vat} onChange={(e) => setVat(e.target.value)} className="field" />
              </Field>
              <div className="flex items-end justify-between gap-2 pb-1.5 sm:justify-end">
                <span className="text-sm text-slate-500">Total</span>
                <span className="text-xl font-bold text-slate-900 tabular-nums">{lkr(totals.total)}</span>
              </div>
            </div>
          </div>
        )}

        <Field label="Note on the paper">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="field resize-none" />
        </Field>

        {invoice && !editing && (
          <Toggle
            checked={asSale}
            onChange={setAsSale}
            label="Record as a sale"
            description="Takes the items from stock and adds them to Unpaid Bills, so the sale counts in reports and tax. Turn off only if this sale is already recorded."
          />
        )}
      </div>

      <CustomerPicker
        open={picking}
        onClose={() => setPicking(false)}
        onPick={(c) => {
          setCustomerId(c?.id);
          if (c) setWho({ name: c.companyName || c.name, phone: c.phone, email: c.email ?? '', address: c.address ?? '' });
        }}
      />
    </Modal>
  );
};
