/* XPBet service worker (20261220b) — the offline app shell.
   Precache = the EXACT versioned trio that index.html requests (the ?v= stamp
   is the cache key: a new build is a new cache, old ones are pruned on
   activate). Navigations are network-first (fresh code when online), falling
   back to the cached shell when offline. Cross-origin assets (fonts) stay out
   of the SW cache and use the browser's own cache. */
const VERSION = 'xpbet-v20261220b';
const ASSET_V = '20261220b'; // must match the ?v= stamp in index.html (lockstep)
const APP_SHELL = [
  './index.html',
  './manifest.json',
  './styles.css?v=' + ASSET_V,
  './game.js?v=' + ASSET_V,
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.indexOf('xpbet-v') === 0 && k !== VERSION).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // fonts/CDN: browser cache only

  // Navigations: network-first, cached shell as the offline fallback.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put('./index.html', copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Same-origin assets: cache-first (already version-keyed by the ?v= stamp).
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
      return res;
    }))
  );
});
