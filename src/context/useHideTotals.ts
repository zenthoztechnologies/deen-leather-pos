import { useAuth } from './AuthContext';
import { useStore } from './StoreContext';

/**
 * True on a shop's till when the super admin chose to keep that shop's takings from the staff. Screens then
 * leave totals out; they never show another figure. Bills, prices and what is recorded stay the same.
 */
export const useHideTotals = () => {
  const { user } = useAuth();
  const { settings } = useStore();
  return user?.role === 'cashier' && !!user.outletId && !!settings.hideTotalsAt?.includes(user.outletId);
};
