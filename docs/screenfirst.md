# A screen's address loads that screen first (`screenFirst` flag, off)

**Status: off by default** (`screenFirst: false` in `www/js/app/core/flags.js` DEFAULTS and `www/config.js`; a remote
switch may turn it off but never on, `core/remote-flags.js`). It changes how every page load opened at one of the
course's screens starts, so it is switched on in a release, after review (below). With the flag off the app loads
exactly as before (`tests/screenfirst.js`, section 1).

## What it does

Since December 2026 the course's screens (the Puppy tab and the trial, Learn, the Test, the certificate, Me...) load
after the Road, and the flag-gated modules marked `after` after those (`docs/ARCHITECTURE.md`, "Screens after the
Road"). A page opened at a screen's address (`#me`, `#learn`: a link, a reminder, a bookmark) still loaded **every**
module before its first screen (`linkFirst()` in `main.js`), because the screen's own module was not registered yet.
So a returning visitor sent to Me waited for everything, with every flag on nearly 2 MB of JavaScript in 215 files.

With the flag on, a page load that opens on one of the course's screens loads, before the first screen:

- what the Road loads (the modules that always load and the flag-gated modules not marked `after`);
- the course's screens (`{ screen: true }` lines, as `screensNow()` already did for a live trial under way);
- the modules marked `after` that this screen needs: a `later(...)` line says so with `views` (below).

Then it draws that screen, and loads the other modules marked `after` behind it, as the Road already does. Once they
are in (their content, then their boot hooks), the screen is drawn again (`catchUp()` in `main.js`: where it was
scrolled to, focus kept by `render()`), so it ends exactly as it would with the flag off (`tests/screenfirst.js`
compares the two). A tab tapped meanwhile is drawn at once if what it needs is in (the screens, and no module still to
come lists it in `views`), else the loading state shows, as before.

### The addresses

`SCREENS` in `main.js`: `#trial`, `#learn`, `#test`, `#pass`, `#me`, `#local` and `#rweek` (the rescue course's first
week, in the Learn tab). The kitten and rescue courses' own Puppy tab (`cats/room.js`) and certificate
(`cats/cert.js`) register the same names, so `#trial` and `#pass` are theirs on their course's page load. A page
reopened on one of these screens (no address: the screen it last showed) is treated the same.

Everything else is as before, with the flag on too:

- `#name=value` links (`#challenge=`, `#lesson=`, `#partner=`, `#take=`, `#invite=`...) and addresses of screens that
  modules marked `after` register (`#listen`, `#qa`, `#companion`, `#gifts`, `#council`...) load every module first
  (`linkFirst()`), so their route or screen is there for the first render. An address in `SCREENS` that no module
  loaded so far registers (`#rweek` on a puppy page) falls back to the same.
- Reminders tapped in the apps (notifications, `deepLinks`) are routed once the screens are in (`whenScreen()`, as
  before), so a page opened at `#me` by a cold start still opens the reminder's screen.
- The Road and the first run are drawn before the screens, as before.

### What the first screen waits for: `views`

A module marked `after` that a screen cannot be drawn without says so: `later(..., { after: true, views: ["me"] })`.
There is one: Me's sections (`meGroups`, on as shipped), which lay Me out (without it Me would be drawn as one long
list, then regrouped). Everything else that adds to a screen (a card, a setting, the redrawn puppy) arrives with the
catch-up render, as such modules already do on the Road (`art2` swaps the Road's puppy in place). Measured with
`tests/screenfirst.js`, what arrives once the rest is in:

| Page load | Added by the catch-up render |
| --- | --- |
| Puppy, shipped flags, `#me` | the coat pattern choice (`pupanim`, with `art2`), the sound and vibration settings (`sound`, in place of the plain Sound switch) and the simulation's settings (after the simulation, as with the flag off) |
| Puppy, shipped flags, `#learn`, `#test`, `#pass` | nothing |
| Puppy, shipped flags, `#trial` | nothing new: the Puppy tab shows the simulation's own loading state first, as with the flag off |
| Kitten and rescue, their flag on, `#me` | the sound settings; the rescue dog's coat choice and grey muzzle (`art2/adult.js`) |
| Every flag on, `#me` (each course) | also the companion, emails, pilot, council, hand-off and research cards |
| Every flag on, `#learn` (each course) | the expert Q&A card |
| Puppy, every flag on, `#trial` | nothing new: the simulation's own loading state first, as with the flag off |
| Kitten, every flag on, `#trial` | the realistic kitten trial's card (`kitsim`, which waits for every module, with the flag off too) |

Adding `views` to one of those lines would keep it in the first screen, at the cost of its bytes before it (the sound
engine, for one, is about 57 KB).

## How it works (code)

- `core/lazy.js`: `later()` keeps `views`; `loadLater(M, { screen })` takes `screen()`, the screen this page load
  opens on ("" for none), passed by `main.js` only with the flag on. With a screen, the course's screens and the modules
  listing it in `views` come before the first screen (the latter after the other modules, in their order, as they
  would have come). `drawsNow(v)`: the flag is on, the screens came before the first screen, and no module still to
  come lists `v`. With the flag off `screen` is not passed and `drawsNow()` is always false.
- `core/router.js`: `waitsForLater(v)` is false for a registered view that `drawsNow(v)`.
- `main.js`: `SCREENS`, `openedOn()`, and `catchUp()` in `afterFirstScreen()` for a screen drawn before the rest
  (`drewEarly()`). With the flag off none of it runs.
- No new module and no new wording: nothing is fetched for the flag.

## Speed

Measured on the dev container with `tests/perf.js`'s profile (a mid-range Android phone: 4x CPU, Slow 4G, HTTP/2,
gzip; a returning visitor, cold cache), median of three loads each, the code before this change and with the flag on
measured in alternation (January 2027). "Ready" is the screen drawn and answering taps; JavaScript is what was fetched
by then (exact).

| Page load | Ready before | Ready with screenFirst | JavaScript before | JavaScript with screenFirst |
| --- | --- | --- | --- | --- |
| Puppy, shipped flags, `#me` | 5,272 ms | 4,661 ms | 871,934 bytes in 109 files | 693,314 in 89 |
| Puppy, shipped flags, `#learn` | 5,192 ms | 4,610 ms | 871,934 in 109 | 671,519 in 88 |
| Puppy, every flag on, `#me` | 9,594 ms | 6,948 ms | 1,963,243 in 215 | 1,278,675 in 143 |
| Puppy, every flag on, `#learn` | 9,309 ms | 6,703 ms | 1,963,243 in 215 | 1,256,880 in 142 |
| Kitten, `cats` on, `#me` | 5,766 ms | 5,543 ms | 954,100 in 109 | 839,362 in 97 |
| Kitten, `cats` on, `#learn` | 5,646 ms | 5,509 ms | 954,100 in 109 | 817,567 in 96 |
| Kitten, every flag on, `#me` | 9,508 ms | 7,737 ms | 1,894,966 in 205 | 1,342,287 in 147 |
| Kitten, every flag on, `#learn` | 9,421 ms | 7,684 ms | 1,894,419 in 204 | 1,320,492 in 146 |
| Rescue, `rescue` on, `#me` | 6,638 ms | 5,521 ms | 936,501 in 114 | 735,380 in 91 |
| Rescue, `rescue` on, `#learn` | 6,648 ms | 5,393 ms | 936,501 in 114 | 713,585 in 90 |
| Rescue, every flag on, `#me` | 10,327 ms | 7,687 ms | 1,926,363 in 211 | 1,287,848 in 143 |
| Rescue, every flag on, `#learn` | 10,031 ms | 7,596 ms | 1,926,363 in 211 | 1,266,053 in 142 |

First paint is unchanged (1.5 to 1.6 s). Everything loaded (`TR.ready`) moves little: 7.4 to 7.2 s for the puppy at
`#me`, 6.5 to 6.7 s for the rescue dog; on the kitten course 5.7 to 6.5 s, as the rest now loads one module at a time
after the first screen instead of with it. With the flag off the same page loads measured the same as before (5,342 and
5,181 ms for the puppy, in the same alternation) with 1,690 bytes more JavaScript (the new lines in `main.js`,
`core/lazy.js` and `core/router.js`).

Before this measurement the everything-on numbers were undercounted: the browser keeps 250 resource timings by default,
fewer than these page loads fetch. `tests/lib/perf-load.js` now keeps 1,000.

`tests/perf.js` measures the puppy at `#me` and `#learn`, the kitten and the rescue dog at `#me` (their flags on), and
the puppy at `#me` with every flag on, with the flag on, against `SCREEN_BUDGET`, `SCREEN_COURSE_BUDGET` and
`SCREEN_ALL_BUDGET` (`tests/lib/perf-load.js` has the numbers and margins); it also checks that the first screen is the
screen asked for, not a loading state, and that no module marked `after` but Me's sections is fetched before it.

## Tests

`tests/screenfirst.js` (CI: end of the app job; `tests/a11y.js` runs it under the axe hook):

1. Flag off: the defaults and the remote policy; a page opened at `#me` or `#learn` loads every module marked `after`
   before its first screen, as before; reopening on Me shows the loading state first, as before; config.js with the
   line set to false draws the same as without it.
2. Flag on, the puppy, kitten and rescue courses, with the shipped flags and with every flag on: each address is the
   first screen (not a loading state; the simulation's own loading state on the puppy's Puppy tab, as with the flag
   off), drawn before the modules marked `after` (Me's sections excepted), and once they are in the same HTML as with
   the flag off (the screen, the top bar and the tabs); no console or page errors, no request to an outside service.
3. `#challenge=`, `#lesson=2`, `#listen`, `#qa` and an unknown address open their screen with no blank or wrong screen
   in between; a reminder tapped at launch on a page opened at `#me` opens its screen.
4. Learn tapped while the rest is held back is drawn at once, and drawn again the same as with the flag off.

## Switching it on (owner steps)

1. Review this page and the "added by the catch-up render" table: if a screen should not change after it is drawn,
   add `views: ["<screen>"]` to the module's `later(...)` line (and re-measure with `tests/perf.js`).
2. Set `screenFirst: true` in `www/config.js` (and in `core/flags.js` DEFAULTS if it becomes the default), run
   `npm run sw`, then `tests/perf.js`, `tests/screenfirst.js`, `tests/all-flags.js` and the smoke suite.
3. If something goes wrong after a release, `flags.json` can switch it off remotely (`{ "flags": { "screenFirst":
   false } }`, docs/release.md).

## What needs review

- The catch-up render: on Me, the plain Sound switch becomes the sound settings and the coat choice appears about a
  second after the screen (on the phone profile above). Accepted on the Road since December 2026; a reviewer may want
  some of these kept in the first screen (`views`).
- Focus: with the flag off, a page opened at `#local` or `#rweek` showed the loading state, then moved focus to the
  screen's heading; with the flag on it is drawn at once, with focus left where a page load leaves it (as on the Road).
- No wording, content, data or privacy change; no new request.
