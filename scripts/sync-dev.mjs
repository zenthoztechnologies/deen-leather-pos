// Local sync server for development: runs api/sync.ts with an in-memory stand-in for the
// Redis database, so sync between devices can be tried without the cloud.
//   npm run sync:dev        (sync code: dev-sync)
import http from 'node:http';

const PORT = 3001;
const REDIS_PORT = 3002;

/* ---------- In-memory Redis (only the commands the sync API uses) ---------- */

const strings = new Map();
const sets = new Map();
const stream = [];
let lastMs = 0;
let lastSeq = 0;

const cmp = (a, b) => {
  const [am, as] = a.split('-').map(Number);
  const [bm, bs] = b.split('-').map(Number);
  return am - bm || as - bs;
};

const run = ([cmd, ...args]) => {
  switch (cmd.toUpperCase()) {
    case 'GET':
      return strings.get(args[0]) ?? null;
    case 'SET':
      strings.set(args[0], String(args[1]));
      return 'OK';
    case 'INCR': {
      const n = Number(strings.get(args[0]) ?? 0) + 1;
      strings.set(args[0], String(n));
      return n;
    }
    case 'SADD': {
      const s = sets.get(args[0]) ?? new Set();
      sets.set(args[0], s);
      const fresh = !s.has(args[1]);
      s.add(args[1]);
      return fresh ? 1 : 0;
    }
    case 'XADD': {
      const now = Date.now();
      lastSeq = now === lastMs ? lastSeq + 1 : 0;
      lastMs = now;
      const id = `${now}-${lastSeq}`;
      stream.push([id, args.slice(2).map(String)]);
      return id;
    }
    case 'XRANGE': {
      const [, start, , , count] = args;
      const exclusive = start.startsWith('(');
      const from = exclusive ? start.slice(1) : start;
      const out = stream.filter(([id]) => (exclusive ? cmp(id, from) > 0 : cmp(id, from) >= 0));
      return count ? out.slice(0, Number(count)) : out;
    }
    case 'XREVRANGE':
      return stream.length ? [stream[stream.length - 1]] : [];
    default:
      throw new Error(`Unsupported command ${cmd}`);
  }
};

http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const out = JSON.parse(body).map((c) => {
        try {
          return { result: run(c) };
        } catch (e) {
          return { error: e.message };
        }
      });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(out));
    });
  })
  .listen(REDIS_PORT, '127.0.0.1');

/* ---------- The sync API itself ---------- */

process.env.KV_REST_API_URL = `http://127.0.0.1:${REDIS_PORT}`;
process.env.KV_REST_API_TOKEN = 'dev';
process.env.SYNC_KEY ??= 'dev-sync';
const { POST } = await import('../api/sync.ts');

http
  .createServer(async (req, res) => {
    if (req.method !== 'POST' || !req.url.startsWith('/api/sync')) {
      res.statusCode = 404;
      return res.end();
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const response = await POST(
      new Request(`http://localhost${req.url}`, { method: 'POST', headers: req.headers, body: Buffer.concat(chunks) })
    );
    res.statusCode = response.status;
    res.setHeader('Content-Type', 'application/json');
    res.end(await response.text());
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Sync server on http://127.0.0.1:${PORT} (sync code: ${process.env.SYNC_KEY})`));
