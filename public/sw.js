/*
 * MultiSpace service worker: makes the app installable and quick to open.
 * - Pages (navigations): always ask the network first, bypassing the browser cache,
 *   so a new deploy shows up right away; offline, fall back to the last app shell.
 * - Built assets (/assets/*, hashed file names): cache-first, they never change.
 *   A missing asset is answered by the host with the app page (HTML, status 200, and the
 *   long-lived /assets/* cache header), e.g. for a moment during a deploy. Such a reply is
 *   never stored, and is fetched again past the browser cache, or the app stays blank.
 * - Everything else, and every other origin (Supabase, Google fonts…): not touched.
 */
const VERSION = 'ms-v2'; // v2 drops v1 caches that may hold an HTML page under a script name
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const BASE = new URL('./', self.location).pathname; // e.g. /MultiSpace-New/

const isPage = (res) => (res.headers.get('content-type') || '').includes('text/html');

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.add(new Request(BASE, { cache: 'reload' }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        // Keep the newest shell for offline use (the root page only).
        if (res.ok && url.pathname === BASE) (await caches.open(SHELL)).put(BASE, res.clone());
        return res;
      } catch {
        return (await caches.match(BASE)) || Response.error();
      }
    })());
    return;
  }

  if (url.pathname.startsWith(`${BASE}assets/`)) {
    event.respondWith((async () => {
      const cache = await caches.open(ASSETS);
      const cached = await cache.match(req);
      if (cached && !isPage(cached)) return cached;
      let res = await fetch(req);
      if (isPage(res)) res = await fetch(req, { cache: 'reload' });
      if (res.ok && !isPage(res)) await cache.put(req, res.clone());
      return res;
    })());
  }
});
