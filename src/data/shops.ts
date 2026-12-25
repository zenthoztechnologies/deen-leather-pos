/** The three logins. The server creates one account for each; the shop ones open that shop's till. */
export const LOGINS = [
  { username: 'owner', role: 'admin', name: 'Owner' },
  { username: 'deen-leather', role: 'cashier', name: 'Deen Leather', outletId: 'store-kcc' },
  { username: 'liberty-rexine', role: 'cashier', name: 'Liberty Rexine', outletId: 'store-katugastota' },
] as const;

export type Login = (typeof LOGINS)[number];
