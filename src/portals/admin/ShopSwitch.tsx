import React, { useMemo } from 'react';
import { useStore } from '../../context/StoreContext';
import { letterheadOf } from '../../lib/documents';
import { cx } from '../../components/ui';

export const useShops = () => {
  const { outlets, settings } = useStore();
  return useMemo(
    () => outlets.filter((o) => !o.isWarehouse).map((o) => ({ id: o.id, name: o.brand ?? o.shortName, logo: letterheadOf(o, settings).logo })),
    [outlets, settings]
  );
};

/** All, or one shop. */
export const ShopSwitch: React.FC<{ value: string; onChange: (id: string) => void }> = ({ value, onChange }) => {
  const shops = useShops();
  return (
    <div role="tablist" aria-label="Shop" className="flex shrink-0 gap-1 rounded-2xl bg-white/55 p-1 ring-1 ring-brand-100/80">
      {[{ id: 'all', name: 'All', logo: '' }, ...shops].map((o) => (
        <button
          key={o.id}
          role="tab"
          aria-selected={o.id === value}
          aria-label={o.id === 'all' ? 'All shops' : o.name}
          onClick={() => onChange(o.id)}
          className={cx(
            'flex h-9 min-w-9 items-center justify-center gap-2 rounded-xl px-1.5 text-xs font-semibold whitespace-nowrap transition-colors lg:px-3',
            o.id === value ? 'bg-white text-brand-700 shadow-sm ring-1 ring-brand-300' : 'text-slate-600 hover:text-slate-900'
          )}
        >
          {o.logo && <img src={o.logo} alt="" className="size-6 rounded-md object-contain" />}
          <span className={cx(o.logo && 'hidden lg:inline')}>{o.name}</span>
        </button>
      ))}
    </div>
  );
};
