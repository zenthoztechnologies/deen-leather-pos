/**
 * The logins. The two shops open their till, the warehouse its stock, and the admin everything except the
 * tax pages, which only the super admin sees at /super.
 */
export const LOGINS = [
  // The username stays "owner": it is part of how the password is checked and of saved changes.
  { username: 'owner', role: 'admin', name: 'Admin' },
  { username: 'deen-leather', role: 'cashier', name: 'Deen Leather', outletId: 'store-kcc' },
  { username: 'liberty-rexine', role: 'cashier', name: 'Liberty Rexine', outletId: 'store-katugastota' },
  { username: 'warehouse', role: 'warehouse', name: 'Warehouse', outletId: 'store-warehouse' },
  { username: 'super', role: 'super', name: 'Super Admin' },
] as const;

export type Login = (typeof LOGINS)[number];

export const SUPER = LOGINS[4];
/** The logins on the front page. The admin looks after their passwords; the super admin has their own. */
export const FRONT = LOGINS.filter((l) => l !== SUPER);
