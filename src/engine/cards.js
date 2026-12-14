// Cards: building the deck, what matches, and what a card is worth at the end of a round.
import { SUITS, SUIT_INFO, DECK, POINTS, CARD_NAME, STANDARD_DECK } from './config.js';

// A card is { id, s, v }: s is a suit or 'wild'; v is '0'-'9', 'block', 'flip', 'plus2', 'shift' or 'plus4'.
export function buildDeck(spec = STANDARD_DECK) {
  const cards = [];
  let id = 0;
  for (const s of SUITS) {
    for (const v of DECK.numbers) for (let k = 0; k < spec.numberCopies; k++) cards.push({ id: id++, s, v });
    for (const v of DECK.actions) for (let k = 0; k < spec.actionCopies; k++) cards.push({ id: id++, s, v });
  }
  for (const [v, n] of Object.entries(spec.wilds)) for (let k = 0; k < n; k++) cards.push({ id: id++, s: 'wild', v });
  return cards;
}

export const isWild = (c) => c.s === 'wild';
export const isNumber = (c) => c.v.length === 1;
export const isAction = (c) => !isWild(c) && !isNumber(c);
export const drawValue = (c) => (c.v === 'plus2' ? 2 : c.v === 'plus4' ? 4 : 0);

// Can card c go on a pile whose top is `top` and whose active colour is `colour`?
export function matches(c, top, colour) {
  if (isWild(c)) return true;
  if (c.s === colour) return true;
  return !isWild(top) && c.v === top.v;
}

export function points(c) {
  if (isWild(c)) return POINTS.wild;
  if (isAction(c)) return POINTS.action;
  return Number(c.v);
}

export function cardLabel(c) {
  if (isWild(c)) return CARD_NAME[c.v];
  return `${SUIT_INFO[c.s].name} ${CARD_NAME[c.v] || c.v}`;
}

export function shuffle(arr, r) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
