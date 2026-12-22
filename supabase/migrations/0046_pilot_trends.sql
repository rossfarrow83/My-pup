-- 0046: week-by-week trends for the closed pilot (docs/pilot-trends.md; legal-review list P158 and P159).
-- Run after 0001 to 0045 (it needs 0018's pilot tables, 0043's survey table and report wrapper, 0044's report and
-- 0045's retention inventory). Checked by supabase/tests/pilot_snapshots_check.sql.
--
-- Why: the weekly pilot report (admin_pilot_report(), the admin console's Pilot tab) shows today's totals only, so
-- seeing how a group moved week by week over the pilot meant downloading the CSV on the same day every week
-- (docs/pilot-dryrun.md). Now the database keeps one row of counts per pilot group per ISO week.
--
-- What this creates
--   pilot_report_counts()        the weekly report's counts (0044's admin_pilot_report_before_surveys, the same body)
--                                without the admin check, so the schedule can read them. Nobody but the database owner
--                                can call it; admin_pilot_report_before_surveys() now checks admin and returns it, so
--                                admin_pilot_report() (0043's wrapper) answers exactly as before.
--   pilot_snapshot_measures()    the names of the counts a snapshot may hold; pilot_snapshot_counts_ok(counts) checks a
--                                snapshot holds nothing else (whole numbers, those names: no text, no ids, no dates).
--   pilot_report_snapshots       one row per ISO week (Monday, UTC) and pilot group, plus one row (cohort_id null) for all
--                                groups together with the pilot-wide usage statistics (day-1 and day-7 return). Counts
--                                only. Taking a snapshot again in the same week replaces that week's rows (idempotent).
--   pilot_snapshot_current()     the same counts, worked out now (not saved).
--   take_pilot_snapshot()        saves this week's rows. For the schedule (pg_cron), the SQL editor and the service role
--                                (a Worker's weekly cron). Does nothing while there is no pilot group.
--   admin_take_pilot_snapshot(reason)   the console's "Take snapshot now": admins only, with a reason, in the audit log.
--   admin_pilot_snapshots()      the console's Trends section: every snapshot, the counts now (for "this week against last
--                                week") and whether the weekly job is scheduled. Admins only.
--   admin_pilot_snapshot_export(rows)   records a download of the trends CSV (made in the browser) in the audit log.
--   pilot_snapshot_schedule()    if pg_cron is installed: the job trialrun-pilot-snapshot, Sundays at 21:47 UTC (the end of
--                                the ISO week), `select public.take_pilot_snapshot();`. Without pg_cron nothing is scheduled.
--   retention                    the item pilot_snapshots: 24 months from when the row was taken (an ASSUMPTION, P158), run
--                                by 0045's nightly job like every other item (deleting waits for the switch, decision D10);
--                                and the table's row in retention_inventory.
--
-- Row-level security: the table has RLS on and no policies; nobody reads or writes it through the API. The console reads
-- it through admin_pilot_snapshots().


-- ---------------------------------------------------------------------------------------------------
-- 1. The report's counts without the admin check (0044's body, unchanged apart from that)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.pilot_report_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  with mem as (
    select m.cohort_id, m.user_id, m.joined_at, p.state,
           p.user_id is not null as synced,
           coalesce(p.state #>> '{trial,status}' in ('running', 'done'), false)
             or coalesce(p.state #>> '{road,trialDone}' = 'true', false)
             or coalesce(p.state #>> '{sim,phase}' not in ('idle'), false)
             or coalesce(p.state #>> '{cat,trial,status}' in ('running', 'done'), false)
             or coalesce(p.state #>> '{cat,ksim,phase}' not in ('idle'), false) as trial_started,
           coalesce(p.state #>> '{road,trialDone}' = 'true', false) or coalesce(p.state #>> '{trial,status}' = 'done', false) as trial_done,
           (select count(*) from jsonb_each(case when jsonb_typeof(p.state #> '{learn,done}') = 'object' then p.state #> '{learn,done}' else '{}'::jsonb end) d
             where d.value not in ('false'::jsonb, 'null'::jsonb, '0'::jsonb)) as lessons,
           coalesce(p.state #>> '{test,mc,passed}' = 'true' and p.state #>> '{test,hz,passed}' = 'true' and p.state #>> '{test,rd,passed}' = 'true', false) as test_passed,
           exists (select 1 from public.certificates c where c.user_id = m.user_id and not c.revoked) as certificate,
           coalesce((select max((substring(d.key from '(\d+)$'))::integer) from jsonb_each(
               case when jsonb_typeof(p.state #> '{road,done}') = 'object' then p.state #> '{road,done}' else '{}'::jsonb end) d
             where d.key ~ '\d+$' and d.value not in ('false'::jsonb, 'null'::jsonb, '0'::jsonb)), 0) as last_stop
    from public.pilot_members m left join public.progress p on p.user_id = m.user_id),
  fb as (
    select f.cohort_id, count(*)::integer as n, round(avg(f.rating)::numeric, 2) as avg_rating,
           count(*) filter (where f.rating is not null)::integer as rated,
           count(*) filter (where f.created_at > now() - interval '7 days')::integer as last_7_days
    from public.pilot_feedback f group by f.cohort_id),
  per as (
    select k.id, k.label, k.created_at,
      (select count(*) from mem where mem.cohort_id = k.id)::integer as joined,
      (select count(*) from mem where mem.cohort_id = k.id and mem.joined_at > now() - interval '7 days')::integer as joined_7_days,
      (select count(*) from mem where mem.cohort_id = k.id and mem.synced)::integer as with_progress,
      (select count(*) from mem where mem.cohort_id = k.id and mem.trial_started)::integer as trial_started,
      (select count(*) from mem where mem.cohort_id = k.id and mem.trial_done)::integer as trial_finished,
      (select count(*) from mem where mem.cohort_id = k.id and mem.lessons > 0)::integer as lesson_any,
      (select count(*) from mem where mem.cohort_id = k.id and mem.lessons >= 12)::integer as lessons_all,
      (select count(*) from mem where mem.cohort_id = k.id and mem.test_passed)::integer as test_passed,
      (select count(*) from mem where mem.cohort_id = k.id and mem.certificate)::integer as certificate,
      (select jsonb_agg((select count(*) from mem where mem.cohort_id = k.id and mem.last_stop = s)::integer order by s) from generate_series(0, 10) s) as last_stop,
      coalesce((select fb.n from fb where fb.cohort_id = k.id), 0) as feedback,
      (select fb.avg_rating from fb where fb.cohort_id = k.id) as avg_rating,
      coalesce((select fb.rated from fb where fb.cohort_id = k.id), 0) as rated,
      coalesce((select fb.last_7_days from fb where fb.cohort_id = k.id), 0) as feedback_7_days,
      (select count(*) from public.pilot_codes x where x.cohort_id = k.id)::integer as codes,
      (select count(*) from public.pilot_codes x where x.cohort_id = k.id and x.revoked_at is null
         and (x.expires_at is null or x.expires_at > now()) and (x.max_uses is null or x.uses < x.max_uses))::integer as codes_open,
      (select coalesce(jsonb_agg(jsonb_build_object('week', w.week, 'joined', w.joined, 'feedback', w.feedback, 'avg_rating', w.avg_rating) order by w.week), '[]'::jsonb) from (
         select wk.week,
           (select count(*) from public.pilot_members m where m.cohort_id = k.id and date_trunc('week', m.joined_at) = wk.week)::integer as joined,
           (select count(*) from public.pilot_feedback f where f.cohort_id = k.id and date_trunc('week', f.created_at) = wk.week)::integer as feedback,
           (select round(avg(f.rating)::numeric, 2) from public.pilot_feedback f where f.cohort_id = k.id and date_trunc('week', f.created_at) = wk.week) as avg_rating
         from (select generate_series(date_trunc('week', now()) - interval '7 weeks', date_trunc('week', now()), interval '1 week') as week) wk) w) as weeks
    from public.pilot_cohorts k)
  select jsonb_build_object(
    'generated_at', now(),
    'cohorts', coalesce((select jsonb_agg(to_jsonb(per) order by per.created_at, per.label) from per), '[]'::jsonb),
    'no_cohort_feedback', jsonb_build_object(
      'feedback', coalesce((select fb.n from fb where fb.cohort_id is null), 0),
      'avg_rating', (select fb.avg_rating from fb where fb.cohort_id is null),
      'feedback_7_days', coalesce((select fb.last_7_days from fb where fb.cohort_id is null), 0)),
    'usage_7_days', jsonb_build_object(
      'installs', (select count(distinct e.install_id) from public.analytics_events e where e.day > (now() at time zone 'utc')::date - 7),
      'joined', (select count(distinct e.install_id) from public.analytics_events e where e.day > (now() at time zone 'utc')::date - 7 and e.event = 'pilot_joined'),
      'feedback_opened', (select count(*) from public.analytics_events e where e.day > (now() at time zone 'utc')::date - 7 and e.event = 'pilot_feedback_opened'),
      'feedback_sent', (select count(*) from public.analytics_events e where e.day > (now() at time zone 'utc')::date - 7 and e.event = 'pilot_feedback_sent')))
  into out;
  return out;
end;
$$;

-- 0044's function, same name and answer: admins only, then the counts above. admin_pilot_report() (0043) calls it.
create or replace function public.admin_pilot_report_before_surveys()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return public.pilot_report_counts();
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- 2. What a snapshot may hold: these counts, as whole numbers, and nothing else
-- ---------------------------------------------------------------------------------------------------
--   joined, with_progress, trial_started, trial_finished, lesson_any, lessons_all, test_passed, certificate, feedback,
--   rated                           as the weekly report counts them (pilot_report_counts), per group
--   survey_entry, survey_exit, survey_both   as 0043's report counts them, per group
--   feedback_no_group               feedback from people not in a group (the all-groups row only)
--   installs_7_days, return_cohort, return_d1_eligible, return_d1, return_d7_eligible, return_d7
--                                   pilot-wide usage statistics (the all-groups row only; never linked to accounts):
--                                   installs active in the last 7 days, and the Insights tab's day-1 and day-7 return
--                                   (0014 admin_insights "retention"), counted over the installs that first opened the
--                                   app since the first pilot group was made
create or replace function public.pilot_snapshot_measures()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['joined', 'with_progress', 'trial_started', 'trial_finished', 'lesson_any', 'lessons_all', 'test_passed', 'certificate',
    'feedback', 'rated', 'survey_entry', 'survey_exit', 'survey_both', 'feedback_no_group',
    'installs_7_days', 'return_cohort', 'return_d1_eligible', 'return_d1', 'return_d7_eligible', 'return_d7']::text[];
$$;

create or replace function public.pilot_snapshot_counts_ok(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is not null and jsonb_typeof(p) = 'object' and octet_length(p::text) <= 2000
    and not exists (select 1 from jsonb_each(p) e
                    where not (e.key = any (public.pilot_snapshot_measures()))
                       or jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}') !~ '^\d{1,9}$');
$$;


-- ---------------------------------------------------------------------------------------------------
-- 3. The table
-- ---------------------------------------------------------------------------------------------------
create table public.pilot_report_snapshots (
  id        bigint generated always as identity primary key,
  week      date not null check (extract(isodow from week) = 1),                 -- the ISO week's Monday (UTC)
  cohort_id uuid references public.pilot_cohorts (id) on delete cascade,        -- null: all groups together
  taken_at  timestamptz not null default now(),                                 -- the latest taking in that week
  via       text not null check (via in ('database', 'service', 'admin')),      -- pg_cron or the SQL editor; a Worker; the console
  counts    jsonb not null check (public.pilot_snapshot_counts_ok(counts)),
  constraint pilot_report_snapshots_week_cohort unique nulls not distinct (week, cohort_id)
);
create index pilot_report_snapshots_taken_idx on public.pilot_report_snapshots (taken_at);


-- ---------------------------------------------------------------------------------------------------
-- 4. The counts now, and taking a snapshot
-- ---------------------------------------------------------------------------------------------------
-- [{ cohort_id (null for all groups), counts }]: each group in the report's order, then all groups.
create or replace function public.pilot_snapshot_current()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  rep jsonb := public.pilot_report_counts();
  today date := (now() at time zone 'utc')::date;
  since date := (select min((k.created_at at time zone 'utc')::date) from public.pilot_cohorts k);
  rows jsonb;
  total jsonb;
  ret jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('cohort_id', c ->> 'id', 'counts', jsonb_build_object(
      'joined', (c ->> 'joined')::integer, 'with_progress', (c ->> 'with_progress')::integer,
      'trial_started', (c ->> 'trial_started')::integer, 'trial_finished', (c ->> 'trial_finished')::integer,
      'lesson_any', (c ->> 'lesson_any')::integer, 'lessons_all', (c ->> 'lessons_all')::integer,
      'test_passed', (c ->> 'test_passed')::integer, 'certificate', (c ->> 'certificate')::integer,
      'feedback', (c ->> 'feedback')::integer, 'rated', (c ->> 'rated')::integer,
      'survey_entry', (select count(*) from public.pilot_survey_responses r where r.cohort_id = (c ->> 'id')::uuid and r.survey = 'entry'),
      'survey_exit', (select count(*) from public.pilot_survey_responses r where r.cohort_id = (c ->> 'id')::uuid and r.survey = 'exit'),
      'survey_both', (select count(*) from public.pilot_survey_responses r where r.cohort_id = (c ->> 'id')::uuid and r.survey = 'entry'
                        and exists (select 1 from public.pilot_survey_responses e where e.user_id = r.user_id and e.survey = 'exit'))))
    order by o.n), '[]'::jsonb)
    into rows
    from jsonb_array_elements(rep -> 'cohorts') with ordinality o(c, n);

  -- All groups: the sums, feedback from people not in a group, and the pilot-wide usage statistics.
  select coalesce(jsonb_object_agg(m.k, coalesce((select sum((x -> 'counts' ->> m.k)::integer) from jsonb_array_elements(rows) x), 0)), '{}'::jsonb)
    into total
    from unnest(array['joined', 'with_progress', 'trial_started', 'trial_finished', 'lesson_any', 'lessons_all', 'test_passed', 'certificate',
                      'feedback', 'rated', 'survey_entry', 'survey_exit', 'survey_both']) m(k);
  -- Day-1 and day-7 return exactly as the Insights tab works them out (0014 admin_insights), over the installs whose
  -- first day (app_opened with days 0) is on or after the day the first pilot group was made.
  with c as (
    select e.install_id, min(e.day) as d0 from public.analytics_events e
    where since is not null and e.day between since and today and e.event = 'app_opened' and e.props ->> 'days' = '0' group by e.install_id),
  back as (
    select c.d0,
           exists (select 1 from public.analytics_events x where x.install_id = c.install_id and x.event = 'app_opened' and x.props ->> 'days' = '1') as d1,
           exists (select 1 from public.analytics_events x where x.install_id = c.install_id and x.event = 'app_opened' and x.props ->> 'days' = '7') as d7
    from c)
  select jsonb_build_object('return_cohort', count(*),
      'return_d1_eligible', count(*) filter (where d0 <= today - 1), 'return_d1', count(*) filter (where d0 <= today - 1 and d1),
      'return_d7_eligible', count(*) filter (where d0 <= today - 7), 'return_d7', count(*) filter (where d0 <= today - 7 and d7))
    into ret from back;
  total := total || ret || jsonb_build_object(
    'feedback_no_group', coalesce((rep -> 'no_cohort_feedback' ->> 'feedback')::integer, 0),
    'installs_7_days', coalesce((rep -> 'usage_7_days' ->> 'installs')::integer, 0));
  return rows || jsonb_build_array(jsonb_build_object('cohort_id', null, 'counts', total));
end;
$$;

-- Saves this ISO week's rows (one per group and one for all groups), replacing any taken earlier in the same week.
-- Nothing while there is no pilot group. Returns { week, rows } (or { week, rows: 0, skipped: "no_pilot_groups" }).
create or replace function public.pilot_snapshot_core(p_via text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  wk date := date_trunc('week', (now() at time zone 'utc'))::date;
  r jsonb;
  n integer := 0;
begin
  if p_via is null or p_via not in ('database', 'service', 'admin') then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.pilot_cohorts) then
    return jsonb_build_object('week', wk, 'rows', 0, 'skipped', 'no_pilot_groups');
  end if;
  perform pg_advisory_xact_lock(hashtext('trialrun.pilot_snapshot'));   -- two takings never overlap
  for r in select x from jsonb_array_elements(public.pilot_snapshot_current()) x loop
    insert into public.pilot_report_snapshots as s (week, cohort_id, taken_at, via, counts)
      values (wk, (r ->> 'cohort_id')::uuid, now(), p_via, r -> 'counts')
      on conflict on constraint pilot_report_snapshots_week_cohort
      do update set taken_at = excluded.taken_at, via = excluded.via, counts = excluded.counts;
    n := n + 1;
  end loop;
  return jsonb_build_object('week', wk, 'rows', n);
end;
$$;

-- For the schedule (pg_cron), the SQL editor and the service role (a Worker's weekly cron).
create or replace function public.take_pilot_snapshot()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  claims text := nullif(current_setting('request.jwt.claims', true), '');
  role_ text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), case when claims is not null then claims::jsonb ->> 'role' end);
begin
  return public.pilot_snapshot_core(case when role_ = 'service_role' then 'service' else 'database' end);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- 5. The admin console (js/admin/pilot-trends.js): admins only
-- ---------------------------------------------------------------------------------------------------
-- "Take snapshot now": with a reason, recorded in the audit log.
create or replace function public.admin_take_pilot_snapshot(p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  perform public.require_admin('admin', p_reason);
  out := public.pilot_snapshot_core('admin');
  perform public.admin_log('pilot_snapshot_taken', 'pilot_snapshot', out ->> 'week', p_reason, jsonb_build_object('rows', (out ->> 'rows')::integer));
  return out;
end;
$$;

-- Every snapshot (oldest week first; each week's groups in the report's order, then all groups), the counts now (not
-- saved) and whether the weekly job is scheduled. Counts only, and the day each was taken (a date, not a time: with
-- small groups, less detail is safer).
create or replace function public.admin_pilot_snapshots()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  sched boolean := false;
begin
  perform public.require_admin('admin');
  if to_regclass('cron.job') is not null then
    execute 'select exists (select 1 from cron.job j where j.jobname = ''trialrun-pilot-snapshot'' and coalesce(j.active, true))' into sched;
  end if;
  return jsonb_build_object(
    'generated_at', now(),
    'week', date_trunc('week', (now() at time zone 'utc'))::date,
    'pg_cron', to_regclass('cron.job') is not null,
    'scheduled', sched,
    'cohorts', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'label', k.label) order by k.created_at, k.label), '[]'::jsonb) from public.pilot_cohorts k),
    'current', public.pilot_snapshot_current(),
    'snapshots', (select coalesce(jsonb_agg(jsonb_build_object('week', s.week, 'cohort_id', s.cohort_id, 'taken_on', (s.taken_at at time zone 'utc')::date, 'via', s.via, 'counts', s.counts)
                    order by s.week, k.created_at nulls last, k.label nulls last), '[]'::jsonb)
                  from public.pilot_report_snapshots s left join public.pilot_cohorts k on k.id = s.cohort_id));
end;
$$;

-- Records a download of the trends CSV (made in the browser from admin_pilot_snapshots) in the audit log.
create or replace function public.admin_pilot_snapshot_export(p_rows integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  if p_rows is null or p_rows < 0 or p_rows > 100000 then raise exception 'invalid_input'; end if;
  perform public.admin_log('export_pilot_trends_csv', 'export', 'pilot_trends_csv', 'Pilot weekly snapshots (counts only)', jsonb_build_object('rows', p_rows));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- 6. The schedule: Sundays at 21:47 UTC, the end of the ISO week, so each week's row holds the week's closing counts
-- ---------------------------------------------------------------------------------------------------
-- If pg_cron is switched on later (Database, Extensions, pg_cron): select public.pilot_snapshot_schedule();
-- To stop it after the pilot: select cron.unschedule('trialrun-pilot-snapshot');
create or replace function public.pilot_snapshot_schedule()
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null then return 'pg_cron is not installed: nothing scheduled'; end if;
  execute 'select cron.schedule($1, $2, $3)' using 'trialrun-pilot-snapshot', '47 21 * * 0', 'select public.take_pilot_snapshot();';
  return 'scheduled: trialrun-pilot-snapshot, 47 21 * * 0';
end;
$$;
do $$ begin perform public.pilot_snapshot_schedule(); end $$;


-- ---------------------------------------------------------------------------------------------------
-- 7. Retention (0045): 24 months from when the row was taken, an ASSUMPTION (P158); and the inventory row
-- ---------------------------------------------------------------------------------------------------
insert into public.retention_settings (item, period, what, source, assumption) values
  ('pilot_snapshots', interval '24 months', 'Weekly counts of the pilot report per pilot group (no personal data, no free text), counted from when they were taken.',
    'docs/pilot-trends.md; legal-review list P158 (an ASSUMPTION: the pilot and 24 months after, as for retention_runs)', true);

alter function public.retention_targets() rename to retention_targets_before_pilot_trends;
revoke execute on function public.retention_targets_before_pilot_trends() from public, anon, authenticated;
create or replace function public.retention_targets()
returns table (item text, tbl text, pred text)
language sql
immutable
set search_path = ''
as $$
  select * from public.retention_targets_before_pilot_trends()
  union all values
    ('pilot_snapshots', 'public.pilot_report_snapshots', 't.taken_at < $1');
$$;

insert into public.retention_inventory (tbl, rule, items, via, note) values
  ('public.pilot_report_snapshots', 'period', '{pilot_snapshots}', null,
   'Weekly counts of the pilot report per pilot group: numbers only, no accounts or free text. 24 months (an ASSUMPTION, P158).');


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.pilot_report_snapshots enable row level security;
-- No policies: nobody reads or changes snapshots through the API. The console reads them through admin_pilot_snapshots().
revoke all on public.pilot_report_snapshots from public, anon, authenticated;
revoke all on sequence public.pilot_report_snapshots_id_seq from public, anon, authenticated;

revoke execute on function public.pilot_report_counts(), public.admin_pilot_report_before_surveys(), public.pilot_snapshot_measures(),
  public.pilot_snapshot_counts_ok(jsonb), public.pilot_snapshot_current(), public.pilot_snapshot_core(text), public.take_pilot_snapshot(),
  public.admin_take_pilot_snapshot(text), public.admin_pilot_snapshots(), public.admin_pilot_snapshot_export(integer),
  public.pilot_snapshot_schedule(), public.retention_targets()
  from public, anon, authenticated;
-- The console's three: each checks the admin role itself.
grant execute on function public.admin_take_pilot_snapshot(text), public.admin_pilot_snapshots(), public.admin_pilot_snapshot_export(integer) to authenticated;
-- The service role (a Worker's weekly cron, instead of pg_cron) may take a snapshot; nothing else here.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.pilot_report_snapshots from service_role;
    revoke all on sequence public.pilot_report_snapshots_id_seq from service_role;
    revoke execute on function public.pilot_report_counts(), public.admin_pilot_report_before_surveys(), public.pilot_snapshot_current(),
      public.pilot_snapshot_core(text), public.pilot_snapshot_schedule(), public.retention_targets_before_pilot_trends() from service_role;
    grant execute on function public.take_pilot_snapshot() to service_role;
  end if;
end $$;
