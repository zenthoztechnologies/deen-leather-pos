import { HttpError, json, readJson } from './http';

/*
 * Sign-in. The browser stretches the password (PBKDF2, see src/lib/auth.ts) and sends only the
 * resulting 256-bit key, because password stretching would not fit in the free plan's 10 ms of CPU.
 * That key is as good as a password, so the database keeps only a salted hash of it.
 */

export interface User {
  username: string;
  name: string;
  role: 'admin' | 'cashier';
  outletId?: string;
}

interface UserRow {
  username: string;
  name: string;
  role: 'admin' | 'cashier';
  outlet_id: string | null;
  salt: string;
  key_hash: string;
  active: number;
}

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const digest = (s: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
const sha256 = async (s: string) => hex(new Uint8Array(await digest(s)));
/** Compares hashes of both values, so timing tells nothing about either. */
const same = async (a: string, b: string) => crypto.subtle.timingSafeEqual(await digest(a), await digest(b));

const toUser = (r: UserRow): User => ({ username: r.username, name: r.name, role: r.role, outletId: r.outlet_id ?? undefined });

/* ---------- Checking what was sent ---------- */

const username = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!/^[a-z0-9._-]{3,32}$/.test(s)) throw new HttpError(400, 'Usernames need 3 to 32 letters, numbers, dots or dashes');
  return s;
};
const key = (v: unknown) => {
  if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) throw new HttpError(400, 'Bad request');
  return v;
};
const text = (v: unknown, label: string, max = 80) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s || s.length > max) throw new HttpError(400, `Enter ${label}`);
  return s;
};

/* ---------- Slowing down password guessing ---------- */

const countAttempt = async (env: Env, limits: [key: string, max: number][]) => {
  const now = Date.now();
  // Already blocked: refuse without writing, so an attack cannot use up the daily write allowance.
  const checks = await env.DB.batch<{ count: number }>(
    limits.map(([k]) => env.DB.prepare('SELECT count FROM login_attempts WHERE key = ? AND reset_at > ?').bind(k, now))
  );
  const blocked = () => new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
  if (checks.some((r, i) => (r.results[0]?.count ?? 0) >= limits[i][1])) throw blocked();
  const counted = await env.DB.batch<{ count: number }>(
    limits.map(([k]) =>
      env.DB.prepare(
        `INSERT INTO login_attempts (key, count, reset_at) VALUES (?1, 1, ?2)
         ON CONFLICT (key) DO UPDATE SET
           count = CASE WHEN reset_at > ?3 THEN count + 1 ELSE 1 END,
           reset_at = CASE WHEN reset_at > ?3 THEN reset_at ELSE ?2 END
         RETURNING count`
      ).bind(k, now + WINDOW_MS, now)
    )
  );
  if (counted.some((r, i) => (r.results[0]?.count ?? 0) > limits[i][1])) throw blocked();
};

const ipOf = (request: Request) => request.headers.get('CF-Connecting-IP') ?? 'unknown';

/* ---------- Sessions ---------- */

const startSession = async (env: Env, user: User) => {
  const token = randomHex(32);
  const expiresAt = Date.now() + SESSION_MS;
  await env.DB.prepare('INSERT INTO sessions (token_hash, username, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), user.username, expiresAt)
    .run();
  return json({ token, expiresAt, user });
};

/** Who is asking; refuses anyone not signed in, and accounts that were turned off. */
export const requireUser = async (request: Request, env: Env): Promise<User> => {
  const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) throw new HttpError(401, 'Please sign in');
  const row = await env.DB.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.username = s.username
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`
  )
    .bind(await sha256(token), Date.now())
    .first<UserRow>();
  if (!row) throw new HttpError(401, 'Please sign in again');
  return toUser(row);
};

export const requireOwner = async (request: Request, env: Env) => {
  const user = await requireUser(request, env);
  if (user.role !== 'admin') throw new HttpError(403, 'Only the owner can do this');
  return user;
};

/* ---------- Routes ---------- */

const hasUsers = async (env: Env) => !!(await env.DB.prepare('SELECT 1 FROM users LIMIT 1').first());

export const status = async (env: Env) => json({ needsSetup: !(await hasUsers(env)) });

/** First run only: creates the owner account. Needs SETUP_CODE so a stranger cannot claim a new site. */
export const setup = async (request: Request, env: Env) => {
  const body = await readJson(request);
  if (!env.SETUP_CODE) throw new HttpError(503, 'SETUP_CODE is not set on the server');
  if (await hasUsers(env)) throw new HttpError(409, 'The owner account already exists. Sign in instead.');
  await countAttempt(env, [[`setup:${ipOf(request)}`, 10], ['setup', 50]]);
  if (typeof body.setupCode !== 'string' || !(await same(body.setupCode.trim(), env.SETUP_CODE))) throw new HttpError(401, 'Wrong setup code');
  const user: User = { username: username(body.username), name: text(body.name, 'a name'), role: 'admin' };
  const salt = randomHex(16);
  const made = await env.DB.prepare(
    `INSERT INTO users (username, name, role, salt, key_hash, created_at)
     SELECT ?, ?, 'admin', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)`
  )
    .bind(user.username, user.name, salt, await sha256(salt + key(body.key)), Date.now())
    .run();
  if (!made.meta.changes) throw new HttpError(409, 'The owner account already exists. Sign in instead.');
  return startSession(env, user);
};

export const login = async (request: Request, env: Env) => {
  const body = await readJson(request);
  const wrong = () => new HttpError(401, 'That username and password don’t match. Please try again.');
  const given = key(body.key);
  const name = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  if (!/^[a-z0-9._-]{3,32}$/.test(name)) throw wrong();
  const mine = `login:${name}:${ipOf(request)}`;
  await countAttempt(env, [[mine, 8], [`ip:${ipOf(request)}`, 60], [`user:${name}`, 100]]);

  const row = await env.DB.prepare('SELECT * FROM users WHERE username = ? AND active = 1').bind(name).first<UserRow>();
  // Unknown names do the same work, so replies do not reveal which usernames exist.
  const ok = await same(await sha256((row?.salt ?? '') + given), row?.key_hash ?? 'none');
  if (!row || !ok) throw wrong();
  await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(mine).run();
  return startSession(env, toUser(row));
};

export const listUsers = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  const { results } = await env.DB.prepare('SELECT * FROM users ORDER BY role, username').all<UserRow>();
  return json({ users: results.map((r) => ({ ...toUser(r), active: !!r.active })) });
};

export const createUser = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  const body = await readJson(request);
  const role = body.role === 'admin' ? 'admin' : 'cashier';
  const salt = randomHex(16);
  const made = await env.DB.prepare(
    'INSERT OR IGNORE INTO users (username, name, role, outlet_id, salt, key_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(
      username(body.username),
      text(body.name, 'a name'),
      role,
      role === 'cashier' ? text(body.outletId, 'a store') : null,
      salt,
      await sha256(salt + key(body.key)),
      Date.now()
    )
    .run();
  if (!made.meta.changes) throw new HttpError(409, 'That username is already taken');
  return json({ ok: true });
};

/** Turns an account on or off, or sets a new password. Both sign that person out everywhere. */
export const updateUser = async (request: Request, env: Env, target: string) => {
  const owner = await requireOwner(request, env);
  const body = await readJson(request);
  const signOut = env.DB.prepare('DELETE FROM sessions WHERE username = ?').bind(target);
  let change: D1PreparedStatement;
  if (typeof body.active === 'boolean') {
    if (target === owner.username) throw new HttpError(400, 'You cannot turn off your own account');
    change = env.DB.prepare('UPDATE users SET active = ? WHERE username = ?').bind(body.active ? 1 : 0, target);
  } else {
    const salt = randomHex(16);
    change = env.DB.prepare('UPDATE users SET salt = ?, key_hash = ? WHERE username = ?').bind(salt, await sha256(salt + key(body.key)), target);
  }
  const [changed] = await env.DB.batch([change, signOut]);
  if (!changed.meta.changes) throw new HttpError(404, 'No such account');
  return json({ ok: true });
};

export const cleanUp = (env: Env) =>
  env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
    env.DB.prepare('DELETE FROM login_attempts WHERE reset_at < ?').bind(Date.now()),
  ]);
