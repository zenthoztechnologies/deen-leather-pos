import { requireOwner, requireUser } from './auth';
import { connected, drive, FILES, FOLDER, folder, forgetFolders, JSON_TYPE, send, SUBFOLDERS, subfolder, type System, tidyName } from './google';
import { HttpError, json, readBody, readJson } from './http';

/*
 * The owner's Drive tab, and the bills the tills file by themselves. The app's Google access only
 * reaches files it made, so nothing else in that Drive can be seen or changed from here.
 */

const MAX_FILE_BYTES = 25_000_000;
const DOC = 'application/vnd.google-apps.document';
/** The system looks after what is in these; changing it by hand would break backups or product photos. */
const MANAGED = ['photos', 'backups', 'full', 'fullset', 'unfinished'];

interface Meta {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  parents?: string[];
  appProperties?: { pos?: string; slip?: string };
}
const FIELDS = 'id,name,mimeType,size,modifiedTime,parents,appProperties';

const validId = (v: unknown) => {
  if (typeof v !== 'string' || !/^[\w-]{10,100}$/.test(v)) throw new HttpError(400, 'Bad request');
  return v;
};
const validName = (v: unknown) => {
  const name = typeof v === 'string' ? tidyName(v) : '';
  if (!name) throw new HttpError(400, 'Enter a name');
  return name;
};

const root = (env: Env) => folder(env, 'root', 'Leather House POS');
const read = async (env: Env, id: string) => (await drive(env, `${FILES}/${id}?fields=${FIELDS}`)).json<Meta>();
const labelOf = (m: Meta) => m.appProperties?.pos;
const isManaged = (m: Meta) => MANAGED.includes(labelOf(m) ?? '');

/** The folder to put something in: the main one when none is given. */
const target = async (env: Env, id: unknown) => {
  const meta = await read(env, id ? validId(id) : await root(env));
  if (meta.mimeType !== FOLDER) throw new HttpError(400, 'That is not a folder');
  if (isManaged(meta)) throw new HttpError(403, 'The system looks after this folder. Please choose another one.');
  return meta.id;
};

/** A file or folder the owner may rename, move or delete. */
const changeable = async (env: Env, id: unknown) => {
  const meta = await read(env, validId(id));
  if (labelOf(meta)) throw new HttpError(403, 'This folder belongs to the system and cannot be changed');
  if (meta.parents?.[0] && isManaged(await read(env, meta.parents[0]))) throw new HttpError(403, 'The system looks after this file');
  return meta;
};

/** Checks the sign-in and connection, and turns Google's failures into a message the owner can read. */
const owned = (work: (request: Request, env: Env) => Promise<Response>) => async (request: Request, env: Env) => {
  await requireOwner(request, env);
  return reach(env, () => work(request, env));
};
const reach = async (env: Env, work: () => Promise<Response>) => {
  if (!connected(env)) throw new HttpError(503, 'Google Drive is not connected');
  try {
    return await work();
  } catch (e) {
    if (e instanceof HttpError) {
      if (e.status === 404) forgetFolders();
      throw e;
    }
    console.error(JSON.stringify({ message: 'drive failed', error: String(e) }));
    throw new HttpError(502, e instanceof Error ? e.message : 'Google Drive did not answer');
  }
};

const search = async (env: Env, q: string, page: string | null) => {
  const params = new URLSearchParams({ q: `trashed = false and ${q}`, orderBy: 'folder,name_natural', pageSize: '200', fields: `nextPageToken,files(${FIELDS})` });
  if (page) params.set('pageToken', page);
  return (await drive(env, `${FILES}?${params}`)).json<{ files: Meta[]; nextPageToken?: string }>();
};

export const listFiles = owned(async (request, env) => {
  const params = new URL(request.url).searchParams;
  const page = params.get('page');
  const find = params.get('find')?.trim().slice(0, 100);
  const reply = (r: { files: Meta[]; nextPageToken?: string }, folderId: string | null, managed: boolean) =>
    json({
      folder: folderId,
      managed,
      next: r.nextPageToken ?? null,
      items: r.files.map((f) => ({
        id: f.id,
        name: f.name,
        type: f.mimeType,
        size: f.size ? Number(f.size) : null,
        modified: f.modifiedTime ?? null,
        folder: f.mimeType === FOLDER,
        system: !!labelOf(f),
        managed: managed || isManaged(f),
      })),
    });

  if (find) return reply(await search(env, `name contains '${find.replace(/[\\']/g, '\\$&')}'`, page), null, false);

  if (params.get('folder')) {
    const meta = await read(env, validId(params.get('folder')));
    return reply(await search(env, `'${meta.id}' in parents`, page), meta.id, isManaged(meta));
  }
  // The main folder: also puts back any system folder that is missing.
  if (!page) forgetFolders();
  const id = await root(env);
  let found = await search(env, `'${id}' in parents`, page);
  const have = new Set(found.files.map(labelOf));
  const missing = (Object.keys(SUBFOLDERS) as System[]).filter((s) => !have.has(s));
  if (missing.length && !page) {
    for (const s of missing) await subfolder(env, s);
    found = await search(env, `'${id}' in parents`, page);
  }
  return reply(found, id, false);
});

export const driveSpace = owned(async (_request, env) => {
  const res = await drive(env, 'https://www.googleapis.com/drive/v3/about?fields=storageQuota(limit,usage)');
  const { storageQuota: q } = await res.json<{ storageQuota: { limit?: string; usage: string } }>();
  return json({ used: Number(q.usage), limit: q.limit ? Number(q.limit) : null });
});

export const newFolder = owned(async (request, env) => {
  const body = await readJson(request);
  const name = validName(body.name);
  const parent = await target(env, body.parent);
  await drive(env, `${FILES}?fields=id`, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }) });
  return json({ ok: true });
});

export const uploadFile = owned(async (request, env) => {
  const params = new URL(request.url).searchParams;
  const name = validName(params.get('name'));
  const parent = await target(env, params.get('parent'));
  const type = /^[\w.+-]+\/[\w.+-]+$/.exec(request.headers.get('Content-Type') ?? '')?.[0] ?? 'application/octet-stream';
  await send(env, { name, parents: [parent] }, type, await readBody(request, MAX_FILE_BYTES));
  return json({ ok: true });
});

/** Renames, moves, or both. */
export const changeFile = owned(async (request, env) => {
  const body = await readJson(request);
  const meta = await changeable(env, body.id);
  const params = new URLSearchParams({ fields: 'id' });
  if (body.parent !== undefined) {
    const to = await target(env, body.parent);
    if (to === meta.id) throw new HttpError(400, 'A folder cannot go inside itself');
    params.set('addParents', to);
    if (meta.parents?.length) params.set('removeParents', meta.parents.join(','));
  }
  const change = body.name === undefined ? {} : { name: validName(body.name) };
  await drive(env, `${FILES}/${meta.id}?${params}`, { method: 'PATCH', headers: JSON_TYPE, body: JSON.stringify(change) });
  return json({ ok: true });
});

/** To Drive's bin, where it can be put back for 30 days. */
export const deleteFile = owned(async (request, env) => {
  const meta = await changeable(env, (await readJson(request)).id);
  await drive(env, `${FILES}/${meta.id}?fields=id`, { method: 'PATCH', headers: JSON_TYPE, body: '{"trashed":true}' });
  return json({ ok: true });
});

/** The file itself. Bills are Google documents, which come out as PDF. */
export const openFile = owned(async (request, env) => {
  const meta = await read(env, validId(new URL(request.url).searchParams.get('id')));
  if (meta.mimeType === FOLDER) throw new HttpError(400, 'That is a folder');
  return give(env, meta);
});

const give = async (env: Env, meta: Meta) => {
  const google = meta.mimeType.startsWith('application/vnd.google-apps.');
  const res = await drive(env, `${FILES}/${meta.id}${google ? '/export?mimeType=application/pdf' : '?alt=media'}`);
  return new Response(res.body, {
    headers: {
      'Content-Type': google ? 'application/pdf' : meta.mimeType,
      // Uploaded files are never shown as a page of this site.
      'Content-Disposition': 'attachment',
      'Content-Security-Policy': 'sandbox',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
};

const ID = /^[\w-]{1,80}$/;
const MONTH = /^\d{4}-\d\d$/;
const word = (v: unknown, pattern: RegExp) => {
  if (typeof v !== 'string' || !pattern.test(v)) throw new HttpError(400, 'Bad request');
  return v;
};

/** The copy saved before, if there is one. */
const labelled = async (env: Env, key: 'bill' | 'paper', value: string) => {
  const q = `trashed = false and appProperties has { key='${key}' and value='${value}' }`;
  const found = await drive(env, `${FILES}?${new URLSearchParams({ q, orderBy: 'createdTime', pageSize: '1', fields: 'files(id)' })}`);
  return (await found.json<{ files: { id: string }[] }>()).files[0]?.id;
};

const startsWith = (data: Uint8Array, ...bytes: number[]) => bytes.every((b, i) => data[i] === b);
const PDF = [0x25, 0x50, 0x44, 0x46];

/** Files the PDF of an invoice or quotation, next to the bills. Any till may do this. */
export const filePaper = async (request: Request, env: Env) => {
  await requireUser(request, env);
  const params = new URL(request.url).searchParams;
  const paper = word(params.get('paper'), ID);
  const kind = word(params.get('kind'), /^(invoice|quotation)$/);
  const month = word(params.get('month'), MONTH);
  const name = validName(params.get('name'));
  const customer = params.get('customer');
  const pdf = await readBody(request, MAX_FILE_BYTES);
  if (!startsWith(pdf, ...PDF)) throw new HttpError(400, 'That is not a PDF');
  return reach(env, async () => {
    const existing = await labelled(env, 'paper', paper);
    if (existing) {
      await send(env, { name }, 'application/pdf', pdf, existing);
      return json({ ok: true });
    }
    let parent: string;
    if (kind === 'invoice' && customer) {
      let who = '';
      try {
        who = decodeURIComponent(request.headers.get('X-Customer') ?? '');
      } catch {
        // Not a name; refused below.
      }
      parent = await folder(env, `customer-${word(customer, ID)}`, validName(who), await subfolder(env, 'customers'));
    } else if (kind === 'invoice') parent = await folder(env, `month-${month}`, month, await subfolder(env, 'invoices'));
    else parent = await folder(env, `quotes-${month}`, month, await subfolder(env, 'quotations'));
    await send(env, { name, parents: [parent], appProperties: { paper } }, 'application/pdf', pdf);
    return json({ ok: true });
  });
};

/** A payment slip for an invoice, from any till. */
export const addSlip = async (request: Request, env: Env) => {
  await requireUser(request, env);
  const name = validName(new URL(request.url).searchParams.get('name'));
  const file = await readBody(request, MAX_FILE_BYTES);
  const type = startsWith(file, ...PDF) ? 'application/pdf' : startsWith(file, 0xff, 0xd8, 0xff) ? 'image/jpeg' : null;
  if (!type) throw new HttpError(400, 'Slips can be photos or PDF files');
  return reach(env, async () => json({ id: await send(env, { name, parents: [await subfolder(env, 'bills')], appProperties: { slip: '1' } }, type, file) }));
};

/** Tills can open slips, and nothing else in the Drive. */
export const openSlip = async (request: Request, env: Env) => {
  await requireUser(request, env);
  const id = validId(new URL(request.url).searchParams.get('id'));
  return reach(env, async () => {
    const meta = await read(env, id);
    if (!meta.appProperties?.slip) throw new HttpError(404, 'Slip not found');
    return give(env, meta);
  });
};

/**
 * Files a bill, or replaces the copy filed before when the bill was changed. Any till may do this.
 * A bill for a saved customer goes in that customer's folder, the others under Invoices by month.
 */
export const fileBill = async (request: Request, env: Env) => {
  await requireUser(request, env);
  const body = await readJson(request, 300_000);
  const order = word(body.order, ID);
  const month = word(body.month, MONTH);
  const html = word(body.html, /^<html>/);
  const name = validName(body.name);
  return reach(env, async () => {
    const existing = await labelled(env, 'bill', order);
    if (existing) {
      await send(env, { name }, 'text/html', html, existing);
      return json({ ok: true });
    }
    const parent = body.customerId
      ? await folder(env, `customer-${word(body.customerId, ID)}`, validName(body.customerName), await subfolder(env, 'customers'))
      : await folder(env, `month-${month}`, month, await subfolder(env, 'invoices'));
    await send(env, { name, mimeType: DOC, parents: [parent], appProperties: { bill: order } }, 'text/html', html);
    return json({ ok: true });
  });
};
