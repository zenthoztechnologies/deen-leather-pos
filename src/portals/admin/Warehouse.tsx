import React, { useDeferredValue, useMemo, useState } from 'react';
import { ArrowRight, Boxes, ClipboardList, PackagePlus, Search, Send, Truck, Warehouse as WarehouseIcon } from 'lucide-react';
import type { Product, PurchaseOrder } from '../../types/pos';
import { useActions, useStore } from '../../context/StoreContext';
import { date, lkr, lkrWhole, num } from '../../lib/format';
import { unitShort } from '../../lib/conversions';
import { isOpenPo, lineOutstanding, onOrderByProduct, PO_STATUS_LABEL, reorderLevelOf } from '../../lib/purchasing';
import { Badge, Button, cx, EmptyState, Field, Modal, PageHeader, Panel, ProductImage, Segmented, useToast } from '../../components/ui';
import { adminPage, type AdminTab } from './shared';
import { ReceiveModal } from './Purchasing';
import { StockLink } from './StockLink';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The warehouse's figures, for this page and the overview. */
export const useWarehouse = () => {
  const { products, outlets, purchaseOrders, settings } = useStore();
  return useMemo(() => {
    const warehouse = outlets.find((o) => o.isWarehouse);
    if (!warehouse) return null;
    const shops = outlets.filter((o) => !o.isWarehouse);
    const incoming = onOrderByProduct(purchaseOrders, warehouse.id);
    const rows = products.map((p) => ({
      p,
      qty: p.stock[warehouse.id] ?? 0,
      incoming: incoming.get(p.id) ?? 0,
      /** Shops at or below their reorder level. */
      needy: shops.filter((o) => (p.stock[o.id] ?? 0) <= reorderLevelOf(p, settings)),
    }));
    return {
      warehouse,
      shops,
      rows,
      orders: purchaseOrders.filter((po) => isOpenPo(po) && po.outletId === warehouse.id),
      inStock: rows.filter((r) => r.qty > 0).length,
      value: round2(rows.reduce((s, r) => s + r.qty * r.p.costPrice, 0)),
      canSend: rows.filter((r) => r.qty > 0 && r.needy.length > 0).length,
    };
  }, [products, outlets, purchaseOrders, settings]);
};

export const WarehouseFigures: React.FC<{ w: NonNullable<ReturnType<typeof useWarehouse>>; noCost?: boolean }> = ({ w, noCost }) => (
  <div className={cx('grid gap-3', noCost ? 'sm:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4')}>
    {[
      ['Products in stock', `${num(w.inStock)} of ${num(w.rows.length)}`],
      ...(noCost ? [] : [['Stock value at cost', lkrWhole(w.value)]]),
      ['Shops can be topped up', `${num(w.canSend)} ${w.canSend === 1 ? 'product' : 'products'}`],
      ['Deliveries on the way', num(w.orders.length)],
    ].map(([label, value]) => (
      <div key={label} className="tile min-w-0 rounded-2xl p-4">
        <div className="text-xs font-semibold text-slate-500">{label}</div>
        <div className="mt-1 truncate text-lg font-bold text-slate-900 tabular-nums">{value}</div>
      </div>
    ))}
  </div>
);

type Mode = 'send' | 'add' | 'count';

const MoveModal: React.FC<{ product: Product; start: Mode; w: NonNullable<ReturnType<typeof useWarehouse>>; onClose: () => void }> = ({ product: p, start, w, onClose }) => {
  const { addStock, setStock, transferStock } = useActions();
  const toast = useToast();
  const [mode, setMode] = useState(start);
  const [qty, setQty] = useState('');
  const row = w.rows.find((r) => r.p.id === p.id);
  const [to, setTo] = useState(row?.needy[0]?.id ?? w.shops[0].id);
  const have = p.stock[w.warehouse.id] ?? 0;
  const n = round2(Number(qty));
  const unit = unitShort(p.baseUnit);
  const problem =
    qty === '' || !Number.isFinite(n) || n < 0 || (mode !== 'count' && n === 0) ? 'empty' : mode === 'send' && n > have ? `Only ${num(have)} ${unit} in the warehouse` : '';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) return;
    if (mode === 'send') {
      if (!transferStock(p.id, w.warehouse.id, to, n)) return toast('Not enough stock in the warehouse', 'error');
      toast(`${n} ${unit} sent to ${w.shops.find((o) => o.id === to)?.shortName}`);
    } else if (mode === 'add') {
      addStock(p.id, w.warehouse.id, n);
      toast(`${n} ${unit} added to the warehouse`);
    } else {
      setStock(p.id, w.warehouse.id, n);
      toast(`Warehouse count set to ${n} ${unit}`);
    }
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={p.name} subtitle={`${have} ${unit} in the warehouse`} icon={Boxes} width="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <Segmented
          size="sm"
          className="w-full"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'send', label: 'Send to a shop' },
            { value: 'add', label: 'Stock in' },
            { value: 'count', label: 'Set count' },
          ]}
        />
        {mode === 'send' && (
          <Field as="div" label="Shop">
            <Segmented size="sm" value={to} onChange={setTo} options={w.shops.map((o) => ({ value: o.id, label: `${o.shortName} (${p.stock[o.id] ?? 0})` }))} />
          </Field>
        )}
        <Field label={mode === 'count' ? `Counted in the warehouse (${unit})` : `Quantity (${unit})`}>
          <input autoFocus type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} className="field text-lg font-bold" />
          {problem && problem !== 'empty' && <span className="mt-1 block text-xs font-semibold text-rose-600">{problem}</span>}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" variant="primary" disabled={!!problem}>
            {mode === 'send' ? 'Send stock' : mode === 'add' ? 'Add stock' : 'Save count'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

type Filter = 'all' | 'stock' | 'needed' | 'empty';

/** With "go" it is a page of the admin portal; without, the warehouse's own portal, which shows no costs. */
export const Warehouse: React.FC<{ go?: (t: AdminTab) => void }> = ({ go }) => {
  const toast = useToast();
  const [receiving, setReceiving] = useState<PurchaseOrder | null>(null);
  const w = useWarehouse();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [moving, setMoving] = useState<{ id: string; mode: Mode } | null>(null);
  const dq = useDeferredValue(q.trim().toLowerCase());

  const list = useMemo(
    () =>
      (w?.rows ?? []).filter(
        (r) =>
          (filter === 'all' || (filter === 'stock' && r.qty > 0) || (filter === 'needed' && r.qty > 0 && r.needy.length > 0) || (filter === 'empty' && r.qty <= 0)) &&
          (!dq || `${r.p.name} ${r.p.brand} ${r.p.colour ?? ''} ${r.p.barcode}`.toLowerCase().includes(dq))
      ),
    [w, filter, dq]
  );
  if (!w) return <EmptyState icon={WarehouseIcon} title="No warehouse set up" />;
  const product = moving && w.rows.find((r) => r.p.id === moving.id)?.p;

  return (
    <div className={adminPage}>
      <PageHeader
        title="Warehouse"
        subtitle="Stock kept for both shops"
        actions={
          go && <>
            <StockLink />
            <Button variant="primary" icon={ClipboardList} onClick={() => go('purchasing')}>
              Order stock
            </Button>
          </>
        }
      />
      <WarehouseFigures w={w} noCost={!go} />

      {w.orders.length > 0 && (
        <Panel
          className="mt-3"
          title="On the way"
          actions={
            go && <Button size="sm" variant="ghost" onClick={() => go('purchasing')}>
              Receive in Purchasing
              <ArrowRight className="size-3.5" />
            </Button>
          }
        >
          <ul className="space-y-2">
            {w.orders.map((po) => (
              <li key={po.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <Truck className="size-4 text-brand-500" />
                <span className="font-semibold text-slate-800">{po.poNo}</span>
                <Badge tone="brand">{PO_STATUS_LABEL[po.status]}</Badge>
                <span className="text-xs text-slate-500">
                  {po.lines.filter((l) => lineOutstanding(l) > 0).length} products to come · ordered {date(po.createdAt)}
                </span>
                {!go && (
                  <Button size="sm" className="ml-auto" onClick={() => setReceiving(po)}>
                    Receive
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel padded={false} className="mt-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-100/60 p-3 sm:p-4">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Product, colour or barcode" className="field pl-10" />
          </div>
          <Segmented
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'stock', label: 'In stock' },
              { value: 'needed', label: 'Shops need' },
              { value: 'empty', label: 'None left' },
            ]}
          />
        </div>
        <ul className="divide-y divide-brand-100/60">
          {list.map(({ p, qty, incoming, needy }) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 sm:flex-nowrap sm:px-5">
              <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/80">
                <ProductImage src={p.imageUrl} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-900">{p.name}</div>
                <div className="flex flex-wrap gap-x-3 text-xs text-slate-500">
                  {w.shops.map((o) => (
                    <span key={o.id} className={cx(needy.includes(o) && 'font-semibold text-rose-600')}>
                      {o.shortName}: {p.stock[o.id] ?? 0}
                    </span>
                  ))}
                  {incoming > 0 && <span>On the way: {incoming}</span>}
                </div>
              </div>
              <div className="flex w-full items-center justify-between gap-3 sm:w-auto">
                <div className="sm:w-28 sm:text-right">
                  <div className="text-sm font-bold text-slate-900 tabular-nums">
                    {qty} {unitShort(p.baseUnit)}
                  </div>
                  {go && <div className="text-xs text-slate-500 tabular-nums">{lkr(qty * p.costPrice)}</div>}
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" icon={PackagePlus} aria-label={`Stock in or count ${p.name}`} onClick={() => setMoving({ id: p.id, mode: qty > 0 ? 'add' : 'count' })}>
                    Stock
                  </Button>
                  <Button size="sm" icon={Send} disabled={qty <= 0} aria-label={`Send ${p.name} to a shop`} onClick={() => setMoving({ id: p.id, mode: 'send' })}>
                    Send
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        {list.length === 0 && <EmptyState icon={Boxes} title="No products found" text="Try another filter or search." />}
      </Panel>

      {receiving && (
        <ReceiveModal
          po={receiving}
          noCost
          onClose={() => setReceiving(null)}
          onDone={() => {
            setReceiving(null);
            toast('Delivery added to the warehouse');
          }}
        />
      )}
      {moving && product && <MoveModal product={product} start={moving.mode} w={w} onClose={() => setMoving(null)} />}
    </div>
  );
};
