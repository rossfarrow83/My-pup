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
   code when the service answers 500, times out, fails or is slow.
3. **Storage problems**: saving refused from the start (private browsing, storage full), storage filling up in the
   middle of a visit and then having room again, storage switched off altogether (`window.localStorage` throws), a
   save that is not JSON, a save with the wrong shapes in it, a save from an older version (before the Road, the old
   test, the hour-by-hour trial), and IndexedDB missing.
4. **A new service worker version arriving mid-session** (in the middle of a lesson card), then offline straight
   after; and **the app open in two tabs** at once, each finishing lessons, one in the middle of a lesson while the
   other finishes another.
5. **Small screens and large text**: 320 x 480, 200% zoom (640 x 360 CSS pixels) and text twice as large (every font
   size in px doubled, as a phone's text size setting scales them): the first run, every tab, a lesson, the theory
   test and the simulation, with nothing off the side of the screen and every control reachable.

## What broke, and what was fixed

| Condition | What happened | Fix |
|---|---|---|
| Saving refused (private browsing, storage full or switched off) | Nothing said. Everything looked fine, and the progress was gone when the app was closed. | `core/state.js` records it (`STORE.saveFailed`); `features/robust.js` shows a notice ("Your progress can't be saved on this device right now ...") between the top bar and the screen, and a toast the first time. It goes once saving works again; what was done meanwhile is then saved. |
| A save that cannot be read (cut short, not JSON, not a save) | Treated as a new visitor: the first run, and the first save overwrote the old progress. | `loadSaved()` puts it aside under `trialrun.v1.unreadable` (a second one under `.last`) instead, and the notice says the course started again and a copy was kept. Download my data includes the copy. A save that `migrate()` cannot handle is put aside the same way (`main.js` `start()`; none of the damaged shapes tested needed it). |
| Two tabs open | The tab with older progress in memory undid the other's on its next save (a finished lesson disappeared). | `features/robust.js` takes the other tab's progress over as soon as it saves (the `storage` event), keeping this tab's own screen and its place in a lesson, without saving it again; a toast says so ("Progress from another tab or window is shown here too."), at once or when the tab is next looked at. |
| A file the first screen needs does not arrive (no service worker copy yet) | "Loading…" for ever. | A watchdog at the end of `js/telemetry.js` (a classic script, so it runs when a module cannot): when `main.js` or one of its imports cannot be fetched, "Could not load the course" with Try again; when the start-up is still waiting 20 seconds after the page loaded, "This is taking a long time" with Try again. Fixed English, like `main.js` `loadFailed()`, as the wording files may be what is missing. It only replaces the start-up "Loading…". |
| A course screen's file does not arrive after the first screen | The Learn or Me tab quietly showed the Road instead; lessons could not be reached and nothing said why. | `core/lazy.js` keeps the names that failed (`laterFailed`); `core/router.js` then draws that screen as "This part of the app couldn't load. Check your connection and try again." with Try again (a reload), under the tab's heading. |

Everything else held: offline from the start and mid-lesson, mid-test and mid-game with progress kept over reloads;
the simulation carrying on after a reload offline; outside services failing (the question box, the lesson clip,
meet-ups and sign-in each say plainly that they could not reach the service, and progress stays on the phone); the
first screen never waiting for them (under a second in every mode); damaged and older saves; no IndexedDB; the new
service worker taking over mid-lesson; small screens and large text.

These fixes are not behind a flag: they change nothing while storage, the network and the app's files behave, and
they are what keeps a pilot household's progress safe when they do not.

New wording: `robust.*` in `content/<locale>/strings.json`; the German and Welsh are drafts for native review
(`docs/i18n/translation-gaps.md`).

## What is left

- **Other stores in two tabs.** The main progress (`trialrun.v1`) is shared safely between tabs. Features that keep
  their own record (the companion, the pilot's feedback outbox, notification and sound settings, check-ins and so
  on, each under its own `trialrun.*` key) still keep a copy in memory, so with two tabs the last one to save wins
  there. Low risk (these change rarely), but not covered.
- **The simulation in two tabs at once.** If both tabs are playing the same trial, the one that saved last wins.
- **The service worker's old cache.** When a new version takes over, the old worker can still be answering a request
  or two, and puts those files back into a small copy of its old cache. The next version deletes it. Storage only.
- **Never online.** Offline on the very first visit cannot work on the web: the browser shows its own offline page.
- **Lesson clips offline.** Clips are never kept for offline use until they have been played (by design, for storage);
  offline the clip is either missing from the card or says "This clip could not load".
- **Words from outside.** The AI helper's own error messages come from the Worker in English, and are shown as they
  are in German and Welsh. A 500 from the accounts service is described as "We could not reach the server" (true
  enough, and it says the progress is safe on the phone).
- **The browser's default font size.** The app's text is sized in px, so the browser's default font size setting does
  not make it larger (zoom and a phone's text scaling do; both are tested). The simulation's action bar takes more
  than half the screen at twice the text size; the message above it scrolls into view.
- **Real Supabase sessions.** The stand-in keeps the sign-in on the phone; token refreshes failing against the real
  service are not exercised here (`tests/integration` covers the real service).
- The start-up watchdog's 20 seconds is a guess for a slow connection; on a very slow one the message can show just
  before the app appears (which then replaces it).
