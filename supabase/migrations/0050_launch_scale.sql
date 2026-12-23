-- Trial Run: launch-scale fixes found by the database load test (scripts/loadtest/, docs/loadtest.md). Run after
-- 0001 to 0049. Every change keeps every answer identical: new indexes, one planner setting on the heaviest
-- functions, and three functions rewritten to do the same work once instead of several times. No new table, no new
-- flag, no new grant. Checked by supabase/tests/launch_scale_check.sql, and on launch-scale made-up data by
-- `npm run loadtest`, which compares these functions' answers before and after this migration in one transaction.
--
--   1. Indexes for foreign keys that delete or clear rows elsewhere, so a delete no longer reads a whole table once
--      per row: the retention run's outbox clean-up took 38 seconds for 3,891 emails because each one read all of
--      email_events (email_events.send_id). Also account deletion, test attempts, pilot codes and the waitlist.
--   2. Indexes for the every-minute email Worker (its "stuck sending" check read the whole outbox) and for the
--      Insights and pilot snapshot retention figures and the Insights daily line.
--   3. jit = off on the heaviest functions. PostgreSQL compiles a query to machine code when it expects it to be
--      expensive; these functions' estimates are far too high (their queues and reports join on worked-out values
--      the planner cannot count), so each call spent 0.4 to 1.3 seconds compiling for a query that then ran in 0.2.
--      This is a setting on the function only; the queries and answers are unchanged. launch_status() and
--      launch_queue() (0049) get only this setting: their bodies and 0049's limit of 30 calls a minute are untouched.
--   4. admin_launch_overview(): the queue (launch_queue()) once per call instead of six times, and the daily sign-ups
--      and confirmations in one pass each instead of 60 whole-waitlist counts.
--   5. admin_insights(): the three segment tables (species, place, language) in one pass over the period's events
--      instead of three (analytics_segments_all()), and the simulator figures read only the simulator events they
--      count. launch_public_count(): the same count with a hash instead of a sort.


-- ---------------------------------------------------------------------------------------------------
-- 1. Foreign keys that clear or delete rows elsewhere
-- ---------------------------------------------------------------------------------------------------
-- Plain CREATE INDEX (not CONCURRENTLY: migrations run in a transaction). Before launch these tables are small, so
-- each takes well under a second; on the load test's launch-scale data the largest (analytics_events, 3 million
-- rows) took about 4 seconds, during which inserts into that table wait.
create index if not exists email_events_send_idx on public.email_events (send_id) where send_id is not null;
create index if not exists scheduled_sends_waitlist_idx on public.scheduled_sends (waitlist_id) where waitlist_id is not null;
create index if not exists certificates_attempt_idx on public.certificates (attempt_id) where attempt_id is not null;
create index if not exists live_moments_done_by_idx on public.live_moments (done_by) where done_by is not null;
create index if not exists live_pings_user_idx on public.live_pings (user_id);
create index if not exists live_swaps_from_idx on public.live_swaps (from_user);
create index if not exists live_swaps_to_idx on public.live_swaps (to_user) where to_user is not null;
create index if not exists household_invites_creator_idx on public.household_invites (created_by);
create index if not exists household_invites_used_by_idx on public.household_invites (used_by) where used_by is not null;
create index if not exists pilot_members_code_idx on public.pilot_members (code) where code is not null;


-- ---------------------------------------------------------------------------------------------------
-- 2. Every-minute and report lookups
-- ---------------------------------------------------------------------------------------------------
-- email_claim_due() (0006) first puts back sends stuck in 'sending' for 15 minutes: that read the whole outbox
-- every minute. Only rows being sent are in this index (a handful at a time).
create index if not exists scheduled_sends_sending_idx on public.scheduled_sends (claimed_at) where status = 'sending';
-- The retention clean-ups of the outbox and the email log (0021) and their dry runs.
create index if not exists scheduled_sends_created_idx on public.scheduled_sends (created_at) where status not in ('pending', 'sending');
create index if not exists email_events_created_idx on public.email_events (created_at);
-- Day-1 and day-7 return in Insights and the pilot snapshot (0014, 0046): "did this install open the app on day 1
-- (or 7)?" for every install in the period, one lookup each instead of reading all of that install's events.
create index if not exists analytics_events_opened_idx on public.analytics_events (install_id, (props ->> 'days')) where event = 'app_opened';
-- Installs per day and events in the period (Insights): read from the index alone, in day order.
create index if not exists analytics_events_day_install_idx on public.analytics_events (day, install_id);


-- ---------------------------------------------------------------------------------------------------
-- 3. No just-in-time compilation for the heaviest functions (a planner setting; same queries, same answers)
-- ---------------------------------------------------------------------------------------------------
-- A function's SET applies while it runs, to the functions it calls too. If one of these is replaced later with
-- CREATE OR REPLACE, repeat the setting there (CREATE OR REPLACE drops settings it does not name).
alter function public.launch_status(text) set jit = off;
alter function public.launch_queue() set jit = off;
alter function public.pilot_report_counts() set jit = off;
alter function public.pilot_snapshot_current() set jit = off;
alter function public.admin_pilot_report() set jit = off;
alter function public.admin_pilot_snapshots() set jit = off;
alter function public.email_reminder_candidates() set jit = off;


-- ---------------------------------------------------------------------------------------------------
-- 4. The Launch tab: the queue once
-- ---------------------------------------------------------------------------------------------------
-- Same name, no arguments, same answer as 0042: the queue (launch_queue()) is worked out once into a CTE and every
-- figure that used it (confirmed, tagged, sources, campaigns, referred, leaderboard) reads that, instead of six calls.
-- The 30 days of sign-ups and confirmations are counted in one pass each (grouped by London date) instead of two
-- whole-waitlist counts per day (60 in all). The time limit there only skips rows that cannot match: the oldest day
-- shown starts at most 30 days and an hour before now(), and a day with nothing still shows 0, as before.
create or replace function public.admin_launch_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
set jit = off
as $$
declare
  s public.launch_settings%rowtype;
  out jsonb;
begin
  perform public.require_admin('admin');
  select * into s from public.launch_settings l where l.id;
  with lq as materialized (select * from public.launch_queue()),
  tq as materialized (
    select q.utm_source, q.utm_campaign from lq x join public.waitlist_queue q on q.waitlist_id = x.waitlist_id where q.utm_source is not null),
  n as (select (select count(*) from lq)::integer as q_total, (select count(*) from tq)::integer as tagged),
  src as (select array_agg(t.k order by t.n desc, t.k) as k, array_agg(t.n order by t.n desc, t.k) as n
          from (select tq.utm_source as k, count(*) as n from tq group by tq.utm_source) t),
  cam as (select array_agg(t.k order by t.n desc, t.k) as k, array_agg(t.n order by t.n desc, t.k) as n
          from (select tq.utm_source || ' / ' || coalesce(tq.utm_campaign, '-') as k, count(*) as n from tq group by 1) t),
  v as (select n.q_total, n.tagged, src.k as src, cam.k as cam,
               public.council_hide_parts(coalesce(src.n, '{}'), n.tagged) as src_shown,
               public.council_hide_parts(coalesce(cam.n, '{}'), n.tagged) as cam_shown
        from n, src, cam)
  select jsonb_build_object(
    'settings', jsonb_build_object('referral_bonus', s.referral_bonus, 'referral_cap', s.referral_cap, 'anon_hourly_limit', s.anon_hourly_limit,
                                   'placeholder', s.placeholder, 'updated_at', s.updated_at),
    'rows', (select count(*) from public.waitlist),
    'people', (select count(distinct lower(w.email)) from public.waitlist w),
    'confirmed', v.q_total,
    'referred', (select count(*) from lq x join public.waitlist_queue q on q.waitlist_id = x.waitlist_id
                 join public.waitlist rw on rw.id = q.referred_by where lower(rw.email) <> x.email_key),
    'tagged', case when v.tagged >= 5 or v.tagged = 0 then v.tagged end,
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source', v.src[i], 'people', v.src_shown[i]) order by i) from generate_subscripts(v.src, 1) i), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('campaign', v.cam[i], 'people', v.cam_shown[i]) order by i) from generate_subscripts(v.cam, 1) i), '[]'::jsonb),
    'leaderboard', coalesce((select jsonb_agg(jsonb_build_object('code', x.code, 'referrals', x.referrals, 'place', x.place) order by x.referrals desc, x.place)
                             from (select * from lq y where y.referrals > 0 order by y.referrals desc, y.place limit 20) x), '[]'::jsonb),
    'daily', (select jsonb_agg(jsonb_build_object('day', d::date, 'joined', coalesce(j.n, 0), 'confirmed', coalesce(c.n, 0)) order by d desc)
              from generate_series((now() at time zone 'Europe/London')::date - 29, (now() at time zone 'Europe/London')::date, interval '1 day') d
              left join (select (w.created_at at time zone 'Europe/London')::date as day, count(*) as n from public.waitlist w
                         where w.created_at >= now() - interval '31 days' group by 1) j on j.day = d::date
              left join (select (w.confirmed_at at time zone 'Europe/London')::date as day, count(*) as n from public.waitlist w
                         where w.confirmed_at >= now() - interval '31 days' group by 1) c on c.day = d::date))
    into out
    from v;
  perform public.admin_log('launch_viewed', 'waitlist', null, 'Viewed in the admin console', '{}'::jsonb);
  return out;
end;
$$;

-- The public counter (0042): the same number (confirmed addresses, each counted once, rounded down to a multiple of
-- 5, or null under 5). Grouping instead of count(distinct ...) lets PostgreSQL use a hash rather than sort every
-- address on each page view. email is never null, so there is no null group to differ.
create or replace function public.launch_public_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when n >= 5 then (n / 5 * 5)::integer end
  from (select count(*) as n from (select 1 from public.waitlist w where w.confirmed_at is not null group by lower(w.email)) g) x
$$;


-- ---------------------------------------------------------------------------------------------------
-- 5. Insights: the segment tables in one pass
-- ---------------------------------------------------------------------------------------------------
-- analytics_segments_all(f, t) = jsonb_build_object('species', analytics_segments(f, t, 'species'),
--   'place', analytics_segments(f, t, 'place'), 'locale', analytics_segments(f, t, 'locale')) (0047), from one read
-- of the period's events grouped by install instead of three. Each install's most common value of each dimension
-- (mode(), which picks the first in sort order on a tie, as before) and the same funnel flags; then the same
-- grouping, the same "_small" merge of groups under 3 installs and the same order, per dimension.
-- analytics_segments() stays (same as 0047) for anything else that calls it.
create or replace function public.analytics_segments_all(p_from date, p_to date)
returns jsonb
language sql
stable
set search_path = ''
set jit = off
as $$
  with per as (
    select e.install_id,
           mode() within group (order by e.species) as species,
           mode() within group (order by e.place) as place,
           mode() within group (order by e.locale) as locale,
           bool_or(e.event = 'onboarding_start') as onboarding,
           (bool_or(e.event = 'stop_completed' and e.props ->> 'stop' = '1')
            or (bool_or(e.event = 'lesson_completed' and e.props ->> 'lesson' = '1') and bool_or(e.event = 'lesson_completed' and e.props ->> 'lesson' = '2'))) as first_stop,
           bool_or(e.event = 'lesson_completed') as lesson,
           bool_or(e.event = 'test_passed') as test,
           bool_or(e.event = 'trial_finished') as trial,
           bool_or(e.event = 'certificate_earned') as certificate,
           bool_or(e.event = 'purchase_completed') as purchase
    from public.analytics_events e where e.day between p_from and p_to group by e.install_id),
  dims as (
    select d.dim, case d.dim when 'species' then per.species when 'place' then per.place else per.locale end as k,
           per.onboarding, per.first_stop, per.lesson, per.test, per.trial, per.certificate, per.purchase
    from per cross join (values ('species'), ('place'), ('locale')) d(dim)),
  grp as (
    select dims.dim, coalesce(dims.k, 'unknown') as k, count(*) as installs, count(*) filter (where onboarding) as onboarding,
           count(*) filter (where first_stop) as first_stop, count(*) filter (where lesson) as lesson,
           count(*) filter (where test) as test, count(*) filter (where trial) as trial,
           count(*) filter (where certificate) as certificate, count(*) filter (where purchase) as purchase
    from dims group by 1, 2),
  merged as (
    select grp.dim, case when installs < 3 then '_small' else k end as k, sum(installs)::integer as installs, sum(onboarding)::integer as onboarding,
           sum(first_stop)::integer as first_stop, sum(lesson)::integer as lesson, sum(test)::integer as test, sum(trial)::integer as trial,
           sum(certificate)::integer as certificate, sum(purchase)::integer as purchase
    from grp group by 1, 2),
  out as (
    select m.dim, coalesce(jsonb_agg(to_jsonb(m) - 'dim' order by (m.k = '_small'), m.installs desc, m.k), '[]'::jsonb) as rows
    from merged m group by m.dim)
  select jsonb_build_object(
    'species', coalesce((select o.rows from out o where o.dim = 'species'), '[]'::jsonb),
    'place', coalesce((select o.rows from out o where o.dim = 'place'), '[]'::jsonb),
    'locale', coalesce((select o.rows from out o where o.dim = 'locale'), '[]'::jsonb));
$$;
revoke execute on function public.analytics_segments_all(date, date) from public, anon, authenticated;

-- Everything the Insights tab shows: exactly 0047's, with two changes that keep every figure the same:
--   'segments' from analytics_segments_all() (one pass instead of three), and
--   'sim' reads the simulator events it counts (event = any of them) instead of every event named sim_*: each of its
--   figures is filtered to one of these events, so the rows it no longer reads were never counted.
create or replace function public.admin_insights(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set jit = off
as $$
declare
  today date := (now() at time zone 'utc')::date;
  f date := coalesce(p_from, today - 29);
  t date := coalesce(p_to, today);
  out jsonb;
begin
  perform public.require_admin('admin');
  if f > t or t - f > 400 then raise exception 'invalid_input'; end if;
  out := jsonb_build_object(
    'from', f, 'to', t, 'min_group', 3,
    'installs', (select count(distinct e.install_id) from public.analytics_events e where e.day between f and t),
    'events', (select count(*) from public.analytics_events e where e.day between f and t),
    'funnel', jsonb_build_array(
      jsonb_build_object('step', 'onboarding', 'installs', public.analytics_installs(f, t, 'onboarding_start')),
      jsonb_build_object('step', 'first_stop', 'installs', public.analytics_first_stop(f, t)),
      jsonb_build_object('step', 'lesson', 'installs', public.analytics_installs(f, t, 'lesson_completed')),
      jsonb_build_object('step', 'test', 'installs', public.analytics_installs(f, t, 'test_passed')),
      jsonb_build_object('step', 'trial', 'installs', public.analytics_installs(f, t, 'trial_finished')),
      jsonb_build_object('step', 'certificate', 'installs', public.analytics_installs(f, t, 'certificate_earned')),
      jsonb_build_object('step', 'purchase', 'installs', public.analytics_installs(f, t, 'purchase_completed'))),
    'first_action', (select jsonb_build_object('installs', count(distinct e.install_id),
        'median_seconds', round(percentile_cont(0.5) within group (order by (e.props ->> 'seconds')::numeric)::numeric),
        'p75_seconds', round(percentile_cont(0.75) within group (order by (e.props ->> 'seconds')::numeric)::numeric))
      from public.analytics_events e where e.day between f and t and e.event = 'onboarding_first_action' and e.props ? 'seconds'),
    'onboarding_done', public.analytics_installs(f, t, 'onboarding_done'),
    'lessons_completed', public.analytics_count(f, t, 'lesson_completed'),
    'certificate_issued', public.analytics_installs(f, t, 'certificate_issued'),
    'retention', (with c as (
        select e.install_id, min(e.day) as d0 from public.analytics_events e
        where e.day between f and t and e.event = 'app_opened' and e.props ->> 'days' = '0' group by e.install_id),
      back as (
        select c.d0,
               exists (select 1 from public.analytics_events x where x.install_id = c.install_id and x.event = 'app_opened' and x.props ->> 'days' = '1') as d1,
               exists (select 1 from public.analytics_events x where x.install_id = c.install_id and x.event = 'app_opened' and x.props ->> 'days' = '7') as d7,
               exists (select 1 from public.analytics_events x where x.install_id = c.install_id and x.event = 'app_opened'
                       and x.props ->> 'days' in ('1', '2', '3', '4', '5', '6', '7')) as d1_7
        from c)
      select jsonb_build_object('cohort', count(*),
        'd1_eligible', count(*) filter (where d0 <= today - 1), 'd1', count(*) filter (where d0 <= today - 1 and d1),
        'd7_eligible', count(*) filter (where d0 <= today - 7), 'd7', count(*) filter (where d0 <= today - 7 and d7),
        'd1_7', count(*) filter (where d0 <= today - 7 and d1_7)) from back),
    'tests', (select coalesce(jsonb_agg(jsonb_build_object('part', p.part, 'done', public.analytics_count(f, t, p.ev),
        'passed', public.analytics_count(f, t, p.ev, 'passed', 'true'), 'installs', public.analytics_installs(f, t, p.ev)) order by p.n), '[]'::jsonb)
      from (values (1, 'theory', 'test_theory_done'), (2, 'hazards', 'test_hazard_done'), (3, 'reading', 'test_reading_done')) p(n, part, ev)),
    'paywall', jsonb_build_object(
      'shown_installs', public.analytics_installs(f, t, 'paywall_shown'), 'shown', public.analytics_count(f, t, 'paywall_shown'),
      'started_installs', public.analytics_installs(f, t, 'purchase_started'), 'started', public.analytics_count(f, t, 'purchase_started'),
      'completed_installs', public.analytics_installs(f, t, 'purchase_completed'), 'completed', public.analytics_count(f, t, 'purchase_completed'),
      'restored', public.analytics_count(f, t, 'purchase_restored')),
    'partners', jsonb_build_object(
      'opened', public.analytics_installs(f, t, 'partner_invite_opened'), 'joined', public.analytics_installs(f, t, 'partner_joined'),
      'sharing', public.analytics_installs(f, t, 'partner_sharing', 'on', 'true')),
    'ai', jsonb_build_object(
      'installs', public.analytics_installs(f, t, 'ai_question'), 'questions', public.analytics_count(f, t, 'ai_question'),
      'answered', public.analytics_count(f, t, 'ai_question', 'result', 'answered'),
      'failed', public.analytics_count(f, t, 'ai_question', 'result', 'error') + public.analytics_count(f, t, 'ai_question', 'result', 'timeout'),
      'vet_or_emergency', public.analytics_count(f, t, 'ai_question', 'safety', 'vet') + public.analytics_count(f, t, 'ai_question', 'safety', 'emergency'),
      'consent_yes', public.analytics_count(f, t, 'ai_consent', 'granted', 'true'), 'consent_no', public.analytics_count(f, t, 'ai_consent', 'granted', 'false'),
      'reported', public.analytics_count(f, t, 'ai_answer_reported')),
    'sim', (select jsonb_build_object(
        'installs', count(distinct e.install_id) filter (where e.event = 'sim_session_start'),
        'sessions', count(*) filter (where e.event = 'sim_session_start'),
        'session_ends', count(*) filter (where e.event = 'sim_session_end'),
        'median_real_seconds', round((percentile_cont(0.5) within group (order by (e.props ->> 'realSeconds')::numeric)
                                      filter (where e.event = 'sim_session_end' and e.props ? 'realSeconds'))::numeric),
        'scenes', count(*) filter (where e.event = 'sim_scene_summary'),
        'accidents', count(*) filter (where e.event = 'sim_accident'),
        'accidents_signalled', count(*) filter (where e.event = 'sim_accident' and e.props ->> 'signalled' = 'true'),
        'accidents_punished', count(*) filter (where e.event = 'sim_accident' and e.props ->> 'punished' = 'true'),
        'decisions', count(*) filter (where e.event = 'sim_decision'),
        'hints', count(*) filter (where e.event = 'sim_hint'),
        'hints_resolved', count(*) filter (where e.event = 'sim_hint' and e.props ->> 'resolved' = 'true'),
        'vet_calls', count(*) filter (where e.event = 'sim_vet_call'),
        'vet_calls_needed', count(*) filter (where e.event = 'sim_vet_call' and e.props ->> 'needed' = 'true'),
        'marks_hit', count(*) filter (where e.event = 'sim_mark' and e.props ->> 'result' = 'hit'),
        'marks_late', count(*) filter (where e.event = 'sim_mark' and e.props ->> 'result' = 'late'),
        'debriefs', count(*) filter (where e.event = 'sim_debrief'))
      from public.analytics_events e where e.day between f and t
        and e.event in ('sim_session_start', 'sim_session_end', 'sim_scene_summary', 'sim_accident', 'sim_decision', 'sim_hint',
                        'sim_vet_call', 'sim_mark', 'sim_debrief')),
    'sim_grades', (select coalesce(jsonb_agg(jsonb_build_object('grade', g.grade, 'n', g.n) order by g.n desc, g.grade), '[]'::jsonb) from (
        select coalesce(nullif(e.props ->> 'grade', ''), 'none') as grade, count(*)::integer as n from public.analytics_events e
        where e.day between f and t and e.event = 'sim_decision' group by 1) g),
    'sim_perf', (select coalesce(jsonb_agg(jsonb_build_object('device', p.device, 'n', p.n, 'median_fps', p.fps) order by p.device), '[]'::jsonb) from (
        select coalesce(e.props ->> 'device', 'unknown') as device, count(*)::integer as n,
               round((percentile_cont(0.5) within group (order by (e.props ->> 'fpsMedian')::numeric))::numeric, 1) as fps
        from public.analytics_events e where e.day between f and t and e.event = 'sim_perf' and e.props ? 'fpsMedian' group by 1) p),
    'segments', public.analytics_segments_all(f, t),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'installs', d.n) order by d.day), '[]'::jsonb) from (
        select e.day, count(distinct e.install_id)::integer as n from public.analytics_events e where e.day between f and t group by e.day) d),
    -- From the service's own records, which exist whatever people chose about usage statistics: counts only.
    'records', jsonb_build_object(
      'certificates_issued', (select count(*) from public.certificates c where (c.issued_at at time zone 'utc')::date between f and t),
      'passes', (select coalesce(jsonb_agg(jsonb_build_object('channel', x.source, 'n', x.n) order by x.source), '[]'::jsonb) from (
          select e.source, count(*)::integer as n from public.entitlements e
          where not e.sandbox and e.source <> 'admin' and (e.granted_at at time zone 'utc')::date between f and t group by 1) x),
      'partner_invites_created', (select count(*) from public.partner_invites i where (i.created_at at time zone 'utc')::date between f and t),
      'partner_invites_accepted', (select count(*) from public.partner_invites i where (i.accepted_at at time zone 'utc')::date between f and t),
      'partner_joins', (select count(*) from public.cohort_memberships m where (m.joined_at at time zone 'utc')::date between f and t)));
  return out;
end;
$$;
-- create or replace keeps the grants of 0014/0042/0047 (admin_insights and admin_launch_overview to authenticated,
-- each checking the admin role itself; launch_public_count to anon and authenticated). Restated for clarity:
revoke execute on function public.admin_insights(date, date), public.admin_launch_overview() from public, anon;
grant execute on function public.admin_insights(date, date), public.admin_launch_overview() to authenticated;
