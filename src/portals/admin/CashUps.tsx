import React, { useMemo } from 'react';
import { Clock, Wallet } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { date, lkr, time } from '../../lib/format';
import { summarizeShift } from '../../lib/totals';
import { Avatar, Badge, EmptyState, PageHeader, Panel } from '../../components/ui';
import { initials } from '../../lib/format';
import { adminPage, useShopView } from './shared';

export const CashUps: React.FC = () => {
  const store = useShopView();
  const { shifts: allShifts, orders, outlets } = useStore();
  const shifts = useMemo(() => (store === 'all' ? allShifts : allShifts.filter((s) => s.outletId === store)), [allShifts, store]);
  const outletName = (id: string) => outlets.find((o) => o.id === id)?.shortName ?? '';

  const open = shifts.filter((s) => !s.closedAt);
  const closed = useMemo(() => shifts.filter((s) => s.closedAt).sort((a, b) => b.closedAt!.localeCompare(a.closedAt!)), [shifts]);

  return (
    <div className={adminPage}>
      <PageHeader title="Cash-ups" subtitle="Check each till’s cash at the end of every shift." />

      {open.length > 0 && (
        <div className="mb-4 grid gap-3 md:grid-cols-2">
          {open.map((s) => {
            const sum = summarizeShift(s, orders);
            return (
              <div key={s.id} className="glass rounded-3xl p-5">
                <div className="flex items-center gap-3">
                  <Avatar text={initials(s.cashierName)} className="size-11" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900">{s.cashierName}</div>
                    <div className="flex items-center gap-1 text-xs text-slate-500">
                      <Clock className="size-3" />
                      {outletName(s.outletId)} · open since {time(s.openedAt)}
                      {new Date(s.openedAt).toDateString() !== new Date().toDateString() && ` on ${date(s.openedAt)}`}
                    </div>
                  </div>
                  <Badge tone="good">
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    Open now
                  </Badge>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  {[
                    ['Sales', lkr(sum.sales)],
                    ['Cash taken', lkr(sum.cash)],
                    ['Should be in drawer', lkr(sum.expectedCash)],
                  ].map(([l, v]) => (
                    <div key={l} className="tile rounded-2xl px-2 py-2.5">
                      <div className="text-[11px] font-semibold text-slate-500">{l}</div>
                      <div className="mt-0.5 text-sm font-bold text-slate-900">{v}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Panel padded={false} className="overflow-hidden" title="Closed shifts">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-y border-brand-100/70 bg-white/40 text-left text-xs font-semibold text-slate-500">
                <th className="px-5 py-3">Date</th>
                <th className="px-3 py-3">Store</th>
                <th className="px-3 py-3">Cashier</th>
                <th className="px-3 py-3 text-right">Sales</th>
                <th className="px-3 py-3 text-right">Expected cash</th>
                <th className="px-3 py-3 text-right">Counted</th>
                <th className="px-5 py-3 text-right">Difference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-100/50">
              {closed.map((s) => {
                const sum = summarizeShift(s, orders);
                const expected = s.expectedCash ?? sum.expectedCash;
                const diff = Math.round(((s.countedCash ?? 0) - expected) * 100) / 100;
                return (
                  <tr key={s.id} className="transition-colors hover:bg-white/50">
                    <td className="px-5 py-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-800">{date(s.openedAt)}</div>
                      <div className="text-xs text-slate-500">
                        {time(s.openedAt)} – {time(s.closedAt!)}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-600">{outletName(s.outletId)}</td>
                    <td className="px-3 py-3 text-slate-700">{s.cashierName}</td>
                    <td className="px-3 py-3 text-right font-semibold whitespace-nowrap text-slate-800 tabular-nums">{lkr(sum.sales)}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap text-slate-600 tabular-nums">{lkr(expected)}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap text-slate-600 tabular-nums">{lkr(s.countedCash ?? 0)}</td>
                    <td className="px-5 py-3 text-right">
                      {diff === 0 ? (
                        <Badge tone="good">Balanced</Badge>
                      ) : (
                        <Badge tone={diff < 0 ? 'bad' : 'warn'}>
                          {diff < 0 ? 'Short' : 'Over'} {lkr(Math.abs(diff))}
                        </Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {closed.length === 0 && <EmptyState icon={Wallet} title="No closed shifts yet" />}
      </Panel>
    </div>
  );
};
