-- Trial Run: the second security review's open recommendations (docs/security-review-2.md, "Accepted, or for the
-- owner to decide"), acted on. Run after 0001 to 0048. No new table and no new flag. Checked by
-- supabase/tests/secreview3_check.sql.
--
--   1. launch_status() (0042): the queue is worked out once per call, not twice, with exactly the same answers; and a
--      status key's sign-up may ask at most 30 times a minute (two new columns on waitlist_queue count the calls).
--   2. admin_pilot_surveys() (0043): dates only (no times) for when a survey was started and finished, and no locale on
--      any response: the languages come only as counts per pilot group.
--   3. retention_control and retention_settings (0021, 0045), and the run log and inventory beside them: the service
--      role may no longer insert, update, delete or truncate them, so only the functions change them (as the owner).


-- ---------------------------------------------------------------------------------------------------
-- 1. launch_status(): the queue once per call, and a per-sign-up limit
-- ---------------------------------------------------------------------------------------------------
-- The calls a sign-up's status keys made in the current minute. Counters only: no key, no address, no time beyond the
-- start of the minute. Deleted with the sign-up (the row is waitlist_queue's).
alter table public.waitlist_queue
  add column status_window timestamptz,
  add column status_calls  smallint not null default 0 check (status_calls between 0 and 1000);
comment on column public.waitlist_queue.status_calls is 'launch_status() calls in the minute from status_window (0049): at most 30 a minute per sign-up.';

-- Same name, argument and answers as 0042. Changes: volatile (it now counts the call); the queue is worked out once
-- (the total is a window count over the same rows); and once a confirmed sign-up's keys have asked 30 times in a
-- minute, the next calls that minute fail with 'too_many_requests' (join.html shows its "could not check" line) until
-- the minute is over. The limit is counted per sign-up (all its keys together), only for confirmed keys: an unknown,
-- malformed or unconfirmed key still answers "pending" without touching any row, so the answer never says whether a
-- key exists.
create or replace function public.launch_status(p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  s public.launch_settings%rowtype;
  e text;
  wid uuid;
  conf timestamptz;
  calls integer;
  me record;
  rule jsonb;
begin
  select * into s from public.launch_settings l where l.id;
  rule := jsonb_build_object('bonus', coalesce(s.referral_bonus, 0), 'cap', coalesce(s.referral_cap, 0), 'placeholder', coalesce(s.placeholder, true));
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{40,64}$' then return rule || jsonb_build_object('state', 'pending'); end if;
  select lower(w.email), w.confirmed_at, q.waitlist_id into e, conf, wid
    from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id
    where q.key_hashes @> array[public.launch_key_hash(p_key)] limit 1;
  if e is null or conf is null then return rule || jsonb_build_object('state', 'pending'); end if;
  -- The limit: a new minute starts the count again. Over the limit the error rolls the count back, so it stays at 30.
  update public.waitlist_queue q set
      status_calls  = case when q.status_window is null or q.status_window <= now() - interval '1 minute' then 1 else least(q.status_calls + 1, 1000) end,
      status_window = case when q.status_window is null or q.status_window <= now() - interval '1 minute' then now() else q.status_window end
    where q.waitlist_id = wid
    returning q.status_calls into calls;
  if calls > 30 then raise exception 'too_many_requests'; end if;
  -- The queue, once: this address's row, with the number of rows beside it.
  select x.place, x.referrals, x.total into me
    from (select y.email_key, y.place, y.referrals, (count(*) over ())::integer as total from public.launch_queue() y) x
    where x.email_key = e;
  if not found then return rule || jsonb_build_object('state', 'pending'); end if;
  return rule || jsonb_build_object('state', 'confirmed', 'referrals', me.referrals,
    'position', case when me.total >= 5 then me.place end, 'total', case when me.total >= 5 then me.total end);
end;
$$;
-- create or replace keeps 0042's grants: anon, authenticated and service_role may run it.


-- ---------------------------------------------------------------------------------------------------
-- 2. admin_pilot_surveys(): dates only, and the language only as counts per group
-- ---------------------------------------------------------------------------------------------------
-- In a pilot group of a handful of people, a time to the second or a German or Welsh answer could point at one person.
-- Each row now has started_on and completed_on (the date in UTC, or null) instead of started_at and completed_at, and
-- no locale. "locales" gives the count of surveys per pilot group and language instead: [{ cohort_id, cohort, locale,
-- surveys }]. Everything else is as 0043 had it (admins only, logged, no free text, no account).
create or replace function public.admin_pilot_surveys(p_cohort uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  perform public.admin_log('pilot_surveys_viewed', 'pilot_cohort', p_cohort::text, 'Viewed in the admin console', '{}'::jsonb);
  return jsonb_build_object('generated_at', now(),
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('respondent', x.respondent, 'cohort_id', x.cohort_id, 'cohort', x.label, 'survey', x.survey,
               'answers', x.answers, 'quote_consent', x.quote_consent, 'has_free_text', x.free_text <> '{}'::jsonb,
               'started_on', (x.started_at at time zone 'UTC')::date, 'completed_on', (x.completed_at at time zone 'UTC')::date)
               order by x.respondent, x.survey), '[]'::jsonb)
      from (select dense_rank() over (order by md5(r.user_id::text || r2.salt)) as respondent, r.cohort_id, k.label, r.survey, r.answers,
                   r.quote_consent, r.free_text, r.started_at, r.completed_at
            from public.pilot_survey_responses r
            cross join (select gen_random_uuid()::text as salt) r2
            left join public.pilot_cohorts k on k.id = r.cohort_id
            where p_cohort is null or r.cohort_id = p_cohort) x),
    'locales', (
      select coalesce(jsonb_agg(jsonb_build_object('cohort_id', y.cohort_id, 'cohort', y.label, 'locale', y.locale, 'surveys', y.n)
               order by y.label nulls last, y.locale), '[]'::jsonb)
      from (select r.cohort_id, k.label, r.locale, count(*)::integer as n
            from public.pilot_survey_responses r
            left join public.pilot_cohorts k on k.id = r.cohort_id
            where p_cohort is null or r.cohort_id = p_cohort
            group by r.cohort_id, k.label, r.locale) y));
end;
$$;
-- create or replace keeps 0043's grant (authenticated; the function checks the admin role itself).


-- ---------------------------------------------------------------------------------------------------
-- 3. Retention: only the functions change the switch, the periods, the run log and the inventory
-- ---------------------------------------------------------------------------------------------------
-- The service role bypasses row-level security and holds Supabase's default grants, so it could update
-- retention_control (the switch) directly although it may not run retention_switch(). No Worker writes these tables;
-- run_retention() (the one retention function the service role may run) writes the run log as the function's owner,
-- and retention_switch() and the admin functions do the same, so they keep working. Reading is left as it was.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.retention_control, public.retention_settings,
      public.retention_runs, public.retention_inventory from service_role;
  end if;
end $$;
