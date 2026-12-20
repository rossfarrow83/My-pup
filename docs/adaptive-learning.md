# Adaptive learning

Plan item B4: *"Difficulty adjusts to each person; mastery per skill; a mistake links straight to the lesson that
explains it."*

Behind the `adaptive` flag, **off** by default (`config.js`, `core/flags.js`; allowed in the remote switches, `core/remote-flags.js`). With it off nothing changes: none of its modules or wording is fetched, the learning hooks
in `core/registry.js` do nothing, and practice, the daily question and every screen are exactly as before
(`tests/adaptive.js` section 1).

To turn it on: set `adaptive: true` under `flags` in `www/config.js` and reload (flags are read once at start-up).
The remote switches (`flags.json`, `docs/release.md`) can turn it on or off for a release without a new build.

## What it does

1. **Your learning** (in Me, under the skill board): how sure we are about each skill, in plain words ("Just
   starting", "Getting there", "Solid", "Strong", or "Not enough answers yet"), how many answers that rests on, the
   kind of question that comes next, and a "Read again" link to the card behind its weakest answers. "What to practise
   next" names the weakest skill, with a one-tap **Practise my weakest skill**: five questions on that skill, picked
   near the person's level. A bar shows the same thing, but is hidden from screen readers and never the only cue.
2. **Practice and the daily question are picked for the person**: due Puppy remembers questions first (the spaced
   review at 1, 3 and 7 days is unchanged), then weak skills, at a level that suits, and not the same question twice
   in a day. The daily question is still the same all day.
3. **"Why?" on every wrong answer**: lesson check questions, practice, the daily question, Puppy remembers, the theory
   test's results, the food, advert, walk and "Yes!" timing games, the hazard room, reading your dog, the kitten
   games, and the simulation (decisions, the debrief's "try next time" lines, the What if? panel, coaching tips). The
   link opens the exact lesson card that explains it (not just the lesson), with "Back to where you were". `#card=<id>`
   (for example `#card=l5-c3`) opens a card from any link. In the simulation, lines about something that went well
   get the same link without "Why?".
4. **A suggested difficulty in the simulation's set-up** (Gentle, Realistic or the real-life trial), from the skills
   the simulation tests. It says "Only a suggestion: you choose", and it does not change the selected mode.

## What it never does

- **It never changes the theory test.** Everyone gets 20 questions from the same bank (5 from each block), with the
  same pass mark (17) and the same minimum per block (3), marked the same way, on the device or by the server
  (`test/theory.js`, `test/marking-online.js`). `tests/adaptive.js` checks that the draw is identical with the flag on and
  off. Adaptivity is for practice and learning only.
- It never takes a medal away or changes how medals are earned (the skill board reads the same evidence as before),
  never hides or locks a lesson, and never changes the certificate.
- It never forces a difficulty in the simulation.
- It never moves with time spent, streaks or points: only with answers.
- It never sends anything anywhere new (see Privacy).

## The model

**Bayesian Knowledge Tracing** (BKT), kept per skill (toilet, feeding, sleep, play, health, law: the skill board's
six) and per lesson card. Each piece of evidence is one answer or game call that was right or wrong, with the item's
difficulty level (1 to 3) and where it came from. The estimate *p* is "how likely it is that this person has got
this", between 0 and 1.

One step, for an item of level *L* from source *s*:

```
right:  post = p (1 - S_L) / ( p (1 - S_L) + (1 - p) G_L )
wrong:  post = p S_L       / ( p S_L       + (1 - p) (1 - G_L) )
learned = post + (1 - post) T
p' = p + W_s (learned - p)            (kept between 0.001 and 0.999)
```

### Parameters (all assumptions)

None of these is fitted to data. They are chosen to be plausible and easy to explain, and should be tuned once the
pilot has real answers. They are in `features/adaptive/model.js` (`PARAMS`, `PICK`).

| Name | Value | Meaning |
|---|---|---|
| Prior, P(L0) | 0.25 | How likely someone already knows a skill before any answers. |
| Learning, P(T) | 0.10 | How likely one go at an item (with its explanation) teaches it. |
| Guess, G by level 1 / 2 / 3 | 0.30 / 0.20 / 0.12 | A right answer by luck or elimination. Easy items are easier to guess. |
| Slip, S by level 1 / 2 / 3 | 0.08 / 0.12 / 0.18 | A wrong answer from someone who does know it. Hard items are easier to slip on. |
| Weight, W: question / game / simulation | 1 / 0.6 / 0.5 | How far one piece of evidence moves the estimate. Games and the simulation mix timing and luck with knowledge. |
| Bands | below 0.4 / 0.7 / 0.9 | "Just starting", "Getting there", "Solid", then "Strong". |
| Minimum evidence | 3 answers | Fewer than this for a skill: "Not enough answers yet" instead of a band. |
| Level that suits | p < 0.4: level 1; < 0.7: level 2; else 3 | Easier items while starting, harder as it grows. |

Consequences: a right answer to a hard question moves the estimate more than a right answer to an easy one; wrong
answers pull it down to a floor of about 0.12 (never 0: each explanation teaches a little); from no answers, three
right answers in a row on level 2 items reach "Strong" (BKT moves quickly; with more answers each one moves it less
far, and one wrong answer drops "Strong" to "Solid"). Tuning the prior, guess and slip is the first
thing to do with pilot data.

### Choosing the next item

Each candidate question gets a score; the highest wins, ties broken at random (for the daily question, by the day's
seed, so it is the same all day).

| Part | Weight | |
|---|---|---|
| due | +3 | a Puppy remembers question due today (spaced review comes first) |
| weak | +2 × (1 - p) | the skill's distance from known |
| fit | +1 × (1 - \|level - level that suits\| / 2) | how close the item's level is to the person's |
| fresh | +0.5 | never answered right yet |
| today | -2 | already answered today |

### The simulation's suggestion

From toilet, sleep, feeding and play (the skills the simulation tests): **Gentle** while we know about fewer than two
of them, or any known one is below 0.4; **Real-life** once their average is 0.7 or more and a quick trial has been
finished; otherwise **Realistic**.

### Evidence

| Where | ref | Counts as |
|---|---|---|
| Lesson check, practice, daily, Puppy remembers, theory test (all through `noteAnswer`) | `q:<id>` | question |
| Food, advert, walk, "Yes!" timing games | `food:<n>`, `advert:<n>`, `walk:<moment>`, `sit` | game |
| Hazard room, reading your dog | `hz:<object>`, `rd:<n>` | game |
| Kitten games | `catgame:<game>:<step>` | game |
| Training games, second set (`games2` flag): each step; Spot the signals, each moment of a scene | `train:<game>:<step>`, `train:spot:<scene>` | game |
| Simulation decisions (best or good: right; poor or harmful: wrong; automatic ones ignored), telling off or pushing away (wrong) | `sim:<lesson tag>` | simulation, each once per seed and time |

The theory test's answers count as evidence (they are answers like any other), but nothing about the person changes
the test itself.

## Mistake to lesson card: the mapping

- Every question (theory bank and lesson check questions, puppy and kitten), food and advert game item, walk moment,
  hazard, reading clip, kitten game step and training game (second set) step or scene carries `card` (a deck card id: `l<n>-c<k>` for an idea card,
  `l<n>-eyes` for "Through your puppy's eyes") and `level` (1 to 3) in its content file. Lesson cards carry `level`
  too. Draft tags, for review with the content (`docs/content-review.md`); translations inherit them from English.
- The simulation's lesson tags (on every decision option and event in `content/en/sim/events.json`, and the debrief's
  lines in `simui/debrief.js`), its coaching steps (`simui/hints.js`) and the "Yes!" game are mapped in
  `features/adaptive/map.js`.
- `tests/adaptive.test.mjs` fails if any of these lacks a card that exists in its course's lessons, so a new question,
  game item or simulation moment needs a card before it can merge. Coverage today: all of them (205 content items
  across the puppy and kitten courses, 18 simulation lesson tags, 9 coaching steps).
- Closest-card choices worth a reviewer's look: XL Bully law questions point to the card on breed and law (`l4-c3`);
  two questions on puppy farms and licensed breeders (`s6`, `s8`) point to `l3-c1`; food game items to the feeding cards (`l6-c1`, kittens
  `l6-c3` and `l6-c4`); the simulation's chewing tag to lesson 10's "Through your puppy's eyes".

## Storage, existing progress and sync

- The model is kept in the progress (`S.learner`, in `trialrun.v1`), so it is saved, and synced with an account when
  progress syncs (`js/cloud.js` uploads the whole progress), exactly as the rest of the progress is. Download my data
  includes it; deleting the account or resetting progress removes it.
- The first time the flag is on, the model is built from the progress someone already has: Puppy remembers (wrong
  answers), the questions answered right, the food game's best run, the advert game, the "Yes!" best, finished hazard
  and reading parts. Nothing else is changed: right answers, Puppy remembers and every medal stay exactly as they were
  (`tests/adaptive.js` section 2). A saved model that cannot be read is built again from progress, never trusted.
- Turning the flag off leaves `S.learner` in the save, unused; turning it on again carries on from it.

## Privacy

The model stays on the device, and in the person's account if they sign in to save their progress. It is not shared
with partners (partner sharing is limited to stops done, test parts passed and the certificate code:
`docs/partner-data-sharing-outline.md`), insurers or anyone else, and it is not sent to usage statistics. Sharing it
with a partner would need its own consent first. The "How this works" section in Your learning says this in plain
words.

## Files

| | |
|---|---|
| `features/adaptive/model.js` | The model: pure functions, no imports (tested in Node). |
| `features/adaptive/map.js` | Simulation tags, coaching steps and the "Yes!" game to lesson cards. |
| `features/adaptive/index.js` | Reads the content tags, keeps `S.learner`, the hooks (`registerLearning`), "Why?" links and `#card=`, practice and daily choice, simulation evidence and suggestion. |
| `features/adaptive/view.js` | Your learning, Practise my weakest skill, the card in Me. |
| `css/adaptive.css`, `content/<locale>/strings-adaptive.json` | Styles and wording (en; de and cy drafts). |
| `tests/adaptive.test.mjs`, `tests/adaptive.js` | Model and mapping; the app with the flag off and on. |

The existing features call three hooks from `core/registry.js`: `noteLearning(ref, right)` after an answer,
`whyLink(ref)` next to a wrong one, and `pickLearning(kind, options)` in practice and the daily question. With the
flag off they return nothing, and the existing code does what it did before.
