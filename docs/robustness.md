# Robustness: bad connections, storage trouble, updates, two tabs, small screens

Before real pilot households use the app, `tests/robust.js` drives it under bad conditions and checks, for each one:
no uncaught error, never a blank screen (or "Loading…" for ever), a plain message where something cannot work, and
the progress made before and during it still there afterwards. This page says what was tested, what broke, what was
fixed and what is left.

Run it with `NODE_PATH=$(npm root -g) node tests/robust.js` (`ROBUST_ONLY=1,3` runs only those parts; screenshots go
to `tests/shots/robust/`). CI runs it in the app job (part 3 of 6) and under the axe hook in the accessibility job
(`tests/a11y.js` section 8).

## What is tested

1. **Offline, through the service worker**, after one online visit has cached the app: offline from the start of the
   next visit (every tab, a lesson with its draft clip, the theory test, the snack game, the simulation); going offline
   in the middle of a lesson, of the theory test and of the snack game, reloading while offline, carrying on; the
   simulation reloaded offline mid-day; then back online, with everything done offline still there.
   Also: a file of the app that does not arrive (a first visit on a bad connection, before the service worker has a
   copy) - one the first screen needs, a wording file that never comes, and one of the course's screens loaded after
   the first screen.
2. **Slow and failing outside services**, with the pilot preset (`pilot`, `analytics`, `cats`, `rescue`, accounts) plus
   meet-ups, the AI question box (`askUrl`) and the remote switches file, on the stand-ins of `tests/lib/standins.js`:
   each outside call answered 5 seconds late, with a 500, timed out, or with the connection failing - accounts and
   syncing progress (the `TRCloud` stand-in answering as `js/cloud.js` does), usage statistics (`analytics_ingest`),
   the AI helper, `flags.json`, the lesson clips' list, captions and poster, and meet-ups in Near you. The first screen
   must not wait for any of them. The real `js/cloud.js` with the Supabase library is checked too: sending a sign-in
   code when the service answers 500, times out, fails or is slow (a 500 must say the server had a problem, a failure
   or a timeout that it could not be reached). And the AI helper's errors in English, German and Welsh: each error the
   Worker gives (its code, status and English, checked against `worker/ask/src`) must show the app's wording for it,
   answered both as the Worker does now (by its code, with the English changed so the code is what counts) and as a
   Worker from before the codes did (status and English only); a code the app does not know yet gets the plain wording
   for its status.
3. **Storage problems**: saving refused from the start (private browsing, storage full), storage filling up in the
   middle of a visit and then having room again, storage switched off altogether (`window.localStorage` throws), a
   save that is not JSON, a save with the wrong shapes in it, a save from an older version (before the Road, the old
   test, the hour-by-hour trial), and IndexedDB missing.
4. **A new service worker version arriving mid-session** (in the middle of a lesson card), then offline straight
   after; and **the app open in two tabs** at once, each finishing lessons, one in the middle of a lesson while the
   other finishes another.
5. **Small screens and large text**: 320 x 480, 200% zoom (640 x 360 CSS pixels), text twice as large (the browser's
   default font size at 32px) and the browser's default font size at 24px at 320, 390 and 1280 wide (set as the
   browser's own setting is, `Page.setFontSizes`): the first run, every tab, a lesson, the theory test and the
   simulation, with the text that much larger, nothing off the side of the screen and every control reachable. With
   large text the simulation's action bar is compact (folded, at most a quarter of the screen), every button in it at
   least 44 x 44, More opens with the rest, and paused, the paused card is not under the bar; at the usual 16px it
   folds at 700 px tall and not at 701, as before.
6. **Two tabs, beyond the progress**: every `trialrun.*` key in the app's code must say how a second tab shares it (a
   new key fails the test until it does), and each store that merges or takes over must register with
   `core/tabs.js`. Then, with the companion and the pilot on and two tabs open: the companion record set up in one
   tab and entries logged in both, two saves at the same moment, an entry removed in one tab; feedback waiting in the
   pilot's outbox from both tabs, and sent from one; a sound setting changed in each tab; and the tabs settle (no
   saving back and forth). And **the simulation in two tabs at once**: the second tab says the game is open in
   another tab, does not save over it, takes it over with "Play here instead" (the first tab then says so in turn,
   and the game carries on from where it was), and the first tab gets the game back when the second is closed. The
   same for the old hour-by-hour trial (sim2 off), the kitten's hour-by-hour trial and the realistic kitten trial
   (kitSim): the second tab's message names the right animal, it saves nothing while the first plays on (no storage
   event from it), Play here instead moves the game and the clock, and closing the second tab gives it back. And the
   same setting changed in both tabs within milliseconds (each tab getting the other's event after saving its own)
   ends as the copy saved last.

## What broke, and what was fixed

| Condition | What happened | Fix |
|---|---|---|
| Saving refused (private browsing, storage full or switched off) | Nothing said. Everything looked fine, and the progress was gone when the app was closed. | `core/state.js` records it (`STORE.saveFailed`); `features/robust.js` shows a notice ("Your progress can't be saved on this device right now ...") between the top bar and the screen, and a toast the first time. It goes once saving works again; what was done meanwhile is then saved. |
| A save that cannot be read (cut short, not JSON, not a save) | Treated as a new visitor: the first run, and the first save overwrote the old progress. | `loadSaved()` puts it aside under `trialrun.v1.unreadable` (a second one under `.last`) instead, and the notice says the course started again and a copy was kept. Download my data includes the copy. A save that `migrate()` cannot handle is put aside the same way (`main.js` `start()`; none of the damaged shapes tested needed it). |
| Two tabs open | The tab with older progress in memory undid the other's on its next save (a finished lesson disappeared). | `features/robust.js` takes the other tab's progress over as soon as it saves (the `storage` event), keeping this tab's own screen and its place in a lesson, without saving it again; a toast says so ("Progress from another tab or window is shown here too."), at once or when the tab is next looked at. |
| A file the first screen needs does not arrive (no service worker copy yet) | "Loading…" for ever. | A watchdog at the end of `js/telemetry.js` (a classic script, so it runs when a module cannot): when `main.js` or one of its imports cannot be fetched, "Could not load the course" with Try again; when the start-up is still waiting 20 seconds after the page loaded, "This is taking a long time" with Try again. Fixed English, like `main.js` `loadFailed()`, as the wording files may be what is missing. It only replaces the start-up "Loading…". |
| Other stores in two tabs (the companion, the pilot's outbox, settings: each under its own `trialrun.*` key) | Each tab kept its copy in memory, so the last tab to save put its older copy back over the other's: an entry logged, or feedback waiting, in the other tab was lost. | `core/tabs.js`: each store says what to do when another tab saves its key. Logs and outboxes merge: the companion's entries are the union of both tabs' by id, the more recently changed copy of each winning, less those taken off either device (a short `gone` list in the record); the pilot's outbox likewise, less what either tab sent or deleted (`gone`); payments keep any web payment only one tab has; live households keep actions still waiting to be sent. Settings and other records (notifications, sound, check-ins, lifecycle, Me's open sections, surveys, podcasts' places, research, widgets, offline notes, the rating record) are taken over from the other tab. A merge that adds something is saved back for the other tab; one that adds nothing is not, so the tabs settle at once. Stores that read storage each time they are used needed nothing. |
| The simulation played in two tabs at once | Both ran the game in memory and saved it about every two seconds, each over the other. | `features/tablock.js` (the simulation registers through `simui/tablock.js`): the tab showing a trial under way, in view, holds `trialrun.simtab.v1` and says so every 2.5 seconds; it lets go when hidden or off the trial. A second tab opening the trial says "The game is open in another tab", with "Play here instead"; it never saves the game meanwhile (`SAVE_GUARD`), and the playing tab keeps its own game when the other tab's progress comes in (`robust.js` `KEEP_OWN`). Switching between tabs needs nothing: the hidden tab has let go. A game replaced from another tab is loaded again before the next save (`store.js` `adopt`, `__save`). |
| The old hour-by-hour trial (sim2 off, and the rescue course's), the kitten's hour-by-hour trial and the realistic kitten trial (kitSim) in two tabs | Both tabs ran the trial's clock and saved it, each tab's copy replacing the other's as the progress came in. | Each registers with `features/tablock.js` (`lockGame`: under way, stop, keep, drop, and the message's wording: "Your kitten's trial...", "Your dog's trial..."), so the same lock, message and Play here instead as the simulation. In the tab that does not hold it, the hour-by-hour clock does not start (`syncTimer`), the live trial's beat and its catching up at start-up move nothing and save nothing (`liveBeat`, `liveResume`, the kitten's `liveBeat` and its catch-up before each redraw), and the kitten trial's `persist()` saves nothing (`otherTabPlays()`). |
| The same setting (or the progress) saved in both tabs within the same few milliseconds | Each tab got the other's storage event after saving its own and took that copy over, so each showed the other's version while storage held the last one. | `core/tabs.js` `latest()`: the handlers (and `robust.js` for the progress) read what is saved now rather than the event's copy, so both tabs end with the copy saved last. |
| A 500 from the accounts service | "We could not reach the server", as for no connection. | `js/cloud.js` gives a new code, `server` (a 5xx from sign-in, or a database answer's 5xx status): "The server had a problem. Please try again in a few minutes. Your progress is still saved on this device." The places that keep things to try again later on `network` (progress uploads, the pilot's outbox, live households, offline actions, a partner invite) do the same on `server`. |
| The AI helper's errors in German and Welsh | The Worker's English, as it came. | `js/ask.js` shows the app's own wording for each error (`ask.err_*`, `ask.helper_resting`...), chosen by the Worker's stable error code (`code` in each error answer, `ERROR_CODES` in `worker/ask/src/index.ts`, with `max` and `limit` for the wording's numbers); from a Worker deployed before the codes, by the status, the `resting` flag and, where one status covers several cases (400, 503), the Worker's fixed English. The Worker's English and statuses are unchanged, so app builds from before the codes still work; English reads as before. The box's labels (Ask, Asking, Clear, Sources) are translated too. |
| Text and the browser's default font size | The app's text was sized in px, so the browser's default font size setting changed nothing. | Every font size in `www/css/*.css`, `pages.css`, `back.css`, `launch.css`, `js/ask.js` and the app's own inline styles is now in rem (px / 16), so it follows the setting; at the default 16px every box and font size is exactly as before (compared element by element on 12 screens at 320, 390 and 1280 wide, with the shipped flags and with every flag on). Left in px on purpose: the L and P plates and partner logo marks (fixed-size marks), canvas drawing (the share card, the backers' card), and the admin and partner consoles. |
| Large text in the simulation | With a 24 or 32px default font size the action bar took 36-44% of the screen (every command, each button two or three lines tall). | The fold for a short screen ("Phone the vet" and one row: the first three commands, Yes! among them, and More with the rest; `simui/play.js` `SHORT`, `sim.css`) is measured in the browser's text size: 43.75em tall or less, which is exactly 700 px at the usual 16px (in a media query an em is the browser's default size), 1050 px at 24px and 1400 px at 32px. So with large text the bar folds and takes 18-24% of the screen; every command is still a button, in the bar or in More, with its letter key; targets stay at least 44 px; the paused card is still scrolled clear of the bar (`a11y.js` `unobscure`). At 16px nothing changed: every box (position, size, font size, grid, position style) of the bar, the More menu and the paused screen was compared before and after on 28 screens (320 x 480 and 640, 390 x 700, 701 and 844, 1280 x 800 and 1000; 861 boxes, a fixed clock): all the same. |
| A course screen's file does not arrive after the first screen | The Learn or Me tab quietly showed the Road instead; lessons could not be reached and nothing said why. | `core/lazy.js` keeps the names that failed (`laterFailed`); `core/router.js` then draws that screen as "This part of the app couldn't load. Check your connection and try again." with Try again (a reload), under the tab's heading. |

Everything else held: offline from the start and mid-lesson, mid-test and mid-game with progress kept over reloads;
the simulation carrying on after a reload offline; outside services failing (the question box, the lesson clip,
meet-ups and sign-in each say plainly that they could not reach the service, and progress stays on the phone); the
first screen never waiting for them (under a second in every mode); damaged and older saves; no IndexedDB; the new
service worker taking over mid-lesson; small screens and large text.

These fixes are not behind a flag: they change nothing while storage, the network and the app's files behave, and
they are what keeps a pilot household's progress safe when they do not.

New wording: `robust.*` (the storage notice, the second tab, the simulation open in another tab, and its kitten and dog
versions `robust.sim_elsewhere_kitten`, `robust.sim_elsewhere_dog`), `cloud.error.server`
and `ask.err_*`, `ask.ask`, `ask.asking`, `ask.clear`, `ask.sources`, `ask.source_n` in `content/<locale>/strings.json`;
the German and Welsh are drafts for native review (`docs/i18n/translation-gaps.md`).

## What is left

- **Two tabs, a few edges.** A store taken over (settings and the like, not the logs) still loses a change made in
  both tabs within the same few milliseconds: both tabs now end with the copy saved last (`core/tabs.js` `latest()`),
  so the earlier change is gone. **Accepted:** it needs the same setting changed by hand in two windows within a few
  milliseconds of each other; nothing is half-applied or different between the tabs afterwards; the result is on
  screen, and putting the setting back is one tap; and nothing that matters more is a take-over store (the progress
  keeps each tab's game and lesson place, the companion's logs, the pilot's outbox, payments and live households
  merge). Merging settings field by field, or a CRDT, would cost far more than this edge is worth. "Play here
  instead" carries on from the other tab's last save, up to two seconds before it stopped (the simulation; the other
  trials save at every step). A live trial (the real clock) that is not on screen in either tab still moves on in
  both, as before: both work it out from the same clock.
- **The service worker's old cache.** When a new version takes over, the old worker can still be answering a request
  or two, and puts those files back into a small copy of its old cache. The next version deletes it. Storage only.
- **Never online.** Offline on the very first visit cannot work on the web: the browser shows its own offline page.
- **Lesson clips offline.** Clips are never kept for offline use until they have been played (by design, for storage);
  offline the clip is either missing from the card or says "This clip could not load".
- **Words from outside.** The AI helper's errors are matched by the Worker's code: a new error the Worker adds (with
  a new code) shows the plain wording for its status until the app's table knows it. Until the Worker with the codes
  is deployed, the app matches by status and English, as before.
- **Real Supabase sessions.** The stand-in keeps the sign-in on the phone; token refreshes failing against the real
  service are not exercised here (`tests/integration` covers the real service).
- The start-up watchdog's 20 seconds is a guess for a slow connection; on a very slow one the message can show just
  before the app appears (which then replaces it).
