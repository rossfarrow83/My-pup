# Training games, second set (games2): content for review

Status: **draft**. Every item in `www/content/en/games2.json` (and the German and Welsh drafts) is `status: "draft"`,
with no reviewer. The games are behind the `games2` flag, which ships **off**, and the remote flag policy
(`core/remote-flags.js`) can switch them off but not on, so a release decides, after this review.

The review system already lists them: `npm run review:check` shows the pack "Training games, second set (games2
flag)" (39 items). The behaviourist checks all of it; the vet is added for Handling with consent, the chocolate step
and the swallowed sock step (`features/review-plan.js`), and keyword rules add the vet or a lawyer where the text needs
one (for example livestock on the recall game's last step).

## What the games are

Six short games (one to three minutes), on the Puppy tab after the first set and on their own screen (`#g2`).
Five are step by step: a scene (the puppy drawn in an existing pose and mood, never hurt), a caption, then either a
choice of three or an order puzzle (tap the steps in order). After each answer: the grade, why, the best choice, every
option with its grade and reason, and a link to the lesson card that explains it ("Why?" with the adaptive flag on).

Scoring is for understanding, never speed: best 2 points, ok 1, poor 0. An order puzzle is best when every step is in
place, ok when at least 60% are. "Played well" (badges, skills) is 75% of the points.

| Game | Steps | Skill | Cards it links to |
|---|---|---|---|
| Come when called | name then reward; build the recall (order); can't win, don't call; don't call to end the fun; a late arrival; where to practise near livestock | Play and training | l8-c3, l4-c4 |
| Loose lead: the next level | stop when the lead goes tight; where to reward; sniff breaks on cue; another dog; a squirrel; too busy to take a treat. Distractions shown as few, more, lots | Play and training | l8-c3, l10-c2, l8-c1 |
| Settle on a mat | when to start; first paw on the mat; reward calm; build duration (order); release before it gets up; visitors | Play and training | l8-c3, l5-c4, l10-c2 |
| Leave it | the steps (order); closed fist; a sock (swap, not snatch); chocolate; a bone it is guarding; food on the pavement | Play and training | l8-c3, l10-eyes, l6-c2, l9-c4 |
| Handling with consent | leans in; moves away; a paw check (order); the chin rest stop/start button; teeth; at the vet | Health and safety | l9-c1, l9-c2, l7-eyes |
| Spot the signals | three scenes (park, a visitor, bath time), six moments each: say relaxed, play, stress or fear | Health and safety | l9-c1, l9-c2 |

Spot the signals is the one game where timing is the skill: each moment shows for 3.2 seconds at Normal speed
(stretched by Slow, shortened by Fast) and an answer must come while it is on screen; no answer counts as relaxed.
With **No time limit** nothing moves by itself (you choose a sign, then press Next moment), and that score is kept
separately ("no time limit"); the badge and skill accept either. Reduced motion removes the small fade-in.

## Welfare rules (checked by `tests/games2.js`)

- Every punishment-based option is marked `aversive` and graded **poor**, with a reason: jerking the lead, shouting,
  pulling back hard, choke or prong collars, pushing a puppy down, tapping its nose, telling it off for coming late
  or for being "silly" at the vet, holding it still, taking a guarded bone "to show it who is boss".
- The puppy is only ever drawn with the app's existing poses and moods (stand, walk, sit, lie, bow, sniff, happy,
  down, paw; happy, needy, asleep, lick, yawn, whale eye, stiff, hyper, growl). Nothing shows it hurt.
- The chocolate step has one best answer (swap it, then call the vet if it ate any) and two poor ones.

## Game assumptions (no source yet: shown in the game as "Game assumption")

1. Recall, build: move on to the next step when it comes straight away about four times out of five.
2. Loose lead, busy street: a puppy that will not take a treat it usually loves is often too stressed or excited to
   learn.
3. Settle, duration: stretch the gap between treats by a few seconds at a time, only while it stays relaxed.
4. Settle, release: a first settle session of a minute or two is plenty.
5. Handling, paw check: start with a second or two of handling for each treat.

Game settings, not behaviour claims (in code, not shown as assumptions): the points per grade, 75% for "played well",
60% for an ok order, 3.2 seconds a moment in Spot the signals (`FRAME_MS` in `features/games2/spot.js`).

## Questions for the behaviourist

1. Spot the signals uses four signs: relaxed, play, stress (uneasy: lip licking, yawning, looking away, whale eye,
   going stiff) and fear (wants to get away: tail tucked, crouching, trembling, hiding). Is the line between stress
   and fear drawn where you would draw it? The same face (whale eye) is stress in one bath-time moment and fear in the
   next, where it trembles and scrambles to get out: is that fair to ask?
2. Is 3.2 seconds a moment (at Normal speed) fair for someone new to body language? Should "no answer" count as
   relaxed, or as wrong?
3. The five assumptions above: are the numbers right, or should they be replaced with a source or a range?
4. The "ok" grades: each step has one option graded ok (partly right). Are any of them actually poor, or best?
   For example, recall "end the fun": walking over and clipping the lead on without calling is ok; calling a few times
   during play, rewarding and letting it go again, is best; calling once and leaving every time is poor.
5. Recall near livestock: the best answer keeps the puppy on the lead or a long line. Is the wording strong enough
   (the law on dogs worrying livestock is for the lawyer, who the keyword rules add)?
6. Leave it with a guarded bone: the best answer is to walk on and practise swaps later, and to get help from a
   qualified behaviourist if it guards things often. Is that the right first advice for a new owner?
7. Handling: the chin rest as a start/stop button, and stopping at once when the puppy lifts its head. Is this the
   consent-based handling you would teach first? Is the order of the paw-check steps right?
8. At the vet: the best answer is to tell the vet and ask for breaks, treats or a check on the floor. Anything to add
   (for example, a "happy visit" with no examination)?
9. Each step links one lesson card. Where the course has no card that fits well (sniff breaks, the settle mat), the
   nearest is used: l10-c2 "Brains need work too", l5-c4 "Alone time is taught". Should the course have a card on
   recall, loose lead walking or consent-based handling?
10. Badges and skills: these games add two pieces of evidence to Play and training and two to Health and safety. A
    level already reached is kept (`features/skills.js`). Is that the right weight?
11. The Road: with the flag on, the games become one item on stop 5 (Play, training and walks) and one on stop 6
    (Health and safety), so they are needed to finish those stops (a stop already done stays done). Should they be
    required, or optional extras?

## For the vet

- Handling with consent: the teeth step (lift the lip at the side for a second, then a treat), the paw and ear checks,
  and the vet visit step.
- Leave it: chocolate (call the vet if it ate any) and a swallowed sock.

## Translations

German and Welsh drafts follow `docs/i18n/glossary-de.md` and `glossary-cy.md` (du; chi). They need a native speaker
as well as the specialists. Grades, poses, moods and signs are copied from English by the content tooling; only the
words are translated.

## Where it lives

- Content: `www/content/<locale>/games2.json`, wording `strings-games2.json`.
- Code: `www/js/app/features/games2/games.js` (the five step games, the list, scores, road, badges, skills) and
  `spot.js` (Spot the signals). Loaded with `later(...)` in `main.js` only when the flag is on, for the puppy course.
- Adaptive learning: each step is evidence `train:<game>:<step>` (a scene: `train:spot:<scene>`), resolved in
  `features/adaptive/index.js` from the step's `card` and `level`; `tests/adaptive.test.mjs` checks every card exists.
- Road: two items, "Training games: recall, loose lead, settle, leave it" (stop 5) and "Training games: handling and
  spotting signals" (stop 6), only while the flag is on.
- Badges: Comes back (recall played well), Calm, kind hands (settle and handling), Quick eyes (Spot the signals).
- Tests: `tests/games2.js`.
