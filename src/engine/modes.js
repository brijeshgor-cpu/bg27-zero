// Game modes: what each one deals, who you play and how a match ends. Shared by the UI and the simulator.
import { CHAOS_DECK, TACTICAL_DECK } from './config.js';

// S is the player's settings (opponents, level, target, echo, stack).
export const MODES = {
  classic: {
    name: 'Classic', mins: '5–10 min a round',
    short: 'Your table, first to the target',
    desc: 'The full game against your chosen opponents. First to the target score wins.',
    bots: (S) => Array(S.opponents).fill(S.level),
    rules: (S) => ({ target: S.target, echo: S.echo, stack: S.stack }),
  },
  duel: {
    name: 'Duel', mins: '2–5 min',
    short: 'One bot, best of three',
    desc: 'Head to head against one bot. First to win two rounds.',
    bots: (S) => [S.level],
    rules: (S) => ({ target: 0, wins: 2, echo: S.echo, stack: S.stack }),
  },
  quick: {
    name: 'Quick Play', mins: '2–3 min',
    short: 'Four cards, one round',
    desc: 'Four cards each instead of seven. One round, three bots.',
    bots: (S) => [S.level, S.level, S.level],
    rules: (S) => ({ target: 0, wins: 1, handSize: 4, echo: S.echo, stack: S.stack }),
  },
  tournament: {
    name: 'Tournament', mins: '15–25 min',
    short: 'Three stages, tougher each time',
    desc: 'Three stages against tougher tables: one Easy bot, two Normal, three Hard. Win two rounds to clear each stage.',
    stages: [['easy'], ['normal', 'normal'], ['hard', 'hard', 'hard']],
    bots: (S, stage = 0) => MODES.tournament.stages[stage],
    rules: (S) => ({ target: 0, wins: 2, echo: S.echo, stack: S.stack }),
  },
  chaos: {
    name: 'Chaos', mins: '5–10 min a round',
    short: 'Double actions, random events',
    desc: 'Twice the action cards and wilds, and every 8 turns a chaos event: hands pass on, the colour changes, the leader draws 2 or play flips. First to 200.',
    bots: (S) => [S.level, S.level, S.level],
    rules: (S) => ({ target: 200, deck: CHAOS_DECK, chaos: true, echo: S.echo, stack: S.stack }),
  },
  elimination: {
    name: 'Elimination', mins: '5–10 min',
    short: 'Most cards gets knocked out',
    desc: 'One round. After every five laps of the table, whoever holds the most cards is knocked out. Empty your hand or be the last one in.',
    bots: (S) => [S.level, S.level, S.level],
    rules: (S) => ({ target: 0, wins: 1, elim: 5, echo: S.echo, stack: S.stack }),
  },
  survival: {
    name: 'Survival', mins: '10–20 min',
    short: 'Three lives, how far can you go',
    desc: 'Three lives. Finish a round holding the most cards and you lose one. How many rounds can you last?',
    lives: 3,
    bots: (S) => [S.level, S.level, S.level],
    rules: (S) => ({ target: 0, wins: 0, echo: S.echo, stack: S.stack }),
  },
  daily: {
    name: 'Daily Challenge', mins: '5–10 min',
    short: 'Same deal for everyone today',
    desc: 'Everyone gets the same deal and the same bots today. One round, one result to share.',
    bots: () => ['normal', 'normal', 'normal'],
    rules: () => ({ target: 0, wins: 1, echo: true, stack: false }),
  },
  tactical: {
    name: 'Tactical', mins: '5–10 min a round',
    short: 'Fewer actions, see the next card',
    desc: 'Half the action cards, no Shift +4, and you can see the next card on the deck. Plan ahead. First to 200.',
    bots: (S) => [S.level, S.level, S.level],
    rules: (S) => ({ target: 200, deck: TACTICAL_DECK, peek: true, echo: S.echo, stack: S.stack }),
  },
};
export const MODE_ORDER = ['classic', 'duel', 'quick', 'tournament', 'chaos', 'elimination', 'survival', 'daily', 'tactical'];

// The Daily Challenge seed: the same for everyone on the same UTC day.
export const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);
export function daySeed(key = dayKey()) {
  let h = 2166136261;
  for (const ch of 'zero-daily-' + key) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Survival: who loses a life after a round? Everyone tied for the most cards.
export function mostCards(round) {
  const max = Math.max(...round.hands.map((h, i) => (round.out.has(i) ? -1 : h.length)));
  return round.hands.map((h, i) => i).filter((i) => !round.out.has(i) && round.hands[i].length === max);
}
