import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Building,
  Clock,
  CreditCard,
  PackageCheck,
  Receipt,
  ShoppingBag,
  TrendingUp,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import type { Order } from '../../types/pos';
import { useStore } from '../../context/StoreContext';
import { greeting, lkr, lkrCompact, lkrWhole, num, startOfDay, time, weekday } from '../../lib/format';
import { lineNet, orderProfit } from '../../lib/totals';
import { unitShort } from '../../lib/conversions';
import { Badge, Button, cx, EmptyState, PageHeader, Panel, ProductImage } from '../../components/ui';
import { PaymentBadge, ReceiptModal } from '../../components/Receipt';
import { BarList, ColumnChart, type ColumnDatum } from './charts';
import { reorderLevelOf } from '../../lib/purchasing';
import { adminPage, type AdminTab, StoreSwitch } from './shared';
import { useWarehouse, WarehouseFigures } from './Warehouse';

const DAY = 86400000;

const Kpi: React.FC<{
  label: string;
  value: string;
  icon: React.ElementType;
  now: number;
  before: number;
  note: string;
  hero?: boolean;
}> = ({ label, value, icon: Icon, now, before, note, hero }) => {
  const change = before > 0 ? ((now - before) / before) * 100 : null;
  const up = change !== null && change >= 0;
  return (
    <div
      className={cx(
        'min-w-0 rounded-3xl p-4 sm:p-5',
        hero
          ? 'bg-gradient-to-br from-brand-700 via-brand-600 to-amber-600 text-white shadow-xl shadow-brand-700/25'
          : 'glass'
      )}
    >
      <div className={cx('flex items-center justify-between gap-2 text-xs font-semibold sm:text-sm', hero ? 'text-white/80' : 'text-slate-500')}>
        {label}
        <div className={cx('flex size-8 shrink-0 items-center justify-center rounded-xl', hero ? 'bg-white/15' : 'bg-brand-100 text-brand-700')}>
          <Icon className="size-4" />
        </div>
      </div>
      <div className={cx('mt-2 truncate text-xl leading-tight font-bold tracking-tight tabular-nums sm:text-2xl 2xl:text-[28px]', !hero && 'text-slate-900')}>
        {value}
      </div>
      <div className={cx('mt-1.5 flex flex-wrap items-center gap-1.5 text-xs', hero ? 'text-white/80' : 'text-slate-500')}>
        {change !== null && (
          <span
            className={cx(
              'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold',
              hero ? 'bg-white/20 text-white' : up ? 'bg-emerald-50 text-[#006300]' : 'bg-rose-50 text-rose-700'
            )}
          >
            {up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
            {Math.abs(change).toFixed(0)}%
          </span>
        )}
        {note}
      </div>
    </div>
  );
};

export const Dashboard: React.FC<{
  store: string;
  setStore: (s: string) => void;
  go: (t: AdminTab, o?: { lowOnly?: boolean }) => void;
}> = ({ store, setStore, go }) => {
  const { orders, products, outlets, settings } = useStore();
  const [open, setOpen] = useState<Order | null>(null);

  const stats = useMemo(() => {
    const now = Date.now();
    const today0 = startOfDay(new Date()).getTime();
    const yest0 = today0 - DAY;
    const week0 = today0 - 6 * DAY;
    const all = store === 'all' ? orders : orders.filter((o) => o.outletId === store);
    // Unpaid (pending) and cancelled bills are not sales yet.
    const scoped = all.filter((o) => o.status !== 'pending' && o.status !== 'cancelled');

    const sum = (list: Order[]) => list.reduce((s, o) => s + o.total, 0);
    const profit = (list: Order[]) => list.reduce((s, o) => s + orderProfit(o), 0);
    const net = (list: Order[]) => list.reduce((s, o) => s + o.subtotal - o.discount, 0);

    const today = scoped.filter((o) => +new Date(o.createdAt) >= today0);
    const yesterday = scoped.filter((o) => {
      const t = +new Date(o.createdAt);
      return t >= yest0 && t <= now - DAY;
    });
    const week = scoped.filter((o) => +new Date(o.createdAt) >= week0);

    const days: ColumnDatum[] = Array.from({ length: 7 }, (_, i) => {
      const start = week0 + i * DAY;
      const list = week.filter((o) => {
        const t = +new Date(o.createdAt);
        return t >= start && t < start + DAY;
      });
      return {
        key: String(start),
        label: i === 6 ? 'Today' : weekday(new Date(start)),
        value: sum(list),
        detail: `${list.length} sale${list.length === 1 ? '' : 's'}`,
      };
    });

    const pay = week.reduce(
      (acc, o) => ({
        cash: acc.cash + (o.paid.cash || 0),
        card: acc.card + (o.paid.card || 0),
        bank: acc.bank + (o.paid.bankTransfer || 0),
        cheque: acc.cheque + (o.paid.cheque || 0),
        credit: acc.credit + (o.paid.credit || 0),
      }),
      { cash: 0, card: 0, bank: 0, cheque: 0, credit: 0 }
    );

    const byProduct = new Map<
      string,
      { name: string; brand: string; imageUrl?: string; revenue: number; qty: number; unit: string }
    >();
    for (const o of week)
      for (const l of o.lines) {
        const e = byProduct.get(l.productId) ?? {
          name: l.name,
          brand: l.brand,
          imageUrl: products.find((p) => p.id === l.productId)?.imageUrl ?? l.imageUrl,
          revenue: 0,
          qty: 0,
          unit: l.baseUnit,
        };
        e.revenue += lineNet(l);
        e.qty += l.qty;
        byProduct.set(l.productId, e);
      }
    const top = [...byProduct.entries()].sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 5);

    return {
      todaySales: sum(today),
      yestSales: sum(yesterday),
      todayCount: today.length,
      yestCount: yesterday.length,
      avg: today.length ? sum(today) / today.length : 0,
      yestAvg: yesterday.length ? sum(yesterday) / yesterday.length : 0,
      profit: profit(today),
      yestProfit: profit(yesterday),
      margin: net(today) > 0 ? (profit(today) / net(today)) * 100 : 0,
      weekSales: sum(week),
      days,
      pay,
      top,
      recent: all.slice(0, 6),
    };
  }, [orders, store, products]);

  const retail = outlets.filter((o) => !o.isWarehouse && (store === 'all' || o.id === store));
  const low = products
    .flatMap((p) => retail.map((o) => ({ p, o, qty: p.stock[o.id] ?? 0 })))
    .filter((x) => x.qty <= reorderLevelOf(x.p, settings))
    .sort((a, b) => a.qty - b.qty);

  const warehouse = useWarehouse();
  const pendingBills = orders.filter((o) => o.status === 'pending');
  const payTotal = stats.pay.cash + stats.pay.card + stats.pay.bank + stats.pay.cheque + stats.pay.credit || 1;
  const retailNames = outlets.filter((o) => !o.isWarehouse).map((o) => o.shortName);
  const outletName = (id: string) => outlets.find((o) => o.id === id)?.shortName ?? '';

  return (
    <div className={adminPage}>
      <PageHeader
        title={`${greeting()}, ${settings.businessName}`}
        subtitle={`Live performance across ${retailNames.join(' & ')}.`}
        actions={<StoreSwitch value={store} onChange={setStore} />}
      />

      {/* Pending bills notification banner if any */}
      {pendingBills.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-amber-500/15 to-orange-500/15 p-4 ring-1 ring-amber-300">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white shadow-sm">
              <Clock className="size-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-amber-950">
                {pendingBills.length} unpaid bill{pendingBills.length === 1 ? '' : 's'} waiting
              </div>
              <div className="text-xs text-amber-800">
                Bills added remotely from home or parked at counter awaiting customer pickup and settlement.
              </div>
            </div>
          </div>
          <Button size="sm" variant="primary" onClick={() => go('pending')} className="w-full sm:w-auto">
            Manage Unpaid Bills ({pendingBills.length})
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi
          hero
          label="Sales Today"
          value={lkrWhole(stats.todaySales)}
          icon={TrendingUp}
          now={stats.todaySales}
          before={stats.yestSales}
          note="vs yesterday"
        />
        <Kpi
          label="Bills & Cuts"
          value={num(stats.todayCount)}
          icon={ShoppingBag}
          now={stats.todayCount}
          before={stats.yestCount}
          note="transactions today"
        />
        <Kpi
          label="Average Bill"
          value={lkrWhole(stats.avg)}
          icon={Receipt}
          now={stats.avg}
          before={stats.yestAvg}
          note="per customer"
        />
        <Kpi
          label="Gross Profit"
          value={lkrWhole(stats.profit)}
          icon={Wallet}
          now={stats.profit}
          before={stats.yestProfit}
          note={`${stats.margin.toFixed(0)}% gross margin`}
        />
      </div>

      {warehouse && (
        <Panel
          className="mt-3"
          title="Warehouse"
          subtitle={warehouse.warehouse.shortName}
          actions={
            <Button size="sm" variant="ghost" onClick={() => go('warehouse')}>
              Open warehouse
              <ArrowRight className="size-3.5" />
            </Button>
          }
        >
          <WarehouseFigures w={warehouse} />
        </Panel>
      )}

      {/* Charts Row */}
      <div className="mt-3 grid gap-3 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="Weekly Revenue" subtitle={`${lkr(stats.weekSales)} in total over the last 7 days`}>
          <ColumnChart data={stats.days} caption="Daily revenue across stores" />
        </Panel>

        <Panel title="Payment Breakdown" subtitle="Last 7 days settlement methods">
          <BarList
            max={payTotal}
            data={[
              {
                key: 'cash',
                label: 'Cash',
                icon: <Banknote className="size-4 text-slate-400" />,
                value: stats.pay.cash,
                valueText: `${((stats.pay.cash / payTotal) * 100).toFixed(0)}% · ${lkrCompact(stats.pay.cash)}`,
              },
              {
                key: 'card',
                label: 'Card (POS)',
                icon: <CreditCard className="size-4 text-slate-400" />,
                value: stats.pay.card,
                valueText: `${((stats.pay.card / payTotal) * 100).toFixed(0)}% · ${lkrCompact(stats.pay.card)}`,
              },
              {
                key: 'bank',
                label: 'Bank Transfer',
                icon: <Building className="size-4 text-slate-400" />,
                value: stats.pay.bank,
                valueText: `${((stats.pay.bank / payTotal) * 100).toFixed(0)}% · ${lkrCompact(stats.pay.bank)}`,
              },
              {
                key: 'cheque',
                label: 'Cheque',
                icon: <Receipt className="size-4 text-slate-400" />,
                value: stats.pay.cheque,
                valueText: `${((stats.pay.cheque / payTotal) * 100).toFixed(0)}% · ${lkrCompact(stats.pay.cheque)}`,
              },
              {
                key: 'credit',
                label: 'Customer Credit',
                icon: <Wallet className="size-4 text-slate-400" />,
                value: stats.pay.credit,
                valueText: `${((stats.pay.credit / payTotal) * 100).toFixed(0)}% · ${lkrCompact(stats.pay.credit)}`,
              },
            ]}
          />
        </Panel>
      </div>

      {/* Best Sellers & Running Low Row */}
      <div className="mt-3 grid gap-3 xl:grid-cols-3">
        <Panel title="Top Materials Sold" subtitle="Last 7 days by volume & revenue">
          {stats.top.length ? (
            <BarList
              data={stats.top.map(([id, t]) => ({
                key: id,
                label: t.name,
                sub: `${Math.round(t.qty * 10) / 10} ${unitShort(t.unit)}s sold`,
                icon: (
                  <span className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-lg text-base">
                    <ProductImage src={t.imageUrl} />
                  </span>
                ),
                value: t.revenue,
                valueText: lkrCompact(t.revenue),
              }))}
            />
          ) : (
            <EmptyState icon={ShoppingBag} title="No sales yet" />
          )}
        </Panel>

        <Panel
          title="Stock Alert"
          subtitle="At or below reorder level in a store"
          actions={
            low.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => go('purchasing')}>
                Reorder
                <ArrowRight className="size-3.5" />
              </Button>
            )
          }
        >
          {low.length ? (
            <ul className="-mx-1 max-h-72 space-y-1 overflow-y-auto">
              {low.slice(0, 8).map(({ p, o, qty }) => (
                <li key={p.id + o.id} className="flex items-center gap-3 rounded-xl px-1 py-1.5">
                  <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/80 text-lg shadow-sm">
                    <ProductImage src={p.imageUrl} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-800">{p.name}</div>
                    <div className="text-xs text-slate-500">
                      {p.brand} · {o.shortName}
                    </div>
                  </div>
                  <Badge tone={qty === 0 ? 'bad' : 'warn'}>
                    {qty === 0 ? 'Sold out' : `${qty} ${unitShort(p.baseUnit)}s left`}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={PackageCheck} title="All stock levels healthy" />
          )}
        </Panel>

        <Panel
          title="Recent Invoices"
          subtitle="Latest counter sales"
          actions={
            <Button size="sm" variant="ghost" onClick={() => go('sales')}>
              All Sales
              <ArrowRight className="size-3.5" />
            </Button>
          }
        >
          <div className="space-y-1 divide-y divide-brand-100/60">
            {stats.recent.map((o) => (
              <button
                key={o.id}
                onClick={() => setOpen(o)}
                className="flex w-full items-center justify-between gap-3 py-2 text-left text-xs transition-colors hover:bg-white/40"
              >
                <div className="min-w-0">
                  <div className="truncate font-mono font-bold text-slate-900">{o.invoiceNo}</div>
                  <div className="truncate text-slate-500">
                    {o.customerName ?? 'Walk-in'} · {time(o.createdAt)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-slate-900">{lkr(o.total)}</div>
                  <PaymentBadge order={o} />
                </div>
              </button>
            ))}
          </div>
        </Panel>
      </div>

      {open && <ReceiptModal order={open} onClose={() => setOpen(null)} />}
    </div>
  );
};
