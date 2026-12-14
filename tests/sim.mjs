// Headless tests: plays thousands of bot games and fails if a rule or balance check breaks.
// Usage: node tests/sim.mjs [matches]
import { createMatch, startRound, apply, legalPlays, checkInvariant } from '../src/engine/game.js';
import { botTurn, botCatchPlan } from '../src/engine/bot.js';
import { BOT_NAMES } from '../src/engine/config.js';

const N = Number(process.argv[2]) || 400;
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails++; };

function playMatch(seed, levels, rules = {}) {
  const m = createMatch({ seed, players: levels.map((l, i) => ({ name: BOT_NAMES[i], bot: true, level: l })), rules });
  const st = { rounds: 0, turns: 0, echoes: 0, catches: 0, illegal: 0, broken: 0, stuck: 0 };
  while (!m.over && m.roundNo < 60) {
    const s = startRound(m);
    st.rounds++;
    let steps = 0;
    while (s.phase !== 'over') {
      if (++steps > 4000) { st.stuck++; break; }
      const p = s.turn;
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
  }
  return { m, st };
}

function batch(levels, rules, n = N, seed0 = 1000) {
  const wins = Array(levels.length).fill(0), roundWins = Array(levels.length).fill(0);
  const tot = { rounds: 0, turns: 0, echoes: 0, catches: 0, illegal: 0, broken: 0, stuck: 0, unfinished: 0 };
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

console.log(`\n${fails ? fails + ' FAILED' : 'All passed'} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(fails ? 1 : 0);
