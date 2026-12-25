import { requireOwner, requireUser } from './auth';
import { HttpError, json, readBody } from './http';
import { eventsJson, readEvents, readSnapshot } from './sync';

/*
 * Google Cloud Storage: product photos and nightly backups. Signs in as a service account
 * (GCP_CLIENT_EMAIL + GCP_PRIVATE_KEY). The bucket stays private; photos are read through this Worker.
 */

const MAX_PHOTO_BYTES = 1_000_000;
/** 500 changes per file; the rest continues the next night. Stays inside the free plan's 50 requests per run. */
const MAX_BACKUP_PAGES = 8;

const connected = (env: Env) => !!(env.GCS_BUCKET && env.GCP_CLIENT_EMAIL && env.GCP_PRIVATE_KEY);

const base64url = (data: string | ArrayBuffer) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** Google access tokens last an hour and belong to the service account, not to a request, so they are reused. */
let cached: { token: string; until: number } | undefined;

const accessToken = async (env: Env) => {
  if (cached && cached.until > Date.now()) return cached.token;
  // The key is pasted from Google's JSON file, where line breaks are written as \n.
  const der = atob(env.GCP_PRIVATE_KEY.replace(/\\n/g, '\n').replace(/-----[^-]+-----|\s/g, ''));
  const signer = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(der, (c) => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: env.GCP_CLIENT_EMAIL,
    scope: 'https://www.googleapis.com/auth/devstorage.read_write',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };
  const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify(claim))}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signer, new TextEncoder().encode(unsigned));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${base64url(signature)}` }),
  });
  if (!res.ok) throw new Error(`Google sign-in failed (${res.status})`);
  const { access_token, expires_in } = await res.json<{ access_token: string; expires_in: number }>();
  cached = { token: access_token, until: Date.now() + (expires_in - 300) * 1000 };
  return access_token;
};

const upload = async (env: Env, name: string, type: string, body: BodyInit) => {
  const res = await fetch(
    `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(env.GCS_BUCKET)}/o?uploadType=media&name=${encodeURIComponent(name)}`,
    { method: 'POST', headers: { Authorization: `Bearer ${await accessToken(env)}`, 'Content-Type': type }, body }
  );
  await res.body?.cancel();
  if (!res.ok) throw new Error(`Google storage refused the file (${res.status})`);
};

/* ---------- Product photos ---------- */

export const addPhoto = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  if (!connected(env)) throw new HttpError(503, 'Google storage is not connected');
  const photo = await readBody(request, MAX_PHOTO_BYTES);
  // The app always sends JPEG; checking the first bytes keeps web pages and scripts out.
  if (photo[0] !== 0xff || photo[1] !== 0xd8 || photo[2] !== 0xff) throw new HttpError(400, 'That file is not a photo');
  const name = `${crypto.randomUUID()}.jpg`;
  await upload(env, `photos/${name}`, 'image/jpeg', photo);
  return json({ url: `/photos/${name}` });
};

/** Open to anyone with the link (an <img> cannot send a sign-in), but the names cannot be guessed. */
export const getPhoto = async (env: Env, name: string) => {
  if (!/^[0-9a-f-]{36}\.jpg$/.test(name) || !connected(env)) throw new HttpError(404, 'Not found');
  const res = await fetch(
    `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(env.GCS_BUCKET)}/o/${encodeURIComponent(`photos/${name}`)}?alt=media`,
    { headers: { Authorization: `Bearer ${await accessToken(env)}` } }
  );
  if (!res.ok) {
    await res.body?.cancel();
    throw res.status === 404 ? new HttpError(404, 'Not found') : new Error(`Google storage replied ${res.status}`);
  }
  return new Response(res.body, {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  });
};

/* ---------- Backups ---------- */

interface BackupState {
  epoch: number;
  backup_epoch: number;
  backup_seq: number;
  backup_at: number | null;
  backup_error: string | null;
}
const readState = (env: Env) => env.DB.prepare('SELECT * FROM sync_state').first<BackupState>();

/**
 * Saves what is new since the last backup: the starting data once per epoch, then the changes in
 * order. The snapshot plus all "changes" files of the same epoch is the complete shop data.
 */
export const backUp = async (env: Env) => {
  if (!connected(env)) return;
  try {
    const state = await readState(env);
    if (!state?.epoch) return;
    const { epoch } = state;
    const folder = `backups/epoch-${String(epoch).padStart(4, '0')}`;
    let seq = state.backup_seq;
    if (state.backup_epoch !== epoch) {
      await upload(env, `${folder}/snapshot.json`, 'application/json', await readSnapshot(env, epoch));
      seq = 0;
      await env.DB.prepare('UPDATE sync_state SET backup_epoch = ?, backup_seq = 0').bind(epoch).run();
    }
    for (let page = 0; page < MAX_BACKUP_PAGES; page++) {
      const rows = await readEvents(env, epoch, seq);
      if (!rows.length) break;
      const last = rows[rows.length - 1].seq;
      const pad = (n: number) => String(n).padStart(10, '0');
      await upload(env, `${folder}/changes-${pad(rows[0].seq)}-${pad(last)}.json`, 'application/json', eventsJson(rows));
      seq = last;
      await env.DB.prepare('UPDATE sync_state SET backup_seq = ? WHERE backup_epoch = ?').bind(seq, epoch).run();
    }
    await env.DB.prepare('UPDATE sync_state SET backup_at = ?, backup_error = NULL').bind(Date.now()).run();
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Backup failed';
    await env.DB.prepare('UPDATE sync_state SET backup_error = ?').bind(message).run();
    throw e;
  }
};

export const storageStatus = async (request: Request, env: Env) => {
  await requireUser(request, env);
  const s = await readState(env);
  return json({ connected: connected(env), lastBackup: s?.backup_at ?? null, error: s?.backup_error ?? null });
};

export const backUpNow = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  if (!connected(env)) throw new HttpError(503, 'Google storage is not connected');
  await backUp(env).catch((e) => {
    throw new HttpError(502, e instanceof Error ? e.message : 'Backup failed');
  });
  return storageStatus(request, env);
};
