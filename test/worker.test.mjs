// Runs the real Worker in Cloudflare's local runtime with a fresh D1 database and a stand-in for Google.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { answer, files, google, inFolder, mails } from './fake-google.mjs';

let mf, db, out;
const key = (c) => c.repeat(64);
const call = async (path, { token, body, raw, ip = '1.1.1.1', method, headers } = {}) => {
  const res = await mf.dispatchFetch(`http://pos.test${path}`, {
    method: method ?? (body !== undefined || raw !== undefined ? 'POST' : 'GET'),
    headers: { 'CF-Connecting-IP': ip, ...(token && { Authorization: `Bearer ${token}` }), ...headers },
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
    outboundService: answer,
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

test('the starting password creates the logins of the front page, once', async () => {
  assert.equal((await call('/api/status')).body.needsSetup, true);
  const keys = { owner: key('a'), 'deen-leather': key('b'), 'liberty-rexine': key('c'), warehouse: key('d') };
  assert.equal((await call('/api/setup', { body: { keys: { owner: key('a') } } })).status, 400);
  const tries = await Promise.all([call('/api/setup', { body: { keys } }), call('/api/setup', { body: { keys } })]);
  assert.deepEqual(tries.map((r) => r.status).sort(), [200, 409]);
  const made = tries.find((r) => r.status === 200);
  assert.equal(made.body.user.role, 'admin');
  owner = made.body.token;
  assert.equal((await call('/api/setup', { body: { keys } })).status, 409);
  assert.deepEqual((await call('/api/status')).body, { needsSetup: false, unset: ['super'] });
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
    event('x5', { type: 'settings', patch: { hideTotalsAt: [] } }),
  ];
  const r = (await call('/api/sync', { token: till, body: { epoch: 1, cursor: 2, events } })).body;
  assert.deepEqual(r.rejected, ['x1', 'x2', 'x4', 'x5']);
  assert.deepEqual(r.events.map((e) => e.id), ['x3']);
});

test('the warehouse changes only its own stock', async () => {
  const { token, user } = (await call('/api/login', { body: { username: 'warehouse', key: key('d') } })).body;
  assert.deepEqual([user.role, user.outletId], ['warehouse', 'store-warehouse']);
  const grn = { outletId: 'store-warehouse', poId: 'po1', paid: 0 };
  const events = [
    event('w1', { type: 'stock', outletId: 'store-kcc', set: 9 }),
    event('w2', { type: 'transfer', from: 'store-kcc', to: 'store-warehouse' }),
    event('w3', { type: 'receiveGoods', grn: { ...grn, paid: 500 } }),
    event('w4', { type: 'receiveGoods', grn: { ...grn, poId: undefined } }),
    event('w5', { type: 'addOrder' }),
    event('w6', { type: 'settings', patch: { paperWidth: '58mm' } }),
  ];
  const r = (await call('/api/sync', { token, body: { epoch: 1, cursor: 0, events } })).body;
  assert.deepEqual(r.rejected, ['w1', 'w2', 'w3', 'w4', 'w5', 'w6']);
  assert.equal((await call('/api/stock/link', { token })).status, 403);
});

test('photos go to Google Drive and only JPEGs are taken', async () => {
  google.ended = true;
  assert.match((await call('/api/backup', { token: owner, method: 'POST' })).body.error, /new refresh token/);
  google.ended = false;
  const photo = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
  assert.equal((await call('/api/photos', { token: owner, raw: '<script>' })).status, 400);
  const { url } = (await call('/api/photos?name=Red%20Rexine', { token: owner, raw: photo })).body;
  assert.deepEqual(inFolder('photos').map((f) => f.name), ['Red Rexine.jpg']);
  assert.equal(inFolder('root').some((f) => f.props?.pos === 'photos'), true);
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
  google.down = true;
  assert.equal((await call('/api/backup', { token: owner, method: 'POST' })).status, 502);
  assert.match((await call('/api/storage', { token: owner })).body.error, /503/);
  google.down = false;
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

const drive = async (at = '') => (await call(`/api/drive?${at}`, { token: owner })).body;
const change = (path, body, token = owner) => call(`/api/drive/${path}`, { token, body });

test('the Drive tab: folders, uploads, rename, move, search and delete', async () => {
  const home = await drive();
  assert.deepEqual(home.items.map((i) => i.name), ['Backups', 'Bill uploads', 'Customer bills', 'Full backups', 'Invoices', 'Product photos', 'Quotations', 'Reports', 'Uploads']);
  assert.ok(home.items.every((i) => i.system));
  // Opening it again makes no second set.
  assert.equal((await drive()).items.length, 9);

  assert.equal((await change('folder', { name: 'Rent' })).status, 200);
  const rent = (await drive()).items.find((i) => i.name === 'Rent');
  assert.equal(rent.system, false);
  const up = await call(`/api/drive/upload?name=lease.pdf&parent=${rent.id}`, { token: owner, raw: 'PDF' });
  assert.equal(up.status, 200);
  let [lease] = (await drive(`folder=${rent.id}`)).items;
  assert.equal(lease.size, 3);
  assert.equal((await call(`/api/drive/file?id=${lease.id}`, { token: owner })).body, 'PDF');

  await change('change', { id: lease.id, name: "Shop's lease.pdf" });
  const bills = home.items.find((i) => i.name === 'Bill uploads');
  assert.equal((await change('change', { id: lease.id, parent: bills.id })).status, 200);
  assert.equal((await drive(`folder=${rent.id}`)).items.length, 0);
  assert.equal((await drive(`find=${encodeURIComponent("shop's")}`)).items[0].id, lease.id);
  assert.equal((await change('delete', { id: rent.id })).status, 200);
  assert.equal((await drive()).items.length, 9);

  const space = (await call('/api/drive/space', { token: owner })).body;
  assert.ok(space.used > 0 && space.limit === 15 * 1024 ** 3);
});

test('system folders, backups and photos cannot be changed, and shops have no access', async () => {
  const { items } = await drive();
  for (const i of items) {
    assert.equal((await change('delete', { id: i.id })).status, 403);
    assert.equal((await change('change', { id: i.id, name: 'x' })).status, 403);
  }
  const backups = items.find((i) => i.name === 'Backups');
  const inside = await drive(`folder=${backups.id}`);
  assert.ok(inside.managed && inside.items.length && inside.items.every((i) => i.managed));
  assert.equal((await change('delete', { id: inside.items[0].id })).status, 403);
  assert.equal((await call(`/api/drive/upload?name=x&parent=${backups.id}`, { token: owner, raw: 'x' })).status, 403);
  assert.equal((await change('delete', { id: inFolder('photos')[0].id })).status, 403);
  assert.equal((await call('/api/drive', { token: till })).status, 403);
  assert.equal((await change('delete', { id: backups.id }, till)).status, 403);
  assert.equal((await call(`/api/drive/file?id=${inside.items[0].id}`)).status, 401);
  assert.equal((await change('folder', { name: '  ' })).status, 400);
  assert.equal((await drive("folder=x'%20or%20'")).error, 'Bad request');
});

test('tills file bills by month or customer, and a changed bill replaces its copy', async () => {
  const bill = (extra) => call('/api/bills', { token: till, body: { order: 'ord-1', month: '2026-12', name: 'DSV-1', html: '<html>one</html>', ...extra } });
  assert.equal((await bill()).status, 200);
  assert.equal((await bill({ html: '<html>two</html>', name: 'DSV-1 (deleted)' })).status, 200);
  assert.equal((await bill({ order: 'ord-2', name: 'DSV-2', customerId: 'cus-7', customerName: 'Rizvi & Sons' })).status, 200);
  assert.deepEqual(inFolder('invoices').map((f) => f.name), ['2026-12']);
  const [saved, ...others] = inFolder('month-2026-12');
  assert.equal(others.length, 0);
  assert.equal(saved.name, 'DSV-1 (deleted)');
  assert.equal(String(saved.data), '<html>two</html>');
  assert.deepEqual(inFolder('customers').map((f) => f.name), ['Rizvi & Sons']);
  assert.deepEqual(inFolder('customer-cus-7').map((f) => f.name), ['DSV-2']);
  assert.equal((await bill({ order: "x' or '" })).status, 400);
  assert.equal((await call('/api/bills', { body: {} })).status, 401);
  assert.match((await call(`/api/drive/file?id=${saved.id}`, { token: owner })).body, /^%PDF/);
});

test('invoice and quotation PDFs replace their earlier copy, and tills open slips but nothing else', async () => {
  const pdf = (query, headers) => call(`/api/papers?month=2026-12&${query}`, { token: till, raw: '%PDF-1 a', headers });
  assert.equal((await pdf('paper=doc-1&kind=invoice&name=Invoice 1.pdf')).status, 200);
  assert.equal((await pdf('paper=doc-1&kind=invoice&name=Invoice 1.pdf')).status, 200);
  assert.equal(inFolder('month-2026-12').filter((f) => f.name === 'Invoice 1.pdf').length, 1);
  assert.equal((await pdf('paper=doc-2&kind=quotation&name=Q.pdf')).status, 200);
  assert.deepEqual(inFolder('quotes-2026-12').map((f) => f.name), ['Q.pdf']);
  assert.equal((await pdf('paper=doc-3&kind=invoice&name=C.pdf&customer=cus-7', { 'X-Customer': encodeURIComponent('Rizvi & Sons') })).status, 200);
  assert.ok(inFolder('customer-cus-7').some((f) => f.name === 'C.pdf'));
  assert.equal((await call('/api/papers?paper=d&kind=invoice&month=2026-12&name=x', { token: till, raw: '<html>' })).status, 400);
  assert.equal((await pdf('paper=d&kind=other&name=x')).status, 400);

  const slip = await call('/api/slips?name=Slip.pdf', { token: till, raw: '%PDF-1 slip' });
  assert.equal((await call(`/api/slips?id=${slip.body.id}`, { token: till })).body, '%PDF-1 slip');
  assert.equal((await call('/api/slips?name=x.html', { token: till, raw: '<script>' })).status, 400);
  assert.equal((await call(`/api/slips?id=${inFolder('backups')[0].id}`, { token: till })).status, 404);
  assert.equal((await call(`/api/slips?id=${slip.body.id}`)).status, 401);
});

test('questions need a sign-in, and a failing AI gives a plain message', async () => {
  assert.equal((await call('/api/ask', { body: { question: 'sales today' } })).status, 401);
  assert.equal((await call('/api/ask', { token: till, body: { question: ' ' } })).status, 400);
  const r = await call('/api/ask', { token: till, body: { question: 'sales today' } });
  assert.deepEqual([r.status, /normal search/.test(r.body.error)], [502, true]);
});

test('owner emails: test, monthly report once, stock alerts only for new items', async () => {
  const low = (...names) => names.map((name) => ({ key: name, name, shop: 'Deen Leather', left: '2 meter' }));
  const month = { shops: [{ name: 'Deen Leather', bills: 2, sales: 1000, profit: 400, expenses: 100, unpaid: 0 }, { name: 'Liberty Rexine', bills: 1, sales: 500, profit: 200, expenses: 0, unpaid: 500 }], top: [{ name: 'Rexine <b>', amount: 900 }] };
  const digest = (...names) => call('/api/digest', { token: till, body: { months: { '2026-12': month }, low: low(...names), lowCount: names.length } });
  const morning = async (day) => (await mf.getWorker()).scheduled({ cron: '30 2 * * *', scheduledTime: new Date(`${day}T02:30:00Z`) });

  assert.equal((await call('/api/digest', { body: {} })).status, 401);
  assert.equal((await call('/api/digest', { token: till, body: { months: { x: month }, low: [], lowCount: 0 } })).status, 400);
  assert.equal((await digest('Foam')).status, 200);

  assert.equal((await call('/api/email', { token: till })).status, 403);
  assert.equal((await call('/api/email/test', { token: till, method: 'POST' })).status, 403);
  const save = (address) => call('/api/email', { token: owner, body: { address, monthly: true, stock: true } });
  for (const bad of ['no', 'a@b.lk, c@d.lk', 'a@b.lk\r\nBcc: c@d.lk']) assert.equal((await save(bad)).status, 400);
  assert.equal((await save('owner@example.com')).body.address, 'owner@example.com');

  google.mail = 'ACCESS_TOKEN_SCOPE_INSUFFICIENT';
  const refused = await call('/api/email/test', { token: owner, method: 'POST' });
  assert.deepEqual([refused.status, /new refresh token/.test(refused.body.error)], [502, true]);
  google.mail = 'SERVICE_DISABLED';
  assert.match((await call('/api/email/test', { token: owner, method: 'POST' })).body.error, /not enabled/);
  google.mail = 'ok';
  assert.equal((await call('/api/email/test', { token: owner, method: 'POST' })).status, 200);
  assert.equal(mails.at(-1).to, 'owner@example.com');
  assert.match(mails.at(-1).html, /Rexine &lt;b&gt;/);

  mails.length = 0;
  await morning('2026-12-31');
  assert.deepEqual(mails.map((m) => m.subject), ['Leather House stock: 1 more product is running low']);
  await morning('2027-01-01');
  assert.equal(mails[1].subject, 'Leather House report, December 2026');
  assert.match(mails[1].html, /LKR 1,500/);
  await morning('2027-01-02');
  assert.equal(mails.length, 2);

  await digest('Foam', 'Glue');
  google.mail = 'down';
  await morning('2027-01-03');
  google.mail = 'ok';
  assert.equal(mails.length, 2);
  await morning('2027-01-04');
  assert.match(mails[2].html, /Glue \(new\)/);
  assert.equal(mails.length, 3);

  await call('/api/email', { token: owner, body: { address: 'owner@example.com', monthly: false, stock: false } });
  await digest('Foam', 'Glue', 'Tape');
  await morning('2027-02-01');
  assert.equal(mails.length, 3);
});

test('exported reports are kept under Reports', async () => {
  await call('/api/uploads?to=reports&name=sales.csv', { token: owner, raw: 'a,b' });
  assert.match(inFolder('reports')[0].name, /sales\.csv$/);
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
  assert.equal(sets()[0].props.pos, 'unfinished');
  await run();
  await run();
  assert.equal(sets().length, 1);
  assert.equal(sets()[0].props.pos, 'fullset');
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

test('the stock page opens with its link alone, and only current figures replace it', async () => {
  // The passwords were changed by the tests above.
  const signIn = async (username, c) => (await call('/api/login', { ip: '3.3.3.3', body: { username, key: key(c) } })).body.token;
  const owner = await signIn('owner', '9');
  const till = await signIn('deen-leather', 'e');
  const view = (key) => call('/api/stock', { headers: { 'X-Stock-Key': key } });
  assert.equal((await call('/api/stock/link')).status, 401);
  assert.equal((await call('/api/stock/link', { token: till })).status, 403);
  const { key: link } = (await call('/api/stock/link', { token: owner })).body;
  assert.match(link, /^[0-9a-f]{32}$/);
  assert.equal((await call('/api/stock')).status, 403);
  assert.equal((await view('0'.repeat(32))).status, 403);
  assert.deepEqual((await view(link)).body, { places: [], products: [], moves: [] });

  const { epoch } = await db.prepare('SELECT epoch FROM sync_state').first();
  const { seq } = await db.prepare('SELECT COALESCE(MAX(seq), 0) seq FROM events WHERE epoch = ?').bind(epoch).first();
  const put = (name, e = epoch, c = seq, token = till) => call(`/api/stock?epoch=${e}&cursor=${c}`, { token, raw: `{"places":[{"name":"${name}"}],"products":[],"moves":[]}` });
  const shown = async () => (await view(link)).body.places[0]?.name;

  assert.equal((await call(`/api/stock?epoch=${epoch}&cursor=${seq}`, { raw: '{"places":[]}' })).status, 401);
  assert.equal((await put('now')).status, 200);
  assert.equal(await shown(), 'now');
  // Behind, or claiming changes that do not exist.
  await put('ahead', epoch, seq + 1);
  await put('ahead', epoch + 1, seq);
  if (seq > 0) await put('old', epoch, seq - 1);
  assert.equal(await shown(), 'now');
  assert.equal((await call(`/api/stock?epoch=${epoch}&cursor=${seq}`, { token: till, raw: '<b>' })).status, 400);

  const fresh = (await call('/api/stock/link', { token: owner, method: 'POST' })).body.key;
  assert.notEqual(fresh, link);
  assert.equal((await view(link)).status, 403);
  assert.equal((await view(fresh)).status, 200);
});

test('the warehouse may count, send and receive its own stock', async () => {
  const { token } = (await call('/api/login', { ip: '4.4.4.4', body: { username: 'warehouse', key: key('d') } })).body;
  const { epoch, cursor } = (await call('/api/sync', { token, body: {} })).body;
  const at = 'store-warehouse';
  const events = [
    event('ok1', { type: 'stock', outletId: at, set: 9 }),
    event('ok2', { type: 'transfer', from: at, to: 'store-kcc' }),
    event('ok3', { type: 'receiveGoods', grn: { outletId: at, poId: 'po1', paid: 0 } }),
  ];
  assert.deepEqual((await call('/api/sync', { token, body: { epoch, cursor, events } })).body.rejected, []);
});

test('the super admin has a password the admin allows once and cannot change after', async () => {
  const ip = '5.5.5.5';
  const owner = (await call('/api/login', { ip, body: { username: 'owner', key: key('9') } })).body.token;
  const first = (ownerKey, k) => call('/api/first-password', { ip, body: { username: 'super', ownerKey, key: key(k) } });
  assert.equal((await call('/api/login', { ip, body: { username: 'super', key: key('1') } })).status, 401);
  assert.equal((await call('/api/password', { ip, token: owner, body: { username: 'super', ownerKey: key('9'), key: key('2') } })).status, 403);
  assert.equal((await first(key('8'), '1')).status, 403);
  const made = await first(key('9'), '1');
  assert.equal(made.body.user.role, 'super');
  assert.equal((await first(key('9'), '2')).status, 409);
  assert.deepEqual((await call('/api/status')).body.unset, []);

  const { token } = made.body;
  const change = (username) => call('/api/password', { ip, token, body: { username, ownerKey: key('1'), key: key('3') } });
  assert.equal((await change('owner')).status, 403);
  assert.equal((await call('/api/stock/link', { token })).status, 403);
  const { epoch, cursor } = (await call('/api/sync', { token, body: {} })).body;
  const events = [event('s1', { type: 'settings', patch: { tinNumber: '1', hideTotalsAt: ['store-kcc'] } }), event('s2', { type: 'settings', patch: { currency: 'X' } }), event('s3', { type: 'deleteOrder' })];
  assert.deepEqual((await call('/api/sync', { token, body: { epoch, cursor, events } })).body.rejected, ['s2', 's3']);
  const changed = await change('super');
  assert.equal((await call('/api/sync', { token, body: {} })).status, 401);
  assert.equal((await call('/api/sync', { token: changed.body.token, body: {} })).status, 200);
});
