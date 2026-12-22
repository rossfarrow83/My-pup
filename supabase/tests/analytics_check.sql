-- Checks 0014_analytics.sql on a local PostgreSQL: the strict ingest (catalogue, properties, context, batch size),
-- the rate limits, forgetting an install, the 13-month purge, who can read what, and the Insights counts.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, every migration and word-filter.sql, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e000000-0000-0000-0000-0000000000a1'
\set MOD '0e000000-0000-0000-0000-0000000000a2'
\set U   '0f000000-0000-0000-0000-0000000000a1'
\set I1  'a0000000-0000-4000-8000-000000000001'
\set I2  'a0000000-0000-4000-8000-000000000002'
\set I3  'a0000000-0000-4000-8000-000000000003'
\set I4  'a0000000-0000-4000-8000-000000000004'
\set IX  'a0000000-0000-4000-8000-0000000000ff'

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
create function test.as_user(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false) $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'), (:'U', 'una@example.com');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');

\echo '--- the catalogue matches the app'
select test.ok((select count(*) from public.analytics_catalogue) >= 50, 'the catalogue is seeded');
select test.ok((select props from public.analytics_catalogue where event = 'onboarding_first_action') = '{"seconds": "int"}'::jsonb, 'events carry their property types');

\echo '--- sending events with the public key'
set role anon;
select test.as_user('');
select test.ok(public.analytics_ingest(:'I1', '[
  {"name": "onboarding_start", "props": {}, "species": "dog", "place": "sco", "locale": "en"},
  {"name": "onboarding_first_action", "props": {"seconds": 14}, "species": "dog", "place": "sco", "locale": "en"},
  {"name": "app_opened", "props": {"days": 0}, "species": "dog", "place": "sco", "locale": "en"},
  {"name": "stop_completed", "props": {"stop": 1}, "species": "dog", "place": "sco", "locale": "en"},
  {"name": "sim_accident", "props": {"ageWeeks": 9.5, "signalled": true, "cause": "late", "punished": false}}
]'::jsonb) = 5, 'a valid batch is saved in full');
select test.ok(public.analytics_ingest(:'I1', '[
  {"name": "made_up_event", "props": {}},
  {"name": "lesson_completed", "props": {"lesson": 2, "email": "una@example.com"}},
  {"name": "lesson_completed", "props": {"lesson": "two"}},
  {"name": "lesson_completed", "props": {"lesson": 2.5}},
  {"name": "skill_level", "props": {"skill": "Una Smith", "level": "good"}},
  {"name": "skill_level", "props": {"skill": "una@example.com", "level": "good"}},
  {"name": "skill_level", "props": {"skill": "feeding", "level": "this is far too long to be a short code at all, really"}},
  {"name": "lesson_completed", "props": {"lesson": 99999999}},
  {"name": "lesson_completed", "props": {"lesson": 2}, "place": "EH3 5LR"},
  {"name": "lesson_completed", "props": {"lesson": 2}, "species": "ferret"},
  {"name": "lesson_completed", "props": {"lesson": 2}, "locale": "english"},
  {"name": "lesson_completed", "props": {"lesson": 2}, "user_id": "0f000000-0000-0000-0000-0000000000a1"},
  {"name": "lesson_completed", "props": [1, 2]},
  "lesson_completed",
  {"name": "lesson_completed", "props": {"lesson": 2}, "species": "dog", "place": "sco", "locale": "en"}
]'::jsonb) = 1, 'only the one valid event of fifteen is saved: unknown events, unlisted properties, wrong types, free text, emails, odd places, extra fields are refused');
select test.expect_error($$ select public.analytics_ingest(null, '[{"name": "onboarding_start"}]') $$, 'invalid_input', 'an install id is required');
select test.expect_error($$ select public.analytics_ingest('a0000000-0000-4000-8000-000000000001', '{"name": "onboarding_start"}') $$, 'invalid_input', 'events come as a list');
select test.expect_error($$ select public.analytics_ingest('a0000000-0000-4000-8000-000000000001', '[]') $$, 'invalid_input', 'an empty batch is refused');
select test.expect_error($$ select public.analytics_ingest('a0000000-0000-4000-8000-000000000001',
  (select jsonb_agg('{"name": "onboarding_start"}'::jsonb) from generate_series(1, 51))) $$, 'invalid_input', 'at most 50 events a batch');
select test.expect_error($$ select * from public.analytics_events $$, '42501', 'the public key cannot read events');
select test.expect_error($$ insert into public.analytics_events (install_id, event) values ('a0000000-0000-4000-8000-000000000001', 'onboarding_start') $$, '42501', 'or write them directly');
select test.expect_error($$ select * from public.analytics_catalogue $$, '42501', 'or read the catalogue');
select test.expect_error($$ select * from public.analytics_hourly $$, '42501', 'or the hourly counts');
select test.expect_error($$ select public.analytics_purge() $$, '42501', 'or run the purge');
select test.expect_error($$ select public.admin_insights() $$, '42501', 'or read the Insights counts');
reset role;
select test.ok((select count(*) from public.analytics_events) = 6, 'six events stored');
select test.ok(not exists (select 1 from public.analytics_events where props::text ~ '@|Una|EH3'), 'nothing personal reached the table');
select test.ok((select bool_and(day = (now() at time zone 'utc')::date) from public.analytics_events), 'each row keeps the UTC date only');
select test.ok(not exists (select 1 from information_schema.columns where table_name = 'analytics_events'
  and (data_type like 'timestamp%' or column_name ~ 'user|email|name|ip')), 'the events table has no timestamp, user, email, name or IP column');

\echo '--- rate limits'
set role anon;
select test.as_user('');
select public.analytics_ingest(:'I4', (select jsonb_agg('{"name": "lesson_card_completed", "props": {"lesson": 1, "card": 1}}'::jsonb) from generate_series(1, 50))) from generate_series(1, 10);
select test.expect_error($$ select public.analytics_ingest('a0000000-0000-4000-8000-000000000004', '[{"name": "onboarding_start"}]') $$, 'too_many_requests', 'an install can send at most 500 events a day');
reset role;
update public.analytics_hourly set events = 19999 where hour = date_trunc('hour', now());
set role anon;
select test.expect_error($$ select public.analytics_ingest('a0000000-0000-4000-8000-000000000002', '[{"name": "onboarding_start"}, {"name": "onboarding_start"}]') $$, 'too_many_requests', 'and everyone together at most 20,000 an hour');
reset role;
select test.ok((select events from public.analytics_hourly where hour = date_trunc('hour', now())) = 19999, 'a refused batch is not counted');
update public.analytics_hourly set events = 520 where hour = date_trunc('hour', now());
delete from public.analytics_events where install_id = :'I4';

\echo '--- forgetting an install'
set role anon;
select test.as_user('');
select public.analytics_ingest(:'IX', '[{"name": "onboarding_start"}, {"name": "app_opened", "props": {"days": 0}}]');
select test.ok(public.analytics_forget(:'IX') = 2, 'turning statistics off deletes that install''s rows');
select test.ok(public.analytics_forget(:'IX') = 0, 'and asking again finds nothing');
reset role;

\echo '--- the 13-month purge'
insert into public.analytics_events (install_id, day, event) values (:'I3', ((now() at time zone 'utc')::date - interval '14 months')::date, 'onboarding_start'),
  (:'I3', ((now() at time zone 'utc')::date - interval '12 months')::date, 'onboarding_start');
insert into public.analytics_hourly (hour, events) values (now() - interval '3 days', 5);
select test.ok(public.analytics_purge() = 1, 'events older than 13 months are deleted');
select test.ok(exists (select 1 from public.analytics_events where install_id = :'I3'), 'newer ones stay');
select test.ok(not exists (select 1 from public.analytics_hourly where hour < now() - interval '2 days'), 'old hourly counts go too');
delete from public.analytics_events where install_id = :'I3';

\echo '--- a small pilot for the Insights counts'
-- I1 (dog, Scotland) has started, acted after 14 s, opened on day 0 and finished stop 1. Add more installs, as rows
-- dated in the past (only the database owner can do that), and a return on day 1 and day 7.
insert into public.analytics_events (install_id, day, event, props, species, place, locale)
select ('b0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, (now() at time zone 'utc')::date - 10, ev, p::jsonb, sp, pl, 'en'
from generate_series(1, 6) i,
     lateral (values ('onboarding_start', '{}'), ('onboarding_first_action', '{"seconds": ' || (10 * i) || '}'), ('app_opened', '{"days": 0}'),
                     ('stop_completed', '{"stop": 1}')) v(ev, p),
     lateral (select case when i <= 4 then 'dog' else 'cat' end as sp, case when i <= 3 then 'eng' when i <= 5 then 'de-be' else 'nz' end as pl) c;
insert into public.analytics_events (install_id, day, event, props, species, place, locale)
select ('b0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, (now() at time zone 'utc')::date - 9, ev, p::jsonb, case when i <= 4 then 'dog' else 'cat' end, 'eng', 'en'
from generate_series(1, 6) i, lateral (values ('app_opened', '{"days": 1}'), ('lesson_completed', '{"lesson": 1}')) v(ev, p) where i <= 3;
insert into public.analytics_events (install_id, day, event, props, species, place, locale) values
  ('b0000000-0000-4000-8000-000000000001', (now() at time zone 'utc')::date - 3, 'app_opened', '{"days": 7}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000001', (now() at time zone 'utc')::date - 3, 'test_theory_done', '{"passed": true, "score": 40}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000002', (now() at time zone 'utc')::date - 3, 'test_theory_done', '{"passed": false, "score": 20}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000001', (now() at time zone 'utc')::date - 3, 'test_passed', '{}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000001', (now() at time zone 'utc')::date - 2, 'trial_finished', '{"day": 3, "mode": "quick"}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000001', (now() at time zone 'utc')::date - 2, 'certificate_earned', '{}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000001', (now() at time zone 'utc')::date - 2, 'paywall_shown', '{"gate": "live"}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000002', (now() at time zone 'utc')::date - 2, 'paywall_shown', '{"gate": "live"}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000001', (now() at time zone 'utc')::date - 1, 'purchase_completed', '{"pass": "learner", "channel": "web"}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000002', (now() at time zone 'utc')::date - 1, 'ai_question', '{"result": "answered", "safety": "ok", "turn": 1}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000002', (now() at time zone 'utc')::date - 1, 'ai_question', '{"result": "timeout", "turn": 1}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000003', (now() at time zone 'utc')::date - 1, 'partner_invite_opened', '{}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000003', (now() at time zone 'utc')::date - 1, 'partner_joined', '{}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000003', (now() at time zone 'utc')::date - 1, 'sim_session_start', '{"mode": "live"}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000003', (now() at time zone 'utc')::date - 1, 'sim_session_end', '{"realSeconds": 300, "simMinutes": 120}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000003', (now() at time zone 'utc')::date - 1, 'sim_decision', '{"id": "c1", "grade": "good"}', 'dog', 'eng', 'en'),
  ('b0000000-0000-4000-8000-000000000003', (now() at time zone 'utc')::date - 1, 'sim_perf', '{"device": "mid", "fpsMedian": 58.5}', 'dog', 'eng', 'en');
-- Service records in the same weeks: a certificate, a pass (and a sandbox one, which is not counted).
insert into public.certificates (user_id, first_name, nation) values (:'U', 'Una', 'sco');
insert into public.entitlements (user_id, pass, source, source_ref) values (:'U', 'learner', 'stripe', 'cs_live_1');
insert into public.entitlements (user_id, pass, source, source_ref, sandbox) values (:'U', 'learner', 'stripe', 'cs_test_1', true);

\echo '--- who can read the counts'
set role authenticated;
select test.as_user(:'U');
select test.expect_error($$ select public.admin_insights() $$, 'not_admin', 'people who are not admins cannot read the Insights counts');
select test.ok((select count(*) from public.analytics_events) = 0, 'or see any event rows (row-level security)');
select test.expect_error($$ select public.admin_insights_export(current_date, current_date, 10) $$, 'not_admin', 'or record an export');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_insights() $$, 'not_admin', 'moderators cannot read them either (admins only)');
select test.ok((select count(*) from public.analytics_events) = 0, 'nor the rows');
select test.as_user(:'ADM');
select test.ok((select count(*) from public.analytics_events) > 0, 'admins can read the minimal rows');
select test.expect_error($$ update public.analytics_events set event = 'signed_in' $$, '42501', 'but not change them');
select test.expect_error($$ delete from public.analytics_events $$, '42501', 'or delete them');
select test.expect_error($$ select public.admin_insights(current_date, current_date - 1) $$, 'invalid_input', 'the range must run forwards');
select test.expect_error($$ select public.admin_insights(current_date - 500, current_date) $$, 'invalid_input', 'and cover at most 400 days');

create temp table ins as select public.admin_insights() as j;
reset role;
grant select on ins to authenticated;
select test.ok((select (j ->> 'installs')::int from ins) = 7, 'installs counted once each (I1 and six more)');
select test.ok((select j -> 'funnel' -> 0 ->> 'installs' from ins) = '7' and (select j -> 'funnel' -> 1 ->> 'installs' from ins) = '7',
  'funnel: 7 started and 7 finished the first stop');
select test.ok((select string_agg(x ->> 'step' || '=' || (x ->> 'installs'), ',') from ins, jsonb_array_elements(j -> 'funnel') x)
  = 'onboarding=7,first_stop=7,lesson=4,test=1,trial=1,certificate=1,purchase=1', 'funnel steps in order with their counts (I1 also finished lesson 2)');
select test.ok((select j -> 'first_action' from ins) = '{"installs": 7, "median_seconds": 30, "p75_seconds": 45}'::jsonb, 'time to first action: median and 75th percentile in seconds');
select test.ok((select j -> 'retention' from ins) = '{"cohort": 7, "d1_eligible": 6, "d1": 3, "d7_eligible": 6, "d7": 1, "d1_7": 3}'::jsonb,
  'day-1 and day-7 return, counting only people whose day 1 or day 7 has come (I1 started today); and (0047) back on any day 1 to 7');
select test.ok((select j -> 'tests' -> 0 from ins) = '{"part": "theory", "done": 2, "passed": 1, "installs": 2}'::jsonb, 'test pass rate per part');
select test.ok((select j -> 'paywall' ->> 'shown_installs' from ins) = '2' and (select j -> 'paywall' ->> 'completed_installs' from ins) = '1', 'paywall views to purchases');
select test.ok((select j -> 'partners' from ins) = '{"opened": 1, "joined": 1, "sharing": 0}'::jsonb, 'partner invite conversions');
select test.ok((select (j -> 'ai' ->> 'questions')::int = 2 and (j -> 'ai' ->> 'answered')::int = 1 and (j -> 'ai' ->> 'failed')::int = 1 from ins), 'AI helper use');
select test.ok((select (j -> 'sim' ->> 'sessions')::int = 1 and (j -> 'sim' ->> 'median_real_seconds')::int = 300 from ins)
  and (select j -> 'sim_grades' from ins) = '[{"grade": "good", "n": 1}]'::jsonb
  and (select j -> 'sim_perf' -> 0 ->> 'median_fps' from ins) = '58.5', 'simulation stats');
select test.ok((select string_agg(x ->> 'k' || '=' || (x ->> 'installs'), ',') from ins, jsonb_array_elements(j -> 'segments' -> 'species') x) = 'dog=5,_small=2',
  'by species: 2 kittens are merged into "_small" (fewer than 3 each)');
select test.ok((select string_agg(x ->> 'k' || '=' || (x ->> 'installs'), ',') from ins, jsonb_array_elements(j -> 'segments' -> 'place') x) = 'eng=3,_small=4',
  'by place: Scotland (1), Berlin (2) and New Zealand (1) are merged into one row; nobody is singled out by place');
select test.ok((select jsonb_array_length(j -> 'daily') from ins) >= 5, 'installs per day');
select test.ok((select j -> 'records' ->> 'certificates_issued' from ins) = '1' and (select j -> 'records' -> 'passes' from ins) = '[{"channel": "stripe", "n": 1}]'::jsonb,
  'service records: certificates and passes (sandbox left out)');
select test.ok(position('b0000000' in (select j::text from ins)) = 0 and position('a0000000' in (select j::text from ins)) = 0, 'no install id leaves admin_insights');
set role authenticated;
select test.as_user(:'ADM');
select public.admin_insights_export(current_date - 29, current_date, 42);
reset role;
select test.ok(exists (select 1 from public.admin_audit where action = 'export_insights_csv' and detail ->> 'rows' = '42'), 'a CSV download is recorded in the audit log');
