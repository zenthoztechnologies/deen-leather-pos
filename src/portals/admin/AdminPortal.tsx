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
import { cx } from '../../components/ui';
import { letterheadOf } from '../../lib/documents';
import { useStore } from '../../context/StoreContext';
import { ShopView, type AdminTab } from './shared';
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

  const shops = useMemo(() => outlets.filter((o) => !o.isWarehouse).map((o) => ({ id: o.id, name: o.brand ?? o.shortName, logo: letterheadOf(o, settings).logo })), [outlets, settings]);
  const shop = shops.find((o) => o.id === store);
  const retail = useMemo(() => outlets.filter((o) => !o.isWarehouse && (store === 'all' || o.id === store)), [outlets, store]);

  const lowCount = useMemo(
    () => products.filter((p) => retail.some((o) => (p.stock[o.id] ?? 0) <= reorderLevelOf(p, settings))).length,
    [products, retail, settings]
  );

  const pendingBillsCount = useMemo(() => orders.filter((o) => o.status === 'pending' && (store === 'all' || o.outletId === store)).length, [orders, store]);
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
      <div className="hidden min-w-0 flex-1 items-center gap-3 md:flex">
        {!shop && (<div className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-600 to-brand-700 text-sm font-bold text-white shadow-sm sm:flex">
          LH
        </div>)}
        <div className="min-w-0 leading-tight">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-bold text-slate-900">{shop?.name ?? 'Leather House'}</span>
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

      <div role="tablist" aria-label="Shop" className="flex shrink-0 gap-1 rounded-2xl bg-white/55 p-1 ring-1 ring-brand-100/80">
        {[{ id: 'all', name: 'All', logo: '' }, ...shops].map((o) => (
          <button
            key={o.id}
            role="tab"
            aria-selected={o.id === store}
            aria-label={o.id === 'all' ? 'All shops' : o.name}
            onClick={() => setStore(o.id)}
            className={cx(
              'flex h-9 min-w-9 items-center justify-center gap-2 rounded-xl px-1.5 text-xs font-semibold whitespace-nowrap transition-colors lg:px-3',
              o.id === store ? 'bg-white text-brand-700 shadow-sm ring-1 ring-brand-300' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            {o.logo && <img src={o.logo} alt="" className="size-6 rounded-md object-contain" />}
            <span className={cx(o.logo && 'hidden lg:inline')}>{o.name}</span>
          </button>
        ))}
      </div>

      <div className="flex min-w-0 shrink-0 items-center justify-end gap-2 md:flex-1">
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
    <ShopView.Provider value={store}>
      <Shell brand={shop} nav={nav} active={tab} onNavigate={(t) => go(t)} subtitle="Owner Portal" roleLabel="Owner · Administrator" topBar={topBar}>
        {tab === 'dashboard' && <Dashboard go={go} />}
        {tab === 'pending' && <PendingBills outletId={shop?.id} />}
        {tab === 'sales' && <SalesReport />}
        {tab === 'papers' && <Papers />}
        {tab === 'history' && <BillHistory />}
        {tab === 'accounts' && <Accounts />}
        {tab === 'tax' && <TaxPortal />}
        {tab === 'reports' && <MonthlyReports />}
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
    </ShopView.Provider>
  );
}
