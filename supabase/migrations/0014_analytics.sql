-- Trial Run: first-party usage statistics for the pilot (flags.analytics). Runs after 0001 to 0005 (it reads
-- certificates, entitlements, partner invites and memberships for the counts, and uses 0005's admin roles).
-- It does not need 0006 to 0013.
--
-- What this creates
--   analytics_catalogue  the events the app may send and the only properties each may carry, with their types
--                        (the same list as www/js/app/features/analytics/catalogue.js and docs/analytics.md)
--   analytics_events     one row per event: a random install id, the UTC date (never a time of day), the event,
--                        its properties, and the species, place (one of the app's 20) and language
--   analytics_hourly     how many events arrived in each hour, for the overall rate limit (no install ids)
--   analytics_ingest()   the only way in, for anyone with the public key: strict validation and rate limits
--   analytics_forget()   deletes every row for an install id (the app calls it when someone turns statistics off)
--   analytics_purge()    deletes rows older than 13 months (run by the first batch of each hour, or by pg_cron)
--   admin_insights()     the counts for the admin console's Insights tab (admins only), and
--   admin_insights_export() which records a CSV download in the audit log
--
-- Privacy
--   Nothing here identifies a person. There is no account id, IP address, name, email, free text, exact location or
--   clock time: the install id is a random UUID made on the phone when the person agrees to usage statistics, and
--   deleted there when they withdraw (when the app also calls analytics_forget). Strings in properties can only be
--   short codes (letters, digits and _ . : - with no spaces), and only the properties listed in analytics_catalogue
--   are accepted. Nothing is sent without consent: that is enforced in the app (js/telemetry.js), because the
--   database cannot see the person's choice. Rows are kept for 13 months. docs/analytics.md has the decisions for
--   legal review.
--
-- Who can read
--   Row-level security is on for every table here. Only people in admin_users with the admin role (not moderators)
--   can read analytics_events, through the API or admin_insights(). Nobody can write except through
--   analytics_ingest() and analytics_forget(). The catalogue and the hourly counter cannot be read through the API.


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.analytics_catalogue (
  event text primary key check (event ~ '^[a-z][a-z0-9_]{1,39}$'),
  props jsonb not null default '{}'::jsonb check (jsonb_typeof(props) = 'object')
);

-- The app's 20 places (content/en/places.json and cat-places.json). Never anything finer.
create or replace function public.analytics_places()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['eng', 'sco', 'wal', 'ni', 'ie', 'fr', 'nl', 'es', 'at', 'de-ni', 'de-hb', 'de-be', 'de-nw',
               'ch-zh', 'ch-fr', 'ch-ne', 'ch-bs', 'us', 'nz', 'other'];
$$;

create table public.analytics_events (
  id         bigint generated always as identity primary key,
  install_id uuid not null,
  day        date not null default ((now() at time zone 'utc')::date),
  event      text not null references public.analytics_catalogue (event),
  props      jsonb not null default '{}'::jsonb check (jsonb_typeof(props) = 'object' and octet_length(props::text) <= 1500),
  species    text check (species in ('dog', 'cat')),
  place      text check (place = any (public.analytics_places())),
  locale     text check (locale ~ '^[a-z]{2}$')
);
create index analytics_events_day_idx on public.analytics_events (day, event);
create index analytics_events_install_idx on public.analytics_events (install_id, day);

create table public.analytics_hourly (
  hour   timestamptz primary key,
  events integer not null default 0 check (events >= 0)
);

-- The catalogue. Keep in step with www/js/app/features/analytics/catalogue.js (tests/analytics.js checks it).
-- To add an event later, insert it in a new migration.
insert into public.analytics_catalogue (event, props) values
  ('onboarding_start', '{}'),
  ('onboarding_first_action', '{"seconds":"int"}'),
  ('onboarding_done', '{"replay":"bool","saved":"bool","skipped":"bool"}'),
  ('app_opened', '{"days":"int"}'),
  ('stop_completed', '{"stop":"int"}'),
  ('skill_level', '{"skill":"id","level":"id"}'),
  ('lesson_card_completed', '{"lesson":"int","card":"int","kind":"id"}'),
  ('lesson_completed', '{"lesson":"int"}'),
  ('review_done', '{"count":"int","right":"int"}'),
  ('game_finished', '{"game":"id","score":"int"}'),
  ('test_theory_done', '{"passed":"bool","score":"int"}'),
  ('test_hazard_done', '{"passed":"bool","score":"int"}'),
  ('test_reading_done', '{"passed":"bool","score":"int"}'),
  ('test_passed', '{}'),
  ('trial_started', '{"mode":"id","days":"int","species":"id"}'),
  ('trial_finished', '{"day":"int","household":"int","mode":"id","species":"id"}'),
  ('certificate_earned', '{}'),
  ('certificate_issued', '{}'),
  ('signed_in', '{}'),
  ('share_card', '{"method":"id","stops":"int","name":"bool","picture":"bool"}'),
  ('local_area_set', '{}'),
  ('local_link_opened', '{"type":"id"}'),
  ('meetup_created', '{"format":"id"}'),
  ('meetup_joined', '{}'),
  ('report_sent', '{"kind":"id"}'),
  ('paywall_shown', '{"stop":"int","gate":"id","channel":"id","market":"id","price_test":"id","variant":"id"}'),
  ('price_test_assigned', '{"test":"id","variant":"id"}'),
  ('purchase_started', '{"pass":"id","channel":"id","market":"id","variant":"id"}'),
  ('purchase_completed', '{"pass":"id","channel":"id","market":"id"}'),
  ('purchase_restored', '{"pass":"id","channel":"id"}'),
  ('partner_invite_opened', '{}'),
  ('partner_joined', '{}'),
  ('partner_sharing', '{"on":"bool"}'),
  ('ai_consent', '{"granted":"bool","version":"id"}'),
  ('ai_consent_later', '{}'),
  ('ai_question', '{"result":"id","safety":"id","turn":"int"}'),
  ('ai_answer_reported', '{"reason":"id"}'),
  ('insurer_guide_opened', '{"from":"id"}'),
  ('insurer_shared', '{"insurer":"id"}'),
  ('insurer_withdrawn', '{"insurer":"id"}'),
  ('sim_session_start', '{"mode":"id","difficulty":"id","keyDay":"int","ageWeeks":"num","session":"int","indicators":"id","input":"id"}'),
  ('sim_session_end', '{"simMinutes":"int","realSeconds":"int","reason":"id"}'),
  ('sim_scene_summary', '{"accidents":"int","hiddenAccidents":"int","trips":"int","tripsInWindow":"int","meals":"int","naps":"int","aloneSessions":"int","maxAloneMinutes":"int","nightWakings":"int","nightCalm":"int","minutes":"int"}'),
  ('sim_scene_extra', '{"hints":"int","undos":"int"}'),
  ('sim_accident', '{"ageWeeks":"num","minutesSinceTrip":"int","signalled":"bool","cause":"id","punished":"bool","hidden":"bool"}'),
  ('sim_decision', '{"id":"id","grade":"id","expired":"bool","seconds":"int"}'),
  ('sim_vet_call', '{"situation":"id","needed":"bool"}'),
  ('sim_mark', '{"result":"id","timingAssist":"bool"}'),
  ('sim_hint', '{"trigger":"id","level":"int","resolved":"bool"}'),
  ('sim_setting', '{"name":"id","value":"id|num"}'),
  ('sim_debrief', '{"opened":"bool","whyTaps":"int","whatIf":"bool"}'),
  ('sim_perf', '{"device":"id","fpsMedian":"num","fpsP5":"num","catchUpMs":"int"}')
;


-- ---------------------------------------------------------------------------------------------------
-- Validation
-- ---------------------------------------------------------------------------------------------------
-- One property value against its type from the catalogue: int, num, bool, id, or alternatives such as 'id|num'.
-- Numbers stay between -1,000,000 and 1,000,000; an id is a short code with no spaces (at most 40 characters), or empty.
create or replace function public.analytics_value_ok(p_type text, v jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  ty text;
  n numeric;
begin
  foreach ty in array string_to_array(coalesce(p_type, ''), '|') loop
    if ty in ('int', 'num') and jsonb_typeof(v) = 'number' then
      n := (v #>> '{}')::numeric;
      if abs(n) <= 1000000 and (ty = 'num' or n = trunc(n)) then return true; end if;
    elsif ty = 'bool' and jsonb_typeof(v) = 'boolean' then
      return true;
    elsif ty = 'id' and jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^([A-Za-z0-9][A-Za-z0-9_.:-]{0,39})?$' then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

-- Every property is listed for the event and has the right type.
create or replace function public.analytics_props_ok(p_spec jsonb, p_props jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(p_spec ? e.key and public.analytics_value_ok(p_spec ->> e.key, e.value)), true)
  from jsonb_each(p_props) e;
$$;


-- ---------------------------------------------------------------------------------------------------
-- In and out
-- ---------------------------------------------------------------------------------------------------
-- Deletes events older than 13 months and old hourly counts. Returns the number of events deleted.
create or replace function public.analytics_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.analytics_events e where e.day < (((now() at time zone 'utc')::date) - interval '13 months')::date;
  get diagnostics n = row_count;
  delete from public.analytics_hourly h where h.hour < now() - interval '2 days';
  return n;
end;
$$;

-- Saves a batch of events from one install. p_events is a JSON array of 1 to 50 objects
-- { name, props, species, place, locale } (only those keys). Returns how many were saved: an event that is not in
-- the catalogue, has a property that is not listed for it, a value of the wrong type, or an unknown species, place
-- or language is left out. Rate limits: 500 events a day per install, 20,000 an hour in all.
-- Errors: invalid_input (not a batch of 1 to 50, too large, no install id), too_many_requests.
create or replace function public.analytics_ingest(p_install uuid, p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
  n_in integer;
  used integer;
  hour_total integer;
  ev jsonb;
  spec jsonb;
  props jsonb;
  sp text;
  pl text;
  lo text;
  saved integer := 0;
begin
  if p_install is null or p_events is null or jsonb_typeof(p_events) <> 'array' then raise exception 'invalid_input'; end if;
  n_in := jsonb_array_length(p_events);
  if n_in < 1 or n_in > 50 or octet_length(p_events::text) > 40000 then raise exception 'invalid_input'; end if;
  -- One batch per install at a time, so two batches cannot both slip under the daily limit.
  perform pg_advisory_xact_lock(hashtext('trialrun.analytics:' || p_install::text));
  select count(*) into used from public.analytics_events e where e.install_id = p_install and e.day = today;
  if used + n_in > 500 then raise exception 'too_many_requests'; end if;
  insert into public.analytics_hourly as h (hour, events) values (date_trunc('hour', now()), n_in)
    on conflict (hour) do update set events = h.events + excluded.events
    returning h.events into hour_total;
  if hour_total > 20000 then raise exception 'too_many_requests'; end if;
  if hour_total = n_in then perform public.analytics_purge(); end if;   -- the first batch of each hour tidies up

  for ev in select x.value from jsonb_array_elements(p_events) x loop
    continue when jsonb_typeof(ev) <> 'object';
    continue when exists (select 1 from jsonb_object_keys(ev) k where k not in ('name', 'props', 'species', 'place', 'locale'));
    continue when jsonb_typeof(ev -> 'name') is distinct from 'string';
    select c.props into spec from public.analytics_catalogue c where c.event = ev ->> 'name';
    continue when spec is null;
    props := coalesce(ev -> 'props', '{}'::jsonb);
    continue when jsonb_typeof(props) <> 'object' or octet_length(props::text) > 1500 or not public.analytics_props_ok(spec, props);
    continue when (ev ? 'species' and jsonb_typeof(ev -> 'species') <> 'string')
               or (ev ? 'place' and jsonb_typeof(ev -> 'place') <> 'string')
               or (ev ? 'locale' and jsonb_typeof(ev -> 'locale') <> 'string');
    sp := ev ->> 'species'; pl := ev ->> 'place'; lo := ev ->> 'locale';
    continue when (sp is not null and sp not in ('dog', 'cat'))
               or (pl is not null and not (pl = any (public.analytics_places())))
               or (lo is not null and lo !~ '^[a-z]{2}$');
    insert into public.analytics_events (install_id, day, event, props, species, place, locale)
      values (p_install, today, ev ->> 'name', props, sp, pl, lo);
    saved := saved + 1;
  end loop;
  return saved;
end;
$$;

-- Deletes everything sent from one install (the app calls it when someone turns usage statistics off). Only the
-- phone knows its random install id. Returns the number of rows deleted.
create or replace function public.analytics_forget(p_install uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if p_install is null then raise exception 'invalid_input'; end if;
  delete from public.analytics_events e where e.install_id = p_install;
  get diagnostics n = row_count;
  return n;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The admin console's Insights tab (admins only)
-- ---------------------------------------------------------------------------------------------------
-- Installs that sent an event (optionally with one property equal to a value) between two dates.
create or replace function public.analytics_installs(p_from date, p_to date, p_event text, p_key text default null, p_value text default null)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(distinct e.install_id)::integer from public.analytics_events e
  where e.day between p_from and p_to and e.event = p_event and (p_key is null or e.props ->> p_key = p_value);
$$;

-- How many times an event was sent between two dates (optionally with one property equal to a value).
create or replace function public.analytics_count(p_from date, p_to date, p_event text, p_key text default null, p_value text default null)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from public.analytics_events e
  where e.day between p_from and p_to and e.event = p_event and (p_key is null or e.props ->> p_key = p_value);
$$;

-- The funnel by species, place or language. Each install counts once, under the value it sent most often. Groups of
-- fewer than 3 installs are merged into one row, '_small', so a rare place cannot single anyone out.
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
           bool_or(e.event = 'stop_completed' and e.props ->> 'stop' = '1') as first_stop,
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

-- Everything the Insights tab shows, for the dates from p_from to p_to (UTC days, both included; at most 400 days;
-- by default the last 30). Counts only: no install ids leave this function. Errors: not_signed_in, not_admin,
-- invalid_input.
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
      jsonb_build_object('step', 'first_stop', 'installs', public.analytics_installs(f, t, 'stop_completed', 'stop', '1')),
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
               exists (select 1 from public.analytics_events x where x.install_id = c.install_id and x.event = 'app_opened' and x.props ->> 'days' = '7') as d7
        from c)
      select jsonb_build_object('cohort', count(*),
        'd1_eligible', count(*) filter (where d0 <= today - 1), 'd1', count(*) filter (where d0 <= today - 1 and d1),
        'd7_eligible', count(*) filter (where d0 <= today - 7), 'd7', count(*) filter (where d0 <= today - 7 and d7)) from back),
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

-- Records a CSV download of the Insights counts in the audit log (the file is made in the browser).
create or replace function public.admin_insights_export(p_from date, p_to date, p_rows integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  if p_from is null or p_to is null or p_rows is null or p_rows < 0 or p_rows > 100000 then raise exception 'invalid_input'; end if;
  perform public.admin_log('export_insights_csv', 'export', 'insights_csv', 'Insights counts (aggregates only)',
    jsonb_build_object('rows', p_rows, 'from', p_from, 'to', p_to));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Row-level security and permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.analytics_catalogue enable row level security;
alter table public.analytics_events    enable row level security;
alter table public.analytics_hourly    enable row level security;

revoke all on public.analytics_catalogue, public.analytics_events, public.analytics_hourly from public, anon, authenticated;
-- Admins (not moderators) may read the events; nobody may write them except through the functions above.
grant select on public.analytics_events to authenticated;
create policy "analytics: admins read" on public.analytics_events for select to authenticated
  using ((select public.my_admin_role()) = 'admin');

revoke execute on function public.analytics_places(), public.analytics_value_ok(text, jsonb), public.analytics_props_ok(jsonb, jsonb),
  public.analytics_purge(), public.analytics_ingest(uuid, jsonb), public.analytics_forget(uuid),
  public.analytics_installs(date, date, text, text, text), public.analytics_count(date, date, text, text, text),
  public.analytics_segments(date, date, text), public.admin_insights(date, date), public.admin_insights_export(date, date, integer)
  from public, anon, authenticated;
grant execute on function public.analytics_ingest(uuid, jsonb), public.analytics_forget(uuid) to anon, authenticated;
-- Both check admin_users themselves (admin role only).
grant execute on function public.admin_insights(date, date), public.admin_insights_export(date, date, integer) to authenticated;
-- analytics_places is used by a check constraint and the functions above, which run as their owner.

-- Optional: a nightly purge as well (needs pg_cron; the first batch of each hour already runs it). Left commented
-- out, like the others:
-- select cron.schedule('trialrun-analytics-13-months', '17 4 * * *', $$ select public.analytics_purge(); $$);
-- To stop it later: select cron.unschedule('trialrun-analytics-13-months');
