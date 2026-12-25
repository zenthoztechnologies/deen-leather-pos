import { useMemo, useState } from 'react';
import { ArrowRightLeft, Boxes } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useAuth } from '../context/AuthContext';
import { Shell, type NavItem } from '../components/Shell';
import { MoveRow } from '../components/MoveRow';
import { SyncBadge, ThemeButton } from '../components/DeviceSettings';
import { EmptyState, PageHeader, Panel } from '../components/ui';
import { makeStockView } from '../lib/stockView';
import { adminPage } from './admin/shared';
import { Warehouse } from './admin/Warehouse';

type Tab = 'stock' | 'moves';
const NAV: NavItem<Tab>[] = [
  { id: 'stock', label: 'Stock', icon: Boxes },
  { id: 'moves', label: 'What moved', icon: ArrowRightLeft },
];

const Moves = () => {
  const store = useStore();
  const { user } = useAuth();
  const { places, moves } = useMemo(() => makeStockView(store), [store]);
  const mine = moves.filter((m) => m.from === user?.outletId || m.to === user?.outletId);
  return (
    <div className={adminPage}>
      <PageHeader title="What moved" subtitle="In and out of the warehouse, newest first" />
      <Panel padded={false}>
        <ul className="divide-y divide-brand-100/60">
          {mine.map((m) => (
            <MoveRow key={m.id} move={m} places={places} />
          ))}
        </ul>
        {mine.length === 0 && <EmptyState icon={Boxes} title="Nothing has moved yet" />}
      </Panel>
    </div>
  );
};

/** For the warehouse staff: count stock, send it to the shops and receive deliveries. No costs or sales. */
export default function WarehousePortal() {
  const [tab, setTab] = useState<Tab>('stock');
  return (
    <Shell
      nav={NAV}
      active={tab}
      onNavigate={setTab}
      subtitle="Warehouse"
      roleLabel="Stock"
      topBar={
        <div className="glass flex h-full items-center justify-between gap-3 rounded-3xl px-3 py-2 sm:px-4 sm:py-2.5">
          <span className="truncate text-sm font-bold text-slate-900">Leather House Warehouse</span>
          <div className="flex items-center gap-2">
            <SyncBadge />
            <ThemeButton />
          </div>
        </div>
      }
    >
      {tab === 'stock' ? <Warehouse /> : <Moves />}
    </Shell>
  );
}
