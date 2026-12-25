import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { StockMove } from '../types/pos';
import type { StockView } from '../lib/stockView';
import { dateTime } from '../lib/format';
import { cx } from './ui';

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

/** One stock movement: what, where, how much and who. */
export const MoveRow: React.FC<{ move: StockView['moves'][number]; places: StockView['places'] }> = ({ move: m, places }) => {
  const name = (id?: string) => places.find((p) => p.id === id)?.name ?? '';
  return (
    <li className="flex items-start justify-between gap-4 px-3 py-3 sm:px-5">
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
  );
};
