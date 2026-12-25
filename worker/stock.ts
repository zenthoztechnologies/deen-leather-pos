import { requireOwner, requireUser } from './auth';
import { HttpError, json, jsonText, readText } from './http';

/*
 * The stock page: opened with a link and no sign-in, so the link holds a long secret. The shops' devices
 * send what it shows after each sync (src/lib/stockView.ts); it has no prices or customers.
 */

const MAX_BYTES = 1_500_000;

/** Only for the shared data of this moment: a device that is behind cannot put older figures back. */
export const putStockView = async (request: Request, env: Env) => {
  await requireUser(request, env);
  const { searchParams } = new URL(request.url);
  const epoch = Number(searchParams.get('epoch'));
  const cursor = Number(searchParams.get('cursor'));
  if (!Number.isSafeInteger(epoch) || !Number.isSafeInteger(cursor) || epoch < 1 || cursor < 0) throw new HttpError(400, 'Bad request');
  const data = await readText(request, MAX_BYTES);
  if (!data.startsWith('{"places":[') || !data.endsWith('}')) throw new HttpError(400, 'Bad request');
  await env.DB.prepare(
    `UPDATE stock_page SET data = ?1, epoch = ?2, cursor = ?3, at = ?4
     WHERE id = 1 AND (epoch < ?2 OR (epoch = ?2 AND cursor <= ?3))
       AND ?2 = (SELECT epoch FROM sync_state)
       AND ?3 <= (SELECT COALESCE(MAX(seq), 0) FROM events WHERE epoch = ?2)`
  )
    .bind(data, epoch, cursor, Date.now())
    .run();
  return json({ ok: true });
};

/** No sign-in: the key from the link is enough. */
export const getStockView = async (request: Request, env: Env) => {
  const key = request.headers.get('X-Stock-Key') ?? '';
  const row = /^[0-9a-f]{32}$/.test(key) ? await env.DB.prepare('SELECT data FROM stock_page WHERE key = ?').bind(key).first<{ data: string | null }>() : null;
  if (!row) throw new HttpError(403, 'This link does not work any more. Ask the owner for the new one.');
  return jsonText(row.data ?? '{"places":[],"products":[],"moves":[]}');
};

export const stockLink = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  // A new key stops every link given out before.
  if (request.method === 'POST') await env.DB.prepare('UPDATE stock_page SET key = lower(hex(randomblob(16))) WHERE id = 1').run();
  return json(await env.DB.prepare('SELECT key FROM stock_page WHERE id = 1').first<{ key: string }>());
};
