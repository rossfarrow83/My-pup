-- Checks the row-level security, rules and rate limits of 0002_community.sql on a local PostgreSQL.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, then both migrations, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set A '11111111-1111-1111-1111-111111111111'
\set B '22222222-2222-2222-2222-222222222222'
\set C '33333333-3333-3333-3333-333333333333'
\set D '44444444-4444-4444-4444-444444444444'
\set E '55555555-5555-5555-5555-555555555555'

-- Test helpers (in their own schema, test database only)
create schema test;
grant usage on schema test to anon, authenticated;
-- Runs a statement and passes only if it fails with the given message (or SQLSTATE).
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
grant execute on all functions in schema test to anon, authenticated;
create table test.ids (k text primary key, v uuid);
grant all on test.ids to authenticated;

-- People: A, B, D and E are adults with first names; C has not confirmed they are 18 or over.
insert into auth.users (id, email) values (:'A', 'a@example.com'), (:'B', 'b@example.com'), (:'C', 'c@example.com'), (:'D', 'd@example.com'), (:'E', 'e@example.com');
insert into public.profiles (id, first_name, adult_confirmed) values
  (:'A', 'Alice Smith', true), (:'B', 'Bob', true), (:'C', 'Cara', false), (:'D', 'Dan', true), (:'E', 'Eve', true);
-- Meet-ups v2 (0030) rules off: these checks are about 0002 and 0005. meetups2_check.sql checks them with the rules on.
update public.meetup_settings set require_verification = false, new_organiser_approval = false, require_venue_type = false,
  winter_from = null, winter_to = null, summer_from = null, summer_to = null, max_upcoming_organised = null, max_cancellations_30_days = null;

\echo '--- 18+ gate'
set role authenticated;
select test.as_user(:'C');
select test.expect_error($$ select * from public.list_meetups('EH6') $$, 'adult_required', 'someone who has not confirmed 18+ cannot list meet-ups');
select test.expect_error($$ select public.create_meetup('Puppy prep chat', 'before', now() + interval '2 days', 'Leith Library', 'EH6', 6, '2026-12') $$, 'adult_required', 'or create one');
select test.as_user('');
select test.expect_error($$ select * from public.list_meetups('EH6') $$, 'not_signed_in', 'signed out: not signed in');
reset role;
set role anon;
select test.expect_error($$ select * from public.list_meetups('EH6') $$, '42501', 'the public (anon) key cannot call list_meetups');
select test.expect_error($$ select * from public.meetups $$, '42501', 'the public key cannot read meetups');
reset role;

\echo '--- creating: rules in text fields'
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.create_meetup('Call me on 07700 900123', 'before', now() + interval '2 days', 'Leith Library', 'EH6', 6, '2026-12') $$, 'contact_details', 'a phone number in the title is refused');
select test.expect_error($$ select public.create_meetup('Puppy prep chat', 'before', now() + interval '2 days', '12 Ferry Road', 'EH6', 6, '2026-12') $$, 'contact_details', 'a house-number address as the venue is refused');
select test.expect_error($$ select public.create_meetup('Puppy prep chat', 'before', now() + interval '2 days', 'My house', 'EH6', 6, '2026-12') $$, 'contact_details', '"my house" as the venue is refused');
select test.expect_error($$ select public.create_meetup('Email me a@b.co', 'before', now() + interval '2 days', 'Leith Library', 'EH6', 6, '2026-12') $$, 'contact_details', 'an email address is refused');
select test.expect_error($$ select public.create_meetup('Puppy prep chat', 'before', now() + interval '2 days', 'Leith Library', 'EH6', 6, null) $$, 'conduct_required', 'the organiser must accept the code of conduct');
select test.expect_error($$ select public.create_meetup('Puppy prep chat', 'before', now() + interval '2 days', 'Leith Library', 'EH6', 13, '2026-12') $$, 'invalid_input', 'more than 12 people is refused');
select test.expect_error($$ select public.create_meetup('Puppy prep chat', 'before', now() + interval '2 days', 'Leith Library', 'EH6', 1, '2026-12') $$, 'invalid_input', 'fewer than 2 people is refused');
select test.expect_error($$ select public.create_meetup('Puppy prep chat', 'party', now() + interval '2 days', 'Leith Library', 'EH6', 6, '2026-12') $$, 'invalid_input', 'an unknown format is refused');
select test.expect_error($$ select public.create_meetup('Puppy prep chat', 'before', now() - interval '1 day', 'Leith Library', 'EH6', 6, '2026-12') $$, 'bad_time', 'a time in the past is refused');
insert into test.ids values ('m1', public.create_meetup('Before your puppy: checklists and cake', 'before', now() + interval '2 days', 'Leith Library', 'eh6 4ab', 6, '2026-12'));
select test.ok((select area from public.meetups where id = (select v from test.ids where k = 'm1')) = 'EH6', 'a full postcode is stored as its district only (EH6)');
select test.ok((select count(*) from public.meetup_attendees where meetup_id = (select v from test.ids where k = 'm1')) = 1, 'the organiser is the first attendee');
select test.ok((select first_name from public.meetup_attendees where meetup_id = (select v from test.ids where k = 'm1')) = 'Alice', 'only the first word of the first name is kept');
reset role;

\echo '--- listing: area, attendee names only after joining'
set role authenticated;
select test.as_user(:'B');
select test.ok((select count(*) from public.list_meetups('EH6')) = 1, 'Bob sees the meet-up in EH6');
select test.ok((select count(*) from public.list_meetups('Leith')) = 0, 'but not when he asks for another area');
select test.ok((select going = 1 and not joined and not mine and attendees is null from public.list_meetups('eh6')), 'before joining: a count, no names');
select test.ok((select count(*) from public.meetups) = 0, 'Bob cannot read the meetups table directly');
select test.ok((select count(*) from public.meetup_attendees) = 0, 'or other people''s attendee rows');
select test.ok((select count(*) from public.profiles where id <> auth.uid()) = 0, 'or other people''s profiles');
select test.expect_error($$ select * from public.reports $$, '42501', 'nobody can read reports through the API');
select public.join_meetup((select v from test.ids where k = 'm1'));
select public.join_meetup((select v from test.ids where k = 'm1'));
select test.ok((select going = 2 and joined from public.list_meetups('EH6')), 'Bob joins (twice is harmless)');
select test.ok((select jsonb_array_length(attendees) = 2 from public.list_meetups('EH6')), 'after joining: he sees the attendees');
select test.ok((select bool_and(e ?& array['id', 'first_name', 'organiser', 'me'] and (select count(*) from jsonb_object_keys(e)) = 4)
                from public.list_meetups('EH6') l, jsonb_array_elements(l.attendees) e), 'attendees show first name, a handle and two flags only: no account id, no email');
select test.ok((select string_agg(e->>'first_name', ',' order by e->>'first_name') from public.list_meetups('EH6') l, jsonb_array_elements(l.attendees) e) = 'Alice,Bob', 'first names only');
insert into test.ids select 'alice_att', (e->>'id')::uuid from public.list_meetups('EH6') l, jsonb_array_elements(l.attendees) e where (e->>'organiser')::boolean;
insert into test.ids select 'bob_att', (e->>'id')::uuid from public.list_meetups('EH6') l, jsonb_array_elements(l.attendees) e where (e->>'me')::boolean;
select test.as_user(:'D');
select test.ok((select going = 2 and attendees is null from public.list_meetups('EH6')), 'Dan, not joined, sees the count but no names');
reset role;

\echo '--- only the organiser can change or cancel'
set role authenticated;
select test.as_user(:'B');
select test.expect_error(format('select public.cancel_meetup(%L)', (select v from test.ids where k = 'm1')), 'not_allowed', 'Bob cannot cancel Alice''s meet-up');
update public.meetups set status = 'cancelled' where id = (select v from test.ids where k = 'm1');
select test.as_user(:'A');
select test.ok((select status from public.meetups where id = (select v from test.ids where k = 'm1')) = 'open', 'a direct update by Bob changes nothing');
select test.expect_error($$ update public.meetups set hidden = true $$, '42501', 'the organiser cannot set the hidden flag');
select test.expect_error($$ update public.meetups set area = 'LEITH' $$, '42501', 'or move it to another area');
select test.expect_error($$ update public.meetups set venue = 'Ring 07700 900123' $$, '23514', 'or put a phone number in the venue');
update public.meetups set venue = 'Leith Library, children''s corner' where id = (select v from test.ids where k = 'm1');
select test.ok((select venue from public.meetups where id = (select v from test.ids where k = 'm1')) like '%corner', 'the organiser can fix the venue name');
reset role;

\echo '--- hidden by an admin'
update public.meetups set hidden = true where id = (select v from test.ids where k = 'm1');
set role authenticated;
select test.as_user(:'B');
select test.ok((select count(*) from public.list_meetups('EH6')) = 0, 'a hidden meet-up disappears from lists, even for attendees');
select test.expect_error(format('select public.join_meetup(%L)', (select v from test.ids where k = 'm1')), 'meetup_not_found', 'and cannot be joined');
select test.as_user(:'A');
select test.ok((select count(*) from public.list_meetups('EH6')) = 1, 'the organiser still sees their own');
reset role;
update public.meetups set hidden = false where id = (select v from test.ids where k = 'm1');

\echo '--- full meet-ups and rate limits'
set role authenticated;
select test.as_user(:'A');
insert into test.ids values ('m2', public.create_meetup('Puppy walk and play', 'walk', now() + interval '3 days', 'Inverleith Park, east gate', 'EH6', 2, '2026-12', 45));
insert into test.ids values ('m3', public.create_meetup('Second prep chat', 'before', now() + interval '4 days', 'Leith Library', 'EH6', 4, '2026-12'));
select test.expect_error($$ select public.create_meetup('One too many', 'before', now() + interval '5 days', 'Leith Library', 'EH6', 4, '2026-12') $$, 'too_many_meetups', 'at most 3 meet-ups in 7 days');
select test.as_user(:'B');
select public.join_meetup((select v from test.ids where k = 'm2'));
select test.as_user(:'D');
select test.expect_error(format('select public.join_meetup(%L)', (select v from test.ids where k = 'm2')), 'meetup_full', 'a full meet-up cannot be joined');
reset role;

\echo '--- reports'
set role authenticated;
select test.as_user(:'B');
select public.report_meetup((select v from test.ids where k = 'm1'), 'unsafe', 'The venue changed to a private address in messages.');
select public.report_user((select v from test.ids where k = 'm1'), (select v from test.ids where k = 'alice_att'), 'harassment', null);
select test.expect_error(format('select public.report_meetup(%L, %L)', (select v from test.ids where k = 'm1'), 'nonsense'), '23514', 'a report needs a known reason');
select test.expect_error(format('select public.report_user(%L, %L, %L)', (select v from test.ids where k = 'm1'), (select v from test.ids where k = 'bob_att'), 'other'), 'not_allowed', 'you cannot report yourself');
select test.as_user(:'D');
select test.expect_error(format('select public.report_user(%L, %L, %L)', (select v from test.ids where k = 'm1'), (select v from test.ids where k = 'alice_att'), 'other'), 'meetup_not_found', 'Dan cannot report an attendee of a meet-up he has not joined');
select public.report_user((select v from test.ids where k = 'm1'), null, 'other', 'Organiser asked for my number');
select public.report_meetup((select v from test.ids where k = 'm1'), 'spam') from generate_series(1, 9);
select test.expect_error(format('select public.report_meetup(%L, %L)', (select v from test.ids where k = 'm1'), 'spam'), 'too_many_reports', 'at most 10 reports a day');
reset role;
select test.ok((select count(*) from public.reports) = 12, 'the moderator sees every report in the dashboard');
select test.ok((select count(*) from public.reports where reported_user_id = :'A') = 12, 'each report is linked to the person it is about');

\echo '--- blocks'
set role authenticated;
select test.as_user(:'D');
insert into test.ids values ('m4', public.create_meetup('Dan''s prep chat', 'before', now() + interval '2 days', 'Leith Library', 'EH6', 6, '2026-12'));
select test.ok((select count(*) from public.list_meetups('EH6')) = 4, 'Dan sees Alice''s three and his own');
select public.block_user((select v from test.ids where k = 'm1'), null);
select test.ok((select count(*) from public.list_meetups('EH6')) = 1, 'after blocking Alice, Dan sees only his own');
select test.ok((select count(*) from public.blocks) = 1, 'Dan can see his block list');
select test.expect_error(format('select public.join_meetup(%L)', (select v from test.ids where k = 'm3')), 'not_allowed', 'and cannot join Alice''s meet-up');
select test.as_user(:'A');
select test.ok((select count(*) from public.list_meetups('EH6') where not mine) = 0, 'Alice no longer sees Dan''s meet-up either');
select test.expect_error(format('select public.join_meetup(%L)', (select v from test.ids where k = 'm4')), 'not_allowed', 'and cannot join it');
select test.ok((select count(*) from public.blocks) = 0, 'Alice cannot see that Dan blocked her');
select test.as_user(:'E');
select public.join_meetup((select v from test.ids where k = 'm4'));
select test.as_user(:'D');
delete from public.blocks;
select test.ok((select count(*) from public.list_meetups('EH6')) = 4, 'unblocking brings them back');
reset role;

\echo '--- leaving and cancelling'
set role authenticated;
select test.as_user(:'A');
select test.expect_error(format('select public.leave_meetup(%L)', (select v from test.ids where k = 'm1')), 'organiser_cannot_leave', 'the organiser cancels rather than leaves');
select public.cancel_meetup((select v from test.ids where k = 'm1'));
select test.expect_error($$ update public.meetups set status = 'open' where status = 'cancelled' $$, 'not_allowed', 'a cancelled meet-up cannot be reopened');
select test.as_user(:'B');
select test.ok((select status from public.list_meetups('EH6') where id = (select v from test.ids where k = 'm1')) = 'cancelled', 'Bob, who joined, sees it marked cancelled');
select public.leave_meetup((select v from test.ids where k = 'm1'));
select test.ok((select count(*) from public.list_meetups('EH6') where id = (select v from test.ids where k = 'm1')) = 0, 'once he leaves, it is gone from his list');
select test.as_user(:'E');
select test.ok((select count(*) from public.list_meetups('EH6') where id = (select v from test.ids where k = 'm1')) = 0, 'people who had not joined never see cancelled meet-ups');
select test.expect_error(format('select public.join_meetup(%L)', (select v from test.ids where k = 'm1')), 'meetup_closed', 'and cannot join one');
reset role;

\echo '--- retention: meet-ups older than 90 days are purged'
update public.meetups set starts_at = now() - interval '100 days' where id = (select v from test.ids where k = 'm2');
set role authenticated;
select test.expect_error($$ select public.purge_old_meetups() $$, '42501', 'people cannot run the purge');
reset role;
select test.ok(public.purge_old_meetups() = 1, 'the nightly purge removes the old meet-up');
select test.ok((select count(*) from public.meetup_attendees where meetup_id = (select v from test.ids where k = 'm2')) = 0, 'and its attendee list');

\echo '--- deleting an account removes everything'
set role authenticated;
select test.as_user(:'D');
select public.block_user((select v from test.ids where k = 'm1'), null);
select test.as_user(:'A');
select public.delete_my_account();
reset role;
select test.ok((select count(*) from public.meetups where organiser_id = :'A') = 0, 'Alice''s meet-ups are gone');
select test.ok((select count(*) from public.meetup_attendees where user_id = :'A') = 0, 'so are her attendee rows');
select test.ok((select count(*) from public.blocks where blocked_id = :'A' or blocker_id = :'A') = 0, 'and blocks involving her');
select test.ok((select count(*) from public.reports where reported_user_id = :'A') = 0, 'reports keep no link to her');
select test.ok((select count(*) from public.reports where reporter_id = :'D') = 10, 'other people''s reports stay for the moderator');
select test.ok((select count(*) from public.meetups where organiser_id = :'D') = 1, 'other people''s meet-ups are untouched');
set role authenticated;
select test.as_user(:'B');
select public.delete_my_account();
reset role;
select test.ok((select count(*) from public.reports where reporter_id = :'B') = 0, 'reports someone made go when they delete their account');

\echo 'All community RLS checks passed.'
