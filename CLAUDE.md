# BG27 Zero: working notes for Claude

A colour-and-shape matching card game (you vs 1–3 bots) in plain HTML, CSS and ES modules, served as static files.
No build step and no libraries. See README.md for the rules, the architecture and the current numbers.

## Rules for working here
- The engine (`src/engine/`) never touches the DOM. The UI (`src/ui/`) never decides a rule: every move goes through
  `apply(match, action)`.
- Every tunable number lives in `src/engine/config.js`.
- All randomness goes through the seeded `rng.js`. Each deal comes from (seed, round), and bots draw from
  (seed, round, turn, player), so a saved action list replays exactly (that's how Resume works). Never use
  `Math.random` in the engine.
- After any engine change, run `node tests/sim.mjs` and keep every check passing. Update the numbers table in
  README.md when they move. Don't loosen a check to make it pass: fix the engine or explain why the check was wrong.
- After any UI change, run `node tests/ui-smoke.cjs` (server on port 8123) and look at the screens on an iPhone-sized
  and a desktop viewport, in Dark and Light.
- Bump `VERSION` in `sw.js` and `version.json` with each release.
- This is an original game: its own name, card names (Block, Flip, +2, Shift, Shift +4), colours, shapes and look.
  Don't borrow names, art or trade dress from existing commercial card games.

## Look (BG27 house style, shared with Sixes, The Edge and Club XI)
- Inter, headings 800 with tight letter-spacing. Wordmark "BG27 <b>Zero</b>" with the name in the accent.
- Neutral greys (The Edge tokens). One accent per game: Zero is orchid (#EE7BC0 dark, #B83A82 light).
- The four suit colours (coral #F0624D, saffron #F2B233, teal #1FA88E, indigo #6B7CF0) belong to the cards only, and
  each suit has its own shape so colour is never the only cue.
- Pill buttons and pill segmented controls; thin borders on panels; no emoji. Dark by default; Settings →
  Appearance offers Light and Auto.
- With Reduce Motion on, animations run once and stop (an infinite pulse at 0.01 s flickered).

## Phases
1. Done: rules engine, Echo, stacking option, three bot levels, Last card!/Catch, scoring to 200/500, phone UI,
   resume, settings, records, PWA, simulation and browser tests.
2. Done (owner feedback, v2): slower bot pacing, clear turn signals (seat ring, your-turn panel, banner, chime),
   card flights and a recent-moves feed.
   v3 (owner): slim one-row opponent seats (avatar with card-count badge, name, cards or Playing / Last card!; the
   whole seat becomes the Catch! button), bigger cards (hand 74 px, piles 116 px on an iPhone 13; smaller on short
   screens). Scores moved off the seats: they're in the Scores button and the round results.
   v4 (owner: "suddenly got more cards, not clear why"): one red banner names the cause and who did it (+N from a
   +2 / Shift +4, turn skipped, or caught without Last card!) and can't be overwritten by the Your turn banner; cards
   that land in your hand fly from the deck and carry an amber ring and a New tag until your next move; feed lines
   that hit you are red; the status reminds you to tap Last card! when you're on two cards.
   v5 (owner: smoother cards): the hand is keyed by card id (`HAND`, `drawHand()`): cards are moved with
   `translate3d(var(--x), var(--y))` and slide, never rebuilt (rebuilding made them jump and lost the lift). Flights use
   the Web Animations API with an arc (`fly()`): plays land on the hidden pile card, draws fly face down to their own
   slot in your hand (`INCOMING`), and each round deals your seven cards from the deck.
   v6 (owner: game modes from his list, no Countdown): `src/engine/modes.js` (`MODES`, `MODE_ORDER`) gives each mode its
   bots and rules; rules are data in `DEFAULT_RULES` (handSize, deck spec, wins, chaos, elim, peek). Chaos events run in
   `advance()` every `CHAOS_EVERY` turns (pass, recolour, gift, flip); Elimination knocks out the most cards every
   `elim` laps (`eliminate()`, an `out` event). Mode progress (stage, lives, day) is in `M.meta`, saved with the match.
   Menu Play opens the mode picker; records have a By-mode table. Queued banners are dropped when a round ends
   (`clearBanner()`).
   v7 (owner: modes belong on the main menu): the menu is the mode picker (`drawMenu()`): compact header, Continue card
   (saved match's mode and round), a featured Daily Challenge card (date, today's result, Play / Play again), a 2-column
   grid of the other 8 modes (`.mtile[data-mode]`, icon from `MODE_ICON`, `short` tagline from `MODES`, length and
   record; Classic shows your opponents, difficulty and target), and How to play / Records / Settings in a footer.
   One tap starts a mode (`startMode()`); if a match is saved it asks first (Start X / Continue Y). The separate modes
   screen is gone.
   v8 (owner: more colourful tiles): each mode has its own colour (`MODE_HUE`, spread around the wheel; set as `--h`):
   filled icon chip, a tinted gradient and glow, a coloured border and base strip, and the record in that colour. The
   Continue card takes its mode's colour; Daily is orchid to violet. This deliberately goes beyond "one accent per game"
   on the menu only; the table and cards keep the house style.
   v9 (owner: opponents around the table, so it's easier to see who's next): `#arena` is a 3×3 grid (`slotTop`,
   `slotLeft`, `slotRight` around the felt `#table`, the direction line under it). Seats go clockwise from you: one
   opponent sits opposite, two sit left and right, three sit left, top, right, so clockwise play is clockwise on screen.
   Side seats are compact columns; the next player gets a "Next" tag (and `#mine.next` when it's you). Pile size is
   `--pw` on `.arena` (100 px on an iPhone 13, 116 with one opponent).
   v10 (owner: "I should be able to stack both 8's"): Echo no longer needs different colours; any two number cards
   with the same number can be played together (`legalPlays`, `isEcho`).
   v11 (owner: make sure the shuffle is properly random): each match gets a 128-bit seed from `crypto.getRandomValues`
   (`newSeed()`), and deals use `rng128()` (sfc32 seeded from four hashes) instead of one 32-bit mulberry32 seed, which
   capped a round at ~4 billion possible deals. Fisher–Yates (`shuffle`) was already correct. Still fully seeded, so
   resume and the Daily Challenge work; matches saved before this carry `rngv` 1 and keep the old generator.
   `tests/sim.mjs` checks fairness: position chi-square over 60,000 shuffles, seed uniqueness, wilds per opening hand,
   first-card colour, adjacent same-colour rate and no repeated opening hand in 20,000 deals.
   v12 (owner: a Home Screen logo): a fan of the four colour cards behind a dark wild card with a four-colour "0", on
   an orchid glow. Full bleed (iOS rounds the corners itself). Source `icons/src/logo.html`; `node icons/src/render.cjs`
   writes icon-1024/512/192, apple-touch-icon (180) and maskable-512 (fan at 80% for the safe zone). Favicon is icon-192.
   v13 (owner: point at the pile when you must draw): when it's your turn and nothing fits (`mustDraw` in `render()`),
   `#drawSpot.cue` shows a bobbing "↑ Draw" pill under the pile (in place of the deck count), the pile glows and pulses,
   and the Draw button is outlined in the accent. Banners in the arena use `width:max-content` so they don't wrap.
   v14 (owner): How to play, Records and Settings are round icon buttons in the menu header (`.mtools`; the footer is
   gone; the tagline hides under 520 px). How to play has 7 real screenshots (`img/how/*.jpg`, figures with captions):
   table, play, draw cue, Echo, colour picker, Last card!, Catch!. Regenerate them with `node tools/howshots.cjs` while
   the repo is served on 8123: it stages each hand through the `?debug` hooks (`ZERO.render`, `ZERO.clearTimers`).
   Re-run it whenever the table or hand looks different.
   v15 (owner: play offline): `sw.js` precaches everything the game uses (code, icons, How to play images) and the
   Inter font (stylesheet and files, cache first). Same-origin requests are network first with a 3-second limit, then the
   cache (navigations fall back to index.html). Add any new file the game loads to `CORE`. Tested offline: menu, font,
   How to play images and a full round.
   v16 (owner: nothing scripted, bots mustn't know others' cards): bots work only from `viewFor(s, p, rules)` (game.js):
   other hands and the deck are blank cards of the same count (Tactical's face-up next card stays visible). Bots get their
   own random seed (`botSeed`, fresh from `newSeed()` in the UI, never derived from the shuffle seed). Round 1's first
   dealer is random (`hashSeed(seed, 'dealer')`; old saves keep seat 0). Tests: scrambling every hidden card never
   changes a bot's choice (fails if a bot reads `match.round`), and who starts round 1 is ~25% each. The Daily Challenge
   is still the same deal for everyone by design.
3. Next ideas: online rooms with friends (Cloudflare Worker and Durable Object), achievements.
