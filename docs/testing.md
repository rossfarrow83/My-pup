# Testing: running the suites and keeping them steady

The browser suites (`tests/*.js`, Playwright) and the unit tests (`tests/*.test.js`, `tests/*.test.mjs`, `node --test`)
run in CI from `.github/workflows/tests.yml`. This page is about running them locally and about keeping the browser
suites steady on slow or busy machines (GitHub's hosted runners are slower than a laptop).
How CI splits, skips, retries and times them: `docs/ci.md`.

## Running a suite

```sh
NODE_PATH=$(npm root -g) node tests/smoke.js      # one browser suite
node --test tests/*.test.js tests/*.test.mjs     # the unit tests
```

Run browser suites one at a time: each starts its own server and browser, and several at once can run out of memory.
Some suites listen on a fixed port (smoke on 5179, sim-ui on 5211 or `SIM_UI_PORT`); if another run holds it the suite
stops with `EADDRINUSE`: wait and run it again.

## Hunting flaky steps: `scripts/flaky-hunt.mjs`

Runs suites several times each, one at a time, optionally with the machine busy, and prints a table.

```sh
node scripts/flaky-hunt.mjs -n 5 --load 2 smoke payments sim-ui   # 5 runs each, 2 busy CPU loops beside them
node scripts/flaky-hunt.mjs -n 3 --load 2 app                     # every browser suite of the CI app jobs, in order
node scripts/flaky-hunt.mjs -n 10 --stop --throttle 4 partners2    # pages slowed 4 times; stop at the first failure
```

| Option | What it does |
|---|---|
| `-n <runs>` | runs per suite (default 3) |
| `--load <k>` | `k` busy loops for the whole hunt: `stress-ng --cpu k` when installed, otherwise `k` node processes spinning |
| `--throttle <r>` | slows every page `r` times with Chrome's CPU throttling (`TR_CPU_THROTTLE=r`, applied by `tests/lib/ready.js` to every page a suite sets up with it) |
| `--timeout <min>` | a run taking longer is killed and counted as failed (default 30) |
| `--logs <dir>` | where each run's output is kept (`<suite>.<run>.log`; default a new temporary folder, printed at the start) |
| `--json <file>` | the results as JSON too |
| `--stop` | stop a suite at its first failure |
| `--shift-days <d>` | runs each suite with its own (Node) clock `d` days ahead (negative: behind); the pages are not touched (`tests/lib/shift-date.js`). Finds steps that pass only until some real date (rule 7), in the suites that pin the page's clock: `node scripts/flaky-hunt.mjs -n 1 --shift-days 365 sim-ui live`. In a suite whose stand-ins stamp records with the suite's time while its pages run on the real clock it reports failures that cannot happen (admin and ops, "due in 8754 h"): use it on clock-pinned suites |

A suite is a name (`smoke`), a path (`tests/smoke.js`) or `app`. A run that fails with `EADDRINUSE` is not counted: the
hunt waits 30 s and tries again (up to 10 times). For each failed run the table shows the first line that names the
failure (a `FAIL` line, a non-empty `errors [...]`, a timeout or an error), so the same flake shows as the same text.
The exit code is 1 if any counted run failed.

## Writing steps that do not flake

A step that passes on a fast machine and fails now and then on a slow one is almost always waiting for a fixed time
instead of for what it checks. The rules:

1. **Wait for the outcome, not for a time.** Not `click(); waitForTimeout(150); check(...)`, but wait until the thing
   the check looks at is true, then check it as before. `tests/lib/until.js`:

   ```js
   const { until } = require('./lib/until');
   await p.click('button[data-act="paycode"]');
   await until(p, () => /Code applied/.test(document.getElementById('pay-msg')?.innerText || ''));
   check(/Code applied/.test(await p.locator('#pay-msg').innerText()), 'a pilot code is applied');
   ```

   `until(page, fn, arg?, { timeout })` runs `fn` in the page until it returns something truthy (10 s by default, longer
   with `TR_CPU_THROTTLE`) and returns that value. It does not throw when time runs out: it returns the last value, and
   the suite's own check then fails with its own message. `until.node(fn)` does the same for a Node function (for
   example to wait for a stand-in to record a call). Use it rather than a hand-written retry loop.
   A `waitForTimeout` that is only there to show that something does **not** happen (a module not fetched with its
   flag off) is fine.
2. **Predicates must not throw.** `waitForFunction(() => /x/.test(document.querySelector('#a').innerText))` fails at once
   if `#a` is redrawn away for a moment (a list showing "Loading…" while it reloads). Write
   `document.querySelector('#a')?.innerText || ''`.
3. **Click with locators** (`p.click(selector)`, `locator.click()`): Playwright waits for the element to be visible,
   stable, enabled and not covered. Use `p.mouse` only for gestures (drags, flicks, long presses).
4. **Gestures timed by the page.** The simulation times a double tap (two taps within 350 ms) and a lure's rep (the sit
   900 ms after the lure) with page time (`performance.now()`, timers). Each mouse event of a test is a round trip
   to the browser, and on a busy machine those can take longer than that. Hold page time still for the gesture
   (Playwright's clock: `pauseNow(p)` from `tests/lib/until.js`, then `p.clock.resume()`), so it is as quick as a hand,
   and move it on with `p.clock.runFor(ms)` rather than waiting real time. Do not hold it still for a long press or a
   slow stroke, which need time to pass: wait for their outcome instead. A ball flick is timed by the pointer events'
   own timestamps (and the points the browser merged, `getCoalescedEvents()`), which a held clock does not touch: send
   the whole flick inside one `page.evaluate`, as `tests/sim-ui.js` does.
5. **Pausing the clock.** `clock.pauseAt(t)` refuses a time already passed ("Cannot fast-forward to the past"). Use
   `pauseNow(p)`, which reads the page's time and tries again further ahead if the call arrived late.
6. **Redraws.** When a screen redraws once at once and again when an answer arrives, wait for the answer (or hold it
   with the stand-in and release it when the test is ready, as `tests/partners2.js` does with `HOLD`) before acting on
   what is drawn. If the second redraw loses what a person was doing (focus, a half-typed field), that is a bug in the
   app, not in the test: fix the app and add a check.
7. **One clock per comparison.** A suite that pins the page's clock (`page.clock.install({ time })`) must compare what
   the page shows with the page's time (`await p.evaluate(() => Date.now())`), never with `Date.now()` in the suite:
   that is this machine's real date, and the step passes on the day it is written and fails in every run once the real
   date passes the page's (two reminder checks did, December 2026). Check with `--shift-days 365`.
8. **Awkward moments.** A step that depends on the date must pass at any moment: just before and after midnight UTC,
   on a Sunday night (the ISO week's end), on a month's and the year's last day, in London's summer hour after 23:00
   UTC (London is already on the next day) and over the clock changes. `npm run test:clock` runs the database checks
   and the main browser suites at those moments (docs/ci.md, "Known timing flakes"). In the database checks, each
   file runs as one transaction, so `now()` does not move within a check: give rows that must be in order their own
   times (`update ... set created_at = created_at - interval '1 millisecond'`: enough to order them, too little to
   move one to another day), and compare a function's "today" in the
   time zone it counts in (`(now() at time zone 'Europe/London')::date` where it uses London's date, not
   `current_date`, which is UTC's).

## Flakes found and fixed (December 2026)

Found with `node scripts/flaky-hunt.mjs -n 3 --load 2` on a 4-core machine already running other suites (load average
7 to 9), the same way CI's slower runners show them.

| Suite, step | Cause | Fix |
|---|---|---|
| `smoke`, the hour-by-hour trial played to the end (`page.click` timeout on a care button, "element was detached") | The test read the trial's state, then clicked a care button; meanwhile the clock ran on and an event card replaced the room, so the button it waited for was gone until the card was answered, which the blocked loop never did. The room's buttons are not redrawn on each tick (checked: the same elements, in the same place, across 30 ticks, also with the CPU slowed 6 times); only an event card takes them away. | A care click gives up after 4 s and the loop reads the state again (answering the card). |
| `sim-ui`, "Cannot fast-forward to the past" | `clock.pauseAt(now + 10 ms)` arrived after page time had passed that point. | `pauseNow()` (also used by `a11y`). |
| `sim-ui`, flicking the ball, double tap | Gesture speed and the double tap are timed with page time; each mouse event of the test was a slow round trip under load. | Page time held still for the gesture; the outcome waited for. |
| `sim-ui`, flicking the ball (still 1 in 4, and app) | Two causes. The test pressed the ball's centre, which the puppy (drawn above it) could stand over while the room was paused, so the press went to the puppy every try. And the app timed each point by when its handler ran: after a stall the whole move arrived as one point, so a real quick flick read as speed nought. The step was also skipped without a word whenever the view had followed the puppy to the garden, where there is no ball (9 runs in 12). | The app times points by the events' own timestamps and counts merged moves (`ballGestures`, `simui/controls.js`). The test looks at the living room, presses a part of the ball nothing covers and sends the flick in one `page.evaluate`, with the moves merged into one event as after a stall (fails on the old app). |
| `road`, "a toast never covers the field being typed in" (also on main: 1 run in 12 there, 4 in 12 here once) | The stop's own toast was showing, placed before the field had focus; it moves in the frame after focus moves (`features/a11y.js`), and headless Chrome ran the focus, the typing, the new toast (queued behind it) and the check before its next frame. | The check waits two animation frames. |
| `sim-ui`, "a lure drag then Space gives timing feedback" ("Nothing to mark yet") | A real 950 ms wait between the lure and Space: under load the steps around it took seconds, the rep ran out as missed and Space found nothing to mark. | Page time held still from the lure to the mark and moved on by exactly 950 ms. |
| `sim-ui`, long press, tap, menu, carry | Fixed pauses before the check. | `until()` on the outcome. |
| `sim-ui`, frame rate with the CPU slowed 4 times | Frame times are wall-clock: other processes made the page look slow (95th percentile of script time 8 ms against a budget under 8). | Best of up to three 6-second windows, same budget. |
| `sim-ui`, the action bar (app) | The whole bar was replaced whenever what it offers might change (often while the day runs), so a tap landing then could be lost. | The bar keeps unchanged buttons (`patchBar` in `simui/play.js`); checked when Undo appears. |
| `partners2`, keyboard focus on the Cohort tab (app) | Opening a tab draws it at once and again with its data; each redraw dropped focus to the page body. The test had a settle-and-retry loop. | The portal keeps focus on the same control across redraws (`www/partners/portal.js`); the test holds the cohort answer back (`HOLD`) and checks focus stays. |
| `referrals`, "a referral revoked, and in the log" | The message shows before the tab reloads its lists; the log was read in between. | Wait for the log line. |
| `kickops`, the funded total, the checklist tick and a flagged bounce | The same: message first, then the reload. | Wait for the figures, the tick and the outstanding line. |
| `payments`, codes, restore, store purchases and gates | `settle()` (150 ms) then the check. | `until()` on each outcome. |
| `directory`, the internal note (`.notes` null) | The queue shows "Loading…" while it reloads, so the predicate threw. | Null-safe predicates (`?.innerText || ''`) in every suite's `waitForFunction`, and every suite's own 8-second helper now uses `until()` (a predicate that throws is "not yet"). |

Pass rates, 3 runs each under that load:

| Suite | Before (main, 12 Dec 2026) | After |
|---|---|---|
| smoke | 2 of 3 (the care click above) | 3 of 3, and 3 of 3 again in the full sweep |
| sim-ui | 2 of 3 (frame rate) | 3 of 3, and 3 of 3 |
| referrals | 2 of 3 (the revoke log) | 3 of 3, and 3 of 3 |
| kickops | 3 of 3 (failed 2 of 3 in the sweep that followed) | 3 of 3 |
| partners2, payments, directory | 3 of 3 (their flakes were rarer: once each in CI) | 3 of 3, and 3 of 3 |
| every other browser suite of the app job | | 3 of 3 (all-flags once: 19 minutes a run; me-groups, demo and the suites now using `until()` again after rebasing onto f3536ce) |

`sim-ui` again, with `-n 12 --load 3` (a few days later): 11 of 12, the one failure being both the lure and the flick
above; the flick step had run in only 3 of the 12 (the others had the garden in view). After the fixes, `-n 5 --load 3`:
5 of 5, the flick and the lure checked in every run.

## Second hunt (20 December 2026, after c566cbe)

`-n 3 --load 2` (machine otherwise idle) over smoke, sim-ui, payments, experiments, road, live-households and demo: 21
of 21 passed. `-n 3 --load 3` with another agent's suites running beside it (load average about 10) and a sweep of the
app job (`-n 1`) found these:

| Suite, step | Cause | Fix |
|---|---|---|
| `sim-ui`, "the action bar keeps its unchanged buttons" (Feed, once on CI; Take outside, 1 run in 3 under load) (app) | The coaching and the hints glow a button by adding `sim-glow` to the live element (`simui/hints.js`); `patchBar` compared buttons as written, so a glowing button never matched the new drawing and was replaced on every redraw: the very button the person was asked to press. Once the glow was taken off, the browser had written the class attribute out again (`"btn"` for the drawn `"btn "`), so it still never matched. Which button glowed depended on how the day went, hence now and then. | Buttons are compared with their class names as a set, without `sim-glow` (`simui/play.js`). The test puts a glow on Feed and takes one off Take outside before the check, so it checks both every run (each fails on the app before). |
| `partners2`, Bulk invites: codes and address list never come (`waitForSelector('#p2-codes')`, `#p2-email-out`, `#p2-file-out` timeouts; 3 CI runs on 12 Dec) (app) | Opening a tab draws it at once and again when its overview arrives; `render()` replaces the page, so every field filled in between (batch name, number, language, consent, chosen file) came back empty. The test filled the forms in up to four times. | The portal keeps what the person typed, chose or ticked across a redraw when the field is drawn again with the same id and starting value; a form just sent is drawn as its handler says (`www/partners/portal.js`). The test holds the overview back (`HOLD`), fills both forms, lets it in and checks every value stays; the retry loops are gone. |
| `sim-ui`, "live reminders: in time order, none from the past"; `live`, "after the reload the old reminders are replaced by the ones still to come" (every run from 18 December, CI included) | Not timing: the page's clock is pinned to 14 December 2026 and the checks compared its reminders with the suite's `Date.now()`, the real date (rule 7). | Both compare with the page's time. `--shift-days` added to find the like. |
| `sim-ui`, live reminders over the clock changes (app, found by the new check) | The live simulated trial counted minutes elapsed since its start, so a trial running over the last Sunday of March or October drifted an hour from the phone's clock: breakfast, walks, bedtime and their reminders an hour late (spring) or early (autumn). | The model's minutes follow local wall-clock time (`liveTOf`, `liveAt` in `simui/store.js`; `simui/share.js` uses them for moments answered on another phone). The suite builds the plan from pinned starts over the year end and both 2027 changes and checks bedtime keeps its local time (failed before: 22:30, 22:30, 23:30). |
| `payments` (after sign-in, the "not switched on" note), `road` (the end stop's plate) | A fixed 300 ms or 1.5 s pause before the check (the plate flips 450 ms after the Road draws). Not seen failing. | `until()` on each outcome. |


## Awkward moments (23 December 2026)

`npm run test:clock` (docs/ci.md, "Known timing flakes"; rule 8 above) at seven moments: midnight UTC on a Wednesday,
Sunday into Monday, 31 March into 1 April, midnight in London in summer (23:00 UTC on 30 June), both London clock
changes (28 March and 31 October 2027, 01:00 UTC) and the year end (2027 into 2028).

| What | Before | After |
|---|---|---|
| Database checks, each starting 2 s before each boundary (and 1 s after the week, month and year ends) | The old checks failed across midnight (`--root` on a copy of d11fb30, `--lead 0.15`: `directory_check.sql`, "each listing says what was checked and when"); at 31 March 23:59:58 UTC, `directory_check.sql` "due again in 12 months" (London's date against UTC's) | 10 of 10 runs, twice; at midnight with each check starting 0.15, 0.3 and 0.6 s before it: 3 of 3 once the launch check below was fixed |
| Database checks, every file in parallel, around ten boundaries (those above, and 23:00 UTC on 31 March, midnight on 28 February 2027 and 2 January 2028), with `ON_ERROR_ROLLBACK` so that a run lists every failure | | none failed |
| Browser suites smoke, structure, sim-ui, cy, de, pilot, pilot-trends, pilot-surveys, retention, launch-kit, admin, art2, each with the boundary in its middle | | 84 of 84 (12 suites at 7 moments); no suite depended on the wall clock |

Found and fixed (all in the checks, none in the app):

| Check | Cause | Fix |
|---|---|---|
| Database checks across midnight UTC (CI, 22 December) | A check seeded rows "today" and asked a function about "today" in another statement; across midnight they saw two days. The analytics hourly cap check could do the same across any hour (it fills the current hour's bucket, then sends a batch). | Each check file runs as one transaction (`psql -1` in `supabase/tests/run.sh`): `now()` is fixed for the whole check. |
| pilot (newest feedback), partners2 (newest code), meetups2 (waitlist position), referrals (a certificate issued before accepting), lifecycle (the latest queued email), launch_kit (Amy's second sign-up), admin, store, expert Q&A (oldest first) | With one `now()` per check, rows made by different statements share a time; the order then came from the table or a random id | The earlier row is set a millisecond back. |
| directory (re-verification in 12 months), expert Q&A (verified today, re-check in 12 months, "verified on" not in the future) | The functions count London's date; the checks used UTC's `current_date`, a day behind from 23:00 to 00:00 UTC all summer | The checks use `(now() at time zone 'Europe/London')::date`. |
| launch_kit, "the leaderboard shows codes only, never addresses" (once, at midnight) | It searched the whole overview for "amy" (case-insensitive), and a random 10-character invite code can hold AMY | The codes are left out of that search. |
| pilot (browser), "the text, the picture and the details never reach usage statistics" (not seen failing) | It looked for "07700", which a counted number in the events can hold by chance | It looks for "07700 900" and the name, as typed. |
| art2, stressed and asleep faces (not seen failing) | The same face as the relaxed-face flake, read while the live puppy's mood can drift | The puppy is settled before each. |
