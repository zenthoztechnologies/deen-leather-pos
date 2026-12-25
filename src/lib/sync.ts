import { useSyncExternalStore } from 'react';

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
  at: string;
  action: unknown;
}

interface SyncMeta {
  deviceId: string;
  code?: string;
  epoch: number | null;
  cursor: string | null;
  lastSync?: string;
}

export interface SyncResponse {
  epoch: number;
  cursor: string;
  events: SyncEvent[];
  more?: boolean;
  snapshot?: unknown;
  needSnapshot?: boolean;
  error?: string;
}

const META = 'deenleather.sync';
const BASE = 'deenleather.sync.base';
const OUTBOX = 'deenleather.sync.outbox';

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

export const syncEnabled = () => !!getMeta().code;

/** Queues one change for the server; saved immediately. */
export const queueEvent = (action: unknown) => {
  const event: SyncEvent = { id: `evt-${newId()}`, deviceId: getMeta().deviceId, at: new Date().toISOString(), action };
  setOutbox([...getOutbox(), event]);
  setStatus({ pending: getOutbox().length });
  kick();
};

export const postSync = async (body: Record<string, unknown>): Promise<SyncResponse> => {
  const meta = getMeta();
  const res = await fetch('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-sync-key': meta.code ?? '' },
    body: JSON.stringify({ deviceId: meta.deviceId, ...body }),
  });
  const reply = (await res.json().catch(() => ({}))) as SyncResponse;
  if (!res.ok) throw new Error(reply.error || `Sync failed (${res.status})`);
  return reply;
};

/* ---------- Status for the screens ---------- */

export interface SyncStatus {
  state: 'off' | 'syncing' | 'synced' | 'offline' | 'error';
  pending: number;
  lastSync?: string;
  error?: string;
}

let status: SyncStatus = { state: syncEnabled() ? 'offline' : 'off', pending: getOutbox().length, lastSync: getMeta().lastSync };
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

/** Saves the shop's sync code on this device and starts syncing (joining the shared data). */
export const connect = (code: string) => {
  setMeta({ code: code.trim() || undefined, epoch: null, cursor: null });
  setStatus({ state: code.trim() ? 'syncing' : 'off', error: undefined });
  syncNow();
};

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
