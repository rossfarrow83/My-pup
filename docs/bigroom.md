# The game's bigger room on tablets and computers

On a tablet or a computer the puppy game (the realistic simulation, `features/simui/`) showed one room at a time,
beside its panel (`docs/devices.md`). The `bigRoom` flag gives it more of the house at once: from 900 px wide, **your
room and the room next door side by side**, the needs and actions in a panel beside them, larger targets, and each
control's key shown as you point at it or move to it. It is **presentation only**: the same simulation, the same rules,
the same commands, and a seed plays out the same with it on or off (below, "Same simulation").

Code: `www/js/app/features/bigroom/index.js` (the room next door and the keys line), `features/bigroom/watch.js` (brings
them in when a window widens), `www/css/bigroom.css` (the layout), `www/content/<locale>/strings-bigroom.json`
(wording; German and Welsh are drafts, `docs/i18n/translation-gaps.md`). Two small hooks in `features/simui/play.js`
(below). Test: `tests/bigroom.js`; the device lab's section 8 (`tests/devices.js`) takes the tablet and computer sizes
with it on.

## Flag

- `bigRoom: false` in `www/js/app/core/flags.js` DEFAULTS and `www/config.js` `flags`: **off as shipped**.
- It needs `wideLayouts` too (on as shipped): `main.js` wants it only with both on. With `wideLayouts` off the app is the
  460 px phone column at every size, and the bigger room has nowhere to go.
- Remotely (`www/flags.json`, `core/remote-flags.js` `REMOTE_POLICY`) it can only be switched **off**, never on.
- With it off nothing of it is fetched (not the module, the watcher, the stylesheet or the wording) and the game is
  exactly as before: `simui/play.js` asks the registry for the screen part `simHouse` on each refresh and gets nothing
  back, so the puppy stays in your room's element and the room is drawn as before.

**Owner steps** to switch it on: set `bigRoom: true` in `www/config.js` `flags` (keep `wideLayouts: true`), run
`npm run sw`, look at the screenshots (`tests/shots/bigroom/`, `tests/shots/devices/bigroom-*.png`), and have the German
and Welsh wording reviewed (8 short strings). Nothing else: no database, no service, no legal item.

## What loads where

Nothing of it loads before the Road anywhere, and nothing at all on a phone in portrait:

- **A window 900 px (56.25 em) wide or more at start-up** (a tablet in landscape, a 13-inch iPad, a computer): the
  module, its stylesheet (about 4 KB) and its wording load **after the first screen** (`{ after: true, media }` on its
  `later(...)` line in `main.js`), before the game can be opened (the simulation waits for the modules after the first
  screen, `core/lazy.js` `laterLoaded`).
- **A narrower window** (phones, small tablets, a foldable folded): only `features/bigroom/watch.js` (about 2 KB) after
  the Road; when the window becomes 900 px wide (a foldable opened, a tablet turned, a window widened) it brings the
  module, stylesheet and wording in, the wording first, and runs their boot hooks once. A game under way is not redrawn:
  the room next door appears at its next refresh, at once if the game is paused (`simRefresh`, below).
- Once in they stay. Narrower than 900 px again, the room next door and the keys line are hidden and the game is laid
  out as `css/devices.css` draws it.

The JavaScript before the Road on a phone grew only by `main.js`'s two `later(...)` lines and their entry in
`core/lazy-files.js` (see Speed).

## What it draws (900 px and wider)

- **The room next door**, beside yours (yours always first, on the left): the puppy's room when it is next door, else
  the usual neighbour. Neighbours follow `rooms.json`'s doors: kitchen (living room, garden), living room (kitchen,
  hall), hall (living room), garden (kitchen). It is drawn from the same view and with the same drawing as your room
  (the redrawn art too, `art2`); its things are pictures only (no buttons, hidden from screen readers), and its one
  control is **"Go to the living room"** across its top: the rooms bar's own button (`data-sim-room`, the same
  `goTo` command), and a drop target for carrying the puppy as the rooms bar is. The pane is a group named
  "Living room, next door".
- **The puppy next door** is drawn there: the very same puppy element (`#sim-pup`, its drawing, its name and its
  gestures) is moved into that room's box while it is there, and back. Tapping it there does what tapping it does in
  your room (describe, pat, stroke, carry): commands the simulation takes from any room (the keys S, P already send them
  wherever the puppy is); nothing new is offered to it.
- **At night** (you are in the bedroom) and **while you are out**: your room alone, wider, as before.
- **The needs and actions beside the rooms**: the stage takes two thirds of the game's width and the panel (the line of
  what changed, the coaching, the meters, Phone the vet and the actions) the third beside it, two actions to a row.
- **Larger targets**: the actions, Phone the vet, the rooms bar and the tools (pause, ?, Log, settings) at 56 px (48 px
  before; WCAG 2.5.5 Target Size (Enhanced) is 44); the room's things at 56 px when a room is at least 360 px wide (a
  1366 px screen; at 1024 px the rooms are about 280 px wide and the things stay 48 px so they do not crowd).
- **Keys on hover and focus**: a line under the rooms bar says the key of the control under the mouse pointer or the
  one moved to with Tab: "Key O: Take outside", "Key Esc: Pause", "Key P: Go to the puppy and hear how it is". It reads
  the controls' own `aria-keyshortcuts` (`simui/play.js`), so it follows the **Letter keys** setting (Alt+Shift+O; with
  letters off, only Esc, Ctrl+Z and the arrows, which still work). One line is kept for it, so nothing moves as it
  changes, and it covers nothing (WCAG 1.4.13). It is hidden from screen readers (they announce `aria-keyshortcuts`
  already) and on touch-only screens (shown with `(any-hover: hover), (any-pointer: fine)`, as the device layouts'
  shortcut list). The key badges on the action buttons and the Keyboard shortcuts list (`features/devices`) stay.

Reading and focus order: the clock and tools, your room, the room next door (its "Go to..." button, the puppy if it is
there), the rooms bar, the keys line, then the panel; the same as the visual order.

Kept: reduced motion (nothing of it moves; the puppy's own rig follows the setting as before), light and dark (the room
next door dims as yours does), forced colours (the "Go to..." button and the panes keep a border, the pictures next
door have none, so they do not look like buttons), larger text (900 px is 56.25 em, so text twice as large on a
1366 px screen gets the narrower layout, as everywhere in `css/devices.css`), 320 px and phones (nothing of it loads).

## How it hooks into the game

`features/simui/play.js` (the play screen) has two screen parts (`core/registry.js`), so the module imports nothing of
the simulation and the simulation nothing of it:

- `screenPart("simHouse", view, room, H)` on every refresh, where `H` is what the room is drawn with (`roomBg`,
  `objectsHtml`, `weatherHtml`, `sceneKey`, `roomName` from `simui/scene.js`). `features/bigroom` registers it; it
  draws the room next door and returns the element the puppy is drawn in when the puppy is there (else `""`).
  `play.js` then puts `#sim-pup` in that element (or back in `#sim-scene`, in its old place) and places it by that
  room's spots (`pupX`); the frame loop and a carry measure the puppy against the element it is in.
- `registerScreenPart("simRefresh", ...)`: `play.js` lets the module ask for a refresh (a resize across 900 px, or the
  module arriving while a paused game is on screen).

Both do nothing without the module: no part registered, `screenPart` returns `""`.

## Same simulation (the proof)

`tests/bigroom.js` section 5 takes one saved key day (a random seed, paused at its start) and plays it three times,
at 1366 x 1024: with the flag on, with it off, and with it on but `wideLayouts` off. Each run is the same script of 20
steps: keys (O, S, T, D, R), taps on the bowl and the water, going next door (with the flag on by the room next door's
own "Go to..." button, off by the rooms bar to the same room) and back, and time passing in steps of the simulation's
own clock (the game stays paused, so no real time slips in), cards answered with their first choice. Then "Finish the
day on your plan". The three runs have the same inputs at the same minutes, **the same engine state after every one of
the 20 steps**, and the same end-of-day save and debrief. Section 1 also checks that `features/bigroom` imports nothing
of `features/sim` or `features/simui` and sends no command.

## Tests

`NODE_PATH=$(npm root -g) node tests/bigroom.js` (in CI at the end of the app job, and in the accessibility suite's
list). `BIGROOM_ONLY=3,5` runs only those sections.

1. Flag off (as shipped): nothing fetched at 1366 x 1024, before or after a key day; the game as before; with bigRoom on
   but wideLayouts off, nothing either; the flag's defaults, `main.js`'s lines and queries, the remote switches.
2. A phone in portrait with it on: nothing of it, only the watcher after the Road; the key day as before; a foldable
   opened mid-game (to 1024 x 768): the module comes in and the room next door appears in the same running game.
   320 x 568: as before.
3. 1024 x 768 (touch), 1366 x 1024, 1280 x 800, 1920 x 1080: two rooms side by side, the panel beside, the targets,
   nothing sideways, cut off or overlapping, the rooms fit the screen; the room next door's group, pictures and one
   button; the puppy next door drawn there and "Go to..." sending the rooms bar's command; at night your room alone.
4. Keys on hover and focus, with letter keys single, Alt+Shift and off; none on a touch-only tablet.
5. Same simulation (above).
6. Resizing a running key day through 600 x 960, 390 x 844, 844 x 390 and back: the same game, not redrawn, running.
7. Light, dark, forced colours, reduced motion at 1024 x 768 and 1366 x 1024, axe; German and Welsh.

Screenshots: `tests/shots/bigroom/` and `tests/shots/devices/bigroom-*.png` (gitignored).

## Speed

Measured with `tests/perf.js` (December 2026, the shipped flags, so `bigRoom` off; 4x CPU throttling and Slow 4G,
median of three):

| | Road interactive | JavaScript before the Road | Budget (`tests/lib/perf-load.js`) |
|---|---|---|---|
| Phone 390 x 844 (shipped profile) | 4.2 s | 510,601 bytes in 58 files | 512,000 bytes in 64 (1,399 left) |
| Low-end Android 360 x 800 | 4.1 s | 510,601 bytes in 58 files | the same |
| Tablet 1024 x 768 | 4.2 s | 522,363 bytes in 59 files | 552,960 in 66 |
| Every flag on (390 x 844; all JavaScript, not only before the Road) | 7.3 s | 1,299,516 bytes in 141 files | `ALL_BUDGET` 1,331,200 in 145 |

What this added before the Road, on every device: 736 bytes (`main.js` 470: the two `later(...)` lines and their
comment; `core/flags.js` 99; `core/remote-flags.js` 85; `core/lazy-files.js` 62; `config.js` 20), and 105 bytes of
`index.html` (the stylesheet's slot). No budget was raised. Its own files, all after the Road and only with the flag on:
`index.js` 6.7 KB and `bigroom.css` 4.6 KB on a window 900 px wide (or once one is), `watch.js` 2 KB on a narrower
one, the wording 0.4 KB. Every flag on, it is the watcher at 390 x 844 (the module comes in when the window widens).

## Judgement calls

- **Your room always on the left**, the room next door on the right, even where the house would put it on the left
  (the living room from the kitchen): the room you are in does not jump from side to side as the puppy wanders.
- **The puppy next door is the real puppy button**, not a picture: the same commands the keys already send from any
  room (the simulation does not check the room for them), so nothing new can be done, and a picture of a calm puppy
  could mislead where the real one shows its body language.
- **The keys line instead of tooltips**: a tooltip over a button covers its neighbours and needs a way to dismiss it
  (WCAG 1.4.13); a line kept for it covers nothing.
- **900 px**, the width where the device layouts' side panel and rail start: below it two rooms beside a panel would be
  narrower than a phone's room.
- **The room's things at 56 px only on wide rooms**: in a 280 px room they would crowd each other (the bowl and the water
  are 10 % of the room apart).

## Needs review

- German and Welsh wording (drafts, `docs/i18n/translation-gaps.md`).
- A look at the screenshots by the owner before switching it on.
- No legal item.
