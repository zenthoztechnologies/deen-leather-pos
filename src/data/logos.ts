import deenLeather from '../assets/deen-leather.webp';
import libertyRexine from '../assets/liberty-rexine.webp';
import { LOGINS } from './shops';

export const LOGOS = { 'deen-leather': deenLeather, 'liberty-rexine': libertyRexine };

/** The logo that comes with the app for a shop, until the owner uploads another one. */
export const shopLogo = (outletId: string): string | undefined => {
  const login = LOGINS.find((l) => 'outletId' in l && l.outletId === outletId);
  return login ? LOGOS[login.username as keyof typeof LOGOS] : undefined;
};
