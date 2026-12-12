# The realistic kitten trial (B9)

Status: **draft, behind the `kitSim` flag (off)**. Every value, card, line and piece of advice waits for review by a
vet and a feline behaviourist. Nothing here is approved.

The puppy course has a realistic, minute-by-minute simulation (`features/sim`, `docs/SIMULATION-ENGINE.md`). This is
the same engine with a kitten's data, offered in the kitten course in place of the hour-by-hour kitten trial. The
principles are the puppy simulation's (`trial-run-business/docs/simulation-spec.md`):

- **Welfare-safe.** The kitten is never hurt and never dies; health problems are cards with a "Phone the vet"
  option, graded good or best, and phoning the vet is always free and never counts against you. Nothing shows
  injury (`tests/sim/kitten-content.test.mjs` checks the data and the wording).
- **No punishment works.** Telling off, spraying water and pulling a hiding kitten out raise stress, lower trust and
  teach hiding, never good habits (as for the puppy).
- **Scores are relative.** Each key day is compared with a careful carer who meets the same kitten, the same events
  and the same luck (the same seed). Accessibility settings (the needs meters, keyboard, reduced motion) never change
  the score.
- **Every number is data.** Values live in `www/content/en/kitsim/*.json` with a source id (K1 to K15) or a label: `S`
  sourced, `RT` rule of thumb, `GA` game assumption.

## How it is built

**The engine is shared, not forked.** The puppy engine reads an optional species rules object (`D.rules`) at a few
fixed points; with no species (the puppy) every point does what it always did, and the puppy's results are
unchanged (seeded runs give the same hashes). The hooks (`features/sim/data.js` `registerSpecies`):

| Hook | Used for the kitten |
|---|---|
| `init`, `initWorld` | `s.kit`: trays and their dirt, bowls, posts, hiding boxes, perches, confidence in its new home |
| `context` | what is in reach: a tray's appeal, food and water in its room, a post, a perch, the sofa |
| `onStart`, `run` | litter tray use or an accident (with its cause), scratching post or sofa, hiding, perching, zoomies, the hunt cycle |
| `minute`, `nightTick`, `lightsOut`, `lightsOn` | stress from boredom, loneliness or holding on; night zoomies; the tray at night |
| `toiletSpot`, `homeRoom` | the tray is the right place; back from the vet to its safe room |
| `actions`, `availableActions` | scoop, add or move a tray, carry to the tray, wand or hand play, redirect scratching, spray, give space, pull out, sit with, open the safe room, add a hiding box, a perch or a post |
| `observe`, `bodyLanguage`, `view` | what an owner can see (a sniffing, scratching kitten), the kitten's poses and faces, the room's fixtures |
| `carerPolicy`, `planPolicy`, `defaultPlan` | the careful carer and the routine between key days |
| `learningSnapshot`, `skipStart`, `skipEnd` | habits before and after the weeks between ("What happened") |

**The data.** `www/content/en/kitsim/` holds the kitten's version of each puppy data file that differs (`overlay:
replace`, or `merge` by item id) plus `species.json` (the kitten's own numbers) and `sources.json` (K1 to K15).
`tools/kitsim-bundle-data.mjs` bundles them with the kitten's engine wording into
`features/kitsim/data.generated.js`; run it after editing the data (`tests/sim/kitten-content.test.mjs` fails if the
bundle is out of date). German and Welsh: `content/<de|cy>/kitsim/<file>.json` (text fields only, laid over the
English, so a translation can never change how the kitten behaves) and `strings-kitsim.json`.

**The app.** `features/kitsim/`:

- `load.js`: loaded by `main.js` (`later(...)`) only with the flag on and the kitten course; adds the wording, the
  skill evidence and the badge, then fetches `all.js` (engine, data, screens) after the first screen. If that fails,
  the hour-by-hour kitten trial stays, as sim2 does for the puppy.
- `rules.js` (the kitten on the engine), `index.js` (`createKitten`, `startKittenTrial`, `runKittenTrial`),
  `evidence.js` (skill evidence from a played trial), `store.js` (`S.cat.ksim`, analytics, the result),
  `view.js` (the screens, through `cats/room.js` `TRIAL_SLOT`).
- Key days at **9, 11 and 14 weeks**, played minute by minute with buttons (no timers: time passes only when you ask);
  between them the weeks run on the routine you choose, then "What happened". The result compares each day with the
  careful carer and gives skill evidence for the kitten skills (it replaces the hour-by-hour trial's evidence for
  the same skills), a badge ("Kind teacher"), and the certificate line names the realistic kitten trial.
- Analytics: the existing catalogue only (`trial_started`, `trial_finished` with mode `sim` and species `cat`,
  `sim_session_start`, `sim_session_end`, `sim_scene_summary`, `sim_accident`, `sim_decision`, `sim_vet_call`), sent
  only with consent like every other event.
- The kitten is drawn with the kitten course's own drawing (`cats/drawing.js`); no new art.

**Flag.** `kitSim: false` in `core/flags.js` and `config.js`; the remote switch can only turn it off. With it off
nothing in `features/kitsim` or `content/*/kitsim` is fetched or run, nothing new is saved, and the Kitten tab is
exactly as before (`tests/kitsim.js` checks this, and that a failed load looks the same). There is no realistic
*live* (real-clock) kitten mode yet: the live kitten trial is the existing one.

## The kitten's day, in brief

- Arrives at 9 weeks into a **safe room** (the spare room: tray, food and water, bed, hiding box, post). Confidence
  grows with calm time; opening the house too soon raises stress and sends it under the sofa.
- **Litter tray.** It uses the most appealing tray in reach when the need passes a threshold. Appeal falls with dirt,
  with the tray next to food and water, in a busy room, and with distance. An off-putting tray means holding on
  (stress) and then an accident somewhere else, with the cause shown ("the tray was dirty"). Accidents cleaned with an
  ordinary cleaner draw it back. A told-off kitten learns to go where you can't see.
- **Scratching** is normal and self-rewarding: whatever it scratches becomes a habit. A post right where it scratches,
  and calmly moving it there, builds the post habit; spraying water frightens it and it scratches out of sight.
- **Play** with a wand toy, little and often; a meal soon after the evening game completes the hunt (hunt, catch,
  eat, groom, sleep) and makes night zoomies less likely. Hand play builds the "pounce on hands" habit, which shows
  later as biting hands and feet.
- **Sleep** most of the day (16 to 18 hours), **small meals** (4 a day at 9 weeks, fewer later), water always down.
- **Hiding** is how it copes: give space and a box; pulling it out frightens it more.
- **Stress signals** through the engine's body-language ladder, kitten version: tail-tip twitch, ears swivelling,
  looking away, nose lick, crouching, ears flat, wide pupils, tail lashing, flattened body, puffed fur and arched
  back, hissing, swatting away from anyone; over-grooming after long stress; and the friendly ones (tail up, slow
  blink, purring).
- **Cards** (decisions): coming home, where the tray goes, insurance, first vet visit and vaccination, the first
  night, wriggling fingers, the food change, the sofa, second vaccination, microchip, a visiting dog, lilies, a warm
  day with open windows, the washing machine, grooming, neutering, going outside; and health cards (loose poos,
  something toxic, swallowed thread, a chewed cable), each with "Phone the vet".
- **Hazards** to make safe: lilies, paracetamol and medicines, hair and elastic bands, wool and thread, cables, an
  open window, the washing machine door, cleaning products.

## Values and their sources

Sources are named only, with no links: each must be found and checked against the current page before launch.

| Id | Body | Guidance |
|---|---|---|
| K1 | Cats Protection | When kittens can leave their mother (UK guidance commonly: not before 8 weeks) |
| K2 | RSPCA | Caring for a new kitten (a safe room, settling in) |
| K3 | International Cat Care | Litter trays: how many, where, how clean |
| K4 | International Cat Care | Scratching: why cats scratch and how to provide for it |
| K5 | Cats Protection | Playing with your cat or kitten (toys, not hands) |
| K6 | PDSA | Feeding your kitten (small meals, gradual changes) |
| K7 | International Cat Care | Lilies are toxic to cats |
| K8 | Cats Protection | Hazards in the home for cats |
| K9 | Cats Protection | Vaccinating, neutering and microchipping |
| K10 | GOV.UK (Defra) | Microchipping your cat (England) |
| K11 | International Cat Care | Cat body language and signs of stress |
| K12 | Cats Protection | Introducing your cat to other pets |
| K13 | International Cat Care | A cat-friendly home (hiding places, high places, resources apart) |
| K14 | RSPCA | Understanding cat behaviour: never punish |
| K15 | Blue Cross | Getting your kitten used to handling and grooming |

The main numbers (all in `kitsim/species.json` unless named; `GA` = game assumption, `RT` = rule of thumb):

| Value | Now | Tag | Source | What it does |
|---|---|---|---|---|
| First key day | 9 weeks (63 days); then 11 and 14 weeks | RT / GA | K1 | `schedule.json` key days; UK guidance commonly says not before 8 weeks |
| Sleep need | 18 h at 8 weeks, 17 h at 14, 16 h at 24 | GA | | `ages.json` `sleepNeedHours` |
| Meals a day | 4 at 8 weeks, 3 from 14, 2 from 26 | RT | K6, K2 | `ages.json` `mealsPerDay`; meal times in `schedule.json` |
| Bladder while awake | 150 min at 8 weeks to 300 at 24 | GA | | `ages.json` `bladderAwakeMinutes` |
| Uses a good tray from | need 55 of 100 | GA | | `trayUseFrom` |
| Tray avoided below appeal | 0.4 (0.15 when desperate) | GA | K3 | `trayMinAppeal`, `trayForcedMinAppeal` |
| Appeal lost per unit of dirt | 0.2 (a wee adds 1, a poo 1.5) | RT | K3 | `trayDirtPenalty` |
| Tray next to food | -0.35 | RT | K3, K13 | `trayNearFoodPenalty` |
| Tray in a busy room | -0.15 | RT | K3 | `trayBusyPenalty` |
| Each room away | -0.12 | GA | K3 | `trayFarPenalty` (why "one tray per cat plus one" helps) |
| Hand play teaches pouncing on hands | +0.02 habit a minute | RT | K5 | `handPlayMouthGainPerMinute` (learning weight 1.2 in `learning.json`) |
| Scratching rewards itself | +0.015 a minute | RT | K4 | `scratchSelfRewardPerMinute` |
| Redirecting to the post | +0.06 | GA | K4 | `redirectScratchGain` |
| Settling in | from 0.1; ready for the house at 0.5 (about 5 calm hours) | GA | K2, K12 | `confidenceStart`, `openReadyAt`; too soon adds 25 stress |
| Hunt cycle | a meal within 60 min of play: -20 arousal, +15 sleep pressure | RT | K5 | `huntCycleWindowMinutes` |
| Night zoomies | midnight to 5 am, 0.004 a minute, x0.2 after an evening play and meal | GA | | `nightZoomies*` |
| Pulling out of hiding | +20 stress | RT | K2, K14 | `pullOutStress` |
| Spraying water | +15 stress, on top of the usual punishment rules | RT | K14 | `sprayStress` |
| Over-grooming shows | stress averaging 45 for hours | RT | K11 | `overGroomingStressAverage` |
| Costs | tray 15, post 25, shelf 40, set-up 120, food 0.60 a meal (pounds) | GA | | illustrative, as in the hour-by-hour trial |

Everything else (the social and learning weights, stress rates, the scoring bands) is `GA`, listed with its note in
the data files, and shown to reviewers in the review packs (`kitsim` area).

## Checks

- `node --test tests/sim/kitten-*.test.mjs` (also in `tests/sim/*.test.mjs`): over many seeds (`SIM_SEEDS`, default
  200), a good routine beats neglect on tray accidents and stress; a clean, quiet tray away from food beats a dirty
  one or one by the food; hand play raises later biting; punishment (telling off, spraying) raises stress and lowers
  trust; spraying water does not stop scratching; the careful carer scores well against itself and earns the
  kitten's evidence; same seed, same result (saves round-trip, replays match); the content is
  kind (no death, injury or blood; every health card offers "Phone the vet", graded good or best); every value has a
  tag and every source id exists; the bundle is up to date.
- `tests/kitsim.js` (browser): see its header. Also in `tests/a11y.js` SUITES.
- `tests/structure.js`: German and Welsh are complete, with matching placeholders and no numbers or rules.

## For the reviewers

Vet (feline):

1. Is 9 weeks the right first key day, with the message "not before 8 weeks"? Should the trial mention that many
   rescues rehome at 9 weeks or later?
2. Sleep hours (16 to 18), meals a day (4, then 3, then 2) and the meal times: right for 9 to 14 weeks?
3. The health cards: loose poos after a food change, something toxic, swallowed thread or an elastic band, a chewed
   cable. Is "phone for advice today" right for mild loose poos in a bright, eating kitten, and "phone now" for the
   others? Anything missing (for example, a kitten that has not used the tray all day)?
4. Vaccination at about 8 to 9 weeks and a second dose about 3 to 4 weeks later; neutering at about four months; going
   outside only after the full course, neutering and a microchip. Right for UK practice?
5. **Microchipping:** the card says that in England a cat must be microchipped by 20 weeks old and its details kept
   up to date, the law since 10 June 2024, and asks people to check the law where they live. **Please check the
   current law** and whether Wales, Scotland and Northern Ireland need their own wording.
6. The hazards and their wording: lilies (every part, pollen and vase water), paracetamol, elastic bands and thread,
   cables, windows, washing machines and tumble dryers, cleaning products.
7. The bladder curve (150 minutes awake at 8 weeks) is a game assumption: is it reasonable?

Behaviourist (feline):

1. The tray model: appeal from cleanliness, distance from food, a quiet place and distance; holding on, then an
   accident elsewhere; ordinary cleaners drawing it back. Are the relative sizes sensible?
2. **Spraying water** is offered as a choice and graded harmful (it adds stress and teaches hiding). Should it be
   offered at all, or only described as a mistake?
3. Hand play: is the size and timing of the later "pounce on hands" effect fair? Is wand play "little and often, then
   a meal" the right advice, and the hunt cycle (a meal within about an hour of play) a fair simplification?
4. The safe room and opening the house "when it is confident": is about five calm hours on the first day too fast?
   Should key day 1 keep the room shut?
5. The stress signal ladder (from tail-tip twitch to swatting away) and over-grooming after long stress: right order,
   right words? We show a swat at the air, away from anyone, never a scratch or bite on a person.
6. Night zoomies: frequency, and "stay boring at night; play and feed before bed".
7. Introductions (a visiting calm dog on a lead, scent first, high places and a way out): right for a 11-week-old?
8. The social file has no fear periods and no teething range for the kitten: should it have them?
9. Neglect gives high stress quickly in the tests (about 58 of 100 on average against 2 for a good routine): too
   harsh, or fair for a kitten left with a dirty tray, no play and no company?

Both: the careful carer's routine (`schedule.json` `carer`, and `rules.js` `kittenPolicy`), which every score is
compared with.

## Not built yet

- A realistic live (real-clock) kitten mode; the live kitten trial is the existing one.
- Life scenarios (`scenarios.json`) for the kitten: none yet.
- Kitten breeds or temperaments beyond the five traits; the kitten is one "domestic kitten" profile.
