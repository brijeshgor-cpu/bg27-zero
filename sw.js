// Network first, cache as the fallback: you always get the newest build when online, and the game still opens offline.
// Bump VERSION with each release so old caches are cleared.
const VERSION = 'zero-v11';
const CORE = ['./', 'index.html', 'css/style.css', 'manifest.webmanifest', 'version.json', 'icons/icon-192.png',
  'src/ui/main.js', 'src/ui/store.js', 'src/ui/audio.js',
  'src/engine/rng.js', 'src/engine/config.js', 'src/engine/cards.js', 'src/engine/game.js', 'src/engine/bot.js', 'src/engine/modes.js'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('version.json')) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
