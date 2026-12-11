# The puppy simulation engine

The engine behind the realistic trial. The design is in `docs/simulation-spec.md` (in the business repository, `trial-run-business/docs/`). This file covers how the engine is built, how to call it, what the data files hold, and how to wire it into the app.

- **Code:** `www/js/app/features/sim/`. Pure ES modules. No DOM, no timers, no `Date`, no `Math.random`, no dependencies.
- **Numbers:** `www/content/en/sim/*.json`. Every tunable number is there, tagged S (sourced), RT (rule of thumb) or GA (game assumption), with source ids where it has them.
- **Tests:** `tests/sim/*.test.mjs`. Run them with `node --test tests/sim/*.test.mjs`. They need Node 18 or later and nothing else.
- **Playground:** `tools/sim-playground.html`. Serve the repository root (for example `npx serve .`) and open `/tools/sim-playground.html`. It runs a day with a policy and prints the log, or runs a whole quick trial and prints the score. It is a tuning aid, not part of the app.

Nothing in the app imports the engine yet. The integration checklist at the end lists what to change.

## What it does

The engine simulates one puppy minute by minute:

- **Needs**: hunger, thirst, bladder, bowel, sleep pressure, company, boredom, stress, and arousal. Each follows the age curves in `ages.json` and the rates in `needs.json`. Meals and drinks fill the bladder and bowel after a delay. Sleep comes in naps and a night. Night bladder capacity grows with age.
- **Behaviour**: each minute the puppy picks a behaviour by utility (`behaviours.json`): sleep, settle, explore, chew, mouth, play, zoomies, cry, follow, circle, go to the door, toilet and so on. Traits and context change the weights. A seeded random draw breaks near-ties, and a short cooldown stops it flickering.
- **Learning** (`learning.js`, spec 3.6), driven by the player's commands:
  - reward timing, with credit going to whatever the puppy was doing at the moment the reward arrived, so a late reward strengthens the wrong thing;
  - extinction and extinction bursts;
  - punishment, which raises stress, fear of the person and hidden toileting, and never strengthens the target habit;
  - habits for toilet location (with scent from badly cleaned spots), going to the door, settling on a mat, bed and crate;
  - alone tolerance, which grows after calm absences inside it and shrinks after distressed ones;
  - handling tolerance;
  - the socialisation ledger, where exposure quality and the sensitive and fear periods weight what is learned.
- **World** (`world.js`): rooms, doors, gates, objects, hazards, a bin, chews, a mat, weather by month, noises, deliveries, busy moments, visitors and a visiting child.
- **Events** (`events.js`):
  - scripted milestones in trigger windows: coming home, insurance, first vet, first night, food change, second vaccine, visitors and a child, fear period, first walk, car journey, the parvovirus drill, teething week;
  - emergent events from the model: accidents, chewing, crying, zoomies, hard mouthing, bin raids, hazards, night wakings and more;
  - triage cards with costs, where "Phone the vet" is always available and never penalised.
- **Body language** (`bodylang.js`): a pose, layered ear, eye, mouth, tail and weight signals, the warning ladder (rung 0 to 5), and plain captions. The UI only draws what `getView()` returns.
- **Schedule** (`schedule.js`):
  - policies that play the puppy: the careful carer, the routine plan with seeded slips, and a neglect policy used only in tests;
  - the quick trial: three key days at 8, 10 and 13 weeks, with time skips in between;
  - live-mode catch-up while the app was closed.
- **Scoring** (`scoring.js`, spec 9): the player is compared with the careful carer on the same seed, difficulty, scripted events and trial shape. The four parts are welfare, decisions, responsiveness and learning. Each part is turned into a plain line, and no single number is shown.
- **Telemetry** (`telemetry.js`, spec 10): builds the end-of-scene event objects. It never sends anything itself.

The puppy never dies, is never hurt and never shows injury (spec 1.3). Illness happens off-screen, and the puppy comes home "tired but recovering". The content test scans every data file, pose, label and line for words about death, injury and blood.

## Public API

Import from `features/sim/index.js`.

```js
import { createSim, deserialize, startQuickTrial, nextKeyDay, scoreTrial, loadSimData } from "./features/sim/index.js";

const data = await loadSimData();                      // optional: fetches content/en/sim/*.json, or falls back to the bundled copy
const sim = createSim({ seed: 1234, ageDays: 56, difficulty: "realistic", breed: "lab", traits: {}, data });
sim.on("decision", (card) => showCard(card));          // a card wants an answer
const r = sim.step(1);                                 // advance minutes -> { minutes, stoppedBy }
sim.act({ type: "takeOut", together: true });          // a player command -> { ok, line, reason?, ... }
const view = sim.getView();                            // plain object for the UI (below)
const saved = sim.serialize();                         // plain JSON, exact resume
const again = deserialize(saved, { data });
```

### `createSim(opts)`

| Option | Meaning | Default |
|---|---|---|
| `seed` | Integer. Same seed, same options and same commands give the same result on every device | `1` |
| `ageDays` | Age at the start, at least the first key day's age | `56` (8 weeks) |
| `difficulty` | `gentle`, `realistic` or `live` (`difficulty.json`) | `realistic` |
| `breed` | An id from the app's `BREEDS`; sets size and the energy prior (`breeds-traits.json`) | `default` |
| `traits` | Override any of `energy`, `sensitivity`, `sociability`, `independence`, `foodDrive` (0 to 1), or `size` | drawn from the seed and breed |
| `mode` | `quick`, `keyday` or `live`. In live mode cards never stop the clock. The `live` difficulty always runs in live mode | `quick` |
| `month` | 1 to 12, for weather | `3` |
| `startMinute` | Minute of the day the sim starts | `420` (07:00) |
| `name` | The puppy's name, used in lines | `""` ("Your puppy") |
| `data` | Prepared or raw data (`loadSimData()`, or `{ ages: <json>, ... }`) | bundled `SIM_DATA` |

### Methods on the sim

| Method | Returns | Notes |
|---|---|---|
| `step(minutes)` | `{ minutes, stoppedBy }` | Advances up to `minutes`. Outside live mode it stops early when a card opens (`stoppedBy: "decision"`), so the UI can pause. Live mode never stops |
| `stepTo(t)` | same | Up to simulated minute `t` |
| `act(action)` | `{ ok, line, reason, ... }` | One player command (spec 7.2). If `ok` is false, `reason` says why, for example `asleep`, `notHome` or `night`. Some commands return a `result`, such as the training gain |
| `availableActions()` | `string[]` | The commands that make sense now (for the action bar) |
| `getView(opts)` | plain object | See the next section. `opts.indicators` overrides the indicator level |
| `cardView()` | object or `null` | The open card: id, title, text, options and their costs. Grades are never shown before the answer |
| `on(type, fn)` / `off` | unsubscribe fn | Events: `decision`, `decided`, `event` (log entries), `condition`, `line`, `day` |
| `serialize()` | `{ format: "trialrun-sim", v, state }` | Plain JSON. About 110 KB after a week with a busy careful carer (most of it is the capped log and the input record) |
| `hash()` | string | FNV hash of the state, for tests and bug reports |
| `invariants()` | `string[]` | Empty when every need is in range and nothing is NaN |
| `canRewind()` | boolean | Gentle only: whether a rewind is left today (the UI keeps the snapshots) |

Module functions:

| Function | Use |
|---|---|
| `deserialize(saved, { data })` | Loads a save, running `migrateSimState` first |
| `migrateSimState(state)` | Upgrades an older state shape in place. It throws on a save from a newer version or one that is not a sim save |
| `replay(opts, inputs, untilT)` | Rebuilds a run from `sim.s.inputs` (the command record). Used for What if, bug reports and golden tests |

### Commands (`act`)

| Group | Commands |
|---|---|
| Moving and carrying | `goTo {room}`, `carry`, `carryOut`, `takeOut {together}`, `openDoor` / `closeDoor {door}` |
| Food | `feed`, `water`, `closeBin` / `openBin` |
| Rewards and attention | `mark`, `reward {kind, delaySec, marker}`, `attend`, `ignore`, `redirect`, `giveChew`, `stroke`, `pat`, `play {minutes, kind}`, `endPlay` |
| Training and settling | `train {cue, method, reps, markerDelaySec}`, `handle {area, seconds, treats, stopIfWorried}`, `putMat` / `pickUpMat`, `crate {close}`, `bedPlace {place}` |
| Alone time | `leave {minutes, chew, lowKey}`, `comeBack` |
| Accidents | `interrupt`, `clean {product}` |
| Things to avoid, modelled honestly | `tellOff`, `pushAway` |
| The home | `fixHazard {hazard}`, `puppyProof`, `tidy {item}`, `radio` |
| Nights | `nightTrip {calm}`, `comfort`, `ignoreCry`, `playAtNight`, `wakePuppy` |
| Outside and people | `expose {category, intensity, minutes, canRetreat, paired}`, `soundsPractice`, `walk {minutes, sniff, quiet}`, `briefVisitor`, `childJob`, `stepIn`, `giveSpace`, `endVisit` |
| Health | `vaccinate`, `worm`, `fleaPlan`, `phoneVet` |
| Cards | `decide {option}` |

The full list, with the default for every parameter, is `ACTIONS` in `actions.js` together with `actionDefaults` in `tuning.json`.

## How the UI uses `getView()`

`getView()` returns a fresh plain object every call. It is safe to keep, compare or post to a worker. It holds no hidden model values beyond what the indicator level allows.

```text
{
  v: 1,
  clock:      { t, day, keyDay, minuteOfDay, time: "07:08", isNight, ageDays, ageWeeks, weather: { kind, warm, bad } },
  puppy:      { name, room, behaviour, behaviourLabel, since, asleep, awakeAtNight, inCrate,
                pose, layers: { ears, eyes, mouth, tail, weight, tailWag }, signals: [{ id, caption, durationSec }],
                ladderRung, valence, arousal, cutaway, describe, size, breed, ageWeeks },
  indicators: { level: "full" | "hints" | "off", meters: [{ id, label, band }] | null, bubbles: [...], captions },
  log:        { lastWee, lastPoo, lastMeal, lastTrip, lastDrink, awakeFor, asleepFor, aloneToday, accidentsToday, mealsToday },
  world:      { doors, mat, bowlFood, waterDown, binOpen, radioOn, chewToys, items, hazards, visitor, noise, scentLeft },
  player:     { room, away, asleep, awayFor },
  activity:   { kind, endsIn } | null,
  decision:   cardView() | null,
  lines:      [{ t, text }],          // the last few change lines ("Stress down a little: ...")
  actions:    ["takeOut", "feed", ...]
}
```

- **Drawing.**
  - `puppy.pose` picks the base drawing: `lieAsleep`, `sit`, `stand`, `playBow`, `crouch`, `squat`, `zoomies` and so on.
  - `puppy.layers` change parts of it: ears forward, flat or back; eyes soft, wide or whale eye; tail high, neutral or tucked, plus the wag type; weight forward or back.
  - `puppy.signals` are short-lived cues the drawing should show for `durationSec`, such as a yawn, a lip lick, circling or nose down.
  - `ladderRung` 1 or more means the puppy is uneasy. The drawing should make it readable, and the screen reader gets `describe`.
- **Indicators** follow the difficulty (`bodylang.json` `indicatorLevels`):
  - `full` shows meters as words ("fine", "getting there", "now") and thought bubbles;
  - `hints` shows bubbles only when something needs attention soon;
  - `off` shows nothing.

  The player can turn them up in settings. Scores are never affected, because accessibility settings never reach `scoring.js`.
- **Puppy log.** "Minutes since the last wee" and so on: what a real owner would know. Show it as minutes or hours, not as needs.
- **Rooms.** `puppy.room` and `player.room` are room ids from `rooms.json`. Each room lists its doors, toilet spots and objects. The existing `puppy/room.js` scene can draw one room at a time, with the puppy in it when `puppy.room === player.room`.
- **Cards.** When `decision` is not null, show it. In quick and key-day modes, `step()` has already stopped. Answer with `act({ type: "decide", option })`. "Phone the vet" is always one of the options on a health card, and `phoneVet` is always in `actions`.
- **Wording.** Labels, captions, card text and lines are English in the data files (and a few change lines in `actions.js`; see the checklist). The UI should not build sentences from the view's ids.

### A frame loop

```js
function frame(realMs) {
  if (!paused && !sim.cardView()) {
    const minutes = minutesFor(realMs, pace);  // for example 1 simulated minute per 0.5 to 2.6 real seconds (Pace setting)
    const r = sim.step(minutes);
    if (r.stoppedBy === "decision") paused = true;
  }
  draw(sim.getView());
  save(sim.serialize());                       // on every simulated minute and on visibilitychange / pagehide
}
```

## Quick trial: key days and time skips

Spec 3.11. The trial is three key days, each played live from 07:00 to the next 07:00, joined by time skips that run on the player's routine plan.

| Step | Age | Engine call |
|---|---|---|
| Key day 1 | 8 weeks (56 days) | `startQuickTrial({ seed, difficulty, breed })`, then `step` and `act` through the day |
| Planner | | Show `schedule.json` `planOptions` (toilet, alone, new things, night, training, food change). Build a `plan` object |
| Time skip | about 2 weeks | `nextKeyDay(sim, plan)` returns `{ keyDay, summary }`. `summary` is the "What happened" card: accidents, wees outside, night wakings, alone minutes from and to, socialisation confidence, hold skill and the habit changes |
| Key day 2 | 10 weeks (70 days) | `step` and `act` |
| Time skip | about 3 weeks | `nextKeyDay(sim, plan)` |
| Key day 3 | 13 weeks (91 days) | `step` and `act` |
| Result | | `nextKeyDay(sim, plan)` returns `null`. Then `scoreTrial(sim)` gives `{ parts, grades, days, lines, carerWelfareShare, mode }` |

- **Time skips run at full speed.** A two-week skip is about 20,000 minutes, roughly 100 to 200 ms. Cards that come up during a skip are answered by the plan, recorded as `auto` and not graded.
- **The careful carer replays the same shape.** The engine records the trial's shape (key days, played minutes, skips) in `sim.s.trialShape`. `scoreTrial` replays it with the careful carer on the same seed, so a trial the player ended early is compared fairly. The baseline takes about 200 to 450 ms for a whole trial. The spec says to run it "after each key day", so it can run while the summary card is up.
- **Only played time is scored.** Welfare, responsiveness, decisions and learning count the key days only. The skips show their consequences in the "What happened" card and in the state the player meets on the next key day.

`runQuickTrial(opts, policy, plan)` plays a whole trial with a bot policy. It is used by the tests and the playground.

## Live mode

Spec 3.12. The same model on the real clock, at the puppy's real age.

- Create with `createSim({ seed, mode: "live", startMinute, ... })`. Cards never stop the clock. Unanswered cards expire kindly after `liveCardExpiresMinutes` (`events.json`).
- `momentsForDay(sim, plan)` gives today's planned moments from the routine plan (`schedule.json` `routinePlan.moments`): `[{ k, t, windowMinutes, command }]`. These replace today's fixed `MOMENTS` in `features/trial/live.js`. Each moment maps to a sim command, and the plan can be edited.
- **When the app opens**, call `liveCatchUp(sim, untilT, answers, plan)`:
  - `untilT` is the simulated minute for now;
  - `answers` are the moments the player answered from notifications (`[{ k, t }]`).

  A moment counts only if it was answered inside its window, which matches today's behaviour. The model then plays the puppy forward minute by minute. A missed trip does not cause a fixed accident: the bladder decides. Catching up 7 days takes about 40 to 80 ms. The test "live catch-up of 7 days in one go equals stepping minute by minute" checks this.
- **Night wakings** come from the model (the night bladder curve). Answering a night notification inside its window counts as a calm night trip.
- **Notifications** stay tied to planned moments plus the model's night wakings. The engine never produces "your puppy is sad" messages.

## Data files (`www/content/en/sim/`)

Every file is `{ type: "sim-<name>", version, about, items: [...] }`, following `docs/ARCHITECTURE.md`:

- every item, and every nested object with an `id`, has `status: "draft"`, `reviewer: ""` and `reviewedAt: ""`;
- every number has `tag` (`S`, `RT` or `GA`) and `sourceIds` (ids in `sources.json`). The field is not called `sources`, because in the app's content convention (`docs/content-review.md`) `sources` is a list of `{ title, url }` that CI checks for https links. The links themselves are in `sources.json`, one item per source;
- `note` explains game assumptions in plain English.

`tests/sim/content.test.mjs` checks all of this. `tests/structure.js` passes on the content as well.

| File | Holds |
|---|---|
| `ages.json` | Curves by age in days: bladder interval awake and at night, awake spell, sleep need, meals per day, socialisation weight, fear periods, teething, exercise guide |
| `needs.json` | Rates and thresholds for every need, meals, drinks, night timing, night waking and resettling |
| `learning.json` | Learning rates, timing windows, extinction, punishment effects, habits, scent, alone tolerance, handling, crate, socialisation |
| `traits.json` | The five traits, their priors, sizes, and the debrief line |
| `breeds-traits.json` | Only `energy` and `size` per breed (spec 3.2). The exercise need N stays in the app's `BREEDS` |
| `behaviours.json` | Behaviours with utility terms, blocks and poses, and the selection settings |
| `bodylang.json` | Poses, layers, signals, the warning ladder, valence, indicator levels, meter bands and bubbles |
| `rooms.json` | Rooms, doors, toilet spots (including `outAndAbout` for walks, vet visits and outings), objects |
| `hazards.json` | Hazards, how they are found, the fix, the health card they lead to |
| `events.json` | Milestones, the director, emergent events, conditions, triage cards with graded options, "Phone the vet" |
| `difficulty.json` | Gentle, Realistic and Live: forgiveness, indicators, rewinds, the careful carer's welfare par |
| `social.json` | Socialisation categories and exposure settings |
| `schedule.json` | Day start, meal times, the routine plan (live moments), planner options and slips, the careful carer's routine, key days, the time-skip summary |
| `scoring.json` | Grade bands, part weights, floors, the learning habits, certificate lines |
| `world.json` | Weather by month, trip failure in bad weather, deliveries, household, visitor styles, the child, the vet visit |
| `tuning.json` | Engine constants that are not curves: action defaults, night comfort, crate, handling, exposure, vet and swallow chances, cooldowns and so on |
| `sources.json` | The 77 sources (S1 to S77) cited by the other files |

`defaults.generated.js` is a bundled copy of all of these, so the engine works with no fetch (in tests, the single-file build, and offline before the cache is warm). After any change to the JSON, run `node tools/sim-bundle-data.mjs`. The content test fails if the bundle is stale (`--check` mode).

## Tests

```sh
node --test tests/sim/*.test.mjs                 # 200 seeds for property tests (spec 11.3), about a minute on 4 cores
SIM_SEEDS=20 node --test tests/sim/*.test.mjs    # quick local run
```

| File | Covers |
|---|---|
| `determinism.test.mjs` | Same seed, same hash. Save and load mid-day equals not saving. Round trip. Input replay. Live catch-up equals stepping. Live never pauses. Invariants every minute. `getView` is plain |
| `content.test.mjs` | File list, content conventions, tags and sources, curves, breeds (energy and size only), the bundle is current, kindness word scan, every option graded |
| `properties-toilet.test.mjs` | Routine vs neglect. Reward timing. Punishment. The bladder interval by age. Rain trips |
| `properties-behaviour.test.mjs` | Night waking and sleeping through. Sleep hours. Overtired mouthing. Alone tolerance. Socialisation in the sensitive period. Never dies or is injured |
| `properties-scoring.test.mjs` | The careful carer passes. Luck does not change grades. Decisions are graded on the choice only. "Phone the vet" is never penalised. A whole quick trial |
| `performance.test.mjs` | 7 days (10,080 steps) in well under a second, with the numbers printed |

Each property test prints a `# name {json}` line with its measured numbers.

## Integration checklist (after the restructure)

The engine is behind a new flag and replaces the hour-by-hour trial only when the flag is on. The off path stays exactly as it is.

1. **Flag.** Add `sim2: false, // the realistic minute-by-minute puppy simulation` to `DEFAULTS` in `core/flags.js`, and the same under `flags` in `www/config.js`.
2. **Module slot.** Add a `/* sim */` heading in `main.js`. Under it, add one import line per engine module, as the payments slot does, because `tests/structure.js` checks that every module in `www/js/app` is imported from `main.js`. The lines look like `import * as simEngine from "./features/sim/engine.js"; M.simEngine = simEngine;`, for each file in `features/sim/`, including `index.js` and `defaults.generated.js`. Then add a thin UI module, for example `features/trial/sim-view.js`, in the same slot. The engine itself registers nothing and touches no DOM. `features/sim/package.json` (`{"type":"module"}`) is only there so Node runs the tests. Browsers ignore it, and it is not in the offline list.
3. **Content.**
   - The engine can load its data itself, with `loadSimData()` or the bundled copy.
   - To use the app's per-locale fallback instead, register `onContent("sim/<name>", ...)` for each name in `DATA_FILES` and pass the collected object to `createSim({ data })`. `core/content.js` fetches `content/<locale>/sim/<name>.json` unchanged.
   - `scripts/build-single.mjs` only inlines `content/en/*.json` (not subfolders). In the single file, rely on the bundled `defaults.generated.js`, which esbuild includes. It adds about 145 KB unminified.
4. **Content review.** `scripts/content-review.mjs` and `tests/structure.js` read only the top level of `content/en/`, so the sim files are not in the review packs yet. When they are, add the `sim/` files to `features/review-plan.js`:
   - `ages`, `needs`, `learning`, `behaviours`, `bodylang`, `events` and `hazards` go to a vet and a behaviourist, and block launch;
   - `rooms`, `world` and `schedule` labels go to a native speaker;
   - `tuning`, `scoring` and `difficulty` are game settings, like `prices.json`.

   `sources.json` items already have `title` and `url`, and every item's `seen` is `false` until someone opens the page.
5. **Offline list.** Run `npm run sw`. `tests/structure.js` currently fails, as expected, because the new files are not yet in `sw.js` and the sim modules are not yet imported from `main.js`. Steps 2 and 5 fix both.
6. **What it replaces.** Each existing piece keeps working while the flag is off.

   | Existing code | Replaced by, when `sim2` is on |
   |---|---|
   | `features/trial/quick.js`: `tick()`, `act(kind)`, `accident`, `chew`, `isNight`, `isNapping`, the five meters `m.food`/`toilet`/`play`/`company`/`rest`, `syncTimer`, `trialTotals` | `sim.step()` driven by a frame loop at the Pace setting, `sim.act({ type })`, the model's own accidents and chewing, `getView().clock`, `getView().indicators`, `scoreTrial()` |
   | `features/trial/events.js`: `EVENTS`, `chooseEvent`, `nightOpts`, the `evdone` action | Cards from `events.json` through `sim.cardView()` and `act({ type: "decide" })`. Night cards come from the model's night wakings. Grades come from the rubric |
   | `features/trial/live.js`: `MOMENTS`, `liveBuild`, `liveAdvance`, `liveMiss`, `liveRespond`, `liveDaySum` | `momentsForDay()` (the editable routine plan), `liveCatchUp()` on resume, `sceneSummary()` for the day summary. Reminders (`features/trial/reminders.js`) keep scheduling from the planned moments, plus the model's night wakings |
   | `features/trial/view.js`: `metersHtml`, `ledgerHtml`, `liveMood`, `updateLive`, `vTrial` | Draw from `getView()`: the pose, the signals and the indicator level. The ledger comes from `sim.s.ledger` |
   | `features/trial/live-view.js`: diary and today lists | The day's log events, `sceneSummary()` and the planned moments |
   | `features/puppy/room.js` (`sceneHtml`, `dogPlace`, `homePose`, the drag tray) and `features/puppy/drawing.js` (`puppy`, `dogBody`) | Keep the drawing. Map `puppy.pose` and `puppy.layers` onto `dogBody` variants, and map `world` (doors, mat, bowls, items, hazards) onto the scene. The tray's drag targets become `act` commands |
   | `features/puppy/growth.js` (`pupWeeks`, `ageText`) | Unchanged. In the trial, show `getView().clock.ageWeeks` |
   | `features/progress.js` `bestFromTrial`, `features/skills.js` trial evidence | Use the spec 9.2 evidence from `scoreTrial()` and the day records, for example an outdoor preference at least the carer's, or meals on time on one key day. Add new skill sources with `registerSkillSource`. Keep the old `S.best` fields filled from the sim totals (accidents, toilet trips, meals) so existing badges still work |
   | `features/certificate.js` trial lines | `scoreTrial().lines` (plain sentences from `scoring.json` `lines`) |

7. **Saves** (`core/state.js`, under the existing `trialrun.v1` key):
   - Add `sim: null` at the end of `DEF()`. A running sim trial is stored as `S.sim = { save: sim.serialize(), plan, keyDay, snapshots: [...] }`, with up to three rolling snapshots (spec 8.6).
   - In `migrate()`, keep `S.sim` only if `S.sim.save.format === "trialrun-sim"`, and run `migrateSimState` inside a `try`. On failure, set `S.sim = null` and leave `S.trial` untouched, so the old trial still works.
   - Old quick trials in `S.trial` stay as they are. A trial that was running when the flag was turned on finishes in the old engine. New trials use the sim.
   - `S.trial.status` and `S.road.trialDone` keep their meaning, so the Road and badges do not change.
8. **Payments gates.** In `content/en/access.json`, `trial` (the quick trial) is free and `live` needs a pass. The sim quick trial should use the same `trial` gate, and sim live mode should use `live`. No new gate is needed.
9. **Pause and resume.** Save `sim.serialize()` every simulated minute and on `visibilitychange` and `pagehide`. Quick and key-day modes pause on cards and when leaving the app. Live mode never pauses.
10. **Telemetry.** Pass the objects from `sessionStart`, `sceneSummary`, `accidentEvents`, `decisionEvents` and `vetCallEvents` to the existing `track()` when telemetry is on. They hold simulated time and short ids only.
11. **Wording.**
   - The data files hold English labels and lines.
   - `actions.js` builds a few change lines in English ("Stress down a little: ..."), and so does `describe()` in `bodylang.js`. Move these to `strings-sim.json` through `addStrings("sim")` before translation.
   - For other locales, translate `content/<locale>/sim/*.json` item by item. Numbers fall back to English by id.
12. **Accessibility.** `describe` gives a one-line description of the puppy for screen readers. The indicator level can always be raised in settings, and it never changes scores.

## Changes from the spec, and what is not built yet

Changed, with the reason:

- **Welfare share counts awake minutes only.** Asleep minutes are left out, because a sleeping puppy always counts as fine, and that made neglect look almost as good as care. The spec defines it as the "share of minutes with no urgent need and stress under 40".
- **The careful carer's welfare par** is per difficulty in `difficulty.json`: 0.9 for gentle, 0.85 for realistic and live. The test checks "at least 90% of its own par in every seed" (spec 11.3).
- **"Phone the vet" scores as best** on every card. Cards answered by the plan during time skips are marked `auto` and not graded.
- **Learning is measured over played time only.** In a quick trial that means the key days, because the skips run on the plan. Alone tolerance counts up to 60 minutes (`aloneToleranceCountUpToMinutes`): beyond that, small ups and downs said more about luck than about the player.
- **Responsiveness has a floor of 5 minutes**, so a median of 0 against 1 minute does not swing the grade.
- **New engine rules:**
  - alone tolerance is capped at the adult maximum;
  - a toilet trip has its own lower wee threshold (`gardenWeeOnTripFrom`), so trips succeed in the right proportion;
  - an exhausted puppy (sleep pressure over 95) sleeps even when aroused or worried;
  - a puppy out with you (walk, vet, outing) can wee on grass, which is neither an accident nor a garden habit.
- **The careful carer and the plan player** see only what an owner can see (`observe()`: signals, the Puppy log, body language), never the hidden needs.
- **`tuning.json`** is an extra data file for engine constants that are not curves, so no number lives in code.
- **`breeds-traits.json`** keeps only energy and size, as the spec asks. The exercise need N stays in `BREEDS`.

Not built yet:

- **The groomer milestone.** Handling tolerance is modelled, but there is no groomer card.
- **The fireworks-season chapter.** Sound practice and noise sensitivity exist, but there is no fireworks night event.
- **The UI.** Drawing, gestures, the planner screen, the debrief and "What if?" belong to the app. The engine provides what they need: `getView`, `replay` and the summaries.
- **Rewind in Gentle.** `canRewind()` and the daily count are in place, but snapshot keeping is left to the UI.
- **Telemetry for hints, marks, debrief, settings and performance** (`sim_hint`, `sim_mark`, `sim_debrief`, `sim_setting`, `sim_perf`). These are UI events.
