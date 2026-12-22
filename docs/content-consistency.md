# Consistent wording

The app should say the same thing the same way everywhere, so the vet, the behaviourist and the lawyer review one
version of each claim, and nothing in the app contradicts itself. This page records the consistency pass of December
2026: what was changed, why, who must confirm it, and what was found but left for the reviewers.

It is a content and tooling pass on wording already shipped: no feature flag, no migration, nothing new loaded by the
app. No welfare fact, number or legal statement was changed. Where two places disagreed, the more cautious existing
wording (or the lesson card the review pack treats as the source) was kept; where it was not clear which is right,
nothing was changed and the question is listed under [For review, not changed](#for-review-not-changed).

The content lint (`npm run content:lint`, `docs/content-lint.md`) now fails on each kind of problem found here, so
it cannot come back. See [The rules that keep it consistent](#the-rules-that-keep-it-consistent).

## The agreed wording

One version of each claim that was worded differently somewhere (in the app, or in the launch marketing that repeats
it). The marketing pack (`trial-run-business/review-packs/marketing/`, claim ids `MC..`) maps each claim to the app
items below; its copy is edited in the business repository, not here.

| Claim | The one wording | Where it lives (the source) | Reviewer | Marketing claim |
|---|---|---|---|---|
| A wag on its own | "A wagging tail does not always mean a friendly dog. Read the whole body: ears, eyes, mouth, weight and tail together." | `lessons.json` lesson 9, card `l9-c1`; the lesson 9 clip says the same | behaviourist | MC30 (marketing says "happy" and "body" in some places) |
| The game, and telling a puppy off | "The puppy is never hurt, and telling it off never helps." Never "the puppy is never punished": the trials let you tell it off. In the app: "Your puppy is never hurt." (puppy trial) and "Your kitten is never hurt." (kitten trial) | marketing MC05; the trials' set-up notes | behaviourist | MC05 |
| Toilet trips | "Take the puppy out after waking, after eating, after play, and about every hour in between. Praise it for going in the right place. Never punish an accident: clean up and go out more often." | `lessons.json` `l5-c3`; the first run gives the same times | behaviourist | MC01, MC03, MC04 |
| Dog licences (UK) | In England, Scotland and Wales you do not need a licence to own a dog; in Northern Ireland every dog needs a licence from the local council. The app states only the Northern Ireland rule (`places.json` `ni-r1`) and never says that no licence is needed | `places.json` `ni-r1` | lawyer (P145) | MC44 |
| Labels for rooms and places | Sentence case wherever a label stands on its own: "Garden door", "Kitchen", "Living room". Lowered by the code (`midSentence()`) inside a sentence: "Carry to the kitchen" | `strings-sim.json` `sim.ui.room.*`, `sim.ui.obj.*`; `strings.json` `onboarding.garden_door` | native speaker | |
| Titles that ask | A Road stop or lesson title phrased as a question ends with a question mark, in every language | `rescue-road.json`, `lessons.json` | native speaker | |

## What was changed

15 strings: 8 in English, 1 in German, 6 in Welsh. None changes the meaning of the English, so no translation needs
redoing (see [Translations](#translations)).

| String id | Locale | Before | After | Why | Must confirm |
|---|---|---|---|---|---|
| `rescue-road.json#items[stop-1].title` | en | Is a rescue dog right for you | Is a rescue dog right for you? | A question without its question mark (`docs/ux-ideas.md` item 10) | native speaker (editor) |
| `rescue-road.json#items[stop-1].title` | de | Passt ein Tierschutzhund zu dir | Passt ein Tierschutzhund zu dir? | The same question, the same mark | German reviewer |
| `rescue-road.json#items[stop-1].title` | cy | Ai ci achub yw’r dewis iawn i chi | Ai ci achub yw’r dewis iawn i chi? | The same question, the same mark | Welsh reviewer |
| `strings-sim.json#sim.ui.room.kitchen` | en | kitchen | Kitchen | The puppy trial's room buttons were in small letters; every other label, including the first run's "Garden door", is in sentence case (item 10) | native speaker (editor) |
| `strings-sim.json#sim.ui.room.living` | en | living room | Living room | as above | native speaker (editor) |
| `strings-sim.json#sim.ui.room.hall` | en | hall | Hall | as above | native speaker (editor) |
| `strings-sim.json#sim.ui.room.garden` | en | garden | Garden | as above | native speaker (editor) |
| `strings-sim.json#sim.ui.room.bedroom` | en | bedroom | Bedroom | as above (the bedroom button shows at night) | native speaker (editor) |
| `strings-sim.json#sim.ui.room.kitchen` | cy | cegin | Cegin | as above; German already had capitals (Küche) | Welsh reviewer |
| `strings-sim.json#sim.ui.room.living` | cy | lolfa | Lolfa | as above | Welsh reviewer |
| `strings-sim.json#sim.ui.room.hall` | cy | cyntedd | Cyntedd | as above | Welsh reviewer |
| `strings-sim.json#sim.ui.room.garden` | cy | gardd | Gardd | as above | Welsh reviewer |
| `strings-sim.json#sim.ui.room.bedroom` | cy | ystafell wely | Ystafell wely | as above | Welsh reviewer |
| `strings-kitsim.json#kitsim.ev.ks-tray-kind` | en | Kitten trial: never punished an accident or a scared kitten | Kitten trial: no accident or scared kitten punished | "never punished" is the phrase marketing dropped because it reads as a claim about the game (MC05). This line is about what the player did, now in the puppy trial's words ("a whole trial with no accident punished") | behaviourist |
| `strings-sim.json#sim.ui.setup_note` | en | Your puppy never gets hurt. Things that go wrong become lessons. | Your puppy is never hurt. Things that go wrong become lessons. | The agreed wording ("the puppy is never hurt"), as the kitten trial already says ("Your kitten is never hurt.") | behaviourist |

Code that goes with them (display only; the words people read are the same as before apart from the capitals):

- `features/simui/scene.js`, `simui/play.js`, `replay/view.js`: the room names are labels now, so a sentence that
  contains one lowers it with `midSentence()` ("Go to the kitchen", "Carry to the kitchen", the replay's picture
  description), as the app already does for skill levels. German keeps its capitals (`meta.json`
  `midSentenceLowercase: false`). The room buttons and the replay's "Where" show the label: "Kitchen".
- `features/kitsim/view.js`: the kitten trial's room heading (bold, above the room) was the room's in-sentence name
  ("kitchen"); it now starts with a capital ("Kitchen", "Kitten's room"). The kitten rooms' names in
  `kitsim/rooms.json` are unchanged because they are used inside sentences ("A scratching post in the kitchen").
- `features/progress.js`: the "Stop done" message ends the title's sentence with its own question mark ("Stop 1
  done: Is a rescue dog right for you? {name} is now …", not "you?. {name}").

Nothing generated from content changed: the simulation bundles (`tools/sim-bundle-data.mjs`,
`tools/kitsim-bundle-data.mjs`) were rebuilt and are identical, the search pages (`npm run seo:check`) and the Ask
helper's course (`scripts/extract-course.mjs`, lessons and rules only) are untouched, and no email changed.

### Lesson clips

No lesson card, check question or lesson title that a clip narrates was changed, so every clip's narration still
matches its captions and its card. The captions (`www/video/lessons/*/*/captions.vtt`) are written by the clip
maker (`narrate.py`, outside this repository) and are not generated from the lesson text here. Two clips say claims
from the table above, in the agreed words: puppy lesson 5 ("Praise it for going in the right place, and never
punish an accident.") and puppy lesson 9 ("A wagging tail does not always mean a friendly dog."). Nothing to
re-render.

## For review, not changed

| # | What | Where | Why not changed | Reviewer |
|---|---|---|---|---|
| R1 | Lesson 1 "Is now the right time?" counts towards the "Play and training" skill (`lessons.json` `lesson-1` `skill: "play"`), so the Learn tab files it there | `lessons.json`, `skills.json` | Not clearly a data bug: none of the six skills (toilet, feeding, sleep, play, health, law) fits a lesson about whether to get a dog; lesson 2, "Choosing well", is filed under health; and the skill's own evidence list (`skills.json` `play`) does not name lesson 1, so moving it changes no medal. Choose a skill, or a new one for choosing a dog (`docs/ux-ideas.md` item 10) | owner, editor |
| R2 | When to praise a wee: the app says "praise it for going in the right place" (`l5-c3`, no timing) and, in the trial, "rewarded straight away" (`strings-sim.json` `sim.line.rewardOnTime`, `strings-replay.json` `replay.tip.reward`). The marketing says "as it goes" in posts and "the moment it finishes" in blog B08 | `lessons.json` `l5-c3`; marketing MC03 | The app does not contradict itself; the marketing's two timings differ and only the behaviourist can say which is right (or whether both are). If one is chosen, add it to `l5-c3` and the posts together | behaviourist |
| R3 | How often to take a young puppy out: the lesson and the first run say "about every hour in between"; the trial's source notes for reviewers say "Every 2 h" (Dogs Trust, `sim/sources.json` S2) and "Every 2 to 3 h in the day" (PDSA, S3) | `lessons.json` `l5-c3`, `strings.json` `onboarding.puppies_need_the_toilet_after`, `sim/sources.json` | A number: left as it is. The app's own text (every hour) is the more frequent, so the more cautious; the source notes are not shown to users, but the sources should support the lesson | vet, behaviourist |
| R4 | "Telling it off never helps" (MC05) is not said in the app as one sentence. The trials say why in each case ("Telling off doesn't teach where to go. It teaches your puppy to hide when it needs to wee.", `sim.ui.why.punish_effect`). Should the puppy trial's set-up note add it ("Your puppy is never hurt, and telling it off never helps.")? | `strings-sim.json` `sim.ui.setup_note` | Adding it would add a claim; the agreed sentence waits for the behaviourist's verdict on MC05 | behaviourist |
| R5 | The marketing's wagging-tail copy says "happy" (CX1, the R22 caption, pin E3) and "body"; the app says "friendly" and "weight" (`l9-c1`, the lesson 9 clip) | business repository; marketing MC30 | The app is already the cautious version; the marketing copy is edited in the business repository | behaviourist |
| R6 | The first run's drawn puppy is described to screen readers as "{name}, happy" after its first wee in the garden, while it wags (`strings.json` `onboarding.dog_happy`) | `strings.json` | It describes the game's own puppy, not how to read a real dog; listed so the behaviourist sees every place the app pairs a wag with a mood | behaviourist |
| R7 | The kitten course says a raised tail is "A friendly greeting. Your kitten is happy to see you." (`strings-cats.json` `cats.room.mean.tailup`); the kitten trial says "tail held straight up: a friendly hello" (`kitsim/bodylang.json`) | `strings-cats.json`, `kitsim/bodylang.json` | They agree; the lint's wag rule is about dogs only. Should cats get the same "read the whole cat" caution? | behaviourist |
| R8 | The rescue Road's first stop asks "Is a rescue dog right for you?"; its first lesson asks "Is an adult rescue dog right for you?" (`rescue-lessons.json` `lesson-1`) | `rescue-road.json`, `rescue-lessons.json` | Probably on purpose (the stop also holds the matcher); one wording would read better | editor |
| R9 | Four wordings of "the certificate is not an official licence" (the certificate screen, the kitten certificate, the certificate email, the partner portal) | `strings.json`, `strings-cats.json`, `emails/certificate.json`, `strings-partners.json` | Legal wording: P146 | lawyer |
| R10 | Dog licences: the app is consistent (only the Northern Ireland rule, `ni-r1`); the lint now guards it. The summary the rule's message uses needs the lawyer | `scripts/content-lint.mjs` | P145 | lawyer |

## Translations

German and Welsh were changed only where the English changed in a way the translation has to follow: the rescue
stop's question mark (both) and the room labels' capitals (Welsh; German nouns already have them). The other two
English changes keep their meaning ("Deinem Welpen passiert nie etwas" already says "is never hurt"; the German and
Welsh kitten-trial lines say what the player did, which is what the new English says too), so their translations
still hold. The lint's banned phrases are checked in English only.

In the translation memory (`docs/langs.md`) those eight keys were recorded against the new English
(`docs/i18n/tm-baseline.json`), so none shows as stale and nothing needs re-translating. The native speakers see the
German and Welsh changes in the table above. `docs/i18n/translation-gaps.md` has the same note.

## The rules that keep it consistent

In `scripts/content-lint.mjs` (`docs/content-lint.md`). Each is an error, so CI fails; each has a fixture with the
old problem in `tests/fixtures/content-lint/consistency/` and a test in `tests/content-lint.test.mjs`.

| Rule | Check | Fails on | Allowed |
|---|---|---|---|
| Never punished | Banned phrase (English text: content, emails, the simulations, `www/*.html`, `www/guides/`) | "never punished", "is never punished", "never gets punished" | "Never punish an accident" (advice); "no accident punished" (what the player did) |
| A wag means happy | Banned phrase | "a wagging tail means a happy dog", "wagging shows a friendly dog", "a happy wag", "wagging happily" | a sentence that calls it a myth; "does not always mean a friendly dog" |
| No licence needed | Banned phrase (to the lawyer) | "you don't need a licence", "no dog licence is needed", "not required to have a licence" | the same text names Northern Ireland |
| Label case | Label case (every language) | a room or place label (`sim.ui.room.*`, `sim.ui.obj.*`, the first run's garden door, bed and bowl, the kitten first run's tray) that starts with a small letter, or in English is in Title Case; a room name in `sim/rooms.json` or `kitsim/rooms.json` (used inside sentences) that starts with a capital, except in German | a label that starts with a `{placeholder}` |
| Question mark | Question mark (every language) | an English Road stop, Road item or lesson title that starts like a question ("Is ...", "Can ...", "What is ...", "How do ...") without a "?"; a translation of a title that ends in "?" without one | "Where you live", "When something is wrong", "How your pet learns" |

To change an agreed wording: get the reviewer named above to agree it, change every place in the table, then
change the rule's message (`BANNED` in `scripts/content-lint.mjs`) to match. To add a rule: add it to `BANNED` (or a
check next to the others), a fixture with the problem, a test, and a row here.
