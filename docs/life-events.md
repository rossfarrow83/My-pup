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

## Files

`www/content/en/lifeevents/scenarios.json` (the pack), `www/content/{de,cy}/lifeevents/scenarios.json` (text only),
`www/content/<locale>/strings-lifeevents.json`, `www/js/app/features/lifeevents/` (`load.js`, `pack.js`, `ui.js`,
`data.generated.js`), `tools/lifeevents-bundle-data.mjs`, and in the engine `sim/data.js` (`addScenarioPack`,
`D.pools`), `sim/events.js` (pools in `planMilestones`, a condition's `label`, `dropUnknownCards`),
`sim/engine.js`, `sim/scenarios.js` (outcome `conditions`), `simui/load.js` (`SIM_PACKS`), `simui/store.js`,
`simui/scenarios.js` (`SC_OPEN`), `simui/scene.js` (the thunder caption). Tests: `tests/sim/life-events.test.mjs`,
`tests/life-events.js`.
