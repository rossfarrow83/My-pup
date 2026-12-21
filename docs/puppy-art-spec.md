# The animated puppy: rig, states and art spec

The animated puppy (flag `animatedPuppy`, off by default) draws the learner's puppy as one SVG made of named parts, and
moves those parts with CSS (transforms and opacity only), driven by the simulation's view of the puppy: its pose,
behaviour, body-language layers and signals. It replaces the drawn shapes in the game room and the practice room
(`features/simui`), and in the Puppy tab's home room and tricks (`features/puppy/room.js`, `tricks.js`). The share card,
the first run's look picker and the kitten course are unchanged.

The art that ships today is **stand-in art** that I drew in code (`art/standin.js`). This document is the contract for
replacing it with an illustrator's art: what the parts are called, where they turn, the canvas, the layer order, how
colour works, and how to drop new art in. The rig and the animations do not change when the art does.

## Switching it on

- Locally: set `animatedPuppy: true` in `www/config.js` (`flags`). There is no URL switch.
- Remotely: the remote switches file may turn it on or off (`core/remote-flags.js` allows it both ways; it changes
  only how the puppy is drawn).
- In tests: `TR_FLAGS='{"animatedPuppy":true}'` runs any Playwright suite with it on (`tests/lib/ready.js`).

With the flag off, nothing in `features/pupanim/` is fetched (`main.js` loads it with `later(...)`), and the puppy is
drawn exactly as before. It does not load for a person on the kitten course.

## Files

| File | What it is |
|---|---|
| `www/js/app/features/pupanim/index.js` | Entry point (the `later(...)` module): adds the stylesheet, hands the rig to `features/puppy/drawing.js` (`setPuppyRig`), the coat choice in Me, `TR.pupanim` for tests. |
| `rig.js` | Builds the SVG from the art and the learner's look (`puppySvg`), and `PuppyRig`, which sets its state from the view each frame. Same methods as `simui/rig.js` `Rig`, so the room can use either. |
| `states.js` | Every engine pose, behaviour and signal mapped to a clip, layers and signal movements. Pure data. |
| `style.js` | The poses and animations, as CSS (one `<style>` added when the flag is on). |
| `looks.js` | The learner's choices (breed size and energy, look, coat pattern, collar, bandana) as the rig's look. |
| `art.js` | Which art to draw: `export const ART = STANDIN;`. **Point this at new art.** |
| `art/standin.js` | The stand-in art. |
| `www/content/<locale>/strings-pupanim.json` | The coat choice's wording in Me (en, de, cy). |
| `tests/puppy-rig.js` | The tests. |

## How the rig works

`puppySvg(b, label, opts)` builds one `<svg class="pr ...">` per puppy, once. After that nothing is redrawn: the state
is a handful of attributes on the `<svg>`, and CSS does the rest.

| Attribute | Values | Set from |
|---|---|---|
| `data-clip` | one of the 21 clips below | the view's pose (`POSE_CLIP`), else its behaviour (`BEHAVIOUR_CLIP`) |
| `data-ears` | `neutral` `forward` `back` `flat` | the view's layers, else the clip's default, then signals |
| `data-eyes` | `soft` `wide` `whale` `closed` | the same (`closed` whenever the puppy is asleep) |
| `data-mouth` | `closed` `relaxed` `open` `tight` `growl` | the same (the engine's `relaxedOpen` draws as `open`) |
| `data-tail` | `high` `neutral` `low` `tucked` | the same |
| `data-wag` | `none` `loose` `fast` | the view's `tailWag` (none when tucked or asleep) |
| `data-weight` | `centred` `back` `forward` | the view's layers |
| `data-sig` | space-separated signal ids playing now | the view's signals, each played for its `durationSec` |
| `data-freeze` `data-brow` `data-dull` | `0` / `1` | signals (stiffen, growl, quiet and off colour) |

The element around the puppy (`#sim-pup`, `#pr-pup`) also gets `data-pose`, `data-clip` and `data-signals`, the same
attributes the simulation's own rig sets, and the `dull` class.

Every part sits in a **joint**, four nested groups:

```
<g transform="translate(pivotX pivotY)">      where the part turns
  <g class="pr-j pr-NAME">                   its pose (CSS transform, with a transition)
    <g class="pr-c pr-NAME-c">               its cycle (CSS keyframes: legs, wag, breathing, signals)
      <g transform="translate(-pivotX -pivotY)">   the art, in viewBox coordinates
```

so CSS rotates and scales every part around its own pivot without knowing where it is.

## Clips, and what each engine state shows

One clip at a time is the puppy's base animation; layers (ears, eyes, mouth, tail, wag, weight) are independent; and
signals play on top for a few seconds. Signals and layers win over the clip, because they are the body language the
learner is reading.

| Clip | What it looks like |
|---|---|
| `idle` | standing, breathing, an occasional glance; legs walk when the room moves it |
| `walk` | legs swing, body bobs |
| `trot` | faster swing, more bob, leaning in |
| `zoomies` | fastest legs, darts back and forth, ears back, eyes wide |
| `sniff` | head to the floor, nodding, slow steps |
| `eat` | head to the bowl, nodding |
| `chew` | lying, head down, slow chewing |
| `mouthy` | head darting, mouth open, wide eyes |
| `play` | bouncy, head bobbing, tail high and wagging |
| `bow` | play bow: front down, back up, tail high |
| `sit` | sitting |
| `paw` | sitting, one front paw raised |
| `whine` | sitting, nose up, ears back, mouth tight |
| `settle` | lying down, awake, slow breathing |
| `sleep` | lying down, eyes closed, deep breathing, "z z" |
| `squat` | toilet squat |
| `cower` | low, head down, ears flat, tail tucked |
| `freeze` | still, leaning back slightly, every cycle paused |
| `wag` | happy greeting: whole-body wiggle, fast wag |
| `jump` | rearing up on the back legs |
| `carried` | held off the ground, legs loose |

### Engine poses (content/en/sim/bodylang.json `items`, used by behaviours.json `pose`): all 21 mapped

| Pose | Clip | | Pose | Clip |
|---|---|---|---|---|
| `stand` | idle | | `sit` | sit |
| `walk` | walk | | `paw` | paw |
| `trot` | trot | | `sitWhine` | whine |
| `run` | zoomies | | `down` | settle |
| `sniff` | sniff | | `lieAsleep` | sleep |
| `eat` | eat | | `squat` | squat |
| `lieChew` | chew | | `crouch` | cower |
| `playBite` | mouthy | | `stiff` | freeze |
| `play` | play | | `wiggle` | wag |
| `bow` | bow | | `jumpUp` | jump |
| | | | `carried` | carried |

The Puppy tab's older pose names also map: `lie` to settle, `happy` to wag.

### Behaviours (behaviours.json): all 26 mapped

The pose decides what is drawn; this table is the fallback when a view carries a pose the rig does not know (a new
behaviour with a new pose, say), and documents the intent.

| Behaviour | Clip | | Behaviour | Clip |
|---|---|---|---|---|
| sleep | sleep | | playAlone | play |
| settle | settle | | invitePlay | bow |
| toilet | squat | | follow | walk |
| goToDoor | idle (+ atDoor signal) | | seekAttention | paw |
| goOut | trot | | cry | whine |
| circle | sniff (+ circling signal) | | zoomies | zoomies |
| eat, drink | eat | | hide | cower |
| seekFood | sniff | | freeze | freeze |
| chew | chew | | greet | wag |
| mouth | mouthy | | playWithYou | play |
| explore | sniff | | training | sit |
| carried, away | carried | | onWalk | walk |

### Body-language signals (bodylang.json `signals`): all 25 mapped

| Signal | What moves | Reduced motion (still pose) |
|---|---|---|
| yawnNotTired, yawnTired | mouth opens wide, eyes close, head tips up | head tipped, mouth open |
| lipLick | tongue flicks over the nose | tongue out |
| blink, slowBlink | eyes blink (twice quickly, or once slowly) | eyes half closed |
| headTurn | head turns away | the same |
| bodyTurn | whole body turns away | the same |
| whaleEye | whites of the eye show, head half turned | the same |
| crouchEarsBack | body lowers, ears back | the same |
| pawLift | front paw lifts | the same |
| tailTucked | tail tucks under, wag stops | the same |
| stiffen | goes still: every cycle pauses | the same |
| growl | lip lifts (teeth), brow tightens, still | the same |
| airSnap | a quick snap forward at the air, motion lines | head forward, lines |
| noseDown | nose to the floor | the same |
| restless | shifts from paw to paw | weight shifted |
| circling | turns round | facing the other way |
| atDoor | looks up, ears forward | the same |
| whineSoft, crying | nose up, mouth tight / open | the same |
| looseWiggle | loose wiggle of the whole body, fast wag | slight lean |
| playBow | front end down, back end up | the same |
| grabbing | wide eyes, mouth open, head darting | head forward |
| jumpingUp | rears up on its back legs | the same |
| quietOffColour | head and tail low, a little faded, no wag | the same |

The ladder's layers (ears back, tail low or tucked, whale eye, tight mouth, growl) come through the view's layers and are
drawn as above.

### Gaps

None of the engine's states is unmapped. Things the stand-in art shows only approximately, for the illustrator:
- `eat` and `drink` share one clip (head to the bowl); a lapping tongue for drinking would be nicer.
- `goToDoor` is `idle` plus the `atDoor` signal; there is no walking-to-the-door path (the room moves the puppy).
- `circle` (behaviour) and `circling` (signal) turn the puppy round by flipping it, not by a 3/4 view.
- `away` (the puppy is with someone else) uses `carried`; the room normally hides the puppy then anyway.
- A bite is never shown (bodylang.json). Nothing shows the puppy hurt, ill or in pain: `quietOffColour` is the
  strongest, and it is only quiet and a little faded. The air snap's motion lines are drawn in the outline colour,
  never red.

## Accessibility and performance

- **Reduced motion.** The system setting, or the simulation's Motion setting (Me, "Motion": `on` reduces, `off` forces
  movement, `system` follows the device) puts `pr-reduced` on the puppy: no cycles, no transitions, a new pose fades in
  over 0.25 s (opacity), and every signal is a still pose held twice as long and at least 1.5 s.
- **No time limit** (`S.pace === "untimed"`): a signal is held at least 3 s, and for as long as the puppy still shows it.
- **Text.** The drawing is `aria-hidden` inside the simulation's puppy button, whose label (and the caption, with
  "Describe body language" on) carries the state, as before. In the Puppy tab the `<svg>` is `role="img"` with the same
  label as the old drawing ("Biscuit, sitting").
- **No flashing.** Only transform and opacity animate; no opacity changes faster than three times a second.
- **Contrast.** Every coat and light shape has an outline: dark (`#2A2018`) on light floors, light (`#F1E8DA`) in the
  dark-mode Puppy tab room, and dark with a light halo outside it in the game room at night (dimmed rooms and the night
  garden), so one of the two stands out against both the dimmed floor and light furniture. `tests/puppy-rig.js` measures
  at least 3:1 against the floor in every room by day and night, and in light and dark mode. Forced colours keep the
  drawing's own colours.
- **Pausing.** Animations pause while the puppy is scrolled off screen (IntersectionObserver, `pr-offscreen`) and while
  the tab is hidden (`pr-hidden` on `<html>`). Small still copies (the coat choice in Me) are `pr-still`.
- **Cost.** The SVG is built once; per frame the rig compares a few values and sets an attribute only when one changes.
  With the CPU slowed 4x the room keeps 60 fps (median and 5th percentile) in the test.

## The art spec

### Canvas

- `viewBox="0 0 180 140"`, the puppy **facing right**, standing with its paws on the **ground line y = 130**.
- Room above the head for ears and the "z z", and to the right of the nose for the snap lines. Parts may go a little
  outside the viewBox when moving (the `<svg>` has `overflow: visible`).
- One drawing per size: `S`, `M`, `L` (small, medium, large breed puppies; 8 to 16 weeks old). Breed changes only the
  size and the tempo of the animation (energy), never how the puppy behaves or looks otherwise.

### Parts, layer order and pivots

Drawn in this order (later on top). The pivot is the point the part turns around, in viewBox units; the stand-in's
values for size M are given as a guide. A part may be any number of shapes.

| # | Part | Pivot (what it is) | M stand-in pivot | Notes |
|---|---|---|---|---|
| 1 | `shadow` | `all` | (80, 130) | soft shadow on the ground; not moved with the body |
| 2 | `tail` | tail base | (47, 85) | drawn pointing up and back |
| 3 | `legBackFar` | hip | (51.4, 93.6) | far legs: draw them darker (the stand-in adds `shade` overlays) |
| 4 | `legFrontFar` | shoulder | (95.4, 93.6) | |
| 5 | `body` | belly, on the ground side | (80, 112.6) | breathing scales it from here |
| 6 | `legBackNear` | hip | (59.4, 93.6) | includes the thigh |
| 7 | `legFrontNear` | shoulder | (103.4, 93.6) | |
| 8 | `head` group | neck | (109.4, 82.2) | everything below turns with the head |
| 8.1 | `earFar` | ear base | (123.9, 51.6) | variants `drop`, `rose`, `bat` |
| 8.2 | `head` | (the head group's) | | skull, muzzle, nose |
| 8.3 | `eyes` | eye centre | (128.9, 61.6) | variants `soft`, `wide`, `whale`, `closed`; plus `brow` (shown when growling) |
| 8.4 | `mouth` | mouth | (140.9, 77.6) | variants `closed`, `relaxed`, `open`, `tight`, `growl` |
| 8.5 | `tongue` | tip of the nose | (146.4, 75.6) | shown for a lip lick |
| 8.6 | `bandana`, `collar` | | | accessories; drawn only when worn |
| 8.7 | `earNear` | ear base | (114.9, 52.6) | variants `drop`, `rose`, `bat` |
| 8.8 | `zzz` | above the head | (131.9, 32.6) | shown asleep |
| 8.9 | `snap` | in front of the nose | (155.9, 68.6) | motion lines for an air snap |

Group pivots that are not parts (M stand-in values): `all` (80, 130; between the paws on the ground: the whole puppy
rises or lowers from here),
`turn` (88, 130; the turning point for body turns and circling), `lean` (57.4, 95.6; the hip: sitting, the play bow
and jumping up tilt the body from here). Size M's metrics: leg 26, hip 36.5, reach 46. `ground`, `wt` and `sig` use `all`.

Variants (eyes, mouth, ears) are all present in the SVG, one shown at a time (opacity), so they must line up with each
other. Ears are chosen by the learner's look: `drop` (floppy), `rose` (folded), `bat` (pointed).

### Optional parts

Art may also give these parts; the rig draws them only when the art has them, so art without them (the stand-in)
builds exactly the same SVG as before. Like the eyes and mouth they are variants, all present, one shown at a time by
the art's own stylesheet from the attributes the rig already sets (`data-clip`, `data-eyes`, `data-ears`, `data-sig`
and so on); the rig sets nothing new for them.

| Part | Where it is drawn | Variants (the redrawn puppy, `features/art2/puppy-art.js`) |
|---|---|---|
| `brows` | its own joint `brows`, after the eyes, pivot `eyes` | `neutral`, `raised`, `worried`, `tense`, `soft` |
| `fx` | at the end of the head group (turns with the head) | `worry` (sweat drop and strain lines), `scent` (puffs at the nose) |
| `fxBody` | at the start of the `lean` group (behind the puppy) | `speed` (speed lines for the zoomies) |

Art may also give `cls`, extra classes for the `<svg>` (the redrawn puppy's is `pr-art2`), so its stylesheet applies
to its own drawings only. Used by the redrawn puppy (`art2` flag, `docs/art2.md`).

### Metrics

Each size also gives three numbers, which the poses use so they fit any proportions:
- `leg`: leg length (shoulder to ground);
- `hip`: the hip's height above the ground line (sitting and lying lower the puppy by fractions of it);
- `reach`: hip to shoulder.

### Paint roles: no colours in the art

Every shape is **one self-closing SVG element** (`<path/>`, `<ellipse/>`, `<circle/>`, `<rect/>`) whose `class` is its
paint role. The rig colours each role from the learner's coat and adds the outline and coat pattern itself, so the same
art works for every coat.

| Role | Painted as |
|---|---|
| `pr-coat` | the coat colour; gets the outline and the coat pattern (merle, brindle, spots) |
| `pr-light` | a lighter shade of the coat (belly, muzzle); gets the outline |
| `pr-mark` | white markings shown only on two-tone and merle coats (chest, blaze, socks, tail tip) |
| `pr-shade` | 20% black over the coat (far legs, ear undersides) |
| `pr-inner` | inner ear pink |
| `pr-ink` | near black: eyes, nose |
| `pr-inkline` | near-black line: closed eyes, mouth lines, brow |
| `pr-white` | white: eye shine, eye whites, teeth |
| `pr-pink` | tongue |
| `pr-mouth` | inside of the mouth |
| `pr-accent`, `pr-accentline`, `pr-gold` | bandana, collar, collar tag |
| `pr-shadowfill` | the ground shadow |
| `pr-fxline`, `pr-zline` | snap lines (outline colour), "z z" |

Coat patterns are tiles (`patterns.merle`, `.brindle`, `.spots`: `{ w, h, svg }`), using `pr-patfill` (filled) and
`pr-patline` (stroked) for the pattern colour. They are laid over every `pr-coat` shape in viewBox units.

### The art module's shape

```js
export default {
  id: "my-art",
  viewBox: "0 0 180 140",
  ground: 130,
  sizes: {
    S: { metrics: { leg, hip, reach }, pivots: { all: [x, y], turn, lean, tail, body, legBackFar, legFrontFar,
         legBackNear, legFrontNear, head, earFar, earNear, eyes, mouth, tongue, zzz, snap },
         parts: { shadow: [svg, ...], tail: [...], legBackFar, legFrontFar, body, legBackNear, legFrontNear,
                  head, brow, tongue, collar, bandana, zzz, snap,
                  earFar: { drop: [...], rose: [...], bat: [...] }, earNear: { drop, rose, bat },
                  eyes: { soft, wide, whale, closed }, mouth: { closed, relaxed, open, tight, growl } } },
    M: { ... }, L: { ... }
  },
  patterns: { merle: { w, h, svg }, brindle: { ... }, spots: { ... } }
};
```

Each part is an array of SVG element strings, as above. The stand-in generates them from a few numbers per size; final
art can simply be literal strings exported from a drawing tool (one element per shape, the role as its class, no
`style`, `fill` or `stroke` attributes, no `id`s, no gradients or filters unless agreed: they would cost frame time).

### Dropping in new art

1. Draw the three sizes in the canvas above, one layer per part (and per variant), in the layer order above, with the
   pivots marked. Keep shapes simple (a few hundred elements in all: the room runs on low-end phones).
2. Export each shape as an element string with its paint role as its class, and write `art/<name>.js` with the shape
   above (copy `art/standin.js` for the pivots and metrics).
3. Point `art.js` at it: `import ART_NEW from "./art/<name>.js"; export const ART = ART_NEW;`.
4. Add the new file to `LATER_DEPS` in `tests/structure.js` (it is loaded only with the flag on), run `npm run sw`, and
   run `NODE_PATH=$(npm root -g) node tests/puppy-rig.js`: it checks every pose, signal, size and coat, and saves
   screenshots to `tests/shots/puppy-rig/` to review.
5. If a pose needs different angles for the new proportions, change `style.js`. The angles there are in degrees around
   the pivots and any distances use the metrics, so most art should need no changes.

## The learner's choices

| Choice | Where | Rig |
|---|---|---|
| Breed | first run (matcher, breed list) | size: French bulldog, Cavalier, Dachshund `S`; Cockapoo, Collie, Staffie `M`; Labrador, Greyhound `L` (`XL` would draw as `L`); energy (`ex` 4 or more: a quicker tempo; 2 or less: slower) |
| Look | first run and Me ("Golden, floppy ears" ...) | coat colour and ears: golden/chocolate `drop`, black and white `rose` (two-tone by default), fawn `bat`; "Use the breed's own coat" uses the breed's colour and ears |
| Coat pattern | Me, under the look (only with the flag on) | `auto` (as the look), solid, two-tone, merle patches, brindle stripes, spots; saved as `S.pup.coatPattern` |
| Collar, bandana | Puppy tab accessories | drawn when worn |

## Tests

`tests/puppy-rig.js` (in CI's "App, pages and accounts" job): flag off (nothing fetched, the old drawing); every pose,
behaviour and signal in the content mapped; the room driven through all 21 poses and the engine's own states; every
signal changes a part, with and without reduced motion; the Motion setting both ways; No time limit; only transform and
opacity animated, nothing flashing; sizes, coats, the breed's size and the Me choice; the Puppy tab and tricks; the
practice room; pausing off screen and in a hidden tab; outline contrast in every room by day and night and in dark
mode; the kitten course untouched; a 4x CPU-throttled frame-rate check; no console errors.
