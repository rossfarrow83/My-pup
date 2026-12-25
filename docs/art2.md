# The redrawn puppy and kitten (`art2` flag)

New art for the puppy and the kitten, and a lightly polished game room, so the game looks like a finished product.
It changes only how things look and move. The game, its rooms, objects, places, wording and scoring are unchanged.

**Status: on by default since December 2026** (the owner's decision, after a before/after comparison). `art2: true`
is set in `www/js/app/core/flags.js` and `www/config.js`; `art2: false` in `www/config.js` brings back the earlier
drawings exactly as they were. A remote switch may turn it off but never on (`core/remote-flags.js`). The offline
investor demo switches every flag on (`scripts/demo.mjs`), so it already shows the new art. The art is drawn in code as a stand-in for an illustrator's
work, which can replace it later without touching anything else (see "Replacing the art" below).

## What it does

- **The puppy.** It is redrawn in the brand's flat style: ink `#17201B` outlines, the coat colours already defined in
  `pupanim/looks.js`, and paper, sage, red and green in the room and props. Compared with the stand-in it has:
  - a bigger, three-quarter head with two eyes (each with a highlight and a ring), brows, a muzzle and blush;
  - legs with paws, a haunch, a thicker tail and the collar;
  - three sizes (S, M, L) built from a few numbers each, so they stay one family;
  - five coat patterns (solid, two-tone, merle, brindle, spots), with new tiles for merle, brindle and spots;
  - three ear types (drop, rose, bat).

  It is the animated puppy's rig (`features/pupanim`) with new art. `art2` brings the rig with it even when
  `animatedPuppy` is off.
- **Body language the game teaches**, shown as shapes and never by colour alone:

  | Pose or state | What shows |
  |---|---|
  | Relaxed | soft eyes, neutral brows, loose wag |
  | Playful bow | front down, raised brows, fast high wag |
  | Sniffing or circling (toilet signal) | nose down, scent puffs |
  | Sitting | |
  | Lying or asleep | eyes closed, soft brows, "z z" |
  | Stressed | ears back, tail tucked, worried brows, a sweat drop and strain lines; lip lick shows the tongue; yawning shows the open mouth with eyes closed |
  | Overtired zoomies | speed lines, fast low gait |
  | Chewing | |
  | Waiting by the door | raised brows |
  | Freezing or growling | tense brows, whale eye or teeth |

  Brows and effects are chosen by CSS from the attributes the rig already sets, so they always agree with the ears,
  eyes and tail.
- **Smooth pose changes** come from a small state machine (`art2/motion.js`). Poses sit on three levels: standing,
  sitting and lying. A change that skips a level goes through the level between, as a real puppy does:
  - standing to asleep goes standing, sitting, lying awake, asleep;
  - waking from asleep goes lying awake, then sitting, then standing.

  Each step lasts about a third of a second and slows with the simulation's speed. It is shown as `data-via` on the
  `<svg>`. The clip (`data-clip`) is set at once, so the room, "What is it doing?" and the tests see the new pose
  straight away.
- **Idle life:**
  - breathing;
  - blinking every few seconds (not while asleep or frozen);
  - an ear twitch when calm;
  - the tail wag follows the mood: a loose wag is medium, a fast happy wag quick, a low loose wag slow, and a stiff
    high wag fast and small.
- **Still drawings use the same puppy held still**: the Road, the walk game, the hand-over screen, Me's coat choice
  and the share card. The share card gets the drawing with its stylesheet inside, so it works as a picture.
- **Front-on faces** have the same moods and wording as before and the new face. They appear in lessons, the reading
  test and the games.
- **The game room** (`art2/room.js`) has walls, a lower wall band, floors with tiles or planks, a window with
  curtains, and a few props in each room:
  - kitchen: a shelf and a clock;
  - living room: a picture, the sofa, a lamp and a plant;
  - hall: stairs, the front door and coat hooks;
  - bedroom: a picture, the bed and a lamp;
  - garden: a fence, shrubs and a patio.

  There are soft shadows under objects. By day a pale sunbeam comes through the window. At night the window shows the
  moon and stars and the lamps glow. The props are kept high or at the edges so the room never looks cluttered.
  Hazard markers keep their yellow sign and get a dark ring, so they stay the clearest thing in the room. Every
  object, hazard and drop target is still `simui/scene.js`'s own button in its own place.
- **Dark mode.** Where the puppy stands on the dark page (the Puppy tab's room, the Road, the puppy looks in Me) its
  outlines are drawn light (`#F1E8DA`), as the kitten's are; in ink they were lost against the page, and a dark coat
  with them. In the game room the outlines stay ink: its dark-mode room is a mid grey, where ink reads best.
- **The kitten** (`art2/kitten-art.js`) is redrawn in the same style. Its poses are:
  - relaxed: stand, walk, tail up, sit with the tail wrapped round;
  - content: loaf, lie, curled up asleep, slow blink;
  - play stalk (pounce);
  - scratching the post;
  - the litter tray, eating at the bowl, grooming;
  - hiding in a box;
  - stressed: crouch, puffed (arched back and bushy tail), tail lashing.

  It has 16 front-on faces and four coat patterns (tabby, solid, tuxedo, tortie). Kitten rooms are rebuilt on every
  change, so `art2/morph.js` moves each one from its last pose to the new one.

- **The adult dog** (with the `rescue` flag) is this puppy's art built with an adult's form and drawn by the same
  rig, for the adult rescue dog course and the "Which course?" choice: every pose, size and coat, an optional grey
  muzzle for an older dog. The puppy and the kitten are unchanged byte for byte (`tests/adultdog.js`). See
  `docs/adult-dog-art.md`.

## Accessibility and performance

- **Reduced motion.** Either the system setting or the simulation's Motion setting:
  - stops every cycle (breathing, blinking, wagging, the kitten's tail);
  - removes the poses on the way, so a pose change is instant (the rig's own short fade only).
- **Colour-blind safe.** Every body-language cue is a shape (brows, ears, tail, marks, speed lines), never a colour
  alone.
- **The drawings are images.** Each has `role="img"` and an `aria-label` with the old wording ("Biscuit, sitting").
  The two new kitten pose labels are in `strings-art2.json`.
- **Cheap to animate.** Only transforms and opacity move. There are no filters or gradients. Animations pause off
  screen and in a hidden tab.
- **Measured.** With the CPU slowed 4x, the room with the new art kept a median of 60 fps, a 5th percentile of
  60 fps and a 95th-percentile script time of 1.6 to 4.6 ms per frame (`tests/art2.js`; budget 55, 30 and 8 ms).
- **Loading.**
  - Switched off, nothing of it is fetched.
  - On (as shipped), `features/art2/puppy.js` (with the rig) loads after the first screen on a puppy page load. On a kitten
    page load, `features/art2/kitten.js` loads instead.
  - About 85 KB of source in all. The puppy and the kitten never load each other's art.
  - Its redrawn room reaches the game through a screen part (`roomArt`, `core/registry.js`), not an import of the
    simulation, so with `sim2` off it fetches nothing of the simulation.
  - Switching it on as shipped left `tests/perf.js` passing: it loads after the Road. Shipped flags, median of three
    on a shared machine: first paint 1,544 ms, Road interactive 4,087 ms, everything loaded 7,040 ms (budgets 2,500,
    5,300 and 9,000), JavaScript before the Road 435 KB in 53 files (budget 500 KB in 64).

- **Polish (December 2026, `tests/artpolish.js`).**
  - The kitten keeps to the back of its room's floor, above the labels, so its zoomies run and every pose stay clear
    of "Bowls" and the other labels at 320, 390 and 1280 px (with either drawing; the label icons are one size).
  - Circling and turning around: the flip is instant and the body narrows to at most 58% of its width on the way,
    never a sliver; with reduced motion it is shown already turned.
  - A very dark coat (the black puppy, the black, tuxedo and tortoiseshell kitten) has outlines a lighter shade of the
    coat in light rooms, so its legs, ears and tail stay distinct. The kitten hiding in its box shows no paws under it.
  - The stand-in drawing (`pupanim/art/standin.js`) is fetched only when it is needed: with `art2` off, or as the
    fallback once everything has loaded if the new art failed.
  - The game room: the puppy is drawn whenever it is in the room you are in (when it is not, it is in another room,
    marked with a paw on the rooms bar), and above the hazard markers where they overlap. The rooms bar's paw now
    follows the puppy when it walks to another room while you stay put (it used to wait for the room to be redrawn,
    so it could point at a room the puppy had left: `simui/play.js`).

## Files

`www/js/app/features/art2/`:

| File | What |
|---|---|
| `puppy.js` | Entry, puppy: sets the art on the rig (`pupanim/art.js useArt`), the still drawings, faces and card (`puppy/drawing.js setPuppyArt`), the rig (`setPuppyRig`), the room (the `roomArt` screen part, `core/registry.js`, which `simui/scene.js` draws), swaps the Road's puppy, keeps the Puppy tab's puppy alive and moving. `window.TR.art2` for tests. |
| `puppy-art.js` | The puppy's art for the rig, in the format of `docs/puppy-art-spec.md`, with the optional `brows`, `fx` and `fxBody` parts. |
| `style.js` | The puppy's stylesheet: paint roles, brows and effects by body language, blinking, the wag by mood, pose adjustments, `data-via` steps, reduced motion. |
| `motion.js` | The state machine (`route`, `playSteps`, `Art2Rig`). |
| `morph.js` | Moving rebuilt drawings from their last pose (`morph`), the reduced-motion check, `addStyle`. |
| `face.js` | The front-on puppy face. |
| `room.js` | The game room's background and its CSS. |
| `kitten.js` | Entry, kitten: `cats/drawing.js setKittenArt` (body, face, card), morphing in the kitten rooms. `window.TR.art2Kitten` for tests. |
| `kitten-art.js` | The kitten's drawing (`kittenSvg`, `kittenFaceSvg`, `KIT_POSES`, `KIT_MOODS`). |
| `kitten-style.js` | The kitten's stylesheet. |

Hooks in the existing code are each a few lines. Each one is unused with the flag off, so the app is byte-for-byte as
before:
- `pupanim/art.js useArt()`;
- `pupanim/rig.js` (optional parts and `cls`);
- `puppy/drawing.js setPuppyArt()` and `cardBody()`;
- the `roomArt` screen part (`core/registry.js registerScreenPart`), which `simui/scene.js roomBg` draws;
- `cats/drawing.js setKittenArt()` and `kittenCard()`;
- `cats/course.js` (the kitten's card);
- `cats/trial.js` and `kitsim/view.js`, which pass the engine's own pose (the litter tray, curled up) as a third
  argument;
- `share.js`, which uses `cardBody`.

## The drawing API (for replacing the art)

An illustrator's work can replace the stand-in art file by file. Nothing else needs to change.

- **The puppy: `art2/puppy-art.js`.** It exports one object in the format of `docs/puppy-art-spec.md`:
  - `{ id, cls, viewBox: "0 0 180 140", ground: 130, sizes: { S, M, L }, patterns }`;
  - each size is `{ parts, pivots, metrics }`;
  - every part is SVG markup whose shapes are one self-closing element each, with a paint-role class (no colours);
  - variants are objects keyed by name (`eyes.soft`, `ears.drop`, `brows.worried`...);
  - pivots are in viewBox units;
  - `metrics` are `{ leg, hip, reach }`.

  Hand-drawn art can be pasted in as literal strings in place of the generated ones. Keep the part names, pivots
  and variant names, and the poses, brows, effects and animation all keep working. Check it with
  `node tests/puppy-rig.js` and `node tests/art2.js`.
- **The puppy's face: `art2/face.js`.** It exports `face(b, mood)`, which returns an `<svg viewBox="0 0 120 104"
  role="img" aria-label>` for each of `FACE_MOODS`. `b` is the puppy (`coat`, `ear`, `patch`, `name`). The label
  comes from `puppy.drawing.*`.
- **The kitten: `art2/kitten-art.js`.**
  - It exports `kittenSvg(b, pose, label, { still, reduced })`, with viewBox `0 0 160 112`, the ground at y 106 and
    the kitten facing right.
  - The parts sit in joints (`k2-j k2-NAME`) with pivots in `PIV`. Variants are `k2-v k2-PART-NAME`. Paint roles are
    `k2-coat`, `k2-light`, `k2-ink` and the others in `kitten-style.js`. Colours come from CSS variables.
  - It also exports `kittenFaceSvg(b, mood, label)` (viewBox `0 0 120 104`, as the old kitten face) and the lists `KIT_POSES` and
    `KIT_MOODS`.
  - `kitten-style.js` holds each pose's transforms. A new drawing with the same part names and pivots needs no
    change there.
- **The room: `art2/room.js`.** It exports `art2RoomBg(room, view)`, which returns the background markup
  (`<svg class="sim-bg">`, viewBox `0 0 400 220`, stretched to the scene). Objects are not part of it.

## Owner steps

1. Done (December 2026): switched on for release (`www/config.js` `flags.art2: true`) after looking at the
   before/after comparison.
2. To switch it off again: remotely (`flags.json`, off only), or `art2: false` in `www/config.js` for a release.
3. Optional: brief an illustrator with `docs/puppy-art-spec.md` and the drawing API above.

## What needs review

- **Native review.** The two new kitten pose labels in German and Welsh (`strings-art2.json`: "using the litter
  tray", "curled up asleep") are drafts and need a native speaker (`docs/i18n/translation-gaps.md`).
- **Behaviour review.** A behaviourist should check that the body-language drawings match what the course teaches:
  - stress: ears back, tail tucked, lip lick, yawning;
  - the play bow;
  - circling as a toilet signal;
  - the kitten's puffed, crouch and lashing.

  The drawings follow the existing clip mapping (`pupanim/states.js`) and the kitten course's signal list. Nothing
  new is claimed.
- **No legal items.**

## Tests

`node tests/art2.js` checks the following.

- **On as shipped:** the shipped config has it on, and the room and the puppy are the new art.
- **Switched off** (`art2: false`, as a deployer or a remote switch can):
  - nothing is fetched;
  - the old room, puppy and kitten are drawn;
  - no stylesheet is added;
  - the remote policy is off-only;
  - with `animatedPuppy` on, the stand-in is unchanged.
- **Flag on, the puppy:**
  - every engine pose and signal draws;
  - the brows and effects follow the body language;
  - standing to asleep goes through sitting and lying awake;
  - breathing, blinking and the wag by mood run;
  - the room draws in light, dark and night, with hazards on top;
  - every size, coat pattern and ear type draws;
  - faces, the Road, Me and the share card use the new art;
  - in dark mode the puppy's outlines are light on the Road and in Me, and ink in the game room.
- **Reduced motion** (system and setting): nothing moves on its own and pose changes are instant.
- **The kitten:**
  - every pose in every pattern and every face draws;
  - the room's body-language buttons work, and the kitten moves from its last pose;
  - puffed shows its shapes;
  - reduced motion is honoured;
  - the share card and the realistic kitten trial use the new art.
- **Performance and accessibility:**
  - a frame rate check with the CPU slowed 4x;
  - axe in light and dark;
  - no console errors.

It also runs under the a11y hook (`tests/a11y.js` SUITES). Screenshots go to `tests/shots/art2/`.

The suites written for the earlier drawings (`tests/cats.js`, `tests/puppy-rig.js`, `tests/replay.js`) switch `art2`
off unless a check asks for it, so they keep checking those drawings (what a remote switch-off brings back);
`tests/replay.js` checks both rooms draw the new puppy with it on, and `tests/sim-ui.js` section 10 runs with it on and
off.
