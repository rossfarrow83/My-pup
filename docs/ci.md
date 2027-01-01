# CI: the Tests workflow, where its time goes and how it stays fast

`.github/workflows/tests.yml` ("Tests") runs on every push to `main`, every pull request and by hand. This page
says what it ran before December 2026's speed-up, where the time went, what changed, and how to keep it balanced.
Test tooling only: no feature flag, nothing in `www/`.

## Before: measured

The 20 latest green runs (12 to 22 December 2026), from GitHub's public API (`node scripts/ci-balance.mjs`). The
whole run, first job to last, took a median of **29:29** (28:24 to 36:03) over the 8 runs with the 16-job layout;
the 12 before that, with an 11-job layout, took about 46 minutes.

| Job | Median | Min | Max |
| --- | --- | --- | --- |
| App, pages and accounts (part 3 of 3) | 29:17 | 27:43 | 36:03 |
| Accessibility (part 3 of 6) | 17:11 | 13:00 | 18:48 |
| Accessibility (part 5 of 6) | 16:29 | 13:10 | 20:45 |
| Accessibility (part 4 of 6) | 16:07 | 12:53 | 19:10 |
| App, pages and accounts (part 2 of 3) | 15:23 | 14:25 | 21:03 |
| App, pages and accounts (part 1 of 3) | 9:43 | 8:16 | 11:46 |
| Accessibility (part 6 of 6) | 9:37 | 8:55 | 11:00 |
| Accessibility (part 2 of 6) | 8:33 | 7:17 | 10:34 |
| Accessibility (part 1 of 6) | 8:32 | 8:07 | 10:39 |
| Database rules | 1:51 | 1:23 | 2:42 |
| Integration | 1:43 | 1:29 | 4:04 |
| Each of the 5 Worker jobs | 0:16 | 0:10 | 0:23 |

### Where the time went

| Job | Set-up (checkout, Node, install) | Of which the install step (npm ci, Playwright, Chromium and its system packages) | Tests |
| --- | --- | --- | --- |
| App part 3 | 32 s | 23 s | 30:46 |
| App part 2 | 31 s | 24 s | 14:40 |
| App part 1 | 45 s | 35 s | 8:43 |
| Accessibility parts 1 to 6 | 30 to 38 s | 21 to 29 s | 7:57 to 16:40 |
| Database rules | 19 s (the PostgreSQL container) | - | 1:31 |
| Worker jobs | 8 to 14 s | - | 7 to 10 s |

- **Set-up was not the problem.** Each browser job spent about 30 s getting ready (npm ci about 3 s, the apt
  packages about 10 s, the Chromium download about 7 s). Over 12 browser jobs that is 6 minutes of runner time but
  only half a minute of waiting. It can spike (two runs had a 400 s install, a slow apt mirror), which caching would
  not have saved either.
- **One suite was the run.** `tests/all-flags.js` alone took a median of 17:38 (every flag on, 12 combinations of
  width, scheme and language), so app part 3 could never finish before about 18 minutes, and with its other suites
  took 29.
- **The parts were uneven.** App part 1 finished in 9:43 and part 3 in 29:17; accessibility parts 1, 2 and 6 in about
  9 minutes and parts 3 to 5 in about 16 (sections 1 to 7 in part 1; section 8's suites dealt out by turn, so `cy`
  at 8:49 and `de` and `notifications` at about 4:40 each landed wherever their turn fell).
- The heaviest suites (median seconds): app - all-flags 1,058, cy 210, notifications 196, smoke 95, targets 89,
  games2 85, sim-ui 81, demo 66, perf 66; accessibility (with the axe hook) - cy 529, de 282, notifications 281,
  games2 167, all-flags 149, ux2 127, demo 119. Sections 1 to 7 of the accessibility suite: 7:58.
- Every push ran all 16 jobs, a docs-only push included.
- `scripts/ci-test.sh` only runs `node tests/<suite>.js`; each suite starts its own small static server and browser
  in-process. There was no repeated `npm ci` or server start per suite to remove.

## After: what changed

| Job | What it runs | When |
| --- | --- | --- |
| Changed files (`changes`) | lists the files the push or pull request changed; `scripts/ci-paths.mjs` decides which jobs they can affect | always, about 20 s |
| Checks (`checks`) | generated files, content review, content lint, the single-file build, `tests/structure.js`, the CI tools' own tests | always, in parallel with `changes` (about 1.5 minutes) |
| App parts 1 to 6 (`app`, `app2`, `app4`, `app5`, `app6`, `app3`) | the app's browser suites and the unit tests, as before, balanced by measured time; all-flags in three parts (`ALLFLAGS_SHARD`); the simulation engine's speed test in its own step | when anything they run can read what changed |
| Accessibility parts 1 to 8 (`a11y`) | `tests/a11y.js`, section 8's suites shared by measured time | as the app parts |
| Integration | unchanged | as the app parts, or anything under `supabase/`, `worker/` or `tests/integration/` |
| Database rules | unchanged | anything under `supabase/` |
| Each Worker job | unchanged | that Worker's folder, `worker/shared/`, or an app file its code imports or reads |
| Tests summary (`summary`) | fails if any job that ran failed or was cancelled; skipped jobs count as passed | always, last |

A change to the test set-up itself (`tests.yml`, `scripts/ci-*.mjs`, `scripts/ci-test.sh`, `tests/ci-timings.json`,
`tests/lib/ci-shard.js`, `tests/lib/all-flags-plan.js`, the root `package.json` or lockfile), a manual run, the first
push of a branch or a diff GitHub cannot make runs everything.

### 1. Balanced by measured time

- `tests/lib/ci-shard.js` - one rule for every split: longest first, each to the least loaded part, deterministic, so
  every job works out its own share without talking to the others. A name with no measured time counts as the median.
- **Accessibility:** `tests/a11y.js` shares section 8's suites between the parts by `tests/ci-timings.json` (written
  by `node scripts/ci-balance.mjs --write`), part 1 counting sections 1 to 7 (7:58) as work it already has. A suite
  added to the end of `SUITES` is placed automatically (as a median suite until it has been timed). Eight parts:
  predicted about 10 minutes each, 9:48 to 10:25 depending on how many runs are averaged (was 8:32 to 17:11 with six). Each part prints the suites it runs.
- **All-flags:** `ALLFLAGS_SHARD=k/n` walks only part k of the 12 combinations, shared by their measured cost
  (`tests/lib/all-flags-plan.js`: the puppy course about 43 s, the rescue and kitten courses about 80 s more in
  English and at 390 px light, the US or Swiss German edition 15 s); part 1 also runs the checks without a browser,
  the notification ids and the load measurement. Three parts of about 6 minutes, in different app jobs. Together they
  cover exactly what one full run does (`tests/ci-tools.test.mjs` checks it); `node tests/all-flags.js` with no
  variable is unchanged.
- **App jobs:** six, predicted 8:02 to 9:49 each with set-up (`scripts/ci-balance.mjs`). Only four suites moved -
  cy and notifications out of `app2`, targets and widgets out of `app3` - into the new jobs `app4`, `app5` and
  `app6`, with one all-flags part each; everything else stayed in its job and order. That is on purpose: other
  branches append a step at the end of `app` or `app3`, and git (which lines a moved block up with the histogram
  diff) turns a big reshuffle of a job into a conflict at its end. The new jobs sit between `app2` and `app3`; the
  lint steps moved only to the `checks` job just above `app`, in the same order. A layout with the steps dealt out
  freely over five jobs was tried first and did conflict; this one rebases cleanly over a step appended at the end
  of `app` and of `app3` (checked with a scratch repository).

### 2. Skipping what a change cannot affect (`scripts/ci-paths.mjs`)

The app and accessibility jobs skip only when every changed file is one nothing they run can read: `docs/**` and
Markdown outside `www/` and `tests/`, workflows other than `tests.yml`, `supabase/tests/**`, `tests/integration/**`,
`worker/**` - and even then not when a file those jobs run (every `tests/` file their steps name in `tests.yml`,
globs included, the suites of `tests/a11y.js`, `tests/lib/`, and the scripts these run, directly or through
`npm run`) names that file in its code. That is read from the files themselves on every run, not kept by hand, so
today it keeps for example
`docs/analytics.md`, `docs/legal-review-list.md`, `docs/lesson-clips.md`, `docs/video.md`, `docs/ARCHITECTURE.md`,
`supabase/migrations/`, `deploy/`, `.github/workflows/pages.yml` and the Android and iOS files the store suites check.
**All of `worker/`** is kept too: `tests/pages.js` checks that the privacy page names every outside service the
Workers' code uses, so a Worker change runs the browser jobs as well as its own.

Each Worker job follows its code's relative paths (imports, `path.join(__dirname, "..", ...)`) through to the app
files it uses: ask - `www/js/app/features/qa/screen.js`; payments - `www/content/en/prices.json`; insurer -
`www/content/en/strings-insurer.json`; push - `www/brand.json` and the live schedules; email - all of `www/` (its
templates are built from `www/content/*/emails` and `www/brand.json`); all of them `worker/shared/`.

What runs, by example (from `tests/ci-paths.test.mjs`):

| Changed | Runs |
| --- | --- |
| `docs/art2.md`, `README.md`, `docs/content-glossary.md` (read only by the content lint, in checks), a business note in `docs/` | changes, checks, summary (about 2 minutes) |
| `docs/analytics.md` or `docs/legal-review-list.md` | everything but the database and Worker jobs |
| `supabase/tests/*_check.sql` only | checks, database, integration, and today the browser jobs too (`tests/golive.test.mjs`, a unit test in an app job, copies all of `supabase/`) |
| `supabase/migrations/*.sql` | browser jobs, database, integration |
| `worker/ask/src/*` | browser jobs (tests/pages.js), integration, the ask Worker |
| `www/brand.json` | browser jobs, integration, the email and push Workers |
| anything in `www/js/`, `tests/`, `scripts/` | browser jobs and integration (plus any Worker that imports it) |

### 3. Steadier

- **One retry, infrastructure errors only** (`scripts/ci-test.sh`): when a browser suite fails, printed
  `EADDRINUSE`, "Target page, context or browser has been closed" or "detached", and printed no assertion failure (no
  `FAIL` line, no `AssertionError`), it runs once more after 5 s. It is posted as a `::warning` annotation and in the
  job summary, so a suite that keeps needing it stays visible. A second failure fails the step. The accessibility
  job sets `CI_TEST_RETRY=0`: `tests/a11y.js` already runs each of its suites up to three times (an older rule that
  also retries timing failures under the axe scans; not changed here).
- **The simulation speed test** (`tests/sim/performance.test.mjs`) failed under load: `node --test` ran it beside the
  200-seed property tests, and the median week went from about 57 ms alone to 100 ms (CI) and 170 ms (a busy
  machine) against a 150 ms limit. Now each timed week runs straight after a fixed baseline workload; the limits
  scale with how slow the baseline ran (never below the spec numbers, at most 4 times them), and the engine is also
  checked as a ratio to the baseline (a week costs 2 to 4 baselines idle or loaded; the limit is 8), which load
  does not move, so a real slowdown still fails. Locally with 8 busy processes on 4 cores: the old test failed
  (171.8 ms), the new one passed (load factor 4, ratio 3.1). CI also runs it in its own step, after the others.
- **Pull requests** cancel their previous run when a new commit is pushed (`concurrency`); pushes to `main` never do,
  so every commit on `main` is tested.

### 4. Caching

Nothing was cached before. `actions/setup-node` (already pinned in the repository) now caches `~/.npm` with
`cache: npm`, keyed on the lockfile (the root one, `tests/integration`'s and each Worker's). Chromium and its system
packages are not cached: that needs `actions/cache`, which the repository does not use and which this change does not
add (no new actions); the download is about 7 s and the packages about 10 s.

## Expected time (an estimate until GitHub runs it)

- **Full run:** about **11 to 13 minutes**, from 29:29. The changes job (about 20 s with its queue) comes first; then
  the slowest of the 14 browser jobs. Their predicted medians are 8:02 to 9:49 (app) and about 10:00 to 10:25
  (accessibility), set-up included, but the slowest of 14 jobs is usually above its median: the old jobs varied by 2
  to 7 minutes between runs, and the predictions for the all-flags parts and the split simulation steps have no
  history of their own yet. The summary adds a few seconds. Peak concurrency is 22 jobs (checks, 6 app, 8
  accessibility, integration, database, 5 Workers) against GitHub's 20 for public repositories on the free plan; only
  a run that touches the Workers and `supabase/` reaches it, and the Worker jobs take 20 s, so the last ones wait
  about that long.
- **Docs only:** about **2 minutes** (changes and checks).
- Runner minutes go up slightly (about 8 more set-ups per full run for the extra jobs), down a lot on every push
  that skips the browser jobs. The repository is public, so minutes are not billed.

## Keeping it balanced: `scripts/ci-balance.mjs`

```sh
node scripts/ci-balance.mjs                    # last 20 green runs: job and step tables, the proposal for the app jobs and accessibility parts
node scripts/ci-balance.mjs --write            # also refresh tests/ci-timings.json (the accessibility weights)
node scripts/ci-balance.mjs --a11y 9 --app-jobs 6   # what more parts would give
node scripts/ci-balance.mjs --markdown         # the tables for this page
node scripts/ci-balance.mjs --cache /tmp/ci    # keep the API answers, re-run offline
```

It reads job and step times from the public API (no sign-in; set `GITHUB_TOKEN` for more requests an hour) and
per-suite accessibility times from the logs of the last 5 runs. For the app jobs it moves single steps from the
slowest job while that helps, or, when that gets stuck well above an even split, shares them out longest first,
keeping each step in its own job where that costs under 45 s; the last step of each job never moves (`--no-pin` to
allow it). It prints the steps to move; move them in `tests.yml` by hand, as few as will do, into a job between
`app2` and `app3` where you can (see "App jobs" above: big reshuffles make other branches' appended steps
conflict). A new app suite can go at the end of any app
job; run the script after a few green runs and move it if a job has grown. A new accessibility suite needs only its
name at the end of `SUITES`; refresh the weights with `--write` now and then.

## Branch protection

There are no required checks today. If that changes, require only **Tests summary**: it always reports, and a job
skipped because nothing it tests changed counts as passed. Requiring the individual jobs would block docs-only pull
requests, whose browser jobs report as skipped.

## Known timing flakes

- **Database checks across midnight UTC (fixed 23 December 2026).** On 22 December the database job ran from
  23:59:02 to 00:00:00 UTC and failed (psql exit 3). Several checks seed data "today" and then ask a function about
  "today" (day counts, dates, ISO weeks; the analytics hourly cap the same across any hour), and a check that ran
  across midnight saw two different days. Reproduced with the awkward-moment run below on the old checks (`--root`
  on a copy of d11fb30, `--only midnight --lead 0.15`: `directory_check.sql`, "each listing says what was checked
  and when"). Fixed in `supabase/tests/run.sh`: each check file now runs as **one transaction** (`psql -1`), so
  `now()`, `current_date` and the like are the same from a check's first statement to its last, as they are within
  one call of a function; blocks inside a check use savepoints, not begin/commit. Checks that had relied on time
  passing between statements (newest or oldest first, a waitlist's order, "a certificate issued before accepting")
  now set the earlier row's time a millisecond back. Three more problems in the checks turned up at the awkward
  moments: the directory's re-verification date and the expert Q&A dates are counted on London's date and the checks
  compared them with UTC's `current_date` (wrong from 23:00 to 00:00 UTC all summer); and the Launch tab check
  searched the overview for "amy", which a random invite code can contain. All fixed in the checks; no app or
  migration changes. Details in docs/testing.md, "Awkward moments".
- **Awkward-moment runs** (manual, Linux, not in CI): `npm run test:clock` (`scripts/test-clock.mjs`) runs the
  database checks and the main browser suites (smoke, structure, sim-ui, cy, de, pilot, pilot-trends, pilot-surveys,
  retention, launch-kit, admin, art2) with the wall clock moved to moments that break date logic: midnight UTC,
  Sunday into Monday (the end of an ISO week), 31 March into 1 April (a month end, with London already in April),
  midnight in London in summer (23:00 UTC), both Europe/London clock changes (01:00 UTC on the last Sundays of March
  and October) and the year end. A small preloaded clock (`tests/lib/fake-clock.c`, built with the C compiler on each
  run) moves the clock of a throwaway PostgreSQL server (every check starts 2 s before the boundary, and the week,
  month and year ends also 1 s after it) and of each browser suite's Node, static server and Chromium (each suite
  starts so that the boundary falls in its middle: half its last run before it, 30 s the first time).

      npm run test:clock                    # both, about 17 minutes for the database and 11 a moment for the browser
      npm run test:clock -- db              # the database checks only
      npm run test:clock -- app sim-ui cy   # some browser suites only
      npm run test:clock -- db --only week-end,year-end --lead 0.15,0.6

  `--at <iso time>` runs at a moment of your own and `--root <folder>` runs another copy's database checks (to see a
  fixed flake come back); `node scripts/test-clock.mjs --help` lists the rest. Run as root, it starts the database
  server as the postgres user. On 23 December 2026: database 10 of 10 runs, browser 84 of 84.
- **Puppy art, relaxed face** (`tests/art2.js`, fixed). The live puppy could get overexcited mid-check (wide eyes,
  raised brows). The check now settles the simulation's arousal, stress and sleep pressure before re-setting the pose;
  the stressed and asleep faces are settled first too.
- **Welsh test, generated codes** (`tests/cy.js`, fixed). A household code such as TR-YSDI-47IT was counted as
  untranslated English; generated codes are now left out. The same kind of chance match was found in the Launch tab
  database check (above) and the pilot test's "07700" search (now the number as typed).

## Flaky checks (review of 31 December 2026)

What made the GitHub checks red when the code was not at fault, from the public API without signing in (job logs
need a token, so the evidence is each failed job's step and its check-run annotations, which hold the FAIL lines that
`scripts/ci-test.sh` posts):

```sh
curl -s https://api.github.com/repos/<owner>/<repo>/actions/workflows/tests.yml/runs?per_page=60   # and ios.yml
curl -s https://api.github.com/repos/<owner>/<repo>/actions/runs/<run>/jobs                       # failed jobs and steps
curl -s https://api.github.com/repos/<owner>/<repo>/check-runs/<job>/annotations                  # FAIL lines, GitHub's own messages
```

### The tally

**Tests**, the last 60 runs (19 to 31 December): 38 passed, 2 still running, 20 red (19 failed, 1 cancelled). Of the
20, 10 were the code (a check not updated with a change, fixed by the next commit: missing stand-in answers for the
pilot snapshots, a missing Welsh file, a flag's shipped state, the monthly pricing change, stale generated email
templates, the rebrand tool, the privacy page's tables, the demo tour once the first run changed), 8 were flaky (some
with two flaky checks), 1 was the runner (the install step) and 1 cannot be read (an accessibility part that printed
no FAIL line; `tests/a11y.js` now prefixes its axe results with FAIL so they become annotations):

| Check | Times | Cause | Now |
| --- | --- | --- | --- |
| Speed budget, everything on (`tests/perf.js`) | 1 | ready 7,565 of 7,500 ms, loaded 12,024 of 12,000: a slow host, and almost no headroom left (below) | second batch of loads, headroom warning |
| Life events, "work day handled well" (`tests/life-events.js`) | 1 | not a race: an app bug, on about 1 random seed in 40 (below) | fixed in the app, unit test |
| Accessibility, target-size on `#sim-pup` | 1 | the walking puppy over room things | already a documented exception; the hook now also waits for moving targets (below) |
| Accessibility, puppy art "relaxed: neutral brows" (`tests/art2.js` under the hook) | 2 | the live puppy in a wide-eyed mood (see "Known timing flakes") | not reproduced here; open |
| Database, psql exit 3 | 1 | across midnight UTC | fixed 23 December (above) |
| Welsh, a generated code counted as English | 1 | random code | fixed 23 December (above) |
| Robustness, paused card under the action bar | 1 | layout not settled | fixed the next commit (2ef4a2d) |
| sim-ui and smoke, a 30 s wait timed out | 1 each | no log readable without a token | open; not seen again |
| Checks, the install step | 1 | apt/Chromium download over the 20-minute job limit (a pull request) | infrastructure |

**iOS build**, the last 60 runs: 35 passed, 1 running, 24 red. **20 never ran a step**: the job waited about 15
minutes for a macOS runner and GitHub cancelled it ("The job was not acquired by Runner of type hosted even after
multiple attempts"; "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue
times"; all 20 carry that annotation). The other 4 were real: Dependabot's Capacitor major-version pull request,
which does not build.

### What changed

- **Speed test, everything on** (`tests/perf.js`, `tests/lib/perf-load.js`). Measured on the dev container: the loads
  are bound by Slow 4G and vary by about 1% on a quiet machine (26 loads: Road 7,209 to 7,423 ms, median 7,288); the
  CPU throttling rate moves them little (3x 7.14 s, 4x 7.29 s, 5x 7.39 s); there is no warm-cache effect (the first
  load is not slower: a set-up load before them fills the server's gzip copies). A busy host moves one load by 400 ms
  or more (four busy processes on four CPUs: 7,704 against 7,307), so two slow loads in three tip the median. Now a
  time over the budget takes `PERF_RUNS` (3) more loads and is judged on the median of all six, with both medians
  printed and a `::warning`. A real slowdown is over in every load and still fails (with the budget lowered to 7,000
  ms: six loads, failed); bytes and files are never retried; the shipped-flags phone budget has no second batch and
  is unchanged. Under sustained load (four busy processes all through) it still fails, at 7,556 ms: the second batch
  helps with a spike, not with a host that is slow all along.
  The bigger finding is the headroom: with everything on, the Road is now 7.3 s of 7.5 s, everything 11.6 of 12 s,
  JavaScript 1,268 of 1,300 KB and 141 of 145 files (the budget was set at 5.9 s and 1,178 KB in 131). That is the
  features added since, not noise. Every run now prints a `::warning` when a number is within 3% of its budget. The
  budget is not raised here: loading less before the Road with every flag on, or re-measuring the budget on purpose,
  is a decision for the app. (Calibrating the CPU throttling to each runner's speed, as Lighthouse's benchmark index
  does, would take out the rest of the runner-to-runner spread; not done, since it would also move the shipped budget.)
  **Headroom won back (31 December 2026), budgets unchanged** (`tests/perf.js` header, median of three on the dev
  container, before and after): with everything on the Road 7,199 to 6,459 ms, everything 11,508 to 10,778 ms,
  JavaScript 1,299,516 to 1,246,021 bytes in 141 to 140 files. The life events' wording was fetched only after every
  module had run, a round trip of about 570 ms at the end; it now comes with its module (`scripts/lazy-files.mjs`).
  With the shipped flags the phone's JavaScript before the Road went from 510,601 to 459,624 bytes of the 512,000
  (52 KB of headroom, from 1.4 KB): the longest comments of the modules loaded before the Road moved to
  `docs/code-notes.md`, since comments ship to the browser.
  **The course's screens after the Road with every flag on (January 2027), budgets unchanged**: 11 flag-gated modules
  wanted before the Road imported a screen module, so with their flags on all the screens loaded before it; they now
  reach them through `features/screens-ext.js` (`docs/code-notes.md`, "The course's screens"). Everything on, median of
  three: the Road 6,422 to 5,996 ms, JavaScript 1,246,021 to 1,054,100 bytes in 140 to 116 files, everything loaded
  10,736 to 10,864 ms (the screens now come after the Road); the shipped numbers did not move. `tests/perf.js` now also
  checks that none of the screens is fetched before the Road with everything on.
  **The kitten and rescue courses' screens after the Road too (January 2027), no budget changed**: their screens
  (`cats/room.js`, `trial.js`, `cert.js`, `reminders.js`; `rescue/trial.js`) import the puppy's, so each of their page
  loads brought all the screens in before the Road; they are now `{ screen: true }` lines wanted only on their course's
  page load (`docs/code-notes.md`, "The course's screens"). Median of six, before and after in alternation: the kitten
  with `cats` on, the Road 5,489 to 4,243 ms and JavaScript 813,223 to 495,997 bytes in 95 to 60 files; the rescue dog
  with `rescue` on, 5,311 to 4,643 ms and 710,075 to 498,787 bytes in 90 to 59 files; everything on, the kitten 7,599 to
  6,737 ms and 1,315,486 to 1,042,617 bytes in 145 to 115 files, the rescue dog 7,387 to 6,829 ms and 1,261,968 to
  1,061,579 bytes in 142 to 115 files. These page loads had no budget; `tests/perf.js` now measures all four against
  `COURSE_BUDGET` and `COURSE_ALL_BUDGET` (`tests/lib/perf-load.js`) and checks that no screen is fetched before the Road.
- **Life events, "work day handled well".** Waiting for the verdict (ec5a13f) could not help: the report is drawn in
  one go. The practice room (`features/simui/scenarios.js`) started a new carer routine at every card, while the
  careful carer it is compared with keeps one, so a player who chose the best answer every time was told a careful
  owner would have done better on about 1 seed in 40 (work day and family party; the room's seed is random). Fixed in
  the app (one routine per run, as the weekend challenge already had); `tests/sim/life-events.test.mjs` plays each
  life event card by card for 160 seeds and checks the best answers always match the carer. `tests/life-events.js`:
  40 of 40 runs pass, 38 of 40 on the old code.
- **Accessibility hook** (`tests/lib/a11y-hook.js`). Before axe looks, it already waited for a smooth scroll to end;
  it now also waits until nothing that can be tapped has moved for 150 ms and no one-off animation that ends within
  the wait is playing (a card sliding or fading in, a button's bounce), at most 1.5 s, timed from Node so a stopped
  page clock cannot hang it. Caught half way, target-size measures a target where it never rests and color-contrast a
  colour half faded. Endless decorative loops and longer animations are left (the motion checks cover them) and so is
  the simulation's puppy, which walks as long as the day runs (its documented exception stays). Reduced-motion
  emulation was not used: it would hide some feedback (`.fx` is not drawn with reduced motion) and change the
  simulation, so axe would no longer check the screen most people see. On the Welsh suite, 97 of its 445 scans started
  with something moving or a short animation playing and 18 did not settle within 1.5 s (mostly the Road after a tab
  change), which the cap bounds; the suite under the hook took 623 s against 549 s before (about an eighth longer), 0
  violations either way.
- **iOS build** (`.github/workflows/ios.yml`, `scripts/ci-ios-queue.sh`). One run per branch or pull request at a
  time (a newer push replaces a run still waiting for a Mac; on a pull request also one already building), the job
  limit 20 minutes (the build takes 2 to 5; waiting for a Mac does not count), and a **Mac queue check** job on
  Ubuntu that runs only when the build job alone was cancelled. It reads the job and its annotation from the API:
  when GitHub's queue gave up, it says so (a warning and the job summary: nothing built, nothing failed) and starts
  the workflow once more for the same branch (`workflow_dispatch` with `queue_retry=1`, which never starts another;
  not for forks, and Dependabot's read-only token cannot, which it reports). Cancelled while waiting or after it
  started (a timeout) is reported as that, with no new run. The run that GitHub's queue cancelled still shows red;
  the new run beside it is the one to look at.

### Repeat runs (dev container, one suite at a time)

| Suite | Runs | Result |
| --- | --- | --- |
| `tests/perf.js` | 6 (and one with the budget lowered to 7,000 ms, one with four busy processes) | 6 passed, no second batch needed; everything-on medians 7,255 to 7,358 ms; shipped 3,995 to 4,117 ms of 5,300. Lowered budget and busy host: second batch taken, still failed (as they should) |
| `tests/life-events.js` | 45 | 45 passed (38 of 40 on the old code) |
| `tests/sim/life-events.test.mjs` (with the other simulation unit tests) | 1 | 109 of 109 |
| `tests/life-events.js` under the accessibility hook | 5 | 5 passed, 0 violations |
| `tests/art2.js` under the accessibility hook | 5 | 5 passed, 0 violations (the open "relaxed" flake did not show) |
| `tests/cy.js` under the accessibility hook | 1 (and 1 on the old hook) | passed, 0 violations, 623 s (549 s on the old hook) |
| iOS queue check (`scripts/ci-ios-queue.sh`, a stand-in `gh` reading the public API) | 3 past runs | queue give-up: one new run, none on the retry; a job that ran: reported as cancelled after starting |

Also run once after the changes, all passed: structure, smoke, sim-scenarios, life-events2, seasons, sim-ui, de, cy,
pages, the simulation unit tests (109) and the CI tools' tests (22). `.github/workflows/ios.yml` parses as YAML.

### Open

- The everything-on headroom (above): it will fail for real as soon as one more module loads before the Road.
- `tests/art2.js` "relaxed: neutral brows" under the hook (twice in 60 runs, both after the 23 December fix) and the
  single sim-ui and smoke timeouts: no readable log; look at the job log (it needs signing in) the next time.
- `release.yml` also runs on `macos-latest` and has no queue check (it is run by hand, so a re-run is the remedy).

### 1 January 2027

Job logs can be read with `gh run view <run id> -R rossfarrow83/My-pup --log-failed` (gh is signed in here).

- **Accessibility, `art2` under the hook: target-size on the game's room buttons, paused, dark, 320 px.** The hook
  checks each screen at 320 and 1280 px in light and then dark; dark 320 comes straight after light 1280, and axe ran
  the moment the width changed, before the app had answered the resize (the bar and the rooms redrawn for the width).
  The hook now checks both schemes at 320 px first, then both at 1280, so 320 never comes straight after 1280. (A
  settle wait after each width change, tried first, made the scans slow enough to time out suites' own waits on
  GitHub: parts 2 and 4 of the accessibility job.)
- **Integration, the launch by hand:** the rehearsal's scratch copy for `connect:supabase` was inside the checkout,
  so on `main` (as on GitHub) git found the branch and the branch rule refused, correctly. The copy is now made in
  the system's temporary folder. Locally it had run on a feature branch, which the rule allows.
  On the next run the by-hand step could not start its database: the provisioned step's stack had not given back port
  55322 ("address already in use", twice). `run.sh` now stops and removes what an earlier run left and waits (up to
  a minute) for its ports before starting. Both steps back to back pass here.
- **Accessibility part 6, the demo tour's pilot trends at 390 px:** the hook put back the app's own scroll after its
  checks ran while the tour's step was still loading, and the step scrolls the page (the admin scrolls as a whole)
  once its data is in: the widths moved the page under it, leaving the trends under the demo's banner. The hook now
  waits while the tour marks the page busy (`data-demo-busy`, at most 20 s), and then puts the page's own scroll back
  after its checks, as it already did for the app's (the widths move it: clamped, or by the browser's scroll
  anchoring). Either alone failed every time here: putting the scroll back undid the step's own scroll, and waiting
  alone left the page where the widths had moved it.
- **Demo, "bigtext" at 390 px** (the game's clock runs on, so the bar can be a moment's or a walk's with no More to
  fold): the check now wants the bar folded wherever it has a More.
- **Store screenshots, German Android phone, the game "mid-day":** once on GitHub the puppy counted as off screen
  with the bar on screen (3 of 3 passes here). The puppy's whole box was measured; a pose reaching above the room's
  top edge is clipped by the room, so it now counts by the part the room shows, and the message gives the puppy's,
  room's and bar's positions if it fails again.

## Manual step: the database load test (not in CI)

`npm run loadtest` (`scripts/loadtest/`, docs/loadtest.md) builds a throwaway local database with every migration,
seeds made-up data at launch scale (50,000 sign-ups, 10,000 accounts, 3 million usage events), times about 40 calls
before and after the newest migration, compares the rewritten functions' answers, and runs pgbench with 16 clients.
It takes 15 to 25 minutes and about 1 GB of disk, so it is not a CI job. Run it by hand, on a machine with a local
PostgreSQL 15+ and pgbench, before a launch or after a migration that touches the waitlist, Insights, the pilot
report, retention or the email queue:

    su postgres -c "cd $PWD && npm run loadtest"        # or PGHOST=localhost PGUSER=postgres npm run loadtest

It refuses any PGHOST that is not local. The report (`report.md`, `results.json`, the query plans) is written to a
new temp folder named at the end; compare its timings with the tables in docs/loadtest.md. The CI database job does
run `supabase/tests/launch_scale_check.sql` and `launch_queue_check.sql`, which seed the same data at 2% scale and
check the same answers, so
`scripts/ci-paths.mjs` runs the database job for changes under `scripts/loadtest/` too.

## Left to check or decide

- The times above are predictions from past runs; check the first few runs of the new layout and re-run
  `scripts/ci-balance.mjs` (the all-flags parts have no history yet: their time is the measured share of the whole).
- `worker/reports` has tests but no job in `tests.yml` (it had none before either).
- `tests/a11y.js` still retries any failure of a suite under the axe hook up to three times (it predates this page).
- `scripts/ci-paths.mjs` reads paths the suites name in code; a suite that builds a path in an unusual way (from a
  variable holding a whole folder name) could be missed. Run everything by hand (workflow_dispatch) when in doubt.
