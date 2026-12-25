import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Files, History, Receipt, Search, Settings as SettingsIcon, ShoppingBag, Users, Wallet } from 'lucide-react';
import { Shell, type NavItem } from '../../components/Shell';
import { useStore, useTill } from '../../context/StoreContext';
import { time } from '../../lib/format';
import { CartProvider, useCartDispatch } from './cart';
import { Sell } from './Sell';
import { CashierCustomers, CashierSettings, SalesToday, ShiftPage, StartShift } from './CashierPages';
import { PendingBills } from './PendingBills';
import { Papers } from '../../components/Papers';
import { BillHistory } from '../../components/BillHistory';
import { SyncBadge, ThemeButton } from '../../components/DeviceSettings';
import { GlobalSearch, useSearchHotkey } from '../../components/GlobalSearch';

type Tab = 'sell' | 'pending' | 'sales' | 'history' | 'papers' | 'customers' | 'shift' | 'settings';

const LiveClock: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="text-right leading-tight">
      <div className="text-sm font-bold text-slate-900">
        {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true })}
      </div>
      <div className="text-[11px] text-slate-500">{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}</div>
    </div>
  );
};

/** Search lives inside the cart provider so picking a customer can attach them to the bill. */
const CashierSearch: React.FC<{ open: boolean; onClose: () => void; goSell: () => void; goPapers: () => void }> = ({ open, onClose, goSell, goPapers }) => {
  const dispatch = useCartDispatch();
  return (
    <GlobalSearch
      open={open}
      onClose={onClose}
      onSelectProduct={goSell}
      onOpen={goPapers}
      onSelectCustomer={(c) => {
        dispatch({ type: 'customer', customerId: c.id });
        goSell();
      }}
    />
  );
};

export default function CashierPortal() {
  const [tab, setTab] = useState<Tab>('sell');
  const [searchOpen, setSearchOpen] = useState(false);
  const { orders } = useStore();
  const { outlet, shift } = useTill();
  useSearchHotkey(setSearchOpen);

  const pendingCount = useMemo(() => orders.filter((o) => o.status === 'pending' && o.outletId === outlet.id).length, [orders, outlet.id]);

  const nav: NavItem<Tab>[] = [
    { id: 'sell', label: 'Counter POS', icon: ShoppingBag },
    { id: 'pending', label: 'Unpaid Bills', icon: Clock, badge: pendingCount || undefined },
    { id: 'sales', label: 'Sales Today', icon: Receipt },
    { id: 'history', label: 'History', icon: History },
    { id: 'papers', label: 'Invoices', icon: Files },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'shift', label: 'Cash Shift', icon: Wallet },
    { id: 'settings', label: 'Settings', icon: SettingsIcon },
  ];

  const topBar = (
    <div className="glass flex h-full items-center gap-3 rounded-3xl px-3 py-2 sm:px-4 sm:py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 font-bold text-amber-800 sm:flex">{(outlet.brand ?? outlet.shortName).split(' ').map((w) => w[0]).join('').slice(0, 2)}</div>
        <div className="min-w-0 leading-tight">
          <div className="truncate text-sm font-bold text-slate-900">
            <span className="sm:hidden">{outlet.shortName}</span>
            <span className="hidden sm:inline">{outlet.brand ?? outlet.shortName}</span>
          </div>
          <div className="flex items-center gap-1 truncate text-[11px] text-slate-500">
            {shift ? (
              <>
                <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
                <span className="truncate">Shift open since {time(shift.openedAt)}</span>
              </>
            ) : (
              <>
                <Clock className="size-3 shrink-0 text-amber-500" />
                <span>No shift open</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2">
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
        <div className="hidden xl:block">
          <LiveClock />
        </div>
      </div>
    </div>
  );

  return (
    <CartProvider>
      <Shell nav={nav} active={tab} onNavigate={setTab} subtitle="Till" roleLabel="Cashier" variant="rail" topBar={topBar}>
        {tab === 'settings' ? (
          <CashierSettings />
        ) : tab === 'history' ? (
          <BillHistory outletId={outlet.id} onNewBill={() => setTab('sell')} />
        ) : tab === 'papers' ? (
          <Papers outletId={outlet.id} />
        ) : !shift ? (
          <StartShift />
        ) : tab === 'sell' ? (
          <Sell />
        ) : tab === 'pending' ? (
          <PendingBills outletId={outlet.id} onStartSale={() => setTab('sell')} />
        ) : tab === 'sales' ? (
          <SalesToday />
        ) : tab === 'customers' ? (
          <CashierCustomers onStartSale={() => setTab('sell')} />
        ) : (
          <ShiftPage />
        )}
      </Shell>

      <CashierSearch open={searchOpen} onClose={() => setSearchOpen(false)} goSell={() => setTab('sell')} goPapers={() => setTab('papers')} />
    </CartProvider>
  );
}
