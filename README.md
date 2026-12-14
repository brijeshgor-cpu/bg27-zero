# BG27 Zero

A fast card game for the phone: match the pile's **colour** (each colour has its own **shape**) or its **number or
symbol**, and be the first to empty your hand. You play against one to three computer opponents. Plain HTML, CSS
and JavaScript (ES modules): no build step, no libraries and no server. Installable as an app, and it works offline.

- Play locally: `python3 -m http.server` in this folder, then open http://localhost:8000.
- Rules and bot tests: `node tests/sim.mjs [matches]` (Node 18+).
- Browser test: with the server running on port 8123, `node tests/ui-smoke.cjs` (needs Playwright). It plays whole
  rounds by tapping, on an iPhone 13, an iPhone SE and a desktop screen, and fails on any page error.

## Rules
- **Deck (112):** four suits: Coral circle, Saffron triangle, Teal square, Indigo diamond. Each has 0–9 twice, plus
  Block, Flip and +2 twice. There are four Shift wilds and four Shift +4 wilds.
- **Turn:** play one matching card, or draw one. If the drawn card fits, play it or keep it.
- **Echo (on by default):** play two number cards with the same number in different colours in one turn. The first
  must match the pile, and the second sets the colour.
- **Action cards:**
  - Block: the next player misses a turn.
  - Flip: reverses the direction (with two players it acts like Block).
  - +2: the next player draws 2 and misses a turn.
  - Shift: choose the colour.
  - Shift +4: choose the colour; the next player draws 4 and misses a turn.
- **Last card!** Call it when you go down to one card. Until the next player has finished their turn, anyone may
  catch a player who didn't call: that player draws 2. The bots catch you, and you can catch them.
- **Scoring:** the round winner scores the cards left in the other hands. Numbers count their face value, Block, Flip
  and +2 count 20, and wilds count 50. The first to 200 or 500 wins the match.
- **Stacking (house rule, off by default):** answer +2 with +2, or any draw card with Shift +4, to pass the total on.

## Architecture
The engine never touches the DOM; the UI never decides a rule.

| Module | Job |
| --- | --- |
| `src/engine/rng.js` | Seeded random numbers (shared with the other BG27 games) |
| `src/engine/config.js` | Every tunable number: deck, scores, penalties, bot levels, pacing |
| `src/engine/cards.js` | Building the deck, matching, card points and names |
| `src/engine/game.js` | The rules as a state machine: `createMatch`, `startRound`, `apply(match, action)`, legal plays |
| `src/engine/bot.js` | Computer players: move choice, colour choice, calling and catching |
| `src/ui/main.js` | Screens, taps, rendering, pacing of bot moves, saving and resuming a match |
| `src/ui/store.js` | Settings, stats and the match in progress in localStorage |
| `src/ui/audio.js` | Synthesised sounds and vibration |
| `sw.js`, `manifest.webmanifest`, `version.json` | Install and offline (network first). Bump `VERSION` in `sw.js` and `version.json` with each release |

**Determinism and resume:** each match has a seed, and each round's deal comes from (seed, round). The game saves
the seed, the scores at the start of the round and the list of actions. Resume replays them to rebuild the round
exactly.

**Pacing and turns:** each bot waits 1.3 s before moving (Relaxed 1.8 s, Fast 0.8 s), plus 0.7 s after an action card,
a wild or a penalty, and 1.4 s at the start of a round. The active seat is ringed and marked Playing; your area lights
up with "Your turn", a banner and a soft chime when play reaches you; played cards fly from the seat (or your hand) to
the pile; and a feed under the table shows the last three moves. `?turbo` speeds bots up for tests only.

**Bots:** Easy plays a random legal card. Normal scores each option: Echo first, high numbers early, wilds kept,
action cards saved for a nearly-out opponent, and colours it holds. Hard also remembers which colours each player
had to draw on. Bots call "Last card!" 75 / 90 / 97% of the time and catch you 30 / 60 / 90% of the time, after a
human-like pause during which you can still call.

## Current numbers (`node tests/sim.mjs 300`)
| Check | Value |
| --- | --- |
| Turns per round (4 normal bots) | 40.7 |
| Rounds per match to 500 | 10.7 |
| Round wins by seat | 24–26% each |
| Echoes per round | 4.7 |
| Hard (or Normal) bot vs three Easy, matches won | 66% |
