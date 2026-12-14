// Browser smoke test: plays rounds through the real UI by tapping, and fails on any page error.
// Usage: python3 -m http.server 8123 & node tests/ui-smoke.cjs [url] [outdir]
const { chromium, devices } = require('playwright');
const url = process.argv[2] || 'http://localhost:8123/?debug&turbo';
const out = process.argv[3] || '.';
(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const [label, opt] of [['iphone', devices['iPhone 13']], ['se', { viewport: { width: 375, height: 667 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }], ['desktop', { viewport: { width: 1280, height: 800 } }]]) {
    const ctx = await b.newContext({ ...opt, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    p.setDefaultTimeout(5000);
    p.on('pageerror', (e) => errs.push(`${label}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errs.push(`${label}: ${m.text()}`); });
    await p.goto(url);
    await p.evaluate(() => localStorage.setItem('bg27zero.settings', JSON.stringify({ pace: 'fast', level: 'hard' })));
    await p.reload();
    await p.screenshot({ path: `${out}/menu-${label}.png` });
    if (label === 'iphone') await p.screenshot({ path: `${out}/menu-full.png`, fullPage: true });
    const modes = label === 'iphone' ? ['classic'] : label === 'se' ? ['quick'] : ['duel', 'tournament', 'chaos', 'elimination', 'survival', 'daily', 'tactical'];
    for (const mode of modes) {
    if (mode !== modes[0]) { await p.evaluate(() => { document.getElementById('panel').hidden = true; }); await p.click('#gMenu'); await p.click('#panelBtns >> text=Quit to menu'); }
    await p.click(mode === 'daily' ? '#mDaily' : `.mtile[data-mode="${mode}"]`);
    if (await p.isVisible('#panelBtns >> text=Start')) { if (label === 'desktop' && mode === 'tournament') await p.screenshot({ path: `${out}/confirm.png` }); await p.click('#panelBtns .btn.primary'); }
    await p.waitForTimeout(300);
    if (label === 'desktop') await p.screenshot({ path: `${out}/mode-${mode}.png` });
    if (label !== 'desktop') await p.screenshot({ path: `${out}/game-${label}.png` });
    let rounds = 0, moves = 0, shot = false;
    const t0 = Date.now();
    while (rounds < (label === 'iphone' ? 3 : 1) && Date.now() - t0 < 90000) {
      if (await p.isVisible('#panel:not([hidden]) .btn.primary')) {
        const title = await p.textContent('#panelTitle');
        if (title !== 'Paused') { rounds++; if (rounds === 1 && label === 'iphone') await p.screenshot({ path: `${out}/round-over.png` }); if (label === 'desktop') await p.screenshot({ path: `${out}/end-${mode}.png` }); }
        if (label === 'desktop' || /Share/.test(await p.textContent('#panel .btn.primary'))) break;
        await p.click('#panel .btn.primary');
        await p.waitForTimeout(150);
        continue;
      }
      try {
      const st = await p.evaluate(() => { const s = ZERO.M.round; return { me: s.turn === 0 && s.phase !== 'over', phase: s.phase, opts: ZERO.legalPlays(s, 0, ZERO.M.rules).map((o) => o.cards), unsafe: s.unsafe && s.unsafe.p, h: s.hands[0].length }; });
      if (st.unsafe != null && st.unsafe !== 0 && await p.isVisible('.catch')) { await p.click('.catch', { timeout: 1500 }).catch(() => {}); continue; }
      if (!st.me) { await p.waitForTimeout(120); continue; }
      if (st.h === 2 && await p.isEnabled('#aCall')) await p.click('#aCall');
      const echo = st.opts.find((o) => o.length === 2);
      const pick = echo || st.opts[0];
      if (pick && st.phase !== 'drawn') {
        for (const id of pick) await p.click(`#hand .card[data-id="${id}"]`, { timeout: 3000, position: { x: 8, y: 40 } });
        if (!shot && label === 'iphone' && pick.length === 2) { await p.screenshot({ path: `${out}/echo.png` }); shot = true; }
        await p.click('#aPlay');
        if (await p.isVisible('#pick:not([hidden])')) { if (label === 'iphone') await p.screenshot({ path: `${out}/picker.png` }); await p.click('#pickRow button >> nth=0'); }
      } else if (st.phase === 'drawn') {
        await p.click(st.opts.length ? '#aPlay' : '#aDraw');
        if (await p.isVisible('#pick:not([hidden])')) await p.click('#pickRow button >> nth=1');
      } else await p.click('#aDraw');
      moves++;
      } catch (e) { if (!/Timeout|detached|not attached/.test(e.message)) throw e; }   // the table redrew under the tap: try again
      await p.waitForTimeout(60);
    }
    console.log(`${label} ${mode}: ${rounds} rounds, ${moves} of your moves`);
    if (!rounds) errs.push(`${label} ${mode}: no round finished`);
    }
    if (label === 'iphone') {
      await p.click('#gMenu'); await p.click('#panelBtns >> text=Settings'); await p.screenshot({ path: `${out}/settings.png` });
      await p.click('#settings .back-btn'); await p.click('#panel .btn.primary >> nth=0').catch(() => {});
      await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
      await p.screenshot({ path: `${out}/game-light.png` });
    }
    await ctx.close();
  }
  await b.close();
  if (errs.length) { console.log('ERRORS:\n' + errs.join('\n')); process.exit(1); }
  console.log('UI smoke: clean');
})();
