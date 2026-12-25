import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  ClipboardList,
  PackageCheck,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  Search,
  Send,
  Share2,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { GoodsReceipt, MeasurementUnit, Outlet, Product, PurchaseOrder, Supplier } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { date, lkr, lkrWhole, num } from '../../lib/format';
import { unitLabel, unitShort } from '../../lib/conversions';
import {
  isOpenPo,
  lineOutstanding,
  onOrderByProduct,
  PO_STATUS_LABEL,
  poTotal,
  reorderLevelOf,
  suggestedOrderQty,
} from '../../lib/purchasing';
import { Badge, Button, cx, EmptyState, Field, IconButton, Modal, PageHeader, Panel, PrintPortal, ProductImage, Segmented, useToast } from '../../components/ui';
import { adminPage, useShopView } from './shared';

type Section = 'reorder' | 'orders' | 'received';

const round2 = (n: number) => Math.round(n * 100) / 100;
const parseNum = (s: string) => {
  const n = parseFloat(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const statusTone = (s: PurchaseOrder['status']) =>
  s === 'received' ? 'good' : s === 'partial' ? 'warn' : s === 'ordered' ? 'brand' : s === 'cancelled' ? 'bad' : 'neutral';

/* ---------- Product search used by the PO editor and direct receiving ---------- */

const ProductPicker: React.FC<{ supplierId?: string; exclude: string[]; onPick: (p: Product) => void }> = ({ supplierId, exclude, onPick }) => {
  const { products } = useStore();
  const [q, setQ] = useState('');
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return products
      .filter(
        (p) =>
          !exclude.includes(p.id) &&
          (p.name.toLowerCase().includes(s) || p.brand.toLowerCase().includes(s) || p.barcode.includes(s) || p.colour?.toLowerCase().includes(s))
      )
      // This supplier's own products first.
      .sort((a, b) => Number(b.supplierId === supplierId) - Number(a.supplierId === supplierId))
      .slice(0, 8);
  }, [products, q, supplierId, exclude]);

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a product: search name, colour or barcode…" className="field pl-10" />
      {results.length > 0 && (
        <ul className="mt-1.5 max-h-56 divide-y divide-brand-100/60 overflow-y-auto rounded-xl bg-white ring-1 ring-brand-100">
          {results.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(p);
                  setQ('');
                }}
                className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-brand-50/70"
              >
                <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg text-lg">
                  <ProductImage src={p.imageUrl} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-slate-800">{p.name}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {p.brand}
                    {p.colour ? ` · ${p.colour}` : ''} · cost {lkr(p.costPrice)}/{unitShort(p.baseUnit)}
                  </span>
                </span>
                <Plus className="size-4 shrink-0 text-brand-600" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/* ---------- Editable line used in both modals ---------- */

interface DraftLine {
  productId: string;
  name: string;
  unit: MeasurementUnit;
  qty: string;
  unitCost: string;
  ordered?: number;
  receivedSoFar?: number;
}

const LineRow: React.FC<{ line: DraftLine; onChange: (l: DraftLine) => void; onRemove?: () => void; qtyLabel: string; noCost?: boolean }> = ({
  line,
  onChange,
  onRemove,
  qtyLabel,
  noCost,
}) => (
  <div className="rounded-2xl bg-white/70 p-3 ring-1 ring-brand-100">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-slate-800">{line.name}</div>
        {line.ordered !== undefined && (
          <div className="text-xs text-slate-500">
            Ordered {num(line.ordered)} {unitShort(line.unit)} · received so far {num(line.receivedSoFar ?? 0)}
          </div>
        )}
      </div>
      {onRemove && <IconButton icon={X} label={`Remove ${line.name}`} onClick={onRemove} />}
    </div>
    <div className="mt-2 grid grid-cols-[1fr_1fr_auto] items-end gap-2">
      <label className="block">
        <span className="mb-1 block text-[11px] font-semibold text-slate-500">
          {qtyLabel} ({unitShort(line.unit)})
        </span>
        <input type="number" step="any" min="0" value={line.qty} onChange={(e) => onChange({ ...line, qty: e.target.value })} className="field h-10 font-bold" />
      </label>
      {!noCost && <><label className="block">
        <span className="mb-1 block text-[11px] font-semibold text-slate-500">Unit cost (LKR)</span>
        <input type="number" step="any" min="0" value={line.unitCost} onChange={(e) => onChange({ ...line, unitCost: e.target.value })} className="field h-10" />
      </label>
      <div className="pb-2 text-right text-sm font-bold whitespace-nowrap text-slate-900 tabular-nums">
        {lkr(round2(parseNum(line.qty) * parseNum(line.unitCost)))}
      </div></>}
    </div>
  </div>
);

const lineFromProduct = (p: Product): DraftLine => ({
  productId: p.id,
  name: p.colour ? `${p.name} · ${p.colour}` : p.name,
  unit: p.baseUnit,
  qty: String(p.reorderQty || 1),
  unitCost: String(p.costPrice),
});

/* ---------- Create / edit a purchase order ---------- */

const PoEditor: React.FC<{ po: PurchaseOrder | null; onClose: () => void }> = ({ po, onClose }) => {
  const { suppliers, outlets } = useStore();
  const { savePurchaseOrder } = useActions();
  const { user } = useAuth();
  const toast = useToast();

  const [supplierId, setSupplierId] = useState(po?.supplierId ?? '');
  const [outletId, setOutletId] = useState(po?.outletId ?? outlets.find((o) => o.isWarehouse)?.id ?? outlets[0].id);
  const [expectedDate, setExpectedDate] = useState(po?.expectedDate ?? '');
  const [notes, setNotes] = useState(po?.notes ?? '');
  const [lines, setLines] = useState<DraftLine[]>(
    () => po?.lines.map((l) => ({ productId: l.productId, name: l.name, unit: l.unit, qty: String(l.qtyOrdered), unitCost: String(l.unitCost) })) ?? []
  );

  const supplier = suppliers.find((s) => s.id === supplierId);
  const total = round2(lines.reduce((s, l) => s + parseNum(l.qty) * parseNum(l.unitCost), 0));
  const problem = !supplier ? 'Choose a supplier' : !lines.some((l) => parseNum(l.qty) > 0) ? 'Add at least one product with a quantity' : null;

  const save = (status: 'draft' | 'ordered') => {
    if (problem || !supplier) return;
    const saved = savePurchaseOrder({
      id: po?.id,
      poNo: po?.poNo,
      createdAt: po?.createdAt,
      supplierId: supplier.id,
      supplierName: supplier.name,
      outletId,
      status,
      lines: lines
        .filter((l) => parseNum(l.qty) > 0)
        .map((l) => ({ productId: l.productId, name: l.name, unit: l.unit, qtyOrdered: parseNum(l.qty), qtyReceived: 0, unitCost: parseNum(l.unitCost) })),
      expectedDate: expectedDate || undefined,
      notes: notes.trim() || undefined,
      createdBy: po?.createdBy ?? user?.name ?? 'Admin',
    });
    toast(status === 'ordered' ? `${saved.poNo} marked as ordered` : `${saved.poNo} saved as draft`);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={po ? `Edit ${po.poNo}` : 'New purchase order'}
      icon={ClipboardList}
      width="max-w-2xl"
      footer={
        <>
          <span className="mr-auto text-sm font-bold text-slate-900">Total {lkr(total)}</span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save('draft')} disabled={!!problem}>
            Save draft
          </Button>
          <Button variant="primary" icon={Send} onClick={() => save('ordered')} disabled={!!problem}>
            Mark ordered
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Supplier">
            <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="field" data-autofocus>
              <option value="">Choose supplier…</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Deliver to">
            <select value={outletId} onChange={(e) => setOutletId(e.target.value)} className="field">
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.shortName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Expected delivery" hint="Optional">
            <input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} className="field" />
          </Field>
          <Field label="Notes to supplier" hint="Optional">
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="field" placeholder="e.g. rolls of 25 m, deliver before noon" />
          </Field>
        </div>

        <ProductPicker
          supplierId={supplierId}
          exclude={lines.map((l) => l.productId)}
          onPick={(p) => {
            setLines((ls) => [...ls, lineFromProduct(p)]);
            if (!supplierId && p.supplierId) setSupplierId(p.supplierId);
          }}
        />

        <div className="space-y-2">
          {lines.map((l, i) => (
            <LineRow
              key={l.productId}
              line={l}
              qtyLabel="Order qty"
              onChange={(nl) => setLines((ls) => ls.map((x, j) => (j === i ? nl : x)))}
              onRemove={() => setLines((ls) => ls.filter((_, j) => j !== i))}
            />
          ))}
          {lines.length === 0 && <p className="py-4 text-center text-sm text-slate-500">Search above to add products to this order.</p>}
        </div>

        {problem && lines.length > 0 && <p className="text-xs font-semibold text-rose-600">{problem}</p>}
      </div>
    </Modal>
  );
};

/* ---------- Receive goods (against a PO, or a delivery without one) ---------- */

/** noCost: for the warehouse staff, who confirm what arrived at the ordered cost; the admin settles the payment. */
export const ReceiveModal: React.FC<{ po: PurchaseOrder | null; noCost?: boolean; onClose: () => void; onDone: (g: GoodsReceipt) => void }> = ({ po, noCost, onClose, onDone }) => {
  const { suppliers, outlets } = useStore();
  const { receiveGoods } = useActions();
  const { user } = useAuth();

  const [supplierId, setSupplierId] = useState(po?.supplierId ?? '');
  const [outletId, setOutletId] = useState(po?.outletId ?? outlets.find((o) => o.isWarehouse)?.id ?? outlets[0].id);
  const [lines, setLines] = useState<DraftLine[]>(
    () =>
      po?.lines
        .filter((l) => lineOutstanding(l) > 0)
        .map((l) => ({
          productId: l.productId,
          name: l.name,
          unit: l.unit,
          qty: String(lineOutstanding(l)),
          unitCost: String(l.unitCost),
          ordered: l.qtyOrdered,
          receivedSoFar: l.qtyReceived,
        })) ?? []
  );
  const [billNo, setBillNo] = useState('');
  const [paid, setPaid] = useState('0');
  const [notes, setNotes] = useState('');

  const supplier = suppliers.find((s) => s.id === supplierId);
  const total = round2(lines.reduce((s, l) => s + parseNum(l.qty) * parseNum(l.unitCost), 0));
  const paidNum = parseFloat(paid) || 0;
  const outlet = outlets.find((o) => o.id === outletId);
  const problem = !supplier
    ? 'Choose the supplier'
    : !lines.some((l) => parseNum(l.qty) > 0)
    ? 'Enter the quantity received'
    : paidNum < 0 || paidNum > total + 0.001
    ? 'Amount paid cannot be more than the delivery total'
    : null;

  const confirm = () => {
    if (problem || !supplier) return;
    const grn = receiveGoods({
      poId: po?.id,
      poNo: po?.poNo,
      supplierId: supplier.id,
      supplierName: supplier.name,
      outletId,
      lines: lines.map((l) => ({ productId: l.productId, name: l.name, unit: l.unit, qty: parseNum(l.qty), unitCost: parseNum(l.unitCost) })),
      paid: paidNum,
      supplierBillNo: billNo.trim() || undefined,
      notes: notes.trim() || undefined,
      receivedBy: user?.name ?? 'Admin',
    });
    onDone(grn);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={po ? `Receive ${po.poNo}` : 'Receive delivery'}
      subtitle={po ? po.supplierName : 'Stock that arrived without a purchase order'}
      icon={PackageCheck}
      width="max-w-2xl"
      footer={
        <>
          {!noCost && <span className="mr-auto text-sm font-bold text-slate-900">Total {lkr(total)}</span>}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={PackageCheck} onClick={confirm} disabled={!!problem}>
            Add to stock
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!po && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Supplier">
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="field" data-autofocus>
                <option value="">Choose supplier…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Received at">
              <select value={outletId} onChange={(e) => setOutletId(e.target.value)} className="field">
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.shortName}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}

        {po && (
          <p className="rounded-xl bg-brand-50/70 px-3 py-2 text-xs text-slate-600 ring-1 ring-brand-100">
            Stock will be added at <strong className="text-slate-800">{outlet?.shortName}</strong>. Change a quantity if the delivery was
            short{noCost ? '.' : ', or a cost if the invoice price differs from the order.'}
          </p>
        )}

        {!po && (
          <ProductPicker
            supplierId={supplierId}
            exclude={lines.map((l) => l.productId)}
            onPick={(p) => {
              setLines((ls) => [...ls, lineFromProduct(p)]);
              if (!supplierId && p.supplierId) setSupplierId(p.supplierId);
            }}
          />
        )}

        <div className="space-y-2">
          {lines.map((l, i) => (
            <LineRow
              key={l.productId}
              line={l}
              qtyLabel="Received"
              noCost={noCost}
              onChange={(nl) => setLines((ls) => ls.map((x, j) => (j === i ? nl : x)))}
              onRemove={po ? undefined : () => setLines((ls) => ls.filter((_, j) => j !== i))}
            />
          ))}
          {lines.length === 0 && <p className="py-4 text-center text-sm text-slate-500">Search above to add what arrived.</p>}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Supplier invoice no." hint="Optional">
            <input value={billNo} onChange={(e) => setBillNo(e.target.value)} className="field font-mono" placeholder="e.g. RT-INV-9921" />
          </Field>
          {!noCost && <Field label="Paid now (LKR)" hint="Rest is owed">
            <input type="number" step="any" min="0" value={paid} onChange={(e) => setPaid(e.target.value)} className="field" />
          </Field>}
          <Field label="Notes" hint="Optional">
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="field" placeholder="e.g. 1 roll damaged" />
          </Field>
        </div>

        {!noCost && <p className="text-xs text-slate-500">
          Cost prices update to the weighted average of stock on hand and this delivery, and{' '}
          {lkr(Math.max(0, round2(total - paidNum)))} is added to what you owe {supplier?.name ?? 'the supplier'}.
        </p>}
        {problem && (lines.length > 0 || !po) && <p className="text-xs font-semibold text-rose-600">{problem}</p>}
      </div>
    </Modal>
  );
};

/* ---------- Printable purchase order ---------- */

const PoDocument: React.FC<{ po: PurchaseOrder; supplier?: Supplier; outlet?: Outlet; businessName: string }> = ({ po, supplier, outlet, businessName }) => (
  <div className="mx-auto max-w-2xl bg-white p-8 text-xs text-slate-800">
    <div className="flex items-start justify-between border-b border-slate-300 pb-4">
      <div>
        <div className="font-brand text-2xl font-bold">{businessName}</div>
        <div>{outlet?.name}</div>
        <div>{outlet?.address}</div>
        <div>Tel: {outlet?.phone}</div>
      </div>
      <div className="text-right">
        <div className="text-lg font-bold">PURCHASE ORDER</div>
        <div className="font-mono text-sm font-bold">{po.poNo}</div>
        <div>Date: {date(po.createdAt)}</div>
        {po.expectedDate && <div>Deliver by: {date(po.expectedDate)}</div>}
      </div>
    </div>
    <div className="my-4">
      <div className="font-bold">Supplier</div>
      <div className="text-sm font-semibold">{po.supplierName}</div>
      {supplier && (
        <div>
          {supplier.contactPerson} · {supplier.phone}
        </div>
      )}
    </div>
    <table className="w-full border-collapse text-left">
      <thead>
        <tr className="border-b border-slate-400 text-[11px] uppercase">
          <th className="py-2">Item</th>
          <th className="py-2 text-right">Qty</th>
          <th className="py-2 text-right">Unit cost</th>
          <th className="py-2 text-right">Amount</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200">
        {po.lines.map((l) => (
          <tr key={l.productId}>
            <td className="py-2">{l.name}</td>
            <td className="py-2 text-right">
              {num(l.qtyOrdered)} {unitLabel(l.unit)}
            </td>
            <td className="py-2 text-right">{lkr(l.unitCost)}</td>
            <td className="py-2 text-right font-semibold">{lkr(round2(l.qtyOrdered * l.unitCost))}</td>
          </tr>
        ))}
      </tbody>
    </table>
    <div className="mt-3 flex justify-end border-t border-slate-800 pt-2 text-sm font-bold">Total {lkr(poTotal(po))}</div>
    {po.notes && <p className="mt-4 italic">Notes: {po.notes}</p>}
    <p className="mt-10 border-t border-dashed border-slate-300 pt-3 text-center text-slate-500">
      Please quote {po.poNo} on your delivery note and invoice.
    </p>
  </div>
);

/* ---------- Main page ---------- */

export const Purchasing: React.FC = () => {
  const { products, outlets, suppliers, purchaseOrders, goodsReceipts, settings } = useStore();
  const { savePurchaseOrder, setPurchaseOrderStatus, deletePurchaseOrder } = useActions();
  const { user } = useAuth();
  const toast = useToast();

  const [section, setSection] = useState<Section>('reorder');
  const [editing, setEditing] = useState<PurchaseOrder | 'new' | null>(null);
  const [receiving, setReceiving] = useState<PurchaseOrder | 'direct' | null>(null);
  const [printing, setPrinting] = useState<PurchaseOrder | null>(null);
  const [confirm, setConfirm] = useState<{ po: PurchaseOrder; action: 'cancel' | 'delete' | 'close' } | null>(null);

  // Reorder view state
  const store = useShopView();
  const [outletId, setOutletId] = useState(() => (store !== 'all' ? store : (outlets.find((o) => !o.isWarehouse)?.id ?? outlets[0].id)));
  useEffect(() => {
    if (store === 'all') return;
    setOutletId(store);
    setQtys({});
    setUnpicked({});
  }, [store]);
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [unpicked, setUnpicked] = useState<Record<string, boolean>>({});

  // Orders view state
  const [poFilter, setPoFilter] = useState<'open' | 'received' | 'cancelled' | 'all'>('open');

  useEffect(() => {
    if (!printing) return;
    const t = window.setTimeout(() => window.print(), 150);
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  const supplierName = (id?: string) => suppliers.find((s) => s.id === id)?.name;
  const outletName = (id: string) => outlets.find((o) => o.id === id)?.shortName ?? id;

  /* Reorder suggestions for the chosen store */
  const reorderRows = useMemo(() => {
    const onOrder = onOrderByProduct(purchaseOrders, outletId);
    return products
      .map((p) => {
        const stock = p.stock[outletId] ?? 0;
        const level = reorderLevelOf(p, settings);
        const coming = onOrder.get(p.id) ?? 0;
        return { p, stock, level, coming, suggestion: suggestedOrderQty(p, stock, coming, settings) };
      })
      .filter((r) => r.stock <= r.level)
      .sort((a, b) => (supplierName(a.p.supplierId) ?? '~').localeCompare(supplierName(b.p.supplierId) ?? '~') || a.stock - b.stock);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, purchaseOrders, outletId, settings, suppliers]);

  const isPicked = (r: (typeof reorderRows)[number]) => !unpicked[r.p.id] && r.suggestion > 0 && parseNum(qtys[r.p.id] ?? String(r.suggestion)) > 0;
  const picked = reorderRows.filter(isPicked);

  const createFromSuggestions = () => {
    const bySupplier = new Map<string, typeof picked>();
    let noSupplier = 0;
    for (const r of picked) {
      if (!r.p.supplierId || !supplierName(r.p.supplierId)) {
        noSupplier++;
        continue;
      }
      bySupplier.set(r.p.supplierId, [...(bySupplier.get(r.p.supplierId) ?? []), r]);
    }
    const created: string[] = [];
    for (const [sid, rows] of bySupplier) {
      const po = savePurchaseOrder({
        supplierId: sid,
        supplierName: supplierName(sid)!,
        outletId,
        status: 'draft',
        lines: rows.map((r) => ({
          productId: r.p.id,
          name: r.p.colour ? `${r.p.name} · ${r.p.colour}` : r.p.name,
          unit: r.p.baseUnit,
          qtyOrdered: parseNum(qtys[r.p.id] ?? String(r.suggestion)),
          qtyReceived: 0,
          unitCost: r.p.costPrice,
        })),
        createdBy: user?.name ?? 'Admin',
      });
      created.push(po.poNo);
    }
    if (noSupplier) toast(`${noSupplier} item${noSupplier === 1 ? '' : 's'} skipped: set a preferred supplier on the product first`, 'error');
    if (created.length) {
      toast(`Created ${created.length} draft purchase order${created.length === 1 ? '' : 's'}`);
      setQtys({});
      setUnpicked({});
      setPoFilter('open');
      setSection('orders');
    }
  };

  /* Purchase orders list */
  const poList = purchaseOrders.filter((po) =>
    poFilter === 'all'
      ? true
      : poFilter === 'open'
      ? po.status === 'draft' || isOpenPo(po)
      : poFilter === 'received'
      ? po.status === 'received'
      : po.status === 'cancelled'
  );
  const openCount = purchaseOrders.filter((po) => po.status === 'draft' || isOpenPo(po)).length;
  const onOrderValue = purchaseOrders.filter(isOpenPo).reduce((s, po) => s + po.lines.reduce((t, l) => t + lineOutstanding(l) * l.unitCost, 0), 0);

  const sharePo = (po: PurchaseOrder) => {
    const sp = suppliers.find((s) => s.id === po.supplierId);
    const text =
      `*PURCHASE ORDER ${po.poNo}*\n${settings.businessName} · deliver to ${outletName(po.outletId)}\n` +
      (po.expectedDate ? `Needed by ${date(po.expectedDate)}\n` : '') +
      `\n` +
      po.lines.map((l) => `• ${l.name}: ${num(l.qtyOrdered)} ${unitLabel(l.unit)} @ ${lkr(l.unitCost)}`).join('\n') +
      `\n\n*Total: ${lkr(poTotal(po))}*` +
      (po.notes ? `\nNotes: ${po.notes}` : '');
    const phone = sp?.phone.replace(/\D/g, '').replace(/^0/, '94') ?? '';
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const runConfirm = () => {
    if (!confirm) return;
    const { po, action } = confirm;
    if (action === 'delete') {
      deletePurchaseOrder(po.id);
      toast(`${po.poNo} deleted`);
    } else if (action === 'cancel') {
      setPurchaseOrderStatus(po.id, 'cancelled');
      toast(`${po.poNo} cancelled`);
    } else {
      setPurchaseOrderStatus(po.id, 'received');
      toast(`${po.poNo} closed`);
    }
    setConfirm(null);
  };

  return (
    <div className={adminPage}>
      <PageHeader
        title="Purchasing"
        subtitle="Reorder low stock, send purchase orders to suppliers and receive deliveries into stock."
        actions={
          <>
            <Button icon={PackageCheck} onClick={() => setReceiving('direct')}>
              Receive delivery
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
              New purchase order
            </Button>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Need reordering', value: `${reorderRows.length} item${reorderRows.length === 1 ? '' : 's'}`, note: outletName(outletId) },
          { label: 'Open orders', value: `${openCount}`, note: 'Drafts and awaiting delivery' },
          { label: 'Value on order', value: lkrWhole(onOrderValue), note: 'Not yet received' },
          { label: 'Deliveries received', value: `${goodsReceipts.length}`, note: 'Goods received notes' },
        ].map((t) => (
          <div key={t.label} className="tile min-w-0 rounded-2xl p-4">
            <div className="truncate text-xs font-semibold text-slate-500">{t.label}</div>
            <div className="mt-1 truncate text-xl font-bold text-slate-900">{t.value}</div>
            <div className="truncate text-[11px] text-slate-400">{t.note}</div>
          </div>
        ))}
      </div>

      <Segmented
        className="mb-4"
        value={section}
        onChange={setSection}
        options={[
          { value: 'reorder', label: 'Reorder', icon: PackagePlus },
          { value: 'orders', label: `Purchase orders${openCount ? ` (${openCount})` : ''}`, icon: ClipboardList },
          { value: 'received', label: 'Goods received', icon: Truck },
        ]}
      />

      {section === 'reorder' && (
        <Panel
          padded={false}
          title="Items at or below reorder level"
          subtitle="Suggested quantities already allow for stock that is on order. Adjust, untick, then create the orders."
          actions={
            <Segmented
              size="sm"
              value={outletId}
              onChange={(v) => {
                setOutletId(v);
                setQtys({});
                setUnpicked({});
              }}
              options={outlets.map((o) => ({ value: o.id, label: o.shortName }))}
            />
          }
        >
          {reorderRows.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="Nothing to reorder here" text="Every product is above its reorder level at this location." />
          ) : (
            <>
              <ul className="divide-y divide-brand-100/60">
                {reorderRows.map((r) => {
                  const checked = isPicked(r);
                  const sName = supplierName(r.p.supplierId);
                  return (
                    <li key={r.p.id} className={cx('flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5', !checked && 'opacity-60')}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={r.suggestion <= 0}
                        onChange={(e) => setUnpicked((u) => ({ ...u, [r.p.id]: !e.target.checked }))}
                        className="size-4 accent-brand-600"
                        aria-label={`Order ${r.p.name}`}
                      />
                      <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl text-xl">
                        <ProductImage src={r.p.imageUrl} />
                      </span>
                      <div className="min-w-0 flex-1 basis-48">
                        <div className="truncate text-sm font-semibold text-slate-800">
                          {r.p.name}
                          {r.p.colour && <span className="font-normal text-slate-500"> · {r.p.colour}</span>}
                        </div>
                        <div className="flex flex-wrap gap-x-2 text-xs text-slate-500">
                          <span className={r.stock <= 0 ? 'font-semibold text-rose-600' : 'font-semibold text-amber-700'}>
                            {num(r.stock)} {unitShort(r.p.baseUnit)} in stock
                          </span>
                          <span>· reorder at {num(r.level)}</span>
                          {r.coming > 0 && <span className="text-sky-700">· {num(r.coming)} on order</span>}
                          <span className={sName ? '' : 'font-semibold text-rose-600'}>· {sName ?? 'No supplier set'}</span>
                        </div>
                      </div>
                      {r.suggestion > 0 ? (
                        <label className="flex items-center gap-2">
                          <span className="text-xs text-slate-500">Order</span>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={qtys[r.p.id] ?? String(r.suggestion)}
                            onChange={(e) => setQtys((q) => ({ ...q, [r.p.id]: e.target.value }))}
                            className="field h-9 w-24 text-right font-bold"
                          />
                          <span className="w-8 text-xs text-slate-500">{unitShort(r.p.baseUnit)}</span>
                        </label>
                      ) : (
                        <Badge tone="brand">Covered by open order</Badge>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-brand-100/70 px-4 py-3 sm:px-5">
                <span className="text-xs text-slate-500">
                  {picked.length} selected · {lkr(picked.reduce((s, r) => s + parseNum(qtys[r.p.id] ?? String(r.suggestion)) * r.p.costPrice, 0))} at
                  current cost
                </span>
                <Button variant="primary" icon={ClipboardList} disabled={picked.length === 0} onClick={createFromSuggestions}>
                  Create draft orders
                </Button>
              </div>
            </>
          )}
        </Panel>
      )}

      {section === 'orders' && (
        <Panel
          padded={false}
          title="Purchase orders"
          actions={
            <Segmented
              size="sm"
              value={poFilter}
              onChange={setPoFilter}
              options={[
                { value: 'open', label: 'Open' },
                { value: 'received', label: 'Received' },
                { value: 'cancelled', label: 'Cancelled' },
                { value: 'all', label: 'All' },
              ]}
            />
          }
        >
          {poList.length === 0 ? (
            <EmptyState icon={ClipboardList} title="No purchase orders here" text="Create one from the Reorder tab or with New purchase order." />
          ) : (
            <ul className="divide-y divide-brand-100/60">
              {poList.map((po) => {
                const ordered = po.lines.reduce((s, l) => s + l.qtyOrdered, 0);
                const received = po.lines.reduce((s, l) => s + l.qtyReceived, 0);
                return (
                  <li key={po.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-slate-900">{po.poNo}</span>
                        <Badge tone={statusTone(po.status)}>{PO_STATUS_LABEL[po.status]}</Badge>
                        <span className="text-xs text-slate-400">→ {outletName(po.outletId)}</span>
                      </div>
                      <div className="truncate text-sm font-semibold text-slate-700">{po.supplierName}</div>
                      <div className="flex flex-wrap gap-x-2 text-xs text-slate-500">
                        <span>
                          {po.lines.length} item{po.lines.length === 1 ? '' : 's'}
                        </span>
                        <span>· raised {date(po.createdAt)}</span>
                        {po.expectedDate && <span>· due {date(po.expectedDate)}</span>}
                        {po.status === 'partial' && (
                          <span className="font-semibold text-amber-700">
                            · {num(received)} of {num(ordered)} received
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                      <span className="mr-2 text-base font-bold text-slate-900 tabular-nums">{lkr(poTotal(po))}</span>
                      {po.status === 'draft' && (
                        <>
                          <Button size="sm" icon={Pencil} onClick={() => setEditing(po)}>
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            icon={Send}
                            onClick={() => {
                              setPurchaseOrderStatus(po.id, 'ordered');
                              toast(`${po.poNo} marked as ordered`);
                            }}
                          >
                            Mark ordered
                          </Button>
                          <IconButton icon={Trash2} tone="danger" label={`Delete ${po.poNo}`} onClick={() => setConfirm({ po, action: 'delete' })} />
                        </>
                      )}
                      {isOpenPo(po) && (
                        <Button size="sm" variant="primary" icon={PackageCheck} onClick={() => setReceiving(po)}>
                          Receive
                        </Button>
                      )}
                      {po.status !== 'draft' && (
                        <>
                          <IconButton icon={Printer} label={`Print ${po.poNo}`} onClick={() => setPrinting(po)} />
                          <IconButton icon={Share2} label={`Send ${po.poNo} on WhatsApp`} onClick={() => sharePo(po)} />
                        </>
                      )}
                      {po.status === 'ordered' && (
                        <IconButton icon={Ban} tone="danger" label={`Cancel ${po.poNo}`} onClick={() => setConfirm({ po, action: 'cancel' })} />
                      )}
                      {po.status === 'partial' && (
                        <Button size="sm" variant="ghost" onClick={() => setConfirm({ po, action: 'close' })}>
                          Close
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      )}

      {section === 'received' && (
        <Panel padded={false} title="Goods received" subtitle="Every delivery booked into stock, newest first.">
          {goodsReceipts.length === 0 ? (
            <EmptyState icon={Truck} title="No deliveries received yet" text="Receive a purchase order or a delivery to see it here." />
          ) : (
            <ul className="divide-y divide-brand-100/60">
              {goodsReceipts.map((g) => (
                <li key={g.id}>
                  <details className="group px-4 py-3 sm:px-5">
                    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-mono text-sm font-bold text-slate-900">{g.grnNo}</span>
                      {g.poNo && <Badge tone="brand">{g.poNo}</Badge>}
                      <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{g.supplierName}</span>
                      <span className="text-xs text-slate-500">
                        {date(g.createdAt)} · {outletName(g.outletId)}
                      </span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums">{lkr(g.total)}</span>
                      <Badge tone={g.paid >= g.total ? 'good' : g.paid > 0 ? 'warn' : 'bad'}>
                        {g.paid >= g.total ? 'Paid' : `Owes ${lkr(g.total - g.paid)}`}
                      </Badge>
                    </summary>
                    <div className="mt-2 rounded-xl bg-white/70 p-3 text-xs ring-1 ring-brand-100/70">
                      {g.lines.map((l) => (
                        <div key={l.productId} className="flex justify-between gap-3 py-0.5">
                          <span className="min-w-0 truncate text-slate-700">{l.name}</span>
                          <span className="shrink-0 text-slate-600 tabular-nums">
                            {num(l.qty)} {unitShort(l.unit)} × {lkr(l.unitCost)}
                          </span>
                        </div>
                      ))}
                      <div className="mt-1.5 border-t border-brand-100/70 pt-1.5 text-slate-500">
                        Received by {g.receivedBy}
                        {g.supplierBillNo && ` · supplier invoice ${g.supplierBillNo}`}
                        {g.notes && ` · ${g.notes}`}
                      </div>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {editing && <PoEditor po={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}

      {receiving && (
        <ReceiveModal
          po={receiving === 'direct' ? null : receiving}
          onClose={() => setReceiving(null)}
          onDone={(g) => {
            setReceiving(null);
            toast(`${g.grnNo}: stock added at ${outletName(g.outletId)}`);
            setSection('received');
          }}
        />
      )}

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={
          confirm?.action === 'delete'
            ? `Delete ${confirm.po.poNo}?`
            : confirm?.action === 'cancel'
            ? `Cancel ${confirm?.po.poNo}?`
            : `Close ${confirm?.po.poNo}?`
        }
        icon={confirm?.action === 'close' ? CheckCircle2 : Ban}
        width="max-w-sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Keep it
            </Button>
            <Button variant={confirm?.action === 'close' ? 'primary' : 'danger'} onClick={runConfirm}>
              {confirm?.action === 'delete' ? 'Delete' : confirm?.action === 'cancel' ? 'Cancel order' : 'Close order'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          {confirm?.action === 'delete'
            ? 'This draft has not been sent, so it is removed completely.'
            : confirm?.action === 'cancel'
            ? 'The supplier should be told separately. Nothing has been received on this order.'
            : 'The rest of this order will not be delivered. What was already received stays in stock.'}
        </p>
      </Modal>

      {printing && (
        <PrintPortal>
          <PoDocument
            po={printing}
            supplier={suppliers.find((s) => s.id === printing.supplierId)}
            outlet={outlets.find((o) => o.id === printing.outletId)}
            businessName={settings.businessName}
          />
        </PrintPortal>
      )}
    </div>
  );
};
