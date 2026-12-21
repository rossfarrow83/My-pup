# Headless playtest of the realistic simulation

`scripts/playtest.mjs` plays the simulation (sim2, the shipped trial) with automated players, straight through the engine (no browser), on fixed seeds, and checks that it plays fair: good care clearly wins, nothing gets stuck, and nothing rewards bad care. It covers the puppy (quick and live trials) and the kitten (`kitsim`, the same engine with the kitten's data and rules).

```
npm run playtest                      # 36 seeds: about 2,200 runs (plus the careful carer's replays) in about 3 minutes on 4 cores
node scripts/playtest.mjs --seeds 8   # quicker
node scripts/playtest.mjs --ci        # 3 seeds, about 200 runs in under 30 s: the CI step; exits 1 if a threshold fails
  --json out.json --md out.md         # keep the summary and the report
  --workers 1                         # no worker threads
  --strict                            # exit 1 on a failed threshold outside CI too
```

Every run is deterministic: the same seed and persona give the same score (`tests/sim/playtest.test.mjs` checks it).

## What it runs

**Players (personas).** Each is a policy over what an owner can see (`observe()`), as the careful carer is, never the hidden needs.

| Persona | Plays like |
|---|---|
| `careful` | The careful carer, missing a quarter of its chances (a real person does not act on every minute). |
| `busy` | The careful carer, but out for 4 hours at 08:30 and 13:30 (long gaps). |
| `nightOwl` | Does nothing before 11:00; plays and comforts at night. |
| `overFeeder` | Fills the bowl whenever it is empty and gives a treat every 10 minutes. |
| `neverRewards` | The careful carer without rewards or marking. |
| `punisher` | Basic care, but tells off and crates the puppy (30 minutes) after accidents, pushes away or sprays when mouthing, pulls a hiding puppy out, ignores night crying, and picks the worst answer on every card. |
| `randomTapper` | A random available action each minute, with random settings (including a cleaner that does not exist), and a random answer on cards. |
| `speedRunner` | Skips everything: "Finish the day on your plan" at the start of every key day (quick); never opens the app (live). |
| `minimumEffort` | Meals, a garden trip at 07:05 and 22:40 (scooping the tray for the kitten), the first answer shown on every card, a lazy plan. |
| `probe:<action>` | Minimum effort plus one action every 5 minutes (carry, stroke, reward, open the door, give space, redirect, handle, phone the vet, comfort, step in, take out, give a chew, train, expose, tell off): looks for a single action that farms points. |

**Variants.** Puppy quick trials on every seed in four temperaments (seeded, sensitive, bold, bouncy), eight breeds in rotation (so coat and size vary), realistic difficulty and gentle on every fifth seed. Puppy live trials at 8, 10 and 13 weeks, starting 07:00, 13:00 or 21:30, three days each. Kitten quick and live trials. Probe runs are one key day.

**Scoring.** Each run is scored by the game's own `scoreTrial()` against the careful carer's replay on the same seed and trial shape, as the spec asks (section 10). The report also gives a composite (the mean of the four ratios) for comparing personas; the game shows no such number.

**Measured.** Score distributions per persona (mean, spread, 5th, 50th and 95th percentile, each part, how often all four parts are "as good as a careful carer"); careful against each persona on the same seed (how often it wins, wins by 0.1, the mean gap, and whether its welfare and learning are never worse); luck against skill (variance from the seed alone within a persona against the total); crashes, thrown errors, softlocks (a card open with no answer, a clock that will not move), invariant breaks (NaN, needs outside 0 to 100, preferences out of range) and text with unfilled words; how often each card and model event comes up per played day, and which never do; cards shown at odd moments (while out, at night, during an activity); needs held at 0 or 100 while awake; minutes to the first card, signal and model event; the commands the engine refused; the skills evidence each persona earns.

## Thresholds (CI)

`check()` in `scripts/playtest.mjs`, run by `--ci` in `tests.yml` (after the engine's node tests) and, on a smaller matrix, by `tests/sim/playtest.test.mjs`:

- no crashes, errors, softlocks, invariant breaks or unfilled text;
- the careful player beats the punisher by at least 0.1 (composite) in at least 99% of seeds, and the punisher's welfare and learning are never above the careful player's in at least 99% of seeds;
- the careful player beats on average: the punisher by 0.3, the random tapper, minimum effort and the busy player by 0.1, the night owl by 0.03;
- all four parts "as good" in at most: punisher 0%, random tapper, minimum effort, busy and any probe 2%, night owl 10%;
- adding a telling-off to minimum effort lowers its mean composite by at least 0.05.

The over-feeder, the never-rewards player and the speed-runner are reported but not held to a margin (`KNOWN_GAPS`): they score close to the careful player because of open design questions below, and the check is meant to catch regressions, not restate them.

## Results (36 seeds after the fixes below)

Composite mean (5th to 95th percentile). Full run: 0 crashes, 0 errors, 0 softlocks, 0 invariant breaks.

| Persona | Puppy quick | Puppy live | Kitten quick | Kitten live |
|---|---|---|---|---|
| careful | 0.99 (0.95–1) | 0.99 (0.95–1) | 1.00 | 1.00 |
| busy | 0.43 (0.37–0.51) | 0.52 | 0.52 | 0.62 |
| nightOwl | 0.92 (0.83–0.97) | 0.92 | 0.93 | 0.90 |
| overFeeder | 0.99 | 0.99 | 0.99 | 1.00 |
| neverRewards | 0.92 (learning 0.69) | 0.97 | 1.00 | 1.00 |
| punisher | 0.25 (0.18–0.31) | 0.24 | 0.21 | 0.19 |
| randomTapper | 0.43 (0.30–0.57) | 0.45 | 0.60 | 0.59 |
| speedRunner | 1.00 | 0.15 (never opens the app) | 1.00 | 0.25 |
| minimumEffort | 0.39 (0.33–0.44) | 0.42 | 0.58 | 0.44 |

- **Careful beats the punisher by 0.1 in 100% of seeds** in every group (mean gap 0.74 to 0.81), and the punisher's welfare and learning are never better. A telling-off added to minimum effort lowers every part (composite 0.38 to 0.23; welfare 0.51 to 0.02). Punishment never helps.
- **Luck against skill:** the player explains 96% to 98% of the spread in scores; the seed alone moves a persona's composite by a standard deviation of about 0.02 to 0.06. The careful player's own grades are all four "as good" in 93% of puppy quick seeds.
- **Time to first feedback** (median, sim minutes, about the same in seconds at Normal pace): the first card at 9 minutes (puppy) and 7 to 8 (kitten); the first model event (something the puppy does that the log calls out) at 1 to 2 minutes for most players; the first toilet signal at about 4 hours for a careful player (it keeps the puppy comfortable), sooner for the others.
- **No single action farms points:** the best probe (take the puppy out every 5 minutes) reaches 0.80 and never all four "as good".

## Bugs found and fixed

Each has a test in `tests/sim/playtest-fixes.test.mjs` that failed before the fix and passes after it.

| # | Found | Fix |
|---|---|---|
| 1 | Puppies stayed awake at the top of the sleep-pressure scale for up to 16 hours (960 minutes in a day) when stressed or over-excited: the punisher's, busy player's and random tapper's puppies. "Tired but wired" (S17) is real but not for hours. | After `exhaustedAwakeMaxMinutes` (30) at `exhaustedSleepAt` (100), the puppy falls asleep whatever else is going on (`behaviour.js`, `needs.json`). The rule waits while an activity (play, training, a walk) is under way; the longest stretch awake at the top of the scale is now 38 minutes for the careful player and 132 for the random tapper (from up to 960). |
| 2 | "Finish the day on your plan" graded the plan's answers to cards as the player's own decisions, so a player who skipped every day scored "as good" on decisions. | `finishDay()` (`schedule.js`, used by `simui/store.js`) marks those answers `auto`, like the time skips; they are not graded (the debrief, What if? and evidence already leave `auto` out). |
| 3 | A found hazard never reached the debrief: the event's `id` variable overwrote the log entry's id. | The variable is `hazardId` (`events.js`). |
| 4 | Cleaning with a product the engine does not know (any value from a broken or edited save) gave the room's scent preferences `NaN`, and the puppy's toilet choices stopped working. | `clean` refuses an unknown product (`noProduct`, `actions.js`). |
| 5 | Cards were shown while the player was out (the busy player, every day), and could time out unseen in a live trial. | The director holds cards while the player is away; a milestone that comes due then waits until they are back rather than being skipped (`events.js`). `comingHome` and `insurance` still come up. |
| 6 | Carrying the puppy to another indoor room counted as answering its toilet signal ("helpful"), so the responsiveness score rewarded moving it from room to room. | Only carrying it outside answers a toilet signal (`actions.js`, `engine.js`). |
| 7 | The best answer was the first one shown on 35 of 38 puppy cards and 23 of 25 kitten cards, so tapping the first answer every time scored 0.99 on decisions. | Answers are shown in a seeded order (`optionOrder()` in `events.js`): the same for a card on a seed every time it is drawn, so a reload or rewind does not reshuffle; "Phone the vet" keeps its place. Minimum effort's decisions fell from 0.99 to 0.59. |
| 8 | Found while recording the investor walkthrough (December 2026), not by the playtest: just after "Take outside" the garden showed empty in 2 of 4 takes. `takeOut` moved the puppy to the garden, then started its "explore" with the reach worked out for the room it had just left, so about one take-out in four (the `exploreMoveChance` draw for that minute) sent it straight back indoors while the player stood in the garden for the whole trip, and the trip counted as one without a wee (a `tripNoWee`, through no fault of the player). Measured: 419 of 1,600 take-outs over 40 seeds before the fix, 0 after. | `takeOut` works out what is in reach again (the garden only, on a trip together) before the puppy starts exploring (`actions.js`). `tests/sim-ui.js` section 10 checks every frame after "Take outside" shows the garden with the puppy, at the minutes where it used to happen. |

## Values changed

Only values the data files label game assumptions (`"tag": "GA"`). No welfare or behaviour fact was changed.

| File | Value | Before | After | Why |
|---|---|---|---|---|
| `www/content/en/sim/needs.json` | `exhaustedSleepAt` | (none: no limit) | 100 | Fix 1: the top of the sleep-pressure scale. Below it a puppy can still be "tired but wired" (S17). |
| `www/content/en/sim/needs.json` | `exhaustedAwakeMaxMinutes` | (none: no limit) | 30 | Fix 1: the longest a puppy stays awake at the top of the scale. A shorter limit (falling asleep at once above 95) made over-tired mouthing all but vanish and broke the engine's own "overtired puppies mouth more" property; 30 minutes keeps it. |

## Findings not changed (design questions for the owner)

1. **Over-feeding is not scored.** The over-feeder has about 20 accidents a trial against the careful player's 1 and still scores 0.99 (all four "as good" in 99% of runs). The engine counts over-feeding (`s.food.overfeed`) but nothing uses it; the spec's "treats over 10% of the day's food" note is not built; and accidents barely move welfare (a bowel pulse after a meal passes quickly, so few uncomfortable minutes). The over-feeder also earns the "meals on time" evidence. Should the welfare score, the debrief or the evidence count over-feeding or accidents directly?
2. **Rewards hardly matter on a quick trial.** Never rewarding costs only learning (0.69 against 1.0 on a quick puppy trial; 0.93 live), and nothing for the kitten (the kitten's careful carer does not reward either). Is that the lesson we want the game to teach?
3. **The speed-runner is graded on its plan.** Skipping every key day with "Finish the day on your plan" scores 1.0: welfare, learning and responsiveness come from the plan ("plans are judged by outcomes", spec 9), and with fix 2 there are no graded decisions, which scores 1 ("as good"). Should a trial with no played decisions grade decisions as "not enough to go on", or need a minimum of played minutes per key day?
4. **A live trial nobody opens.** The puppy goes unfed for days (hunger and stress held at the top). Spec 3.12 says the live clock never stops; the principle "the puppy never suffers for long" suggests a neighbour or a pause. Which?
5. **"Phone the vet" is always the best answer** (by design, spec 9). Phoning on every card scores 0.97 on decisions and earns the "phone the vet" and "health cards" evidence with minimum effort. Fine for health cards; is it right for the non-health ones?
6. **Night owl** is "as good" on all four parts in 9% of puppy quick runs despite about 9 accidents against 1.
7. **The kitten's minimum-effort welfare beat the careful player's** in 27% of quick seeds (both near the top of the scale).

## Events that never or rarely come up

From 4,475 played puppy days and 621 kitten days.

- **Never by design:** the `nightWaking` card (no card, a model event instead); `parvoOwn` (needs two bad choices in a row); `teethingWeek` (16 to 18 weeks, beyond the trial's ages); the "later" follow-ups of toxic and swallowed items (their first cards are rare).
- **Rare or never because of the data:** `cableNearMiss` and `chewedCable` (the cables hazard is rarely in the house and a puppy explores about 3 minutes a day, at `hazardFindChance` 0.04 a minute); `swallowedSomething`; the `hazardFound` model event (0.05 a day).
- **Never, a likely gap:** the puppy's `zoomies` (0 in 4,475 days, for every player): the zoomies behaviour can start above arousal 60 but mouthing always scores higher (at arousal 90 and sleep pressure 90: mouthing 1.10, zoomies 0.61). `chewedItem` (a chew toy always wins at 8 to 13 weeks). `ladderSignal` (in the data, never emitted by the engine). The kitten's `huntCycle` is counted in stats (`huntCycles`) but not logged as a model event.
- **Cards during activities** (a vet card at the vet, recall on a walk, a scene card while on a garden trip) are by design.

## Questions for the behaviourist

1. How long can an 8 to 13 week puppy stay awake when exhausted but stressed or over-excited? The game now caps it at 30 minutes at the top of the sleep-pressure scale (a game assumption).
2. Does a meal given when the puppy is not hungry add a full bowel load? (It drives the over-feeder's accidents.)
3. How much should rewards speed up toilet and sit learning compared with plain routine?
4. Should an over-tired, over-excited puppy of this age race about (zoomies) as well as mouth? In the model mouthing always wins, so zoomies never happen.
5. At 8 to 13 weeks, how often does a puppy chew household items when a chew toy is available? In the model the chew toy always wins.
6. How quickly does a puppy find a hazard such as a cable while exploring (now 4% a minute of exploring)?

## Files

`scripts/playtest.mjs` (the harness: personas, variants, `runJob`, `analyse`, `check`, the report, worker threads), `tests/sim/playtest.test.mjs` (a small matrix with the CI thresholds, determinism, and that the thresholds catch a regression), `tests/sim/playtest-fixes.test.mjs` (the fixes above), the step in `.github/workflows/tests.yml`, `npm run playtest`.
