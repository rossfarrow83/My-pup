# Pilot trends: the weekly report, week by week

The weekly pilot report (`admin_pilot_report()`, the admin console's Pilot tab, `docs/pilot.md`) shows today's totals.
To see how each pilot group moved week by week over the pilot, someone had to download its CSV on the same day every
week (`docs/pilot-dryrun.md`). Now the database keeps one row of counts per pilot group per ISO week, and the Pilot tab
shows them as tables and charts.

Code: `supabase/migrations/0046_pilot_trends.sql`, `www/js/admin/pilot-trends.js` (the Trends section; fetched only when
the Pilot tab opens), `www/js/admin/pilot.js` (where it sits, and the report CSV's change against last week), chart
styles in `www/admin/pilot.css`. Tests: `supabase/tests/pilot_snapshots_check.sql` (end of `supabase/tests/run.sh`),
`tests/pilot-trends.js` (browser, stand-in snapshots; end of the `app3` job and of `tests/a11y.js`'s suites).

## Flag behaviour

Part of the pilot kit, behind the existing `pilot` flag; nothing changes for people using the app, so there is no new
flag. With `pilot` off the console has no Pilot tab, `pilot-trends.js` is never fetched and nothing is asked of the
database. The app never loads any of it. With `pilot` on but 0046 not run, the Pilot tab works as before and the
Trends section says which migration to run.

## What is saved

`pilot_report_snapshots`: one row per ISO week (its Monday, UTC) and pilot group, plus one row for all groups together.
Each row holds `counts`, whole numbers under fixed names only (a check constraint refuses anything else: no text, ids,
dates or names), with `taken_at` and `via` (`database` for pg_cron or the SQL editor, `service` for a Worker, `admin`
for the console). No accounts, no group names (read from `pilot_cohorts` when shown), no free text.

| Measure | Per group | All groups |
|---|---|---|
| `joined`, `with_progress`, `trial_started`, `trial_finished`, `lesson_any`, `lessons_all`, `test_passed`, `certificate`, `feedback`, `rated` | as the weekly report counts them | sums |
| `survey_entry`, `survey_exit`, `survey_both` | as 0043's report counts them | sums |
| `feedback_no_group` | | feedback from people not in a group |
| `installs_7_days` | | installs active in the last 7 days (as the report) |
| `return_cohort`, `return_d1_eligible`, `return_d1`, `return_d7_eligible`, `return_d7` | | day-1 and day-7 return exactly as the Insights tab counts them (0014 `admin_insights`), over installs that first opened the app since the first pilot group was made |

The per-group counts come from `pilot_report_counts()`, which is 0044's report with the admin check taken out, so the
schedule can read it; `admin_pilot_report_before_surveys()` now checks admin and returns it, so the weekly report is
unchanged. The usage statistics return figures are pilot-wide (they are never linked to accounts, so not per group).

**Idempotent.** Taking a snapshot again in the same ISO week replaces that week's rows (one row per week and group,
enforced by a unique constraint). The weekly job runs on Sunday at 21:47 UTC, the end of the ISO week, so each week's
row ends up holding that week's closing counts. With no pilot group, nothing is saved.

## Who can do what

- `take_pilot_snapshot()`: pg_cron, the SQL editor and the service role (a Worker's weekly cron). Not the public key
  or signed-in people.
- `admin_take_pilot_snapshot(reason)` (Take snapshot now), `admin_pilot_snapshots()` (the section) and
  `admin_pilot_snapshot_export(rows)` (the trends CSV, recorded): admins only; moderators are refused. Taking one and
  downloading are in the audit log; looking is not (counts only, like the report).
- The table has RLS on and no policies, and no grants to the public key, signed-in people or the service role.

## The console (Pilot tab, Trends, week by week)

- Per group and for all groups, a table: week, joined, started and finished the trial, passed the test, feedback,
  entry and exit surveys; each cell with its change from the row above ("+3", "−1": the sign carries it), and a
  **Now (not saved)** row with the counts now against last week (the latest earlier week saved).
- A line chart per group of the first four measures, and for all groups the day-1 and day-7 return (percent) and
  feedback received each week (bars). The charts follow the Insights tab's conventions: plain SVG in the page's colours
  (light and dark), a title and a description that reads out every value, a hover title on every point, a label at the
  end of each line, and each line has its own marker shape and dash pattern as well as its colour (legend above the
  chart). The table is always shown with the chart.
- **Take snapshot now** (with a reason) and **Download trends CSV** (week, group, measure, value; spreadsheet-safe).
- It says whether the weekly job is scheduled, and what to do if pg_cron is missing.
- Only dates reach the console (the day a snapshot was taken, never the time), and only counts: with groups of one or
  two households, less detail is safer. Survey counts are read inside the security-definer functions, never by the
  console from `pilot_survey_responses` itself.

**The weekly report's CSV** (Download CSV (counts only)) gains, once an earlier week is saved, a row
`vs_last_week,last_week,,<Monday>` and for each group and measure `last_week` (last week's count) and
`change_vs_last_week` (now minus last week). The weekly report is a download only (it is not emailed), so this is
where the comparison goes.

## Owner steps

1. Run `supabase/migrations/0046_pilot_trends.sql` (after 0045).
2. If pg_cron is installed, 0046 schedules `trialrun-pilot-snapshot` itself; check with
   `select jobname, schedule, command from cron.job;`. If pg_cron is switched on later:
   `select public.pilot_snapshot_schedule();`. Without pg_cron, either press Take snapshot now each week, or add
   `POST /rest/v1/rpc/take_pilot_snapshot` to a Worker's weekly cron with the service key.
3. When the pilot is over: `select cron.unschedule('trialrun-pilot-snapshot');` (the job saves nothing while there is
   no pilot group, but would keep saving while groups exist).
4. Have the lawyer answer P158 (how long to keep them: 24 months is an assumption) and P159 (small groups; the privacy
   notice).

## Retention

Item `pilot_snapshots` in `retention_settings`: 24 months from `taken_at`, flagged as an **assumption** (P158), deleted by
0045's nightly `run_retention` once deleting is switched on (D10); counted in its dry runs until then. The table's
`retention_inventory` row is `period`. Deleting a pilot group deletes its snapshots.

## Needs review

- P158 (the period) and P159 (small groups, whether the counts are personal data in practice, the privacy notice).
- Whether "Now" against last week is the comparison the pilot team wants in the weekly CSV, or the two latest saved
  weeks.
- The day-1 and day-7 window (installs first seen since the first pilot group was made) is a choice made here: the
  Insights tab itself uses the dates picked on it.
- If a later migration changes the weekly report's counts (0044's body), it must change `pilot_report_counts()` too,
  which now holds that body.
