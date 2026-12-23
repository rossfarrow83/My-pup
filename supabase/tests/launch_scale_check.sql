-- Checks 0050_launch_scale.sql (docs/loadtest.md) on a local PostgreSQL with Supabase's default privileges:
--   1. The rewritten functions give exactly the answers of the versions they replace, on the load test's made-up data
--      at a small scale (scripts/loadtest/seed.sql): admin_insights() (0047's, copied below) for several periods
--      including an empty one, analytics_segments_all() against 0047's three analytics_segments() calls,
--      admin_launch_overview() (0042's, copied below) and launch_public_count() (0042's).
--   2. Who may call them is unchanged: admins only for Insights and the Launch tab (signed-out and non-admin callers
--      refused), the public counter open to anon, the new helper closed to anon, authenticated and the public.
--   3. The new indexes exist; jit is off on the listed functions; launch_status() is still volatile, security definer
--      and limited to 30 calls a minute per sign-up (0049), with the same answers.
-- The load test (npm run loadtest) makes the same comparison at launch scale. Run with supabase/tests/run.sh. Every
-- check raises an error when it fails, so the script stops at the first.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null

create schema test;
grant usage on schema test to anon, authenticated, service_role;
create function test.expect_error(stmt text, expected text, label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlerrm = expected or sqlstate = expected then raise notice 'ok   %', label; return; end if;
    raise exception 'FAIL % : expected "%" but got "%" (%)', label, expected, sqlerrm, sqlstate;
  end;
  raise exception 'FAIL % : expected "%" but it worked', label, expected;
end $$;
create function test.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;

-- The load test's data, small: 200 accounts, 1,000 sign-ups, a year of usage statistics (about 4,000 events).
\set scale 0.02
\set events 200000
\i scripts/loadtest/seed.sql
\set ON_ERROR_STOP 1
\o /dev/null

-- The versions 0050 replaces, word for word but for their names (0047 admin_insights, 0042 admin_launch_overview and
-- launch_public_count).
create function test.admin_insights_0047(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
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
      from public.analytics_events e where e.day between f and t and e.event like 'sim\_%'),
    'sim_grades', (select coalesce(jsonb_agg(jsonb_build_object('grade', g.grade, 'n', g.n) order by g.n desc, g.grade), '[]'::jsonb) from (
        select coalesce(nullif(e.props ->> 'grade', ''), 'none') as grade, count(*)::integer as n from public.analytics_events e
        where e.day between f and t and e.event = 'sim_decision' group by 1) g),
    'sim_perf', (select coalesce(jsonb_agg(jsonb_build_object('device', p.device, 'n', p.n, 'median_fps', p.fps) order by p.device), '[]'::jsonb) from (
        select coalesce(e.props ->> 'device', 'unknown') as device, count(*)::integer as n,
               round((percentile_cont(0.5) within group (order by (e.props ->> 'fpsMedian')::numeric))::numeric, 1) as fps
        from public.analytics_events e where e.day between f and t and e.event = 'sim_perf' and e.props ? 'fpsMedian' group by 1) p),
    'segments', jsonb_build_object('species', public.analytics_segments(f, t, 'species'), 'place', public.analytics_segments(f, t, 'place'),
      'locale', public.analytics_segments(f, t, 'locale')),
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

create function test.admin_launch_overview_0042()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.launch_settings%rowtype;
  q_total integer;
  tagged integer;
  src text[];
  src_n bigint[];
  src_shown integer[];
  cam text[];
  cam_n bigint[];
  cam_shown integer[];
  out jsonb;
begin
  perform public.require_admin('admin');
  select * into s from public.launch_settings l where l.id;
  select count(*) into q_total from public.launch_queue();
  select count(*) into tagged from public.launch_queue() x join public.waitlist_queue q on q.waitlist_id = x.waitlist_id where q.utm_source is not null;
  select array_agg(t.k order by t.n desc, t.k), array_agg(t.n order by t.n desc, t.k) into src, src_n
    from (select q.utm_source as k, count(*) as n from public.launch_queue() x join public.waitlist_queue q on q.waitlist_id = x.waitlist_id
          where q.utm_source is not null group by q.utm_source) t;
  select array_agg(t.k order by t.n desc, t.k), array_agg(t.n order by t.n desc, t.k) into cam, cam_n
    from (select q.utm_source || ' / ' || coalesce(q.utm_campaign, '-') as k, count(*) as n
          from public.launch_queue() x join public.waitlist_queue q on q.waitlist_id = x.waitlist_id
          where q.utm_source is not null group by 1) t;
  src_shown := public.council_hide_parts(coalesce(src_n, '{}'), tagged);
  cam_shown := public.council_hide_parts(coalesce(cam_n, '{}'), tagged);
  out := jsonb_build_object(
    'settings', jsonb_build_object('referral_bonus', s.referral_bonus, 'referral_cap', s.referral_cap, 'anon_hourly_limit', s.anon_hourly_limit,
                                   'placeholder', s.placeholder, 'updated_at', s.updated_at),
    'rows', (select count(*) from public.waitlist),
    'people', (select count(distinct lower(w.email)) from public.waitlist w),
    'confirmed', q_total,
    'referred', (select count(*) from public.launch_queue() x join public.waitlist_queue q on q.waitlist_id = x.waitlist_id
                 join public.waitlist rw on rw.id = q.referred_by where lower(rw.email) <> x.email_key),
    'tagged', case when tagged >= 5 or tagged = 0 then tagged end,
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source', src[i], 'people', src_shown[i]) order by i) from generate_subscripts(src, 1) i), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('campaign', cam[i], 'people', cam_shown[i]) order by i) from generate_subscripts(cam, 1) i), '[]'::jsonb),
    'leaderboard', coalesce((select jsonb_agg(jsonb_build_object('code', x.code, 'referrals', x.referrals, 'place', x.place) order by x.referrals desc, x.place)
                             from (select * from public.launch_queue() y where y.referrals > 0 order by y.referrals desc, y.place limit 20) x), '[]'::jsonb),
    'daily', (select jsonb_agg(jsonb_build_object('day', d::date,
                  'joined', (select count(*) from public.waitlist w where (w.created_at at time zone 'Europe/London')::date = d::date),
                  'confirmed', (select count(*) from public.waitlist w where (w.confirmed_at at time zone 'Europe/London')::date = d::date)) order by d desc)
              from generate_series((now() at time zone 'Europe/London')::date - 29, (now() at time zone 'Europe/London')::date, interval '1 day') d));
  perform public.admin_log('launch_viewed', 'waitlist', null, 'Viewed in the admin console', '{}'::jsonb);
  return out;
end;
$$;

create function test.launch_public_count_0042()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when n >= 5 then (n / 5 * 5)::integer end
  from (select count(distinct lower(w.email)) as n from public.waitlist w where w.confirmed_at is not null) x
$$;

-- ---------------------------------------------------------------------------------------------------
-- 1. Same answers
-- ---------------------------------------------------------------------------------------------------
\o /dev/null
select set_config('request.jwt.claim.sub', loadtest.uid(1)::text, false);   -- the seeded admin
do $$
declare
  today date := (now() at time zone 'utc')::date;
  w record;
  a jsonb;
  b jsonb;
begin
  perform test.ok((select count(*) from public.analytics_events) > 1000, 'the seeded usage statistics are there');
  for w in select * from (values (null::date, null::date, 'the last 30 days'), (today - 6, today, 'the last 7 days'),
                                 (today - 364, today, 'a year'), (today - 200, today - 150, 'an older period'),
                                 (today + 10, today + 20, 'a period with no events')) v(f, t, label) loop
    a := test.admin_insights_0047(w.f, w.t);
    b := public.admin_insights(w.f, w.t);
    perform test.ok(a = b, 'admin_insights() as before: ' || w.label);
    perform test.ok(public.analytics_segments_all(coalesce(w.f, today - 29), coalesce(w.t, today)) =
      jsonb_build_object('species', public.analytics_segments(coalesce(w.f, today - 29), coalesce(w.t, today), 'species'),
                         'place', public.analytics_segments(coalesce(w.f, today - 29), coalesce(w.t, today), 'place'),
                         'locale', public.analytics_segments(coalesce(w.f, today - 29), coalesce(w.t, today), 'locale')),
      'analytics_segments_all() = the three analytics_segments(): ' || w.label);
  end loop;
  perform test.ok(jsonb_array_length(public.admin_insights(today - 364, today) -> 'segments' -> 'place') > 1, 'the segments compared have rows');
  perform test.ok(public.admin_insights(today + 10, today + 20) -> 'segments' = '{"species": [], "place": [], "locale": []}'::jsonb, 'no events: empty segments');
  perform test.ok(test.admin_launch_overview_0042() = public.admin_launch_overview(), 'admin_launch_overview() as before');
  perform test.ok(jsonb_array_length(public.admin_launch_overview() -> 'leaderboard') > 0 and (public.admin_launch_overview() ->> 'confirmed')::integer > 0,
                  'the Launch tab compared has a queue and a leaderboard');
  perform test.ok(test.launch_public_count_0042() is not distinct from public.launch_public_count() and public.launch_public_count() > 0,
                  'launch_public_count() as before');
end $$;

-- Below 5 confirmed addresses the counter is still null; duplicates in other letter cases still count once.
do $$
declare before integer;
begin
  create temp table keep_conf as select id, confirmed_at from public.waitlist;
  update public.waitlist set confirmed_at = null;
  update public.waitlist set confirmed_at = now() where id in (select id from public.waitlist order by id limit 4);
  perform test.ok(public.launch_public_count() is null and test.launch_public_count_0042() is null, 'under 5 confirmed: null, as before');
  update public.waitlist w set confirmed_at = now() from (select id from public.waitlist order by id offset 4 limit 7) x where x.id = w.id;
  perform test.ok(public.launch_public_count() = test.launch_public_count_0042(), 'just over 5 confirmed: as before');
  update public.waitlist w set confirmed_at = k.confirmed_at from keep_conf k where k.id = w.id;
  drop table keep_conf;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 2. Who may call them
-- ---------------------------------------------------------------------------------------------------
do $$ begin
  perform test.ok(has_function_privilege('authenticated', 'public.admin_insights(date, date)', 'execute'), 'admin_insights: authenticated may call (checks admin itself)');
  perform test.ok(not has_function_privilege('anon', 'public.admin_insights(date, date)', 'execute'), 'admin_insights: anon may not');
  perform test.ok(has_function_privilege('authenticated', 'public.admin_launch_overview()', 'execute'), 'admin_launch_overview: authenticated may call (checks admin itself)');
  perform test.ok(not has_function_privilege('anon', 'public.admin_launch_overview()', 'execute'), 'admin_launch_overview: anon may not');
  perform test.ok(has_function_privilege('anon', 'public.launch_public_count()', 'execute'), 'launch_public_count: open to the public page');
  perform test.ok(not has_function_privilege('anon', 'public.analytics_segments_all(date, date)', 'execute')
              and not has_function_privilege('authenticated', 'public.analytics_segments_all(date, date)', 'execute')
              and not has_function_privilege('public', 'public.analytics_segments_all(date, date)', 'execute')
              and has_function_privilege('service_role', 'public.analytics_segments_all(date, date)', 'execute')
                = has_function_privilege('service_role', 'public.analytics_segments(date, date, text)', 'execute'),
                  'analytics_segments_all: closed to anon, authenticated and the public, like analytics_segments');
  perform test.ok(not exists (select 1 from pg_proc p where p.oid = 'public.analytics_segments_all(date, date)'::regprocedure and p.prosecdef),
                  'analytics_segments_all: not security definer, like analytics_segments');
  perform test.ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
                   where p.oid in ('public.admin_insights(date, date)'::regprocedure, 'public.admin_launch_overview()'::regprocedure,
                                   'public.launch_public_count()'::regprocedure)), 'the rewritten functions: security definer, empty search_path, as before');
end $$;

select set_config('request.jwt.claim.sub', loadtest.uid(5)::text, false);   -- a signed-in account, not an admin
set role authenticated;
select test.expect_error('select public.admin_insights(null, null)', 'not_admin', 'admin_insights: a non-admin is refused');
select test.expect_error('select public.admin_launch_overview()', 'not_admin', 'admin_launch_overview: a non-admin is refused');
select test.expect_error('select public.analytics_segments_all(current_date - 29, current_date)', '42501', 'analytics_segments_all: refused to a signed-in account');
reset role;
select set_config('request.jwt.claim.sub', '', false);
set role authenticated;
select test.expect_error('select public.admin_insights(null, null)', 'not_signed_in', 'admin_insights: signed out is refused');
reset role;
set role anon;
select test.ok(public.launch_public_count() > 0, 'launch_public_count: anon gets the count');
reset role;

-- ---------------------------------------------------------------------------------------------------
-- 3. Indexes, settings, launch_status()
-- ---------------------------------------------------------------------------------------------------
do $$
declare
  ix text;
  fn regprocedure;
begin
  foreach ix in array array['email_events_send_idx', 'scheduled_sends_waitlist_idx', 'certificates_attempt_idx', 'live_moments_done_by_idx',
      'live_pings_user_idx', 'live_swaps_from_idx', 'live_swaps_to_idx', 'household_invites_creator_idx', 'household_invites_used_by_idx',
      'pilot_members_code_idx', 'scheduled_sends_sending_idx', 'scheduled_sends_created_idx', 'email_events_created_idx',
      'analytics_events_opened_idx', 'analytics_events_day_install_idx'] loop
    perform test.ok(to_regclass('public.' || ix) is not null, 'index ' || ix);
  end loop;
  foreach fn in array array['public.launch_status(text)', 'public.launch_queue()', 'public.pilot_report_counts()', 'public.pilot_snapshot_current()',
      'public.admin_pilot_report()', 'public.admin_pilot_snapshots()', 'public.email_reminder_candidates()', 'public.admin_launch_overview()',
      'public.admin_insights(date, date)', 'public.analytics_segments_all(date, date)']::regprocedure[] loop
    perform test.ok((select p.proconfig @> array['jit=off'] from pg_proc p where p.oid = fn), 'jit off: ' || fn::text);
  end loop;
  perform test.ok((select p.provolatile = 'v' and p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
                   where p.oid = 'public.launch_status(text)'::regprocedure), 'launch_status: still volatile, security definer, empty search_path (0049)');
  perform test.ok(has_function_privilege('anon', 'public.launch_status(text)', 'execute'), 'launch_status: still open to the public key');
end $$;

-- 0049's limit, unchanged: a confirmed sign-up's key answers 30 times in a minute, then too_many_requests.
create temp table k as
  select loadtest.wkey(i) as key from generate_series(1, 1000) i
  where exists (select 1 from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id
                where q.key_hashes @> array[public.launch_key_hash(loadtest.wkey(i))] and w.confirmed_at is not null)
  limit 1;
grant select on k to anon;
do $$ begin perform test.ok((select count(*) from k) = 1, 'a confirmed key to try'); end $$;
set role anon;
do $$
declare
  r jsonb;
  i integer;
begin
  for i in 1 .. 30 loop r := public.launch_status((select key from k)); end loop;
  perform test.ok(r ->> 'state' = 'confirmed' and (r ->> 'position')::integer >= 1, '30 calls in a minute answer the place');
end $$;
select test.expect_error($q$ select public.launch_status((select key from k)) $q$, 'too_many_requests', 'the 31st call in the minute is refused (0049)');
reset role;

\o
select 'launch_scale_check: all passed' as result;
