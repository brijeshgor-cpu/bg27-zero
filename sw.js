// Offline play: everything the game needs is saved on first visit, so after one online load it runs with no connection.
// Pages and code are network first (you get the newest build when online) with a 3-second limit, then the saved copy.
// Google's Inter font is saved too (cache first). Bump VERSION with each release so old caches are cleared.
const VERSION = 'zero-v16';
const CORE = ['./', 'index.html', 'css/style.css', 'manifest.webmanifest', 'version.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'src/ui/main.js', 'src/ui/store.js', 'src/ui/audio.js',
  'src/engine/rng.js', 'src/engine/config.js', 'src/engine/cards.js', 'src/engine/game.js', 'src/engine/bot.js', 'src/engine/modes.js',
  'img/how/table.jpg', 'img/how/play.jpg', 'img/how/draw.jpg', 'img/how/echo.jpg', 'img/how/colour.jpg', 'img/how/last.jpg', 'img/how/catch.jpg'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(async (c) => {
    await c.addAll(CORE);
    // Best effort: the font stylesheet and the font files it points at.
    try {
      const css = await fetch(FONT_CSS, { mode: 'cors' });
      if (css.ok) {
        await c.put(FONT_CSS, css.clone());
        const urls = [...(await css.text()).matchAll(/url\((https:\/\/fonts\.gstatic\.com[^)]+)\)/g)].map((m) => m[1]);
        await Promise.all(urls.map((u) => fetch(u, { mode: 'cors' }).then((r) => r.ok && c.put(u, r)).catch(() => {})));
      }
    } catch (err) { /* offline install or blocked: the system font is used instead */ }
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const save = (req, r) => { if (r && (r.ok || r.type === 'opaque')) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); } return r; };
const withTimeout = (p, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('timeout')), ms); p.then((r) => { clearTimeout(t); ok(r); }, (err) => { clearTimeout(t); no(err); }); });

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (FONT_HOSTS.includes(u.hostname)) {   // fonts: cache first, they never change
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => save(e.request, r))));
    return;
  }
  if (u.origin !== location.origin || u.pathname.endsWith('version.json')) return;
  e.respondWith(withTimeout(fetch(e.request), 3000).then((r) => save(e.request, r))
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
