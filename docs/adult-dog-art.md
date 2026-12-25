# The adult dog (art2 with the rescue flag)

An adult dog in the redrawn puppy's style, for the adult rescue dog course (`docs/rescue-track.md`). Until now the
rescue course, the "Which course?" choice and anything about an older dog showed the puppy. Marketing Shorts YS32 to
YS34 had to use puppy art for the same reason; on 25 December they were re-rendered with the adult dog (grey muzzle
for YS34), in the business pack (see "Owner steps" for the review).

## What it is

- **The same drawing system, not a copy.** The adult dog is the puppy's art (`art2/puppy-art.js build`) with an
  adult's *form*: where the head sits, the nose, eye size and place, ear size, and its own head (on a neck), body,
  tail and collar shapes. The puppy's form is the default, and the puppy is built exactly as before.
  It is drawn by the same rig (`pupanim/rig.js`), so it has every clip (pose) the puppy has, every body-language
  signal, the same layers (ears, eyes, mouth, tail, wag), the brows and shape cues of `art2/style.js`, and the poses
  on the way between poses (`art2/motion.js`, `Art2Rig`).
- **An adult, not a big puppy:**
  - longer legs and body, a deeper chest and a tuck-up at the waist;
  - a smaller head carried higher on a neck, a longer muzzle with a stop, smaller almond eyes, no blush;
  - a longer tail carried lower.
- **The same three sizes (S, M, L) and five coat patterns** (solid, two-tone, merle, brindle, spots), and the same
  ear types (drop, rose, bat). Size comes from the breed, as for the puppy.
- **Poses.** All 21 clips: standing, walking, trotting, zoomies, sniffing, eating, chewing, mouthing, playing, the
  play bow, sitting, offering a paw, whining, lying down, asleep, squatting, cowering, freezing, the happy wag,
  jumping up and being lifted. Where an adult's longer legs and neck want other angles (sitting, lying, nose to the
  floor, the play bow, cowering, squatting, jumping up), `art2/adult-style.js` sets them for the adult only.
  The puppy's signal rules are applied again after these, so a signal always wins over the pose, as for the puppy.
- **Body language** is the puppy's: relaxed, playful, alert, worried and stressed (ears, tail tucked, sweat drop),
  lip lick (the tongue), whale eye, yawn, growl (teeth, tense brows), asleep ("z z"). All of it is shapes, never
  colour alone.
- **An older dog: a grey muzzle.** A style option, not another animal: the grey shapes are in the art and show only
  with the `pr-senior` class (`adult-art.js SENIOR`). In the rescue course, Me offers "Grey muzzle (an older dog)",
  kept in `S.pup.greyMuzzle` (each course keeps its own `pup`). The front-on face has it too.
- **Front-on face** (`art2/face.js adultFace`): the puppy's moods, ears, eyes, brows and mouths on an adult's head.

## Where it is used

| Where | What |
|---|---|
| "Which course?" (first run and Me) | the adult dog for "An adult rescue dog", the puppy for "A puppy" (on any dog page load with both flags on) |
| The rescue course | everywhere the puppy was drawn: the Road, the dog tab's room (alive), the quick trial (the course's trial room), the walk, the hand-over, Me's looks and coat patterns, the front-on faces (lessons, the reading test, trial events), the share card, and the game room if it is shown |
| The rescue course's topic guides (`www/guides/`, `docs/seo.md`) | their share pictures (`scripts/guide-images.mjs`): the adult dog's front-on face (`adultFace`) in the lesson's mood, where the puppy guides show the puppy's. Only made once `rescue` is on; the pages themselves draw no face |

## Flag behaviour

- It needs both `art2` (on as shipped) and `rescue` (off as shipped). No new flag: it is part of the redrawn art, and
  it only shows with the rescue course. A remote switch can turn either off, never on (`core/remote-flags.js`).
- `main.js` loads `features/art2/adult.js` after the first screen on a dog page load when both are on (never on a
  kitten page). With either off nothing of it is fetched and every drawing is as before: with `rescue` off there is
  no rescue course; with `art2` off the rescue course keeps the old drawings.
- The puppy and the kitten are unchanged, byte for byte: `tests/adultdog.js` compares fingerprints of every puppy and
  kitten drawing, face, card and stylesheet with `tests/fixtures/art2-fingerprint.json`, written before the adult dog
  was added, on a puppy page with and without the adult dog loaded and on a kitten page.

## Accessibility

- Every drawing is an image with a name that says who, the pose and the body language: "Rex, lying down, relaxed",
  "An adult rescue dog, standing, relaxed", "an older dog, sitting, licking its lips". Faces: "Rex, an adult dog,
  licking its lips". Wording in `strings-art2.json` (`art2.adult.*`) in en, de and cy; the faces reuse
  `puppy.drawing.*`.
- Dark mode: light outlines where it stands on the dark page (the Road, Me, the dog tab's room, the course choice),
  as the puppy's.
- Reduced motion (system or the Motion setting): nothing moves, pose changes are instant (the puppy's rules).
- The grey muzzle choice is a toggle button (`aria-pressed`), works by keyboard and keeps focus.

## Files

| File | What |
|---|---|
| `features/art2/adult.js` | Entry: the rescue course's drawings (`useArt`, `setPuppyArt`, `setPuppyRig`), the course choice (`puppy/drawing.js setAdultArt`), the grey muzzle choice in Me, names. `window.TR.art2Adult` for tests. |
| `features/art2/adult-art.js` | The adult's form and shapes; `SENIOR` (the grey muzzle). |
| `features/art2/adult-style.js` | The adult's pose angles and grey muzzle; the puppy's signal rules again after them. |
| `features/art2/puppy-art.js` | `build(dims, form)` and `PUPPY_FORM` (the puppy's, unchanged output). |
| `features/art2/face.js` | `adultFace` (the puppy's `face` unchanged). |

Hooks in existing code, each unused without the adult dog: `pupanim/rig.js puppySvg` takes `art` and `sig` options;
`puppy/drawing.js setAdultArt`, `adultBody`, `pupBody`; `rescue/track.js` draws the course choice with them.

## Tests

`node tests/adultdog.js` (in CI after the other app suites, and under the axe hook in `tests/a11y.js`): flag off three
ways; the puppy and kitten fingerprints; every clip in every size and coat (315 drawings) as an adult, on the ground,
named; every signal and face; adult proportions against the puppy's; the grey muzzle; poses on the way; the rescue
Road, dog tab, quick trial, share card and Me (grey muzzle by keyboard, kept after a reload); the course choice on a
puppy page and in the first run; dark mode, reduced motion, de and cy names; axe at 320 px light and dark.

It writes a contact sheet of every pose, size and coat, the older dog, the signals and the faces, with the puppy for
scale, to the temp folder (`adultdog-sheet.png`, or `ADULTDOG_SHEET=path`). Screenshots go to `tests/shots/adultdog/`.
After a deliberate change to the puppy or kitten art, write the fingerprints again with
`node tests/adultdog.js --write-fingerprint`.

## Owner steps and review

- **Look at the contact sheet** and the screenshots, and decide whether this stand-in is good enough for the rescue
  course pilot and for Shorts YS32 to YS34, or whether an illustrator should redraw it (an illustrator's art can
  replace `adult-art.js` with literal shapes in the same format, as for the puppy: `docs/art2.md`).
- **de and cy wording** (`art2.adult.*`) are drafts for a native speaker (`docs/i18n/translation-gaps.md`).
- Body language is drawn as the puppy's is; nothing new is claimed about adult or older dogs. No legal items.
