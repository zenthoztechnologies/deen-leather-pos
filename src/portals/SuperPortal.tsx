import { useState } from 'react';
import { FileText, KeyRound, Landmark } from 'lucide-react';
import { Shell, type NavItem } from '../components/Shell';
import { SyncBadge, ThemeButton } from '../components/DeviceSettings';
import { PageHeader } from '../components/ui';
import { SUPER } from '../data/shops';
import { AccessPanel } from './admin/AccessPanel';
import { MonthlyReports } from './admin/MonthlyReports';
import { adminPage, ShopView } from './admin/shared';
import { ShopSwitch, useShops } from './admin/ShopSwitch';
import { TaxPortal } from './admin/TaxPortal';

type Tab = 'tax' | 'monthly' | 'password';
const NAV: NavItem<Tab>[] = [
  { id: 'tax', label: 'Tax & IRD', icon: Landmark },
  { id: 'monthly', label: 'Monthly Tax Return', icon: FileText },
  { id: 'password', label: 'Password', icon: KeyRound },
];

/** The tax pages, at /super with their own password. Their figures are the recorded sales and expenses. */
export default function SuperPortal() {
  const [tab, setTab] = useState<Tab>('tax');
  const [store, setStore] = useState('all');
  const shop = useShops().find((o) => o.id === store);

  return (
    <ShopView.Provider value={store}>
      <Shell
        brand={shop}
        nav={NAV}
        active={tab}
        onNavigate={setTab}
        subtitle="Super Admin"
        roleLabel="Tax"
        topBar={
          <div className="glass flex h-full items-center justify-between gap-3 rounded-3xl px-3 py-2 sm:px-4 sm:py-2.5">
            <ShopSwitch value={store} onChange={setStore} />
            <div className="flex items-center gap-2">
              <SyncBadge />
              <ThemeButton />
            </div>
          </div>
        }
      >
        {tab === 'tax' && <TaxPortal />}
        {tab === 'monthly' && <MonthlyReports taxOnly />}
        {tab === 'password' && (
          <div className={adminPage}>
            <PageHeader title="Password" subtitle="Opens this page only. The Admin portal cannot see or change it." />
            <div className="max-w-xl">
              <AccessPanel logins={[SUPER]} />
            </div>
          </div>
        )}
      </Shell>
    </ShopView.Provider>
  );
}
