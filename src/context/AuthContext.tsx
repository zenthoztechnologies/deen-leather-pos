import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { SessionUser } from '../types/pos';
import { currentUser, onSession, signOut } from '../lib/auth';

interface AuthValue {
  user: SessionUser | null;
  /** Why the server ended the last session, if it did. */
  notice?: string;
  logout: () => void;
}

const AuthCtx = createContext<AuthValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<{ user: SessionUser | null; notice?: string }>(() => ({ user: currentUser() }));
  useEffect(() => onSession((notice) => setState({ user: currentUser(), notice })), []);

  const value = useMemo(() => ({ ...state, logout: signOut }), [state]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
};

export const useAuth = (): AuthValue => {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
