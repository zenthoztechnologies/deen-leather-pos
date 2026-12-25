import { FRONT, LOGINS, SUPER } from '../data/shops';
import type { SessionUser } from '../types/pos';

/*
 * Sign-in (the logins are in src/data/shops.ts). Passwords are checked by
 * the server; they are never in the app or sent anywhere. A shop's password is asked once per device,
 * and from then on that shop opens with a click.
 *
 * The password is stretched here (PBKDF2) into two unrelated keys: one proves to the server who is
 * signing in, the other locks a copy of the session on this device. With no internet, the right
 * password unlocks that copy. Shops already opened on this device need no internet either.
 */

const SESSION_KEY = 'deenleather.session';
const OFFLINE_KEY = 'deenleather.offline';
const SHOPS_KEY = 'deenleather.shops';
const ROUNDS = 600_000;

interface Session {
  user: SessionUser;
  token: string;
  expiresAt: number;
}

/** The server was reached and said no. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

const toHex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
const utf8 = (s: string) => new TextEncoder().encode(s);

const deriveKeys = async (username: string, password: string) => {
  if (!crypto.subtle) throw new Error('Sign-in needs a secure (https) address');
  const base = await crypto.subtle.importKey('raw', utf8(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: utf8(`deen-leather-pos:${username}`), iterations: ROUNDS },
    base,
    256
  );
  const hkdf = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const params = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: utf8(info) });
  return {
    serverKey: toHex(await crypto.subtle.deriveBits(params('server sign-in'), hkdf, 256)),
    offlineKey: await crypto.subtle.deriveKey(params('offline unlock'), hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  };
};

/* ---------- This tab's session ---------- */

const readSession = (): Session | null => {
  try {
    const s = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return s?.token && s.user ? s : null;
  } catch {
    return null;
  }
};
let session = readSession();

export const currentUser = () => session?.user ?? null;
export const signedIn = () => !!session;

const listeners = new Set<(message?: string) => void>();
/** Called when the signed-in person changes, with a message if the server ended the session. */
export const onSession = (fn: (message?: string) => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const setSession = (next: Session | null, message?: string) => {
  session = next;
  try {
    if (next) sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Private mode: stay signed in for this page only.
  }
  listeners.forEach((l) => l(message));
};

export const signOut = () => {
  try {
    // Also drops any half-finished sale so the next person starts clean.
    sessionStorage.clear();
  } catch {
    // ignore
  }
  setSession(null);
};

/* ---------- Talking to the server ---------- */

/** Rejects with ApiError when the server says no, or any other error when it cannot be reached. */
export const api = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const sentToken = session?.token;
  const headers = new Headers(init.headers);
  if (sentToken) headers.set('Authorization', `Bearer ${sentToken}`);
  const res = await fetch(path, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(30_000) });
  const isJson = res.headers.get('Content-Type')?.includes('application/json');
  const reply = isJson ? ((await res.json()) as T & { error?: string }) : undefined;
  if (res.ok && reply) return reply;
  const error = new ApiError(res.ok ? 502 : res.status, reply?.error || `Server not available (${res.status})`);
  // The password was changed, or the session is too old.
  if (error.status === 401 && sentToken && sentToken === session?.token) {
    if (session.user.role === 'admin') localStorage.removeItem(OFFLINE_KEY);
    else if (session.user.role !== 'super') rememberShop(session.user.username, null);
    setSession(null, 'The password was changed or has expired. Please sign in again.');
  }
  throw error;
};
/** For replies that are a file. */
export const apiFile = async (path: string): Promise<Blob> => {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${session?.token}` }, signal: AbortSignal.timeout(120_000) });
  if (res.ok) return res.blob();
  const reply = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new ApiError(res.status, reply?.error || `Server not available (${res.status})`);
};
const post = <T>(path: string, body: unknown, timeout = 30_000) =>
  api<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });

/* ---------- Offline copy of the owner's session ---------- */

const lockOffline = async (s: Session, key: CryptoKey) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8(JSON.stringify(s)));
  try {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify({ iv: toHex(iv.buffer), data: toHex(data) }));
  } catch {
    // Storage blocked: offline sign-in will not be available.
  }
};
const unlockOffline = async (key: CryptoKey): Promise<Session> => {
  const locked = JSON.parse(localStorage.getItem(OFFLINE_KEY) ?? 'null') as { iv: string; data: string } | null;
  if (!locked) throw new Error('No internet. Connect once to sign in on this device for the first time.');
  let s: Session;
  try {
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromHex(locked.iv) }, key, fromHex(locked.data));
    s = JSON.parse(new TextDecoder().decode(data)) as Session;
  } catch {
    throw new Error('Wrong password. Please try again.');
  }
  if (s.expiresAt < Date.now()) throw new Error('It has been over 30 days. Connect to the internet to sign in.');
  return s;
};

/* ---------- Shops already opened on this device ---------- */

const shopSessions = (): Record<string, Session> => {
  try {
    return (JSON.parse(localStorage.getItem(SHOPS_KEY) ?? '{}') as Record<string, Session>) ?? {};
  } catch {
    return {};
  }
};
const rememberShop = (username: string, s: Session | null) => {
  const { [username]: _, ...rest } = shopSessions();
  try {
    localStorage.setItem(SHOPS_KEY, JSON.stringify(s ? { ...rest, [username]: s } : rest));
  } catch {
    // Storage blocked: the password will be asked each time.
  }
};

/** Opens a shop's till with one click. False when this device still needs the shop's password. */
export const openShop = (username: string): boolean => {
  const shop = shopSessions()[username];
  if (!shop || shop.expiresAt < Date.now()) return false;
  setSession(shop);
  return true;
};

/* ---------- Passwords ---------- */

const OWNER = LOGINS[0].username;

export const signIn = async (username: string, password: string) => {
  const { serverKey, offlineKey } = await deriveKeys(username, password);
  let next: Session;
  try {
    if (!navigator.onLine) throw new TypeError('offline');
    next = await post<Session>('/api/login', { username, key: serverKey }, 10_000);
    if (username === OWNER) await lockOffline(next, offlineKey);
    // The super admin's password is asked every time.
    else if (username !== SUPER.username) rememberShop(username, next);
  } catch (e) {
    if (e instanceof ApiError && e.status < 500) throw e;
    if (username !== OWNER) throw new Error('No internet. Connect and try again.');
    next = await unlockOffline(offlineKey);
  }
  setSession(next);
};

/** "unset": logins that still need their first password. */
export const siteStatus = () => api<{ needsSetup: boolean; unset: string[] }>('/api/status');

/** The first password of a login that has none yet, allowed by the admin password. */
export const chooseFirstPassword = async (username: string, ownerPassword: string, password: string) => {
  const [owner, next] = await Promise.all([deriveKeys(OWNER, ownerPassword), deriveKeys(username, password)]);
  const made = await post<Session>('/api/first-password', { username, ownerKey: owner.serverKey, key: next.serverKey });
  if (username !== SUPER.username) rememberShop(username, made);
  setSession(made);
};

/** First visit to a new site: sets the starting password of the front page's logins and signs in as the admin. */
export const chooseStartingPassword = async (password: string) => {
  const derived = await Promise.all(FRONT.map((l) => deriveKeys(l.username, password)));
  const next = await post<Session>('/api/setup', { keys: Object.fromEntries(FRONT.map((l, i) => [l.username, derived[i].serverKey])) });
  await lockOffline(next, derived[0].offlineKey);
  setSession(next);
};

/** Signs that login out on every device, so it also locks a lost one. */
export const changePassword = async (username: string, myPassword: string, password: string) => {
  const me = currentUser()?.username ?? OWNER;
  const [mine, next] = await Promise.all([deriveKeys(me, myPassword), deriveKeys(username, password)]);
  const reply = await post<Session>('/api/password', { username, ownerKey: mine.serverKey, key: next.serverKey });
  if (username !== me) return;
  if (username === OWNER) await lockOffline(reply, next.offlineKey);
  setSession(reply);
};

/** The server never sees the password, so its length is checked here. */
export const passwordProblem = (password: string) => (password.length < 10 ? 'Use at least 10 characters' : null);

/* ---------- Google Drive ---------- */

export interface StorageStatus {
  connected: boolean;
  lastBackup: number | null;
  lastFullBackup: number | null;
  error: string | null;
}
export const storageStatus = () => api<StorageStatus>('/api/storage');
export const backUpNow = () => api<StorageStatus>('/api/backup', { method: 'POST' });

/** Puts a photo in Google Drive and returns its link. Offline or not connected: the photo itself, kept with the product. */
export const uploadPhoto = async (dataUrl: string, name: string): Promise<string> => {
  try {
    const body = await (await fetch(dataUrl)).blob();
    return (await api<{ url: string }>(`/api/photos?name=${encodeURIComponent(name)}`, { method: 'POST', body })).url;
  } catch {
    return dataUrl;
  }
};

/** Keeps a copy of an imported file, or of a report, in Google Drive. The import or download itself does not depend on it. */
export const keepUpload = (file: File, to: 'uploads' | 'reports' = 'uploads') =>
  void api(`/api/uploads?to=${to}&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file }).catch(() => {});
