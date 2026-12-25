/** The three logins. The server creates one account for each; the shop ones open that shop's till. */
export const LOGINS = [
  { username: 'owner', role: 'admin', name: 'Owner', place: 'All shops, stock and reports' },
  { username: 'deen-leather', role: 'cashier', name: 'Deen Leather', place: 'D. S. Senanayake Veediya', outletId: 'store-kcc' },
  { username: 'liberty-rexine', role: 'cashier', name: 'Liberty Rexine', place: 'Katugastota Road', outletId: 'store-katugastota' },
] as const;

export type Login = (typeof LOGINS)[number];
