// Takes the How to play screenshots from the real game: node tools/howshots.cjs [url]
// Serve the repo first (python3 -m http.server 8123). Each shot stages a hand with the ?debug hooks, then crops.
const { chromium } = require('playwright');
const path = require('path');
const url = process.argv[2] || 'http://localhost:8123/?debug';
const out = path.resolve(__dirname, '../img/how');

async function table(p, spec) {
  await p.goto(url);
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  await p.click('.mtile[data-mode="classic"]');
  await p.waitForFunction(() => window.ZERO && ZERO.M && ZERO.M.round && ZERO.M.round.turn === 0 && ZERO.M.round.phase === 'play', null, { timeout: 30000 });
  await p.evaluate((spec) => {
    ZERO.clearTimers();
    const s = ZERO.M.round;
    const take = (st, v) => {
      let i = s.deck.findIndex((c) => c.s === st && c.v === v);
      if (i < 0) for (let q = 1; q < s.n; q++) { const j = s.hands[q].findIndex((c) => c.s === st && c.v === v); if (j >= 0) { s.deck.push(s.hands[q][j]); s.hands[q].splice(j, 1, s.deck.shift()); i = s.deck.length - 1; break; } }
      return s.deck.splice(i, 1)[0];
    };
    s.deck.unshift(...s.hands[0].splice(0));
    for (const [st, v] of spec.mine) s.hands[0].push(take(st, v));
    if (spec.top) { const c = take(spec.top[0], spec.top[1]); s.discard.push(c); s.colour = c.s; }
    for (const [q, n] of Object.entries(spec.opp || {})) {
      const h = s.hands[q];
      while (h.length > n) s.deck.unshift(h.pop());
      while (h.length < n) h.push(s.deck.pop());
    }
    s.called.fill(false);
    s.unsafe = spec.unsafe ? { p: spec.unsafe, expires: s.turnNo + 99 } : null;
    s.dir = 1; s.turn = 0; s.phase = 'play'; s.pending = 0;
    ZERO.render();
  }, spec);
  await p.addStyleTag({ content: '.banner{display:none!important}' });
  await p.waitForTimeout(400);
}
const tap = async (p, st, v) => {
  const id = await p.evaluate(([st, v]) => ZERO.M.round.hands[0].find((c) => c.s === st && c.v === v).id, [st, v]);
  await p.click(`#hand .card[data-id="${id}"]`, { position: { x: 10, y: 40 } });
  await p.waitForTimeout(250);
};
const shot = async (p, name, sel) => {
  const opts = { path: `${out}/${name}.jpg`, type: 'jpeg', quality: 82 };
  if (sel) opts.clip = await p.locator(sel).first().boundingBox();
  await p.screenshot(opts);
  console.log('saved', name);
};

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 720 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  const hand = [['coral', '7'], ['saffron', '7'], ['coral', '4'], ['teal', '2'], ['indigo', 'block'], ['wild', 'shift'], ['indigo', '9']];
  const opp = { 1: 5, 2: 4, 3: 6 };

  await table(p, { mine: hand, top: ['coral', '3'], opp });
  await shot(p, 'table');
  await tap(p, 'coral', '4');
  await shot(p, 'play', '#mine');
  await table(p, { mine: hand, top: ['coral', '3'], opp });
  await tap(p, 'coral', '7'); await tap(p, 'saffron', '7');
  await shot(p, 'echo', '#mine');
  await table(p, { mine: hand, top: ['coral', '3'], opp });
  await tap(p, 'wild', 'shift'); await p.click('#aPlay'); await p.waitForTimeout(400);
  await shot(p, 'colour', '#pick .sheet');
  await table(p, { mine: [['teal', '2'], ['indigo', '5'], ['saffron', '8'], ['teal', '9']], top: ['coral', '3'], opp });
  await shot(p, 'draw', '#arena');
  await table(p, { mine: [['coral', '6'], ['teal', '9']], top: ['coral', '3'], opp });
  await shot(p, 'last', '#mine');
  await table(p, { mine: hand, top: ['coral', '3'], opp: { 1: 5, 2: 1, 3: 6 }, unsafe: 2 });
  await shot(p, 'catch', '#arena');
  await b.close();
})();
