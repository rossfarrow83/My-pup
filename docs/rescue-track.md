# The adult rescue dog course (`rescue` flag)

A third course beside the puppy course and the kitten course. It is for people planning to adopt an adult dog
(roughly a year old or more, seniors included) from a rescue. **Every word of it is a draft** for a vet, a
behaviourist and a lawyer to check. Nothing has been reviewed yet.

## Flag behaviour

- `rescue` is off in `core/flags.js` and `www/config.js`. A remote switch (`core/remote-flags.js`,
  `REMOTE_POLICY`) can only turn it off.
- **Flag off:** the app works as before. No `features/rescue/` module and no `rescue-*.json` or
  `strings-rescue.json` file is fetched. There is one exception. A save left in the rescue course (`S.track ===
  "rescue"`) when the flag goes off loads `track.js`, which puts the puppy course back (`backToPuppy()`) and
  reloads. The rescue progress is kept in `S.spare.rescue`.
- **Flag on:**
  - A new visitor sees "Which course?" (view `track`) before the intro, with a puppy, an adult rescue dog and, if
    `cats` is on, a kitten. It replaces the cats course's "puppy or kitten" screen.
  - In Me, the course card (`#track-card`, replacing `#species-card`) lets people switch at any time. Progress is
    kept per course: the dog course not in use is kept in `S.spare.puppy` or `S.spare.rescue`, and the kitten course
    keeps its own as before.
- One course per page load, as with the kitten course. Switching reloads the page.

## Design

The course follows the kitten course's model (`cats/species.js` and `cats/course.js`): the course's content files are swapped in for
the puppy files through `addContentFilter`, so the Road, Learn, the test, the trial, the certificate, skills and
badges all work unchanged.

| File | What it does |
|---|---|
| `features/rescue/track.js` | The course: the choice screen, the Me card, progress kept per course, the content swap (filter order 510, after the kitten course's 500), the wording (`rescue.over.<key>` where the puppy wording does not fit, otherwise puppy words become dog words in en, de and cy), the certificate's "Course: Adopting an adult rescue dog" line, a match note, and skill and badge sources for the lessons. |
| `features/rescue/week.js` | The new game, "First week plan" (view `rweek`, a road item on stop 4 and a Learn card after lesson 6). |
| `features/rescue/trial.js` | The adult-dog quick trial: adult toilet rates, three adult-dog events, and the live trial left out. |

**Content swapped in** (`www/content/<locale>/rescue-<name>.json` in place of `<name>.json`): `lessons` (12
lessons of 4 cards), `check-questions`, `lesson-try`, `question-bank` (32 items in 4 blocks of 8: choose, match,
home, behaviour), `road` (10 stops), `skills` (the six skills relabelled), `badges` (relabelled, plus
`firstweek` and `decompress`), `game-advert` (a too-good-to-be-true rescue listing) and `trial-events`.
`rescue-places.json` is merged into `places.json`: its handover steps replace the buying steps, and its rules are
added to the places they name. `rescue-week.json` is the new game, and `strings-rescue.json` holds the wording.

**Reused with reworded text:** hazards, reading the dog, the food game and the walk game. "Puppy" becomes "dog" and
the puppy-only cards are dropped. The sit and wee games, the breed matcher (as a "kind of dog" shortlist), the local
rules and the theory test are reused as they are.

**Lessons:**
1. Is an adult rescue dog right for you?
2. Meeting and matching (energy, size, other pets, children, the dog's history and what is unknown)
3. Choosing a rescue responsibly (reputable rescues, home checks, adoption fees and contracts in general terms,
   "rescue" fronts for dealers)
4. The law when you adopt (microchip keeper details, the collar ID tag)
5. Home and a safe space
6. The first weeks: decompression (the "3 days, 3 weeks, 3 months" rule of thumb, labelled as one)
7. Trust and consent-based handling
8. Common issues: alone time and toilet training
9. Common issues: guarding, reactivity and fear
10. Getting the right help (a qualified, reward-based behaviourist, no aversive methods; returning a dog to the
    rescue as a responsible option, in non-judgemental wording)
11. Health and the vet (registration, existing conditions, pre-existing exclusions in insurance in general terms)
12. Older dogs (mobility, teeth, diet, comfort)

**Test:** the existing test with the rescue bank: 20 questions, 5 from each block, with the usual pass rules (17 of
20 and at least 3 in each block). Practice uses the same bank.

**First week plan** (`rescue-week.json`): seven steps, some putting things in order and some choosing one answer:
the first day, visitors, a dog that hides, walks, building up alone time, the food bowl, and the week as a whole.
- It can be played by keyboard and screen reader. After each answer, focus moves to the feedback (`#rw-fb`,
  `role=status`), which gives a reason for every option and links to the lesson when the answer is wrong.
- The score counts understanding: one point a step, only if right first time.
- A full score earns the `firstweek` badge, and playing it counts as evidence for the Decompression skill.
- It reuses the analytics event `game_finished` with `game: "rescue-week"`, which the catalogue allows. No new event
  or property was added.

**Trial:** the quick trial (`features/trial/quick.js`) now reads its toilet rates from an exported `RATES`. The
course sets adult rates (`dayToilet 9, napToilet 5, nightToilet 3`, against the puppy's 14, 8 and 7; a **game
assumption**) and adds three adult-dog events: visitors on day 1, a dog that hides on day 2, and a lunge on the lead
on day 3. The other events in `rescue-trial-events.json` are rewritten for an adult dog (the nights are about a
dog that paces or wakes at a noise, not toilet trips). The live (hour-by-hour) trial
and the realistic simulation are not offered in this course: `simui/load.js` keeps `SIM_WANTED` false on a rescue
page, and the trial screen says the live trial is to come. No sim engine file was changed.

## Sources (named, not linked)

The lessons name three bodies: the Association of Dogs and Cats Homes (ADCH), the Animal Behaviour and Training
Council (ABTC) and the Association of Pet Behaviour Counsellors (APBC). No URL, statistic, phone number or rescue
name is given. The advice is written to match the general published guidance of UK bodies, which reviewers may want
to check it against:
- ADCH, ABTC and APBC
- RSPCA, Dogs Trust, Battersea and Blue Cross
- the British Veterinary Association (BVA) and PDSA
- The Kennel Club

**Game assumptions** (not from a source):
- the adult toilet rates
- the trial's costs, which are the puppy trial's
- the order the First week plan treats as right
- the made-up listing in the advert game

## For reviewers

All items are in the review plan (`features/review-plan.js`) in four areas: `rescue-choose`, `rescue-care`,
`rescue-behaviour` and `rescue-app`. Run `npm run -s review:check`.

**Vet:**
- Lesson 11 (vet registration, existing conditions, the first check)
- Lesson 12 (older dogs: mobility, teeth, diet, comfort)
- Lesson 5 (home safety)
- The trial's stomach and vet events
- The test items in the `home` block

**Behaviourist:**
- Lessons 2 and 6–10
- The 3-3-3 rule of thumb and its wording
- The First week plan's right orders and every reason it gives
- The adult trial events (visitors, hiding, lunge)
- The test items in the `match` and `behaviour` blocks
- Whether the "consent-based handling" wording matches current ABTC practice

**Lawyer:**
- Lesson 4, and the handover steps and rules in `rescue-places.json`. Every rule is marked `checked: 0` ("to
  check"), including:
  - updating the microchip keeper details on transfer in England, Scotland, Wales and Northern Ireland
  - the collar and ID tag
  - the ban on electronic shock collars in England and Wales
  - what an adoption contract usually says
- Lesson 3 on fees and contracts
- Lesson 11 on pre-existing exclusions in insurance, which is in general terms only
- The `choose` block of the test

**Rescue sector (ADCH member or similar):**
- Lesson 3 (red flags and home checks)
- The returning-a-dog card in lesson 10, for tone
- The listing exercise

**Native speakers:** de and cy are drafts. See `docs/i18n/glossary-de.md` and `docs/i18n/welsh.md`.

## Questions for reviewers

1. Is "3 days, 3 weeks, 3 months" acceptable as a labelled rule of thumb, or should it be dropped?
2. Should the course say an age ("about a year or older") at all? Rescues use different cut-offs.
3. Microchip keeper details on adoption: is it the rescue or the adopter who must update the database, in each
   nation? The draft tells the adopter to check it is done.
4. Is the shock collar rule right for England and Wales? Should Scotland's guidance be mentioned?
5. Insurance and pre-existing conditions: is the general wording safe, with no product named?
6. The trial's lifetime cost line uses the puppy formula (about 11 years), which overstates the cost for an
   adult or senior dog. Should it be scaled by age, or hidden in this course?
7. Scotland's handover steps in `places.json` are written for buying a dog. The rescue general steps replace the
   steps for every place. Is a Scotland-specific adoption step needed?

## Left to do

- **A live trial for an adult dog**, and the realistic simulation for one. Both need sim engine changes, so they
  are left out on purpose.
- The puppy-only features have not been adapted: the companion ("Puppy's here"), check-ins, the second games set,
  seasons, replay and sim2. They still show with puppy wording if their flags are on.
- **Inherited mapping:**
  - The "Come" trick needs bronze in the law skill, which here is "Choosing well and the law".
  - The adaptive model's whyLink is dropped for the reused reworded items.
- The trial's costs and the lifetime cost are the puppy's.
- de and cy native review.
- Professional illustrations of an adult dog. With `art2` on (as shipped) the course draws an adult dog in the
  redrawn style, with an optional grey muzzle for an older dog (`docs/adult-dog-art.md`); an illustrator may still
  redraw it.
