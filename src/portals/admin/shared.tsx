import React from 'react';
import type { Order } from '../../types/pos';
import { useStore } from '../../context/StoreContext';
import { startOfDay } from '../../lib/format';
import { keepUpload } from '../../lib/auth';
import { Segmented } from '../../components/ui';

export type Period = 'today' | '7d' | '30d' | 'all';
export type AdminTab =
  | 'dashboard'
  | 'pending'
  | 'sales'
  | 'history'
  | 'products'
  | 'purchasing'
  | 'suppliers'
  | 'customers'
  | 'accounts'
  | 'tax'
  | 'reports'
  | 'shifts'
  | 'labels'
  | 'drive'
  | 'papers'
  | 'warehouse'
  | 'settings';

export const PERIODS: { value: Period; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'all', label: 'All time' },
];

export const periodStart = (p: Period): number => {
  if (p === 'all') return 0;
  const d = startOfDay(new Date());
  if (p === '7d') d.setDate(d.getDate() - 6);
  if (p === '30d') d.setDate(d.getDate() - 29);
  return d.getTime();
};

export const inPeriod = (o: Order, from: number) => new Date(o.createdAt).getTime() >= from;

/** "all" or a store id. */
export const StoreSwitch: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const { outlets } = useStore();
  return (
    <Segmented
      size="sm"
      value={value}
      onChange={onChange}
      options={[
        { value: 'all', label: 'All stores' },
        ...outlets.filter((o) => !o.isWarehouse).map((o) => ({ value: o.id, label: o.shortName })),
      ]}
    />
  );
};

/** Downloads the file and saves a copy under Reports in Google Drive (not for blank templates). */
export const downloadCsv = (filename: string, rows: (string | number)[][], keep = true) => {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const file = new File(['\ufeff' + csv], filename, { type: 'text/csv;charset=utf-8' });
  if (keep) keepUpload(file, 'reports');
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

export const adminPage = 'h-full overflow-y-auto px-3 pb-8 lg:p-0 lg:pr-1 lg:pb-3';
