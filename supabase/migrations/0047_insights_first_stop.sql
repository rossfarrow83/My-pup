-- 0047: two fixes to the Insights tab's counts (admin_insights), from the pilot dry run (docs/pilot-dryrun.md, open
-- issues 4 and 7; docs/analytics.md, "The Insights tab"). Counts only, from the events already collected: no new event,
-- property or personal data.
--
-- 1. The funnel's second step, "started the course" (key first_stop, kept for the CSV and older dashboards), counted
--    only installs that finished Road stop 1. Stop 1 of every course is a chooser (the breed matcher, or the kitten
--    course's "What kind of cat?" quiz) plus lessons 1 and 2, and the chooser can be left for later, so someone who did
--    the lessons but not the quiz showed as stopping before stop 1. The step now counts installs that finished stop 1
--    OR finished both of its lessons (lesson_completed 1 and 2), in the funnel and in its splits by species, place and
--    language (analytics_segments).
-- 2. Day-7 return is exactly day 7 (app_opened with days 7) and stays so. Next to it, retention.d1_7: of the same
--    installs (day 0 in the range, day 7 already come), those that came back on ANY day from 1 to 7 (app_opened days 1
--    to 7). The research plan says which one it reads.
--
-- The functions are replaced with the same signatures, so their grants (0014: admin_insights to authenticated, checked
-- inside for the admin role; analytics_segments to nobody) stay; the new helper gets the same treatment as
-- analytics_installs (no one may call it directly). Tested by supabase/tests/insights_funnel_check.sql.

-- Installs that started the course between two dates: finished stop 1, or both of stop 1's lessons.
create or replace function public.analytics_first_stop(p_from date, p_to date)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from (
    select e.install_id from public.analytics_events e
    where e.day between p_from and p_to
      and ((e.event = 'stop_completed' and e.props ->> 'stop' = '1') or (e.event = 'lesson_completed' and e.props ->> 'lesson' in ('1', '2')))
    group by e.install_id
    having bool_or(e.event = 'stop_completed')
        or count(distinct e.props ->> 'lesson') filter (where e.event = 'lesson_completed') = 2) x;
$$;

-- The funnel by species, place or language (as in 0014; the first_stop step as above).
create or replace function public.analytics_segments(p_from date, p_to date, p_dim text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with per as (
    select e.install_id,
           mode() within group (order by case p_dim when 'species' then e.species when 'place' then e.place else e.locale end) as k,
           bool_or(e.event = 'onboarding_start') as onboarding,
           (bool_or(e.event = 'stop_completed' and e.props ->> 'stop' = '1')
            or (bool_or(e.event = 'lesson_completed' and e.props ->> 'lesson' = '1') and bool_or(e.event = 'lesson_completed' and e.props ->> 'lesson' = '2'))) as first_stop,
           bool_or(e.event = 'lesson_completed') as lesson,
           bool_or(e.event = 'test_passed') as test,
           bool_or(e.event = 'trial_finished') as trial,
           bool_or(e.event = 'certificate_earned') as certificate,
           bool_or(e.event = 'purchase_completed') as purchase
    from public.analytics_events e where e.day between p_from and p_to group by e.install_id),
  grp as (
    select coalesce(k, 'unknown') as k, count(*) as installs, count(*) filter (where onboarding) as onboarding,
           count(*) filter (where first_stop) as first_stop, count(*) filter (where lesson) as lesson,
           count(*) filter (where test) as test, count(*) filter (where trial) as trial,
           count(*) filter (where certificate) as certificate, count(*) filter (where purchase) as purchase
    from per group by 1),
  merged as (
    select case when installs < 3 then '_small' else k end as k, sum(installs)::integer as installs, sum(onboarding)::integer as onboarding,
           sum(first_stop)::integer as first_stop, sum(lesson)::integer as lesson, sum(test)::integer as test, sum(trial)::integer as trial,
           sum(certificate)::integer as certificate, sum(purchase)::integer as purchase
    from grp group by 1)
  select coalesce(jsonb_agg(to_jsonb(m) order by (m.k = '_small'), m.installs desc, m.k), '[]'::jsonb) from merged m;
$$;

-- Everything the Insights tab shows (as in 0014, with the two changes above).
create or replace function public.admin_insights(p_from date default null, p_to date default null)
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

revoke execute on function public.analytics_first_stop(date, date), public.analytics_segments(date, date, text) from public, anon, authenticated;
revoke execute on function public.admin_insights(date, date) from public, anon;
grant execute on function public.admin_insights(date, date) to authenticated;
