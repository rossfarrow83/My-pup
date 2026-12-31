# Every screen size: tablets, foldables and computers

Until now the app was phone-shaped everywhere: on a tablet or a computer it showed one 460 px column in the middle of
the screen, with the tab bar at the bottom. The `wideLayouts` flag gives it layouts for every screen size. It is **on as
shipped** since December 2026 (the owner's decision, with iPad at launch): `wideLayouts: true` in `core/flags.js`
DEFAULTS and `www/config.js`. A phone in portrait fetches none of it before the Road (below, "What loads where"), so the
phone's first screen costs exactly what it did.

Code: `www/js/app/features/devices/index.js` (the little JavaScript), `www/css/devices.css` (the layouts),
`www/content/<locale>/strings-devices.json` (wording; German and Welsh are drafts, `docs/i18n/translation-gaps.md`).
Test: `tests/devices.js` (the device lab, below). Speed: `tests/perf.js`, "Every screen size".

## Switching it off

- Everyone: `wideLayouts: false` in `www/config.js` `flags`, then `npm run sw`. With it off nothing of it is fetched
  (not even the watcher below) and the app is the 460 px phone column at every size, as before.
- Remotely (`www/flags.json`, `core/remote-flags.js`) it can only be switched **off**, never on: a layout change
  should come with a release that has been looked at.
- To look at every screen at every size: `tests/devices.js` saves a screenshot of each in `tests/shots/devices/`.

## What loads where

The JavaScript budget before the Road on a phone is nearly used up (`tests/lib/perf-load.js` `BUDGET`), and a phone in
portrait gains nothing from the layouts, so they load only where they draw something:

- **A wide or landscape window at start-up** (`(min-width: 37.5em), (orientation: landscape)`: a tablet, a computer,
  a phone on its side, a foldable opened): the module and stylesheet load **before the first screen**, as before, so the
  Road is drawn in its layout and nothing jumps. The media query is on the module's `later(...)` line in `main.js`
  (`{ media: "..." }`, `core/lazy.js`); `npm run sw` copies it into `core/lazy-files.js`, so `js/app/hints.js` starts
  fetching them early only when the window matches too.
- **A phone in portrait** (narrower than 600 px and taller than wide): nothing of it before the Road. After the Road a
  small watcher (`features/devices/watch.js`, about 3 KB, `{ after: true }`) waits for the window to match; when the
  phone turns on its side, a foldable opens or a window is widened, it brings the module, stylesheet and wording in
  (wording first, so nothing is drawn without it), runs their hooks once and lays the screen out again **without
  redrawing it**: the Road, a lesson or a key day under way stay as they were. Once in, they stay when it turns back.
- **Very large text on a narrow window** (under 20 em: a 390 px phone with text at 20 px or more, or a screen under 320
  px such as a Galaxy Fold's outer screen): the watcher brings them in straight after the Road, for the rows of buttons
  that wrap so nothing runs off the screen. A 320 px phone at the usual text size does not need them.
- The game's room keeping its things clear of its edges on a narrow phone (the bed by the wall was cut off at 320 px)
  is in `css/sim.css` now, for every phone, flag or not; it was in `css/devices.css`.

Nothing is stored, and nothing about the device is sent anywhere: the layout follows the window's width and the text
size, read by CSS in the browser.

## What each width does

Widths are in `em` in the CSS, so they follow the text size: with text twice as large a 1280 px window counts as 640
px wide and gets the layout of a small tablet, not a desktop layout with huge text squeezed into it. Pixels below are at
the usual text size (16 px).

| Window width | Typical device | Layout |
|---|---|---|
| under 600 px | phones in portrait | The phone layout as before: one column, the tab bar at the bottom. With very large text (the column narrower than 360 px at that size) rows of buttons wrap, two to a row, so nothing runs off the screen. |
| 600 to 899 px | large phones in landscape, foldables opened (inner screen), small tablets in portrait, a narrow desktop window, iPad Split View | The column fills the window (no 460 px strip), with a reading width: text never runs wider than about 72 characters. The tab bar stays at the bottom in portrait. **In landscape** (window 500 px tall or less: a phone on its side) the tabs become a slim rail on the left, so the bottom bar does not take a fifth of the height. The game puts its room beside its buttons once there is room for both (640 px of content). |
| 900 to 1199 px | tablets in landscape, iPad Pro in portrait, laptops with large text | The tabs become a **navigation rail** on the left (96 px, icon and name). A **side panel** on the right: on the Road, your next stop (what is on it, each with Start or Review); in a lesson, the list of lessons on the left with the open one marked. Learn's lessons in a grid; **Me in two columns**; the game's room on the left, larger, and its needs and actions beside it. |
| 1200 px and over | desktops, 13-inch iPads in landscape | As 900 to 1199, with a wider rail (108 px) and a wider Road. Content keeps a reading width (the Road 820 px, Me and Learn 1040 px, the game 1180 px), centred in the space beside the rail. |

Portrait and landscape are the same rules: the width decides, except the phone-landscape rail (600 px wide or more and
500 px tall or less).

What stays the same at every width: the screens, their order and their wording; one scrolling area (`#view`) with the
header and the tabs fixed; the light and dark themes; reduced motion; forced colours (Windows contrast themes).

### The first run (onboarding2) and life events

The first run (with `onboarding2` on) is shown without tabs at any width, at a reading width in the middle. Its tip on
the Road, "the tabs at the bottom hold your puppy...", says "on the left" when the tabs are a rail
(`devices.ob2.tour_rail`; both sentences are in the page and the CSS shows the one that fits, so it is right after a
resize too). The life events (`lifeEvents`) are cards in the game and need nothing of their own. The lab runs with both
flags on, as they will ship.

### Foldables, Split View and resizing

Opening a foldable, dragging an iPad Split View divider or a desktop window wider changes the layout **without
redrawing the screen**: the screen you are on, the card of the lesson you are on, the game under way (paused or
running, its clock, its room) and anything you were typing stay as they were. The place you had scrolled to is kept:
the module notes the element at the top of the screen as you scroll and, when the layout changes under it, scrolls so
that it is at the top again (`ResizeObserver` on `#view`). The Android app already keeps the WebView through a fold or
a rotation (`android:configChanges` includes `screenSize|smallestScreenSize|screenLayout|orientation`).

## Keyboard, mouse and trackpad

- **Focus** is always visible: a 3 px outline in the brand's yellow on every control (`:focus-visible`), outside the
  control so it is not hidden by the control's own border.
- **Hover**: buttons, tabs, the Road's stops and the lesson list change colour under a mouse or trackpad pointer
  (`@media (hover: hover)` only, so a tap on a phone does not leave a button looking hovered).
- **The game's keyboard shortcuts** were already there (`simui/controls.js`); this makes them findable:
  - with a keyboard, mouse or trackpad (`any-pointer: fine` or `any-hover: hover`), each game button shows its key in
    a small badge (drawn from its `aria-keyshortcuts`, which screen readers already announce);
  - a **Keyboard shortcuts** list (closed at first) under the game lists every key;
  - beside the list, the game's existing **Letter keys** setting: single keys (the default), with Alt+Shift, or off.
    That is WCAG 2.2 success criterion 2.1.4 (Character Key Shortcuts): single-letter shortcuts can be switched off
    or changed to need a modifier key. With them off the badges and the letters in the list go too.
  - Letter keys are ignored while typing in a box. Escape, Ctrl+Z (⌘Z) and the arrow keys are not single printable
    characters, so 2.1.4 does not cover them and they always work.

| Key | In the game |
|---|---|
| Space | Yes! (on a walk: stand still) |
| O | Take outside (at night: the night trip) |
| S | Stroke |
| T | Play with a ball |
| G | Tug |
| D | Drop it, end the play |
| L | Train (a lure) |
| R | Reward |
| V | Phone the vet |
| P | Go to the puppy and hear how it is |
| F / A | On a walk: let it sniff / move away |
| Up / Down arrows | While training: lure into a sit / a down |
| Esc | Pause |
| Ctrl+Z (⌘Z) | Undo the last thing you did |

Screen readers: the letters only act while focus is in the game and not in a text box, and a screen reader in browse
mode keeps letter keys for itself, so they do not clash; with speech input, switch them off or to Alt+Shift (the list
says so).

## The device lab (`tests/devices.js`)

Run: `NODE_PATH=$(npm root -g) node tests/devices.js` (about 4 minutes; in CI at the end of the app job, and in the
accessibility suite's list). `DEVICES_ONLY=2,5` runs only those sections while working on them.

1. **As shipped, and switched off**. A touch phone in portrait (390 x 844, 360 x 800): none of the layouts fetched, only
   the watcher, the phone column as before. Turned on its side (844 x 390): the module, stylesheet and wording come in,
   the tabs become the rail, the Road is not redrawn (the same elements, the tip says "on the left"), nothing is cut
   off; turned back upright: the bottom bar again. A key day paused when the phone turns: the same game and clock, in
   the new layout, no shortcut list on a touch screen. A tablet (1024 x 768): the layouts from the start, the watcher
   idle. Switched off (`wideLayouts: false`): nothing fetched (the watcher neither), at 1280 x 800 and 844 x 390 the
   phone column and bottom tab bar as before, no shortcut list or key badges, still nothing after a key day. The remote
   switch can turn it off, never on.
2. **The lab**, with `wideLayouts`, `onboarding2` and `lifeEvents` on, at 14 sizes: 320 x 568, 360 x 800 (small
   Android), 390 x 844, 430 x 932, 844 x 390 (phone landscape), 600 x 960 (foldable inner screen), 768 x 1024 and
   1024 x 768 (iPad), 820 x 1180 (iPad Air), 1024 x 1366 and 1366 x 1024 (13-inch iPad), 1280 x 800, 1440 x 900,
   1920 x 1080. At each (the phones in portrait without the layouts' files, as shipped): the first run, the Road, a lesson, a key day of the game and Me are drawn in the layout for
   that width (rail or bottom bar, side panel or not, columns, reading widths); nothing scrolls sideways; no
   interactive element is cut off or overlaps another where a person can see it; every tap target is at least 24 x 24
   px (WCAG 2.5.8) or has the spacing the rule allows; no line of text is wider than 800 px; a screenshot of each.
3. **Larger text**: text twice as large (32 px, "200% zoom") and three times as large (48 px, the largest text
   setting) at 390 and 1280 px wide: the same checks on the Road, the game and Me (at 390 px the watcher brings the
   layouts in after the Road).
4. **Resizing mid-flow**: the Road scrolled to stop 5, a lesson on its third card, and a paused and a running key day,
   resized through 600 x 960, 390 x 844, 844 x 390, 1366 x 1024 and 1280 x 800: the same screen, the same place,
   the same game (the same clock, not redrawn).
5. **Keyboard and pointer**: the lesson list before the lesson in the tab order, with a focus ring, and Enter on a
   lesson opens it and moves focus there; a button changes under the mouse pointer; the shortcut list under the game
   and the key badges on its buttons (names unchanged); the setting in the list switches the letters to Alt+Shift
   (list and badges follow, focus stays on the choice), off, and back on; on a touch-only phone neither is shown.
6. **German and Welsh**: the side panel, lesson list, shortcut list and the Space key's name in each language, no
   wording key left on screen, and every English key translated.
7. **axe** (WCAG 2.2 AA) on the Road, a lesson, the game and Me at 320, 768, 1024 and 1440 px.
8. **The game's bigger room** (`bigRoom` flag, off as shipped; `docs/bigroom.md`): a key day at each of the lab's sizes
   from 768 px with it on (two rooms side by side and the panel beside from 900 px, as before below), the same checks
   as section 2, and a screenshot of each (`bigroom-<size>-game.png`).

Screenshots go to `tests/shots/devices/` (gitignored); delete them after looking.

## Speed

Measured in `tests/perf.js` (the same cold load as the shipped budget: 4x CPU throttling and Slow 4G, a "low-end
Android" phone at 360 x 800 and a tablet at 1024 x 768; December 2026, with `wideLayouts` on as shipped, median of
three):

| | First paint | Road interactive | Everything loaded | JavaScript before the Road | CSS before the Road |
|---|---|---|---|---|---|
| Shipped profile (phone 390 x 844) | 1.5 s | 4.2 s | 7.4 s | 510,641 bytes (499 KB) in 58 files | 64 KB in 11 |
| Low-end Android 360 x 800 | 1.5 s | 4.1 s | 7.3 s | 510,641 bytes in 58 | 64 KB in 11 |
| Tablet 1024 x 768 | 1.5 s | 4.2 s | 7.4 s | 522,403 bytes (510 KB) in 59 | 80 KB in 12 |

The phone in portrait fetches none of it before the Road: the same bytes and files as the shipped profile, and 1,878
bytes fewer than just before the switch (512,519 bytes in 58 files: the branch was then 519 bytes over the 512,000-byte
budget). The switch itself added 864 bytes before the Road (the `media` option in `core/lazy.js`, `main.js`,
`js/app/hints.js` and `core/lazy-files.js`, and the flag's comment); `core/lazy-files.js` keeping only what the app
reads took 2,730 off. On a tablet the module (12 KB) and stylesheet (16 KB, 5 KB gzipped) load before the first
screen, because they draw its layout (loading them after would make the Road jump). Then, on the throttled phone: a
fold opened (360 to 1024 px) brings the layouts in and draws them in 121 ms from a local server (on a real network add
one round trip: the module, stylesheet and wording come together, the wording first); a resize (360 to 1024 px and
back) is drawn within 56 to 103 ms (median 72); the key day at 1366 x 1024 runs at a median 17 ms a frame (95th
percentile 17, longest 33).

Budgets (`tests/lib/perf-load.js`): the phone in portrait keeps the shipped `BUDGET` (500 KB, 512,000 bytes, in 64
files; 1,359 bytes left); `WIDE_BUDGET` for the tablet: Road 5.6 s, 540 KB of JavaScript in 66 files;
`RESIZE_BUDGET` 250 ms; `FRAME_BUDGET` 50 ms at the median. None was raised. With every flag on (390 x
844, so without the layouts before the Road) the load is 7.1 s and 1,278,583 bytes in 139 files against `ALL_BUDGET`'s
7.5 s and 1300 KB (1,331,200 bytes) in 145.

## iPad (iOS app): approved, done

The owner approved iPad at launch on 29 December 2026. The iOS project now targets iPhone and iPad:

- `ios/App/App.xcodeproj/project.pbxproj`: `TARGETED_DEVICE_FAMILY = "1,2";` in both of the App target's build
  configurations (Debug and Release), was `1`. Nothing else in the file changed (two lines).
- `ios/App/App/Info.plist`: `UISupportedInterfaceOrientations~ipad` already listed all four orientations (portrait,
  upside-down portrait, landscape left and right); there is a launch storyboard and no `UIRequiresFullScreen`, so
  Split View, Slide Over and Stage Manager work. The App icon is a single universal 1024 px image, which covers iPad.
- `tests/store.js` checks all of this. `docs/store-review.md` item 5 has the steps before submitting, and
  `docs/store-polish.md` and `scripts/store/screenshots.json` now take the 13-inch iPad screenshots by default.

`wideLayouts` is on as shipped, so the iPad version is submitted with its iPad layouts (App Review judges an app
that declares iPad support on its iPad layout, App Review Guidelines 2.4.1). Switched off, an iPad would show the phone
column in the middle of the screen: it works at every size (the lab checks the flag-off layout at 1280 px too), but
looks like a phone app.

## Android: tablets, foldables and Chromebooks

Checked `android/app/src/main/AndroidManifest.xml` and the plugins' manifests (December 2026). Nothing shuts out large
screens, so **nothing was changed**:

- no `android:screenOrientation` (any orientation) and no `android:resizeableActivity="false"` (resizable is the
  default since API 24; the app targets API 36, where Android ignores orientation and resizability limits on large
  screens anyway);
- no `<uses-feature>` at all, so no required telephony, camera or touchscreen that would hide the app from tablets or
  Chromebooks in Google Play; no `<supports-screens>` or `<compatible-screens>`;
- `android:configChanges` keeps the WebView through a fold, a rotation or a window resize (state kept, see above).

`tests/store.js` checks the manifest stays this way. For Google Play's large-screen listing, tablet screenshots are
optional (`docs/store-polish.md`); none are taken yet.

## Judgement calls

- **The side panel on the Road is the next stop**, the same thing the Road's own next-step card points to, with its
  items and buttons; nothing new is invented for it. In a lesson it is the list of lessons (Learn's list, beside the
  lesson).
- **Reading and focus order follow the screen**: the lesson list comes before the lesson (it is on the left), the
  Road's next stop after the Road (on the right). The rail stays after the main content in the page, as the bottom bar
  was, so a screen reader and the Tab key meet the screen first, as before.
- **The shortcut list and the key badges show only with a keyboard, mouse or trackpad** (`any-pointer: fine` or
  `any-hover: hover`), not on a touch-only phone or tablet, where they would be noise.
- **"Largest text"** is taken as 48 px (three times the default), the top of the range browsers and phones offer;
  "200% zoom" is text at 32 px, as `tests/robust.js` does.
- **Widths in em**, not px, so a large text setting gets a narrower layout rather than overflowing a wide one.
- **The game's room** grows with the width (up to 520 px tall, never taller than the window allows) and stays in view
  (sticky) while its buttons scroll beside it.

## Open items

- German and Welsh wording: drafts, for native review (`docs/i18n/translation-gaps.md`).
- Very large text on a phone (the column under 20 em: a 390 px phone from about 125 % text) brings the layouts in after
  the Road, for their large-text rules. At 48 px on a 390 px phone it is usable but long: rows wrap and the game's
  buttons go two to a row. The short bar (Phone the vet and one row, which large text always gets) stays one row of
  four, as on the phone layout, until about 220 % text (11.25 em), without the keys drawn on its buttons there, so it
  takes no more than a quarter of the screen (robust.js).
- The website (`www/site/`) had a desktop pass: its text is capped at about 75 characters a line (it ran 1,080 px
  wide on a 1920 px screen). Looked at again at 1280, 1440 and 1920 px (December 2026): from 1200 px the app's
  screenshots beside a list ("How it works": the road, the lessons, the test) are 340 px wide instead of 280 and the
  words sit beside their middle rather than at the top over an empty gap. The hero, the cards and the reading widths
  were already balanced; the 1,160 px column centred on a 1920 px screen was kept.
- Phone in landscape (844 x 390), done (December 2026): the panel beside the room is denser there (a shorter line of
  text, the short bar's four buttons in one row, empty panels taking no space), so the clock, the room, the line of
  text, Phone the vet, the four actions and "Finish the day" all fit without scrolling while the game runs; nothing
  moved in the reading or focus order. A card that comes up (a decision) still sits above the bar and may need a
  scroll: its own choices are the actions then.
- Store screenshots for tablets: `scripts/store-screenshots.mjs` takes `ipad-13` (2064 x 2752) and
  `android-tablet-10` (1620 x 2880, Google Play's optional large-screen set) with the same five screens as the
  phones, as tablets in the tablet layout (the script checks it). Generated, not committed (`store-screenshots/` is
  gitignored); check them by eye before uploading.
