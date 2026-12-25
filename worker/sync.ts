import { requireOwner, requireUser, type User } from './auth';
import { HttpError, json, jsonText, readJson, readText } from './http';

/*
 * Cloud sync for all Deen Leather devices.
 *
 * Every change made on a till or the owner portal is an "event". Devices queue events while
 * offline and send them here when the connection is back; the server keeps them in one ordered
 * log, and each device replays the log on top of a shared starting snapshot, so every shop,
 * the warehouse and the owner's phone end up with the same figures.
 */

const PAGE = 500;
const MAX_EVENTS = 200;
/** Kept under D1's 2 MB value limit, since a batch of events is passed as one value. */
const MAX_SYNC_BYTES = 1_900_000;
const MAX_SNAPSHOT_BYTES = 20_000_000;
/** Characters, up to 3 bytes each (Sinhala, Tamil), so a part stays under 2 MB. */
const PART = 600_000;

/** What a till may change. Everything else (stock counts, suppliers, purchasing...) is for the owner. */
const CASHIER_ACTIONS = new Set([
  'addOrder',
  'editOrder',
  'deleteOrder',
  'updateOrderNote',
  'settleOrder',
  'openShift',
  'cashMovement',
  'closeShift',
  'upsertCustomer',
  'upsertProduct',
  'savePaper',
]);
/** Settings each login may change; the admin may change all. */
const SETTINGS: Partial<Record<User['role'], string[]>> = { cashier: ['paperWidth', 'autoPrint'], super: ['tinNumber', 'vatNumber', 'hideTotalsAt'] };

/** The warehouse changes its own stock: counts, sending to a shop, and deliveries that were ordered for it. */
const warehouseMay = (user: User, a: Record<string, unknown>) => {
  if (a.type === 'stock') return a.outletId === user.outletId;
  if (a.type === 'transfer') return a.from === user.outletId;
  const grn = a.type === 'receiveGoods' ? (a.grn as Record<string, unknown> | null) : null;
  return !!grn && grn.outletId === user.outletId && !!grn.poId && grn.paid === 0;
};

const allowed = (user: User, action: Record<string, unknown>) => {
  if (typeof action.type !== 'string' || action.type === 'hydrate') return false;
  if (user.role === 'admin') return true;
  if (user.role === 'cashier' && CASHIER_ACTIONS.has(action.type)) return true;
  if (user.role === 'warehouse') return warehouseMay(user, action);
  const patch = action.type === 'settings' ? action.patch : undefined;
  return !!patch && typeof patch === 'object' && Object.keys(patch).every((k) => !!SETTINGS[user.role]?.includes(k));
};

export const readSnapshot = async (env: Env, epoch: number) => {
  const { results } = await env.DB.prepare('SELECT data FROM snapshots WHERE epoch = ? ORDER BY part').bind(epoch).all<{ data: string }>();
  return results.map((r) => r.data).join('');
};

export interface EventRow {
  seq: number;
  id: string;
  device_id: string;
  username: string;
  at: string;
  action: string;
}
export const readEvents = async (env: Env, epoch: number, after: number) =>
  (
    await env.DB.prepare('SELECT * FROM events WHERE epoch = ? AND seq > ? ORDER BY seq LIMIT ?').bind(epoch, after, PAGE).all<EventRow>()
  ).results;
/** "action" is stored as JSON text already. */
export const eventsJson = (rows: EventRow[]) =>
  `[${rows
    .map(
      (e) =>
        `{"id":${JSON.stringify(e.id)},"deviceId":${JSON.stringify(e.device_id)},"user":${JSON.stringify(e.username)},"at":${JSON.stringify(e.at)},"action":${e.action}}`
    )
    .join(',')}]`;

export const sync = async (request: Request, env: Env) => {
  const user = await requireUser(request, env);
  const body = await readJson(request, MAX_SYNC_BYTES);
  const state = await env.DB.prepare('SELECT epoch FROM sync_state').first<{ epoch: number }>();
  const epoch = state?.epoch ?? 0;
  if (!epoch) return json({ needSnapshot: true });

  // A device joining (or rejoining after a reset) starts from the snapshot; its old queue is not applied.
  const joining = body.epoch !== epoch;
  const cursor = !joining && Number.isSafeInteger(body.cursor) ? (body.cursor as number) : 0;
  const rejected: string[] = [];

  if (!joining && Array.isArray(body.events) && body.events.length) {
    if (body.events.length > MAX_EVENTS) throw new HttpError(413, 'Too much data in one go');
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 64) : 'unknown';
    const add: string[][] = [];
    for (const e of body.events as Record<string, unknown>[]) {
      if (!e || typeof e.id !== 'string' || !e.id || e.id.length > 64) throw new HttpError(400, 'Bad request');
      const action = e.action as Record<string, unknown> | null;
      if (action && typeof action === 'object' && allowed(user, action)) add.push([e.id, String(e.at).slice(0, 40), JSON.stringify(action)]);
      else rejected.push(e.id);
    }
    if (add.length)
      // One statement for the whole batch. Ids already received are skipped, and so is everything
      // if the owner reset the data a moment ago.
      await env.DB.prepare(
        `INSERT OR IGNORE INTO events (id, epoch, device_id, username, at, action)
         SELECT j.value ->> 0, ?2, ?3, ?4, j.value ->> 1, j.value ->> 2 FROM json_each(?1) j
         WHERE (SELECT epoch FROM sync_state) = ?2 ORDER BY j.key`
      )
        .bind(JSON.stringify(add), epoch, deviceId, user.username)
        .run();
  }

  const rows = await readEvents(env, epoch, cursor);
  const next = rows.length ? rows[rows.length - 1].seq : cursor;
  const snapshot = joining ? `,"snapshot":${await readSnapshot(env, epoch)}` : '';
  return jsonText(
    `{"epoch":${epoch},"cursor":${next},"more":${rows.length === PAGE},"rejected":${JSON.stringify(rejected)},"events":${eventsJson(rows)}${snapshot}}`
  );
};

/**
 * The owner's device sends the data everyone starts from: the first time (after=0), or when the
 * owner resets all data. "after" is the epoch it replaces, so two devices cannot both do it.
 */
export const putSnapshot = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  const after = Number(new URL(request.url).searchParams.get('after'));
  if (!Number.isSafeInteger(after) || after < 0) throw new HttpError(400, 'Bad request');
  const data = await readText(request, MAX_SNAPSHOT_BYTES);
  if (!data.startsWith('{') || !data.endsWith('}')) throw new HttpError(400, 'Bad request');

  const parts: D1PreparedStatement[] = [];
  for (let i = 0; i * PART < data.length; i++)
    parts.push(
      env.DB.prepare('INSERT INTO snapshots (epoch, part, data) SELECT ?1 + 1, ?2, ?3 WHERE (SELECT epoch FROM sync_state) = ?1').bind(
        after,
        i,
        data.slice(i * PART, (i + 1) * PART)
      )
    );
  const results = await env.DB.batch([...parts, env.DB.prepare('UPDATE sync_state SET epoch = epoch + 1 WHERE epoch = ?').bind(after)]);
  if (!results[results.length - 1].meta.changes) throw new HttpError(409, 'Another device changed the shared data first');
  return json({ ok: true });
};
