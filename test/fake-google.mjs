// A stand-in for Google sign-in and Drive that keeps files in memory.
import assert from 'node:assert/strict';
import { Response } from 'miniflare';

/** Drive files by id: { name, type, parent, props, data, trashed, modified }. */
export const files = new Map();
/** "down": Drive is failing. "ended": the refresh token no longer works. */
export const google = { down: false, ended: false, mail: 'ok' };
/** Emails sent, newest last: { to, subject, html }. */
export const mails = [];
const decode = (s, how = 'base64') => Buffer.from(s, how).toString('utf8');

const FOLDER = 'application/vnd.google-apps.folder';
let count = 0;
const meta = (id, f) => ({ id, name: f.name, mimeType: f.type, parents: [f.parent], appProperties: f.props, modifiedTime: f.modified, ...(f.data && { size: String(f.data.length) }) });

/** Understands just the searches the Worker makes. */
const matches = (q) => {
  const tests = q.split(' and ').reduce((all, part) => {
    // "appProperties has { key=.. and value=.. }" was cut in two.
    if (part.startsWith('value=')) all[all.length - 1] += ` and ${part}`;
    else all.push(part);
    return all;
  }, []);
  return (id, f) =>
    tests.every((t) => {
      let m;
      if (t === 'trashed = false') return !f.trashed;
      if ((m = /^mimeType = '(.+)'$/.exec(t))) return f.type === m[1];
      if ((m = /^'(.+)' in parents$/.exec(t))) return f.parent === m[1];
      if ((m = /^name contains '(.*)'$/.exec(t))) return f.name.toLowerCase().includes(m[1].replace(/\\(.)/g, '$1').toLowerCase());
      if ((m = /^appProperties has \{ key='(\w+)' and value='([\w-]+)' \}$/.exec(t))) return f.props?.[m[1]] === m[2];
      throw new Error(`Unknown search: ${t}`);
    });
};

export const answer = async (request) => {
  const url = new URL(request.url);
  if (url.hostname === 'oauth2.googleapis.com') {
    const f = Object.fromEntries(new URLSearchParams(await request.text()));
    assert.deepEqual(f, { grant_type: 'refresh_token', client_id: 'id', client_secret: 'secret', refresh_token: 'refresh' });
    return google.ended ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : Response.json({ access_token: 'google-token', expires_in: 3600 });
  }
  if (url.hostname === 'gmail.googleapis.com') {
    assert.equal(request.headers.get('Authorization'), 'Bearer google-token');
    if (google.mail !== 'ok') return Response.json({ error: { details: [{ reason: google.mail }] } }, { status: 403 });
    const [head, body] = decode((await request.json()).raw, 'base64url').split('\r\n\r\n');
    mails.push({ to: /^To: (.+)$/m.exec(head)[1].trim(), subject: decode(/=\?UTF-8\?B\?(.+)\?=/.exec(head)[1]), html: decode(body) });
    return Response.json({ id: 'mail' });
  }
  assert.equal(url.hostname, 'www.googleapis.com');
  assert.equal(request.headers.get('Authorization'), 'Bearer google-token');
  if (google.down) return new Response('down', { status: 503 });

  if (url.pathname === '/drive/v3/about') {
    const usage = [...files.values()].reduce((n, f) => n + (f.data?.length ?? 0), 0);
    return Response.json({ storageQuota: { limit: String(15 * 1024 ** 3), usage: String(usage) } });
  }
  if (request.method === 'PUT') {
    const id = url.searchParams.get('upload_id');
    files.get(id).data = Buffer.from(await request.arrayBuffer());
    return Response.json({ id });
  }
  const id = url.pathname.split('/files/')[1]?.split('/')[0];
  if (id && !files.has(id)) return new Response('missing', { status: 404 });

  if (request.method === 'POST' || request.method === 'PATCH') {
    const body = await request.json();
    const target = id ?? `drive-file-${++count}`;
    const f = files.get(target) ?? { type: body.mimeType ?? request.headers.get('X-Upload-Content-Type'), parent: body.parents?.[0] };
    files.set(target, f);
    f.modified = new Date().toISOString();
    if (body.name) f.name = body.name;
    if (body.trashed) f.trashed = true;
    if (body.appProperties) f.props = { ...f.props, ...body.appProperties };
    if (url.searchParams.has('addParents')) {
      assert.equal(url.searchParams.get('removeParents'), f.parent);
      f.parent = url.searchParams.get('addParents');
    }
    return url.pathname.startsWith('/upload/')
      ? new Response('', { headers: { Location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${target}` } })
      : Response.json({ id: target });
  }

  if (!id) {
    const found = [...files].filter(([i, f]) => matches(url.searchParams.get('q'))(i, f));
    const order = url.searchParams.get('orderBy');
    if (order === 'createdTime desc') found.reverse();
    if (order === 'folder,name_natural') found.sort(([, a], [, b]) => (b.type === FOLDER) - (a.type === FOLDER) || a.name.localeCompare(b.name));
    return Response.json({ files: found.map(([i, f]) => meta(i, f)) });
  }
  const f = files.get(id);
  if (url.pathname.endsWith('/export')) return new Response('%PDF-1.4 test', { headers: { 'Content-Type': 'application/pdf' } });
  if (url.searchParams.get('alt') === 'media') return new Response(f.data, { headers: { 'Content-Type': f.type } });
  return Response.json(meta(id, f));
};

/** What the owner would see in a system folder. */
export const inFolder = (label) => {
  const [id] = [...files].find(([, f]) => f.props?.pos === label && !f.trashed) ?? [];
  return [...files].filter(([, f]) => id && f.parent === id).map(([i, f]) => ({ ...f, id: i })).sort((a, b) => a.name.localeCompare(b.name));
};
