import { FRONT, LOGINS, SUPER } from '../src/data/shops';
import { HttpError, json, readJson } from './http';

/*
 * Sign-in. The browser stretches the password (PBKDF2, see src/lib/auth.ts) and sends only the
 * resulting 256-bit key, because password stretching would not fit in the free plan's 10 ms of CPU.
 * That key is as good as a password, so the database keeps only a salted hash of it.
 *
 * Each login has its own password (src/data/shops.ts). The devices of a shop or the warehouse stay signed
 * in until the admin changes that password. The super admin's password is only theirs to change.
 */

export interface User {
  username: string;
  name: string;
  role: (typeof LOGINS)[number]['role'];
  outletId?: string;
}

/** Name, role and shop come from LOGINS, not from the table's own columns. */
interface UserRow {
  username: string;
  salt: string;
  key_hash: string;
  active: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const OWNER_SESSION_MS = 30 * DAY_MS;
const SUPER_SESSION_MS = DAY_MS / 2;
const SHOP_SESSION_MS = 365 * DAY_MS;
const WINDOW_MS = 15 * 60 * 1000;

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const digest = (s: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
const sha256 = async (s: string) => hex(new Uint8Array(await digest(s)));
/** Compares hashes of both values, so timing tells nothing about either. */
const same = async (a: string, b: string) => crypto.subtle.timingSafeEqual(await digest(a), await digest(b));

const toUser = (username: string): User => {
  const l = LOGINS.find((x) => x.username === username);
  if (!l) throw new HttpError(401, 'Please sign in again');
  return { username, name: l.name, role: l.role, outletId: 'outletId' in l ? l.outletId : undefined };
};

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
  const expiresAt = Date.now() + (user.role === 'admin' ? OWNER_SESSION_MS : user.role === 'super' ? SUPER_SESSION_MS : SHOP_SESSION_MS);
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
  return toUser(row.username);
};

export const requireOwner = async (request: Request, env: Env) => {
  const user = await requireUser(request, env);
  if (user.role !== 'admin') throw new HttpError(403, 'Only the admin can do this');
  return user;
};

/* ---------- Routes ---------- */

const usernames = async (env: Env) => (await env.DB.prepare('SELECT username FROM users').all<{ username: string }>()).results.map((r) => r.username);
const hasUsers = async (env: Env) => (await usernames(env)).length > 0;

/** "unset" lists the logins that still need their first password. */
export const status = async (env: Env) => {
  const have = await usernames(env);
  return json({ needsSetup: !have.length, unset: LOGINS.map((l) => l.username).filter((u) => !have.includes(u)) });
};

const loginOf = (v: unknown) => {
  const found = LOGINS.find((l) => l.username === v);
  if (!found) throw new HttpError(400, 'Bad request');
  return found;
};

/** The table allows only these two roles; toUser gives the real one. */
const newUser = async (env: Env, l: (typeof LOGINS)[number], given: string) => {
  const salt = randomHex(16);
  return env.DB.prepare(
    'INSERT OR IGNORE INTO users (username, name, role, outlet_id, salt, key_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(l.username, l.name, l.role === 'admin' ? 'admin' : 'cashier', 'outletId' in l ? l.outletId : null, salt, await sha256(salt + given), Date.now());
};

/** First visit to a new site: creates the front page's logins with the starting password. */
export const setup = async (request: Request, env: Env) => {
  const { keys } = await readJson(request);
  if (await hasUsers(env)) throw new HttpError(409, 'The password is already set. Go back and sign in.');
  const rows = await Promise.all(FRONT.map((l) => newUser(env, l, key((keys as Record<string, unknown> | undefined)?.[l.username]))));
  const [made] = await env.DB.batch(rows);
  if (!made.meta.changes) throw new HttpError(409, 'The password is already set. Go back and sign in.');
  return json(await startSession(env, toUser(LOGINS[0].username)));
};

/** Checks a password, counting attempts. */
const checkPassword = async (request: Request, env: Env, username: string, given: string): Promise<User> => {
  const mine = `login:${username}:${ipOf(request)}`;
  await countAttempt(env, [[mine, 8], [`login:${username}`, 100]]);
  const row = await env.DB.prepare('SELECT * FROM users WHERE username = ? AND active = 1').bind(username).first<UserRow>();
  if (!row || !(await same(await sha256(row.salt + given), row.key_hash))) throw new HttpError(401, 'Wrong password. Please try again.');
  await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(mine).run();
  return toUser(row.username);
};

export const login = async (request: Request, env: Env) => {
  const body = await readJson(request);
  return json(await startSession(env, await checkPassword(request, env, loginOf(body.username).username, key(body.key))));
};

/** Checks a password inside another request: a 403, since a 401 would tell the app its session has ended. */
const confirmPassword = (request: Request, env: Env, username: string, given: string, wrong: string) =>
  checkPassword(request, env, username, given).catch((e) => {
    throw e instanceof HttpError && e.status === 401 ? new HttpError(403, wrong) : e;
  });

/** The first password of a login that has none yet, allowed by the admin password. */
export const firstPassword = async (request: Request, env: Env) => {
  const body = await readJson(request);
  const login = loginOf(body.username);
  const given = key(body.key);
  await confirmPassword(request, env, LOGINS[0].username, key(body.ownerKey), 'The admin password is wrong');
  const made = await (await newUser(env, login, given)).run();
  if (!made.meta.changes) throw new HttpError(409, 'The password is already set. Go back and sign in.');
  return json(await startSession(env, toUser(login.username)));
};

/** A new password, which signs that login out on every device. The admin sets any except the super admin's. */
export const changePassword = async (request: Request, env: Env) => {
  const me = await requireUser(request, env);
  const body = await readJson(request);
  const login = loginOf(body.username);
  if (me.role === 'super' ? login !== SUPER : me.role !== 'admin' || login === SUPER) throw new HttpError(403, 'You cannot change this password');
  const next = key(body.key);
  await confirmPassword(request, env, me.username, key(body.ownerKey), 'Your current password is wrong');
  const salt = randomHex(16);
  await env.DB.batch([
    await newUser(env, login, next),
    env.DB.prepare('UPDATE users SET salt = ?, key_hash = ? WHERE username = ?').bind(salt, await sha256(salt + next), login.username),
    env.DB.prepare('DELETE FROM sessions WHERE username = ?').bind(login.username),
  ]);
  // The device that changed its own password stays signed in.
  return json(login.username === me.username ? await startSession(env, me) : { ok: true });
};

export const cleanUp = (env: Env) =>
  env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
    env.DB.prepare('DELETE FROM login_attempts WHERE reset_at < ?').bind(Date.now()),
  ]);
