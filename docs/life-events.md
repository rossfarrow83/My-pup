# Life events in the puppy simulation (`lifeEvents` flag)

**Status: on by default since December 2026** (the owner's decision): `lifeEvents: true` is set in
`www/js/app/core/flags.js` DEFAULTS and `www/config.js`; `lifeEvents: false` in `www/config.js` switches it off and the
simulation plays exactly as before. A remote switch may turn it off but never on (`core/remote-flags.js`). The offline
investor demo switches every flag on (`scripts/demo.mjs`), so it already shows them. The wording is still a draft for
the vet and behaviourist review and the native-speaker review (below); the app keeps saying so under the list of life
events and in "What we learned" (`lifeevents.draft_note`).

Real life gets in the way of the best routine. With the `lifeEvents` flag on, the realistic puppy trial (`sim2`)
has five **life events**: things that happen to new owners, each built as a life scenario on the simulation's own
cards, director and scoring. Nothing is a parallel system: every choice goes through the same needs, behaviour,
learning and carry-forward model as the rest of the trial, and is graded and scored like any other card.

Everything here is a **draft** for the vet and behaviourist review (`docs/content-review.md`, area `lifeevents`).
German and Welsh are draft translations (`docs/i18n/translation-gaps.md`).

## The five events

Each has a planned choice beforehand, a card with 2 to 4 graded options (`best`, `good`, `poor`, `harmful`), each
with a "why" and a lesson, a short "What we learned" line (`debrief`), and what good handling looks like (`text`).

| Event | Key day (trial) | Cards | What it teaches |
|---|---|---|---|
| A work day (`workDay`) | 3 (13 weeks), about 07:45 | "A morning at work": someone it knows stays (best); a sitter pops in once (poor: 2 hours alone); loose in the kitchen with chews and the radio for 4 hours (poor); crated all morning (harmful). Then "The rest of the week": cover now and build up time alone slowly (best); ask about flexible hours (good); a little longer each day (poor). | Plan cover before the puppy comes home; build time alone in small steps; four hours is too long for a young puppy (S25). |
| A family party (`familyParty`) | 3, about 11:00 | "Guests on their way": a quiet room, guests let it come to them, short calm hellos (best); children pass it round (poor); a free-for-all (poor). About 40 minutes later, "Getting too much": a rest with a chew in its quiet room (best); keep it there (poor); push it down and tell it off (harmful). | A safe space, calm greetings, rest breaks; never punish; supervise children. |
| A thunderstorm at night (`stormNight`) | 2 (10 weeks), about 19:00, then in the night | "Storms forecast": a covered den near you, curtains, soft sound (best); nothing (poor); move its bed far away (poor). "Thunder in the night" (thunder sounds, it wakes): calm and close, let it hide, a chew (best); leave it to cry (poor); tell it off (harmful). Shown gently, like the fireworks. | Prepare before; stay calm and close; never tell off a frightened puppy; talk to the vet if noise fear is strong or does not fade. |
| Something it should not have (`sickScare`) | 2, about 15:00 | "A chewed wrapper" (a health card): swap it, keep the wrapper and phone the vet now (best, and the only best); watch and wait (poor: 6 in 10 lead to the "It ate something" card); something from your own medicine cupboard (harmful: always leads to it). Then "Keeping it safe": puppy-proof again (best); nothing (poor); tell it off (harmful). | When unsure what it ate, phone the vet straight away, even if it seems fine; never give human medicines unless the vet says so. No doses or treatments anywhere. |
| A weekend away (`weekendAway`) | 3, about 09:30 | "Invited away": someone it knows stays in your home (best); a sitter or boarding you have checked, asking what they need (good); leave it for later (poor); a neighbour feeds it once a day (harmful). Then "Getting it ready": the carer visits today, a practice stay, its routine and your vet's details written down (best); sort it out on the day (poor); leave it alone for long spells to get used to it (poor). | Plan time away early, with someone it knows; practise first; write things down. |

Consequences are the simulation's own: visitors (calm and briefed, excited, or picking it up), time alone and the
crate (`leave`, `crate`), exposures to thunder with or without a way to retreat, `comfort`, `tellOff`, `pushAway`,
the `ingested` health condition (treated off-screen and recovering, as for every health card), habits (jumping up,
mouthing) and carry-forward effects (separation distress, crate worry, child wariness, noise sensitivity, household
chewing, restlessness). Each scenario's `outcome` names the measure good handling should improve; the careful carer
(`schedule.js`) handles each one well and leaves nothing for later.

## How they come up

- **In the trial.** Each event's first card is a milestone in the pool `lifeEvents` (`pools[].perDay: 1`). On key
  day 2 one of the storm and the wrapper comes up; on key day 3 one of the work day, the party and the weekend away.
  The pick is a seeded draw (`sim/events.js` `planMilestones`), so the same seed always meets the same events, and
  different seeds meet different ones. In live mode the same happens on those trial days.
- **In the practice room.** The set-up screen lists all five with "Practise", which opens one on its own in the
  practice room (`PR.on`, `tryScenario`), with "Phone the vet" there as on every scenario. They are open from the
  start (`simui/scenarios.js` `SC_OPEN`), and listed in the practice room with the ten others.
- **Afterwards.** The practice report adds "What we learned". The day's debrief lists the life events met that day:
  each choice (careful, or worth rethinking), "What we learned" and the lesson link.

## Flag behaviour

- **Switched off** (`lifeEvents: false` in `www/config.js`). `main.js` does not load `features/lifeevents/`; no
  wording file or content is fetched; the simulation's data is the bundled one and every seed plays exactly as before
  (`tests/sim/life-events.test.mjs`, `tests/life-events.js` section 1). The engine's hooks (pools, packs, a
  `condition` effect's `label`, the `conditions` outcome, `dropUnknownCards`) do nothing without a pack.
- **On (as shipped).** `features/lifeevents/load.js` (small, before the first screen) loads `strings-lifeevents.json` and registers
  a pack in `simui/load.js` `SIM_PACKS`, only if the simulation will be used (`SIM_WANTED`: `sim2`, a puppy, not the
  rescue course). The simulation applies it while it loads, after the first screen: `pack.js` (the bundled English,
  `data.generated.js`, with the translation's text laid over it) and `ui.js` (the screens).
- **Switched off remotely** (`core/remote-flags.js`: only off). A trial saved with a life-event card open loads
  without that card and plays on (`dropUnknownCards`); a decision already made stays in the record.
- **Analytics.** No new event: the analytics catalogue is mirrored in a database migration, and none was assigned.
  A life event's cards are reported like every other card with the simulation's existing `sim_decision` (card id,
  grade, whether it ran out, seconds to answer; only with consent), which covers each event's start (its first
  card) and resolution. No free text, no personal data.

## Owner steps

1. Send the `lifeevents` area for review: `npm run review:export` (vet and behaviourist). Each event's
   `assumptions` list has a question for the reviewer (`ask`). The questions below are the main ones.
2. After review, update `www/content/en/lifeevents/scenarios.json`, then `node tools/lifeevents-bundle-data.mjs`
   and `npm run sw`.
3. Native review of the German and Welsh drafts (`docs/i18n/translation-gaps.md`).
4. Done (December 2026): switched on for release (`www/config.js` `flags.lifeEvents: true`) before the review, with
   the draft note showing. To switch it off again: remotely (`flags.json`, off only), or `lifeEvents: false` in
   `www/config.js` for a release.

## For the vet and behaviourist

All of these are game assumptions (tag `GA`) or wording drawn from the sources already in `sim/sources.json`; no
statistic, price, organisation or contact is given.

- **Work day.** Is a once-a-morning sitter visit fair to grade as poor for a 13-week-old? Are crating for a whole
  morning (harmful) and four hours loose in the kitchen (poor) graded fairly? (S21, S22, S25, S26.)
- **Party.** Short hellos from a quiet room, or should a 13-week-old stay out of a party altogether? Are the
  jumping-up and mouthing effects of an over-excited party fair? (S13, S35, S54; S13 is cited for "excited guests
  teach it that jumping up works", which may need a better source.)
- **Storm.** Is the capped ("shown gently") picture honest enough? At night, is a chew in the den right, or only calm
  company? The debrief tells owners to talk to the vet "if loud noises frighten it a lot, or the fear does not
  fade": is that the right threshold? (S59, S60, S62, S54; the den, curtains and background sound are cited to the
  noise sources, as in the fireworks scenario.)
- **Wrapper.** The game never says what was in the wrapper, so the lesson is "phone when unsure". "Watch and wait" is
  graded poor and the medicine cupboard harmful; phoning is the only best answer. Would most practices ask to see the
  puppy, or advise on the phone first? The game only says to phone. (S45 to S50.)
- **Weekend away.** There is no source on sitters or kennels: the familiar home sitter (best), checked boarding
  (good) and the advice to "ask what they need, such as vaccination records" are assumptions to check, and UK
  practice may differ. Should a weekend away also show a short setback in toilet training?
- **Numbers.** Every carry-forward amount, the 6-in-10 chance after "watch and wait", the visit lengths and times of
  day are game numbers, listed in each event's `assumptions`.

## Three more life events (`lifeEvents2` flag, off)

**Status: off by default** (`lifeEvents2: false` in `core/flags.js` DEFAULTS and `www/config.js`; a remote switch may
turn it off but never on). It works only with `lifeEvents` on. **HOLD-FOR-REVIEW:** everything below is a draft for
the vet and behaviourist, exactly like the first five (status `draft`, empty `reviewer` and `reviewedAt`, area
`lifeevents` in the review plan, `npm run review:export`); do not switch it on before that review.

Three more events in the same format, on the same engine and in the same pool as the first five
(`content/en/lifeevents/scenarios2.json`, bundled into `features/lifeevents/data2.generated.js`):

| Event | Key day (trial) | Cards | What it teaches |
|---|---|---|---|
| Moving house (`newHome`) | 3 (13 weeks), about 09:30 | "Moving day": someone it knows looks after it somewhere quiet, then one puppy-proofed room in the new home (best); one quiet shut room with its bed, water and a chew (good); let it follow you about (poor). Then, at bedtime, "First night in the new home": its own bed and bedding near you, a last trip out, calm brief comfort (best); a new bed far away from tonight (poor); shut the door and tell it off (harmful). | Keep it safe and calm on the day; bring its own things; keep its routine; check the new garden is secure; update its microchip record and tag (general guidance, no legal claim). |
| A toddler comes to visit (`toddlerVisit`) | 3, about 11:00 | "A toddler on the way": a baby gate, its things out of reach, an adult with them every moment, short calm hellos (best); keep them apart, the puppy watching from behind a gate with a chew (good); let them play on the floor while the grown-ups chat elsewhere (poor). About 30 minutes later, "Too close" (it goes still and stiff while chewing): calmly move the child away and put the gate back (best); take the chew away (poor); leave them to it (poor); tell the puppy off (harmful). | Never leave a puppy and a young child together; give each their own space; keep children away from a puppy that is eating, chewing or resting; going still and stiff is a warning, never punish it. |
| A first trip in the car (`firstCarTrip`) | 2 (10 weeks), about 15:00 | "Off to see family": practise first in the parked car, then a short slow drive in a secured crate, and ask the family to visit this time (best); go, crated, no big meal, a towel and a break (good; 2 in 10 queasy); on a lap in the front (poor); a big meal and loose on the back seat (harmful). Then "Drooling on the drive": stop somewhere safe, fresh air, calm, keep it short (best); drive on faster (poor); tell it off (harmful). A queasy puppy meets the simulation's own "Sick in the car" card. | Build up car travel in small steps; always safely restrained (a secured crate or a harness clipped to a seat belt), never loose or on a lap; no big meal just before; never leave it alone in a parked car. |

Consequences are the simulation's own, as for the five: exposures (delivery people, children, the car), visitors
(calm and briefed or lively children), `giveChew`, `puppyProof`, `comfort`, `stepIn`, `giveSpace`, `tellOff`, the
`carSick` condition and carry-forward effects (crate worry, restlessness, separation distress, child wariness, travel
worry; mouthing). Outcomes: `newHome` crate worry and restlessness lower; `toddlerVisit` child wariness and mean stress
lower; `firstCarTrip` travel worry lower and confidence in the car higher. Money is 0 on every option: no prices.

**How they come up.** Their first cards are in the first pack's `lifeEvents` pool (one life event at most per later
key day, a seeded pick from all eight): the car trip on key day 2 with the storm and the wrapper; the move and the
toddler on key day 3 with the work day, the party and the weekend away. They are listed on the set-up screen after the
five ("Practise"), in the practice room, the reports' "What we learned" and the day's debrief, through the same
`ui.js`. Placed to avoid the puppy's own `carTravel` (key day 3) and `visitorsAndChild` (key day 2) on the same day.

**Flag behaviour.**
- **Off (as shipped).** `main.js` never loads `features/lifeevents/more.js`; `pack2.js`, `data2.generated.js` and
  `scenarios2.json` are never fetched; the simulation is exactly as before with the five (`tests/life-events2.js`
  section 1, `tests/sim/life-events2.test.mjs` "flag off").
- **`lifeEvents2` on, `lifeEvents` off.** Nothing of either is loaded: `main.js` loads `more.js` only with both on,
  and `withMoreLifeEvents` adds nothing without the first pack's pool.
- **On.** `more.js` (about 2 KB, after the first screen, `later(..., { after: true })`, so nothing before the Road)
  registers a second pack after the first in `simui/load.js` `SIM_PACKS`, only if the simulation will be used.
- **Switched off remotely.** A save with one of their cards open loads without that card and plays on
  (`dropUnknownCards`). No new analytics event: their cards report through `sim_decision`, like every card.

**Tests.** `tests/sim/life-events2.test.mjs`: content rules, graded options, kind wording (no doses, laws, prices,
numbers), flag off, determinism and save and load, the careful carer never failing over `SIM_SEEDS` seeds (200:
finished, every choice careful, as good, nothing left for later), good beating poor on each event's own outcome over
`SIM_LIFE_SEEDS` seeds, random choices always finishing with the state sound, quick trials with both packs.
`tests/life-events2.js` in the browser. Measured while building (150 seeds each): the careful carer never failed;
poor handling always left something for later; the second outcome was no worse in 100% (move, restlessness), 98%
(toddler, mean stress) and 100% (car, confidence in the car) of seeds.

**Owner steps.** 1. Send the `lifeevents` area for review (`npm run review:export`); the three new events have an
`assumptions` list with a question each. 2. After review, update `scenarios2.json`, run
`node tools/lifeevents-bundle-data.mjs` and `npm run sw`. 3. Native review of `de` and `cy` `scenarios2.json`.
4. Switch on with `lifeEvents2: true` in `www/config.js` (and DEFAULTS) only after 1 to 3, and legal items P170 and
P171 (`docs/legal-review-list.md`).

**For the vet and behaviourist (HOLD-FOR-REVIEW).**
- **Move.** Is keeping it with someone it knows, away from the house on moving day, the best advice, or is one shut
  room enough at 13 weeks? Should a move show a short setback in toilet training? Is the microchip and tag wording
  right, and should it say more for Wales and Scotland? (General guidance only; no law or database is named.)
- **Toddler.** A baby gate with short, calm hellos at 13 weeks, or apart altogether? Is "take the chew away so it
  learns to share" fairly graded poor rather than harmful? The game has no toddler of its own: the existing calm and
  lively children categories play one.
- **Car.** Is half an hour too long for a first trip at 10 weeks, even crated with a break? Are drooling, yawning and
  lip licking the right early signs of car sickness? Is the restraint wording right ("a secured crate or a harness
  clipped to a seat belt", "never loose or on a lap", "never leave it alone in a parked car"), and should it mention a
  dog guard for the boot? The puppy's own `carTravel` scenario (key day 3) says it "has not been in the car since the
  day it came home": if the car trip came up on key day 2 of the same trial that line is not quite true; is that worth
  rewording?
- **Numbers.** Every carry-forward amount, the 2, 5 and 6 in 10 chances of car sickness, visit lengths and times of
  day are game numbers, listed in each event's `assumptions`; none is a statistic.

Files: `content/{en,de,cy}/lifeevents/scenarios2.json`, `features/lifeevents/more.js`, `pack2.js`,
`data2.generated.js`, `pack.js` (`addLifeIds`), `tools/lifeevents-bundle-data.mjs` (both bundles),
`tests/sim/life-events2.test.mjs`, `tests/life-events2.js`.

## Two more life events (`lifeEvents3` flag, off)

**Status: off by default** (`lifeEvents3: false` in `core/flags.js` DEFAULTS and `www/config.js`; a remote switch may
turn it off but never on). It works only with `lifeEvents` on; `lifeEvents2` may be on or off. **HOLD-FOR-REVIEW:**
everything below is a draft for the vet and behaviourist, exactly like the eight before (status `draft`, empty
`reviewer` and `reviewedAt`, area `lifeevents` in the review plan, `npm run review:export`); do not switch it on before
that review.

Two more events in the same format, on the same engine and in the same pool
(`content/en/lifeevents/scenarios3.json`, bundled into `features/lifeevents/data3.generated.js`). Each has three
cards: a plan, getting ready, then what follows (the time between them is shortened; the holiday itself happens
off-screen).

| Event | Key day (trial) | Cards | What it teaches |
|---|---|---|---|
| A holiday (`holiday`) | 3 (13 weeks), about 13:00 | "Booking a holiday": a trusted friend or family member it already knows, in your home if they can (best); a dog sitter or boarding kennels you have met or visited and checked, asking what they need first, "such as which vaccinations and by when" (good); take it with you to a place you have checked welcomes puppies, asking your vet what it needs for the trip (good); leave it until nearer the time (poor). "Getting it ready": short visits or a practice stay, ask the carer and your vet what it needs (such as vaccinations), write down its food, routine and your vet's details (best); pack its things and check what it needs, no visit (good); assume it will go smoothly (poor). "Home again": a calm hello, rest, its usual routine, ask the carer how it ate, slept and toileted (best); a big fuss and visitors at once (poor); tell it off for an accident (harmful). | Plan early; let it meet whoever looks after it; what a sitter, kennels or a trip needs (vaccinations included) is always a question for them and the vet, never stated; leave its things and routine; come home calmly. |
| A new baby on the way (`newBaby`) | 3, about 14:00 | "A baby on the way": start now, a little at a time: a gated safe space, the baby's things set up early, routine changed slowly, recorded baby sounds very quietly (best); a gated safe space and the same routine (good); wait and see (poor); change everything on the day (poor). "The first meeting": a calm hello first, then the baby seen from a short distance, on a lead or behind the gate, one adult with each, short (best); watch from behind the gate with a chew (good); let it rush up and jump (poor); tell it off for sniffing (harmful). "Just for a moment" (the doorbell, the baby asleep on a mat): take the baby or gate the puppy, never alone together (best); another adult stays and watches (good); leave them for a moment (poor). | Prepare long before; a safe space; calm, short, supervised introductions; never leave a dog and a baby alone together, even for a moment. |

Consequences are the simulation's own: `giveChew`, `comfort`, `giveSpace`, `tellOff`, a calm briefed visitor (the
carer getting to know it), an excited visitor (the big welcome), calm children exposures for the baby (the game has no
baby of its own) and carry-forward effects (separation distress, restlessness, wariness of children). Outcomes:
`holiday` separation distress and restlessness lower; `newBaby` wariness of children and restlessness lower. Money is
0 on every option: no prices.

**How they come up.** Their first cards are in the first pack's `lifeEvents` pool (one life event at most per later
key day, a seeded pick): both on key day 3, with the work day, the party and the weekend away (and, with `lifeEvents2`,
the move and the toddler). They are listed on the set-up screen after the others, in the practice room, the reports'
"What we learned" and the day's debrief, through the same `ui.js`. With `lifeEvents2` on as well, `main.js` loads
`more3.js` after `more.js`, so the third pack is always laid on after the second and a seed always picks the same.

**Flag behaviour.**
- **Off (as shipped).** `main.js` never loads `features/lifeevents/more3.js`; `pack3.js`, `data3.generated.js` and
  `scenarios3.json` are never fetched; the simulation is exactly as before, with or without `lifeEvents2`
  (`tests/life-events3.js` section 1, `tests/sim/life-events3.test.mjs` "flag off": the same seeded results).
- **`lifeEvents3` on, `lifeEvents` off.** Nothing of either is loaded: `main.js` loads `more3.js` only with both on,
  and `withLifeEvents3` adds nothing without the first pack's pool.
- **On.** `more3.js` (about 2 KB, after the first screen, `later(..., { after: true })`, so nothing before the Road)
  registers one more pack in `simui/load.js` `SIM_PACKS`, only if the simulation will be used. `pack3.js` has its own
  `hasLifePool`, so nothing of the second pack is fetched with `lifeEvents2` off.
- **Switched off remotely.** A save with one of their cards open loads without that card and plays on
  (`dropUnknownCards`). No new analytics event: their cards report through `sim_decision`, like every card.

**Tests.** `tests/sim/life-events3.test.mjs`: content rules, graded options, kind and cautious wording (no doses,
laws, licensing, prices, numbers, organisations; nothing that reads as a promise of safety; every mention of
vaccinations comes with "ask" or "check"), flag off, determinism and save and load, the careful carer never failing
over `SIM_SEEDS` seeds (200), every card played card by card as the practice room plays it (one carer routine for the
run, `simui/scenarios.js`) with the best answer always "as well as a careful owner" with nothing left for later (160
seeds, with and without the second pack; 600 checked while building), good beating poor on each event's own outcome,
random choices always finishing with the state sound, quick trials with the first and third packs and with all three.
`tests/life-events3.js` in the browser. Measured while building (150 seeds): the careful carer never failed; poor
handling always left something for later; restlessness was no worse with good handling in 100% of seeds for both.

**Owner steps.** 1. Send the `lifeevents` area for review (`npm run review:export`); both events have an
`assumptions` list with a question each. 2. After review, update `scenarios3.json`, run
`node tools/lifeevents-bundle-data.mjs` and `npm run sw`. 3. Native review of `de` and `cy` `scenarios3.json`.
4. Switch on with `lifeEvents3: true` in `www/config.js` (and DEFAULTS) only after 1 to 3, and legal items P176 and
P177 (`docs/legal-review-list.md`).

**For the vet and behaviourist (HOLD-FOR-REVIEW).**
- **Holiday.** Is a trusted person it already knows the right best answer for a young puppy, and are a checked sitter
  or kennels and a planned trip together fairly graded good? Is "ask them and your vet what it needs before it goes,
  such as vaccinations" accurate and cautious enough for the UK? Should the homecoming show a short setback in toilet
  training, and is telling it off for an accident after a stay away fairly graded harmful?
- **New baby.** Are the preparations shown (a gated safe space, routine changes made slowly, recorded baby sounds
  played very quietly) the right ones; should it suggest letting the dog sniff something that smells of the baby
  first? Is the order and grading of the first meeting right, for a puppy and for an older dog? Is the supervision
  wording ("never leave a dog and a baby alone together, even for a moment") right and strong enough, and is asking
  another adult to stay and watch fairly graded good? The game has no baby: calm children exposures play one.
- **Numbers.** Every carry-forward amount, the times of day and the practice ages are game numbers, listed in each
  event's `assumptions`; none is a statistic. No source in the game's list covers kennels, sitters or babies and dogs
  directly: those cards are tagged `GA` or say "an assumption for the behaviourist to check" in their why lines.

Files: `content/{en,de,cy}/lifeevents/scenarios3.json`, `features/lifeevents/more3.js`, `pack3.js`,
`data3.generated.js`, `tools/lifeevents-bundle-data.mjs` (all three bundles), `tests/sim/life-events3.test.mjs`,
`tests/life-events3.js`.

## Files

`www/content/en/lifeevents/scenarios.json` (the pack), `www/content/{de,cy}/lifeevents/scenarios.json` (text only),
`www/content/<locale>/strings-lifeevents.json`, `www/js/app/features/lifeevents/` (`load.js`, `pack.js`, `ui.js`,
`data.generated.js`), `tools/lifeevents-bundle-data.mjs`, and in the engine `sim/data.js` (`addScenarioPack`,
`D.pools`), `sim/events.js` (pools in `planMilestones`, a condition's `label`, `dropUnknownCards`),
`sim/engine.js`, `sim/scenarios.js` (outcome `conditions`), `simui/load.js` (`SIM_PACKS`), `simui/store.js`,
`simui/scenarios.js` (`SC_OPEN`), `simui/scene.js` (the thunder caption). Tests: `tests/sim/life-events.test.mjs`,
`tests/life-events.js`.
