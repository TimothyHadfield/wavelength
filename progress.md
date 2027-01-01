# Wavelength progress

## START HERE
2027-01-01, build 24: **the current shared kits** (online e980ca45, profile 2.5.2, fx 1.0.4). Closing the Online sheet calls off a join that is still waiting for the host (`closed()` in `js/wl-net.mjs`), and leaving it says nothing. Checks: `manager-data/briefs/kit-rollout-2026-12-31.md`.
2026-12-30, build 16: when the other team calls left or right, **the coloured LEFT / RIGHT halves are tappable**, not only the dial (new-user test: "tap the side" did nothing on them). `pickCounterSide()` in `js/app.js` serves both; checks in `tools/e2e.mjs`.
2026-12-14, build 14: **game log + challenge games** (_profile 2.0). `js/profile-wl.js` has LOG/details, `js/app.js` logSync/isChal (called from saveGame; record key = `gameState.id`). Only **co-op** can be a challenge (the switch shows on the menu when co-op is on): with two teams on one phone nobody's win is "mine", so those games are logged as played. Co-op is now its own mode and 16+ points counts as a win (it had no result before). Online: one record per room (not tried on a real room). Check: `node tests/challenge-ui.mjs <url>`. Known before this change too: `fit-check` fails on Game over at 659x393 (17 px too tall).
Last updated 2026-11-27 (fit pass). Read `CLAUDE.md` (what it is, file map, rules as built, tests, traps), then this file, then the tail of `chat.md`.

## Goal right now
Board-games improvement wave (2026-10-27, Tim: "I want to make our boardgames the best in every single metric we can"). Wavelength's pass is done and live. **Online rooms built and on (10-27)**, Tim: "I think it'll be okay to enable it to all games for now and we can disable it later if it becomes too much". Open: Tim's calls below.

## Status
| Area | State |
|---|---|
| Layout (10-27) | Start Game + dial on screen without scrolling at 393, 320, 659×393, 1280, 1440 (old build failed 7 of 30 checks; now 30/30). Teams side by side, Cards/Settings/How to play in sheets |
| Cards (10-27) | 471 original cards in 11 lists (was 71). Custom lists + ticks saved on the device. Seen cards come last next game |
| Dial (10-27) | Device look (rim, cream face, knob, red needle), tap-to-move, ‹ › and arrow keys 1°, section ticks, shutter reveal, score card waits for it (no spoiler, no jump) |
| Sounds + table look (10-27) | `_fx` sounds/celebrations with Settings switches; `_table` 1.0.2 surface in navy |
| My stats + install (10-27) | `_profile` (8 achievements), `_pwa` (home screen, offline, never an old build: pwa-check 4/18 without → 18/18) |
| Resume (10-27) | Game in progress survives reload; reveal never scores twice |
| Online rooms (10-27) | **On.** Menu "Play online" → sheet: name, Make a room / Join by 5-letter code; lobby shows two team columns (teams by join order, alternating); host taps Start once 4+ people are in (4–8). Each phone: Hinter alone sees the target and writes the clue; teammates see the dial and **one of them** locks it in (dial is not live-synced, they agree out loud/on a call); other team calls left/right; anyone taps Next Turn. Host's card lists + "Play to" are used (40 cards sent at room start). Files: `js/online.js` (kit v2 copy), `js/wave-online.mjs` (rules), `js/wl-net.mjs` (room + screens). No computers online, no My stats for online games |
| Wave 3 (10-28) | **Videos** in How to play (4, oEmbed-checked 10-28: MR_ughqNorg "Wavelength Board Game - How to Play" Meeple University; cBoQO1wqErA "Learn how to play WAVELENGTH" Barnes & Noble; KuL_R60_320 "Wavelength Review - How Much Do You Love Your Mum?" Shut Up & Sit Down; sk1BowhRwj0 "Let's Play: Wavelength" Good Mythical MORE). **Co-op** switch in Settings → Game (rulebook variant; sources: gamerules.com/rules/wavelength = 7 cards, no left/right, rating bands; opinionatedgamers.com Dan Blum review = bullseye 3 pts + extra card). **Guess timer** Off/30/60/90 s (locks the guess at 0). **Menu remembers** team names, players, Play to. Card list ticks were already saved; nudge ‹ › and sound switches already existed |
| End view 2026-12-09 (build 13, app v10, style v10) | Tim: "Once a game finishes, the user wants to be able to see how everything went ... or just have a picture of the board". The game-over screen replaced the game and the final dial was gone. Now it has "See the board" (`seeBoard()`): the game screen comes back with the last card, target zone, pointer, clue, scores and last score card (`gameState.endView` makes `renderDial()` draw target + pointer in GAME_OVER), and a "Game over · <winner> wins · Show result" bar in place of Next Turn; "Show result" (`showResult()`) goes back. Online "over" also publishes the target, so it works there too (code-read, not run online). `node tests/endview-ui.mjs [url] [--shots dir]` (WebKit 393x659 + Chromium 1280x800): failed on the old build, passes now |
| Computer player | **Not built: not sensible** with free word vectors (measured, below) |
| Fit pass 2026-11-27 | Crowded game (8 a team, 20-letter names, "Superpower Side Effect: Terrible", 40-letter clue) fits at 393, 320, 659×393, 1280, 1440: card wording never cut, scoreboard wraps long names, tap targets 36 px, title clear of corner buttons. `node tools/fit-check.mjs [--normal]` 35/35 (old build 140 failures) |
| Tests | `npm test` 19 (7 online, 3 co-op), e2e 32, layout 30, pwa 18, fit 35; `node test/ui.online.mjs <url> [dir]` = 4 headless phones on real Firestore play to 8 (10-27: passed, 1.1 min, no target leak, same final score on all 4) |

## Online cost (10-27, measured with the kit cost harness `_online/test/cost.mjs`)
Per game to 10: **4 people ≈ 66 writes / 190 reads**, **6 people ≈ 91 writes / 310 reads** (one write per decision, dial only on Lock). Harness think time is short; a real ~30-min game adds about 1 presence write per person per minute (≈ +120–180 writes). Free plan 20K writes / 50K reads a day.

## Computer player measurement (10-27)
GloVe 300d (free, 400k words) "semantic axis" guesser on 74 hand-placed clues (e.g. Hot|Cold "lava" 8°): avg **1.32 pts/clue** vs random 0.69 vs always-middle 0.23; median error 32°; **right half only 47/62** for clear-cut clues (puts "ocean" on Dry, "soap" on Dirty, "calculus" on Easy). 50d: 0.95 pts. A human team would do far better, and a computer Hinter (choosing words) would be worse. Script: scratchpad `wl_eval.py` (not in repo).

## Authorized next steps
- 10-27: online on (Tim, quoted above). Done.

## Standing instructions
- Tim 10-27 (wave brief): "start building every single improvement you can think of after your competitor analysis. For Online play, talk to me before you're going to set something up that requires anything more than the firebase system we already have set up or takes up a large portion of our free plan that we have."
- Global rules in `~/.claude/CLAUDE.md` apply.

## Traps
- **2026-12-30: profile kit 2.4.2 + shared `online.js` a77165e1** (build 19; a winner who leaves a finished online game keeps their name): the phone's Back closes My stats and every sheet, How to play included (`openSheet`/`closeSheet` in `js/app.js` use `Profile.backStep`), and My stats no longer lists the same average twice. `js/profile.js` and `css/profile.css` copied unchanged; friend-match parts stay off here.
- **2026-12-30: game-pwa kit 1.5.0** (build 16): the "New version" check no longer fires on a deploy that didn't happen. A newer server date is only a hint now; the live files must really differ (`js/pwa.js`, `sw.js`, `tools/pwa-check.mjs` copied unchanged).
- **PWA kit re-copied 2026-10-28 (sweep, 725d337):** game-pwa 1.4.0, pwa.js `data-version` 11 (pwa-check 18/18). `BUILD` in app.js (8) already lagged data-version (10); left as is, app.js untouched.
- **PWA kit re-copied 2026-10-27 (kitfix):** game-pwa 1.3.0 (`data-extra` on the pwa.js tag caches files loaded later by script). Copies stay byte-identical to `../_pwa`.
- **online.js cache stamp (2026-10-27):** every import of `js/online.js` uses `?v=a3d0418b`, the `_online` content stamp. After a re-copy: put the new stamp from `node ../_online/tools/stamp.mjs` there, bump the importing file's `?v=` (and pwa.js `data-version`), then `node ../_online/tools/stamp.mjs --check .` must say OK.
- See `CLAUDE.md` Traps (escapeHtml, hinterIndex, 100dvh, dial jumps, ResizeObserver timing, kit copies byte-for-byte).

## Decisions
- 2026-10-16: exact tie when both teams pass the target in the same round shows Team 1 as winner. **Tim decides the real tie rule** (reviewer flagged it again 10-27).
- 10-27: all built-in lists ticked by default; custom lists now saved on the device.
- 10-27: computer not built (measured not sensible). Online built 10-27 (Tim's go): needs 4+ people (2 per team), no computers online; second team starts on 1 like one phone; tie → Team 1 (same as one phone).
- 10-27: reload during the clue step resumes at the look-away screen (the clue screen shows the target).
- 2026-11-27 fit pass: `resizeCanvas()` measures the spectrum words and grows `--spec-h` to fit (dial shrinks to match); `updateSpectrumLabels()` calls it when the wording changes. Scoreboard is a 3-column grid (pills keep content width). Remove-player button = 28 px circle in a 36 px tap area (`background-clip: content-box`). Versions: style/app `?v=9`, pwa `data-version` 12, `BUILD` 12 (now in step).
- 2026-11-25 Catan-lessons audit, no code change: the last round's shutter reveal and score stay until "Next Turn" opens Game over (already a moment, not a cut); first team and hinter are random; no hidden info or computers; npm test 19/19, `npm run layout` 30/30 on a rerun (a first run under heavy CPU load failed 1280/1440 "clue: dial off screen", the known ResizeObserver timing flake; screenshots fine).

## Tim's calls (open, 10-27)
- The 10 new list names and all card wording; achievement names; "My stats" top-left on the menu.
- Dial look (rim, cream face, red needle), spectrum card colours, navy table surface.
- How to play text; result line "Team 1 called left: correct"; "Round 1 · to 10"; "tap the side".
- End game needs two taps.
- Online: dial not live-synced between teammates (one locks it in); wording "Play online", "Make a room", lobby/waiting lines ("Team 2 is turning the dial"); 4-person minimum.
- Tie rule; official catch-up rule (trailing team scoring 4 goes again) not added; card skip for the Hinter not added.
- Wave 3 (10-28): co-op rating lines are our own wording on the rulebook's bands ("Static" … "You won!" at 16 … "Telepaths"); co-op menu hides the Team 2 column and shows "Co-op 7 cards" in place of "Play to"; co-op scoreboard "Cards left: N" in the right pill; guess timer auto-locks at 0 (could instead just buzz); video picks and labels; no new card lists added (471 already).
- My stats shows an empty "Vs the computer" heading and Elo 1200 (the shared kit's layout; no computer here).

## NOT verified
- A real iPhone: `100dvh`, home-screen app, offline after install, keyboard covering the dial while typing a clue (reasoned risk).
- Android browsers.
- Fit pass (11-27): checked in WebKit only (no Chrome run); 320 px menu player boxes still show only ~8 letters of a 20-letter name (the list scrolls inside itself).
- Online on real phones (4 headless WebKit phones only); reload mid-game resume online not exercised in a browser.
- Co-op bullseye rule (3 pts + 1 card) comes from a review, not the rulebook text itself (rulebook PDF not reached). Co-op/timer not run through `test/ui.online.mjs` (they are one-phone only and guarded by `gameState.mode`).

## Rejected / parked
- ~~Online rooms parked~~: un-parked and built 10-27 (Tim's go).
- ~~Computer guesser/Hinter~~: measured not sensible with free word vectors (above).
