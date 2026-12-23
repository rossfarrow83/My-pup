-- Meet-ups, second version (0030_meetups2.sql), on a local PostgreSQL. Run with supabase/tests/run.sh.
-- Every check raises an error when it fails, so the script stops at the first problem.
--
--   1. who may call what: nothing for the public key, no direct reads of the new tables
--   2. organiser verification (account age, Road stops, code of conduct) before a first meet-up
--   3. venue safety: venue type and town, addresses, phone numbers and email addresses, the word filter
--   4. daylight hours and the longest meet-up
--   5. a new organiser's first meet-up waits for a moderator (and alerts them); approve and reject
--   6. capacity and the waitlist, promotion when someone leaves (skipping a blocked person)
--   7. attendee privacy: first names only, only for people going, none for someone you blocked
--   8. cancelling: notices for everyone going and waiting, the note, contact details refused
--   9. rate limits: upcoming meet-ups, cancellations
--  10. "Did everything go OK?": the window, once only, not_ok files a report
--  11. the admin console queue and decisions, with moderation_actions and the audit log; a suspension
--  12. retention: off by default (the purge keeps its 90 days), then exactly what is due; open reports keep a meet-up
--  13. download and delete my data
-- Every person and place here is made up.

\set ON_ERROR_STOP 1
\set QUIET 1
\set O   'a0000000-0000-4000-8000-00000000000a'
\set N   'a0000000-0000-4000-8000-00000000000b'
\set B   'a0000000-0000-4000-8000-00000000000c'
\set C   'a0000000-0000-4000-8000-00000000000d'
\set D   'a0000000-0000-4000-8000-00000000000e'
\set E   'a0000000-0000-4000-8000-00000000000f'
\set F   'a0000000-0000-4000-8000-000000000010'
\set G   'a0000000-0000-4000-8000-000000000011'
\set MOD 'a0000000-0000-4000-8000-0000000000ad'
\set ADM 'a0000000-0000-4000-8000-0000000000ae'

create schema test;
grant usage on schema test to anon, authenticated;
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
-- A time on a day from now, in the UK's time zone ("10:00" in 3 days).
create function test.at(days integer, hhmm text) returns timestamptz language sql stable as $$
  select ((current_date + days)::text || ' ' || hhmm)::timestamp at time zone 'Europe/London' $$;
create table test.ids (k text primary key, v uuid);
-- Create a meet-up with this venue, town and venue type (to check what is refused).
create function test.try_venue(venue text, town text, vtype text default 'cafe') returns void language sql as $$
  select null::void from (select public.create_meetup('Puppy prep chat', 'before', test.at(3, '10:00'), venue, 'ZZ1', 6, '2026-12', 60, vtype, town)) x $$;
create function test.id(k text) returns uuid language sql stable as $$ select v from test.ids where test.ids.k = $1 $$;
grant execute on all functions in schema test to anon, authenticated;
grant all on test.ids to authenticated;

-- Olive and Nell organise; Bea, Cal, Dot, Ezra and Fen join; Gus signed up today. Mo moderates.
insert into auth.users (id, email, created_at) values
  (:'O', 'olive@example.org', now() - interval '40 days'), (:'N', 'nell@example.org', now() - interval '40 days'),
  (:'B', 'bea@example.org', now() - interval '40 days'), (:'C', 'cal@example.org', now() - interval '40 days'),
  (:'D', 'dot@example.org', now() - interval '40 days'), (:'E', 'ezra@example.org', now() - interval '40 days'),
  (:'F', 'fen@example.org', now() - interval '40 days'), (:'G', 'gus@example.org', now()),
  (:'MOD', 'mo@trialrun.example', now() - interval '400 days'), (:'ADM', 'ada@trialrun.example', now() - interval '400 days');
insert into public.profiles (id, first_name, adult_confirmed) values
  (:'O', 'Olive Testperson', true), (:'N', 'Nell', true), (:'B', 'Bea', true), (:'C', 'Cal', true), (:'D', 'Dot', true),
  (:'E', 'Ezra', true), (:'F', 'Fen', true), (:'G', 'Gus', true), (:'MOD', 'Mo', true);
insert into public.admin_users (user_id, role, note) values (:'MOD', 'moderator', 'Test moderator'), (:'ADM', 'admin', 'Test admin');
-- Daylight hours: the same window all year here, so the checks do not depend on today's date.
update public.meetup_settings set winter_from = '09:00', winter_to = '16:00', summer_from = '09:00', summer_to = '16:00';

\echo '--- 1. who may call what'
select test.ok((select r ->> 'conduct_version' = '2026-12' and r -> 'venue_types' = '["cafe", "community_hall", "park_entrance", "library"]'::jsonb
                       and (r ->> 'min_account_days')::int = 14 and (r ->> 'min_road_stops')::int = 2 and (r ->> 'max_duration_minutes')::int = 120
                       and (r ->> 'require_verification')::boolean and (r ->> 'new_organiser_approval')::boolean
                       from (select public.meetup_rules() r) x), 'the rules: code of conduct, venue types and the defaults');
select test.ok((select s.max_upcoming_organised = 3 and s.max_cancellations_30_days = 3 and s.waitlist_max = 12 and s.checkin_days = 7
                       and s.time_zone = 'Europe/London' from public.meetup_settings s), 'default rate limits, waitlist and check-in window');
set role anon;
select test.expect_error($$ select public.meetup_rules() $$, '42501', 'the public key cannot read the rules');
select test.expect_error($$ select public.my_meetups() $$, '42501', 'or list anyone''s meet-ups');
select test.expect_error($$ select public.join_meetup_waitlist(gen_random_uuid()) $$, '42501', 'or join a waitlist');
select test.expect_error($$ select public.admin_meetup_queue('pending') $$, '42501', 'or open the moderation queue');
reset role;
set role authenticated;
select test.as_user(:'B');
select test.expect_error($$ select * from public.meetup_waitlist $$, '42501', 'signed-in people cannot read waitlists directly');
select test.expect_error($$ select * from public.meetup_notices $$, '42501', 'or notices');
select test.expect_error($$ select * from public.meetup_checkins $$, '42501', 'or check-ins');
select test.expect_error($$ select * from public.meetup_organisers $$, '42501', 'or who is verified');
select test.expect_error($$ select * from public.meetup_settings $$, '42501', 'or the settings table (meetup_rules() gives them)');
select test.expect_error($$ select public.meetup_promote(gen_random_uuid()) $$, '42501', 'nobody can hand out waitlist places by hand');
select test.expect_error($$ select public.admin_meetup_queue('pending') $$, 'not_admin', 'the queue is for moderators');
select test.expect_error(format('select public.admin_meetup_decision(%L, %L, %L)', gen_random_uuid(), 'approve', 'looks fine'), 'not_admin', 'and so are decisions');
reset role;

\echo '--- 2. organiser verification'
set role authenticated;
select test.as_user(:'O');
select test.ok((select (s ->> 'verified')::boolean = false and (s ->> 'account_ok')::boolean and (s ->> 'account_days')::int >= 39
                       and (s ->> 'needs_approval')::boolean from (select public.organiser_status() s) x), 'Olive: not verified yet, account old enough');
select test.expect_error(format('select public.create_meetup(%L, %L, %L, %L, %L, 6, %L, 60, %L, %L)', 'Before your puppy chat', 'before',
  test.at(3, '10:00'), 'Testville Library', 'ZZ1', '2026-12', 'library', 'Testville'), 'organiser_not_verified', 'a first meet-up needs the verification step');
select test.expect_error($$ select public.organiser_verify(null, 3) $$, 'conduct_required', 'verification needs the code of conduct');
select test.expect_error($$ select public.organiser_verify('2026-12', 1) $$, 'road_stops_required', 'and the first two Road stops');
select test.ok((select (public.organiser_verify('2026-12', 3) ->> 'verified')::boolean), 'with both, Olive is verified (no ID documents)');
select test.as_user(:'G');
select test.expect_error($$ select public.organiser_verify('2026-12', 10) $$, 'account_too_new', 'an account from today cannot organise yet');
select test.as_user(:'N');
select public.organiser_verify('2026-12', 2);
reset role;
select test.ok((select count(*) from public.meetup_organisers) = 2 and not exists (select 1 from public.meetup_organisers where user_id = :'G'),
  'only the people who passed are recorded');

\echo '--- 3. venue safety'
set role authenticated;
select test.as_user(:'O');
select test.expect_error($$ select test.try_venue('Testville Library', 'Testville', null) $$, 'venue_type_required', 'a venue type from the list is needed');
select test.expect_error($$ select test.try_venue('Testville Library', 'Testville', 'pub') $$, 'invalid_input', 'and only from the list');
select test.expect_error($$ select test.try_venue('Testville Library', null) $$, 'town_required', 'and a town, for the map search link');
select test.expect_error($$ select test.try_venue('4 Example Way', 'Testville') $$, 'venue_address', 'a house number and street are refused');
select test.expect_error($$ select test.try_venue('12a Sample', 'Testville') $$, 'venue_address', 'a venue that starts with a number is refused');
select test.expect_error($$ select test.try_venue('Cafe at No. 7', 'Testville') $$, 'venue_address', '"No. 7" is refused');
select test.expect_error($$ select test.try_venue('Sam''s house', 'Testville') $$, 'venue_address', '"Sam''s house" is refused');
select test.expect_error($$ select test.try_venue('Our flat', 'Testville') $$, 'venue_address', '"our flat" is refused');
select test.expect_error($$ select test.try_venue('The back garden', 'Testville') $$, 'venue_address', '"back garden" is refused');
select test.expect_error($$ select test.try_venue('Testville Library', '9 Sample Close') $$, 'contact_details', 'an address as the town is refused');
select test.expect_error($$ select test.try_venue('Ring 07700 900123', 'Testville') $$, 'contact_details', 'a UK mobile number is refused');
select test.expect_error($$ select test.try_venue('Testville Library', '+44 7700 900123') $$, 'contact_details', 'so is +44');
select test.expect_error($$ select test.try_venue('Cafe, email test@example.org', 'Testville') $$, 'contact_details', 'and an email address');
select test.expect_error($$ select test.try_venue('Testville Library', 'Sh1t Town') $$, 'objectionable', 'the word filter checks the town');
select test.ok(not public.venue_looks_like_address('Testville Library, children''s corner') and not public.venue_looks_like_address('Park entrance by the bandstand')
               and not public.venue_looks_like_address('Community hall, room 2') and not public.venue_looks_like_address('Café Example') and not public.venue_looks_like_address('Glass House Café'),
  'ordinary venue names are fine (a number at the end is not a house number)');
reset role;

\echo '--- 4. daylight hours and the longest meet-up'
set role authenticated;
select test.as_user(:'O');
select test.expect_error(format('select public.create_meetup(%L, %L, %L, %L, %L, 6, %L, 60, %L, %L)', 'Early walk', 'walk',
  test.at(3, '07:30'), 'North gate', 'ZZ1', '2026-12', 'park_entrance', 'Testville'), 'outside_daylight', 'a start before the daylight window is refused');
select test.expect_error(format('select public.create_meetup(%L, %L, %L, %L, %L, 6, %L, 90, %L, %L)', 'Late chat', 'before',
  test.at(3, '15:00'), 'Testville Library', 'ZZ1', '2026-12', 'library', 'Testville'), 'outside_daylight', 'so is an end after it');
select test.expect_error(format('select public.create_meetup(%L, %L, %L, %L, %L, 6, %L, 150, %L, %L)', 'Long chat', 'before',
  test.at(3, '10:00'), 'Testville Library', 'ZZ1', '2026-12', 'library', 'Testville'), 'too_long', 'longer than two hours is refused');
reset role;
update public.meetup_settings set max_duration_minutes = 90;
set role authenticated;
select test.as_user(:'O');
select test.expect_error(format('select public.create_meetup(%L, %L, %L, %L, %L, 6, %L, 100, %L, %L)', 'Long chat', 'before',
  test.at(3, '10:00'), 'Testville Library', 'ZZ1', '2026-12', 'library', 'Testville'), 'too_long', 'the cap can be lowered in meetup_settings');
reset role;
update public.meetup_settings set max_duration_minutes = 120;

\echo '--- 5. a new organiser''s first meet-up waits for a moderator'
set role authenticated;
select test.as_user(:'O');
insert into test.ids values ('m1', public.create_meetup('Before your puppy: kit and cake', 'before', test.at(3, '10:00'), 'Testville Library',
  'ZZ1 9ZZ', 3, '2026-12', 60, 'library', 'Testville'));
select test.ok((select approval = 'pending' and mine and venue_type = 'library' and town = 'Testville' and area = 'ZZ1'
                from public.list_meetups('ZZ1') where id = test.id('m1')), 'Olive sees it, pending, with its venue type and town; only the district is kept');
reset role;
select test.ok((select count(*) from public.scheduled_sends where template = 'moderator_alert' and vars ? 'meetup') = 1, 'the moderator gets an alert');
set role authenticated;
select test.as_user(:'B');
select test.ok((select count(*) from public.list_meetups('ZZ1')) = 0, 'nobody else sees a pending meet-up');
select test.expect_error(format('select public.join_meetup(%L)', test.id('m1')), 'meetup_not_found', 'or can join it');
select test.expect_error(format('select public.join_meetup_waitlist(%L)', test.id('m1')), 'meetup_not_found', 'or wait for it');
select test.as_user(:'O');
select test.ok((select (public.organiser_status() ->> 'needs_approval')::boolean), 'until one is approved, the next would wait too');
select test.as_user(:'MOD');
select test.ok((select jsonb_array_length(q) = 1 and q -> 0 ->> 'title' = 'Before your puppy: kit and cake' and q -> 0 -> 'organiser' ->> 'first_name' = 'Olive'
                       and (q -> 0 -> 'organiser' ->> 'road_stops')::int = 3 and q -> 0 -> 'organiser' ->> 'verified_at' is not null
                       and (q -> 0 -> 'organiser' ->> 'account_days')::int >= 39 and position('olive@example.org' in q::text) = 0
                       from (select public.admin_meetup_queue('pending') q) x), 'the moderator sees it with the organiser''s first name and checks, never an email');
select test.expect_error(format('select public.admin_meetup_decision(%L, %L, %L)', test.id('m1'), 'approve', ''), 'reason_required', 'a decision needs a reason');
select public.admin_meetup_decision(test.id('m1'), 'approve', 'Public library, daytime, sensible title');
select test.expect_error(format('select public.admin_meetup_decision(%L, %L, %L)', test.id('m1'), 'approve', 'again'), 'already_closed', 'approving twice is refused');
reset role;
select test.ok((select approval = 'approved' and reviewed_by = :'MOD' and reviewed_at is not null from public.meetups where id = test.id('m1')), 'approved, with who and when');
select test.ok(exists (select 1 from public.moderation_actions where action = 'approve_meetup' and meetup_id = test.id('m1') and target_user_id = :'O' and actor_id = :'MOD'),
  'the decision is in moderation_actions');
select test.ok(exists (select 1 from public.admin_audit where action = 'meetup_approved' and target_id = test.id('m1')::text and reason like 'Public library%'),
  'and in the audit log with the reason');
select test.ok(exists (select 1 from public.meetup_notices where user_id = :'O' and kind = 'approved'), 'Olive gets a notice');
set role authenticated;
select test.as_user(:'O');
insert into test.ids values ('m2', public.create_meetup('Puppy walk and play', 'walk', test.at(4, '11:00'), 'Main gate', 'ZZ1', 6, '2026-12', 45, 'park_entrance', 'Testville'));
select test.ok((select approval = 'approved' from public.list_meetups('ZZ1') where id = test.id('m2')), 'once one was approved, her next meet-up goes straight up');
select test.as_user(:'N');
insert into test.ids values ('n1', public.create_meetup('Puppy questions', 'before', test.at(5, '10:00'), 'Example Community Hall', 'ZZ1', 6, '2026-12', 60, 'community_hall', 'Testville'));
select test.as_user(:'MOD');
select public.admin_meetup_decision(test.id('n1'), 'reject', 'Venue is not a public place');
reset role;
select test.ok((select approval = 'rejected' and status = 'cancelled' and cancelled_by = 'moderator' from public.meetups where id = test.id('n1')),
  'a rejected meet-up is cancelled by the moderator');
select test.ok((select count(*) from public.meetup_notices where user_id = :'N' and kind = 'rejected') = 1
               and not exists (select 1 from public.meetup_notices where user_id = :'N' and kind = 'cancelled'), 'Nell gets one notice: rejected');
select test.ok(exists (select 1 from public.moderation_actions where action = 'reject_meetup' and meetup_id = test.id('n1')), 'recorded');

\echo '--- 6. capacity and the waitlist'
set role authenticated;
select test.as_user(:'B');
select test.ok(public.join_meetup_waitlist(test.id('m1')) = 'going', 'Bea joins (a place is free)');
select test.as_user(:'C');
select public.join_meetup(test.id('m1'));
select test.as_user(:'D');
select test.expect_error(format('select public.join_meetup(%L)', test.id('m1')), 'meetup_full', 'with 3 of 3 going, joining is refused');
select test.ok(public.join_meetup_waitlist(test.id('m1')) = 'waitlist', 'but Dot can wait for a place');
select test.ok(public.join_meetup_waitlist(test.id('m1')) = 'waitlist', 'asking again changes nothing');
select test.ok((select on_waitlist and waitlist_position = 1 and waitlist = 1 and not joined and attendees is null and going = 3
                from public.list_meetups('ZZ1') where id = test.id('m1')), 'Dot sees she is first on the waitlist, and no names');
-- Dot joined the waitlist just before Ezra (each check runs as one transaction, so both would share one now())
reset role;
update public.meetup_waitlist set created_at = created_at - interval '1 millisecond' where user_id = :'D';
set role authenticated;
select test.as_user(:'E');
select test.ok(public.join_meetup_waitlist(test.id('m1')) = 'waitlist', 'Ezra waits too');
select test.ok((select waitlist_position = 2 from public.list_meetups('ZZ1') where id = test.id('m1')), 'second');
reset role;
update public.meetup_settings set waitlist_max = 2;
set role authenticated;
select test.as_user(:'F');
select test.expect_error(format('select public.join_meetup_waitlist(%L)', test.id('m1')), 'waitlist_full', 'a full waitlist is refused');
reset role;
update public.meetup_settings set waitlist_max = 12;
-- Cal has blocked Ezra (in another meet-up), so Ezra cannot be given a place while Cal is going.
insert into public.blocks (blocker_id, blocked_id) values (:'C', :'E');
set role authenticated;
select test.as_user(:'B');
select public.leave_meetup(test.id('m1'));
reset role;
select test.ok(exists (select 1 from public.meetup_attendees where meetup_id = test.id('m1') and user_id = :'D' and first_name = 'Dot')
               and not exists (select 1 from public.meetup_waitlist where meetup_id = test.id('m1') and user_id = :'D'),
  'when Bea leaves, Dot, first on the waitlist, gets her place');
select test.ok(exists (select 1 from public.meetup_notices where user_id = :'D' and kind = 'promoted' and meetup_id = test.id('m1')), 'and a notice');
set role authenticated;
select test.as_user(:'D');
select public.leave_meetup(test.id('m1'));
reset role;
select test.ok(exists (select 1 from public.meetup_waitlist where meetup_id = test.id('m1') and user_id = :'E')
               and (select count(*) from public.meetup_attendees where meetup_id = test.id('m1')) = 2,
  'when Dot leaves, Ezra is skipped (Cal, who is going, blocked him) and keeps waiting');
delete from public.blocks where blocker_id = :'C' and blocked_id = :'E';
set role authenticated;
select test.as_user(:'E');
select public.leave_meetup(test.id('m1'));
select test.ok((select not on_waitlist and waitlist = 0 from public.list_meetups('ZZ1') where id = test.id('m1')), 'leaving the waitlist works too');
reset role;

\echo '--- 7. attendee privacy'
set role authenticated;
select test.as_user(:'B');
select public.join_meetup(test.id('m2'));
select test.as_user(:'C');
select public.join_meetup(test.id('m2'));
select test.as_user(:'F');
select test.ok((select going = 3 and attendees is null from public.list_meetups('ZZ1') where id = test.id('m2')), 'someone not going sees a count, no names');
select test.as_user(:'B');
select test.ok((select string_agg(e ->> 'first_name', ',' order by e ->> 'first_name') = 'Bea,Cal,Olive'
                       and bool_and((select count(*) from jsonb_object_keys(e)) = 4)
                from public.list_meetups('ZZ1') l, jsonb_array_elements(l.attendees) e where l.id = test.id('m2')),
  'someone going sees first names only (Olive, not her surname), with no account ids or emails');
reset role;
insert into public.blocks (blocker_id, blocked_id) values (:'C', :'B');
set role authenticated;
select test.as_user(:'C');
select test.ok((select count(*) filter (where e ->> 'first_name' is null) = 1 and count(*) = 3 and position('Bea' in string_agg(e::text, '')) = 0
                from public.list_meetups('ZZ1') l, jsonb_array_elements(l.attendees) e where l.id = test.id('m2')),
  'Cal does not see the name of Bea, whom he blocked');
select test.as_user(:'B');
select test.ok((select count(*) filter (where e ->> 'first_name' is null) = 1
                from public.list_meetups('ZZ1') l, jsonb_array_elements(l.attendees) e where l.id = test.id('m2')),
  'and Bea does not see his (blocks work both ways)');
reset role;
delete from public.blocks where blocker_id = :'C' and blocked_id = :'B';

\echo '--- 8. cancelling'
set role authenticated;
select test.as_user(:'D');
select test.ok(public.join_meetup_waitlist(test.id('m2')) = 'going', 'with a place free, Dot just joins');
reset role;
update public.meetups set max_people = 4 where id = test.id('m2');
set role authenticated;
select test.as_user(:'E');
select test.ok(public.join_meetup_waitlist(test.id('m2')) = 'waitlist', 'Ezra waits for the walk');
select test.as_user(:'O');
select test.expect_error(format('select public.cancel_meetup(%L, %L)', test.id('m2'), 'Text me on 07700 900123'), 'contact_details', 'a cancellation note cannot hold a phone number');
select test.as_user(:'B');
select test.expect_error(format('select public.cancel_meetup(%L)', test.id('m2')), 'not_allowed', 'only the organiser can cancel');
select test.as_user(:'O');
select public.cancel_meetup(test.id('m2'), 'Sorry, the park is closed for an event.');
reset role;
select test.ok((select status = 'cancelled' and cancelled_by = 'organiser' and cancelled_at is not null and cancel_note like 'Sorry%'
                from public.meetups where id = test.id('m2')), 'cancelled by the organiser, with when and the note');
select test.ok((select array_agg(user_id order by user_id) from public.meetup_notices where meetup_id = test.id('m2') and kind = 'cancelled' and by_whom = 'organiser')
               = array[:'B', :'C', :'D', :'E']::uuid[], 'everyone going and waiting gets a notice; Olive does not');
select test.ok(not exists (select 1 from public.meetup_waitlist where meetup_id = test.id('m2')), 'the waitlist is cleared');
set role authenticated;
select test.as_user(:'E');
select test.ok((select n -> 0 ->> 'kind' = 'cancelled' and n -> 0 ->> 'by' = 'organiser' and n -> 0 -> 'meetup' ->> 'cancel_note' like 'Sorry%'
                       and not (n -> 0 ->> 'read')::boolean from (select public.my_meetup_notices() n) x), 'Ezra sees the notice and the note in the app');
select public.meetup_notices_seen();
select test.ok((select bool_and((e ->> 'read')::boolean) from jsonb_array_elements(public.my_meetup_notices()) e), 'and can mark them read');
select test.as_user(:'B');
select test.ok((select status = 'cancelled' and cancel_note like 'Sorry%' from public.my_meetups() where id = test.id('m2')), 'Bea sees it cancelled in her meet-ups');
select test.as_user(:'F');
select test.ok((select count(*) from public.list_meetups('ZZ1') where id = test.id('m2')) = 0, 'people who were not going never see it');
reset role;

\echo '--- 9. rate limits'
update public.meetup_settings set max_upcoming_organised = 1, max_cancellations_30_days = 1;
set role authenticated;
select test.as_user(:'O');
select test.ok((select (s ->> 'upcoming')::int = 1 and (s ->> 'cancellations_30_days')::int = 1 from (select public.organiser_status() s) x), 'her status counts them');
select test.expect_error(format('select public.create_meetup(%L, %L, %L, %L, %L, 6, %L, 60, %L, %L)', 'Another chat', 'before',
  test.at(6, '10:00'), 'Testville Library', 'ZZ1', '2026-12', 'library', 'Testville'), 'too_many_upcoming', 'at most N upcoming meet-ups at a time');
reset role;
update public.meetup_settings set max_upcoming_organised = 3;
set role authenticated;
select test.as_user(:'O');
select test.expect_error(format('select public.create_meetup(%L, %L, %L, %L, %L, 6, %L, 60, %L, %L)', 'Another chat', 'before',
  test.at(6, '10:00'), 'Testville Library', 'ZZ1', '2026-12', 'library', 'Testville'), 'too_many_cancellations', 'and not after too many cancellations');
reset role;
update public.meetup_settings set max_cancellations_30_days = 3;
set role authenticated;
select test.as_user(:'O');
insert into test.ids values ('m3', public.create_meetup('Puppy prep, round two', 'before', test.at(7, '10:00'), 'Example Cafe', 'ZZ1', 2, '2026-12', 60, 'cafe', 'Testville'));
select test.expect_error(format('select public.create_meetup(%L, %L, %L, %L, %L, 6, %L, 60, %L, %L)', 'Fourth chat', 'before',
  test.at(6, '10:00'), 'Testville Library', 'ZZ1', '2026-12', 'library', 'Testville'), 'too_many_meetups', '0002''s 3 meet-ups a week still holds');
reset role;

\echo '--- 10. "Did everything go OK?"'
set role authenticated;
select test.as_user(:'B');
select public.join_meetup(test.id('m1'));
select test.expect_error(format('select public.meetup_checkin(%L, %L)', test.id('m1'), 'ok'), 'checkin_too_early', 'not before it has ended');
reset role;
update public.meetups set starts_at = now() - interval '3 hours' where id = test.id('m1');
set role authenticated;
select test.as_user(:'B');
select test.ok((select checkin_open and ended and checkin is null from public.my_meetups() where id = test.id('m1')), 'afterwards it is open in her meet-ups');
select public.meetup_checkin(test.id('m1'), 'ok');
select test.expect_error(format('select public.meetup_checkin(%L, %L)', test.id('m1'), 'not_ok'), 'already_checked_in', 'once only');
select test.ok((select checkin = 'ok' from public.my_meetups() where id = test.id('m1')), 'her answer shows');
select test.as_user(:'F');
select test.expect_error(format('select public.meetup_checkin(%L, %L)', test.id('m1'), 'ok'), 'meetup_not_found', 'only for people who went');
select test.as_user(:'C');
select test.expect_error(format('select public.meetup_checkin(%L, %L, %L)', test.id('m1'), 'not_ok', 'nonsense'), 'invalid_input', 'a report needs a known reason');
select public.meetup_checkin(test.id('m1'), 'not_ok', 'harassment', 'The organiser kept asking for my address.');
select test.as_user(:'O');
select public.meetup_checkin(test.id('m1'), 'not_ok', 'dog_welfare', null);
reset role;
select test.ok((select count(*) from public.reports where meetup_id = test.id('m1') and status = 'open') = 2
               and exists (select 1 from public.reports where meetup_id = test.id('m1') and reporter_id = :'C' and reason = 'harassment' and reported_user_id = :'O' and kind = 'meetup')
               and exists (select 1 from public.reports where meetup_id = test.id('m1') and reporter_id = :'O' and reported_user_id is null),
  'not_ok files a report at once (about the organiser, or about nobody when she answers)');
select test.ok((select count(*) from public.meetup_checkins where meetup_id = test.id('m1') and report_id is not null) = 2, 'linked to the check-in');
select test.ok((select (vars ->> 'meetup')::int >= 2 from public.scheduled_sends where template = 'moderator_alert'), 'and alerts the moderator');
update public.meetups set starts_at = now() - interval '9 days' where id = test.id('m1');
set role authenticated;
select test.as_user(:'O');
select test.ok(coalesce((select not checkin_open from public.my_meetups() where id = test.id('m1')), true), 'after the window it closes');
select test.expect_error(format('select public.meetup_checkin(%L, %L)', test.id('m1'), 'ok'), 'checkin_closed', 'and answers are refused');
reset role;
update public.meetups set starts_at = now() - interval '3 hours' where id = test.id('m1');

\echo '--- 11. the admin console'
set role authenticated;
select test.as_user(:'MOD');
select test.ok((select jsonb_array_length(q) = 1 and q -> 0 ->> 'id' = test.id('m1')::text and (q -> 0 ->> 'open_reports')::int = 2
                       and (q -> 0 ->> 'checkins_not_ok')::int = 2 and (q -> 0 ->> 'checkins_ok')::int = 1
                       and q -> 0 ->> 'oldest_open_report_at' is not null and q -> 0 -> 'report_reasons' ? 'harassment'
                       and position('Cal' in q::text) = 0 and position('Bea' in q::text) = 0
                       from (select public.admin_meetup_queue('reported') q) x), 'reported: the meet-up, its open reports and check-ins, no attendee names');
select test.ok((select jsonb_array_length(q) = 2 and q -> 0 ->> 'cancelled_by' in ('organiser', 'moderator')
                from (select public.admin_meetup_queue('cancelled') q) x), 'recently cancelled: the walk and the rejected one');
select test.expect_error($$ select public.admin_meetup_queue('everything') $$, 'invalid_input', 'unknown views are refused');
select test.expect_error(format('select public.admin_meetup_decision(%L, %L, %L)', test.id('m1'), 'delete', 'because'), 'invalid_input', 'unknown decisions too');
select public.admin_meetup_decision(test.id('m1'), 'hide', 'Investigating two reports');
reset role;
select test.ok((select hidden from public.meetups where id = test.id('m1')) and exists (select 1 from public.moderation_actions where action = 'hide_meetup' and meetup_id = test.id('m1'))
               and exists (select 1 from public.admin_audit where action = 'meetup_hidden' and target_id = test.id('m1')::text), 'hide reuses 0005 (moderation_actions and audit)');
select test.ok((select array_agg(user_id order by user_id) from public.meetup_notices where meetup_id = test.id('m1') and kind = 'hidden') = array[:'B', :'C']::uuid[],
  'the people going are told it was taken down');
set role authenticated;
select test.as_user(:'MOD');
select public.admin_meetup_decision(test.id('m1'), 'unhide', 'Reviewed, reports were about something else');
select public.admin_meetup_decision(test.id('m1'), 'cancel', 'Organiser warned; cancelling to be safe');
select test.expect_error(format('select public.admin_meetup_decision(%L, %L, %L)', test.id('m1'), 'cancel', 'again'), 'already_closed', 'cancelling twice is refused');
-- Warn and suspend reuse admin_sanction_user (0005).
select public.admin_sanction_user(:'N', 'warning', 'Tried to meet at a private address');
reset role;
select test.ok((select status = 'cancelled' and cancelled_by = 'moderator' from public.meetups where id = test.id('m1'))
               and exists (select 1 from public.meetup_notices where meetup_id = test.id('m1') and kind = 'cancelled' and by_whom = 'moderator' and user_id = :'O'),
  'a moderator''s cancellation tells the organiser too');
select test.ok(exists (select 1 from public.moderation_actions where action = 'cancel_meetup' and meetup_id = test.id('m1') and reason like 'Organiser warned%')
               and exists (select 1 from public.admin_audit where action = 'meetup_cancelled' and target_id = test.id('m1')::text), 'recorded with the reason');
set role authenticated;
select test.as_user(:'N');
insert into test.ids values ('n2', public.create_meetup('Puppy questions again', 'before', test.at(5, '10:00'), 'Example Community Hall', 'ZZ1', 6, '2026-12', 60, 'community_hall', 'Testville'));
select test.as_user(:'MOD');
select public.admin_sanction_user(:'N', 'suspension', 'Second problem', 30);
reset role;
select test.ok((select status = 'cancelled' and cancelled_by = 'moderator' from public.meetups where id = test.id('n2')), 'a suspension cancels the organiser''s meet-ups, as a moderator');
set role authenticated;
select test.as_user(:'N');
select test.expect_error($$ select public.my_meetups() $$, 'meetups_suspended', 'and a suspended person cannot use meet-ups');
select test.expect_error($$ select public.organiser_verify('2026-12', 3) $$, 'meetups_suspended', 'or verify again');
reset role;

\echo '--- 12. retention'
select test.ok(exists (select 1 from public.retention_settings where item = 'meetups_past' and period = interval '90 days'), 'meetups_past has the 90 days the privacy notice states (0045; deleting waits for the switch)');
update public.meetups set starts_at = now() - interval '100 days' where id in (test.id('m1'), test.id('n1'));
select test.ok(public.purge_old_meetups() = 1, 'the old purge keeps its 90 days, and keeps the meet-up with open reports');
select test.ok(exists (select 1 from public.meetups where id = test.id('m1')) and not exists (select 1 from public.meetups where id = test.id('n1')), 'm1 (reports open) stays, n1 goes');
update public.reports set status = 'reviewed', resolved_at = now() where meetup_id = test.id('m1');
update public.retention_settings set period = interval '30 days', note = 'test' where item = 'meetups_past';
select test.ok((public.run_retention(true) -> 'items' ->> 'meetups_past')::int = 1, 'once the reports are closed, the dry run counts it');
update public.retention_control set retention_enabled = true;   -- the switch (0045)
select test.ok((public.run_retention() -> 'items' ->> 'meetups_past')::int = 1, 'and the run deletes it');
update public.retention_control set retention_enabled = false;
select test.ok(not exists (select 1 from public.meetups where id = test.id('m1')), 'it is gone');
select test.ok(not exists (select 1 from public.meetup_checkins where meetup_id = test.id('m1')) and not exists (select 1 from public.meetup_notices where meetup_id = test.id('m1'))
               and (select count(*) from public.reports where reporter_id = :'C' and meetup_id is null) = 1,
  'its check-ins and notices go with it; the reports stay, without the link');
select test.ok(exists (select 1 from public.meetups where id = test.id('m2')), 'a recent meet-up is kept');
update public.retention_settings set period = interval '90 days', note = null where item = 'meetups_past';

\echo '--- 13. download and delete my data'
set role authenticated;
select test.as_user(:'C');
select public.join_meetup(test.id('m3'));
select test.as_user(:'E');
select public.join_meetup_waitlist(test.id('m3'));
create temporary table mine as select public.export_my_data() as j;
reset role;
select test.ok((select jsonb_array_length(j -> 'meetup_activity' -> 'waitlists') = 1 and jsonb_array_length(j -> 'meetup_activity' -> 'notices') = 1
                       and j -> 'meetup_activity' -> 'organiser_verification' = 'null'::jsonb from mine), 'Ezra''s download has his waitlist place and notices');
select test.ok((select position('Olive' in j::text) = 0 and position('olive@example.org' in j::text) = 0 and position('Cal' in j::text) = 0
                       and position(:'O' in j::text) = 0 from mine), 'and nobody else''s name, email or id');
set role authenticated;
select test.as_user(:'O');
create temporary table olive as select public.export_my_data() as j;
reset role;
select test.ok((select (j -> 'meetup_activity' -> 'organiser_verification' ->> 'road_stops')::int = 3 and j -> 'meetup_activity' -> 'organiser_verification' ->> 'first_approved_at' is not null
                       and jsonb_array_length(j -> 'meetup_activity' -> 'organised_details') >= 2 from olive), 'Olive''s download has her verification and meet-up details');
set role authenticated;
select test.as_user(:'ADM');
select test.ok((select j ? 'meetup_activity' from (select public.admin_export_user(:'E', 'SAR-MEET-001') j) x), 'the admin export has the section too');
select test.as_user(:'E');
select public.delete_my_account();
select test.as_user(:'O');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from public.meetup_waitlist where user_id in (:'E', :'O')) and not exists (select 1 from public.meetup_notices where user_id in (:'E', :'O'))
               and not exists (select 1 from public.meetup_checkins where user_id in (:'E', :'O')) and not exists (select 1 from public.meetup_organisers where user_id in (:'E', :'O'))
               and not exists (select 1 from public.meetups where organiser_id = :'O'), 'deleting an account leaves no waitlist place, notice, check-in, verification or meet-up');
select test.ok(exists (select 1 from public.meetup_organisers where user_id = :'N') and exists (select 1 from auth.users where id = :'C'), 'and other people are untouched');

\echo 'meetups2_check: all passed'
