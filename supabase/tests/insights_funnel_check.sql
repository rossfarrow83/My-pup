-- Checks 0047_insights_first_stop.sql on a local PostgreSQL: the Insights funnel's "started the course" step counts
-- an install that finished Road stop 1 OR both of its lessons (1 and 2), so an optional chooser (the breed matcher,
-- the kitten course's "What kind of cat?" quiz) left for later no longer looks like stopping before stop 1, in the
-- funnel and in its splits; day-7 return is still exactly day 7, with "back on any day 1 to 7" (d1_7) beside it;
-- and the functions keep their grants (admin_insights for admins only; the helpers for nobody).
-- Found by the pilot dry run (tests/pilot-dryrun.js, docs/pilot-dryrun.md). Run with supabase/tests/run.sh.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e000000-0000-0000-0000-0000000047a1'
\set MOD '0e000000-0000-0000-0000-0000000047a2'
\set U   '0f000000-0000-0000-0000-0000000047a1'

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

insert into auth.users (id, email) values (:'ADM', 'ada@example.test'), (:'MOD', 'mo@example.test'), (:'U', 'una@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Owner'), (:'MOD', 'moderator', 'Moderator');

\echo '--- the installs (rows dated in the past; only the database owner can write them)'
-- c1 puppy: finished stop 1 (with the breed matcher), day 0 ten days ago, back on day 7 exactly.
-- c2 kitten: lessons 1 and 2, skipped "What kind of cat?" (no stop 1), back on day 3 and day 8.
-- c3 kitten: lesson 1 only, never came back.
-- c4 rescue: lessons 2 and 5 (not lesson 1), back on day 1.
-- c5 puppy: lessons 1 and 2 on different days, then stop 1 as well (counted once), back on day 6.
-- c6 kitten: day 0 three days ago, lessons 1 and 2, back on day 2 (its day 7 has not come: not eligible).
create temp table ev (i int, d int, event text, props text, sp text);
insert into ev values
  (1, 10, 'app_opened', '{"days": 0}', 'dog'), (1, 10, 'lesson_completed', '{"lesson": 1}', 'dog'), (1, 10, 'lesson_completed', '{"lesson": 2}', 'dog'),
  (1, 10, 'stop_completed', '{"stop": 1}', 'dog'), (1, 3, 'app_opened', '{"days": 7}', 'dog'),
  (2, 10, 'app_opened', '{"days": 0}', 'cat'), (2, 10, 'lesson_completed', '{"lesson": 1}', 'cat'), (2, 10, 'lesson_completed', '{"lesson": 2}', 'cat'),
  (2, 7, 'app_opened', '{"days": 3}', 'cat'), (2, 2, 'app_opened', '{"days": 8}', 'cat'),
  (3, 10, 'app_opened', '{"days": 0}', 'cat'), (3, 10, 'lesson_completed', '{"lesson": 1}', 'cat'),
  (4, 10, 'app_opened', '{"days": 0}', 'dog'), (4, 10, 'lesson_completed', '{"lesson": 2}', 'dog'), (4, 9, 'lesson_completed', '{"lesson": 5}', 'dog'),
  (4, 9, 'app_opened', '{"days": 1}', 'dog'),
  (5, 10, 'app_opened', '{"days": 0}', 'dog'), (5, 10, 'lesson_completed', '{"lesson": 1}', 'dog'), (5, 8, 'lesson_completed', '{"lesson": 2}', 'dog'),
  (5, 8, 'stop_completed', '{"stop": 1}', 'dog'), (5, 4, 'app_opened', '{"days": 6}', 'dog'),
  (6, 3, 'app_opened', '{"days": 0}', 'cat'), (6, 3, 'lesson_completed', '{"lesson": 1}', 'cat'), (6, 3, 'lesson_completed', '{"lesson": 2}', 'cat'),
  (6, 1, 'app_opened', '{"days": 2}', 'cat');
insert into public.analytics_events (install_id, day, event, props, species, place, locale)
select ('c0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, (now() at time zone 'utc')::date - d, event, props::jsonb, sp, 'eng', 'en' from ev;

\echo '--- who can call what'
select test.ok(not has_function_privilege('anon', 'public.analytics_first_stop(date, date)', 'execute')
  and not has_function_privilege('authenticated', 'public.analytics_first_stop(date, date)', 'execute'), 'the new helper cannot be called with the public key or by members');
select test.ok(not has_function_privilege('anon', 'public.analytics_segments(date, date, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.analytics_segments(date, date, text)', 'execute'), 'nor the splits');
select test.ok(not has_function_privilege('anon', 'public.admin_insights(date, date)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_insights(date, date)', 'execute'), 'admin_insights: not the public key; signed-in people, checked inside');
select test.ok((select prosecdef from pg_proc where oid = 'public.admin_insights(date, date)'::regprocedure)
  and (select proconfig @> array['search_path=""'] and proconfig <@ array['search_path=""', 'jit=off'] from pg_proc where oid = 'public.admin_insights(date, date)'::regprocedure),
  'admin_insights is still security definer with an empty search path (and, since 0050, jit off; nothing else)');
set role anon;
select test.as_user('');
select test.expect_error($$ select public.admin_insights() $$, '42501', 'the public key cannot read the Insights counts');
select test.expect_error($$ select public.analytics_first_stop(current_date - 30, current_date) $$, '42501', 'or call the helper');
set role authenticated;
select test.as_user(:'U');
select test.expect_error($$ select public.admin_insights() $$, 'not_admin', 'members cannot read them');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_insights() $$, 'not_admin', 'moderators cannot either (admins only)');
select test.expect_error($$ select public.analytics_first_stop(current_date - 30, current_date) $$, '42501', 'nor call the helper');
select test.ok((select count(*) from public.analytics_events) = 0, 'a moderator reads no rows directly (admins only)');
reset role;

\echo '--- the counts, as an admin'
set role authenticated;
select test.as_user(:'ADM');
create temp table ins as select public.admin_insights() as j;
reset role;
select test.ok((select string_agg(x ->> 'step' || '=' || (x ->> 'installs'), ',') from ins, jsonb_array_elements(j -> 'funnel') x)
  = 'onboarding=0,first_stop=4,lesson=6,test=0,trial=0,certificate=0,purchase=0',
  'started the course: c1 (stop 1), c2 and c6 (both lessons, the cat quiz skipped), c5 (both, then stop 1: once); not c3 (lesson 1 only) or c4 (lesson 2 only)');
select test.ok(public.analytics_first_stop(current_date - 30, current_date) = 4, 'the helper gives the same count');
select test.ok(public.analytics_first_stop(current_date - 9, current_date) = 2, 'from 9 days ago: c5 (stop 1 then) and c6 (both lessons then)');
select test.ok((select string_agg(x ->> 'k' || '=' || (x ->> 'first_stop'), ',' order by x ->> 'k') from ins, jsonb_array_elements(j -> 'segments' -> 'species') x) = 'cat=2,dog=2',
  'by species, the same step: kittens c2 and c6, puppies c1 and c5');
select test.ok((select j -> 'retention' from ins) = '{"cohort": 6, "d1_eligible": 6, "d1": 1, "d7_eligible": 5, "d7": 1, "d1_7": 4}'::jsonb,
  'day-7 return is still exactly day 7 (c1 only); back on any day 1 to 7 counts c1, c2 (day 3), c4 (day 1) and c5 (day 6), not c3, and not c6 (its day 7 has not come)');
select test.ok(position('c0000000' in (select j::text from ins)) = 0, 'no install id leaves admin_insights');
