import { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  ClipboardList,
  Clock,
  FileText,
  Files,
  HardDrive,
  History,
  Landmark,
  LayoutDashboard,
  Package,
  Receipt,
  Search,
  Settings as SettingsIcon,
  Tag,
  Truck,
  Users,
  Wallet,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { Shell, type NavItem } from '../../components/Shell';
import { useStore } from '../../context/StoreContext';
import type { AdminTab } from './shared';
import { Dashboard } from './Dashboard';
import { SalesReport } from './SalesReport';
import { Products } from './Products';
import { Customers } from './Customers';
import { CashUps } from './CashUps';
import { Labels } from './Labels';
import { Papers } from '../../components/Papers';
import { Drive } from './Drive';
import { Settings } from './Settings';
import { Accounts } from './Accounts';
import { TaxPortal } from './TaxPortal';
import { MonthlyReports } from './MonthlyReports';
import { Suppliers } from './Suppliers';
import { Warehouse } from './Warehouse';
import { Purchasing } from './Purchasing';
import { PendingBills } from '../cashier/PendingBills';
import { GlobalSearch, useSearchHotkey } from '../../components/GlobalSearch';
import { BillHistory } from '../../components/BillHistory';
import { SyncBadge, ThemeButton } from '../../components/DeviceSettings';
import { isOpenPo, reorderLevelOf } from '../../lib/purchasing';

export default function AdminPortal() {
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [store, setStore] = useState('all');
  const [lowOnly, setLowOnly] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { products, orders, outlets, settings, purchaseOrders } = useStore();
  useSearchHotkey(setSearchOpen);

  const retail = useMemo(() => outlets.filter((o) => !o.isWarehouse), [outlets]);

  const lowCount = useMemo(
    () => products.filter((p) => retail.some((o) => (p.stock[o.id] ?? 0) <= reorderLevelOf(p, settings))).length,
    [products, retail, settings]
  );

  const pendingBillsCount = useMemo(() => orders.filter((o) => o.status === 'pending').length, [orders]);
  const awaitingDelivery = useMemo(() => purchaseOrders.filter(isOpenPo).length, [purchaseOrders]);

  const nav: NavItem<AdminTab>[] = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'pending', label: 'Unpaid Bills', icon: Clock, badge: pendingBillsCount || undefined },
    { id: 'sales', label: 'Sales Report', icon: Receipt },
    { id: 'papers', label: 'Invoices & Quotes', icon: Files },
    { id: 'history', label: 'Bill History', icon: History },
    { id: 'accounts', label: 'Accounts & P&L', icon: Calculator },
    { id: 'tax', label: 'Tax & IRD Portal', icon: Landmark },
    { id: 'reports', label: 'Monthly Reports', icon: FileText },
    { id: 'products', label: 'Products & Stock', icon: Package, badge: lowCount || undefined },
    { id: 'warehouse', label: 'Warehouse', icon: WarehouseIcon },
    { id: 'purchasing', label: 'Purchasing', icon: ClipboardList, badge: awaitingDelivery || undefined },
    { id: 'suppliers', label: 'Suppliers', icon: Truck },
    { id: 'customers', label: 'Customers & Credit', icon: Users },
    { id: 'shifts', label: 'Cash-ups', icon: Wallet },
    { id: 'labels', label: 'Price Labels', icon: Tag },
    { id: 'drive', label: 'Drive', icon: HardDrive },
    { id: 'settings', label: 'Settings & Units', icon: SettingsIcon },
  ];

  const go = (t: AdminTab, opts?: { lowOnly?: boolean }) => {
    setLowOnly(!!opts?.lowOnly);
    setTab(t);
  };

  // Each page starts at the top when you switch tabs.
  useEffect(() => {
    document.querySelector('main > div')?.scrollTo({ top: 0 });
  }, [tab]);

  const topBar = (
    <div className="glass flex h-full items-center justify-between gap-3 rounded-3xl px-3 py-2 sm:px-4 sm:py-2.5">
      <div className="flex min-w-0 items-center gap-3">
        <div className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-600 to-brand-700 text-sm font-bold text-white shadow-sm sm:flex">
          LH
        </div>
        <div className="min-w-0 leading-tight">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-bold text-slate-900">{settings.businessName} Admin</span>
            <span className="hidden shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 md:inline-flex">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              Live
            </span>
          </div>
          <div className="truncate text-[11px] text-slate-500">
            {retail.map((o) => o.shortName).join(' & ')} · {products.length} materials
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          onClick={() => setSearchOpen(true)}
          className="flex h-9 items-center gap-2 rounded-2xl bg-white/80 px-2.5 text-xs font-semibold text-slate-600 shadow-sm ring-1 ring-brand-100 transition-colors hover:bg-white hover:text-brand-700 sm:px-3"
          aria-label="Search"
        >
          <Search className="size-4 text-brand-500" />
          <span className="hidden md:inline">Search</span>
        </button>
        <SyncBadge />
        <ThemeButton />
      </div>
    </div>
  );

  return (
    <>
      <Shell nav={nav} active={tab} onNavigate={(t) => go(t)} subtitle="Owner Portal" roleLabel="Owner · Administrator" topBar={topBar}>
        {tab === 'dashboard' && <Dashboard store={store} setStore={setStore} go={go} />}
        {tab === 'pending' && <PendingBills />}
        {tab === 'sales' && <SalesReport store={store} setStore={setStore} />}
        {tab === 'papers' && <Papers />}
        {tab === 'history' && <BillHistory />}
        {tab === 'accounts' && <Accounts store={store} setStore={setStore} />}
        {tab === 'tax' && <TaxPortal store={store} setStore={setStore} />}
        {tab === 'reports' && <MonthlyReports store={store} setStore={setStore} />}
        {tab === 'products' && <Products initialLowOnly={lowOnly} />}
        {tab === 'warehouse' && <Warehouse go={go} />}
        {tab === 'purchasing' && <Purchasing />}
        {tab === 'suppliers' && <Suppliers />}
        {tab === 'customers' && <Customers />}
        {tab === 'shifts' && <CashUps />}
        {tab === 'labels' && <Labels />}
        {tab === 'drive' && <Drive />}
        {tab === 'settings' && <Settings />}
      </Shell>

      <GlobalSearch
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectProduct={() => go('products')}
        onSelectCustomer={() => go('customers')}
        onSelectSupplier={() => go('suppliers')}
        onOpen={(page) => go(page === 'papers' ? 'papers' : page === 'expenses' ? 'accounts' : 'purchasing')}
      />
    </>
  );
}
