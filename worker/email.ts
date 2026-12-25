import { requireOwner, requireUser } from './auth';
import { accessToken, connected } from './google';
import { HttpError, json, readJson } from './http';

/*
 * Emails to the owner through the shop's own Gmail: a report on the 1st for the month before, and an
 * alert when more products run low. The devices send ready-made figures (src/lib/digest.ts) after
 * they sync, because adding up every sale here would not fit the free plan's CPU time.
 */

interface ShopMonth {
  name: string;
  bills: number;
  sales: number;
  profit: number;
  expenses: number;
  unpaid: number;
}
interface Month {
  shops: ShopMonth[];
  top: { name: string; amount: number }[];
}
interface Low {
  key: string;
  name: string;
  shop: string;
  left: string;
}
interface Digest {
  months: Record<string, Month>;
  low: Low[];
  lowCount: number;
}
interface Row {
  address: string;
  monthly: number;
  stock: number;
  digest: string | null;
  digest_at: number | null;
  month_sent: string | null;
  stock_sent: string;
  sent_at: number | null;
  error: string | null;
}

const MAX_LOW = 100;
const read = async (env: Env) => (await env.DB.prepare('SELECT * FROM email WHERE id = 1').first<Row>())!;

/* ---------- Figures from the devices ---------- */

const text = (v: unknown, max = 120) => {
  if (typeof v !== 'string') throw new HttpError(400, 'Bad request');
  return v.slice(0, max);
};
const figure = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new HttpError(400, 'Bad request');
  return v;
};
const list = (v: unknown, max: number) => {
  if (!Array.isArray(v) || v.length > max) throw new HttpError(400, 'Bad request');
  return v as Record<string, unknown>[];
};

const checkDigest = (body: Record<string, unknown>): Digest => {
  const months: Digest['months'] = {};
  const given = Object.entries((body.months ?? {}) as Record<string, Record<string, unknown>>);
  if (given.length > 3) throw new HttpError(400, 'Bad request');
  for (const [key, m] of given) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) throw new HttpError(400, 'Bad request');
    months[key] = {
      shops: list(m?.shops, 10).map((s) => ({ name: text(s.name), bills: figure(s.bills), sales: figure(s.sales), profit: figure(s.profit), expenses: figure(s.expenses), unpaid: figure(s.unpaid) })),
      top: list(m?.top, 10).map((t) => ({ name: text(t.name), amount: figure(t.amount) })),
    };
  }
  return { months, low: list(body.low, MAX_LOW).map((l) => ({ key: text(l.key), name: text(l.name), shop: text(l.shop), left: text(l.left, 40) })), lowCount: figure(body.lowCount) };
};

export const putDigest = async (request: Request, env: Env) => {
  await requireUser(request, env);
  const digest = checkDigest(await readJson(request, 48_000));
  await env.DB.prepare('UPDATE email SET digest = ?, digest_at = ? WHERE id = 1').bind(JSON.stringify(digest), Date.now()).run();
  return json({ ok: true });
};

/* ---------- Writing the emails ---------- */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (n: number) => `LKR ${Math.round(n).toLocaleString('en-US')}`;
const monthName = (key: string) => new Date(`${key}-15T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const when = (t: number) => new Date(t).toLocaleString('en-GB', { timeZone: 'Asia/Colombo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

const CELL = 'padding:8px 10px;border-bottom:1px solid #eadfd3';
const table = (head: string[], rows: string[][]) =>
  `<table style="border-collapse:collapse;width:100%;font-size:14px"><tr>${head.map((h, i) => `<th style="${CELL};text-align:${i ? 'right' : 'left'};color:#7c5a3c">${esc(h)}</th>`).join('')}</tr>${rows
    .map((r) => `<tr>${r.map((c, i) => `<td style="${CELL};text-align:${i ? 'right' : 'left'}">${esc(c)}</td>`).join('')}</tr>`)
    .join('')}</table>`;
const heading = (s: string) => `<h2 style="font-size:16px;margin:24px 0 8px">${esc(s)}</h2>`;

const monthPart = (m: Month) => {
  const sum = (k: Exclude<keyof ShopMonth, 'name'>) => m.shops.reduce((s, x) => s + x[k], 0);
  const columns = [...m.shops, ...(m.shops.length > 1 ? [{ name: 'Total', bills: sum('bills'), sales: sum('sales'), profit: sum('profit'), expenses: sum('expenses'), unpaid: sum('unpaid') }] : [])];
  return (
    table(
      ['', ...columns.map((s) => s.name)],
      [
        ['Bills', ...columns.map((s) => String(s.bills))],
        ['Sales', ...columns.map((s) => money(s.sales))],
        ['Profit on sales', ...columns.map((s) => money(s.profit))],
        ['Expenses', ...columns.map((s) => money(s.expenses))],
        ['Profit after expenses', ...columns.map((s) => money(s.profit - s.expenses))],
        ['Sales not paid yet', ...columns.map((s) => money(s.unpaid))],
      ]
    ) + (m.top.length ? heading('Best sellers') + table(['Product', 'Sales'], m.top.map((t) => [t.name, money(t.amount)])) : '')
  );
};
const lowPart = (d: Digest, known: Set<string>) =>
  table(['Product', 'Shop', 'Left'], [...d.low].sort((a, b) => Number(known.has(a.key)) - Number(known.has(b.key))).map((l) => [known.has(l.key) ? l.name : `${l.name} (new)`, l.shop, l.left])) +
  (d.lowCount > d.low.length ? `<p>and ${d.lowCount - d.low.length} more. See Products &amp; Stock in the POS.</p>` : '');
const page = (title: string, body: string, at: number) =>
  `<div style="font-family:Arial,sans-serif;color:#2b1d12;max-width:640px;margin:auto"><h1 style="font-size:20px;color:#92400e">${esc(title)}</h1>${body}<p style="font-size:12px;color:#7c6f64;margin-top:24px">Leather House POS. Figures as of ${esc(when(at))}. Change or stop these emails in Settings.</p></div>`;

/* ---------- Sending ---------- */

const base64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(out);
};

const send = async (env: Env, to: string, subject: string, html: string) => {
  if (!connected(env)) throw new Error('Google is not connected');
  const mail = [`To: ${to}`, `Subject: =?UTF-8?B?${base64(subject)}?=`, 'MIME-Version: 1.0', 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', base64(html).replace(/.{76}/g, '$&\r\n')].join('\r\n');
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(env)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: base64(mail).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }),
  });
  if (res.ok) return void (await res.body?.cancel());
  const reply = await res.text();
  console.error(JSON.stringify({ message: 'email failed', status: res.status, reply: reply.slice(0, 500) }));
  if (/SERVICE_DISABLED|accessNotConfigured/.test(reply)) throw new Error('The Gmail API is not enabled in Google Cloud yet');
  if (res.status === 401 || res.status === 403) throw new Error('Google has not allowed the POS to send email yet. It needs a new refresh token that includes Gmail.');
  throw new Error(`Gmail replied ${res.status}`);
};

const reason = (e: unknown) => (e instanceof Error ? e.message : 'The email could not be sent').slice(0, 300);

/* ---------- Every morning ---------- */

const MONTHLY_DAYS = 7;

export const morningEmails = async (env: Env, now = Date.now()) => {
  const row = await read(env);
  if (!row.digest || !row.digest_at || !connected(env)) return;
  const digest = JSON.parse(row.digest) as Digest;
  // Sri Lanka is 5:30 ahead of UTC all year.
  const today = new Date(now + 5.5 * 3600_000);
  const last = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  let error: string | null = null;

  // Tried again for a week, in case no device was on or Google was down on the 1st.
  if (row.monthly && today.getUTCDate() <= MONTHLY_DAYS && row.month_sent !== last && digest.months[last]) {
    try {
      await send(env, row.address, `Leather House report, ${monthName(last)}`, page(`Report for ${monthName(last)}`, monthPart(digest.months[last]), row.digest_at));
      await env.DB.prepare('UPDATE email SET month_sent = ?, sent_at = ? WHERE id = 1').bind(last, now).run();
    } catch (e) {
      error = reason(e);
    }
  }

  // Only when something new is low; products back in stock drop off, so they can be reported again.
  if (row.stock) {
    const known = new Set(JSON.parse(row.stock_sent) as string[]);
    const fresh = digest.low.filter((l) => !known.has(l.key)).length;
    try {
      if (fresh) {
        const title = `${fresh} more ${fresh === 1 ? 'product is' : 'products are'} running low`;
        await send(env, row.address, `Leather House stock: ${title}`, page(title, lowPart(digest, known), row.digest_at));
      }
      await env.DB.prepare('UPDATE email SET stock_sent = ?, sent_at = CASE WHEN ? THEN ? ELSE sent_at END WHERE id = 1')
        .bind(JSON.stringify(digest.low.map((l) => l.key)), fresh ? 1 : 0, now)
        .run();
    } catch (e) {
      error = reason(e);
    }
  }
  await env.DB.prepare('UPDATE email SET error = ? WHERE id = 1').bind(error).run();
};

/* ---------- Settings ---------- */

const settings = (row: Row) => json({ address: row.address, monthly: !!row.monthly, stock: !!row.stock, sentAt: row.sent_at, figuresAt: row.digest_at, error: row.error });

export const emailSettings = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  return settings(await read(env));
};

export const saveEmailSettings = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  const { address, monthly, stock } = await readJson(request);
  if (typeof address !== 'string' || address.length > 200 || !/^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/.test(address)) throw new HttpError(400, 'Enter one email address');
  if (typeof monthly !== 'boolean' || typeof stock !== 'boolean') throw new HttpError(400, 'Bad request');
  await env.DB.prepare('UPDATE email SET address = ?, monthly = ?, stock = ? WHERE id = 1').bind(address, monthly ? 1 : 0, stock ? 1 : 0).run();
  return settings(await read(env));
};

/** Sends this month so far and the low stock now, so the owner sees what the real emails look like. */
export const sendTestEmail = async (request: Request, env: Env) => {
  await requireOwner(request, env);
  const row = await read(env);
  const digest = row.digest ? (JSON.parse(row.digest) as Digest) : null;
  const month = digest && Object.keys(digest.months).sort().pop();
  const body =
    `<p>This is a test. Emails from the POS reach this address.</p>` +
    (digest && month ? heading(`${monthName(month)} so far`) + monthPart(digest.months[month]) : '') +
    (digest?.low.length ? heading('Running low') + lowPart(digest, new Set(digest.low.map((l) => l.key))) : '');
  const now = Date.now();
  try {
    await send(env, row.address, 'Leather House POS test email', page('Test email', body, row.digest_at ?? now));
  } catch (e) {
    await env.DB.prepare('UPDATE email SET error = ? WHERE id = 1').bind(reason(e)).run();
    throw new HttpError(502, reason(e));
  }
  await env.DB.prepare('UPDATE email SET error = NULL, sent_at = ? WHERE id = 1').bind(now).run();
  return settings(await read(env));
};
