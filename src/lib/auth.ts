import type { Role, SessionUser } from '../types/pos';

/*
 * Sign-in. Accounts live on the server; no password is ever in the app or sent anywhere.
 *
 * The password is stretched here (PBKDF2) into two unrelated keys: one proves to the server who is
 * signing in, the other locks a copy of the session on this device. With no internet, the right
 * password unlocks that copy, so a till that has signed in before can still open.
 */

const SESSION_KEY = 'deenleather.session';
const OFFLINE_KEY = 'deenleather.offline';
const ROUNDS = 600_000;

interface Session {
  user: SessionUser;
  token: string;
  expiresAt: number;
}
export interface Account extends SessionUser {
  active: boolean;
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
const cleanName = (username: string) => username.trim().toLowerCase();

const deriveKeys = async (username: string, password: string) => {
  if (!crypto.subtle) throw new Error('Sign-in needs a secure (https) address');
  const base = await crypto.subtle.importKey('raw', utf8(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: utf8(`deen-leather-pos:${cleanName(username)}`), iterations: ROUNDS },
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
  // Password changed, account turned off, or 30 days since the last online sign-in.
  if (error.status === 401 && sentToken && sentToken === session?.token) {
    forgetOffline(session.user.username);
    setSession(null, 'Please sign in again.');
  }
  throw error;
};
const post = <T>(path: string, body: unknown, timeout = 30_000) =>
  api<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });

/* ---------- Offline copy ---------- */

type Locked = Record<string, { iv: string; data: string }>;
const readLocked = (): Locked => {
  try {
    return (JSON.parse(localStorage.getItem(OFFLINE_KEY) ?? '{}') as Locked) ?? {};
  } catch {
    return {};
  }
};
const writeLocked = (all: Locked) => {
  try {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: offline sign-in will not be available.
  }
};
const forgetOffline = (username: string) => {
  const { [username]: _, ...rest } = readLocked();
  writeLocked(rest);
};
const lockOffline = async (s: Session, key: CryptoKey) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8(JSON.stringify(s)));
  writeLocked({ ...readLocked(), [s.user.username]: { iv: toHex(iv.buffer), data: toHex(data) } });
};
const unlockOffline = async (username: string, key: CryptoKey): Promise<Session> => {
  const locked = readLocked()[cleanName(username)];
  if (!locked) throw new Error('No internet. Connect once to sign in on this device for the first time.');
  let s: Session;
  try {
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromHex(locked.iv) }, key, fromHex(locked.data));
    s = JSON.parse(new TextDecoder().decode(data)) as Session;
  } catch {
    throw new Error('That username and password don’t match. Please try again.');
  }
  if (s.expiresAt < Date.now()) throw new Error('It has been over 30 days. Connect to the internet to sign in.');
  return s;
};

/* ---------- Signing in ---------- */

export const signIn = async (username: string, password: string) => {
  const { serverKey, offlineKey } = await deriveKeys(username, password);
  let next: Session;
  try {
    if (!navigator.onLine) throw new TypeError('offline');
    next = await post<Session>('/api/login', { username: cleanName(username), key: serverKey }, 10_000);
    await lockOffline(next, offlineKey);
  } catch (e) {
    if (e instanceof ApiError && e.status < 500) throw e;
    next = await unlockOffline(username, offlineKey);
  }
  setSession(next);
};

export const needsSetup = async () => (await api<{ needsSetup: boolean }>('/api/status')).needsSetup;

/** First run: creates the owner account and signs in. */
export const createOwner = async (setupCode: string, name: string, username: string, password: string) => {
  const { serverKey, offlineKey } = await deriveKeys(username, password);
  const next = await post<Session>('/api/setup', { setupCode, name, username: cleanName(username), key: serverKey });
  await lockOffline(next, offlineKey);
  setSession(next);
};

/** The server never sees passwords, so their length is checked here. */
export const passwordProblem = (password: string) => (password.length < 10 ? 'Use at least 10 characters for the password' : null);

/* ---------- Staff accounts (owner only) ---------- */

export const listAccounts = async () => (await api<{ users: Account[] }>('/api/users')).users;
export const addAccount = async (a: { username: string; name: string; role: Role; outletId?: string }, password: string) =>
  post('/api/users', { ...a, key: (await deriveKeys(a.username, password)).serverKey });
export const setAccountActive = (username: string, active: boolean) => post(`/api/users/${username}`, { active });
export const setAccountPassword = async (username: string, password: string) =>
  post(`/api/users/${username}`, { key: (await deriveKeys(username, password)).serverKey });

/* ---------- Google storage ---------- */

export interface StorageStatus {
  connected: boolean;
  lastBackup: number | null;
  error: string | null;
}
export const storageStatus = () => api<StorageStatus>('/api/storage');
export const backUpNow = () => api<StorageStatus>('/api/backup', { method: 'POST' });

/** Puts a photo in Google storage and returns its link. Offline or not connected: the photo itself, kept with the product as before. */
export const uploadPhoto = async (dataUrl: string): Promise<string> => {
  try {
    const body = await (await fetch(dataUrl)).blob();
    return (await api<{ url: string }>('/api/photos', { method: 'POST', body })).url;
  } catch {
    return dataUrl;
  }
};
