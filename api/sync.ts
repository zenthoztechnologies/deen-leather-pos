/**
 * Cloud sync for all Deen Leather devices.
 *
 * Every change made on a till or the owner portal is an "event". Devices queue events while
 * offline and send them here when the connection is back; the server keeps them in one ordered
 * log, and each device replays the log on top of a shared starting snapshot, so every shop,
 * the warehouse and the owner's phone end up with the same figures.
 *
 * Storage: Upstash Redis (Vercel Marketplace), via its REST API. Needs KV_REST_API_URL and
 * KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL / _TOKEN), and SYNC_KEY, the shop's sync code.
 */

interface SyncEvent {
  id: string;
  deviceId: string;
  at: string;
  action: unknown;
}

interface SyncRequest {
  deviceId: string;
  epoch: number | null;
  cursor: string | null;
  events?: SyncEvent[];
  /** Offered by the first device ever to connect: becomes everyone's starting point. */
  snapshot?: unknown;
  /** Owner reset the data: this becomes the new starting point for every device. */
  reset?: unknown;
}

const PAGE = 500;
const KEYS = { events: 'dl:events', ids: 'dl:event-ids', snapshot: 'dl:snapshot', epoch: 'dl:epoch' };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const redisUrl = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const redisToken = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

/** Runs several Redis commands in one round trip. */
const redis = async (commands: (string | number)[][]): Promise<unknown[]> => {
  const res = await fetch(`${redisUrl()}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${redisToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Storage replied ${res.status}`);
  const out = (await res.json()) as { result?: unknown; error?: string }[];
  const failed = out.find((r) => r.error);
  if (failed) throw new Error(failed.error);
  return out.map((r) => r.result);
};

/** XRANGE replies are [id, [field, value, ...]] pairs. */
const readEvents = (reply: unknown): { seq: string; event: SyncEvent }[] =>
  ((reply as [string, string[]][]) ?? []).map(([seq, fields]) => ({ seq, event: JSON.parse(fields[fields.indexOf('e') + 1]) as SyncEvent }));

const lastSeq = async () => {
  const [rev] = await redis([['XREVRANGE', KEYS.events, '+', '-', 'COUNT', 1]]);
  return ((rev as [string, string[]][]) ?? [])[0]?.[0] ?? '0-0';
};

export async function POST(request: Request) {
  if (!redisUrl() || !redisToken() || !process.env.SYNC_KEY) return json({ error: 'Sync is not set up' }, 503);
  if (request.headers.get('x-sync-key') !== process.env.SYNC_KEY) return json({ error: 'Wrong sync code' }, 401);

  let body: SyncRequest;
  try {
    body = (await request.json()) as SyncRequest;
  } catch {
    return json({ error: 'Bad request' }, 400);
  }

  try {
    if (body.reset !== undefined) {
      const seq = await lastSeq();
      const [epoch] = await redis([['INCR', KEYS.epoch]]);
      await redis([['SET', KEYS.snapshot, JSON.stringify({ seq, data: body.reset, at: new Date().toISOString() })]]);
      return json({ epoch: Number(epoch), cursor: seq, events: [], snapshot: body.reset });
    }

    const [rawSnapshot, rawEpoch] = await redis([
      ['GET', KEYS.snapshot],
      ['GET', KEYS.epoch],
    ]);

    // Nobody has synced yet: the first device's data becomes the shared starting point.
    if (!rawSnapshot) {
      if (body.snapshot === undefined) return json({ needSnapshot: true });
      await redis([
        ['SET', KEYS.snapshot, JSON.stringify({ seq: '0-0', data: body.snapshot, at: new Date().toISOString() })],
        ['SET', KEYS.epoch, 1],
      ]);
      return json({ epoch: 1, cursor: '0-0', events: [], snapshot: body.snapshot });
    }

    const snapshot = JSON.parse(rawSnapshot as string) as { seq: string; data: unknown };
    const epoch = Number(rawEpoch ?? 1);
    const joining = body.epoch !== epoch;

    // A device joining (or rejoining after a reset) starts from the snapshot; its old queue is not applied.
    if (!joining && body.events?.length) {
      const fresh = (await redis(body.events.map((e) => ['SADD', KEYS.ids, e.id]))) as number[];
      const add = body.events.filter((_, i) => fresh[i] === 1);
      if (add.length) await redis(add.map((e) => ['XADD', KEYS.events, '*', 'e', JSON.stringify(e)]));
    }

    const from = joining ? snapshot.seq : body.cursor || snapshot.seq;
    const [range] = await redis([['XRANGE', KEYS.events, `(${from}`, '+', 'COUNT', PAGE]]);
    const events = readEvents(range);
    return json({
      epoch,
      cursor: events.length ? events[events.length - 1].seq : from,
      events: events.map((e) => e.event),
      more: events.length === PAGE,
      snapshot: joining ? snapshot.data : undefined,
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Sync failed' }, 502);
  }
}
