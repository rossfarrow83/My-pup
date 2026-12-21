-- Checks 0041_lesson_clips.sql on a local PostgreSQL: the two lesson clip events are in the catalogue and go through
-- the strict ingest (a short course code and a lesson number, nothing else); the public key still cannot read or
-- change the catalogue or the events.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, every migration and word-filter.sql, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1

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

\echo '--- the events'
select test.ok((select props from public.analytics_catalogue where event = 'lesson_clip_play') = '{"course": "id", "lesson": "int"}'::jsonb, 'lesson_clip_play is in the catalogue with a course code and a lesson number');
select test.ok((select props from public.analytics_catalogue where event = 'lesson_clip_complete') = '{"course": "id", "lesson": "int"}'::jsonb, 'lesson_clip_complete is in the catalogue with the same two');

\echo '--- the ingest keeps only well-formed events'
set role anon;
select test.as_user('');
select test.ok(public.analytics_ingest('c0000000-0000-4000-8000-0000000000c1', '[
  {"name": "lesson_clip_play", "props": {"course": "puppy", "lesson": 3}, "species": "dog", "place": "eng", "locale": "en"},
  {"name": "lesson_clip_complete", "props": {"course": "kitten", "lesson": 12}, "species": "cat", "place": "eng", "locale": "en"},
  {"name": "lesson_clip_play", "props": {"course": "Watch this, Biscuit!", "lesson": 3}},
  {"name": "lesson_clip_play", "props": {"course": "puppy", "lesson": "three"}},
  {"name": "lesson_clip_play", "props": {"course": "puppy", "lesson": 3, "transcript": "hello"}}
]'::jsonb) = 2, 'only the two well-formed lesson clip events of five are saved');
reset role;
select test.ok((select count(*) from public.analytics_events where event in ('lesson_clip_play', 'lesson_clip_complete')) = 2
  and not exists (select 1 from public.analytics_events where props::text ~ 'Biscuit|three|hello|transcript'), 'free text and unlisted properties never reach the table');

\echo '--- RLS and grants'
set role anon;
select test.expect_error($$ select count(*) from public.analytics_events $$, '42501', 'the public key cannot read the events');
select test.expect_error($$ insert into public.analytics_catalogue (event, props) values ('made_up', '{}') $$, '42501', 'nor add to the catalogue');
select test.expect_error($$ delete from public.analytics_catalogue where event = 'lesson_clip_play' $$, '42501', 'nor remove a lesson clip event');
reset role;
set role authenticated;
select test.as_user('0f000000-0000-4000-8000-0000000000c1');
select test.ok((select count(*) from public.analytics_events) = 0, 'a signed-in person who is not an admin reads no events (RLS)');
select test.expect_error($$ update public.analytics_catalogue set props = '{"course":"text"}' where event = 'lesson_clip_play' $$, '42501', 'nor change the catalogue');
reset role;
delete from public.analytics_events;
\echo 'lesson clips: all checks passed'
