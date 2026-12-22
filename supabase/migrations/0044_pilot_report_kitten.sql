-- 0044: the pilot dry run's fix to the weekly pilot report (docs/pilot-dryrun.md). Run after 0018_pilot.sql and
-- 0043_pilot_surveys.sql: 0043 renamed 0018's report to admin_pilot_report_before_surveys and wraps it to add the
-- survey counts, so this replaces that inner function and the survey wrapper keeps working.
--
-- admin_pilot_report() counted a member as having started the trial from the puppy's trial (progress.state trial,
-- road.trialDone) and the realistic puppy simulation (sim.phase). The kitten course keeps its own trial in
-- state.cat.trial (the hour-by-hour and live kitten trials) and state.cat.ksim (the realistic kitten trial, kitSim):
-- while a kitten trial ran, its member showed as not started; only once it finished did road.trialDone count them.
-- This replaces the function with the same body and those two places added. Nothing else changes: the same
-- arguments, the same answer, admins only (require_admin), and the same grants (re-stated below).

create or replace function public.admin_pilot_report_before_surveys()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  perform public.require_admin('admin');
  with mem as (
    select m.cohort_id, m.user_id, m.joined_at, p.state,
           p.user_id is not null as synced,
           coalesce(p.state #>> '{trial,status}' in ('running', 'done'), false)
             or coalesce(p.state #>> '{road,trialDone}' = 'true', false)
             or coalesce(p.state #>> '{sim,phase}' not in ('idle'), false)
             -- the kitten course keeps its trial in cat.trial (hour by hour and live) and cat.ksim (kitSim): a kitten
             -- trial still running was not counted as started (found by the pilot dry run, docs/pilot-dryrun.md)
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

-- Called only through admin_pilot_report() (0043), as 0043 left it.
revoke execute on function public.admin_pilot_report_before_surveys() from public, anon, authenticated;
