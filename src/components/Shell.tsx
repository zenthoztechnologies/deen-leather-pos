import React, { useState } from 'react';
import { LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { initials } from '../lib/format';
import { Avatar, cx, Logo } from './ui';

export interface NavItem<T extends string> {
  id: T;
  label: string;
  icon: React.ElementType;
  badge?: number;
}

interface ShellProps<T extends string> {
  nav: NavItem<T>[];
  active: T;
  onNavigate: (id: T) => void;
  subtitle: string;
  /** A shop's own name and logo in place of the system's. */
  brand?: { name: string; logo: string };
  roleLabel: string;
  /** Rail = icon-first sidebar that leaves the till as much room as possible. */
  variant?: 'rail' | 'full';
  sidebarExtra?: React.ReactNode;
  topBar?: React.ReactNode;
  children: React.ReactNode;
}

export function Shell<T extends string>({ nav, active, onNavigate, subtitle, brand, roleLabel, variant = 'full', sidebarExtra, topBar, children }: ShellProps<T>) {
  const { user, logout } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const rail = variant === 'rail';

  const sidebar = (inDrawer: boolean, compact = rail && !inDrawer) => {
    return (
      <div className="flex h-full flex-col">
        <div className={cx('flex items-center', compact ? 'justify-center pt-1 pb-4' : 'justify-between px-2 pb-5')}>
          <Logo compact={compact} subtitle={subtitle} brand={brand} />
          {inDrawer && (
            <button onClick={() => setDrawer(false)} className="rounded-lg p-1.5 text-slate-500 hover:bg-white" aria-label="Close menu">
              <X className="size-5" />
            </button>
          )}
        </div>

        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto min-h-0 py-1 pr-0.5">
          {nav.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === active;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onNavigate(item.id);
                  setDrawer(false);
                }}
                title={compact ? item.label : undefined}
                className={cx(
                  'group relative flex items-center rounded-2xl font-semibold transition-[background-color,color] duration-150',
                  compact ? 'flex-col gap-1 px-1 py-2.5 text-[11px]' : 'gap-3 px-3.5 py-2.5 text-sm',
                  isActive ? 'nav-active' : 'text-slate-600 hover:bg-white/70 hover:text-brand-700'
                )}
              >
                <Icon className={cx('shrink-0', compact ? 'size-5' : 'size-[18px]', !isActive && 'text-brand-500 group-hover:text-brand-600')} />
                <span className={cx(compact ? 'text-center leading-tight' : 'flex-1 text-left')}>{item.label}</span>
                {!!item.badge && (
                  <span
                    className={cx(
                      'flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold',
                      compact && 'absolute top-1 right-2',
                      isActive ? 'bg-white/25 text-white' : 'bg-rose-500 text-white'
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {sidebarExtra && <div className="mb-3 shrink-0">{sidebarExtra}</div>}

        <div className={cx('rounded-2xl bg-white/70 ring-1 ring-white/80 shrink-0 mt-auto', compact ? 'flex flex-col items-center gap-2 p-2' : 'flex items-center gap-2.5 p-2.5')}>
          <Avatar text={initials(user?.name ?? '?')} />
          {!compact ? (
            <>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-slate-800">{user?.name}</div>
                <div className="text-[11px] font-medium text-slate-500">{roleLabel}</div>
              </div>
              <button
                onClick={logout}
                className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 shadow-sm ring-1 ring-rose-200 transition-colors hover:bg-rose-100 hover:text-rose-700"
                title="Log out"
                aria-label="Log out"
              >
                <LogOut className="size-4" />
              </button>
            </>
          ) : (
            <button
              onClick={logout}
              className="flex w-full flex-col items-center gap-0.5 rounded-xl bg-rose-50 py-1.5 text-[10px] font-bold text-rose-600 ring-1 ring-rose-200 transition-colors hover:bg-rose-100"
              title="Log out"
            >
              <LogOut className="size-4" />
              Log out
            </button>
          )}
        </div>
        {!compact && <p className="mt-2 shrink-0 text-center text-[10px] font-medium text-slate-400">Powered by Zenthoz</p>}
      </div>
    );
  };

  return (
    <div className="flex h-dvh w-full overflow-hidden p-0 lg:gap-3 lg:p-3">
      {rail ? (
        <aside className="glass hidden w-[88px] shrink-0 rounded-3xl p-3 lg:block">{sidebar(false)}</aside>
      ) : (
        <>
          {/* Icon rail on small laptops, full sidebar on wide screens */}
          <aside className="glass hidden w-[88px] shrink-0 rounded-3xl p-3 lg:block xl:hidden">{sidebar(false, true)}</aside>
          <aside className="glass hidden w-64 shrink-0 rounded-3xl p-3 xl:block">{sidebar(false)}</aside>
        </>
      )}

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade absolute inset-0 bg-black/30" onClick={() => setDrawer(false)} />
          <aside className="glass-strong animate-rise absolute inset-y-0 left-0 w-72 max-w-[85vw] rounded-r-3xl p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {sidebar(true)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* One header for every screen size: the menu button only appears when the sidebar is hidden */}
        <div className="flex items-stretch gap-2 px-3 pt-3 pb-3 lg:px-0 lg:pt-0">
          <button
            onClick={() => setDrawer(true)}
            className="glass flex w-12 shrink-0 items-center justify-center rounded-2xl text-slate-600 hover:text-brand-700 lg:hidden"
            aria-label="Open menu"
          >
            <Menu className="size-5" />
          </button>
          <div className="min-w-0 flex-1">{topBar}</div>
        </div>
        <main className="min-h-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
