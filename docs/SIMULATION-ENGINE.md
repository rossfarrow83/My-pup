# The puppy simulation engine

The engine behind the realistic trial. The design is in `docs/simulation-spec.md` (in the business repository, `trial-run-business/docs/`). This file covers how the engine is built, how to call it, what the data files hold, and how to wire it into the app.

- **Code:** `www/js/app/features/sim/`. Pure ES modules. No DOM, no timers, no `Date`, no `Math.random`, no dependencies.
- **Numbers:** `www/content/en/sim/*.json`. Every tunable number is there, tagged S (sourced), RT (rule of thumb) or GA (game assumption), with source ids where it has them.
- **Tests:** `tests/sim/*.test.mjs`. Run them with `node --test tests/sim/*.test.mjs`. They need Node 18 or later and nothing else.
- **Playground:** `tools/sim-playground.html`. Serve the repository root (for example `npx serve .`) and open `/tools/sim-playground.html`. It runs a day with a policy and prints the log, or runs a whole quick trial and prints the score. It is a tuning aid, not part of the app.

The app's screens for it are in `www/js/app/features/simui/`, behind the `sim2` flag, which is **on by default**: the simulation is the trial for everyone starting one. See "The app screens" near the end, and "The default trial, and switching it off".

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
const alt = replayFrom(dayStartSave, inputs, untilT, { words }); // What if?: replay recorded inputs from a snapshot
```

`createSim`, `deserialize` and `replayFrom` take `words(key, vars)` for the engine's own lines (the app passes `t()` from `core/i18n.js`). Without it, the bundled English copy of `strings-sim.json` is used.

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
- **Wording.** Change lines and descriptions come from `strings-sim.json`. Labels, captions and card text are in the data files, in English, with translations in `content/<locale>/sim/` laid over them when the app loads (see Wording below). The UI should not build sentences from the view's ids.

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
| `scenarios.json` | The ten life scenarios (plan item B2): their beats (cards), triggers, practice-room set-up, outcome measures, carry-forward effects and rules for gentle scenes, with the game assumptions and questions for the behaviourist (summary in `docs/scenarios-review.md`) |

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
| `evidence.test.mjs` | Skills evidence: the careful carer earns it, neglect does not, telling off loses the kind-handling items, every hazard fixed is puppy-proofing |
| `scenarios.test.mjs` | The ten life scenarios: good handling beats poor on each scenario's own outcome, the careful carer handles each one well and leaves no carry-forward effect, random choices never hold the day up, "Phone the vet" on every card, comfort at night, fireworks shown gently, all ten come up in a quick trial the carer still passes. `SIM_SCENARIO_SEEDS` sets the seeds (default 60) |

Each property test prints a `# name {json}` line with its measured numbers.

## The app screens (`features/simui/`, flag `sim2`)

The engine is wired into the app behind the `sim2` flag, **on by default** (`sim2: true` in `www/config.js` and in `DEFAULTS` in `core/flags.js`). With it on, the Puppy tab's trial view is the simulation for new trials. A trial that was already running in `S.trial` (an hour-by-hour quick or live trial from before the switch) finishes in the old view. A person who chose a kitten (`cats` flag) keeps the kitten trial. With `sim2: false`, everything is as before the simulation: the hour-by-hour trial, and none of the simulation is loaded.

| Module | What it does |
|---|---|
| `store.js` | `S.sim`: the engine save, the day-start snapshot (rewind, What if?, failed-save fallback), the plan, settings and counts. Starts quick and live trials, runs skips (`nextKeyDay`), "Finish the day on your plan" (`finishDay`: the plan player, its card answers marked `auto`), live catch-up, undo (5 s), rewind (1 hour back, Gentle), What if? (`replayFrom` the day start with one decision swapped) and scoring (`scoreTrial`, then fills the old `S.trial`, `S.best` and `S.road.trialDone` so the Road, badges and certificate keep working). Saves every 2 s and on pause, `visibilitychange` and `pagehide`, and checks the save landed. |
| `rig.js` | The puppy as an SVG rig: poses blended with transforms only; layered signals (yawn, lip lick, blink, head and body turn, whale eye, tucked tail, paw lift, crouch, freeze, growl, play bow, loose wiggle, nose down, circling); breathing, wag, leg swing and bob. Reduced motion: instant changes, no cycles, signals held twice as long. The root carries `data-pose` and `data-signals` (what is showing now). |
| `scene.js` | Kitchen, living room, hall, garden and (at night) bedroom: objects as buttons (bed, bowls, bin, doors, gate, radio, mat, chew, ball, chewable items), hazards with their fix, rain, night, visitors, noise captions, the rooms bar. |
| `play.js` | The play screen and the `requestAnimationFrame` loop (with the `bigRoom` flag, `features/bigroom` draws the room next door through the screen parts `simHouse` and `simRefresh`, drawing only: `docs/bigroom.md`): 1 simulated minute a second at Normal pace (0.5 Slow, 2 Fast), 8 a second through naps and time away, 30 through quiet nights; it stops for cards, training, walks, pauses and the session question. After every action, a line says what changed and why, with small habit chips and a lesson link. Lure training with Yes! timing feedback (scaled by timing help and the measured screen delay); walks on the lead (six moments); toilet moments that wait for Yes!/Reward. |
| `controls.js` | Every gesture is also a button and a key. Long-press the puppy (hold time in settings) to carry, with snapping drop targets; tap to describe (over the room, no layout shift); double-tap to pat; slow move to stroke; flick the ball to throw, back and forth to tug; drag the treat up or down to lure a sit or down; drag bar items (bowl, chew, ball, treat) into the room. Keys: O out, S stroke, T throw, G tug, D drop it, L train, R reward, V vet, P focus the puppy, Space Yes!, arrows lure, Esc pause, Ctrl+Z undo, F/A on walks. |
| `hints.js` | Just-in-time coaching on the first key day, one step at a time, and help when stuck (an urgent need ignored, long idle, drops on nothing, late marks): look, then a hint, then "Show me". Hints setting: off, some, lots. |
| `debrief.js` | End of day: the timeline strip and list (routine counted on one line), "Why?" chains for accidents and upsets, three things that went well and one to try (with lessons), habit changes, costs, What if? for each decision; then the planner (six choices used in the skip), the skip summary, the next key day, and the result, which ends with the hour-by-hour trial's go-ahead question ("Do you still want this breed?": yes, another breed, not yet), kept where that trial keeps it (`S.trial.decision`). |
| `practice.js` | A room where nothing counts: the signal gallery (with slow motion), poses, a timing trainer that measures screen delay (saved as `latencyMs`, at most 120 ms), and the gesture table. |
| `scenarios.js` | The life scenarios in the practice room: the list (open once met in a trial), one scenario played on its own with "Phone the vet" always there, the why and lesson link for each choice, and the report; "May be harder later" on the debrief and result. |
| `settings.js` | Difficulty (Gentle, Realistic; Real-life live is the live mode), indicators (auto, always, hints only, off), hints, pace, motion, hold time, timing help, describe, captions, vibration, left-handed, one-handed, pause when I leave, simpler screen. Shown in play and in Me. Settings never change a grade. |
| `feedback.js` | Live regions (polite and urgent), haptics (`@capacitor/haptics` on native, `navigator.vibrate` on the web, only when switched on), reduced motion, telemetry. |
| `view.js` | Registers the trial view, clicks, keys and the Me card; mounts the loop after each render; sends the day's telemetry. |
| `reminders.js`, `share.js` | Live trial reminders from the simulation's moments, answering moments, and the shared-household host (below). |
| `skills.js` | The simulation's skills evidence and badges (below). |
| `load.js`, `all.js` | Loading the simulation only when it is used (below). |

**Numbers.** Every UI number is in `tuning.json` item `ui` (GA): speeds, session lengths, hold and drag thresholds, undo window, lure and walk timings, the hint ladder.

**Wording.** `content/en/strings-sim.json`, loaded with `addStrings("sim")`. The engine's own lines (`sim.line.*`, `sim.ledger.*`, `sim.note.*`, `sim.describe.*`, `sim.meter.*`) go through the app's `t()`; in Node the engine uses the bundled English copy (`words.js`). The UI's keys are `sim.ui.*` and `sim.reason.*`. Card titles, options and "why" texts are in `events.json`, and the other text people see in the data files (hazards, rooms and spots, body-language captions, bubbles, plan options, debriefs, result lines) in theirs.

**Translations of the data's text.** `content/<locale>/sim/<file>.json` (for the files in `SIM_TEXT_FILES`, `features/sim/data.js`) holds only the text fields named in `SIM_TEXT_KEYS`, at the same place as in the English, with the ids they belong to. `simui/load.js` calls `loadSimText(locale)` (`simui/store.js`) as the simulation loads, before its screens are drawn, which fetches them and calls `useSimData(localiseSimData(SIM_DATA, text))`; the engine then uses that data as its default. Numbers, ids and rules always come from the English, so a translation cannot change how the puppy behaves or a seed's outcome. A missing file or field stays English. Node (tests, bots) and the single-file build use the English. `tests/structure.js` checks each translation is complete, keeps the placeholders and holds no numbers or rules. German and Welsh are translated (draft).

**Quick trial (key days and skips).** `startSimTrial({ mode: "quick" })` makes key day 1 (8 weeks). Each key day is played live from 07:00 (or finished on the plan), then the debrief, the planner, `nextKeyDay(sim, plan)` (the plan runs minute by minute to the next key day: 10, then 13 weeks) and the skip summary. After key day 3, `scoreTrial` and the result.

**Live trial.** `startSimTrial({ mode: "live", days })` starts at the real time of day. The clock follows the real clock; on return, `liveCatchUp` runs the missed minutes on the plan (with the moments the person answered) and a card says what happened. Today's moments show under the play area with "Do it now" during their window. Live never pauses for cards.

**Saves.** `S.sim` holds the engine save (about 30 to 40 KB after a key day) and the day-start snapshot (about 7 KB). `migrate()` keeps a sim trial only if its save reads; otherwise it goes back to the day-start snapshot, and failing that the sim trial is dropped and `S.trial` carries on. Accounts upload the whole of `S`, so the sim save goes with it.

**Payments.** Unchanged gates: the live choice and its start button carry `data-mode="live"` (the `live` gate); the quick trial uses the free `trial` gate.

**Telemetry** (no names, free text or wall-clock times): `sim_session_start`, `sim_session_end`, `sim_scene_summary`, `sim_scene_extra`, `sim_accident`, `sim_decision`, `sim_vet_call`, `sim_mark`, `sim_hint`, `sim_debrief`, `sim_setting`, `sim_perf`.

**Tests.** `tests/sim-ui.js` (Playwright, sim2 on; port 5211 or `SIM_UI_PORT`; screenshots to `tests/shots/sim/` or `SIM_SHOTS`), in CI after the engine's node tests; it also covers live reminders and the kitten's. `tests/sim-default.js` runs the key flows with the shipped config, the upgrade from hour-by-hour saves, and `sim2: false`. `tests/lib/sim.js` plays a quick trial from the set-up screen to the result for the suites whose main flow goes through the trial (smoke, de, cy).

### Loading only when used

`main.js` imports `features/simui/load.js`, not the simulation itself. With `sim2` on for a puppy, `load.js` asks for `strings-sim.json` and loads `simui/skills.js` (the skills evidence and badges, with `sim/evidence-ids.js`) with the content, before the first screen; it imports `simui/all.js` (every other `features/sim` and `features/simui` module, about 190 KB on the wire with the bundled data) after the first screen, when the browser is idle or at once when the Puppy tab, a simulation trial's certificate or the replay is opened, which show a loading state until then. Its boot hooks run when it has loaded (see "Lazy loading" in `docs/ARCHITECTURE.md`). With `sim2` off, or in the kitten course, none of it is fetched (`tests/structure.js` checks both ways). If the import fails (offline before it was cached), the old trial carries on. `features/sim/migrate.js` (the save check `core/state.js` needs) is always loaded. The single-file build inlines the dynamic import.

### Reminders and shared households

- **Phone reminders** (`simui/reminders.js`). A sim live trial hands its moments to `features/trial/reminders.js` through `remExt.src`: the routine plan's moments still to come (`livePlanned`, store.js) plus the night wakings the model expects over the next two days (`forecastNightWakings`, a muted copy of the sim played forward with every moment answered). Ids, the 60-at-a-time limit, the web notifications and the calendar file (night forecasts left out) are those of the old live trial. On Android the plugin is wrapped by `features/store/native.js`, so every reminder is scheduled with `isExactNotification: false`. An hour-by-hour live trial still running keeps its own reminders. The live play screen shows the Reminders card.
- **Answering a moment** (`simui/share.js`): "Do it now", or the same care from the action bar during the window, records it in `S.sim.live.answered`; it then drops out of the reminders.
- **Shared households** (`liveHouseholds` flag, docs/live-households.md). `features/live/sync.js` talks to the live trial through a host; `simui/share.js` registers the simulation as `lhHosts.sim`. Sharing sends the planned moments and the forecast night wakings (at most 200, ids `YYYY-MM-DD-<key>` and `-nightN`) with a snapshot of the sim save (well under the 300 KB limit); the server's reminders and rota use them as for the old trial. Each phone runs the same seeded simulation and applies answers from other phones at their minute.

### Skills evidence (spec 9.2)

`features/sim/evidence.js` (`simEvidence(player, carer)`) lists what a finished trial earned, from played time only: outdoor preference at least the careful carer's, no punished accident, a gradual food change, every meal on time on a key day (food-pack times within the plan's 30-minute slip), a calm first night, a key day with the sleep the puppy needs (or as much as the carer's puppy), the sit lure faded, mouthing redirected three times without telling off, every hazard fixed, every health card answered well, phoning the vet when needed. `finishSimTrial` keeps each in `S.best.simEv`; `simui/skills.js` shows them on the skills board in place of the old trial's "finished a trial with..." items, and adds two badges (Puppy-proofed, Kind teacher). The old fields (`S.trial`, `S.best`, `S.road.trialDone`) are still filled, so the Road, the other badges and the certificate work as before, and the certificate's "needs met" is the simulation's welfare share. A level already reached is never lost when evidence is replaced (`skills.js`).

### The default trial, and switching it off

The simulation is the default trial: `sim2: true` in `www/config.js`, and the same in `DEFAULTS` in `www/js/app/core/flags.js`, so a build whose config leaves the flag out gets the simulation too.

- **New trials** are the simulation. The Road's trial stop, the certificate's trial line ("needs met" is the simulation's welfare share, then which trial was run: the key days played by the puppy's age, "realistic trial: key days at 8, 10 and 13 weeks old", or a live trial's days and routine moments on time, from `S.trial.simTrial`; the message to a breeder says the same) and the skills board (the simulation's evidence and its two badges, `simui/skills.js`) all read what `finishSimTrial` leaves in `S.trial`, `S.best` and `S.road.trialDone`.
- **Trials already under way** keep going: an hour-by-hour quick or live trial in a save (`S.trial.status === "running"`) finishes in the old trial view, with its own reminders and hand-over link; after that, the Trial tab offers the simulation. A finished hour-by-hour trial keeps its certificate and "needs met" figure, and skill levels already reached are never lost. `tests/sim-default.js` checks each of these.
- **Switching it off:** set `sim2: false` under `flags` in `www/config.js` (and reload). New trials are then the hour-by-hour trial again and none of the simulation's modules are fetched (`tests/structure.js` checks both ways). A simulation trial already in a save is not lost: it stays in `S.sim` and comes back when the flag is switched on again; the person sees the hour-by-hour trial in the meantime. While it is on hold (`simPaused()` in `simui/load.js`, also when the simulation could not be loaded), the Road, the trial's stop and the Trial tab say "Your realistic trial is on hold" and offer "Start the quick trial" instead of a "Carry on" that would lead nowhere (`road.sim_paused_*`).
- **Tests that are about the hour-by-hour trial** set `sim2: false` themselves, the way tests override the config: `tests/live.js` (all of it), `live-households.js` parts 1 to 3, the "hour-by-hour" blocks of `smoke.js`, `de.js`, `cy.js` and `payments.js` (3b), section 1 of `structure.js`, and the "flag off" checks in `sim-ui.js` and `sim-default.js`. Every other suite runs with the shipped config, so with the simulation. To run a whole suite against the hour-by-hour trial, set `TR_FLAGS='{"sim2":false}'` (`tests/lib/ready.js`).

### Retiring the hour-by-hour trial later

The old trial code stays for now, for saves with an hour-by-hour trial still running and for anyone who switches `sim2` off. Once no save can have one running (a live trial lasts at most 7 days, so a few weeks after the switch is enough, and once nobody needs `sim2: false`), it can go:

- `www/js/app/features/trial/quick.js`, `events.js`, `live.js`, `view.js`, `live-view.js` (the simulation still uses `features/puppy/room.js` for the home room and games);
- `www/js/app/features/handover.js` (the one-phone hand-over of an hour-by-hour trial) and the `OLD` host in `features/live/sync.js`;
- the old trial's wording in `strings.json` (`trial.*`), except `trial.reminders.*` and `trial.live-view.*` keys the Reminders card still uses. Keep `content/en/live-schedule.json`: the push worker (`worker/push/src/messages.ts`) takes its moment labels from it, and the simulation's moment keys are the same (`wake`, `breakfast`, ... `night`; a forecast night waking `-nightN` falls back to the `night` label).
- the `sim2` flag itself (and the "off" paths in `simui/load.js`, `simui/view.js` and `simui/skills.js`), with the hour-by-hour blocks of the tests listed above.

Keep `features/trial/reminders.js` (the reminder plumbing the simulation and the kitten trial use), `features/progress.js` `bestFromTrial` and the `S.trial` fields the certificate reads, or move them first. Keep `migrate()` able to read an old `S.trial` (finished trials stay on certificates).

### Still to do

- **Native-speaker review** of the German and Welsh simulation wording (`strings-sim.json`, `strings-kitten-live.json`, `content/<locale>/sim/`); when the English changes, the structure test fails until the translations follow.
- **The one-phone hand-over** (`#take=` links) is for the hour-by-hour trial; with the simulation, households share through `liveHouseholds`. The "Live sharing is not available right now" panel suggests a hand-over link only with the hour-by-hour trial (`live.fallback.text_handover`); with the simulation (and the kitten trial) it says to take turns with one phone (`live.fallback.text`).

## Life scenarios (`scenarios.json`, `sim/scenarios.js`, `simui/scenarios.js`)

Ten situations every new owner meets: the first vet visit, fireworks and loud noises, car travel, grooming and handling, visitors and children, being left alone, recall in the park, teething, the crate at night and rainy-day boredom. Each is data: a short run of decision cards (beats) with graded options, a "why" and a lesson for each option.

- **Triggers.** A beat with `when` is a milestone like any other (key day and time window; `requires` flags; `maxAgeDays`). A beat with `ref` is an existing card that the scenario builds on (`firstVet`, `carJourney`, `visitorsAndChild`, `teethingWeek`). A beat with `afterMinutes` follows the one before it as a "scene" follow-up, which the director shows ahead of other cards (`afterReturn` waits until you are back from going out; `night: true` may show at night).
- **Effects.** Beats and options use the usual effect ops plus `carry` (a carry-forward effect, optionally scaled by the puppy's sensitivity), `habit`, `if`, `until`, `weather`, `noise` and `nightWaking`; `onShow` effects run when the card appears; `varsFrom` fills a card's placeholders from the state.
- **Carry-forward effects** (`carry` in the file, `state.carry`, 0 to 1) are what poor handling leaves for later: noise sensitivity, travel worry, handling aversion, wariness of children, separation distress, weaker recall, household chewing, crate worry, restlessness. Each one raises the peak of later exposures in its categories (`peakAdd`), adds worry at bedtime apart from you (`nightStressAdd`) or shifts the state once (`state`). The debrief and result list those over `rules.carryShowAbove`.
- **Gentle scenes.** Fireworks are `gentle`: for `gentleMinutes` after the first card, the ladder stops at `rules.gentleMaxRung` (a tucked tail) and exposure peaks at `rules.gentleMaxPeak`, so young players never see a terrified puppy.
- **Practice room.** `startScenario({ id, seed })` makes a puppy of the scenario's `practice.ageDays` at `practice.startMinute`, applies `practice.setup` and `practice.flags`, and queues the first beat; no other milestones run. `runScenario(sim, policy)` plays on (stopping at each card for the UI), `scenarioReport(sim)` gives the choices with their "why", the carry-forward effects and the outcome next to the careful carer's on the same seed. The run is never saved.
- **Unlocking.** In the app a scenario opens in the practice room once it has come up in a trial (`state.scen.met`, remembered in `S.sim.scenSeen`), and all ten once a trial is finished.

Every number not from a source is tagged `GA` with a note; each scenario lists its `assumptions` with a question for the behaviourist (`ask`). `docs/scenarios-review.md` is the reviewer's summary. All of it is draft.

- **Scenario packs and pools (the life events, `lifeEvents` flag).** A feature can lay more life scenarios onto the data with `addScenarioPack(raw, pack)` (`sim/data.js`): a new raw object with the pack's items, `pools` and `carry` after the puppy's own; nothing in `raw` changes. A milestone whose `when.pool` names a pool is a candidate: on a day, `planMilestones` picks at most `perDay` of the pool's candidates that are due that day, with a seeded draw (`STREAMS.events`, counter-based, so no other draw moves). A `condition` effect may carry a translatable `label`, shown as `{hazard}` on the health card it opens. `scenarios.js` has an outcome kind `conditions` (how many health conditions it caught). A save whose open card is not in the data (a pack switched off) drops it when loaded (`events.js` `dropUnknownCards`). Without a pack none of this runs and every seed plays exactly as before. The app's packs are registered in `simui/load.js` `SIM_PACKS`; see `docs/life-events.md`.

## Changes from the spec, and what is not built yet

Changed, with the reason:

- **Welfare share counts awake minutes only.** Asleep minutes are left out, because a sleeping puppy always counts as fine, and that made neglect look almost as good as care. The spec defines it as the "share of minutes with no urgent need and stress under 40".
- **The careful carer's welfare par** is per difficulty in `difficulty.json`: 0.9 for gentle, 0.85 for realistic and live. The test checks "at least 90% of its own par in every seed" (spec 11.3).
- **"Phone the vet" scores as best** on every card. Cards answered by the plan during time skips, and by "Finish the day on your plan" (`finishDay()` in `schedule.js`), are marked `auto` and not graded.
- **Card answers are shown in a seeded order** (`cardView()`, `optionOrder()` in `events.js`: the same for a card on a given seed, every time it is drawn), so the best answer is not always first; "Phone the vet" keeps its place. Found by the playtest (`docs/playtest.md`).
- **Cards wait while you are out**: the director shows none while the player is away, and a milestone that comes due then is held until you are back rather than skipped.
- **Learning is measured over played time only.** In a quick trial that means the key days, because the skips run on the plan. Alone tolerance counts up to 60 minutes (`aloneToleranceCountUpToMinutes`): beyond that, small ups and downs said more about luck than about the player.
- **Responsiveness has a floor of 5 minutes**, so a median of 0 against 1 minute does not swing the grade.
- **New engine rules:**
  - alone tolerance is capped at the adult maximum;
  - a toilet trip has its own lower wee threshold (`gardenWeeOnTripFrom`), so trips succeed in the right proportion;
  - an exhausted puppy (sleep pressure over 95) sleeps even when aroused or worried; and one held at the top of the scale (`exhaustedSleepAt`, 100) for `exhaustedAwakeMaxMinutes` (30) falls asleep whatever else is going on (`needs.json`, game assumptions; the playtest found puppies awake at full sleep pressure for up to 16 hours);
  - a puppy out with you (walk, vet, outing) can wee on grass, which is neither an accident nor a garden habit.
- **The careful carer and the plan player** see only what an owner can see (`observe()`: signals, the Puppy log, body language), never the hidden needs.
- **`tuning.json`** is an extra data file for engine constants that are not curves, so no number lives in code.
- **`breeds-traits.json`** keeps only energy and size, as the spec asks. The exercise need N stays in `BREEDS`.

Not built yet:

- **The groomer milestone.** Home grooming and handling is a life scenario (`groomingHandling`); a visit to a groomer is not built.
- **The fireworks-season chapter.** A fireworks evening is a life scenario (`fireworks`, key day 3); a season of several nights is not built.
- **Sound.** Noises are captioned, not played, unless the `soundEngine` flag is on (`docs/sound.md`): then `play.js` hands each view to the sound engine, which plays room and puppy sounds from it (whines, crying, barks, play noises), with rate limits and optional captions, and takes over the panel's captions and vibration switches.
- **Gamepad.** Keyboard, touch, mouse and screen readers are covered; gamepads are not.

## Species: the kitten (`kitSim` flag)

The engine can run another species from data. `prepareData` reads an optional `species` file in the raw data and
attaches the rules registered for its id (`registerSpecies(id, rules)` in `sim/data.js`) as `D.rules`. The engine
asks `D.rules` at a few fixed points (start of a sim, the world, each minute's context, behaviours, the toilet spot,
where home is after the vet, the night and the lights, extra commands, what an owner can observe, body language, the
view, the bots and the learning snapshot for time skips). The puppy has no species file, so `D.rules` is null and
every point does what it did before: seeded puppy runs give the same results. Keep new hooks that way.

The kitten (`features/kitsim/`, data in `content/en/kitsim/`, `docs/kitten-sim.md`) is the only other species so far.
