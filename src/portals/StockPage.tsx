import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Boxes, PackageSearch, Search } from 'lucide-react';
import type { StockMove } from '../types/pos';
import type { StockView } from '../lib/stockView';
import { dateTime } from '../lib/format';
import { cx, EmptyState, Logo, Panel, ProductImage, Segmented } from '../components/ui';

/*
 * What is in each shop and the warehouse, and who moved it. Opens with the link alone (/stock#key), so it
 * only shows what the server keeps for it: no prices or customers, and nothing can be changed here.
 */

const EVERY = 30_000;
const PAGE = 60;

const KIND: Record<StockMove['kind'], string> = {
  sold: 'Sold',
  billChanged: 'Bill changed',
  billDeleted: 'Bill deleted',
  moved: 'Moved',
  delivery: 'Delivery',
  counted: 'Count corrected',
  added: 'Stock added',
  removed: 'Stock taken off',
  edited: 'Product edited',
};

const useStock = () => {
  const [view, setView] = useState<StockView | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const res = await fetch('/api/stock', { headers: { 'X-Stock-Key': window.location.hash.slice(1) }, signal: AbortSignal.timeout(20_000) });
        const reply = (await res.json()) as StockView & { error?: string };
        if (!res.ok) {
          if (res.status === 403) setView(null);
          return setError(reply.error ?? 'The stock did not load');
        }
        setView(reply);
        setError('');
      } catch {
        setError('No internet connection');
      }
    };
    void load();
    const timer = window.setInterval(load, EVERY);
    document.addEventListener('visibilitychange', load);
    window.addEventListener('hashchange', load);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
      window.removeEventListener('hashchange', load);
    };
  }, []);
  return { view, error };
};

export default function StockPage() {
  const { view, error } = useStock();
  const [tab, setTab] = useState<'stock' | 'moves'>('stock');
  const [place, setPlace] = useState('all');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const dq = useDeferredValue(q.trim().toLowerCase());
  const name = (id?: string) => view?.places.find((p) => p.id === id)?.name ?? '';

  const products = useMemo(
    () => (view?.products ?? []).filter((p) => (!dq || `${p.name} ${p.colour ?? ''}`.toLowerCase().includes(dq)) && (place === 'all' || p.stock[place] > 0)),
    [view, dq, place]
  );
  const moves = useMemo(
    () => (view?.moves ?? []).filter((m) => (!dq || m.name.toLowerCase().includes(dq)) && (place === 'all' || m.from === place || m.to === place)),
    [view, dq, place]
  );
  const shown = tab === 'stock' ? products.length : moves.length;

  return (
    <div className="h-dvh overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-4 p-3 pb-10 sm:p-5">
        <header className="flex items-center justify-between gap-3 pt-1">
          <Logo subtitle="Stock" />
          {view && error && <span className="text-xs font-semibold text-amber-700">{error}</span>}
        </header>

        {!view ? (
          <Panel>{error ? <EmptyState icon={PackageSearch} title={error} /> : <p className="py-10 text-center text-sm text-slate-500">Loading…</p>}</Panel>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                value={tab}
                onChange={(t) => {
                  setTab(t);
                  setLimit(PAGE);
                }}
                options={[
                  { value: 'stock', label: 'In stock' },
                  { value: 'moves', label: 'What moved' },
                ]}
              />
              <Segmented value={place} onChange={setPlace} options={[{ value: 'all', label: 'All' }, ...view.places.map((p) => ({ value: p.id, label: p.name }))]} />
            </div>

            <Panel padded={false}>
              <div className="border-b border-brand-100/60 p-3 sm:p-4">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-400" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Product or colour" aria-label="Search products" className="field pl-10" />
                </div>
              </div>

              <ul className="divide-y divide-brand-100/60">
                {tab === 'stock' &&
                  products.slice(0, limit).map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 sm:flex-nowrap sm:px-5">
                      <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/80">
                        <ProductImage src={p.image} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-900">{p.name}</div>
                        {p.colour && <div className="text-xs text-slate-500">{p.colour}</div>}
                      </div>
                      <dl className="grid w-full grid-cols-3 gap-2 sm:w-96">
                        {view.places.map((o) => {
                          const qty = p.stock[o.id] ?? 0;
                          return (
                            <div key={o.id} className={cx('rounded-xl px-2 py-1.5 text-center', place === o.id ? 'bg-brand-50 ring-1 ring-brand-200' : 'bg-white/60')}>
                              <dt className="truncate text-[11px] font-medium text-slate-500">{o.name}</dt>
                              <dd className={cx('text-sm font-bold tabular-nums', qty <= 0 ? 'text-rose-600' : !o.warehouse && qty <= p.low ? 'text-amber-700' : 'text-slate-900')}>
                                {qty > 0 ? `${qty} ${p.unit}` : 'None'}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    </li>
                  ))}

                {tab === 'moves' &&
                  moves.slice(0, limit).map((m) => (
                    <li key={m.id} className="flex items-start justify-between gap-4 px-3 py-3 sm:px-5">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900">{m.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-slate-600">
                          {KIND[m.kind]}
                          {m.from && m.to ? (
                            <>
                              : {name(m.from)} <ArrowRight className="size-3.5" aria-label="to" /> {name(m.to)}
                            </>
                          ) : (
                            <> at {name(m.from ?? m.to)}</>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          By {m.by} · {dateTime(m.at)}
                        </div>
                      </div>
                      <div className={cx('shrink-0 text-sm font-bold tabular-nums', m.from && m.to ? 'text-slate-900' : m.to ? 'text-emerald-700' : 'text-rose-700')}>
                        {m.from && m.to ? '' : m.to ? '+' : '−'}
                        {m.qty} {m.unit}
                      </div>
                    </li>
                  ))}
              </ul>
              {shown === 0 && <EmptyState icon={Boxes} title={tab === 'stock' ? 'No products found' : 'Nothing has moved yet'} />}
              {shown > limit && (
                <div className="border-t border-brand-100/60 p-3 text-center">
                  <button onClick={() => setLimit(limit + PAGE)} className="rounded-xl px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-white/70">
                    Show more
                  </button>
                </div>
              )}
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}
