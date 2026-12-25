import React, { lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { StoreProvider } from './context/StoreContext';
import { ToastProvider } from './components/ui';
import { Login } from './portals/Login';

// Each role only downloads the code for its own portal.
const CashierPortal = lazy(() => import('./portals/cashier/CashierPortal'));
const AdminPortal = lazy(() => import('./portals/admin/AdminPortal'));

const Loading = () => (
  <div className="flex h-dvh items-center justify-center">
    <div className="size-9 animate-spin rounded-full border-[3px] border-brand-200 border-t-brand-600" />
  </div>
);

const Router: React.FC = () => {
  const { user } = useAuth();
  if (!user) return <Login />;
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
