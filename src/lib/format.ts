const money = new Intl.NumberFormat('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en-LK', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true });
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const shortDateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const weekdayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });

export const lkr = (n: number) => `LKR ${money.format(n)}`;
export const lkrWhole = (n: number) => `LKR ${whole.format(Math.round(n))}`;
export const lkrCompact = (n: number) => (Math.abs(n) >= 100000 ? `LKR ${compact.format(n)}` : lkrWhole(n));
export const num = (n: number) => whole.format(n);
export const axisNum = (n: number) => (n >= 1000 ? compact.format(n) : whole.format(n));

export const time = (iso: string) => timeFmt.format(new Date(iso));
export const date = (iso: string) => dateFmt.format(new Date(iso));
export const shortDate = (iso: string | Date) => shortDateFmt.format(new Date(iso));
export const weekday = (d: Date) => weekdayFmt.format(d);
export const dateTime = (iso: string) => `${dateFmt.format(new Date(iso))}, ${timeFmt.format(new Date(iso))}`;

export const initials = (name: string) =>
  name
    .replace(/\(.*\)/, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

export const startOfDay = (d: Date) => {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
};

export const isSameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
