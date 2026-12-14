// Screens, input and animation. The UI never decides a rule: every move goes through the engine's apply().
import { createMatch, startRound, apply, legalSingles, legalPlays, isEcho, topCard, nextPlayer, cardById, checkInvariant } from '../engine/game.js';
import { botTurn, botCatchPlan } from '../engine/bot.js';
import { SUITS, SUIT_INFO, CARD_NAME, BOT_NAMES, PACE } from '../engine/config.js';
import { isWild, isNumber, cardLabel } from '../engine/cards.js';
import { rng, hashSeed } from '../engine/rng.js';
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
let lastLine = '', prevHandIds = new Set();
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
function newMatch() {
  const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
  const r = rng(hashSeed(seed, 'names'));
  const names = [...BOT_NAMES].sort(() => r() - 0.5).slice(0, S.opponents);
  const players = [{ name: 'You' }, ...names.map((n) => ({ name: n, bot: true, level: S.level }))];
  M = createMatch({ seed, players, rules: { echo: S.echo, stack: S.stack, target: S.target } });
  nextRound();
  show('game');
}

function nextRound() {
  M.start = { scores: M.players.map((p) => p.score), history: JSON.parse(JSON.stringify(M.history)) };
  startRound(M);
  M.log = [];
  evAt = 0; sel = []; unsafeKey = null; lastLine = ''; prevHandIds = new Set();
  const s = M.round;
  lastLine = `${M.players[s.turn].name === 'You' ? 'You start' : M.players[s.turn].name + ' starts'}`;
  persist();
  closePanel();
  render();
  schedule();
}

function persist() {
  if (!M) return;
  saveMatch({ seed: M.seed, players: M.players.map((p) => ({ name: p.name, bot: p.bot, level: p.level })), rules: M.rules,
    roundNo: M.roundNo, start: M.start, log: M.log });
}

function resume() {
  const sv = loadMatch();
  if (!sv) return false;
  try {
    const m = createMatch({ seed: sv.seed, players: sv.players, rules: sv.rules });
    m.roundNo = sv.roundNo - 1;
    m.history = sv.start.history;
    sv.start.scores.forEach((x, i) => { m.players[i].score = x; });
    startRound(m);
    for (const a of sv.log) if (!apply(m, a).ok) throw new Error('replay');
    if (!checkInvariant(m.round)) throw new Error('cards');
    M = m; M.start = sv.start; M.log = sv.log;
    evAt = M.round.events.length; sel = []; unsafeKey = null; lastLine = 'Match resumed'; prevHandIds = new Set(M.round.hands[ME].map((c) => c.id));
    show('game'); render();
    if (M.round.phase === 'over') roundOver(true); else schedule();
    return true;
  } catch (e) { clearMatch(); return false; }
}

// ---------- doing things ----------
function act(a, live = true) {
  const s = M.round;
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
  if (s.phase === 'over') { clearTimers(); setTimeout(() => roundOver(false), 650); return true; }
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
    const pace = PACE[S.pace] || PACE.normal;
    botTimer = setTimeout(() => {
      if (M.round !== s || s.phase === 'over') return;
      act(botTurn(M, s.turn));
    }, Math.max(pace, hold + 150));
  }
}

// Turn engine events into sounds, seat bumps and one line of news.
function narrate() {
  const s = M.round;
  const nm = (p) => M.players[p].name;
  const lines = [];
  for (; evAt < s.events.length; evAt++) {
    const e = s.events[evAt];
    switch (e.t) {
      case 'play': {
        const cs = e.ids.map((id) => s.discard.find((c) => c.id === id));
        const c = cs[cs.length - 1];
        if (e.echo) lines.push(`${nm(e.p)} echoed two ${c.v}s`);
        else if (isWild(c)) lines.push(`${nm(e.p)} played ${CARD_NAME[c.v]}: ${SUIT_INFO[e.colour].name}`);
        else lines.push(`${nm(e.p)} played ${cardLabel(c)}`);
        (isNumber(c) ? sfx.play : sfx.action)();
        bump(e.p);
        break;
      }
      case 'draw':
        if (e.reason === 'draw') { lines.push(`${nm(e.p)} drew a card`); sfx.draw(); }
        else if (e.reason === 'caught') { /* told with the catch */ }
        else { lines.push(`${nm(e.p)} ${e.p === ME ? 'draw' : 'draws'} ${e.n}`); sfx.penalty(); }
        bump(e.p);
        break;
      case 'keep': lines.push(`${nm(e.p)} kept it`); break;
      case 'skip': lines.push(`${e.p === ME ? 'You miss your turn' : nm(e.p) + ' misses a turn'}`); break;
      case 'flip': lines.push(`Direction flipped`); break;
      case 'stack': lines.push(`${s.pending} to draw for ${nm(e.p)} unless they stack`); break;
      case 'call': lines.push(`${nm(e.p)}: Last card!`); sfx.call(); break;
      case 'unsafe': if (e.p !== ME) toast(`${nm(e.p)} forgot to call. Catch them!`, 2200); break;
      case 'catch':
        lines.push(`${nm(e.p)} caught ${e.target === ME ? 'you' : nm(e.target)}: +2`);
        toast(e.target === ME ? `${nm(e.p)} caught you! Draw 2` : e.p === ME ? `Caught ${nm(e.target)}! They draw 2` : `${nm(e.p)} caught ${nm(e.target)}`);
        sfx.penalty();
        break;
      case 'reshuffle': lines.push('Pile reshuffled'); break;
      default: break;
    }
  }
  if (lines.length) lastLine = lines.slice(-2).join(' · ');
}

function bump(p) {
  if (p === ME) return;
  const el = document.querySelector(`.seat[data-p="${p}"]`);
  if (el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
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
  $('gRound').textContent = `Round ${M.roundNo} · to ${M.rules.target}`;

  // seats: opponents in play order from your left
  const seats = $('seats');
  seats.style.setProperty('--n', n - 1);
  seats.innerHTML = '';
  for (let q = 1; q < n; q++) {
    const h = s.hands[q].length;
    const d = document.createElement('div');
    d.className = 'seat' + (s.turn === q && s.phase !== 'over' ? ' turn' : '');
    d.dataset.p = q;
    let tag = '';
    if (s.unsafe && s.unsafe.p === q) tag = `<button class="catch" data-catch="${q}">Catch!</button>`;
    else if (h === 1 && s.called[q]) tag = '<span class="tagp last">Last card!</span>';
    else if (s.turn === q && s.phase !== 'over') tag = '<span class="tagp think">Thinking</span>';
    d.innerHTML = `<div class="av" style="background:${AV[(q - 1) % AV.length]}" aria-hidden="true">${M.players[q].name[0]}</div>
      <div class="nm">${M.players[q].name}</div>
      <div class="ct"><span class="minib" aria-hidden="true"></span>${h} card${h === 1 ? '' : 's'}</div>
      <div class="sc">${M.players[q].score} pts</div>${tag}`;
    seats.appendChild(d);
  }
  seats.querySelectorAll('[data-catch]').forEach((b) => b.addEventListener('click', () => { sfx.unlock(); act({ type: 'catch', p: ME, target: Number(b.dataset.catch) }); }));

  const dl = $('dirLine');
  dl.classList.toggle('ccw', s.dir < 0);
  const nx = s.phase === 'over' ? '' : ` · next: ${M.players[nextPlayer(s)].name}`;
  dl.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>${s.dir > 0 ? 'Clockwise' : 'Anticlockwise'}${nx}`;

  // piles
  const mine = myTurn();
  const legal = mine ? legalSingles(s, ME) : [];
  $('deckLeft').textContent = `Draw · ${s.deck.length} left`;
  const dp = $('drawPile');
  dp.disabled = !(mine && s.phase === 'play');
  dp.classList.toggle('go', mine && s.phase === 'play' && !legal.length);
  const disc = $('discard');
  const topId = topCard(s).id;
  const wasTop = disc.dataset.top;
  disc.innerHTML = '';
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
      if (String(topId) !== wasTop) el.classList.add('land');
    }
    disc.appendChild(el);
  });
  disc.dataset.top = topId;
  const t = topCard(s);
  disc.setAttribute('aria-label', `Pile: ${cardLabel(t)}${isWild(t) ? ', colour ' + SUIT_INFO[s.colour].name : ''}`);
  $('matchHint').innerHTML = `${shapeDot(s.colour)}Match ${SUIT_INFO[s.colour].name.toLowerCase()}${isWild(t) ? '' : ' or ' + valueName(t)}`;

  // status
  let head;
  if (s.phase === 'over') head = s.winner === ME ? 'You win the round' : `${M.players[s.winner].name} wins the round`;
  else if (mine && s.phase === 'drawn') head = 'Play it or keep it';
  else if (mine && s.pending) head = `Stack or draw ${s.pending}`;
  else if (mine) head = 'Your turn';
  else head = `${M.players[s.turn].name}’s turn`;
  $('stHead').textContent = head;
  $('stLine').textContent = lastLine;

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

function drawHand(s, mine, legal) {
  const box = $('hand');
  box.innerHTML = '';
  const hand = sortHand(s.hands[ME]);
  const cw = parseFloat(getComputedStyle(box).getPropertyValue('--cw')) || 62;
  const W = box.clientWidth || 340;
  const k = hand.length;
  const step = k > 1 ? Math.min(cw + 6, (W - cw) / (k - 1)) : 0;
  const x0 = (W - (cw + step * (k - 1))) / 2;
  const partner = sel.length === 1 ? new Set(hand.filter((c) => isEcho(s, ME, [sel[0], c.id], M.rules)).map((c) => c.id)) : new Set();
  hand.forEach((c, i) => {
    const b = cardEl(c, 'button');
    b.style.left = `${x0 + i * step}px`;
    b.style.zIndex = i + 1;
    const playable = legal.includes(c) || partner.has(c.id) || sel.includes(c.id);
    if (mine && !playable) b.classList.add('off');
    const at = sel.indexOf(c.id);
    if (at === 0) b.classList.add('sel');
    if (at === 1) { b.classList.add('sel2'); b.insertAdjacentHTML('beforeend', '<span class="ord" aria-hidden="true">2</span>'); }
    b.setAttribute('aria-pressed', at >= 0 ? 'true' : 'false');
    if (mine && !playable) b.setAttribute('aria-label', cardLabel(c) + ', doesn’t match');
    if (!prevHandIds.has(c.id) && prevHandIds.size) b.classList.add('new');
    b.addEventListener('click', () => tapCard(c.id));
    box.appendChild(b);
  });
  prevHandIds = new Set(hand.map((c) => c.id));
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
  const s = M.round;
  const last = M.history[M.history.length - 1];
  if (!restored) {
    ST.rounds++;
    if (last.winner === ME) { ST.roundWins++; ST.bestRound = Math.max(ST.bestRound, last.pts); }
    if (M.over) { ST.matches++; if (M.winner === ME) ST.wins++; }
    saveStats(ST);
    (s.winner === ME ? sfx.win : sfx.lose)();
  }
  if (M.over) {
    clearMatch();
    const won = M.winner === ME;
    openPanel(won ? 'Match won' : 'Match over',
      `<p class="big-msg">${won ? 'You win the match' : M.players[M.winner].name + ' wins'}</p><p>${M.players[M.winner].score} points after ${M.roundNo} rounds</p>${scoreTable(true)}`,
      [['New match', 'primary', () => { closePanel(); newMatch(); }], ['Menu', '', () => { closePanel(); M = null; show('menu'); }]]);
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
function drawMenu() {
  const sv = loadMatch();
  $('mResume').hidden = !sv;
  $('mPlay').textContent = sv ? 'New match' : 'Play';
  $('menuLine').innerHTML = ST.matches ? `Matches won <b>${ST.wins}</b> of <b>${ST.matches}</b>` : 'Match the colour, the shape or the number';
}
$('mPlay').addEventListener('click', () => { sfx.unlock(); newMatch(); });
$('mResume').addEventListener('click', () => { sfx.unlock(); if (!resume()) { toast('Couldn’t restore that match'); drawMenu(); } });
$('mHow').addEventListener('click', () => openPage('how', 'menu'));
$('mRecords').addEventListener('click', () => openPage('records', 'menu'));
$('mSettings').addEventListener('click', () => openPage('settings', 'menu'));

const SETS = [
  ['opponents', 'Opponents', 'Applies to your next match', [[1, '1'], [2, '2'], [3, '3']]],
  ['level', 'Difficulty', 'How sharp the bots are, including catching you', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]],
  ['target', 'Match length', 'Points to win the match', [[200, '200'], [500, '500']]],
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
  note.textContent = 'Opponents, difficulty, match length, Echo and stacking take effect in your next match.';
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
  $('recBody').innerHTML = `<div class="stats">${tiles.map(([k, v]) => `<div class="stat"><small>${k}</small><b>${v}</b></div>`).join('')}</div>`;
}

function drawHow() {
  const box = $('howCards');
  if (box.childElementCount) return;
  [{ id: 0, s: 'coral', v: '7' }, { id: 1, s: 'saffron', v: '7' }, { id: 2, s: 'teal', v: 'block' }, { id: 3, s: 'indigo', v: 'flip' },
    { id: 4, s: 'coral', v: 'plus2' }, { id: 5, s: 'wild', v: 'shift' }, { id: 6, s: 'wild', v: 'plus4' }].forEach((c) => box.appendChild(cardEl(c)));
}

applySettings();
drawMenu();
if (new URLSearchParams(location.search).has('debug')) window.ZERO = { get M() { return M; }, act, legalPlays };
