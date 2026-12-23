# Database load test: does the database hold 10,000 people in 48 hours?

The marketing plan aims for 10,000+ new users in the first 48 hours after launch. This page records a load test of
the database at that scale on a local PostgreSQL, what was slow, what migrations 0050 and 0051 changed (answers
identical, proved below), what is still expected to be the bottleneck, and what the numbers suggest for the Supabase
plan.
It complements [launch-capacity.md](launch-capacity.md), which lists every configured limit (sign-ups an hour, events
an hour, email, the AI helper).

Test tooling and two migrations only: no feature flag, nothing in `www/`.

## Summary

- **Everything the app does per person is fast and stays fast at launch scale**: sign-up 1.6 ms, confirm 0.7 ms,
  progress save 0.4 ms and load 0.1 ms, household sync 0.3 to 1 ms, certificate check 0.2 ms (one call, inside the
  database). 16 clients at once sustained 1,111 calls a second of the launch-day mix (without `launch_status`) at
  14 ms average on 4 CPUs, and 4,500 progress saves a second.
- **Fixed in 0050** (answers identical): the daily retention run took **32 s** (each deleted email searched the whole
  email log, an unindexed foreign key) and now takes **0.8 s**; account deletion 32 ms to 3 ms; the Launch tab
  4.3 s to 0.34 s; the Pilot report 1.4 s to 0.23 s; the pilot snapshot 1.9 s to 0.43 s; Insights 7.7 s to 3.9 s
  (30 days) and 15.3 s to 6.8 s (a year); `launch_status` 541 ms to 176 ms (a setting only; 0049's function and its
  limit are unchanged).
- **Fixed in 0051** (answers identical; [below](#what-0051-changed)): the launch queue is kept in order in a table
  as sign-ups change, so `launch_status()` counts one person's place instead of working out the whole queue:
  **170 ms to 0.9 ms** at 42,600 confirmed people, and 16 clients asking at once got **1,320 answers a second
  instead of 21** (same machine, same hour). The public counter reads one row: **28 ms to 0.04 ms**. The
  usage-statistics hourly counter is spread over 16 rows, so ingests no longer queue behind one row: 16 clients
  sending only usage statistics, **43 ms to 12 ms** each (1,364 batches a second instead of 370), with the 20,000 an
  hour cap exactly as before. The price: a confirmation takes 1.2 ms instead of 0.6 ms (it brings the queue up to
  date).
- **Still the bottleneck**: nothing on the join page any more. The usage-statistics cap (20,000 events an hour),
  which a launch-day audience exceeds long before the database is busy, and Insights over a year (6.6 s, admins
  only; a daily rollup would not serve its heaviest counts, see below).
- **Plan size** (assumptions below; check against Supabase's current pages): with 0051 the estimated peak, the
  join page after an email to the whole waitlist included, needs **about 1 CPU**. A paid plan with **2 dedicated
  cores and at least 4 GB of memory** serves it with room to spare; 4 GB keeps a month of usage statistics in
  memory for Insights. The seeded year is 843 MB.

## How to run it

    su postgres -c "cd $PWD && npm run loadtest"     # or: PGHOST=localhost PGUSER=postgres npm run loadtest

`scripts/loadtest/run.mjs` needs `psql`, `pgbench` and a local PostgreSQL 15+ reachable as a superuser (as
`supabase/tests/run.sh` does), about 1 GB of free disk, and 15 to 25 minutes. It refuses a `PGHOST` that is not
local, creates a throwaway database (`--db`, default `loadtest_scratch`), and drops it at the end unless `--keep`.
It is not in CI (too slow); [ci.md](ci.md) lists it as a manual step. Options: `--scale 0.2 --repeat 0.3
--seconds 5` for a quick look, `--only launch_status,admin_insights_30d`, `--no-pgbench`, `--no-plans`, `--out DIR`.

What it does:

1. A fresh database with the Supabase shim, Supabase's default privileges and every migration before `--split`
   (default 0051; `--split 0050` measures both), the word filter and the answer key, exactly like
   `supabase/tests/run.sh`.
2. `seed.sql`: made-up data at launch scale (next section). Every address ends in `@example.test`; ids are derived
   from numbers so the benchmark can pick "a random account" without a lookup.
3. `bench.sql`: 42 calls a busy launch day makes, each with the role the app or Worker uses (`anon`,
   `authenticated` with a seeded account's JWT claims, `service_role`, `postgres` for scheduled jobs). Each call is
   timed 3 times to warm up, then 5 to 200 times (by cost) with a random account, key or household each time. Calls
   that write are rolled back after timing (a savepoint), so every repeat sees the same data.
4. Query plans with `EXPLAIN (ANALYZE, BUFFERS)` through `auto_explain`, nested statements included, one file per
   call (`plans-before/`, `plans-after/`); sequential scans of tables with 10,000+ rows are listed in the report.
5. `compare.sql`, in one transaction: capture the answers of the functions the migrations from `--split` rewrite or
   re-tune, apply them, capture again, and fail the run if any answer differs.
6. The same timings and plans after them, then pgbench mixes with 16 clients for 20 seconds each.
7. `report.md` and `results.json` in the output folder.

## The data (all assumptions, not forecasts)

The picture: about 36 hours into launch, after a year of beta use and two months of waitlist.

| What | How many |
| --- | --- |
| Accounts | 10,000 (70% made in the 48 hours since launch), with profiles, consents, email preferences |
| Progress saves | 9,000 (90% of accounts), about 5 KB of state each |
| Households | 2,000 of three people, one invite each (half used) |
| Live trials | 600 running (day 4 of 7, some moments due now), 800 ended; 98,000 moments, 75,000 actions |
| Push | 3,000 web push subscriptions |
| Tests and certificates | 4,000 attempts, 3,000 certificates; 1,500 bought passes, 300 household passes |
| Pilot | 12 groups, 2,000 members over 12 weeks, 6,000 feedback notes, entry and exit surveys, 12 weeks of snapshots |
| Waitlist | 50,000 sign-ups over 60 days (a third since launch), 4% repeat addresses, 85% confirmed, 30% referred, 40% with consented campaign tags |
| Email | 63,000 outbox rows, 125,000 email events (sent and delivered) |
| Referrals, meet-ups | 1,500 links and 1,200 referred people; 400 meet-ups in 60 areas |
| Usage statistics | 3.02 million events over a year (559 MB), 15,000 an hour in the last two days |
| Database | 794 MB (843 MB when seeded after 0050, whose indexes it then includes) |

The seed raises two limits so the benchmark can run (they would otherwise refuse it after a few calls): the waitlist's
`anon_hourly_limit` (default 300 an hour) and, in pgbench only, the usage-statistics hourly cap (`bench_reset()`, a
statement of its own before each batch, resets the current hour's count when it nears 20,000). Both are real launch
limits; see launch-capacity.md. The seed writes rows with triggers off, then calls `launch_queue_rebuild()` when 0051
is already in (with the default `--split` it is not, and 0051 fills its table itself).

## Where it ran

PostgreSQL 16.15 on a 4-CPU, 16 GB machine with the default settings (`shared_buffers` 128 MB, `work_mem` 4 MB,
`jit` on). Times are inside the database: no network, no PostgREST, no commit to disk (writes are rolled back). Real
calls through Supabase add the network and PostgREST's own time on top; the database share is what is measured.

## Results with 0051: one call at a time (milliseconds)

Before = migrations 0001 to 0050; after = with 0051. Same seeded data, `npm run loadtest` on 23 December 2026.
Calls 0051 does not touch are left out: they were within about 20% of the before column, which is noise between
runs (the machine is shared with other work; this run was on a quieter hour than the 0050 run below).

| Call | Area | p50 before | p95 before | p50 after | p95 after |
| --- | --- | ---: | ---: | ---: | ---: |
| `launch_join` (sign-up) | launch page | 1.54 | 1.80 | 1.48 | 1.79 |
| `launch_confirm` | launch page | 0.64 | 0.83 | **1.18** | 1.37 |
| `launch_status` (confirmed key) | launch page | 170 | 179 | **0.87** | 1.16 |
| `launch_status` (unconfirmed key) | launch page | 3.90 | 6.98 | **0.29** | 0.39 |
| `launch_public_count` | launch page | 28.0 | 29.3 | **0.04** | 0.06 |
| `analytics_ingest` (20 events) | app | 1.94 | 2.09 | 1.89 | 2.11 |
| `delete_my_account` | account | 2.90 | 5.66 | 2.64 | 5.05 |
| `admin_launch_overview` (Launch tab) | admin | 311 | 317 | **270** | 274 |
| `admin_insights`, a year | admin | 6,720 | 7,514 | 6,557 | 7,263 |

`launch_confirm` is slower: it now brings the queue up to date (the person's entry, their inviter's count). The
unconfirmed key got faster too: 0051 drops a `limit 1` from the key lookup that made the planner read the queue rows
one by one instead of using the key's index (the same row is found: a key belongs to one sign-up).

### Many clients at once, before and after 0051 (pgbench, 16 clients, 15 s, same machine within the same hour)

| Script alone | Before: calls a second | Average ms | After: calls a second | Average ms |
| --- | ---: | ---: | ---: | ---: |
| `launch_status`, a random confirmed key | 21 | 754 | **1,322** | 12 |
| `launch_public_count` | 108 | 148 | **51,556** | 0.3 |
| `analytics_ingest`, 20 events a batch | 370 | 43 | **1,364** | 12 |

After 0051, in `npm run loadtest`'s own pgbench run (16 clients, 20 s): the launch-day mix **3,303 calls a second at
4.8 ms** (`launch_status` 8.6 ms, the public count 1.7 ms, usage statistics 8.9 ms), the same without
`launch_status` 3,260, sign-ups only 839, progress saves only 6,301, `launch_status` only 1,148. No failed calls.
(The 0050 run's mix, below, was 455 with `launch_status` and 1,111 without, on a busier hour: compare within a run.)

## Results with 0050: one call at a time (milliseconds)

Before = migrations 0001 to 0049; after = with 0050. Same seeded data.

| Call | Area | p50 before | p95 before | p50 after | p95 after |
| --- | --- | ---: | ---: | ---: | ---: |
| `launch_join` (sign-up) | launch page | 1.59 | 3.06 | 1.58 | 2.30 |
| `launch_confirm` | launch page | 0.66 | 0.94 | 0.66 | 0.84 |
| `launch_status` (confirmed key) | launch page | 541 | 594 | **176** | 186 |
| `launch_status` (unconfirmed key) | launch page | 4.82 | 9.60 | 3.75 | 7.13 |
| `launch_public_count` | launch page | 43.2 | 58.1 | **28.8** | 38.4 |
| `verify_certificate` | public pages | 0.22 | 0.37 | 0.20 | 0.29 |
| `analytics_ingest` (20 events) | app | 2.14 | 5.24 | 2.02 | 3.80 |
| progress load | app | 0.10 | 0.16 | 0.08 | 0.12 |
| progress save (upsert, about 5 KB) | app | 0.40 | 0.58 | 0.36 | 0.47 |
| profile load | app | 0.10 | 0.17 | 0.09 | 0.13 |
| entitlements load | app | 0.08 | 0.13 | 0.07 | 0.13 |
| `household_pass_for_me` | app | 0.57 | 0.88 | 0.50 | 0.59 |
| `household_mine` | household sync | 0.37 | 0.53 | 0.27 | 0.39 |
| `create_household` | household sync | 0.20 | 0.32 | 0.16 | 0.23 |
| `accept_household_invite` | household sync | 0.27 | 0.47 | 0.27 | 0.41 |
| live trial load | household sync | 1.04 | 1.58 | 0.93 | 1.14 |
| live trial changes since | household sync | 0.31 | 0.56 | 0.26 | 0.38 |
| live trial action | household sync | 0.76 | 1.21 | 0.67 | 0.84 |
| `issue_certificate` | certificate | 0.24 | 0.42 | 0.23 | 0.33 |
| `start_test_attempt` | certificate | 0.32 | 0.42 | 0.28 | 0.42 |
| `queue_email` (welcome) | app | 0.34 | 0.60 | 0.26 | 0.37 |
| `referral_my_link` | app | 0.30 | 0.44 | 0.28 | 0.39 |
| `referral_accept` | app | 0.92 | 1.37 | 0.81 | 1.05 |
| `pilot_me` | pilot | 0.17 | 0.28 | 0.17 | 0.22 |
| `pilot_send_feedback` | pilot | 0.50 | 0.93 | 0.43 | 0.58 |
| `list_meetups` | app | 2.58 | 6.80 | 2.29 | 4.61 |
| `export_my_data` | account | 8.62 | 22.9 | 5.66 | 9.90 |
| `delete_my_account` | account | 31.7 | 40.0 | **3.10** | 5.69 |
| `email_claim_due` (every minute) | Workers | 18.4 | 32.1 | **8.81** | 12.2 |
| `live_push_due` (every minute) | Workers | 63.6 | 93.6 | 55.3 | 63.0 |
| `admin_insights`, 30 days | admin | 7,701 | 7,838 | **3,933** | 4,177 |
| `admin_insights`, a year | admin | 15,324 | 15,671 | **6,765** | 7,811 |
| `admin_pilot_report` | admin | 1,424 | 1,469 | **229** | 266 |
| `admin_take_pilot_snapshot` | admin | 1,878 | 2,058 | **430** | 453 |
| `admin_pilot_snapshots` | admin | 1,824 | 2,035 | **433** | 458 |
| `admin_pilot_surveys` | admin | 41.2 | 44.3 | 45.9 | 57.3 |
| `admin_pilot_feedback` | admin | 0.77 | 0.97 | 0.80 | 0.93 |
| `admin_launch_overview` (Launch tab) | admin | 4,326 | 4,353 | **337** | 390 |
| retention dry run (admin) | admin | 39.1 | 41.7 | **17.5** | 18.1 |
| `email_reminder_candidates` (daily) | daily jobs | 47.9 | 61.2 | 47.0 | 63.1 |
| `lifecycle_queue_due` (daily) | daily jobs | 0.07 | 0.13 | 0.05 | 0.06 |
| retention run, deleting (daily) | daily jobs | 32,181 | 34,390 | **790** | 839 |

p50 and p95 are over 5 to 200 timed calls each (3 for the deleting retention run), after 3 warm-up calls. Differences
under about 20% between the before and after columns of calls 0050 does not touch are noise between runs.

## Results with 0050: many clients at once (pgbench, 16 clients, 20 s, after 0050)

| Mix | Calls a second | Average ms | What dominates |
| --- | ---: | ---: | --- |
| Launch-day mix (progress saves and loads, usage statistics, sign-ups, queue lookups, the public count, household sync, passes, certificate checks) | 455 | 35 | `launch_status` 8.6 a second at 770 ms; the public count 179 ms |
| The same without `launch_status` | 1,111 | 14 | usage statistics 50 ms (all ingests update one hourly counter row, so they queue) |
| Sign-ups only | 759 | 21 | |
| Progress saves only | 4,503 | 3.6 | |
| `launch_status` only | 12.8 | 1,250 | CPU: every call works out the whole queue |

## What was slow, and what 0050 changed

Found from the plans (`plans-before/`); every change keeps every answer the same.

1. **Unindexed foreign keys** (`ON DELETE SET NULL` / `CASCADE`): every deleted row searched the whole referencing
   table. The daily retention run deleted 3,891 old outbox rows and spent almost all of its 32 s in the
   `email_events.send_id` check (one pass over 125,000 email events per deleted row); account deletion read all 98,000 live moments (`done_by`) and all 125,000 email events. 0050 adds
   indexes on `email_events.send_id`, `scheduled_sends.waitlist_id`, `certificates.attempt_id`,
   `live_moments.done_by`, `live_pings.user_id`, `live_swaps.from_user` and `to_user`, `household_invites.created_by`
   and `used_by`, `pilot_members.code`. Retention run 32 s to 0.8 s; account deletion 32 ms to 3 ms.
2. **The email Worker's every-minute claim** first looked for sends stuck in "sending" by reading the whole outbox
   (63,000 rows). A partial index on the rows being sent: 18 ms to 9 ms. Indexes on the outbox and email log dates
   halve the retention dry run.
3. **Just-in-time compilation.** PostgreSQL compiles a query to machine code when it expects it to be expensive. The
   queue and the pilot reports join on worked-out values the planner cannot count, so it expected millions of rows,
   compiled for 0.4 to 1.3 s, then ran the query in about 0.2 s. `jit = off` as a setting on `launch_status`,
   `launch_queue`, `pilot_report_counts`, `pilot_snapshot_current`, `admin_pilot_report`, `admin_pilot_snapshots`,
   `email_reminder_candidates`, `admin_launch_overview`, `admin_insights` and `analytics_segments_all`: the Pilot
   report 1.4 s to 0.23 s, the snapshot 1.9 s to 0.43 s, `launch_status` 541 ms to 176 ms. Whether Supabase's
   PostgreSQL has `jit` on is **to check** (`show jit;` in the SQL editor); if it is off, these settings change
   nothing there and the before numbers would have been lower too.
4. **The Launch tab** called `launch_queue()` (the whole queue) six times, and counted the 30 days of sign-ups and
   confirmations with 60 whole-waitlist counts. Now the queue once (a CTE) and one grouped count each: 4.3 s to
   0.34 s.
5. **Insights** grouped the period's events by install three times (species, place, language). One pass now
   (`analytics_segments_all()`, same grouping, same "_small" merge, same order), the simulator figures read only the
   events they count, and two indexes serve installs per day and day-1/day-7 return: 7.7 s to 3.9 s (30 days),
   15.3 s to 6.8 s (a year).
6. **The public counter** counted distinct addresses with a sort; a grouped count uses a hash: 43 ms to 29 ms.

Left as they were: 0049's `launch_status()` and `launch_queue()` bodies, volatility, grants and the limit of 30
calls a minute per sign-up (0050 only adds the `jit` setting to both; delete those two `alter function` lines if
the owner of 0049 prefers no change at all there, the other fixes do not depend on them); `admin_pilot_surveys()`
(41 to 46 ms, fine) and the retention tables' grants.

### Proof that the answers are the same

- On the launch-scale data, `npm run loadtest` captures 15 answers before and after 0050 in one transaction (so
  `now()` and the data cannot move) and stops if any differs: Insights for 30 days, 7 days, a year and an older
  period; the three segment tables for three periods, old functions against the new one; the Launch tab; the public
  count; 20 queue lookups; the Pilot report, the pilot snapshot and the snapshots page; the reminder candidates; the
  retention dry run. Last run: all 15 identical.
- `supabase/tests/launch_scale_check.sql` (in `run.sh`, so in CI) seeds the same data at 2% scale and compares 0050's
  functions with the replaced versions copied word for word (including a period with no events, under and just over
  5 confirmed addresses, and the leaderboard), checks who may call them, that the indexes and settings are there,
  and that `launch_status()` still answers 30 times a minute and refuses the 31st.
- The full `supabase/tests/run.sh` passes with 0050 (43 checks). One existing assertion changed: `insights_funnel_check.sql`
  compared `admin_insights()`'s settings exactly with an empty search path; it now allows 0050's `jit=off` beside it
  and nothing else.

## What 0051 changed

`supabase/migrations/0051_launch_queue.sql`; every answer stays the same and so does every rule: 0042's queue
(confirmed sign-ups only, each address once, join order minus bonus x min(friends, cap)), 0049's `launch_status()`
(volatile, 30 calls a minute per sign-up, `too_many_requests` after), the wording that a place promises no earlier
access (P131, P132), the hourly cap of 20,000 usage events.

1. **The queue in a table.** `launch_queue_places` holds one row per confirmed address: its queue entry (the sign-up
   0042 picks), the join time and the count of confirmed friends. Statement-level triggers on `waitlist` and
   `waitlist_queue` note the addresses a statement touches (a sign-up added confirmed, confirmed, unconfirmed,
   deleted, its address or join time changed; a confirmed sign-up's queue row or invite changed) and, at the end of
   the statement, work out only those addresses and their inviters again: a few index lookups, wherever in the queue
   the change is, so a confirmation costs about 0.5 ms more and other changes little. More than 500 addresses in one
   statement, or a TRUNCATE, rebuilds the table from 0042's queue instead (0.4 s at 42,600). Places themselves are not
   stored: `launch_queue_place()` counts one at read time, from the people who joined earlier (a sum over
   `launch_queue_hours`, entries per hour of joining, plus a count within the hour) and the at most bonus x cap
   people around (50 with the default rule) whose referrals moved them past, so a change of bonus or cap needs no
   work and is seen at once, as before. Writers wait for each other on one row (`launch_queue_totals`) for the length
   of that work, so two confirmations at once are applied one after the other.
2. **The public count** is kept in `launch_queue_totals` by the same step; a page view reads one row.
3. **The usage-statistics hourly counter** is up to 16 rows per hour (a shard number in the key); a batch takes the
   first row no other batch holds, so concurrent batches do not wait for each other, and the hour's count is their
   sum. Far from the cap that is all. Within 750 events of it (15 other batches of at most 50 events could be in
   flight, unseen) a batch waits for every batch in flight, taking the rows' locks in one order and holding none
   before (so no two batches wait for each other in a circle), and counts exactly, as one row did. So the cap
   refuses exactly the batches it refused before.
4. **Not done: a daily rollup for Insights.** Insights' heaviest parts are distinct installs per period and each
   install's species, place and language (its most frequent value): neither adds up across days, so a daily summary
   would not give the same answers, and `analytics_forget()` deletes an install's events, which a rollup would also
   have to follow. `work_mem` 64 MB instead of 4 MB made no difference (a year 7.6 s and 7.7 s). Next step if a
   year's view must be faster: a per-install, per-day summary table, as noted in point 4 below.

`launch_queue_places` is linked to sign-ups, so it is in the retention inventory as "goes with `public.waitlist`"
(on delete cascade), like `waitlist_queue`; the two count tables hold counts only. Nobody reads or writes the new
tables through the API. After restoring waitlist rows with triggers off (as `seed.sql` writes them), run
`select public.launch_queue_rebuild();`; `select public.launch_queue_verify();` compares the table with 0042's way of
working the queue out (every entry, a sample of places, the counts) and answers `"same": true`.

### Proof that the answers are the same (0051)

- `npm run loadtest` compares 17 answers before and after 0051 in one transaction, among them the whole queue
  (`launch_queue()`, 42,586 entries in order with their referrals), 108 `launch_status()` answers spread over the
  queue, the public count and the Launch tab. Last run: all 17 identical.
- `supabase/tests/launch_queue_check.sql` (in `run.sh`, so in CI) copies 0042's queue and 0049's `launch_status()`
  word for word and compares, after each of 420 random changes (sign-ups added, confirmed, unconfirmed and deleted,
  repeat addresses in other letter cases, join times set equal to make ties, addresses changed, invites set and
  cleared, queue rows deleted on their own, the bonus and cap changed, several rows in one statement, a change undone
  by a rolled-back savepoint): the whole queue, every entry's place counted one at a time, the counts and the public
  count; `launch_status()` for every key, with two bonus-and-cap settings; then a bulk rebuild, a TRUNCATE and the
  load test's own data at 2% (with `launch_confirm()` and `delete_my_account()` through their real paths). It also
  checks 0049's limit (30 answers, the 31st refused), who may read or call what, the retention inventory, and the
  usage-statistics cap at the boundary: 19,950 + 50 accepted, + 1 refused and not counted, the same with the count
  spread over several rows, a refused batch not counted, two and three batches in one transaction, and with two
  other connections: far from the cap a second batch does not wait for one in flight; near it, it waits, then counts
  the first in and is refused.
- The cap under load: 16 clients sending batches of 1 to 50 events as fast as they could, starting from 15,000,
  17,000 and 19,000 events in the hour: each run ended at exactly 20,000, equal to the start plus the accepted
  batches, with no failed calls. (A first version deadlocked near the cap; found by the load test's pgbench run and
  fixed before commit.)
- The full `supabase/tests/run.sh` passes with 0051. No existing check needed changing.

## What is still expected to be the bottleneck

1. **Usage statistics: the cap.** The ingest is cheap (2 ms for 20 events) and, since 0051, concurrent ingests no
   longer queue (12 ms each with 16 clients sending nothing else, was 43 ms). But the 20,000 events an hour cap is
   reached at launch traffic: the seed assumes 15,000 an hour over the last two days, and the assumptions in the next
   section would send far more (2,000 installs sending once a minute is 120,000 batches an hour). Past the cap events
   are dropped and the app is unaffected (launch-capacity.md); raising the cap is a decision there, and would make
   Insights slower in step (below).
2. **Insights: about 2.4 ms per 1,000 events in the period** (3.7 s for 1.6 million events in 30 days, 6.6 s for a
   year), mostly sorting every event of the period by install for the funnel and segment tables (183 MB sorted on
   disk with `work_mem` 4 MB). Admins only, a few times a day; but Supabase applies a statement timeout to API roles
   (about 8 s for signed-in users as we understand it; **to check**), which a year's view could reach on a smaller
   machine or with more events. Next step if needed: a per-install, per-day summary table (not a plain daily count:
   see "What 0051 changed", point 4).
3. **Confirmations wait for each other** on one row while the queue is brought up to date (about 1 ms each), so the
   database applies at most several hundred a second; each one is a person clicking a link in an email.
4. **The Launch tab** (admins) still reads the whole queue once: 270 ms.
5. **Sign-ups**: 839 a second with 16 clients (1.5 ms each alone): far beyond the waitlist's own limit of 300 an hour
   through the public key (`anon_hourly_limit`; launch-capacity.md).

Everything else a person does is under 3 ms, and the every-minute Worker queries are under 60 ms.

## What plan size the numbers suggest

Assumptions (not forecasts; replace them with the marketing plan's own numbers when there are some):

- 10,000 accounts in 48 hours, the busiest hour bringing 10% of them (1,000).
- At the busiest moment 2,000 people using the app at once, each saving progress every 30 seconds, sending
  usage statistics once a minute and making about one other call every 30 seconds: about 170 calls a second.
- The join page after an email to the waitlist: up to 50 page views a second for a few minutes, 20 of them from
  people who have joined (one `launch_status` each).
- The figures above, from 4 CPUs, scale roughly in proportion to dedicated CPU; shared CPU gives less.

| Load | Calls a second (assumed) | Database time from the measurements | CPUs busy |
| --- | ---: | --- | ---: |
| App traffic (saves, loads, sync, statistics) | 170 | the mix ran 1,111 to 3,300 a second on 4 CPUs | 0.2 to 0.6 |
| Public counter | 50 | 0.04 ms each (was 29 ms) | under 0.01 (was 1.5) |
| Queue lookups | 20 | about 1 ms each (was 176 ms) | about 0.02 (was 3.5) |
| Admins, Workers, daily jobs | a few | at most 7 s now and then | under 0.1 on average |

- **CPU**: with 0051 the whole estimated peak, the join page after an email to the whole waitlist included, is
  about 1 CPU at most; the join page no longer decides the size, and the email need not be sent in batches for the
  database's sake. 2 dedicated cores leave room for Insights and the daily jobs running at the same time.
- **Memory**: everything but the usage statistics is about 235 MB with indexes; a month of usage statistics read by
  Insights is about 280 MB of table pages. 4 GB or more keeps both in memory; 1 to 2 GB would read Insights from
  disk each time.
- **Disk**: 843 MB for this year of made-up data, three quarters of it usage statistics (purged by the retention
  schedule once it is switched on); compare with the plan's included database size (**to check**). 0051's tables
  add about 7 MB at 42,600 confirmed.
- **Connections**: the test used 16 at once; the app reaches the database through Supabase's API and pooler, so the
  connection count is not expected to limit this load (**to check** the plan's pooler limits).

So: a paid plan with a compute size of **2 dedicated cores and at least 4 GB of memory**. Before 0051 the advice was
4 cores if the join page was to answer an email to the whole waitlist without caching; that is no longer needed. The
names, sizes and prices of Supabase's plans and compute add-ons are **to check** on its pricing and compute pages;
this page gives the requirements only.

## Limits of this test

- One machine, local socket, no PostgREST, no RLS through the API (functions run as their owner, as in production,
  and table reads run with the `authenticated` role and the JWT claims set, so RLS policies are applied). The
  network and PostgREST time is not included.
- Made-up data with an assumed shape; real usage will differ (more or fewer events per install, larger households).
- Writes are rolled back, so commit and disk flush time are not measured (pgbench commits; its numbers include them).
- pgbench runs on the same machine as the database and takes some of its CPU.
