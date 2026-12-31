# The weekend challenge (`weekendChallenge` flag, off)

**Status: off by default** (`weekendChallenge: false` in `www/js/app/core/flags.js` DEFAULTS and `www/config.js`; a
remote switch may turn it off but never on, `core/remote-flags.js`). The situations it plays are the puppy
simulation's own scenarios, still drafts for the vet and behaviourist (HOLD-FOR-REVIEW), and the screen says so.

## What it does

A shareable "weekend with your puppy": a fixed-seed two-day run of the realistic puppy simulation that anyone can
start from a link, `#challenge=CODE` (for example `#challenge=K7P-M3Q`). Everyone with the same code meets the same
weekend: the same puppy (age, breed and seed) and the same four situations on the same days. It ends in a result card
with a Share button.

- **The code.** Six characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no I, O, 0 or 1), shown as `K7P-M3Q`;
  lower case, spaces and dashes are tidied (`features/challenge/code.js`). "Start a new weekend" draws a new one.
- **The weekend** (`features/challenge/weekend.js`, pure: no DOM, clock or `Math.random`). The code is hashed
  (`hashString("weekend:1:" + code)`) to pick one of two weekends (10 weeks: a wet day, visitors with children, left
  alone, the crate at night; 13 weeks: the car, grooming and handling, recall in the park, fireworks), which situation
  falls on which day (a morning one and a later one each day), one of eight breeds and the puppy's seed. Saturday 07:00
  to Sunday night: the careful carer's routine runs the day and the player answers each situation's cards (and any
  health card), with "Phone the vet" always there, as in the practice room. Only the puppy's own scenarios are used,
  never a flag-gated pack, so a code plays the same whatever else is switched on, in any language.
- **The result.** The verdict is the lower of two of the trial's own bands (`sim/scoring.json` `gradeBands`): the
  decisions (good or best choices) and welfare (time in good welfare compared with the careful carer's run of the same
  code). So it reads "as good as a careful carer", "close to a careful carer" or "room to grow", with the trial's own
  lines ("Decisions: 7 of 8 good or best."), each situation's choices (careful, or worth rethinking, with why and the
  lesson link) and what may be harder later (carry-forward effects). No score, no invented numbers.
- **Share.** "Share the challenge" calls the Web Share API with only `{ title, text, url }`: the text is
  `challenge.share_text` ("I took the Pawprentice weekend challenge K7P-M3Q: as good as a careful carer. Can you do as
  well?") and the url the app's address with `#challenge=CODE`. Without Web Share it copies the text and link to the
  clipboard; if that is refused, it shows the link in a read-only box (focused and selected) to copy by hand. No name,
  no free text, nothing about the person or their puppy.
- **Where.** The link opens it directly, even for a new visitor (before the first run; the first run is still there
  afterwards). With the flag on, the Puppy tab's set-up screen also has a "Try the weekend challenge" card.
- **Offline, no server.** The code is the whole state. The engine and the simulation's data come from the offline
  cache like the rest of the app (`npm run sw` lists the new files). Nothing is saved: the run lives in memory, like the
  practice room; the code stays in the address, so a reload starts that weekend again.

## Flag behaviour

- **Off (as shipped).** `main.js` does not load `features/challenge/`; `strings-challenge.json` is not fetched; a
  `#challenge=` link opens the app as a plain visit, and a saved "challenge" screen falls back to the Road
  (`tests/weekend-challenge.js` section 1).
- **On.** `main.js` loads `features/challenge/index.js` after the first screen (`later(..., { after: true })`, about
  20 KB with its strings, `code.js` and `style.js`): **nothing before the Road**, so the phone budget
  (`tests/lib/perf-load.js` `BUDGET`) is unchanged apart from the flag's name in `flags.js`, `config.js`,
  `remote-flags.js`, `main.js` and `lazy-files.js`. A `#challenge=` link loads every module first (`main.js`
  `linkFirst`), so the route is there. The engine (`weekend.js`, the simulation) is fetched only when the challenge
  screen opens.
- **Switched off remotely.** The route and the card go with the module; an open link just opens the app.
- **Analytics.** None: no new event (the catalogue is mirrored in a database migration and none was assigned), and the
  simulation's `sim_decision` is not sent from the challenge. Sharing goes through the person's own device.

## Accessibility

One h1 per screen; focus moves to each card's heading, to what happened after a choice and to the result's heading;
options are toggle buttons (`aria-pressed`); a bad code is an alert with `aria-invalid`; status messages are announced
without taking focus; nothing moves (reduced motion needs nothing); the code and link wrap at 320 px; colours come from
the theme, so dark mode follows. `tests/weekend-challenge.js` runs axe light and dark (0 violations, and under the a11y
hook), keyboard only through a whole weekend, 320 px dark with reduced motion, and German and Welsh.

## Tests

- `tests/sim/weekend-challenge.test.mjs` (Node): codes; the same code gives the same plan, cards, run (hash) and result;
  the run does not depend on translations or the life-event packs; 300 codes cover both weekends, all eight layouts and
  every breed; the careful carer is "as good" with all four situations finished and nothing for later over `SIM_SEEDS`
  codes (200); the worst choices are never "as good"; random choices always finish by Monday with the state sound; the
  verdict and lines are the game's own; playing a weekend changes nothing in the simulation's data.
- `tests/weekend-challenge.js` (browser): see its header.

## Owner steps

1. The four situations are the puppy simulation's own scenarios: their review (`docs/scenarios-review.md`, vet and
   behaviourist) covers this too. Nothing new to review in the situations; the new wording is `strings-challenge.json`
   (editor) and its German and Welsh drafts (native review, `docs/i18n/translation-gaps.md`).
2. Legal item P172 (`docs/legal-review-list.md`): what sharing sends, and whether the privacy notice needs a line.
3. Switch on with `weekendChallenge: true` in `www/config.js` (and DEFAULTS) for a release.
4. `CHALLENGE_VERSION` (1) is part of every code's seed: changing it, the two weekends, the breeds or the scenarios'
   data changes what existing codes play. Codes shared before a change then play a different weekend; keep it at 1
   unless the weekend itself changes.

## Files

`www/js/app/features/challenge/` (`index.js` the screen and link route, `weekend.js` the run, `code.js`, `style.js`),
`www/content/{en,de,cy}/strings-challenge.json`, `tests/sim/weekend-challenge.test.mjs`, `tests/weekend-challenge.js`.
