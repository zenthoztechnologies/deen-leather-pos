// Keeps the whole system on the device so it opens and works with no internet.
// Pages: network first, falling back to the saved copy. App files and photos: saved copy first.
// Sync calls (/api) always go to the network; the app queues changes itself while offline.

const CACHE = 'deenleather-app';

const saveAppFiles = async () => {
  const cache = await caches.open(CACHE);
  const res = await fetch('/app-files.json', { cache: 'no-store' });
  if (!res.ok) return;
  const files = await res.json();
  const keep = new Set(['/', ...files].map((f) => new URL(f, self.location.origin).href));
  await Promise.all(
    files.map(async (f) => {
      if (!(await cache.match(f, { ignoreVary: true }))) await cache.add(f).catch(() => {});
    })
  );
  // Drop files from older versions (photos are kept).
  for (const req of await cache.keys()) {
    if (new URL(req.url).pathname.startsWith('/assets/') && !keep.has(req.url)) await cache.delete(req);
  }
};

self.addEventListener('install', (event) => {
  event.waitUntil(saveAppFiles().catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  if (event.data === 'refresh') event.waitUntil(saveAppFiles().catch(() => {}));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('/', copy));
          return res;
        })
        .catch(() => caches.match('/', { ignoreVary: true }).then((r) => r || Response.error()))
    );
    return;
  }

  const sameOrigin = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !fonts) return;

  // ignoreVary: module scripts are requested with an Origin header the saved copy was not.
  event.respondWith(
    caches.match(req.url, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok || res.type === 'opaque') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});
