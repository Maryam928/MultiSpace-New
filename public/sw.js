/*
 * MultiSpace service worker: makes the app installable and quick to open.
 * - Pages (navigations): always ask the network first, bypassing the browser cache,
 *   so a new deploy shows up right away; offline, fall back to the last app shell.
 * - Built assets (/assets/*, hashed file names): cache-first, they never change.
 * - Everything else, and every other origin (Supabase, Google fonts…): not touched.
 */
const VERSION = 'ms-v1';
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const BASE = new URL('./', self.location).pathname; // e.g. /MultiSpace-New/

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
      const cached = await caches.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok) (await caches.open(ASSETS)).put(req, res.clone());
      return res;
    })());
  }
});
