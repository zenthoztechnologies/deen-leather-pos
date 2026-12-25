import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { SessionUser } from '../types/pos';
import { createOwner, currentUser, onSession, signIn, signOut } from '../lib/auth';

interface AuthValue {
  user: SessionUser | null;
  /** Why the server ended the last session, if it did. */
  notice?: string;
  login: typeof signIn;
  createOwner: typeof createOwner;
  logout: () => void;
}

const AuthCtx = createContext<AuthValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<{ user: SessionUser | null; notice?: string }>(() => ({ user: currentUser() }));
  useEffect(() => onSession((notice) => setState({ user: currentUser(), notice })), []);

  const value = useMemo(() => ({ ...state, login: signIn, createOwner, logout: signOut }), [state]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
};

export const useAuth = (): AuthValue => {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
