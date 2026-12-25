import { useState } from 'react';
import { EyeOff, FileText, KeyRound, Landmark } from 'lucide-react';
import { Shell, type NavItem } from '../components/Shell';
import { SyncBadge, ThemeButton } from '../components/DeviceSettings';
import { PageHeader, Panel, Toggle, useToast } from '../components/ui';
import { useActions, useStore } from '../context/StoreContext';
import { SUPER } from '../data/shops';
import { AccessPanel } from './admin/AccessPanel';
import { MonthlyReports } from './admin/MonthlyReports';
import { adminPage, ShopView } from './admin/shared';
import { ShopSwitch, useShops } from './admin/ShopSwitch';
import { TaxPortal } from './admin/TaxPortal';

type Tab = 'tax' | 'monthly' | 'tills' | 'password';
const NAV: NavItem<Tab>[] = [
  { id: 'tax', label: 'Tax & IRD', icon: Landmark },
  { id: 'monthly', label: 'Monthly Tax Return', icon: FileText },
  { id: 'tills', label: 'Till Totals', icon: EyeOff },
  { id: 'password', label: 'Password', icon: KeyRound },
];

const TillTotals = () => {
  const { settings } = useStore();
  const { updateSettings } = useActions();
  const toast = useToast();
  const shops = useShops();
  const hidden = settings.hideTotalsAt ?? [];
  return (
    <div className={adminPage}>
      <PageHeader title="Till Totals" subtitle="Keep a shop's takings private from its staff." />
      <div className="max-w-xl">
        <Panel title="Hide sales totals on the till">
          <div className="space-y-4">
            {shops.map((s) => (
              <Toggle
                key={s.id}
                label={s.name}
                checked={hidden.includes(s.id)}
                onChange={(on) => {
                  updateSettings({ hideTotalsAt: on ? [...hidden, s.id] : hidden.filter((id) => id !== s.id) });
                  toast(on ? `Totals hidden at ${s.name}` : `Totals shown at ${s.name}`);
                }}
              />
            ))}
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Staff still see each bill, but no takings, and count the drawer without being told what it should hold. The Admin portal always shows
            the true totals and any cash difference, under Cash-ups.
          </p>
        </Panel>
      </div>
    </div>
  );
};

/** The tax pages and what the tills show, at /super with their own password. Their figures are the recorded sales and expenses. */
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
        roleLabel="Tax & tills"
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
        {tab === 'tills' && <TillTotals />}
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
