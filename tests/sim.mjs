// Headless tests: plays thousands of bot games and fails if a rule or balance check breaks.
// Usage: node tests/sim.mjs [matches]
import { createMatch, startRound, apply, legalPlays, checkInvariant, nextPlayer } from '../src/engine/game.js';
import { botTurn, botCatchPlan } from '../src/engine/bot.js';
import { BOT_NAMES } from '../src/engine/config.js';
import { MODES } from '../src/engine/modes.js';
import { rng128, newSeed } from '../src/engine/rng.js';
import { buildDeck, shuffle, isWild, isNumber } from '../src/engine/cards.js';

const N = Number(process.argv[2]) || 400;
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails++; };

function playMatch(seed, levels, rules = {}, maxRounds = 0) {
  const m = createMatch({ seed, players: levels.map((l, i) => ({ name: BOT_NAMES[i], bot: true, level: l })), rules });
  const st = { rounds: 0, turns: 0, echoes: 0, catches: 0, illegal: 0, broken: 0, stuck: 0, outActs: 0, outs: 0, chaos: 0 };
  while (!m.over && m.roundNo < 60) {
    const s = startRound(m);
    st.rounds++;
    let steps = 0;
    while (s.phase !== 'over') {
      if (++steps > 4000) { st.stuck++; break; }
      const p = s.turn;
      if (s.out.has(p)) st.outActs++;
      const a = botTurn(m, p);
      if (a.type === 'play') {
        const legal = legalPlays(s, p, m.rules).some((o) => o.cards.join() === a.cards.join());
        if (!legal) st.illegal++;
        if (a.cards.length === 2) st.echoes++;
      }
      const res = apply(m, a);
      if (!res.ok) { st.illegal++; apply(m, { type: s.phase === 'drawn' ? 'pass' : 'draw', p }); }
      if (a.type !== 'draw' || s.phase !== 'drawn') st.turns++;
      if (s.unsafe && s.phase !== 'over') {
        let best = null;
        for (let q = 0; q < s.n; q++) { const d = botCatchPlan(m, q); if (d != null && (!best || d < best.d)) best = { q, d }; }
        if (best && apply(m, { type: 'catch', p: best.q, target: s.unsafe.p }).ok) st.catches++;
      }
      if (!checkInvariant(s)) st.broken++;
    }
    st.outs += s.out.size;
    st.chaos += s.events.filter((e) => e.t === 'chaos').length;
    if (maxRounds && m.roundNo >= maxRounds) break;
  }
  return { m, st };
}

function batch(levels, rules, n = N, seed0 = 1000) {
  const wins = Array(levels.length).fill(0), roundWins = Array(levels.length).fill(0);
  const tot = { rounds: 0, turns: 0, echoes: 0, catches: 0, illegal: 0, broken: 0, stuck: 0, unfinished: 0, outActs: 0, outs: 0, chaos: 0 };
  for (let i = 0; i < n; i++) {
    const { m, st } = playMatch(seed0 + i, levels, rules);
    for (const k of Object.keys(st)) tot[k] += st[k];
    if (m.over) wins[m.winner]++; else tot.unfinished++;
    for (const h of m.history) roundWins[h.winner]++;
  }
  return { wins, roundWins, tot };
}

const t0 = Date.now();
const all = batch(['normal', 'normal', 'normal', 'normal'], {});
const tr = all.tot;
console.log(`\n${N} matches, 4 normal bots: ${tr.rounds} rounds, ${(tr.turns / tr.rounds).toFixed(1)} turns a round, ` +
  `${(tr.rounds / N).toFixed(1)} rounds a match, ${(tr.echoes / tr.rounds).toFixed(2)} Echoes and ${(tr.catches / tr.rounds).toFixed(2)} catches a round`);
check(tr.illegal === 0, `no illegal plays (${tr.illegal})`);
check(tr.broken === 0, `112 cards in play after every action (${tr.broken} breaks)`);
check(tr.stuck === 0 && tr.unfinished === 0, `every round and match finishes (${tr.stuck} stuck, ${tr.unfinished} unfinished)`);
const tpr = tr.turns / tr.rounds;
check(tpr > 20 && tpr < 90, `rounds last 20-90 turns (${tpr.toFixed(1)})`);
const rw = all.roundWins.map((w) => w / tr.rounds);
check(rw.every((x) => x > 0.19 && x < 0.31), `no seat advantage: round wins by seat ${rw.map((x) => (x * 100).toFixed(1) + '%').join(' ')}`);
check(tr.echoes > 0, 'Echo gets played');

const hard = batch(['hard', 'easy', 'easy', 'easy'], {}, N, 5000);
const hw = hard.wins[0] / N;
check(hw > 0.35, `a hard bot beats three easy bots more than 35% of matches (${(hw * 100).toFixed(1)}%)`);
const norm = batch(['normal', 'easy', 'easy', 'easy'], {}, N, 7000);
const nw = norm.wins[0] / N;
check(nw > 0.3, `a normal bot beats three easy bots more than 30% of matches (${(nw * 100).toFixed(1)}%)`);

const stack = batch(['normal', 'normal', 'normal'], { stack: true, echo: false, target: 200 }, Math.ceil(N / 2), 9000);
check(stack.tot.illegal + stack.tot.broken + stack.tot.stuck + stack.tot.unfinished === 0, 'stacking rule, no Echo, 3 players, to 200: clean');
const two = batch(['hard', 'normal'], { target: 200 }, Math.ceil(N / 2), 11000);
check(two.tot.illegal + two.tot.broken + two.tot.stuck + two.tot.unfinished === 0, `2 players: clean (hard wins ${(two.wins[0] / Math.ceil(N / 2) * 100).toFixed(1)}%)`);

const a = playMatch(42, ['normal', 'hard', 'easy', 'normal']).m.history, b = playMatch(42, ['normal', 'hard', 'easy', 'normal']).m.history;
check(JSON.stringify(a) === JSON.stringify(b), 'the same seed replays the same match');

// Game modes
const S = { opponents: 3, level: 'normal', target: 500, echo: true, stack: false };
for (const [id, md] of Object.entries(MODES)) {
  const levels = ['normal', ...(id === 'tournament' ? md.bots(S, 2) : md.bots(S))];
  const rules = md.rules(S);
  const n = Math.ceil(N / 4);
  const t = { rounds: 0, turns: 0, bad: 0, outs: 0, chaos: 0, over: 0 };
  for (let i = 0; i < n; i++) {
    const { m, st } = playMatch(20000 + i, levels, rules, id === 'survival' ? 8 : 0);
    t.rounds += st.rounds; t.turns += st.turns; t.outs += st.outs; t.chaos += st.chaos;
    t.bad += st.illegal + st.broken + st.stuck + st.outActs;
    if (m.over || id === 'survival') t.over++;
  }
  const extra = id === 'elimination' ? `, ${(t.outs / t.rounds).toFixed(2)} knocked out a round` : id === 'chaos' ? `, ${(t.chaos / t.rounds).toFixed(1)} chaos events a round` : '';
  check(t.bad === 0 && t.over === n, `${md.name}: ${n} matches clean, ${(t.rounds / n).toFixed(1)} rounds, ${(t.turns / t.rounds).toFixed(1)} turns a round${extra}`);
}
const q = playMatch(77, ['normal', 'normal', 'normal', 'normal'], MODES.quick.rules(S)).m;
check(q.roundNo === 1 && q.over, 'Quick Play is one round');
const el = batch(['normal', 'normal', 'normal', 'normal'], MODES.elimination.rules(S), Math.ceil(N / 4), 30000);
check(el.tot.outs > 0, 'Elimination knocks players out');

// Shuffle fairness: every card equally likely in every position, no colour clumping, real deals look like chance.
{
  const D = 112, T = 60000, cnt = Array.from({ length: D }, () => new Float64Array(D));
  const base = Array.from({ length: D }, (_, i) => i);
  for (let t = 0; t < T; t++) { const a = shuffle(base.slice(), rng128('fair', t)); for (let pos = 0; pos < D; pos++) cnt[a[pos]][pos]++; }
  const e = T / D; let chi = 0;
  for (const row of cnt) for (const o of row) chi += (o - e) ** 2 / e;
  const df = (D - 1) * (D - 1), z = (chi - df) / Math.sqrt(2 * df);
  check(Math.abs(z) < 4, `shuffle: each card equally likely in each position (chi-square z = ${z.toFixed(2)})`);

  const seeds = new Set(Array.from({ length: 20000 }, () => newSeed()));
  check(seeds.size === 20000, 'new match seeds are unique (20,000 drawn, 128-bit)');

  const R = 20000; let wilds = 0, same = 0, pairs = 0; const startSuit = {}, firstCard = new Map();
  for (let i = 0; i < R; i++) {
    const m = createMatch({ seed: newSeed(), players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] });
    const st = startRound(m);
    wilds += st.hands[0].filter(isWild).length;
    startSuit[st.discard[0].s] = (startSuit[st.discard[0].s] || 0) + 1;
    const k = st.hands[0].map((c) => c.id).sort().join();
    firstCard.set(k, (firstCard.get(k) || 0) + 1);
    const deck = shuffle(buildDeck(), rng128(newSeed(), 'adj'));
    for (let j = 1; j < deck.length; j++) { if (!isWild(deck[j]) && deck[j].s === deck[j - 1].s) same++; pairs++; }
  }
  const expW = 7 * 8 / 112;
  check(Math.abs(wilds / R - expW) < 0.03, `opening hand: ${(wilds / R).toFixed(3)} wilds on average (chance: ${expW.toFixed(3)})`);
  const sv = Object.values(startSuit), se = R / 4, sChi = sv.reduce((a, o) => a + (o - se) ** 2 / se, 0);
  check(sv.length === 4 && sChi < 16.3, `first card on the pile: each colour about 25% (${sv.map((v) => (100 * v / R).toFixed(1) + '%').join(', ')})`);
  const expSame = 4 * 26 * 25 / (112 * 111);
  check(Math.abs(same / pairs - expSame) < 0.006, `no colour clumping: next card same colour ${(100 * same / pairs).toFixed(1)}% (chance: ${(100 * expSame).toFixed(1)}%)`);
  check(Math.max(...firstCard.values()) === 1, `no opening hand repeated across ${R.toLocaleString()} deals`);
}

// Bots can't see hidden cards: scramble every other hand and the deck (same counts) and the bot's choice must not change.
{
  let checked = 0, changed = 0;
  for (let g = 0; g < 120; g++) {
    const m = createMatch({ seed: `hidden-${g}`, players: ['hard', 'hard', 'normal', 'easy'].map((l, i) => ({ name: BOT_NAMES[i], bot: true, level: l })), rules: { peek: g % 3 === 0 } });
    const s = startRound(m);
    for (let step = 0; step < 300 && s.phase !== 'over'; step++) {
      const p = s.turn;
      const real = JSON.stringify(botTurn(m, p));
      const keep = { hands: s.hands.map((h) => h.slice()), deck: s.deck.slice() };
      const peekCard = m.rules.peek ? s.deck[s.deck.length - 1] : null;
      const pool = [...s.hands.flatMap((h, q) => (q === p ? [] : h)), ...s.deck.filter((c) => c !== peekCard)];
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      let k = 0;
      s.hands.forEach((h, q) => { if (q !== p) for (let i = 0; i < h.length; i++) h[i] = pool[k++]; });
      for (let i = 0; i < s.deck.length; i++) if (s.deck[i] !== peekCard) s.deck[i] = pool[k++];
      if (JSON.stringify(botTurn(m, p)) !== real) changed++;
      checked++;
      s.hands = keep.hands; s.deck = keep.deck;
      const res = apply(m, JSON.parse(real));
      if (!res.ok) apply(m, { type: s.phase === 'drawn' ? 'pass' : 'draw', p });
    }
  }
  check(changed === 0, `bots never see hidden cards: ${checked - changed} of ${checked} decisions unchanged when other hands and the deck were scrambled`);

  const starts = [0, 0, 0, 0];
  for (let i = 0; i < 8000; i++) { const m = createMatch({ seed: newSeed(), players: [0, 1, 2, 3].map((q) => ({ name: 'P' + q })) }); starts[startRound(m).turn]++; }
  check(starts.every((x) => Math.abs(x / 8000 - 0.25) < 0.025), `first round: who starts is random (${starts.map((x) => (x / 80).toFixed(1) + '%').join(', ')})`);
}

console.log(`\n${fails ? fails + ' FAILED' : 'All passed'} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(fails ? 1 : 0);
