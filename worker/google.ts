import { requireOwner, requireUser } from './auth';
import { HttpError, json, readBody } from './http';
import { eventsJson, readEvents, readSnapshot } from './sync';

/*
 * Google Drive: product photos, uploaded files and nightly backups, in a "Leather House POS" folder.
 * Signs in as the shop's Google account with a refresh token that only reaches files this app made
 * (scope drive.file). Nothing in Drive is shared; photos are read through this Worker.
 */

const MAX_UPLOAD_BYTES = 1_000_000;
/** 500 changes per file; the rest continues the next night. Stays inside the free plan's 50 requests per run. */
const MAX_BACKUP_PAGES = 6;
const FILES = 'https://www.googleapis.com/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';

const connected = (env: Env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN);

/** Access tokens last an hour and belong to the shop's account, not to a request, so they are reused. */
let cached: { token: string; until: number } | undefined;

const accessToken = async (env: Env) => {
  if (cached && cached.until > Date.now()) return cached.token;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
    }),
  });
  if (!res.ok) {
    const { error } = await res.json<{ error?: string }>().catch(() => ({ error: undefined }));
    throw new Error(error === 'invalid_grant' ? 'Google access has ended. A new refresh token is needed.' : `Google sign-in failed (${error ?? res.status})`);
  }
  const { access_token, expires_in } = await res.json<{ access_token: string; expires_in: number }>();
  cached = { token: access_token, until: Date.now() + (expires_in - 300) * 1000 };
  return access_token;
};

const drive = async (env: Env, url: string, init: { method?: string; headers?: Record<string, string>; body?: BodyInit } = {}) => {
  const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${await accessToken(env)}` } });
  if (res.ok) return res;
  await res.body?.cancel();
  if (res.status === 404) throw new HttpError(404, 'Not found');
  throw new Error(`Google Drive replied ${res.status}`);
};
const JSON_TYPE = { 'Content-Type': 'application/json' };

const folderIds = new Map<string, string>();
/** Folders are found by a hidden label, so the owner can rename or move them in Drive. */
const folder = async (env: Env, label: string, name: string, parent?: string): Promise<string> => {
  const known = folderIds.get(label);
  if (known) return known;
  const q = `mimeType = '${FOLDER}' and trashed = false and appProperties has { key='pos' and value='${label}' }`;
  const found = await (await drive(env, `${FILES}?${new URLSearchParams({ q, orderBy: 'createdTime', pageSize: '1', fields: 'files(id)' })}`)).json<{ files: { id: string }[] }>();
  let id = found.files[0]?.id;
  if (!id) {
    const made = await drive(env, `${FILES}?fields=id`, {
      method: 'POST',
      headers: JSON_TYPE,
      body: JSON.stringify({ name, mimeType: FOLDER, appProperties: { pos: label }, ...(parent && { parents: [parent] }) }),
    });
    id = (await made.json<{ id: string }>()).id;
  }
  folderIds.set(label, id);
  return id;
};
const SUBFOLDERS = { photos: 'Product photos', uploads: 'Uploads', backups: 'Backups' };

const upload = async (env: Env, to: keyof typeof SUBFOLDERS, name: string, type: string, body: string | Uint8Array) => {
  const parent = folderIds.get(to) ?? (await folder(env, to, SUBFOLDERS[to], await folder(env, 'root', 'Leather House POS')));
  // Google's two-step upload: the simple kinds stop at 5 MB, which a backup can pass.
  const start = await drive(env, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
    method: 'POST',
    headers: { ...JSON_TYPE, 'X-Upload-Content-Type': type },
    body: JSON.stringify({ name, parents: [parent] }),
  });
  await start.body?.cancel();
  const place = start.headers.get('Location');
  if (!place) throw new Error('Google Drive did not accept the file');
  return (await (await drive(env, place, { method: 'PUT', headers: { 'Content-Type': type }, body })).json<{ id: string }>()).id;
};

/** A readable file name for Drive from what the app sent. */
const fileName = (request: Request, fallback: string) =>
  (new URL(request.url).searchParams.get('name') ?? '').replace(/[\u0000-\u001f/\\]/g, ' ').trim().slice(0, 100) || fallback;

/* ---------- Product photos ---------- */

export const addPhoto = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  if (!connected(env)) throw new HttpError(503, 'Google Drive is not connected');
  const photo = await readBody(request, MAX_UPLOAD_BYTES);
  // The app always sends JPEG; checking the first bytes keeps web pages and scripts out.
  if (photo[0] !== 0xff || photo[1] !== 0xd8 || photo[2] !== 0xff) throw new HttpError(400, 'That file is not a photo');
  const id = await upload(env, 'photos', `${fileName(request, 'Product')}.jpg`, 'image/jpeg', photo);
  return json({ url: `/photos/${id}.jpg` });
};

/** Open to anyone with the link (an <img> cannot send a sign-in), but the ids cannot be guessed. */
export const getPhoto = async (env: Env, name: string) => {
  const id = /^([\w-]{10,100})\.jpg$/.exec(name)?.[1];
  if (!id || !connected(env)) throw new HttpError(404, 'Not found');
  const res = await drive(env, `${FILES}/${id}?alt=media`);
  // Backups and uploads are in the same Drive; they never leave through here.
  if (res.headers.get('Content-Type') !== 'image/jpeg') {
    await res.body?.cancel();
    throw new HttpError(404, 'Not found');
  }
  return new Response(res.body, {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  });
};

/** Keeps a copy of a file the owner loaded into the app, such as a product list. */
export const addUpload = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  if (!connected(env)) throw new HttpError(503, 'Google Drive is not connected');
  const file = await readBody(request, MAX_UPLOAD_BYTES);
  await upload(env, 'uploads', `${new Date().toISOString().slice(0, 10)} ${fileName(request, 'upload.csv')}`, 'text/csv', file);
  return json({ ok: true });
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
 * order. The "start" file plus all "changes" files of the same set is the complete shop data.
 */
export const backUp = async (env: Env) => {
  if (!connected(env)) return;
  try {
    const state = await readState(env);
    if (!state?.epoch) return;
    const { epoch } = state;
    const set = `set-${String(epoch).padStart(4, '0')}`;
    let seq = state.backup_seq;
    if (state.backup_epoch !== epoch) {
      await upload(env, 'backups', `${set}-start.json`, 'application/json', await readSnapshot(env, epoch));
      seq = 0;
      await env.DB.prepare('UPDATE sync_state SET backup_epoch = ?, backup_seq = 0').bind(epoch).run();
    }
    for (let page = 0; page < MAX_BACKUP_PAGES; page++) {
      const rows = await readEvents(env, epoch, seq);
      if (!rows.length) break;
      const last = rows[rows.length - 1].seq;
      const pad = (n: number) => String(n).padStart(10, '0');
      await upload(env, 'backups', `${set}-changes-${pad(rows[0].seq)}-${pad(last)}.json`, 'application/json', eventsJson(rows));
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
  if (!connected(env)) throw new HttpError(503, 'Google Drive is not connected');
  await backUp(env).catch((e) => {
    throw new HttpError(502, e instanceof Error ? e.message : 'Backup failed');
  });
  return storageStatus(request, env);
};
