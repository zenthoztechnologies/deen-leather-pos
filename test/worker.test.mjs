// Runs the real Worker in Cloudflare's local runtime with a fresh D1 database and a stand-in for Google.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { convertV4MiniflareOptions, Miniflare, Response as MfResponse } from 'miniflare';

/** Drive files by id: { name, type, parent, label, data }. */
const files = new Map();
let googleDown = false;
let ended = false;

const google = async (request) => {
  const url = new URL(request.url);
  if (url.hostname === 'oauth2.googleapis.com') {
    const f = Object.fromEntries(new URLSearchParams(await request.text()));
    assert.deepEqual(f, { grant_type: 'refresh_token', client_id: 'id', client_secret: 'secret', refresh_token: 'refresh' });
    return ended ? MfResponse.json({ error: 'invalid_grant' }, { status: 400 }) : MfResponse.json({ access_token: 'google-token', expires_in: 3600 });
  }
  assert.equal(url.hostname, 'www.googleapis.com');
  assert.equal(request.headers.get('Authorization'), 'Bearer google-token');
  if (googleDown) return new MfResponse('down', { status: 503 });
  if (request.method === 'PUT') {
    files.get(url.searchParams.get('upload_id')).data = Buffer.from(await request.arrayBuffer());
    return MfResponse.json({ id: url.searchParams.get('upload_id') });
  }
  if (request.method === 'POST') {
    const meta = await request.json();
    const id = `drive-file-${files.size + 1}`;
    files.set(id, { name: meta.name, type: request.headers.get('X-Upload-Content-Type') ?? meta.mimeType, parent: meta.parents?.[0], label: meta.appProperties?.pos });
    return url.pathname.startsWith('/upload/')
      ? new MfResponse('', { headers: { Location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${id}` } })
      : MfResponse.json({ id });
  }
  if (request.method === 'PATCH') {
    const body = await request.json();
    const f = files.get(url.pathname.split('/').pop());
    if (body.trashed) f.trashed = true;
    if (body.appProperties) f.label = body.appProperties.pos;
    return MfResponse.json({});
  }
  if (url.pathname === '/drive/v3/files') {
    const label = /value='(\w+)'/.exec(url.searchParams.get('q'))[1];
    const found = [...files].filter(([, f]) => f.label === label && !f.trashed).map(([id]) => ({ id }));
    return MfResponse.json({ files: url.searchParams.get('orderBy') === 'createdTime desc' ? found.reverse() : found });
  }
  const file = files.get(url.pathname.split('/').pop());
  return file ? new MfResponse(file.data, { headers: { 'Content-Type': file.type } }) : new MfResponse('missing', { status: 404 });
};
/** What the owner would see in a Drive folder. */
const inFolder = (label) => {
  const [id] = [...files].find(([, f]) => f.label === label) ?? [];
  return [...files].filter(([, f]) => id && f.parent === id).map(([fileId, f]) => ({ id: fileId, ...f })).sort((a, b) => a.name.localeCompare(b.name));
};

let mf, db, out;
const key = (c) => c.repeat(64);
const call = async (path, { token, body, raw, ip = '1.1.1.1', method } = {}) => {
  const res = await mf.dispatchFetch(`http://pos.test${path}`, {
    method: method ?? (body !== undefined || raw !== undefined ? 'POST' : 'GET'),
    headers: { 'CF-Connecting-IP': ip, ...(token && { Authorization: `Bearer ${token}` }) },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await res.text();
  return { status: res.status, body: res.headers.get('Content-Type')?.includes('json') ? JSON.parse(text) : text };
};
const event = (id, action) => ({ id, at: '2026-12-25T00:00:00Z', action });

before(async () => {
  out = mkdtempSync(join(tmpdir(), 'pos-worker-'));
  execSync(`npx wrangler deploy --dry-run --outdir "${out}"`, { stdio: 'pipe' });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: readFileSync(join(out, 'index.js'), 'utf8'),
    compatibilityDate: '2026-12-01',
    d1Databases: { DB: 'test' },
    bindings: { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_REFRESH_TOKEN: 'refresh' },
    outboundService: google,
  }));
  db = await mf.getD1Database('DB');
  for (const f of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${f}`, 'utf8').replace(/--.*$/gm, '');
    for (const s of sql.split(';').map((x) => x.trim()).filter(Boolean)) await db.prepare(s).run();
  }
});
after(async () => {
  await mf?.dispose();
  rmSync(out, { recursive: true, force: true });
});

let owner, till;

test('the starting password creates all three logins, once', async () => {
  assert.deepEqual((await call('/api/status')).body, { needsSetup: true });
  const keys = { owner: key('a'), 'deen-leather': key('b'), 'liberty-rexine': key('c') };
  assert.equal((await call('/api/setup', { body: { keys: { owner: key('a') } } })).status, 400);
  const tries = await Promise.all([call('/api/setup', { body: { keys } }), call('/api/setup', { body: { keys } })]);
  assert.deepEqual(tries.map((r) => r.status).sort(), [200, 409]);
  const made = tries.find((r) => r.status === 200);
  assert.equal(made.body.user.role, 'admin');
  owner = made.body.token;
  assert.equal((await call('/api/setup', { body: { keys } })).status, 409);
  assert.deepEqual((await call('/api/status')).body, { needsSetup: false });
});

test('nothing works without signing in', async () => {
  for (const [path, body] of [['/api/password', {}], ['/api/storage'], ['/api/sync', {}], ['/api/snapshot?after=0', {}], ['/api/photos', {}], ['/api/backup', {}]]) {
    assert.equal((await call(path, { body })).status, 401, path);
    assert.equal((await call(path, { body, token: key('0') })).status, 401, path);
  }
});

test('neither keys nor session tokens are stored readable', async () => {
  const dump = JSON.stringify([(await db.prepare('SELECT * FROM users').all()).results, (await db.prepare('SELECT * FROM sessions').all()).results]);
  assert.ok(!dump.includes(key('a')) && !dump.includes(owner));
});

test('each shop opens only its own till, and cannot change passwords, data or backups', async () => {
  const deen = await call('/api/login', { body: { username: 'deen-leather', key: key('b') } });
  const liberty = await call('/api/login', { body: { username: 'liberty-rexine', key: key('c') } });
  assert.deepEqual([deen, liberty].map((r) => [r.body.user.role, r.body.user.outletId]), [['cashier', 'store-kcc'], ['cashier', 'store-katugastota']]);
  assert.equal((await call('/api/login', { body: { username: 'owner', key: key('b') } })).status, 401);
  assert.equal((await call('/api/login', { body: { username: 'nobody', key: key('b') } })).status, 400);
  till = deen.body.token;
  const steal = { username: 'owner', ownerKey: key('a'), key: key('b') };
  for (const [path, body] of [['/api/password', steal], ['/api/snapshot?after=0', {}], ['/api/photos', {}], ['/api/backup', {}]])
    assert.equal((await call(path, { token: till, body })).status, 403, path);
});

test('the first snapshot is shared once, including one bigger than a D1 row', async () => {
  assert.deepEqual((await call('/api/sync', { token: till, body: {} })).body, { needSnapshot: true });
  const data = { note: 'සිංහල'.repeat(200_000) };
  assert.equal((await call('/api/snapshot?after=0', { token: owner, body: data })).status, 200);
  assert.equal((await call('/api/snapshot?after=0', { token: owner, body: { other: 1 } })).status, 409);
  const joined = await call('/api/sync', { token: till, body: { epoch: null } });
  assert.deepEqual(joined.body.snapshot, data);
  assert.equal(joined.body.epoch, 1);
});

test('changes reach other devices once, in order', async () => {
  const body = { deviceId: 'd1', epoch: 1, cursor: 0, events: [event('e1', { type: 'addOrder', note: "it's \"quoted\"" }), event('e2', { type: 'openShift' })] };
  await call('/api/sync', { token: till, body });
  await call('/api/sync', { token: till, body }); // the reply got lost, so the till sends again
  const seen = (await call('/api/sync', { token: owner, body: { epoch: 1, cursor: 0 } })).body;
  assert.deepEqual(seen.events.map((e) => [e.id, e.user]), [['e1', 'deen-leather'], ['e2', 'deen-leather']]);
  assert.deepEqual(seen.events[0].action, { type: 'addOrder', note: "it's \"quoted\"" });
  assert.equal((await call('/api/sync', { token: owner, body: { epoch: 1, cursor: seen.cursor } })).body.events.length, 0);
});

test('a cashier cannot send owner changes', async () => {
  const events = [
    event('x1', { type: 'setStock' }),
    event('x2', { type: 'settings', patch: { maxCashierDiscount: 100 } }),
    event('x3', { type: 'settings', patch: { paperWidth: '58mm' } }),
    event('x4', { type: 'hydrate', data: {} }),
  ];
  const r = (await call('/api/sync', { token: till, body: { epoch: 1, cursor: 2, events } })).body;
  assert.deepEqual(r.rejected, ['x1', 'x2', 'x4']);
  assert.deepEqual(r.events.map((e) => e.id), ['x3']);
});

test('photos go to Google Drive and only JPEGs are taken', async () => {
  ended = true;
  assert.match((await call('/api/backup', { token: owner, method: 'POST' })).body.error, /new refresh token/);
  ended = false;
  const photo = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
  assert.equal((await call('/api/photos', { token: owner, raw: '<script>' })).status, 400);
  const { url } = (await call('/api/photos?name=Red%20Rexine', { token: owner, raw: photo })).body;
  assert.deepEqual(inFolder('photos').map((f) => f.name), ['Red Rexine.jpg']);
  assert.equal(inFolder('root').some((f) => f.label === 'photos'), true);
  const res = await mf.dispatchFetch(`http://pos.test${url}`);
  assert.equal(res.headers.get('Content-Type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), photo);
  assert.equal((await call('/photos/..%2Fbackups%2Fx')).status, 404);
  assert.equal((await call('/photos/drive-file-999.jpg')).status, 404);
});

test('imported files are kept in Drive, and cannot be read through a photo link', async () => {
  assert.equal((await call('/api/uploads?name=a.csv', { token: till, raw: 'Name' })).status, 403);
  assert.equal((await call('/api/uploads?name=stock.csv', { token: owner, raw: 'Name,Brand' })).status, 200);
  const [file] = inFolder('uploads');
  assert.match(file.name, /^\d{4}-\d\d-\d\d stock\.csv$/);
  assert.equal(String(file.data), 'Name,Brand');
  assert.equal((await call(`/photos/${file.id}.jpg`)).status, 404);
});

test('backups hold everything, continue where they stopped, and report failures', async () => {
  googleDown = true;
  assert.equal((await call('/api/backup', { token: owner, method: 'POST' })).status, 502);
  assert.match((await call('/api/storage', { token: owner })).body.error, /503/);
  googleDown = false;
  const done = await call('/api/backup', { token: owner, method: 'POST' });
  assert.ok(done.body.lastBackup && !done.body.error);
  const [changes, start] = inFolder('backups');
  assert.equal(inFolder('backups').length, 2);
  assert.deepEqual(JSON.parse(changes.data).map((e) => e.id), ['e1', 'e2', 'x3']);
  assert.equal(start.name, 'set-0001-start.json');
  assert.ok(JSON.parse(start.data).note);
  await call('/api/backup', { token: owner, method: 'POST' });
  assert.equal(inFolder('backups').length, 2);
});

test('after a reset, a device with old changes joins the new data instead', async () => {
  assert.equal((await call('/api/snapshot?after=1', { token: owner, body: { fresh: true } })).status, 200);
  const r = (await call('/api/sync', { token: till, body: { epoch: 1, cursor: 2, events: [event('old', { type: 'addOrder' })] } })).body;
  assert.deepEqual([r.epoch, r.snapshot, r.events], [2, { fresh: true }, []]);
});

test('full backups are complete copies, and only the newest three are kept', async () => {
  const run = async () => (await mf.getWorker()).scheduled({ cron: '*/5 20-22 * * SUN,WED' });
  const sets = () => inFolder('full').filter((f) => !f.trashed);
  const nextWeek = () => db.prepare('UPDATE full_backup SET done_at = 1').run();
  await db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3200)
    INSERT INTO events (id, epoch, device_id, username, at, action) SELECT 'bulk' || i, 2, 'd', 'owner', '2026', '{}' FROM n`).run();

  // Too much for one run: unfinished first, complete after the second, and not repeated the same night.
  await run();
  assert.equal(sets()[0].label, 'unfinished');
  await run();
  await run();
  assert.equal(sets().length, 1);
  assert.equal(sets()[0].label, 'fullset');
  const parts = [...files.values()].filter((f) => f.parent === sets()[0].id);
  assert.deepEqual(JSON.parse(parts.find((f) => f.name === 'start.json').data), { fresh: true });
  const ids = parts.filter((f) => f.name.startsWith('changes-')).flatMap((f) => JSON.parse(f.data).map((e) => e.id));
  assert.equal(ids.length, 3200);
  assert.equal(new Set(ids).size, 3200);
  assert.ok((await call('/api/storage', { token: owner })).body.lastFullBackup);

  const first = sets()[0].id;
  for (let i = 0; i < 2; i++) { await nextWeek(); await run(); await run(); }
  assert.equal(sets().length, 3);
  // The fourth: nothing is removed until it is complete, then only the oldest goes.
  await nextWeek();
  await run();
  assert.equal(sets().length, 4);
  await run();
  assert.equal(sets().length, 3);
  assert.equal(files.get(first).trashed, true);
});

test('a new shop password signs that shop out everywhere and leaves the others alone', async () => {
  const change = (ownerKey) => call('/api/password', { token: owner, body: { username: 'deen-leather', ownerKey, key: key('e') } });
  assert.equal((await change(key('f'))).status, 403);
  assert.equal((await call('/api/sync', { token: till, body: {} })).status, 200);
  assert.equal((await change(key('a'))).status, 200);
  assert.equal((await call('/api/sync', { token: till, body: {} })).status, 401);
  assert.equal((await call('/api/login', { body: { username: 'deen-leather', key: key('b') } })).status, 401);
  assert.equal((await call('/api/login', { body: { username: 'deen-leather', key: key('e') } })).status, 200);
  assert.equal((await call('/api/login', { body: { username: 'liberty-rexine', key: key('c') } })).status, 200);
  assert.equal((await call('/api/storage', { token: owner })).status, 200);
});

test('changing the owner password ends old owner sessions and keeps this one going', async () => {
  const r = await call('/api/password', { token: owner, body: { username: 'owner', ownerKey: key('a'), key: key('9') } });
  assert.equal((await call('/api/storage', { token: owner })).status, 401);
  assert.equal((await call('/api/storage', { token: r.body.token })).status, 200);
  assert.equal((await call('/api/login', { body: { username: 'owner', key: key('a') } })).status, 401);
});

test('password guessing is stopped, even when all guesses arrive together', async () => {
  const guess = (ip) => call('/api/login', { ip, body: { username: 'owner', key: key('d') } });
  const replies = await Promise.all(Array.from({ length: 20 }, () => guess('9.9.9.9')));
  assert.equal(replies.filter((r) => r.status === 401).length, 8);
  assert.equal(replies.filter((r) => r.status === 429).length, 12);
  assert.equal((await call('/api/login', { ip: '2.2.2.2', body: { username: 'owner', key: key('9') } })).status, 200);
});
