// Renders the app icons from logo.html: node icons/src/render.cjs (writes to icons/).
const { chromium } = require('playwright');
const dir = require('path').resolve(__dirname);
const out = process.argv[2] || require('path').resolve(__dirname, '..');
(async () => { const b = await chromium.launch();
for (const [name, size, s] of [['icon-1024', 1024, 1], ['icon-512', 512, 1], ['icon-192', 192, 1], ['apple-touch-icon', 180, 1], ['maskable-512', 512, 0.8]]) {
  const p = await b.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await p.goto(`file://${dir}/logo.html?z=${size / 1024}&s=${s}`); await p.waitForTimeout(150);
  await p.screenshot({ path: `${out}/${name}.png`, omitBackground: false }); await p.close(); }
await b.close(); })();
