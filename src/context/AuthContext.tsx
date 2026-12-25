import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { SessionUser } from '../types/pos';

const SESSION_KEY = 'deenleather.session';

// Front-end sign-in accounts for Deen Leather: the owner, and one till login per branch.
export const DEMO_ACCOUNTS = [
  { username: 'admin', password: 'Admin123', label: 'Owner Portal', user: { username: 'admin', name: 'Deen Leather Owner', role: 'admin' } },
  {
    username: 'senanayake',
    password: 'Senanayake123',
    label: 'Senanayake Veediya Till',
    user: { username: 'senanayake', name: 'Akeel Deen', role: 'cashier', outletId: 'store-kcc' },
  },
  {
    username: 'katugastota',
    password: 'Katugastota123',
    label: 'Katugastota Road Till',
    user: { username: 'katugastota', name: 'Farzan Nisthar', role: 'cashier', outletId: 'store-katugastota' },
  },
] satisfies { username: string; password: string; label: string; user: SessionUser }[];

const ACCOUNTS: Record<string, { password: string; user: SessionUser }> = Object.fromEntries(DEMO_ACCOUNTS.map((a) => [a.username, a]));

interface AuthValue {
  user: SessionUser | null;
  login: (username: string, password: string) => boolean;
  logout: () => void;
}

const AuthCtx = createContext<AuthValue | null>(null);

const readSession = (): SessionUser | null => {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SessionUser | null>(readSession);

  const login = useCallback((username: string, password: string) => {
    const account = ACCOUNTS[username.trim().toLowerCase()];
    if (!account || account.password !== password) return false;
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(account.user));
    } catch {
      // Private mode: stay signed in for this page only.
    }
    setUser(account.user);
    return true;
  }, []);

  const logout = useCallback(() => {
    try {
      // Also drops any half-finished sale so the next person starts clean.
      sessionStorage.clear();
    } catch {
      // ignore
    }
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, login, logout }), [user, login, logout]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
};

export const useAuth = (): AuthValue => {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
