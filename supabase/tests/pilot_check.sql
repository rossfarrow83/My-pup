-- Checks 0018_pilot.sql on a local PostgreSQL: pilot codes cannot be listed or probed, wrong codes are rate limited,
-- joining a cohort (maximum uses, expiry, cancelled codes, one cohort per account, leaving), feedback (validation, the
-- rate limit, a retried send saved once, row-level security: the owner and admins only), the admin functions
-- (admins only, not moderators; recorded in the audit log), the weekly report's counts, the subject access export and
-- deleting an account. Run with supabase/tests/run.sh (it loads supabase-shim.sql, every migration and
-- word-filter.sql, then this file). Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e000000-0000-0000-0000-0000000000b1'
\set MOD '0e000000-0000-0000-0000-0000000000b2'
\set A   '0f000000-0000-0000-0000-0000000000b1'
\set B   '0f000000-0000-0000-0000-0000000000b2'
\set C   '0f000000-0000-0000-0000-0000000000b3'
\set D   '0f000000-0000-0000-0000-0000000000b4'
\set X   '0f000000-0000-0000-0000-0000000000b9'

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
create table test.kv (k text primary key, v text);
grant all on test.kv to anon, authenticated, service_role;
create function test.get(key text) returns text language sql as $$ select v from test.kv where k = key $$;
create function test.put(key text, val text) returns void language sql as $$
  insert into test.kv values (key, val) on conflict (k) do update set v = excluded.v $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'),
  (:'A', 'alice@example.org'), (:'B', 'bob@example.org'), (:'C', 'cat@example.org'), (:'D', 'dan@example.org'), (:'X', 'xan@example.org');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');

\echo '--- admins make codes; nobody else can'
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.admin_pilot_create_codes(null, 'Edinburgh rescue cohort', 5, null, null, 'pilot set-up') $$, 'not_admin', 'someone who is not staff cannot make codes');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_pilot_create_codes(null, 'Edinburgh rescue cohort', 5, null, null, 'pilot set-up') $$, 'not_admin', 'nor can a moderator (admins only)');
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_pilot_create_codes(null, 'Edinburgh rescue cohort', 5, null, null, '') $$, 'reason_required', 'an admin must give a reason');
select test.expect_error($$ select public.admin_pilot_create_codes(null, 'Edinburgh rescue cohort', 0, null, null, 'pilot set-up') $$, 'invalid_input', 'at least one code');
select test.expect_error($$ select public.admin_pilot_create_codes(null, 'Edinburgh rescue cohort', 201, null, null, 'pilot set-up') $$, 'invalid_input', 'at most 200 at a time');
select test.expect_error($$ select public.admin_pilot_create_codes(null, 'x', 5, null, null, 'pilot set-up') $$, 'invalid_input', 'a new cohort needs a label');
select test.expect_error($$ select public.admin_pilot_create_codes(null, 'Edinburgh rescue cohort', 5, null, current_date - 1, 'pilot set-up') $$, 'invalid_input', 'an expiry in the past is refused');
-- Edinburgh: one shared code for up to 2 households, plus 3 single-use codes. Cardiff: one code with no limit.
create temp table made as select public.admin_pilot_create_codes(null, 'Edinburgh rescue cohort', 1, 2, current_date + 30, 'pilot set-up') as j;
select test.put('ed1', (select j -> 'codes' ->> 0 from made));
select test.put('ed_id', (select j ->> 'cohort_id' from made));
select test.put('edmore', (public.admin_pilot_create_codes(test.get('ed_id')::uuid, null, 3, 1, null, 'single-use codes') ->> 'codes'));
select test.put('cf1', (public.admin_pilot_create_codes(null, 'Cardiff vets cohort', 1, null, null, 'pilot set-up') -> 'codes' ->> 0));
select test.ok((public.admin_pilot_create_codes(null, '  edinburgh RESCUE cohort ', 1, null, null, 'one more') ->> 'cohort_id') = test.get('ed_id'),
  'the same label (any case or spacing) adds to the existing cohort');
select test.ok(test.get('ed1') ~ '^[A-Z2-9]{10}$', 'codes are 10 characters from the 32-letter alphabet (50 bits)');
select test.ok(jsonb_array_length(test.get('edmore')::jsonb) = 3, 'a batch makes as many codes as asked');
select test.ok(jsonb_array_length(public.admin_pilot_codes(test.get('ed_id')::uuid)) = 5, 'admins can list a cohort''s codes');
reset role;
select test.ok((select count(*) from public.admin_audit where action = 'pilot_codes_created') = 4 and
  not exists (select 1 from public.admin_audit where detail::text like '%' || test.get('ed1') || '%'), 'making codes is recorded in the audit log, without the codes');

\echo '--- codes cannot be listed or probed'
set role anon;
select test.as_user('');
select test.expect_error($$ select * from public.pilot_codes $$, '42501', 'the public key cannot read codes');
select test.expect_error($$ select * from public.pilot_cohorts $$, '42501', 'or cohorts');
select test.expect_error($$ select public.pilot_join('ABCDEFGHJK') $$, '42501', 'or try a code (an account is needed)');
reset role;
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select * from public.pilot_codes $$, '42501', 'a signed-in person cannot read codes');
select test.expect_error($$ select * from public.pilot_cohorts $$, '42501', 'or cohorts');
select test.expect_error($$ select * from public.pilot_code_tries $$, '42501', 'or the wrong-code records');
select test.expect_error($$ select public.admin_pilot_codes() $$, 'not_admin', 'or list codes through the admin function');
select test.expect_error($$ insert into public.pilot_members (user_id, cohort_id) select '0f000000-0000-0000-0000-0000000000b1', id from public.pilot_cohorts $$, '42501', 'or add themselves to a cohort directly');
select test.ok(public.pilot_join('ZZZZZZZZZZ') = '{"ok": false, "error": "pilot_code_invalid"}'::jsonb, 'an unknown code just "did not work"');
select test.ok(public.pilot_me() is null, 'and nobody joined anything');

\echo '--- joining'
select test.as_user(:'A');
select test.ok((public.pilot_join(lower(substr(test.get('ed1'), 1, 5)) || '-' || substr(test.get('ed1'), 6)) ->> 'cohort') = 'Edinburgh rescue cohort',
  'a code typed in lower case with a dash joins its cohort');
select test.ok(public.pilot_me() ->> 'cohort' = 'Edinburgh rescue cohort', 'pilot_me() says which cohort');
select test.ok((public.pilot_join(test.get('ed1')) ->> 'already')::boolean, 'opening the link again changes nothing');
select test.ok((select count(*) from public.pilot_members) = 1, 'people see only their own membership (their own row)');
select test.ok(public.pilot_join(test.get('cf1')) = '{"ok": false, "error": "pilot_already_joined"}'::jsonb, 'one cohort per account: leave first to join another');
select test.as_user(:'B');
select test.ok((public.pilot_join(test.get('ed1')) ->> 'ok')::boolean, 'a second household uses the shared code');
select test.ok((select count(*) from public.pilot_members) = 1, 'and still sees only their own membership, not Alice''s');
select test.as_user(:'C');
select test.ok(public.pilot_join(test.get('ed1')) = '{"ok": false, "error": "pilot_code_invalid"}'::jsonb, 'a code that is used up (2 of 2) does not work, with the same answer');
select test.ok((public.pilot_join(test.get('edmore')::jsonb ->> 0) ->> 'ok')::boolean, 'a single-use code works once');
select test.as_user(:'D');
select test.ok(public.pilot_join(test.get('edmore')::jsonb ->> 0) = '{"ok": false, "error": "pilot_code_invalid"}'::jsonb, 'and not a second time');
reset role;
update public.pilot_codes set expires_at = now() - interval '1 minute' where code = (test.get('edmore')::jsonb ->> 1);
set role authenticated;
select test.as_user(:'ADM');
select public.admin_pilot_revoke_code(test.get('edmore')::jsonb ->> 2, 'handed to the wrong person');
select test.expect_error($$ select public.admin_pilot_revoke_code('ZZZZZZZZZZ', 'typo') $$, 'not_found', 'cancelling an unknown code says so');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_pilot_revoke_code('ZZZZZZZZZZ', 'typo') $$, 'not_admin', 'moderators cannot cancel codes');
select test.as_user(:'D');
select test.ok(public.pilot_join(test.get('edmore')::jsonb ->> 1) = '{"ok": false, "error": "pilot_code_invalid"}'::jsonb, 'an expired code does not work');
select test.ok(public.pilot_join(test.get('edmore')::jsonb ->> 2) = '{"ok": false, "error": "pilot_code_invalid"}'::jsonb, 'nor does a cancelled one');
select test.ok((public.pilot_join(test.get('cf1')) ->> 'cohort') = 'Cardiff vets cohort', 'a code with no limit works');
select test.ok(public.pilot_leave(), 'people can leave the pilot');
select test.ok(public.pilot_me() is null, 'and are then in no cohort');
select test.ok(not public.pilot_leave(), 'leaving twice is harmless');
select test.ok((public.pilot_join(test.get('cf1')) ->> 'ok')::boolean, 'and join again');
reset role;
select test.ok((select uses from public.pilot_codes where code = test.get('ed1')) = 2 and (select uses from public.pilot_codes where code = test.get('cf1')) = 2,
  'uses are counted per code');

\echo '--- wrong codes are rate limited'
set role authenticated;
select test.as_user(:'X');
select public.pilot_join('WRONG' || lpad(i::text, 5, '0')) from generate_series(1, 9) i;
reset role;
select test.ok((select count(*) from public.pilot_code_tries where user_id = :'X') = 9, 'each wrong code is recorded');
set role authenticated;
select test.as_user(:'X');
select test.ok(public.pilot_join('WRONG00010') ->> 'error' = 'pilot_code_invalid', 'the tenth wrong code still gets an answer');
select test.expect_error(format('select public.pilot_join(%L)', test.get('cf1')), 'pilot_too_many_tries', 'then even a right code is refused for an hour (10 wrong codes an hour)');
reset role;
update public.pilot_code_tries set at = now() - interval '61 minutes' where user_id = :'X';
set role authenticated;
select test.as_user(:'X');
select test.ok((public.pilot_join(test.get('cf1')) ->> 'ok')::boolean, 'after an hour the right code works');
select test.ok(public.pilot_leave(), 'and Xan leaves again');
reset role;
insert into public.pilot_code_tries (user_id, at) select :'A', now() - interval '5 minutes' from generate_series(1, 300);
set role authenticated;
select test.as_user(:'X');
select test.expect_error($$ select public.pilot_join('ZZZZZZZZZZ') $$, 'too_many_requests', 'and at most 300 wrong codes an hour across everyone');
reset role;
delete from public.pilot_code_tries;
insert into public.pilot_code_tries (user_id, at) values (:'X', now() - interval '3 days');
select public.pilot_purge();
select test.ok(not exists (select 1 from public.pilot_code_tries), 'wrong-code records are deleted after 2 days');

\echo '--- feedback'
set role authenticated;
select test.as_user(:'A');
select test.put('fa', public.pilot_send_feedback('c0000000-0000-4000-8000-000000000001', 'The trial screen froze after the night trip.', 2,
  '{"screen": "trial", "app_version": "0.2.0", "platform": "web", "device": "iPhone", "browser": "Safari 18", "viewport": "390x844", "locale": "en",
    "flags": ["pilot", "sim2"], "installed": true, "email": "alice@example.org", "notes": "free text"}',
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==')::text);
select test.ok(public.pilot_send_feedback('c0000000-0000-4000-8000-000000000001', 'The trial screen froze after the night trip.', 2, '{}', null)::text = test.get('fa'),
  'sending the same item again (a retry from the queue) saves it once');
select public.pilot_send_feedback('c0000000-0000-4000-8000-000000000002', null, 5, '{"screen": "road"}');
select public.pilot_send_feedback('c0000000-0000-4000-8000-000000000003', 'Loved the lesson cards', null, '{"screen": "learn:3"}');
select test.expect_error($$ select public.pilot_send_feedback('c0000000-0000-4000-8000-000000000009', '  ', null, '{}') $$, 'invalid_input', 'empty feedback with no rating is refused');
select test.expect_error($$ select public.pilot_send_feedback('c0000000-0000-4000-8000-000000000009', 'ok', 6, '{}') $$, 'invalid_input', 'a rating is 1 to 5');
select test.expect_error($$ select public.pilot_send_feedback(null, 'ok', 3, '{}') $$, 'invalid_input', 'the phone''s id for the item is required');
select test.expect_error($$ select public.pilot_send_feedback('c0000000-0000-4000-8000-000000000009', repeat('x', 4001), 3, '{}') $$, 'invalid_input', 'at most 4,000 characters');
select test.expect_error($$ select public.pilot_send_feedback('c0000000-0000-4000-8000-000000000009', 'ok', 3, '{}', 'javascript:alert(1)') $$, 'invalid_input', 'a picture must be a data: URL of an image');
select test.expect_error($$ select public.pilot_send_feedback('c0000000-0000-4000-8000-000000000009', 'ok', 3, '{}', 'data:image/svg+xml;base64,PHN2Zz4=') $$, 'invalid_input', 'and not an SVG (which can carry script)');
select test.expect_error($$ select public.pilot_send_feedback('c0000000-0000-4000-8000-000000000009', 'ok', 3, '{}', 'data:image/png;base64,' || repeat('A', 400000)) $$, 'invalid_input', 'and not too large');
select test.ok((select context from public.pilot_feedback where id = test.get('fa')::uuid) =
  '{"screen": "trial", "app_version": "0.2.0", "platform": "web", "device": "iPhone", "browser": "Safari 18", "viewport": "390x844", "locale": "en", "flags": ["pilot", "sim2"], "installed": true}'::jsonb,
  'only the known screen and device details are kept (no email, no extra notes)');
select test.ok((select count(*) from public.pilot_feedback) = 3, 'the owner reads their own feedback');
select test.expect_error($$ insert into public.pilot_feedback (user_id, client_id, what) values ('0f000000-0000-0000-0000-0000000000b1', gen_random_uuid(), 'x') $$, '42501', 'but cannot write it directly');
select test.expect_error($$ update public.pilot_feedback set rating = 5 $$, '42501', 'or change it');
select test.ok((select cohort_id::text from public.pilot_feedback where id = test.get('fa')::uuid) = test.get('ed_id'), 'feedback is filed under the sender''s cohort');
select test.as_user(:'B');
select test.ok((select count(*) from public.pilot_feedback) = 0, 'another person cannot read it');
-- The earlier feedback was sent before (each check runs as one transaction, so its rows would all share one now()).
reset role;
update public.pilot_feedback set created_at = created_at - interval '1 millisecond';
set role authenticated;
select public.pilot_send_feedback('c0000000-0000-4000-8000-000000000004', 'Hard to find the test', 3, '{"screen": "test"}');
delete from public.pilot_feedback where id = test.get('fa')::uuid;
select test.as_user(:'MOD');
select test.ok((select count(*) from public.pilot_feedback) = 0, 'moderators cannot read feedback (admins only)');
select test.expect_error($$ select public.admin_pilot_feedback() $$, 'not_admin', 'nor through the admin function');
select test.as_user(:'ADM');
select test.ok((select count(*) from public.pilot_feedback) = 4, 'admins can read all feedback, and Bob could not delete Alice''s');
delete from public.pilot_feedback where rating = 5;
select test.ok((select count(*) from public.pilot_feedback) = 4, 'admins cannot delete other people''s feedback through the API');
select test.as_user(:'C');
select public.pilot_send_feedback(('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'note ' || i, 4, '{}') from generate_series(1, 20) i;
select test.expect_error($$ select public.pilot_send_feedback('d0000000-0000-4000-8000-000000000099', 'one more', 4, '{}') $$, 'too_many_requests', 'at most 20 pieces of feedback a day per account');
reset role;
delete from public.pilot_feedback where user_id = :'C';
select test.ok(not exists (select 1 from analytics_events where props::text ~ 'froze|lesson cards|night trip'), 'feedback text never reaches usage statistics');

\echo '--- the owner can delete their own feedback'
set role authenticated;
select test.as_user(:'A');
delete from public.pilot_feedback where client_id = 'c0000000-0000-4000-8000-000000000003';
select test.ok((select count(*) from public.pilot_feedback) = 2, 'deleting your own feedback works');
reset role;

\echo '--- the weekly report'
-- Alice: lessons 1 to 12, test passed, trial done, stops 1 to 6, a certificate. Bob: two lessons, a running trial,
-- stop 2. Cat: nothing synced yet. Dan (Cardiff): the realistic simulation under way, stop 1.
insert into public.progress (user_id, state) values
  (:'A', jsonb_build_object('learn', jsonb_build_object('done', (select jsonb_object_agg(n::text, true) from generate_series(1, 12) n)),
     'test', '{"mc": {"passed": true}, "hz": {"passed": true}, "rd": {"passed": true}}'::jsonb, 'trial', '{"status": "done"}'::jsonb,
     'road', jsonb_build_object('trialDone', true, 'done', (select jsonb_object_agg('stop-' || n, 1765000000000 + n) from generate_series(1, 6) n)))),
  (:'B', '{"learn": {"done": {"1": true, "2": true, "3": false}}, "trial": {"status": "running"}, "road": {"done": {"stop-2": 1765000000000}},
     "test": {"mc": {"passed": true}, "hz": {"passed": false}, "rd": {"passed": false}}}'),
  (:'D', '{"learn": {"done": {}}, "trial": {"status": "idle"}, "sim": {"phase": "play"}, "road": {"done": {"stop-1": 1765000000000}}}');
insert into public.certificates (user_id, first_name, nation) values (:'A', 'Alice', 'sco');
set role anon;
select public.analytics_ingest('a0000000-0000-4000-8000-0000000000c1', '[{"name": "pilot_joined", "props": {"via": "link"}}, {"name": "pilot_feedback_opened", "props": {"from": "top"}},
  {"name": "pilot_feedback_sent", "props": {"rating": 2, "picture": true, "queued": false}}, {"name": "pilot_feedback_sent", "props": {"text": "free text"}}]');
reset role;
select test.ok((select count(*) from public.analytics_events where event like 'pilot%') = 3
  and not exists (select 1 from public.analytics_events where props ? 'text'), 'the pilot''s events are in the usage statistics catalogue; one carrying text is refused');
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.admin_pilot_report() $$, 'not_admin', 'people in the pilot cannot read the report');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_pilot_report() $$, 'not_admin', 'nor can moderators');
select test.expect_error($$ select public.admin_pilot_export(3) $$, 'not_admin', 'or record an export');
select test.expect_error(format('select public.admin_pilot_feedback_picture(%L)', (select id from public.pilot_feedback limit 1)), 'not_admin', 'or see a picture');
select test.as_user(:'ADM');
create temp table rep as select public.admin_pilot_report() as j;
create temp table eds as select x as c from rep, jsonb_array_elements(j -> 'cohorts') x where x ->> 'label' = 'Edinburgh rescue cohort';
create temp table cfs as select x as c from rep, jsonb_array_elements(j -> 'cohorts') x where x ->> 'label' = 'Cardiff vets cohort';
select test.ok((select (c ->> 'joined')::int = 3 and (c ->> 'joined_7_days')::int = 3 and (c ->> 'with_progress')::int = 2 from eds), 'Edinburgh: 3 joined this week, 2 have saved progress');
select test.ok((select (c ->> 'trial_started')::int = 2 and (c ->> 'trial_finished')::int = 1 from eds), 'started the trial (2) and finished it (1)');
select test.ok((select (c ->> 'lesson_any')::int = 2 and (c ->> 'lessons_all')::int = 1 from eds), 'finished a lesson (2) and all twelve (1); a lesson marked false does not count');
select test.ok((select (c ->> 'test_passed')::int = 1 and (c ->> 'certificate')::int = 1 from eds), 'passed the test (1) and got a certificate (1)');
select test.ok((select c -> 'last_stop' from eds) = '[1, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0]'::jsonb, 'where people stopped: one with no stop yet, one at stop 2, one at stop 6');
select test.ok((select (c ->> 'feedback')::int = 3 and (c ->> 'avg_rating')::numeric = 3.33 and (c ->> 'feedback_7_days')::int = 3 from eds), 'feedback count and average rating');
select test.ok((select (c ->> 'codes')::int = 5 and (c ->> 'codes_open')::int = 1 from eds), 'codes made and still open (used up, expired and cancelled ones are not)');
select test.ok((select jsonb_array_length(c -> 'weeks') = 8 and (c -> 'weeks' -> 7 ->> 'joined')::int = 3 from eds), 'eight weeks, with this week''s joins');
select test.ok((select (c ->> 'joined')::int = 1 and (c ->> 'trial_started')::int = 1 and c -> 'last_stop' ->> 1 = '1' from cfs), 'Cardiff: the simulation counts as a trial started');
select test.ok((select (j -> 'usage_7_days' ->> 'feedback_sent')::int = 1 and (j -> 'usage_7_days' ->> 'joined')::int = 1 from rep), 'pilot-wide usage statistics from the analytics store');
select test.ok(position('alice' in lower((select j::text from rep))) = 0 and position(:'A' in (select j::text from rep)) = 0, 'the report has no names, emails or account ids');
create temp table fbl as select public.admin_pilot_feedback() as j;
select test.ok((select jsonb_array_length(j) from fbl) = 3, 'admins read the latest feedback');
select test.ok((select j -> 0 ->> 'what' from fbl) = 'Hard to find the test' and (select j -> 0 ->> 'cohort' from fbl) = 'Edinburgh rescue cohort', 'newest first, with the cohort');
select test.ok(position(:'A' in (select j::text from fbl)) = 0 and position('example.org' in (select j::text from fbl)) = 0, 'never who sent it');
select test.ok((select bool_or((x ->> 'has_picture')::boolean) from fbl, jsonb_array_elements(j) x) and position('data:image' in (select j::text from fbl)) = 0,
  'the list says whether there is a picture; the picture itself is opened one at a time');
select public.admin_pilot_export(42);
reset role;
select test.ok(exists (select 1 from public.admin_audit where action = 'pilot_feedback_viewed') and exists (select 1 from public.admin_audit where action = 'export_pilot_csv' and detail ->> 'rows' = '42'),
  'reading feedback and downloading the CSV are recorded in the audit log');

\echo '--- pictures, subject access and deleting an account'
set role authenticated;
select test.as_user(:'B');
select test.put('fb', public.pilot_send_feedback('c0000000-0000-4000-8000-000000000005', 'With a picture', 4, '{}', 'data:image/png;base64,iVBORw0KGgo=')::text);
select test.as_user(:'ADM');
select test.ok(public.admin_pilot_feedback_picture(test.get('fb')::uuid) = 'data:image/png;base64,iVBORw0KGgo=', 'admins can open a picture');
create temp table sar as select public.admin_export_user(:'B', 'subject access request 12') as j;
select test.ok((select j -> 'pilot' -> 'cohort' ->> 'cohort' from sar) = 'Edinburgh rescue cohort' and (select jsonb_array_length(j -> 'pilot' -> 'feedback') from sar) = 2,
  'the subject access export includes the pilot cohort and feedback');
select test.ok((select j ? 'account' and j ? 'live_households' from sar), 'and still everything it had before');
reset role;
update public.pilot_feedback set created_at = now() - interval '100 days' where id = test.get('fb')::uuid;
select public.pilot_purge();
select test.ok((select image is null from public.pilot_feedback where id = test.get('fb')::uuid), 'pictures are deleted after 90 days (the text stays)');
update public.pilot_feedback set created_at = now() - interval '13 months' where id = test.get('fb')::uuid;
select test.ok(public.pilot_purge() = 1, 'feedback is deleted after 12 months');
set role authenticated;
select test.as_user(:'B');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from public.pilot_members where user_id = :'B') and not exists (select 1 from public.pilot_feedback where user_id = :'B'),
  'deleting an account deletes its membership and feedback');
