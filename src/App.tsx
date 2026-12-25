import React, { lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { StoreProvider } from './context/StoreContext';
import { ToastProvider } from './components/ui';
import { Login } from './portals/Login';
import { Button } from './components/ui';
import { syncNow, useSyncStatus } from './lib/sync';

// Each role only downloads the code for its own portal.
const CashierPortal = lazy(() => import('./portals/cashier/CashierPortal'));
const AdminPortal = lazy(() => import('./portals/admin/AdminPortal'));

const Loading = () => (
  <div className="flex h-dvh items-center justify-center">
    <div className="size-9 animate-spin rounded-full border-[3px] border-brand-200 border-t-brand-600" />
  </div>
);

/** First sign-in on a device: nothing can be sold until the shop's real data has arrived. */
const Joining: React.FC = () => {
  const { logout } = useAuth();
  const { state, error } = useSyncStatus();
  const problem = state === 'error' ? error : state === 'offline' ? 'No internet connection' : undefined;
  if (!problem) return <Loading />;
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-sm font-semibold text-slate-700">{problem}</p>
      <div className="flex gap-2">
        <Button variant="primary" onClick={syncNow}>
          Try again
        </Button>
        <Button onClick={logout}>Sign out</Button>
      </div>
    </div>
  );
};

const Router: React.FC = () => {
  const { user } = useAuth();
  const { joined } = useSyncStatus();
  if (!user) return <Login />;
  if (!joined) return <Joining />;
  return <Suspense fallback={<Loading />}>{user.role === 'admin' ? <AdminPortal /> : <CashierPortal />}</Suspense>;
};

export default function App() {
  return (
    <AuthProvider>
      <StoreProvider>
        <ToastProvider>
          <Router />
        </ToastProvider>
      </StoreProvider>
    </AuthProvider>
  );
}
