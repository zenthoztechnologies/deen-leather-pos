// Runs the real Worker in Cloudflare's local runtime with a fresh D1 database and a stand-in for Google.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { convertV4MiniflareOptions, Miniflare, Response as MfResponse } from 'miniflare';

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const bucket = new Map();
let googleDown = false;

const google = async (request) => {
  const url = new URL(request.url);
  if (url.hostname === 'oauth2.googleapis.com') {
    const jwt = new URLSearchParams(await request.text()).get('assertion');
    const [h, c, s] = jwt.split('.');
    const ok = createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, s, 'base64url');
    return ok ? MfResponse.json({ access_token: 'google-token', expires_in: 3600 }) : new MfResponse('bad signature', { status: 401 });
  }
  assert.equal(url.hostname, 'storage.googleapis.com');
  assert.equal(request.headers.get('Authorization'), 'Bearer google-token');
  if (googleDown) return new MfResponse('down', { status: 503 });
  if (request.method === 'POST') {
    bucket.set(url.searchParams.get('name'), Buffer.from(await request.arrayBuffer()));
    return MfResponse.json({});
  }
  const file = bucket.get(decodeURIComponent(url.pathname.split('/o/')[1]));
  return file ? new MfResponse(file) : new MfResponse('missing', { status: 404 });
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
    bindings: { SETUP_CODE: 'let-me-in', GCS_BUCKET: 'shop', GCP_CLIENT_EMAIL: 'pos@shop.test', GCP_PRIVATE_KEY: privateKey.replace(/\n/g, '\\n') },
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

test('the owner account needs the setup code and can be made only once', async () => {
  assert.deepEqual((await call('/api/status')).body, { needsSetup: true });
  const me = { username: 'Owner', name: 'Test Owner', key: key('a') };
  assert.equal((await call('/api/setup', { body: { ...me, setupCode: 'wrong' } })).status, 401);
  const made = await call('/api/setup', { body: { ...me, setupCode: 'let-me-in' } });
  assert.equal(made.status, 200);
  assert.equal(made.body.user.username, 'owner');
  owner = made.body.token;
  assert.equal((await call('/api/setup', { body: { ...me, username: 'other', setupCode: 'let-me-in' } })).status, 409);
  assert.deepEqual((await call('/api/status')).body, { needsSetup: false });
});

test('nothing works without signing in', async () => {
  for (const [path, body] of [['/api/users'], ['/api/storage'], ['/api/sync', {}], ['/api/snapshot?after=0', {}], ['/api/photos', {}], ['/api/backup', {}]]) {
    assert.equal((await call(path, { body })).status, 401, path);
    assert.equal((await call(path, { body, token: key('0') })).status, 401, path);
  }
});

test('neither keys nor session tokens are stored readable', async () => {
  const dump = JSON.stringify([(await db.prepare('SELECT * FROM users').all()).results, (await db.prepare('SELECT * FROM sessions').all()).results]);
  assert.ok(!dump.includes(key('a')) && !dump.includes(owner));
});

test('the owner adds a cashier; cashiers cannot manage accounts, data or backups', async () => {
  const add = { username: 'till1', name: 'Till One', role: 'cashier', outletId: 'store-kcc', key: key('b') };
  assert.equal((await call('/api/users', { token: owner, body: add })).status, 200);
  assert.equal((await call('/api/users', { token: owner, body: add })).status, 409);
  const signedIn = await call('/api/login', { body: { username: 'till1', key: key('b') } });
  assert.equal(signedIn.body.user.outletId, 'store-kcc');
  till = signedIn.body.token;
  for (const [path, body] of [['/api/users'], ['/api/users', add], ['/api/users/owner', { key: key('b') }], ['/api/snapshot?after=0', {}], ['/api/photos', {}], ['/api/backup', {}]])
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
  assert.deepEqual(seen.events.map((e) => [e.id, e.user]), [['e1', 'till1'], ['e2', 'till1']]);
  assert.deepEqual(seen.events[0].action, { type: 'addOrder', note: "it's \"quoted\"" });
  assert.equal((await call('/api/sync', { token: owner, body: { epoch: 1, cursor: seen.cursor } })).body.events.length, 0);
});

test('a cashier cannot send owner changes', async () => {
  const events = [
    event('x1', { type: 'setStock' }),
    event('x2', { type: 'settings', patch: { superOwnerPin: '1' } }),
    event('x3', { type: 'settings', patch: { paperWidth: '58mm' } }),
    event('x4', { type: 'hydrate', data: {} }),
  ];
  const r = (await call('/api/sync', { token: till, body: { epoch: 1, cursor: 2, events } })).body;
  assert.deepEqual(r.rejected, ['x1', 'x2', 'x4']);
  assert.deepEqual(r.events.map((e) => e.id), ['x3']);
});

test('photos go to Google storage and only JPEGs are taken', async () => {
  const photo = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
  assert.equal((await call('/api/photos', { token: owner, raw: '<script>' })).status, 400);
  const { url } = (await call('/api/photos', { token: owner, raw: photo })).body;
  const res = await mf.dispatchFetch(`http://pos.test${url}`);
  assert.equal(res.headers.get('Content-Type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), photo);
  assert.equal((await call('/photos/..%2Fbackups%2Fx')).status, 404);
});

test('backups hold everything, continue where they stopped, and report failures', async () => {
  googleDown = true;
  assert.equal((await call('/api/backup', { token: owner, method: 'POST' })).status, 502);
  assert.match((await call('/api/storage', { token: owner })).body.error, /503/);
  googleDown = false;
  const done = await call('/api/backup', { token: owner, method: 'POST' });
  assert.ok(done.body.lastBackup && !done.body.error);
  const files = () => [...bucket.keys()].filter((k) => k.startsWith('backups/')).sort();
  assert.equal(files().length, 2);
  assert.deepEqual(JSON.parse(bucket.get(files()[0])).map((e) => e.id), ['e1', 'e2', 'x3']);
  assert.ok(JSON.parse(bucket.get('backups/epoch-0001/snapshot.json')).note);
  await call('/api/backup', { token: owner, method: 'POST' });
  assert.equal(files().length, 2);
});

test('after a reset, a device with old changes joins the new data instead', async () => {
  assert.equal((await call('/api/snapshot?after=1', { token: owner, body: { fresh: true } })).status, 200);
  const r = (await call('/api/sync', { token: till, body: { epoch: 1, cursor: 2, events: [event('old', { type: 'addOrder' })] } })).body;
  assert.deepEqual([r.epoch, r.snapshot, r.events], [2, { fresh: true }, []]);
});

test('turning an account off or changing its password signs it out at once', async () => {
  assert.equal((await call('/api/users/owner', { token: owner, body: { active: false } })).status, 400);
  await call('/api/users/till1', { token: owner, body: { active: false } });
  assert.equal((await call('/api/sync', { token: till, body: {} })).status, 401);
  assert.equal((await call('/api/login', { body: { username: 'till1', key: key('b') } })).status, 401);
  await call('/api/users/till1', { token: owner, body: { active: true } });
  await call('/api/users/till1', { token: owner, body: { key: key('c') } });
  assert.equal((await call('/api/login', { body: { username: 'till1', key: key('b') } })).status, 401);
  assert.equal((await call('/api/login', { body: { username: 'till1', key: key('c') } })).status, 200);
});

test('password guessing is stopped, even when all guesses arrive together', async () => {
  const guess = (ip) => call('/api/login', { ip, body: { username: 'owner', key: key('d') } });
  const replies = await Promise.all(Array.from({ length: 20 }, () => guess('9.9.9.9')));
  assert.equal(replies.filter((r) => r.status === 401).length, 8);
  assert.equal(replies.filter((r) => r.status === 429).length, 12);
  assert.equal((await call('/api/login', { ip: '2.2.2.2', body: { username: 'owner', key: key('a') } })).status, 200);
});
