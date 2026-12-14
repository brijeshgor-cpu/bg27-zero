// Every tunable number of BG27 Zero lives here.

export const SUITS = ['coral', 'saffron', 'teal', 'indigo'];
export const SUIT_INFO = {
  coral: { name: 'Coral', shape: 'circle' },
  saffron: { name: 'Saffron', shape: 'triangle' },
  teal: { name: 'Teal', shape: 'square' },
  indigo: { name: 'Indigo', shape: 'diamond' },
};

// 112 cards: per suit 0-9 twice (80), Block, Flip and +2 twice (24); 4 Shift and 4 Shift +4 wilds.
export const DECK = {
  numbers: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
  numberCopies: 2,
  actions: ['block', 'flip', 'plus2'],
  actionCopies: 2,
  wilds: { shift: 4, plus4: 4 },
};
export const DECK_SIZE = 112;

export const CARD_NAME = { block: 'Block', flip: 'Flip', plus2: '+2', shift: 'Shift', plus4: 'Shift +4' };

export const HAND_SIZE = 7;
export const CATCH_PENALTY = 2;          // cards drawn when caught not calling "Last card!"
export const POINTS = { action: 20, wild: 50 }; // number cards score their face value
export const TARGETS = [200, 500];
// Rules of a match. target: points to win (0 = none). wins: round wins to win (0 = none). handSize: cards dealt.
// deck: per-suit counts and wilds (null = the standard 112). chaos: a chaos event every CHAOS_EVERY turns.
// elim: knock out the player holding the most cards every `elim` laps of the table. peek: show the next card (UI).
export const DEFAULT_RULES = { echo: true, stack: false, target: 500, wins: 0, handSize: 7, deck: null, chaos: false, elim: 0, peek: false };
export const STANDARD_DECK = { numberCopies: 2, actionCopies: 2, wilds: { shift: 4, plus4: 4 } };
export const CHAOS_DECK = { numberCopies: 2, actionCopies: 4, wilds: { shift: 8, plus4: 8 } };      // 152 cards
export const TACTICAL_DECK = { numberCopies: 2, actionCopies: 1, wilds: { shift: 4, plus4: 0 } };   // 96 cards
export const CHAOS_EVERY = 8;
export const CHAOS_KINDS = ['pass', 'recolour', 'gift', 'flip'];

// Bots. callRate: chance they remember to call "Last card!". catchRate: chance they catch an opponent who forgot.
// catchDelay: ms range before they try (the forgetful player can still call in that window).
export const BOT_LEVELS = {
  easy: { callRate: 0.75, catchRate: 0.3, catchDelay: [2200, 3600], smart: false, track: false },
  normal: { callRate: 0.9, catchRate: 0.6, catchDelay: [1600, 2800], smart: true, track: false },
  hard: { callRate: 0.97, catchRate: 0.9, catchDelay: [1100, 2000], smart: true, track: true },
};

export const BOT_NAMES = ['Maya', 'Theo', 'Ravi', 'Ines', 'Kofi', 'Lena'];

// UI pacing (ms). A bot waits PACE before each move, plus EXTRA after anything that changes the game for someone
// (an action card, a wild, a penalty draw), and START before the first move of a round.
export const PACE = { relaxed: 1800, normal: 1300, fast: 800 };
export const EXTRA = 700;
export const START = 1400;
export const FLY_MS = 420;   // card flight from seat or hand to the pile
