// The rules of BG27 Zero as a state machine, shared by the UI and the simulator. No DOM here.
import { rng, rng128, hashSeed } from './rng.js';
import { SUITS, CATCH_PENALTY, DEFAULT_RULES, STANDARD_DECK, CHAOS_EVERY, CHAOS_KINDS } from './config.js';
import { buildDeck, shuffle, matches, isWild, isNumber, drawValue, points } from './cards.js';

export function createMatch({ seed = 1, players, rules = {}, rngv = 2, botSeed = null }) {
  return {
    seed,
    botSeed: botSeed ?? `${seed}:bots`,   // bots' own randomness, separate from the shuffle (the UI passes a fresh random one)
    rngv,                   // 2: 128-bit shuffle (rng128); 1: matches saved before it, so they resume to the same deal
    rules: { ...DEFAULT_RULES, ...rules },
    players: players.map((p) => ({ name: p.name, bot: !!p.bot, level: p.level || 'normal', score: 0 })),
    roundNo: 0,
    history: [],
    over: false,
    winner: null,
    round: null,
  };
}

export function startRound(match) {
  match.roundNo++;
  const n = match.players.length;
  const r = match.rngv === 1 ? rng(hashSeed(match.seed, 'round', match.roundNo)) : rng128(match.seed, 'round', match.roundNo);
  const deck = shuffle(buildDeck(match.rules.deck || STANDARD_DECK), r);
  const total = deck.length;
  const hands = Array.from({ length: n }, () => []);
  for (let k = 0; k < match.rules.handSize; k++) for (let p = 0; p < n; p++) hands[p].push(deck.pop());
  // The first card turned up is always a number card; anything else goes to the bottom of the deck.
  let start = deck.pop();
  while (!isNumber(start)) { deck.unshift(start); start = deck.pop(); }
  // Who deals rotates each round; the first dealer is random (older saved matches keep seat 0 so they replay the same).
  const first = match.rngv === 1 ? 0 : hashSeed(match.seed, 'dealer') % n;
  const dealer = (first + match.roundNo - 1) % n;
  const s = {
    n, r, deck, hands, total,
    out: new Set(),         // players knocked out (Elimination)
    elimAt: match.rules.elim ? match.rules.elim * n : 0,
    discard: [start],
    colour: start.s,
    dir: 1,
    turn: (dealer + 1) % n,
    turnNo: 0,
    pending: 0,             // stacked draw total waiting for the player on turn (stacking rule only)
    phase: 'play',          // 'play' | 'drawn' (drew a playable card: play it or keep it) | 'over'
    drawnId: null,
    called: Array(n).fill(false),
    unsafe: null,           // { p, expires }: p is on one card without calling; anyone may catch them until expires
    lack: Array.from({ length: n }, () => new Set()), // colours each player had to draw on (public knowledge)
    winner: null,
    events: [],
  };
  match.round = s;
  emit(s, { t: 'deal', start, turn: s.turn });
  return s;
}

const emit = (s, e) => { s.events.push(e); };
export const topCard = (s) => s.discard[s.discard.length - 1];
export function nextPlayer(s, from = s.turn, k = 1) {
  let x = from;
  for (let i = 0; i < k; i++) {
    let guard = 0;
    do { x = (((x + s.dir) % s.n) + s.n) % s.n; } while (s.out.has(x) && ++guard < s.n);
  }
  return x;
}
// What player p can see, and nothing more: their own hand, the pile, how many cards everyone holds, who called, the
// colours others have had to draw on, and (in Tactical only) the face-up next card. Every other hand and the deck are
// replaced by blank cards of the same count, so a bot given this view cannot know or guess hidden cards.
const BLANK = Object.freeze({ id: -1, s: 'hidden', v: 'hidden' });
export function viewFor(s, p, rules = {}) {
  const deck = Array.from({ length: s.deck.length }, () => BLANK);
  if (rules.peek && s.deck.length) deck[deck.length - 1] = s.deck[s.deck.length - 1];
  return {
    n: s.n, r: null, deck, total: s.total,
    hands: s.hands.map((h, q) => (q === p ? h.slice() : Array.from({ length: h.length }, () => BLANK))),
    out: new Set(s.out), elimAt: s.elimAt, discard: s.discard.slice(), colour: s.colour, dir: s.dir, turn: s.turn,
    turnNo: s.turnNo, pending: s.pending, phase: s.phase, drawnId: s.turn === p ? s.drawnId : null,
    called: s.called.slice(), unsafe: s.unsafe ? { p: s.unsafe.p, expires: s.unsafe.expires } : null,
    lack: s.lack.map((x) => new Set(x)), winner: s.winner, events: [],
  };
}

export const activePlayers = (s) => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.out.has(i));
export const cardById = (s, p, id) => s.hands[p].find((c) => c.id === id);
export const totalCards = (s) => s.deck.length + s.discard.length + s.hands.reduce((a, h) => a + h.length, 0);

function drawCards(s, p, k, reason) {
  const got = [];
  for (let i = 0; i < k; i++) {
    if (!s.deck.length) {
      if (s.discard.length <= 1) break;   // every card is in a hand: nothing left to draw
      const top = s.discard.pop();
      s.deck = shuffle(s.discard, s.r);
      s.discard = [top];
      emit(s, { t: 'reshuffle' });
    }
    const c = s.deck.pop();
    s.hands[p].push(c);
    got.push(c);
  }
  if (got.length) {
    s.called[p] = false;
    if (s.unsafe && s.unsafe.p === p) s.unsafe = null;
  }
  emit(s, { t: 'draw', p, n: got.length, reason, ids: got.map((c) => c.id) });
  return got;
}

// Single cards p may play now.
export function legalSingles(s, p) {
  if (s.phase === 'over' || s.turn !== p) return [];
  const top = topCard(s);
  const hand = s.hands[p];
  if (s.phase === 'drawn') return hand.filter((c) => c.id === s.drawnId && matches(c, top, s.colour));
  if (s.pending > 0) return hand.filter((c) => c.v === 'plus4' || (c.v === 'plus2' && top.v === 'plus2'));
  return hand.filter((c) => matches(c, top, s.colour));
}

// Every legal play: [{ cards: [id] }] plus Echo pairs [{ cards: [first, second] }].
export function legalPlays(s, p, rules) {
  const singles = legalSingles(s, p);
  const out = singles.map((c) => ({ cards: [c.id] }));
  if (rules.echo && s.phase === 'play' && s.pending === 0) {
    for (const a of singles) {
      if (!isNumber(a)) continue;
      for (const b of s.hands[p]) if (b !== a && isNumber(b) && b.v === a.v) out.push({ cards: [a.id, b.id] });
    }
  }
  return out;
}

export function isEcho(s, p, ids, rules) {
  if (ids.length !== 2 || !rules.echo || s.phase !== 'play' || s.pending) return false;
  const [a, b] = ids.map((id) => cardById(s, p, id));
  return !!(a && b && isNumber(a) && isNumber(b) && a.v === b.v && legalSingles(s, p).includes(a));
}

function advance(match, s, skip = 0) {
  if (skip) emit(s, { t: 'skip', p: nextPlayer(s) });
  s.turn = nextPlayer(s, s.turn, 1 + skip);
  s.turnNo++;
  if (s.unsafe && s.turnNo >= s.unsafe.expires) s.unsafe = null;
  if (match.rules.chaos && s.turnNo % CHAOS_EVERY === 0) chaos(s);
  if (match.rules.elim && s.turnNo >= s.elimAt && eliminate(match, s)) return;
  emit(s, { t: 'turn', p: s.turn });
}

// Chaos mode: one random event, drawn from the round's own seeded stream.
function chaos(s) {
  const kind = CHAOS_KINDS[Math.floor(s.r() * CHAOS_KINDS.length)];
  const act = activePlayers(s);
  if (kind === 'pass') {
    const moved = s.hands.map((h) => h);
    for (const p of act) s.hands[nextPlayer(s, p)] = moved[p];
    s.called.fill(false); s.unsafe = null; s.lack.forEach((x) => x.clear());
    emit(s, { t: 'chaos', kind });
  } else if (kind === 'recolour') {
    const others = SUITS.filter((x) => x !== s.colour);
    s.colour = others[Math.floor(s.r() * others.length)];
    emit(s, { t: 'chaos', kind, colour: s.colour });
  } else if (kind === 'gift') {
    const p = act.reduce((a, b) => (s.hands[b].length < s.hands[a].length ? b : a), act[0]);
    emit(s, { t: 'chaos', kind, p });
    drawCards(s, p, 2, 'chaos');
  } else {
    s.dir *= -1;
    emit(s, { t: 'chaos', kind });
    emit(s, { t: 'flip', dir: s.dir });
  }
}

// Elimination mode: knock out the player holding the most cards (ties: most points, then the later seat).
// Returns true if that ended the round.
function eliminate(match, s) {
  const act = activePlayers(s);
  const worth = (p) => s.hands[p].length * 1000 + s.hands[p].reduce((a, c) => a + points(c), 0);
  const p = act.reduce((a, b) => (worth(b) >= worth(a) ? b : a), act[0]);
  const cards = s.hands[p].length;
  s.deck.unshift(...s.hands[p]);
  s.hands[p] = [];
  s.out.add(p);
  if (s.unsafe && s.unsafe.p === p) s.unsafe = null;
  if (s.pending && s.turn === p) s.pending = 0;
  emit(s, { t: 'out', p, cards });
  const left = activePlayers(s);
  if (left.length === 1) { endRound(match, s, left[0]); return true; }
  s.elimAt = s.turnNo + match.rules.elim * left.length;
  if (s.turn === p) { s.turn = nextPlayer(s, p); s.phase = 'play'; s.drawnId = null; }
  return false;
}

function mostHeld(hand) {
  const n = Object.fromEntries(SUITS.map((x) => [x, 0]));
  for (const c of hand) if (!isWild(c)) n[c.s]++;
  return SUITS.reduce((a, b) => (n[b] > n[a] ? b : a), SUITS[0]);
}

// Apply one action. Returns { ok: true } or { ok: false, err }.
// { type: 'play', p, cards: [id] | [id, id], colour?, call? } | { type: 'draw', p } | { type: 'pass', p }
// { type: 'call', p } | { type: 'catch', p (catcher), target }
export function apply(match, a) {
  const s = match.round;
  if (!s || s.phase === 'over') return { ok: false, err: 'Round is over' };
  switch (a.type) {
    case 'play': return play(match, s, a);
    case 'draw': return draw(match, s, a.p);
    case 'pass':
      if (s.turn !== a.p || s.phase !== 'drawn') return { ok: false, err: 'Nothing to keep' };
      s.phase = 'play'; s.drawnId = null;
      emit(s, { t: 'keep', p: a.p });
      advance(match, s);
      return { ok: true };
    case 'call':
      if (s.hands[a.p].length > 2) return { ok: false, err: 'Call when you are down to your last card' };
      s.called[a.p] = true;
      if (s.unsafe && s.unsafe.p === a.p) s.unsafe = null;
      emit(s, { t: 'call', p: a.p });
      return { ok: true };
    case 'catch': {
      if (!s.unsafe || s.unsafe.p !== a.target || a.p === a.target) return { ok: false, err: 'Too late' };
      s.unsafe = null;
      emit(s, { t: 'catch', p: a.p, target: a.target });
      drawCards(s, a.target, CATCH_PENALTY, 'caught');
      return { ok: true };
    }
    default: return { ok: false, err: 'Unknown action' };
  }
}

function play(match, s, a) {
  const p = a.p, ids = a.cards || [];
  if (s.turn !== p) return { ok: false, err: 'Not your turn' };
  let cards;
  if (ids.length === 2) {
    if (!isEcho(s, p, ids, match.rules)) return { ok: false, err: 'Those two cards can’t be echoed' };
    cards = ids.map((id) => cardById(s, p, id));
  } else if (ids.length === 1) {
    const c = cardById(s, p, ids[0]);
    if (!c || !legalSingles(s, p).includes(c)) return { ok: false, err: 'That card doesn’t match' };
    cards = [c];
  } else return { ok: false, err: 'Pick a card' };

  s.hands[p] = s.hands[p].filter((c) => !cards.includes(c));
  for (const c of cards) s.discard.push(c);
  const last = cards[cards.length - 1];
  s.colour = isWild(last) ? (SUITS.includes(a.colour) ? a.colour : mostHeld(s.hands[p])) : last.s;
  s.phase = 'play'; s.drawnId = null;
  s.lack[p].clear();
  const left = s.hands[p].length;
  if (a.call && left <= 1) s.called[p] = true;
  if (left > 1) s.called[p] = false;
  emit(s, { t: 'play', p, ids: cards.map((c) => c.id), colour: s.colour, echo: cards.length === 2, called: s.called[p] && left === 1 });

  let skip = 0;
  if (cards.length === 1) {
    const victim = nextPlayer(s);
    if (last.v === 'block') skip = 1;
    else if (last.v === 'flip') {
      s.dir *= -1;
      emit(s, { t: 'flip', dir: s.dir });
      if (activePlayers(s).length === 2) skip = 1;
    } else if (drawValue(last)) {
      if (match.rules.stack) {
        s.pending += drawValue(last);
        emit(s, { t: 'stack', p: victim, n: s.pending });
      } else {
        drawCards(s, victim, drawValue(last), last.v);
        skip = 1;
      }
    }
  }

  if (left === 0) {
    if (s.pending) { drawCards(s, nextPlayer(s), s.pending, 'stack'); s.pending = 0; }
    endRound(match, s, p);
    return { ok: true };
  }
  if (left === 1 && !s.called[p]) {
    s.unsafe = { p, expires: s.turnNo + 2 };
    emit(s, { t: 'unsafe', p });
  }
  advance(match, s, skip);
  return { ok: true };
}

function draw(match, s, p) {
  if (s.turn !== p || s.phase !== 'play') return { ok: false, err: 'Not your turn' };
  if (s.pending) {
    const k = s.pending;
    s.pending = 0;
    drawCards(s, p, k, 'stack');
    advance(match, s);
    return { ok: true };
  }
  if (!legalSingles(s, p).length) s.lack[p].add(s.colour);
  const [c] = drawCards(s, p, 1, 'draw');
  if (c && matches(c, topCard(s), s.colour)) {
    s.phase = 'drawn';
    s.drawnId = c.id;
  } else advance(match, s);
  return { ok: true };
}

function endRound(match, s, p) {
  s.phase = 'over';
  s.winner = p;
  const left = s.hands.map((h) => h.reduce((a, c) => a + points(c), 0));
  const pts = left.reduce((a, x, i) => (i === p ? a : a + x), 0);
  match.players[p].score += pts;
  match.history.push({ round: match.roundNo, winner: p, pts, left, cards: s.hands.map((h) => h.length), out: [...s.out] });
  emit(s, { t: 'win', p, pts });
  const wins = match.history.filter((h) => h.winner === p).length;
  if ((match.rules.target && match.players[p].score >= match.rules.target) || (match.rules.wins && wins >= match.rules.wins)) {
    match.over = true;
    match.winner = p;
  }
}

export function checkInvariant(s) {
  return totalCards(s) === s.total;
}
