// Computer players. A bot works only from viewFor(): what a person at the table would see. Other hands and the deck
// are blank cards there, so a bot cannot know anyone else's cards (tests/sim.mjs proves its choices never change when
// the hidden cards do).
import { rng, hashSeed } from './rng.js';
import { SUITS, BOT_LEVELS } from './config.js';
import { legalPlays, nextPlayer, cardById, viewFor } from './game.js';
import { isWild, isNumber, points } from './cards.js';

const botRng = (match, s, p, tag) => rng(hashSeed(match.botSeed, match.roundNo, s.turnNo, p, tag, s.hands[p].length));

function bestColour(hand, avoid) {
  const n = Object.fromEntries(SUITS.map((x) => [x, 0]));
  for (const c of hand) if (!isWild(c)) n[c.s] += 1 + points(c) / 40;
  if (avoid) for (const x of avoid) n[x] += 0.6;   // a colour the next player couldn't match is worth more
  return SUITS.reduce((a, b) => (n[b] > n[a] ? b : a), SUITS[0]);
}

// The bot's move on its turn: a play, a draw or a keep.
export function botTurn(match, p) {
  const s = viewFor(match.round, p, match.rules);
  const lv = BOT_LEVELS[match.players[p].level] || BOT_LEVELS.normal;
  const r = botRng(match, s, p, 'turn');
  const opts = legalPlays(s, p, match.rules);
  if (!opts.length) return s.phase === 'drawn' ? { type: 'pass', p } : { type: 'draw', p };

  const hand = s.hands[p];
  const nxt = nextPlayer(s);
  const nxtCards = s.hands[nxt].length;
  const nxtLack = lv.track ? s.lack[nxt] : null;

  let pick;
  if (!lv.smart) pick = opts[Math.floor(r() * opts.length)];
  else {
    let best = -1e9;
    for (const o of opts) {
      const cs = o.cards.map((id) => cardById(s, p, id));
      const c = cs[cs.length - 1];
      const rest = hand.filter((x) => !cs.includes(x));
      let v = 0;
      if (cs.length === 2) v += 3 + Number(c.v) / 5;              // Echo: two cards gone in one turn
      else if (isNumber(c)) v += 1 + Number(c.v) / 10;            // shed high numbers first
      else if (c.v === 'shift') v -= nxtCards <= 2 ? 1 : 3;       // keep wilds for when you need them
      else if (c.v === 'plus4') v += nxtCards <= 2 ? 6 : -2;
      else v += nxtCards <= 2 ? 5 : c.v === 'plus2' ? 1.2 : 0.6;  // Block, Flip, +2
      const col = isWild(c) ? bestColour(rest, nxtLack) : c.s;
      v += 0.35 * rest.filter((x) => x.s === col).length;
      if (nxtLack && nxtLack.has(col)) v += 2;
      if (s.phase === 'drawn' && isWild(c) && hand.length > 3) v -= 2;
      v += r() * 0.3;
      if (v > best) { best = v; pick = o; }
    }
    if (s.phase === 'drawn' && best < -1.5) return { type: 'pass', p };
  }
  const cs = pick.cards.map((id) => cardById(s, p, id));
  const last = cs[cs.length - 1];
  const rest = hand.filter((x) => !cs.includes(x));
  return {
    type: 'play', p, cards: pick.cards,
    colour: isWild(last) ? (lv.smart ? bestColour(rest, nxtLack) : SUITS[Math.floor(r() * 4)]) : undefined,
    call: rest.length === 1 && r() < lv.callRate,
  };
}

// Will bot p try to catch the player who forgot to call, and after how long (ms)? null = no.
export function botCatchPlan(match, p) {
  const s = viewFor(match.round, p, match.rules);
  if (!s.unsafe || s.unsafe.p === p) return null;
  const lv = BOT_LEVELS[match.players[p].level] || BOT_LEVELS.normal;
  const r = botRng(match, s, p, 'catch');
  if (r() >= lv.catchRate) return null;
  const [lo, hi] = lv.catchDelay;
  return lo + (hi - lo) * r();
}

