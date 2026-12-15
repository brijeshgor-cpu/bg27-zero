// Screens, input and animation. The UI never decides a rule: every move goes through the engine's apply().
import { createMatch, startRound, apply, legalSingles, legalPlays, isEcho, topCard, nextPlayer, cardById, checkInvariant } from '../engine/game.js';
import { botTurn, botCatchPlan } from '../engine/bot.js';
import { SUITS, SUIT_INFO, CARD_NAME, BOT_NAMES, PACE, EXTRA, START, FLY_MS } from '../engine/config.js';
import { isWild, isNumber, cardLabel } from '../engine/cards.js';
import { rng, hashSeed, newSeed } from '../engine/rng.js';
import { MODES, MODE_ORDER, dayKey, daySeed, mostCards } from '../engine/modes.js';
import { activePlayers } from '../engine/game.js';
import { loadSettings, saveSettings, loadStats, saveStats, loadMatch, saveMatch, clearMatch } from './store.js';
import { sfx, setSound } from './audio.js';

const $ = (id) => document.getElementById(id);
const ME = 0;
const AV = ['#F0624D', '#F2B233', '#6B7CF0', '#1FA88E', '#EE7BC0'];
let S = loadSettings(), ST = loadStats();
let M = null;                 // the match
let sel = [];                 // selected card ids in your hand
let evAt = 0;                 // events already shown
let botTimer = null, catchTimers = [], unsafeKey = null, toastTimer = null;
let prevHandIds = new Set();
let FEED = [];                // recent moves, newest first: { p, text }
let extraPause = 0;           // added to the next bot's wait after something that changed the game
let flights = [];             // card flights to run after the next render
let fromRects = {};           // where your played cards were, for their flight
let meOut = false;
let fresh = new Set();        // cards that just landed in your hand, marked until your next move
const TURBO = new URLSearchParams(location.search).has('turbo') ? 0.15 : 1;   // tests only: fast bots
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
setSound(S.sound);

// ---------- screens ----------
function show(id) {
  document.querySelectorAll('.screen').forEach((x) => x.classList.toggle('on', x.id === id));
  if (id === 'menu') drawMenu();
}
let backTo = 'menu';
document.querySelectorAll('.back-btn').forEach((b) => b.addEventListener('click', () => { show(backTo); if (backTo === 'game') { render(); unsafeKey = null; schedule(); } }));
function openPage(id, from) { backTo = from; if (id === 'settings') drawSettings(); if (id === 'records') drawRecords(); if (id === 'how') drawHow(); show(id); }

function toast(msg, ms = 1800) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- cards ----------
const ICON = {
  block: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M6 18L18 6"/></svg>',
  flip: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h14l-4-4M20 16H6l4 4"/></svg>',
};
const CORNER = { block: 'B', flip: 'F', plus2: '+2', shift: 'S', plus4: '+4' };
function cardEl(c, tag = 'div') {
  const el = document.createElement(tag);
  el.className = `card ${isWild(c) ? 'wild' : c.s} ${c.v}`;
  el.dataset.id = c.id;
  el.setAttribute('aria-label', cardLabel(c));
  const shape = isWild(c) ? 'quad' : SUIT_INFO[c.s].shape;
  let mid;
  if (isNumber(c)) mid = `<span class="v">${c.v}</span>`;
  else if (ICON[c.v]) mid = ICON[c.v];
  else if (c.v === 'shift') mid = '';
  else mid = `<span class="v sm">${CORNER[c.v]}</span>`;
  el.innerHTML = `<span class="cn" aria-hidden="true">${isNumber(c) ? c.v : CORNER[c.v]}</span><span class="bigs sh ${shape}" aria-hidden="true"></span>${mid}<span class="cs sh ${shape}" aria-hidden="true"></span>`;
  return el;
}
const valueName = (c) => (isNumber(c) ? c.v : CARD_NAME[c.v]);
const shapeDot = (s) => `<i class="sh ${SUIT_INFO[s].shape}" style="background:var(--${s})"></i>`;

// ---------- match lifecycle ----------
// meta: { mode, stage (Tournament), lives and survived (Survival), day (Daily) }
function newMatch(mode = 'classic', meta = {}) {
  const md = MODES[mode];
  const stage = meta.stage || 0;
  const day = mode === 'daily' ? dayKey() : null;
  const seed = day ? daySeed(day) : newSeed();
  const levels = md.bots(S, stage);
  const r = rng(hashSeed(seed, 'names'));
  const names = [...BOT_NAMES].sort(() => r() - 0.5).slice(0, levels.length);
  const players = [{ name: 'You' }, ...names.map((n, i) => ({ name: n, bot: true, level: levels[i] }))];
  M = createMatch({ seed, players, rules: md.rules(S), botSeed: newSeed() });
  M.meta = { mode, stage, lives: meta.lives ?? md.lives ?? 0, survived: meta.survived || 0, day, done: false };
  nextRound();
  show('game');
}
const modeOf = () => (M && M.meta ? M.meta.mode : 'classic');
function recordMode(won) {
  const id = modeOf();
  const r = ST.modes[id] || { played: 0, won: 0 };
  r.played++; if (won) r.won++;
  ST.modes[id] = r;
  saveStats(ST);
}

function nextRound() {
  M.start = { scores: M.players.map((p) => p.score), history: JSON.parse(JSON.stringify(M.history)) };
  startRound(M);
  M.log = [];
  evAt = 0; sel = []; unsafeKey = null; prevHandIds = new Set(); flights = [];
  const s = M.round;
  FEED = [{ p: s.turn, text: `Round ${M.roundNo}: ${s.turn === ME ? 'you start' : M.players[s.turn].name + ' starts'}` }];
  evAt = s.events.length;
  extraPause = START;
  persist();
  closePanel();
  resetHand();
  flights = [{ kind: 'draw', p: ME, ids: s.hands[ME].map((c) => c.id), deal: true }];
  render();
  runFlights();
  if (s.turn === ME) setTimeout(() => banner('Your turn'), 700);
  schedule();
}

function persist() {
  if (!M) return;
  saveMatch({ seed: M.seed, rngv: M.rngv, players: M.players.map((p) => ({ name: p.name, bot: p.bot, level: p.level })), rules: M.rules,
    roundNo: M.roundNo, start: M.start, log: M.log, meta: M.meta });
}

function resume() {
  const sv = loadMatch();
  if (!sv) return false;
  try {
    const m = createMatch({ seed: sv.seed, players: sv.players, rules: sv.rules, rngv: sv.rngv || 1, botSeed: newSeed() });
    m.roundNo = sv.roundNo - 1;
    m.history = sv.start.history;
    sv.start.scores.forEach((x, i) => { m.players[i].score = x; });
    startRound(m);
    for (const a of sv.log) if (!apply(m, a).ok) throw new Error('replay');
    if (!checkInvariant(m.round)) throw new Error('cards');
    M = m; M.start = sv.start; M.log = sv.log; M.meta = sv.meta || { mode: 'classic', stage: 0, lives: 0, survived: 0 };
    evAt = M.round.events.length; sel = []; unsafeKey = null; FEED = [{ p: M.round.turn, text: 'Match resumed' }]; extraPause = START; prevHandIds = new Set(M.round.hands[ME].map((c) => c.id));
    resetHand(); show('game'); render();
    if (M.round.phase === 'over') roundOver(true); else if (M.round.out.has(ME)) knockedOut(true); else schedule();
    return true;
  } catch (e) { clearMatch(); return false; }
}

// ---------- doing things ----------
function act(a, live = true) {
  const s = M.round;
  fromRects = {};
  if (a.p === ME && ['play', 'draw', 'pass'].includes(a.type)) fresh = new Set();
  if (a.type === 'play' && a.p === ME) for (const id of a.cards) { const el = document.querySelector(`#hand .card[data-id="${id}"]`); if (el) fromRects[id] = el.getBoundingClientRect(); }
  const res = apply(M, a);
  if (!res.ok) { if (!M.players[a.p].bot) toast(res.err); return false; }
  M.log.push(a);
  if (live && a.p === ME && a.type === 'play' && a.cards.length === 2) { ST.echoes++; saveStats(ST); }
  if (a.type === 'catch' && a.p === ME) { ST.catches++; saveStats(ST); }
  if (a.type === 'catch' && a.target === ME) { ST.caught++; saveStats(ST); }
  sel = s.turn === ME && s.phase !== 'over' ? sel.filter((id) => cardById(s, ME, id)) : [];
  narrate();
  persist();
  render();
  runFlights();
  if (s.phase === 'over') { clearTimers(); setTimeout(() => roundOver(false), 1100); return true; }
  if (meOut) { meOut = false; clearTimers(); setTimeout(() => knockedOut(false), 1300); return true; }
  schedule();
  return true;
}

function clearTimers() {
  clearTimeout(botTimer); botTimer = null;
  catchTimers.forEach(clearTimeout); catchTimers = [];
}

function schedule() {
  clearTimeout(botTimer); botTimer = null;
  const s = M.round;
  if (!s || s.phase === 'over') return;
  // Someone forgot to call: bots may try to catch them after a human-like pause.
  let hold = 0;
  const key = s.unsafe ? `${s.unsafe.p}:${s.unsafe.expires}` : null;
  if (key !== unsafeKey) {
    catchTimers.forEach(clearTimeout); catchTimers = [];
    unsafeKey = key;
    if (s.unsafe) {
      const target = s.unsafe.p;
      for (let q = 1; q < s.n; q++) {
        const d = botCatchPlan(M, q);
        if (d == null) continue;
        hold = Math.max(hold, Math.min(d, 2600));
        catchTimers.push(setTimeout(() => {
          if (M.round === s && s.unsafe && s.unsafe.p === target) act({ type: 'catch', p: q, target });
        }, d));
      }
      if (target !== ME) hold = Math.max(hold, 1500);   // give you a moment to spot it and tap Catch
    }
  }
  if (M.players[s.turn].bot) {
    const pace = ((PACE[S.pace] || PACE.normal) + extraPause) * TURBO;
    extraPause = 0;
    botTimer = setTimeout(() => {
      if (M.round !== s || s.phase === 'over') return;
      act(botTurn(M, s.turn));
    }, Math.max(pace, hold + 150));
  }
}

// Turn engine events into sounds, card flights, a line in the move feed and, when it matters to you, a banner.
function narrate() {
  const s = M.round;
  const nm = (p) => (p === ME ? 'You' : M.players[p].name);
  const obj = (p) => (p === ME ? 'you' : M.players[p].name);
  let entry = null;
  const add = (p, text) => { if (!entry) entry = { p, parts: [] }; entry.parts.push(text); };
  let myTurnNow = false, lastPlayer = null;
  const hit = { n: 0, by: null, why: '', skip: false };
  let chaosNote = null;
  for (; evAt < s.events.length; evAt++) {
    const e = s.events[evAt];
    switch (e.t) {
      case 'play': {
        const cs = e.ids.map((id) => s.discard.find((c) => c.id === id));
        const c = cs[cs.length - 1];
        if (e.echo) add(e.p, `${nm(e.p)} echoed ${cardLabel(cs[0])} + ${cardLabel(c)}`);
        else if (isWild(c)) add(e.p, `${nm(e.p)} played ${CARD_NAME[c.v]} → ${SUIT_INFO[e.colour].name}`);
        else add(e.p, `${nm(e.p)} played ${cardLabel(c)}`);
        if (!isNumber(c) || e.echo) extraPause += EXTRA;
        (isNumber(c) ? sfx.play : sfx.action)();
        flights.push({ kind: 'play', p: e.p, ids: e.ids });
        lastPlayer = e.p;
        break;
      }
      case 'draw':
        if (e.reason === 'draw') { add(e.p, `${nm(e.p)} drew a card`); sfx.draw(); }
        else if (e.reason !== 'caught') {
          add(e.p, `${obj(e.p) === 'you' ? 'you draw' : obj(e.p) + ' draws'} ${e.n}`);
          extraPause += EXTRA;
          sfx.penalty();
          if (e.p === ME) { hit.n += e.n; hit.by = e.reason === 'stack' ? s.turn : lastPlayer; hit.why = e.reason; if (entry) entry.hit = true; }
        }
        if (e.p === ME) e.ids.forEach((id) => fresh.add(id));
        if (e.n) flights.push({ kind: 'draw', p: e.p, n: e.n, ids: e.ids });
        break;
      case 'keep': add(e.p, `${nm(e.p)} kept it`); break;
      case 'skip':
        if (entry && /(draws|draw) \d+$/.test(entry.parts[entry.parts.length - 1])) entry.parts[entry.parts.length - 1] += ' and miss' + (e.p === ME ? '' : 'es') + ' a turn';
        else add(e.p, `${e.p === ME ? 'you miss your turn' : M.players[e.p].name + ' misses a turn'}`);
        if (e.p === ME) { hit.skip = true; hit.by = hit.by ?? lastPlayer; if (entry) entry.hit = true; }
        break;
      case 'flip': add(s.turn, 'direction flipped'); break;
      case 'stack': add(e.p, `${s.pending} to draw for ${obj(e.p)} unless ${e.p === ME ? 'you' : 'they'} stack`); break;
      case 'call': FEED.unshift({ p: e.p, text: `${nm(e.p)}: Last card!` }); sfx.call(); break;
      case 'unsafe': if (e.p !== ME) toast(`${M.players[e.p].name} forgot to call. Catch them!`, 2400); break;
      case 'catch':
        FEED.unshift({ p: e.p, text: e.target === ME ? `${nm(e.p)} caught you on one card without “Last card!”: you draw 2` : `${nm(e.p)} caught ${obj(e.target)}: they draw 2`, hit: e.target === ME });
        if (e.target === ME) banner('Caught! +2 cards', true, `${M.players[e.p].name} caught you: you didn’t call Last card!`, 3000);
        else toast(e.p === ME ? `Caught ${M.players[e.target].name}! They draw 2` : `${M.players[e.p].name} caught ${M.players[e.target].name}`);
        sfx.penalty();
        break;
      case 'turn': if (e.p === ME) myTurnNow = true; break;
      case 'reshuffle': add(s.turn, 'pile reshuffled'); break;
      case 'chaos': {
        const msg = e.kind === 'pass' ? ['Hands pass on', 'Every hand moves to the next player']
          : e.kind === 'recolour' ? [`Colour is now ${SUIT_INFO[e.colour].name}`, 'The active colour changed']
          : e.kind === 'gift' ? [`${e.p === ME ? 'You draw' : M.players[e.p].name + ' draws'} 2`, 'The player with the fewest cards draws 2']
          : ['Direction flips', 'Play now goes the other way'];
        FEED.unshift({ p: s.turn, text: `Chaos: ${msg[0].charAt(0).toLowerCase() + msg[0].slice(1)}` });
        chaosNote = msg;
        if (e.kind === 'pass') fresh = new Set(s.hands[ME].map((c) => c.id));
        extraPause += EXTRA;
        break;
      }
      case 'out':
        FEED.unshift({ p: e.p, text: `${e.p === ME ? 'You are' : M.players[e.p].name + ' is'} knocked out with ${e.cards} card${e.cards === 1 ? '' : 's'}`, hit: e.p === ME });
        if (e.p === ME) meOut = true; else toast(`${M.players[e.p].name} is knocked out`);
        sfx.penalty();
        extraPause += EXTRA;
        break;
      default: break;
    }
  }
  if (entry) {
    const t = entry.parts.join(' · ');
    FEED.unshift({ p: entry.p, text: t.charAt(0).toUpperCase() + t.slice(1), hit: entry.hit });
  }
  if ((hit.n && !(hit.why === 'stack' && lastPlayer == null)) || hit.skip) {
    const who = hit.by != null && hit.by !== ME ? M.players[hit.by].name : 'They';
    const card = hit.why === 'plus4' ? 'Shift +4' : hit.why === 'plus2' ? '+2' : 'stack';
    if (hit.n && hit.why === 'chaos') banner(`+${hit.n} cards`, true, 'Chaos: the player with the fewest cards draws 2', 2800);
    else if (hit.n) banner(`+${hit.n} cards`, true, `${who} played ${hit.why === 'stack' ? 'the last card of a stack' : card} on you${hit.skip ? ': you miss your turn' : ''}`, 2800);
    else banner('Turn skipped', true, `${who} played Block on you`, 2400);
  }
  FEED = FEED.slice(0, 3);
  if (chaosNote && !(hit.n || hit.skip)) banner(`Chaos! ${chaosNote[0]}`, false, chaosNote[1], 2400);
  if (myTurnNow && s.turn === ME && s.phase === 'play') setTimeout(() => { if (myTurn()) { banner('Your turn'); sfx.turn(); } }, flights.length ? FLY_MS : 0);
}

let bannerTimer = null;
let bannerUntil = 0;
let bannerGen = 0;
// Drop the banner and anything queued behind it (a queued "Your turn" must not show over the round result).
function clearBanner() { bannerGen++; bannerUntil = 0; clearTimeout(bannerTimer); $('banner').classList.remove('show'); }
function banner(text, alt, sub = '', ms = 1300) {
  const b = $('banner');
  if (!alt && Date.now() < bannerUntil) { const g = bannerGen; setTimeout(() => { if (g === bannerGen) banner(text, alt, sub, ms); }, bannerUntil - Date.now()); return; }   // don't hide a penalty notice
  b.innerHTML = '';
  b.append(text);
  if (sub) { const sm = document.createElement('small'); sm.textContent = sub; b.appendChild(sm); }
  b.classList.toggle('alt', !!alt);
  b.style.setProperty('--bms', ms + 'ms');
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  bannerUntil = Date.now() + ms;
  clearTimeout(bannerTimer); bannerTimer = setTimeout(() => b.classList.remove('show'), ms + 50);
  if (alt && sub) $('banner').setAttribute('aria-hidden', 'false');
}

// Card flights run on the Web Animations API (compositor transforms, smooth on phones) along a slight arc.
// Played cards fly from the seat (or your hand) to the pile and land exactly on the hidden pile card; drawn cards fly
// from the deck to the seat, or face down to their own slot in your hand, where the real card then appears.
let INCOMING = new Set();     // ids in your hand waiting for their flight to land
function runFlights() {
  const list = flights; flights = [];
  INCOMING = new Set();
  if (calm() || !list.length) {
    document.querySelectorAll('#discard .await').forEach((x) => x.classList.remove('await'));
    document.querySelectorAll('#hand .incoming').forEach((x) => x.classList.remove('incoming'));
    return;
  }
  const deck = $('drawPile').getBoundingClientRect();
  let wait = 0;
  for (const f of list) {
    if (f.kind === 'play') {
      const target = $('discard');
      f.ids.forEach((id, i) => {
        const c = M.round.discard.find((x) => x.id === id);
        const spot = target.querySelector(`.card[data-id="${id}"]`);
        const to = (spot || target).getBoundingClientRect();
        const seat = document.querySelector(`.seat[data-p="${f.p}"] .av`);
        const from = fromRects[id] || (seat ? seat.getBoundingClientRect() : deck);
        const el = cardEl(c);
        el.removeAttribute('aria-label');
        const rot = spot ? parseFloat(spot.style.getPropertyValue('--rot')) || 0 : 0;
        const box = target.getBoundingClientRect();
        fly(el, from, box, { cw: box.width, rot, r0: f.p === ME ? 0 : -14, delay: wait + i * 150, done: () => spot && spot.classList.remove('await') });
        void to;
      });
      wait += f.ids.length * 150;
    } else {
      const mineDraw = f.p === ME;
      const seat = mineDraw ? null : document.querySelector(`.seat[data-p="${f.p}"] .av`);
      const ids = f.ids || [];
      const n = mineDraw ? ids.length : Math.min(f.n, 4);
      for (let i = 0; i < n; i++) {
        const slot = mineDraw ? HAND.get(ids[i]) : null;
        if (mineDraw && !slot) continue;
        const to = (slot || seat).getBoundingClientRect();
        const back = document.createElement('div');
        back.className = 'card back-face';
        back.innerHTML = '<span class="bigs sh quad"></span>';
        const step = f.deal ? 70 : 130;
        fly(back, deck, to, { cw: mineDraw ? to.width : 40, delay: wait + i * step, fade: !mineDraw, ms: f.deal ? 380 : undefined,
          done: () => { if (slot) slot.classList.remove('incoming'); } });
      }
    }
  }
}

function fly(el, from, to, { cw, rot = 0, r0 = 0, delay = 0, fade = false, ms = FLY_MS, done } = {}) {
  el.classList.add('fly');
  el.style.setProperty('--cw', cw + 'px');
  const w = cw, h = cw * 1.5;
  const left = to.left + to.width / 2 - w / 2, top = to.top + to.height / 2 - h / 2;
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const s0 = Math.max(0.3, Math.min(1.3, from.width / w));
  const lift = Math.min(60, Math.hypot(dx, dy) * 0.18);
  document.body.appendChild(el);
  const end = fade ? `translate(0px, 0px) scale(.55) rotate(${rot}deg)` : `translate(0px, 0px) scale(1) rotate(${rot}deg)`;
  const anim = el.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${s0}) rotate(${r0}deg)`, opacity: 1 },
    { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - lift}px) scale(${(s0 + 1) / 2 * 1.04}) rotate(${(r0 + rot) / 2}deg)`, opacity: 1, offset: 0.5 },
    { transform: end, opacity: fade ? 0 : 1 },
  ], { duration: ms, delay, easing: 'cubic-bezier(.25,.8,.3,1)', fill: 'both' });
  anim.onfinish = () => { if (done) done(); requestAnimationFrame(() => el.remove()); };
}

// ---------- your input ----------
function myTurn() { const s = M.round; return s && s.phase !== 'over' && s.turn === ME; }

function tapCard(id) {
  sfx.unlock();
  const s = M.round;
  if (!myTurn()) { toast(`Wait for ${M.players[s.turn].name}`); return; }
  const c = cardById(s, ME, id);
  const legal = legalSingles(s, ME);
  if (s.phase === 'drawn' && id !== s.drawnId) { toast('Play the card you drew, or keep it'); return; }
  if (sel.length && sel[sel.length - 1] === id) { playSel(); return; }              // tap a picked card again to play
  if (sel.length === 2 && sel[0] === id) { sel = [id]; render(); return; }
  if (sel.length === 1 && isEcho(s, ME, [sel[0], id], M.rules)) { sel = [sel[0], id]; render(); return; }
  if (legal.includes(c)) { sel = [id]; render(); return; }
  if (s.pending) { toast(`Stack a ${topCard(s).v === 'plus2' ? '+2 or ' : ''}Shift +4, or draw ${s.pending}`); return; }
  const t = topCard(s);
  toast(`Doesn’t match. Play ${SUIT_INFO[s.colour].name}${isWild(t) ? '' : ' or ' + valueName(t)}`);
}

function playSel() {
  const s = M.round;
  if (!sel.length || !myTurn()) return;
  const last = cardById(s, ME, sel[sel.length - 1]);
  const call = s.called[ME];
  if (isWild(last)) { openPicker((colour) => act({ type: 'play', p: ME, cards: [...sel], colour, call })); return; }
  act({ type: 'play', p: ME, cards: [...sel], call });
}

function doDraw() {
  sfx.unlock();
  const s = M.round;
  if (!myTurn()) return;
  if (s.phase === 'drawn') { sel = []; act({ type: 'pass', p: ME }); return; }
  sel = [];
  if (act({ type: 'draw', p: ME }) && s.phase === 'drawn' && s.turn === ME) { sel = [s.drawnId]; render(); toast('It fits. Play it or keep it'); }
}

function doCall() {
  sfx.unlock();
  act({ type: 'call', p: ME });
}

function openPicker(done) {
  const row = $('pickRow');
  const rest = M.round.hands[ME].filter((c) => !sel.includes(c.id));
  row.innerHTML = '';
  for (const su of SUITS) {
    const n = rest.filter((c) => c.s === su).length;
    const b = document.createElement('button');
    b.style.background = `var(--${su})`;
    b.innerHTML = `<i class="sh ${SUIT_INFO[su].shape}" aria-hidden="true"></i>${SUIT_INFO[su].name}<small>${n} in hand</small>`;
    b.addEventListener('click', () => { $('pick').hidden = true; done(su); });
    row.appendChild(b);
  }
  $('pick').hidden = false;
  row.querySelector('button').focus();
}
$('pickCancel').addEventListener('click', () => { $('pick').hidden = true; });

// ---------- drawing the table ----------
function render() {
  const s = M && M.round;
  if (!s) return;
  const n = s.n;
  $('gRound').textContent = headerText(s);

  // Seats around the table, in play order going clockwise from you: left, top, right (one opponent sits opposite,
  // two sit left and right). Play order clockwise is then clockwise on screen.
  const SLOTS = { 2: ['slotTop'], 3: ['slotLeft', 'slotRight'], 4: ['slotLeft', 'slotTop', 'slotRight'] }[n];
  const arena = $('arena');
  arena.className = `arena n${n}`;
  for (const id of ['slotTop', 'slotLeft', 'slotRight']) $(id).innerHTML = '';
  const nxt = s.phase === 'over' ? -1 : nextPlayer(s);
  for (let q = 1; q < n; q++) {
    const h = s.hands[q].length;
    const d = document.createElement('div');
    const where = SLOTS[q - 1];
    d.className = 'seat ' + (where === 'slotTop' ? 'top' : 'side') + (s.turn === q && s.phase !== 'over' ? ' turn' : '') + (nxt === q && s.turn !== q ? ' next' : '');
    d.dataset.p = q;
    let line = `${h} card${h === 1 ? '' : 's'}`, cls = '', over = '';
    d.classList.toggle('done', s.out.has(q));
    if (s.out.has(q)) line = where === 'slotTop' ? 'Knocked out' : 'Out';
    if (s.unsafe && s.unsafe.p === q) over = `<button class="catch" data-catch="${q}" aria-label="Catch ${M.players[q].name}: they forgot to call">Catch!</button>`;
    else if (h === 1 && s.called[q]) { line = 'Last card!'; cls = ' last'; }
    else if (s.turn === q && s.phase !== 'over') { line = `Playing<span class="dots"><i></i><i></i><i></i></span>`; cls = ' play'; }
    const tag = nxt === q && s.turn !== q && !s.out.has(q) ? '<span class="nxt">Next</span>' : '';
    d.innerHTML = `<div class="av" style="background:${AV[(q - 1) % AV.length]}" aria-hidden="true">${M.players[q].name[0]}<b class="cnt">${h}</b></div>
      <div class="si"><div class="nm">${M.players[q].name}</div><div class="ct${cls}">${line}</div></div>${tag}${over}`;
    d.setAttribute('aria-label', `${M.players[q].name}, ${h} card${h === 1 ? '' : 's'}, ${M.players[q].score} points`);
    $(where).appendChild(d);
  }
  $('mine').classList.toggle('next', nxt === ME && s.turn !== ME);
  arena.querySelectorAll('[data-catch]').forEach((b) => b.addEventListener('click', () => { sfx.unlock(); act({ type: 'catch', p: ME, target: Number(b.dataset.catch) }); }));

  const dl = $('dirLine');
  dl.classList.toggle('ccw', s.dir < 0);
  const nx = s.phase === 'over' ? '' : ` · next: ${M.players[nextPlayer(s)].name}`;
  dl.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>${s.dir > 0 ? 'Clockwise' : 'Anticlockwise'}${nx}`;

  // piles
  const mine = myTurn();
  const legal = mine ? legalSingles(s, ME) : [];
  $('deckLeft').textContent = `Draw · ${s.deck.length} left${M.rules.peek ? ' · next shown' : ''}`;
  const dp0 = $('drawPile');
  let pk = dp0.querySelector('.peek');
  const nextCard = M.rules.peek ? s.deck[s.deck.length - 1] : null;
  if (!nextCard) { if (pk) pk.remove(); }
  else if (!pk || pk.dataset.id !== String(nextCard.id)) {
    if (pk) pk.remove();
    pk = cardEl(nextCard); pk.classList.add('peek'); pk.removeAttribute('aria-label');
    pk.style.setProperty('--cw', (dp0.clientWidth || 96) + 'px');
    dp0.appendChild(pk);
    dp0.setAttribute('aria-label', `Draw a card. Next card: ${cardLabel(nextCard)}`);
  }
  const dp = $('drawPile');
  dp.disabled = !(mine && s.phase === 'play');
  const mustDraw = mine && s.phase === 'play' && !legal.length;
  dp.classList.toggle('go', mustDraw);
  $('drawSpot').classList.toggle('cue', mustDraw);   // nothing fits: point at the pile (owner)
  $('aDraw').classList.toggle('cue', mustDraw);
  const disc = $('discard');
  const topId = topCard(s).id;
  const wasTop = disc.dataset.top;
  disc.innerHTML = '';
  const flying = calm() ? new Set() : new Set(flights.filter((f) => f.kind === 'play').flatMap((f) => f.ids));
  const shown = s.discard.slice(-3);
  shown.forEach((c, i) => {
    const el = cardEl(c);
    const rot = ((c.id * 37) % 17) - 8;
    el.style.setProperty('--rot', rot + 'deg');
    el.style.transform = `rotate(${rot}deg)`;
    el.removeAttribute('aria-label');
    if (i === shown.length - 1) {
      el.classList.add('top');
      if (isWild(c)) { el.classList.add('ring'); el.style.setProperty('--ringc', `var(--${s.colour})`); }
      if (String(topId) !== wasTop && !flying.has(c.id)) el.classList.add('land');
    }
    if (flying.has(c.id)) el.classList.add('await');
    disc.appendChild(el);
  });
  disc.dataset.top = topId;
  const t = topCard(s);
  disc.setAttribute('aria-label', `Pile: ${cardLabel(t)}${isWild(t) ? ', colour ' + SUIT_INFO[s.colour].name : ''}`);
  $('matchHint').innerHTML = `${shapeDot(s.colour)}Match ${SUIT_INFO[s.colour].name.toLowerCase()}${isWild(t) ? '' : ' or ' + valueName(t)}`;

  // your area and the turn line
  $('mine').classList.toggle('turn', mine);
  const head = $('stHead'), hint = $('stLine');
  head.className = 'turnpill' + (mine ? ' me' : '');
  let tip = '';
  if (s.phase === 'over') {
    head.textContent = s.winner === ME ? 'You win the round' : `${M.players[s.winner].name} wins the round`;
  } else if (mine) {
    head.textContent = s.phase === 'drawn' ? 'Your turn: play it or keep it' : s.pending ? `Your turn: stack or draw ${s.pending}` : 'Your turn';
    if (s.phase === 'drawn') tip = 'Play the card you drew, or Keep';
    else if (s.pending) tip = '';
    else if (sel.length) tip = 'Tap again or press Play';
    else if (legal.length && s.hands[ME].length === 2 && !s.called[ME]) tip = 'Tap Last card! before you play';
    else if (legal.length) tip = 'Tap a card to pick it';
    else tip = 'Nothing fits: draw a card';
  } else {
    const q = s.turn;
    head.innerHTML = `<span class="d" style="background:${AV[(q - 1) % AV.length]}">${M.players[q].name[0]}</span>${M.players[q].name} is playing`;
    let k = 0, x = q;
    while (x !== ME && k < s.n) { x = nextPlayer(s, x); k++; }
    tip = k === 1 ? 'You’re next' : `You play in ${k} turns`;
  }
  hint.textContent = tip;

  // the move feed
  $('feed').innerHTML = FEED.map((f) => {
    const dot = f.p === ME ? '<span class="d me">Y</span>' : `<span class="d" style="background:${AV[(f.p - 1) % AV.length]}">${M.players[f.p].name[0]}</span>`;
    return `<li class="${f.hit ? 'hit' : ''}">${dot}<span>${f.text}</span></li>`;
  }).join('');

  INCOMING = new Set(flights.filter((f) => f.kind === 'draw' && f.p === ME).flatMap((f) => f.ids || []));
  drawHand(s, mine, legal);

  // buttons
  const aDraw = $('aDraw'), aCall = $('aCall'), aPlay = $('aPlay');
  aDraw.textContent = s.phase === 'drawn' && mine ? 'Keep' : s.pending && mine ? `Draw ${s.pending}` : 'Draw';
  aDraw.disabled = !mine;
  const h = s.hands[ME].length;
  const canCall = (h <= 2 && !s.called[ME] && (mine ? legal.length > 0 || h === 1 : h === 1)) || (s.unsafe && s.unsafe.p === ME);
  aCall.disabled = !canCall;
  aCall.classList.toggle('live', !!canCall);
  aCall.textContent = s.called[ME] && h <= 2 ? 'Called' : 'Last card!';
  aPlay.disabled = !(mine && sel.length);
  if (sel.length === 2) aPlay.textContent = 'Play Echo';
  else if (sel.length === 1) { const c = cardById(s, ME, sel[0]); aPlay.textContent = c ? `Play ${isWild(c) ? CARD_NAME[c.v] : valueName(c)}` : 'Play'; }
  else aPlay.textContent = 'Play';
}

const ORDER = { block: 10, flip: 11, plus2: 12, shift: 20, plus4: 21 };
function sortHand(hand) {
  if (!S.sort) return hand;
  const k = (c) => (isWild(c) ? 99 : SUITS.indexOf(c.s)) * 100 + (isNumber(c) ? Number(c.v) : ORDER[c.v]);
  return [...hand].sort((a, b) => k(a) - k(b));
}

// Your hand is keyed by card id: existing cards slide to their new place (a transform transition), new ones are added,
// played ones removed. Rebuilding it on every tap made cards jump and lost the lift animation.
const HAND = new Map();
function resetHand() { HAND.clear(); $('hand').innerHTML = ''; }
function drawHand(s, mine, legal) {
  const box = $('hand');
  const hand = sortHand(s.hands[ME]);
  const cw = parseFloat(getComputedStyle(box).getPropertyValue('--cw')) || 62;
  const W = box.clientWidth || 340;
  const k = hand.length;
  const step = k > 1 ? Math.min(cw + 6, (W - cw) / (k - 1)) : 0;
  const x0 = (W - (cw + step * (k - 1))) / 2;
  const partner = sel.length === 1 ? new Set(hand.filter((c) => isEcho(s, ME, [sel[0], c.id], M.rules)).map((c) => c.id)) : new Set();
  const keep = new Set(hand.map((c) => c.id));
  for (const [id, el] of HAND) if (!keep.has(id)) { el.remove(); HAND.delete(id); }
  hand.forEach((c, i) => {
    let b = HAND.get(c.id);
    const isNew = !b;
    if (isNew) {
      b = cardEl(c, 'button');
      b.addEventListener('click', () => tapCard(c.id));
      HAND.set(c.id, b);
      box.appendChild(b);
    }
    const at = sel.indexOf(c.id);
    b.style.setProperty('--x', `${x0 + i * step}px`);
    b.style.setProperty('--y', at === 0 ? '-24px' : at === 1 ? '-14px' : '0px');
    b.style.zIndex = at === 1 ? 60 : i + 1;
    const playable = legal.includes(c) || partner.has(c.id) || sel.includes(c.id);
    b.classList.toggle('off', mine && !playable);
    b.classList.toggle('sel', at === 0);
    b.classList.toggle('sel2', at === 1);
    b.classList.toggle('fresh', fresh.has(c.id));
    setBadge(b, 'ord', at === 1 ? '2' : '');
    setBadge(b, 'nw', fresh.has(c.id) ? 'New' : '');
    b.setAttribute('aria-pressed', at >= 0 ? 'true' : 'false');
    b.setAttribute('aria-label', cardLabel(c) + (mine && !playable ? ', doesn’t match' : '') + (fresh.has(c.id) ? ', new' : ''));
    if (isNew) {
      if (INCOMING.has(c.id) && !calm()) b.classList.add('incoming');
      else if (prevHandIds.size) { b.classList.add('new'); setTimeout(() => b.classList.remove('new'), 400); }
    }
  });
  prevHandIds = keep;
}
function setBadge(el, cls, text) {
  let x = el.querySelector('.' + cls);
  if (!text) { if (x) x.remove(); return; }
  if (!x) { x = document.createElement('span'); x.className = cls; x.setAttribute('aria-hidden', 'true'); el.appendChild(x); }
  x.textContent = text;
}

// ---------- panels ----------
function openPanel(title, html, buttons) {
  $('panelTitle').textContent = title;
  $('panelBody').innerHTML = html;
  const bb = $('panelBtns');
  bb.innerHTML = '';
  for (const [label, cls, fn] of buttons) {
    const b = document.createElement('button');
    b.className = 'btn ' + cls; b.textContent = label;
    b.addEventListener('click', fn);
    bb.appendChild(b);
  }
  $('panel').hidden = false;
  const f = bb.querySelector('button'); if (f) f.focus();
}
function closePanel() { $('panel').hidden = true; }

function scoreTable(showLeft) {
  const s = M.round;
  const last = M.history[M.history.length - 1];
  const rows = M.players.map((p, i) => {
    const left = showLeft && last ? `<td>${last.cards[i]}</td><td>${i === last.winner ? '+' + last.pts : last.left[i]}</td>` : '';
    return `<tr class="${i === ME ? 'me' : ''} ${showLeft && last && i === last.winner ? 'win' : ''}"><td>${p.name}</td>${left}<td>${p.score}</td></tr>`;
  }).join('');
  const head = showLeft ? '<th>Player</th><th>Cards left</th><th>Points</th><th>Total</th>' : '<th>Player</th><th>Total</th>';
  return `<table class="tbl"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table><p class="dim" style="margin:10px 0 0;color:var(--mute);font-size:13px">First to ${M.rules.target} wins. ${s ? 'Round ' + M.roundNo + '.' : ''}</p>`;
}

function roundOver(restored) {
  clearBanner();
  const s = M.round;
  const last = M.history[M.history.length - 1];
  if (!restored) {
    ST.rounds++;
    if (last.winner === ME) { ST.roundWins++; ST.bestRound = Math.max(ST.bestRound, last.pts); }
    if (M.over) { ST.matches++; if (M.winner === ME) ST.wins++; }
    saveStats(ST);
    (s.winner === ME ? sfx.win : sfx.lose)();
  }
  const mode = modeOf(), md = MODES[mode], meta = M.meta;
  const again = ['Play again', 'primary', () => { closePanel(); newMatch(mode); }];
  const toModes = ['Modes', '', () => { closePanel(); M = null; show('menu'); }];
  const wins = (p) => M.history.filter((h) => h.winner === p).length;

  if (mode === 'survival') {
    const losers = mostCards(s);
    if (!restored) {
      meta.survived++;
      if (losers.includes(ME)) meta.lives--;
      if (meta.lives <= 0) { ST.survivalBest = Math.max(ST.survivalBest, meta.survived - 1); recordMode(false); }
      persist();
    }
    const lost = losers.includes(ME);
    if (meta.lives <= 0) {
      clearMatch();
      openPanel('Survival over', `<p class="big-msg">${meta.survived - 1} round${meta.survived - 1 === 1 ? '' : 's'}</p><p>You finished round ${meta.survived} holding the most cards and lost your last life. Best: ${ST.survivalBest}</p>${scoreTable(true)}`, [again, toModes]);
    } else {
      openPanel(s.winner === ME ? 'You win the round' : `${M.players[s.winner].name} wins the round`,
        `<p class="big-msg">${lost ? 'Life lost' : 'Safe'}</p><p>${lost ? 'You finished with the most cards.' : 'Someone else finished with more cards.'} Lives left: ${meta.lives} of 3 · rounds survived: ${meta.survived - (lost ? 1 : 0)}</p>${scoreTable(true)}`,
        [['Next round', 'primary', () => nextRound()], ['Menu', '', () => { closePanel(); clearTimers(); show('menu'); }]]);
    }
    return;
  }

  if (M.over && mode !== 'classic' && mode !== 'chaos' && mode !== 'tactical') {
    clearMatch();
    const won = M.winner === ME;
    if (!restored && !meta.done) { meta.done = true; recordMode(won && (mode !== 'tournament' || meta.stage === 2)); }
    let title = won ? 'You win' : `${M.players[M.winner].name} wins`, line = '', btns = [again, toModes];
    if (mode === 'duel') line = `${wins(ME)}–${wins(1)} in rounds`;
    else if (mode === 'quick' || mode === 'elimination') line = won ? 'First to empty your hand' + (s.out.size ? ' or last one standing' : '') : `You finished with ${s.hands[ME].length} card${s.hands[ME].length === 1 ? '' : 's'}`;
    else if (mode === 'daily') {
      const order = M.players.map((p, i) => i).sort((a, b) => (a === s.winner ? -1 : b === s.winner ? 1 : s.hands[a].length - s.hands[b].length));
      const place = order.indexOf(ME) + 1;
      if (!restored && !ST.daily[meta.day]) { ST.daily[meta.day] = { won, place, turns: s.turnNo }; saveStats(ST); }
      const first = ST.daily[meta.day];
      title = won ? 'Daily won' : 'Daily done';
      line = `${won ? 'You won' : 'You placed ' + place + ' of ' + M.players.length} in ${s.turnNo} turns.${first && (first.turns !== s.turnNo || first.won !== won) ? ' Your first try today counts.' : ''} New deal tomorrow.`;
      btns = [['Share result', 'primary', () => shareDaily()], toModes];
    } else if (mode === 'tournament') {
      if (won && meta.stage < 2) {
        title = `Stage ${meta.stage + 1} cleared`;
        line = `Next: ${MODES.tournament.stages[meta.stage + 1].length} ${MODES.tournament.stages[meta.stage + 1][0]} bot${meta.stage + 1 ? 's' : ''}`;
        btns = [[`Start stage ${meta.stage + 2}`, 'primary', () => { closePanel(); newMatch('tournament', { stage: meta.stage + 1 }); }], toModes];
      } else if (won) {
        title = 'Tournament champion';
        if (!restored) { ST.titles++; saveStats(ST); }
        line = `All three stages cleared. Titles: ${ST.titles}`;
      } else { title = `Out at stage ${meta.stage + 1}`; line = `${M.players[M.winner].name} won two rounds first`; }
    }
    openPanel(title, `<p class="big-msg">${title}</p><p>${line}</p>${scoreTable(true)}`, btns);
    return;
  }

  if (M.over) {
    clearMatch();
    const won = M.winner === ME;
    if (!restored && !meta.done) { meta.done = true; recordMode(won); }
    openPanel(won ? 'Match won' : 'Match over',
      `<p class="big-msg">${won ? 'You win the match' : M.players[M.winner].name + ' wins'}</p><p>${M.players[M.winner].score} points after ${M.roundNo} rounds</p>${scoreTable(true)}`,
      [again, toModes]);
  } else {
    openPanel(s.winner === ME ? 'You win the round' : `${M.players[s.winner].name} wins the round`,
      `<p class="big-msg">+${last.pts}</p><p>${s.winner === ME ? 'Points from the cards left in other hands' : 'Points to ' + M.players[s.winner].name}</p>${scoreTable(true)}`,
      [['Next round', 'primary', () => nextRound()], ['Menu', '', () => { closePanel(); clearTimers(); show('menu'); }]]);
  }
}

$('gScores').addEventListener('click', () => openPanel('Scores', scoreTable(false), [['Close', 'primary', closePanel]]));
$('gMenu').addEventListener('click', () => {
  clearTimers();
  openPanel('Paused', '', [
    ['Resume', 'primary', () => { closePanel(); unsafeKey = null; schedule(); }],
    ['How to play', '', () => { closePanel(); openPage('how', 'game'); }],
    ['Settings', '', () => { closePanel(); openPage('settings', 'game'); }],
    ['Quit to menu', 'ghost', () => { closePanel(); show('menu'); }],
  ]);
});
$('aDraw').addEventListener('click', doDraw);
$('drawPile').addEventListener('click', doDraw);
$('aCall').addEventListener('click', doCall);
$('aPlay').addEventListener('click', () => { sfx.unlock(); playSel(); });
addEventListener('resize', () => { if (M && $('game').classList.contains('on')) render(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!$('pick').hidden) $('pick').hidden = true; }
});

// ---------- menu, settings, records, how to ----------
const MODE_ICON = {
  classic: '<rect x="4" y="6" width="10" height="14" rx="2"/><path d="M10 6V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-4"/>',
  duel: '<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><path d="M3 19c0-3 2.2-5 5-5s5 2 5 5M11 19c0-3 2.2-5 5-5s5 2 5 5"/>',
  quick: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  tournament: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8"/>',
  chaos: '<path d="M4 7h3c5 0 5 10 10 10h3M4 17h3c2 0 3-1.5 4-3M20 7h-3c-2 0-3 1.5-4 3M17 4l3 3-3 3M17 14l3 3-3 3"/>',
  elimination: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
  survival: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  daily: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  tactical: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
};
// Each mode has its own colour on the menu (owner: more colourful tiles), spread around the colour wheel.
const MODE_HUE = { survival: '#F0624D', elimination: '#FF8F3F', tournament: '#F2B233', quick: '#8FD14F', tactical: '#1FB8A0',
  duel: '#3BA7E0', chaos: '#9B7BF5', classic: '#EE7BC0', daily: '#EE7BC0' };
const LEVEL_NAME = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const icon = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${MODE_ICON[id]}</svg>`;
function modeNote(id) {
  const r = ST.modes[id];
  if (id === 'survival' && ST.survivalBest) return `Best run ${ST.survivalBest} rounds`;
  if (id === 'tournament' && ST.titles) return `${ST.titles} title${ST.titles > 1 ? 's' : ''}`;
  return r ? `Won ${r.won} of ${r.played}` : '';
}
// One tap starts a mode, so ask before replacing a match in progress.
function startMode(id) {
  sfx.unlock();
  const sv = loadMatch();
  if (!sv) { newMatch(id); return; }
  const was = (MODES[sv.meta?.mode] || MODES.classic).name;
  openPanel(`Start ${MODES[id].name}?`, `<p class="pnote">Your ${was} match (round ${sv.roundNo}) will end.</p>`,
    [[`Start ${MODES[id].name}`, 'primary', () => { closePanel(); newMatch(id); }], [`Continue ${was}`, '', () => { closePanel(); if (!resume()) drawMenu(); }]]);
}

// The main menu is the mode picker: Continue (if saved), today's challenge, then every other mode one tap away.
function drawMenu() {
  const sv = loadMatch();
  $('menuLine').innerHTML = ST.matches ? `Matches won <b>${ST.wins}</b> of <b>${ST.matches}</b>` : 'Match the colour, the shape or the number';
  const res = $('mResume');
  res.hidden = !sv;
  if (sv) {
    const md = MODES[sv.meta?.mode] || MODES.classic;
    res.style.setProperty('--h', MODE_HUE[sv.meta?.mode] || MODE_HUE.classic);
    res.innerHTML = `<span class="ic">${icon(sv.meta?.mode || 'classic')}</span><span class="rt"><b>Continue</b><small>${md.name} · round ${sv.roundNo}</small></span><span class="go" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></span>`;
  }
  const d = ST.daily[dayKey()];
  const when = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
  $('mDaily').classList.toggle('done', !!d);
  $('mDaily').innerHTML = `<span class="dh"><span class="ic">${icon('daily')}</span><span class="dt"><small>${when}</small><b>Daily Challenge</b></span></span>
    <span class="dd">${MODES.daily.short}. One round, one result to share.</span>
    <span class="df"><span>${d ? `Today: ${d.won ? 'you won' : 'placed ' + d.place} in ${d.turns} turns` : 'Today’s deal is ready'}</span><span class="pill">${d ? 'Play again' : 'Play'}</span></span>`;
  const grid = $('modeGrid');
  grid.innerHTML = '';
  for (const id of MODE_ORDER) {
    if (id === 'daily') continue;
    const md = MODES[id];
    const sub = id === 'classic' ? `${S.opponents} bot${S.opponents > 1 ? 's' : ''} · ${LEVEL_NAME[S.level]} · to ${S.target}` : md.short;
    const note = modeNote(id);
    const b = document.createElement('button');
    b.className = 'mtile' + (id === 'classic' ? ' lead' : '');
    b.dataset.mode = id;
    b.style.setProperty('--h', MODE_HUE[id]);
    b.setAttribute('aria-label', `${md.name}: ${md.desc}`);
    b.innerHTML = `<span class="ic">${icon(id)}</span><b>${md.name}</b><span class="ms">${sub}</span><span class="mf"><span>${md.mins.replace(' a round', '')}</span>${note ? `<em>${note}</em>` : ''}</span>`;
    b.addEventListener('click', () => startMode(id));
    grid.appendChild(b);
  }
}
$('mDaily').addEventListener('click', () => startMode('daily'));
$('mResume').addEventListener('click', () => { sfx.unlock(); if (!resume()) { toast('Couldn’t restore that match'); drawMenu(); } });
$('mHow').addEventListener('click', () => openPage('how', 'menu'));
$('mRecords').addEventListener('click', () => openPage('records', 'menu'));
$('mSettings').addEventListener('click', () => openPage('settings', 'menu'));

const SETS = [
  ['opponents', 'Opponents', 'Classic mode', [[1, '1'], [2, '2'], [3, '3']]],
  ['level', 'Difficulty', 'How sharp the bots are, including catching you', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]],
  ['target', 'Match length', 'Classic: points to win', [[200, '200'], [500, '500']]],
  ['echo', 'Echo', 'Play two same-number cards in one turn', [[true, 'On'], [false, 'Off']]],
  ['stack', 'Stacking', 'Pass +2 and +4 on by stacking', [[false, 'Off'], [true, 'On']]],
  ['pace', 'Bot speed', '', [['relaxed', 'Relaxed'], ['normal', 'Normal'], ['fast', 'Fast']]],
  ['sort', 'Sort my hand', 'By colour, then number', [[true, 'On'], [false, 'Off']]],
  ['sound', 'Sound', '', [[true, 'On'], [false, 'Off']]],
  ['theme', 'Appearance', '', [['dark', 'Dark'], ['light', 'Light'], ['auto', 'Auto']]],
];
function drawSettings() {
  const box = $('setBody');
  box.innerHTML = '';
  for (const [key, label, hint, opts] of SETS) {
    const row = document.createElement('div');
    row.className = 'srow';
    row.innerHTML = `<div class="lbl">${label}${hint ? `<small>${hint}</small>` : ''}</div>`;
    const seg = document.createElement('div');
    seg.className = 'seg'; seg.style.setProperty('--k', opts.length);
    seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
    for (const [v, t] of opts) {
      const b = document.createElement('button');
      b.textContent = t; b.setAttribute('aria-pressed', S[key] === v ? 'true' : 'false');
      b.addEventListener('click', () => { S[key] = v; saveSettings(S); applySettings(); drawSettings(); });
      seg.appendChild(b);
    }
    row.appendChild(seg);
    box.appendChild(row);
  }
  const note = document.createElement('p');
  note.textContent = 'Opponents and match length apply to Classic. Difficulty applies to every mode except Tournament and the Daily Challenge. Changes take effect in your next game.';
  box.appendChild(note);
}
function applySettings() {
  setSound(S.sound);
  const l = S.theme === 'light' || (S.theme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = l ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]').content = l ? '#F4F5F7' : '#0A0C0E';
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', applySettings);

function drawRecords() {
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '–');
  const tiles = [
    ['Matches won', `${ST.wins} / ${ST.matches}`], ['Win rate', pct(ST.wins, ST.matches)],
    ['Rounds won', `${ST.roundWins} / ${ST.rounds}`], ['Best round', ST.bestRound ? ST.bestRound + ' pts' : '–'],
    ['Echoes played', ST.echoes], ['Bots caught', ST.catches], ['Times caught', ST.caught],
  ];
  if (ST.survivalBest) tiles.push(['Survival best', ST.survivalBest + ' rounds']);
  if (ST.titles) tiles.push(['Tournament titles', ST.titles]);
  const rows = MODE_ORDER.filter((id) => ST.modes[id]).map((id) => `<tr><td>${MODES[id].name}</td><td>${ST.modes[id].played}</td><td>${ST.modes[id].won}</td></tr>`).join('');
  $('recBody').innerHTML = `<div class="stats">${tiles.map(([k, v]) => `<div class="stat"><small>${k}</small><b>${v}</b></div>`).join('')}</div>` +
    (rows ? `<h2>By mode</h2><table class="tbl"><thead><tr><th>Mode</th><th>Played</th><th>Won</th></tr></thead><tbody>${rows}</tbody></table>` : '');
}

function drawHow() {
  const box = $('howCards');
  if (box.childElementCount) return;
  [{ id: 0, s: 'coral', v: '7' }, { id: 1, s: 'saffron', v: '7' }, { id: 2, s: 'teal', v: 'block' }, { id: 3, s: 'indigo', v: 'flip' },
    { id: 4, s: 'coral', v: 'plus2' }, { id: 5, s: 'wild', v: 'shift' }, { id: 6, s: 'wild', v: 'plus4' }].forEach((c) => box.appendChild(cardEl(c)));
}

function headerText(s) {
  const m = modeOf(), meta = M.meta || {};
  const w = (p) => M.history.filter((h) => h.winner === p).length;
  switch (m) {
    case 'duel': return `Duel · ${w(ME)}–${w(1)} · first to 2`;
    case 'quick': return 'Quick Play · one round';
    case 'tournament': return `Tournament · stage ${meta.stage + 1} of 3 · wins ${w(ME)}`;
    case 'chaos': return `Chaos · round ${M.roundNo} · to 200 · event in ${8 - (s.turnNo % 8)}`;
    case 'elimination': return `Elimination · knockout in ${Math.max(0, s.elimAt - s.turnNo)} turns`;
    case 'survival': return `Survival · lives ${meta.lives} of 3 · round ${M.roundNo}`;
    case 'daily': return `Daily · ${meta.day}`;
    case 'tactical': return `Tactical · round ${M.roundNo} · to 200`;
    default: return `Round ${M.roundNo} · to ${M.rules.target}`;
  }
}

function knockedOut(restored) {
  clearBanner();
  const s = M.round;
  clearTimers();
  const place = activePlayers(s).length + 1;
  if (!restored && !M.meta.done) { M.meta.done = true; recordMode(false); }
  clearMatch();
  openPanel('Knocked out', `<p class="big-msg">${place}${place === 2 ? 'nd' : place === 3 ? 'rd' : 'th'} place</p><p>You held the most cards when the knockout came round.</p>`,
    [['Play again', 'primary', () => { closePanel(); newMatch('elimination'); }], ['Modes', '', () => { closePanel(); M = null; show('menu'); }]]);
}

async function shareDaily() {
  const d = ST.daily[M.meta.day];
  const text = `BG27 Zero Daily ${M.meta.day}: ${d.won ? 'won' : 'placed ' + d.place + ' of 4'} in ${d.turns} turns`;
  try {
    if (navigator.share) await navigator.share({ text, url: location.origin + location.pathname });
    else { await navigator.clipboard.writeText(text + ' ' + location.origin + location.pathname); toast('Result copied'); }
  } catch (e) { /* cancelled */ }
}


applySettings();
drawMenu();
if (new URLSearchParams(location.search).has('debug')) window.ZERO = { get M() { return M; }, act, legalPlays, render, clearTimers };
