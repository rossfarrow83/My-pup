-- Checks 0029_experiments.sql on a local PostgreSQL: the experiment_exposure event goes through the strict ingest
-- (two short codes, nothing else), only admins read the results, and the counts per variant (exposed, converted on or
-- after the day of exposure, mixed installs left out, no install id in the answer).
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, every migration and word-filter.sql, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e000000-0000-0000-0000-0000000000b1'
\set MOD '0e000000-0000-0000-0000-0000000000b2'
\set U   '0f000000-0000-0000-0000-0000000000b1'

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

\echo '--- the event'
select test.ok((select props from public.analytics_catalogue where event = 'experiment_exposure') = '{"experiment": "id", "variant": "id"}'::jsonb, 'experiment_exposure is in the catalogue with two short codes');
set role anon;
select test.as_user('');
select test.ok(public.analytics_ingest('c0000000-0000-4000-8000-000000000001', '[
  {"name": "experiment_exposure", "props": {"experiment": "intro-headline-1", "variant": "b"}, "species": "dog", "place": "eng", "locale": "en"},
  {"name": "experiment_exposure", "props": {"experiment": "Name your puppy now!", "variant": "b"}},
  {"name": "experiment_exposure", "props": {"experiment": "intro-headline-1", "variant": "<b>"}},
  {"name": "experiment_exposure", "props": {"experiment": "intro-headline-1", "variant": "b", "text": "hello"}}
]'::jsonb) = 1, 'only the well-formed exposure of four is saved');
reset role;
select test.ok((select count(*) from public.analytics_events where event = 'experiment_exposure') = 1
  and not exists (select 1 from public.analytics_events where props::text ~ 'Name your|<b>|hello'), 'free text, markup and unlisted properties never reach the table');
delete from public.analytics_events;

\echo '--- the results: who may read them'
set role authenticated;
select test.as_user(:'U');
select test.expect_error($$ select public.admin_experiment_results('intro-headline-1', 'onboarding_done', current_date - 7, current_date) $$, 'not_admin', 'people who are not admins cannot read experiment results');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_experiment_results('intro-headline-1', 'onboarding_done', current_date - 7, current_date) $$, 'not_admin', 'nor moderators (admins only)');
reset role;
set role anon;
select test.expect_error($$ select public.admin_experiment_results('intro-headline-1', 'onboarding_done', current_date - 7, current_date) $$, '42501', 'the public key cannot call it at all');
reset role;

\echo '--- the results: the counts'
-- Exposures 3 days ago. Control: installs 1 to 4, of which 1 and 2 convert after exposure, 3 converted only before it.
-- b: installs 5 to 7, of which 5, 6 and 7 convert (7 on the day of exposure). Install 8 was recorded in both (mixed).
-- Install 9 is in another experiment.
insert into public.analytics_events (install_id, day, event, props)
select ('c0000000-0000-4000-8000-00000000000' || n)::uuid, current_date - 3, 'experiment_exposure', jsonb_build_object('experiment', 'intro-headline-1', 'variant', v)
from (values (1, 'control'), (2, 'control'), (3, 'control'), (4, 'control'), (5, 'b'), (6, 'b'), (7, 'b'), (8, 'control'), (8, 'b')) as x(n, v);
insert into public.analytics_events (install_id, day, event, props) values
  ('c0000000-0000-4000-8000-000000000009', current_date - 3, 'experiment_exposure', '{"experiment": "paywall-free-first", "variant": "b"}'),
  ('c0000000-0000-4000-8000-000000000001', current_date - 2, 'onboarding_done', '{}'),
  ('c0000000-0000-4000-8000-000000000002', current_date, 'onboarding_done', '{}'),
  ('c0000000-0000-4000-8000-000000000003', current_date - 5, 'onboarding_done', '{}'),
  ('c0000000-0000-4000-8000-000000000005', current_date - 1, 'onboarding_done', '{}'),
  ('c0000000-0000-4000-8000-000000000005', current_date - 1, 'onboarding_done', '{}'),
  ('c0000000-0000-4000-8000-000000000006', current_date - 2, 'onboarding_done', '{}'),
  ('c0000000-0000-4000-8000-000000000007', current_date - 3, 'onboarding_done', '{}'),
  ('c0000000-0000-4000-8000-000000000008', current_date - 1, 'onboarding_done', '{}'),
  ('c0000000-0000-4000-8000-000000000009', current_date - 1, 'onboarding_done', '{}');
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_experiment_results('intro-headline-1', 'made_up_event', current_date - 7, current_date) $$, 'invalid_input', 'the metric must be in the catalogue');
select test.expect_error($$ select public.admin_experiment_results('intro-headline-1', 'experiment_exposure', current_date - 7, current_date) $$, 'invalid_input', 'and is never the exposure itself');
select test.expect_error($$ select public.admin_experiment_results('Intro; drop table x', 'onboarding_done', current_date - 7, current_date) $$, 'invalid_input', 'the experiment id is a short code');
select test.expect_error($$ select public.admin_experiment_results('intro-headline-1', 'onboarding_done', current_date, current_date - 1) $$, 'invalid_input', 'the range runs forwards');
select test.expect_error($$ select public.admin_experiment_results('intro-headline-1', 'onboarding_done', current_date - 500, current_date) $$, 'invalid_input', 'and covers at most 400 days');
create temp table r as select public.admin_experiment_results('intro-headline-1', 'onboarding_done', current_date - 7, current_date) as j;
select test.ok((select j -> 'variants' from r) = '[{"variant": "control", "exposed": 4, "converted": 2}, {"variant": "b", "exposed": 3, "converted": 3}]'::jsonb,
  'per variant: installs exposed, and those that sent the metric on or after the day of exposure (control first)');
select test.ok((select (j ->> 'mixed')::int from r) = 1, 'an install recorded in two variants is left out and counted as mixed');
select test.ok(position('c0000000' in (select j::text from r)) = 0, 'no install id leaves the function');
select test.ok((select j -> 'variants' from (select public.admin_experiment_results('intro-headline-1', 'onboarding_done', current_date - 2, current_date) as j) x) = '[]'::jsonb,
  'exposures before the range are not counted');
select test.ok((select j -> 'variants' from (select public.admin_experiment_results('no-such-test', 'onboarding_done', current_date - 7, current_date) as j) x) = '[]'::jsonb,
  'an experiment with no exposures gives an empty list');
reset role;

\echo 'experiments_check: all passed'
