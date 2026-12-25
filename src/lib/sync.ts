import { useSyncExternalStore } from 'react';
import { api, currentUser, signedIn } from './auth';

/*
 * Offline-first sync. Each change is applied on this device at once and also queued (saved
 * straight to device storage, so a power cut does not lose it). When there is internet the
 * queue is sent to the server, and changes made on the other devices come back.
 *
 * "base" is the data everyone agrees on (the shared snapshot plus every change the server has
 * confirmed); what the screens show is the base with this device's still-queued changes on top.
 */

export interface SyncEvent {
  id: string;
  deviceId: string;
  /** Who made the change; only sent while that person is signed in, so it is checked against their permissions. */
  user: string;
  at: string;
  action: unknown;
}

interface SyncMeta {
  deviceId: string;
  epoch: number | null;
  cursor: number | null;
  lastSync?: string;
}

export interface SyncResponse {
  epoch: number;
  cursor: number;
  events: SyncEvent[];
  more?: boolean;
  snapshot?: unknown;
  needSnapshot?: boolean;
  /** Changes the server refused because this person may not make them. */
  rejected?: string[];
}

const META = 'deenleather.sync.v2';
const BASE = 'deenleather.sync.v2.base';
const OUTBOX = 'deenleather.sync.v2.outbox';

const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the change stays on screen and is retried with the next one.
  }
};

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const getMeta = (): SyncMeta => {
  const m = read<SyncMeta | null>(META, null);
  if (m?.deviceId) return m;
  const fresh: SyncMeta = { deviceId: `dev-${newId()}`, epoch: null, cursor: null };
  write(META, fresh);
  return fresh;
};
export const setMeta = (patch: Partial<SyncMeta>) => write(META, { ...getMeta(), ...patch });

export const getOutbox = () => read<SyncEvent[]>(OUTBOX, []);
export const setOutbox = (events: SyncEvent[]) => write(OUTBOX, events);
export const getBase = <T>() => read<T | null>(BASE, null);
export const setBase = (data: unknown) => write(BASE, data);

export const syncEnabled = signedIn;
/** Whether this device already has the shop's shared data. */
export const joined = () => getMeta().epoch != null;

/** Queues one change for the server; saved immediately. */
export const queueEvent = (action: unknown) => {
  const event: SyncEvent = { id: `evt-${newId()}`, deviceId: getMeta().deviceId, user: currentUser()?.username ?? '', at: new Date().toISOString(), action };
  setOutbox([...getOutbox(), event]);
  setStatus({ pending: getOutbox().length });
  kick();
};

/** The server could not be reached. Kept apart from other errors, so a fault in the app never shows as "Offline". */
export class NoConnection extends Error {}
const reach = <T>(request: Promise<T>) =>
  request.catch((e: unknown) => {
    // fetch() rejects with a TypeError when there is no connection.
    if (e instanceof TypeError || (e instanceof DOMException && e.name === 'TimeoutError')) throw new NoConnection('No internet connection');
    throw e;
  });

export const postSync = (body: Record<string, unknown>) =>
  reach(
    api<SyncResponse>('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: getMeta().deviceId, ...body }),
    })
  );

/** Owner only: makes this data everyone's starting point, replacing the given epoch (0 = the first time). */
export const postSnapshot = (data: unknown, after: number) =>
  reach(api('/api/snapshot?after=' + after, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }));

const MAX_BATCH = 100;
const MAX_BATCH_CHARS = 500_000;
/** The next changes to send: this person's own, oldest first, in a size the server accepts. */
export const nextBatch = (): SyncEvent[] => {
  const me = currentUser()?.username;
  const batch: SyncEvent[] = [];
  let size = 0;
  for (const e of getOutbox()) {
    if (e.user !== me) continue;
    size += JSON.stringify(e).length;
    if (batch.length && (batch.length === MAX_BATCH || size > MAX_BATCH_CHARS)) break;
    batch.push(e);
  }
  return batch;
};

/* ---------- Status for the screens ---------- */

export interface SyncStatus {
  state: 'off' | 'syncing' | 'synced' | 'offline' | 'error';
  pending: number;
  joined: boolean;
  lastSync?: string;
  error?: string;
}

let status: SyncStatus = { state: syncEnabled() ? 'offline' : 'off', pending: getOutbox().length, joined: joined(), lastSync: getMeta().lastSync };
const listeners = new Set<() => void>();
export const setStatus = (patch: Partial<SyncStatus>) => {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useSyncStatus = () => useSyncExternalStore(subscribe, () => status, () => status);

/* ---------- Triggering a sync ---------- */

let runner: (() => void) | null = null;
let timer: number | undefined;
/** The store registers the function that performs a sync. */
export const setRunner = (fn: (() => void) | null) => {
  runner = fn;
};
/** Sync soon (shortly after a change, so several quick changes go together). */
export const kick = (delay = 1200) => {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => runner?.(), delay);
};
export const syncNow = () => kick(0);

/** The owner reset all data: becomes the new shared starting point for every device. */
let resetRequest: unknown;
export const requestReset = (data: unknown) => {
  resetRequest = data;
  syncNow();
};
export const takeResetRequest = () => {
  const r = resetRequest;
  resetRequest = undefined;
  return r;
};
