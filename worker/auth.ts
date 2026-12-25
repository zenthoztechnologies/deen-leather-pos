import { LOGINS } from '../src/data/shops';
import { HttpError, json, readJson } from './http';

/*
 * Sign-in. The browser stretches the password (PBKDF2, see src/lib/auth.ts) and sends only the
 * resulting 256-bit key, because password stretching would not fit in the free plan's 10 ms of CPU.
 * That key is as good as a password, so the database keeps only a salted hash of it.
 *
 * There are three logins, each with its own password: the owner and one per shop. A shop's devices
 * stay signed in until the owner changes that shop's password.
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

const DAY_MS = 24 * 60 * 60 * 1000;
const OWNER_SESSION_MS = 30 * DAY_MS;
const SHOP_SESSION_MS = 365 * DAY_MS;
const WINDOW_MS = 15 * 60 * 1000;

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const digest = (s: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
const sha256 = async (s: string) => hex(new Uint8Array(await digest(s)));
/** Compares hashes of both values, so timing tells nothing about either. */
const same = async (a: string, b: string) => crypto.subtle.timingSafeEqual(await digest(a), await digest(b));

const toUser = (r: UserRow): User => ({ username: r.username, name: r.name, role: r.role, outletId: r.outlet_id ?? undefined });

/* ---------- Checking what was sent ---------- */

const key = (v: unknown) => {
  if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) throw new HttpError(400, 'Bad request');
  return v;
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
  const expiresAt = Date.now() + (user.role === 'admin' ? OWNER_SESSION_MS : SHOP_SESSION_MS);
  await env.DB.prepare('INSERT INTO sessions (token_hash, username, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), user.username, expiresAt)
    .run();
  return { token, expiresAt, user };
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

const loginOf = (v: unknown) => {
  const found = LOGINS.find((l) => l.username === v);
  if (!found) throw new HttpError(400, 'Bad request');
  return found;
};

/** First visit to a new site: creates the three logins with the starting password. */
export const setup = async (request: Request, env: Env) => {
  const { keys } = await readJson(request);
  if (await hasUsers(env)) throw new HttpError(409, 'The password is already set. Go back and sign in.');
  const now = Date.now();
  const rows = await Promise.all(
    LOGINS.map(async (l) => {
      const salt = randomHex(16);
      const given = key((keys as Record<string, unknown> | undefined)?.[l.username]);
      const outletId = 'outletId' in l ? l.outletId : null;
      return env.DB.prepare(
        'INSERT OR IGNORE INTO users (username, name, role, outlet_id, salt, key_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).bind(l.username, l.name, l.role, outletId, salt, await sha256(salt + given), now);
    })
  );
  const [made] = await env.DB.batch(rows);
  if (!made.meta.changes) throw new HttpError(409, 'The password is already set. Go back and sign in.');
  return json(await startSession(env, { username: LOGINS[0].username, name: LOGINS[0].name, role: 'admin' }));
};

/** Checks a password, counting attempts. */
const checkPassword = async (request: Request, env: Env, username: string, given: string): Promise<User> => {
  const mine = `login:${username}:${ipOf(request)}`;
  await countAttempt(env, [[mine, 8], [`login:${username}`, 100]]);
  const row = await env.DB.prepare('SELECT * FROM users WHERE username = ? AND active = 1').bind(username).first<UserRow>();
  if (!row || !(await same(await sha256(row.salt + given), row.key_hash))) throw new HttpError(401, 'Wrong password. Please try again.');
  await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(mine).run();
  return toUser(row);
};

export const login = async (request: Request, env: Env) => {
  const body = await readJson(request);
  return json(await startSession(env, await checkPassword(request, env, loginOf(body.username).username, key(body.key))));
};

/** The owner sets a new password for any login, which signs that login out on every device. */
export const changePassword = async (request: Request, env: Env) => {
  const owner = await requireOwner(request, env);
  const body = await readJson(request);
  const { username } = loginOf(body.username);
  const next = key(body.key);
  // A 403, since a 401 would tell the app its session has ended.
  await checkPassword(request, env, owner.username, key(body.ownerKey)).catch((e) => {
    throw e instanceof HttpError && e.status === 401 ? new HttpError(403, 'The owner password is wrong') : e;
  });
  const salt = randomHex(16);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET salt = ?, key_hash = ? WHERE username = ?').bind(salt, await sha256(salt + next), username),
    env.DB.prepare('DELETE FROM sessions WHERE username = ?').bind(username),
  ]);
  // The owner's own device stays signed in.
  return json(username === owner.username ? await startSession(env, owner) : { ok: true });
};

export const cleanUp = (env: Env) =>
  env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
    env.DB.prepare('DELETE FROM login_attempts WHERE reset_at < ?').bind(Date.now()),
  ]);
