-- Checks the admin console's database side, 0005_admin.sql, on a local PostgreSQL: who may use the admin functions,
-- the audit log, the moderation queue and its actions, suspensions and bans enforced in the meet-up functions and
-- row-level security, the word filter, concern reports, partner verification, people and data requests, the waitlist,
-- the aggregate views and the single deletion path.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, every migration and word-filter.sql, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0c000000-0000-0000-0000-000000000001'
\set MOD '0c000000-0000-0000-0000-000000000002'
\set A   '0d000000-0000-0000-0000-000000000001'
\set B   '0d000000-0000-0000-0000-000000000002'
\set C   '0d000000-0000-0000-0000-000000000003'
\set D   '0d000000-0000-0000-0000-000000000004'
\set P   '0d000000-0000-0000-0000-000000000005'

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
create table test.ids (k text primary key, v text);
create function test.id(key text) returns text language sql stable as $$ select v from test.ids where k = key $$;
create function test.uid(key text) returns uuid language sql stable as $$ select v::uuid from test.ids where k = key $$;
grant all on test.ids to anon, authenticated;
grant execute on all functions in schema test to anon, authenticated;

-- Ada is an admin, Mo a moderator. Alice organises meet-ups, Bob and Cara join them, Dan is about to be banned,
-- Pat runs a rescue in the partner portal.
insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'), (:'A', 'alice@example.com'),
  (:'B', 'bob@example.com'), (:'C', 'cara@example.com'), (:'D', 'dan@example.com'), (:'P', 'pat@rescue.example');
insert into public.profiles (id, first_name, adult_confirmed) values
  (:'A', 'Alice Smith', true), (:'B', 'Bob', true), (:'C', 'Cara', true), (:'D', 'Dan', true), (:'P', 'Pat', true);
-- The only way to add an admin: SQL in the dashboard (supabase/README.md).
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');
-- Meet-ups v2 (0030) rules off: these checks are about 0002 and 0005. meetups2_check.sql checks them with the rules on.
update public.meetup_settings set require_verification = false, new_organiser_approval = false, require_venue_type = false,
  winter_from = null, winter_to = null, summer_from = null, summer_to = null, max_upcoming_organised = null, max_cancellations_30_days = null;

\echo '--- who may use the admin functions'
set role anon;
select test.expect_error($$ select public.admin_dashboard() $$, '42501', 'the public key cannot call admin functions');
select test.expect_error($$ select public.my_admin_role() $$, '42501', 'or ask about admin roles');
select test.expect_error($$ select * from public.admin_users $$, '42501', 'or read admin_users');
select test.expect_error($$ select * from public.admin_audit $$, '42501', 'or the audit log');
select test.expect_error($$ select * from public.concern_reports $$, '42501', 'or concern reports');
select test.expect_error($$ select * from public.admin_stats_learning $$, '42501', 'or the dashboard views');
reset role;
set role authenticated;
select test.as_user(:'A');
select test.ok(public.my_admin_role() is null, 'someone who is not an admin has no admin role');
select test.expect_error($$ select public.admin_dashboard() $$, 'not_admin', 'and is refused the dashboard');
select test.expect_error($$ select public.admin_report_queue() $$, 'not_admin', 'the report queue');
select test.expect_error($$ select public.admin_find_user('bob@example.com', 'curious') $$, 'not_admin', 'looking people up');
select test.expect_error($$ select public.admin_waitlist(false) $$, 'not_admin', 'the waitlist');
select test.expect_error($$ select public.admin_export_user('0d000000-0000-0000-0000-000000000002', 'curious') $$, 'not_admin', 'data exports');
select test.expect_error($$ select public.admin_delete_user('0d000000-0000-0000-0000-000000000002', 'x x x', 'bob@example.com') $$, 'not_admin', 'and deleting accounts');
select test.expect_error($$ insert into public.admin_users (user_id, role) values ('0d000000-0000-0000-0000-000000000001', 'admin') $$, '42501', 'nobody can make themselves an admin through the API');
select test.expect_error($$ select * from public.admin_users $$, '42501', 'or read the list of admins');
select test.ok((select count(*) from public.admin_audit) = 0, 'a non-admin sees no audit rows');
select test.expect_error($$ select * from public.admin_stats_signups_weekly $$, '42501', 'signed-in people cannot read the dashboard views directly');
select test.as_user('');
select test.expect_error($$ select public.admin_dashboard() $$, 'not_signed_in', 'signed out: not signed in');
select test.as_user(:'MOD');
select test.ok(public.my_admin_role() = 'moderator', 'the moderator sees their role');
select test.expect_error($$ select public.admin_find_user('bob@example.com', 'support ticket 12') $$, 'not_admin', 'a moderator cannot look people up (admins only)');
select test.expect_error($$ select public.admin_partner_orgs('pending') $$, 'not_admin', 'or verify partners');
select test.expect_error($$ select public.admin_waitlist(true) $$, 'not_admin', 'or see the waitlist');
select test.as_user(:'ADM');
select test.ok(public.my_admin_role() = 'admin', 'the admin sees their role');
reset role;

\echo '--- meet-ups and reports to moderate'
set role authenticated;
select test.as_user(:'A');
insert into test.ids values ('m1', public.create_meetup('Before your puppy: checklists and cake', 'before', now() + interval '2 days', 'Leith Library', 'EH6', 6, '2026-12'));
insert into test.ids values ('m2', public.create_meetup('Sunday puppy walk', 'walk', now() + interval '5 days', 'Leith Links', 'EH6', 6, '2026-12'));
select test.as_user(:'B');
select public.join_meetup(test.uid('m1'));
select test.as_user(:'C');
select public.join_meetup(test.uid('m1'));
select public.report_meetup(test.uid('m1'), 'home_address', 'The venue looked like a house to me');
select test.as_user(:'B');
select public.report_user(test.uid('m1'), null, 'harassment', 'Kept messaging me');
reset role;
insert into test.ids select 'r_meetup', id from public.reports where reporter_id = :'C';
insert into test.ids select 'r_person', id from public.reports where reporter_id = :'B';
-- the meet-up was reported first (each check runs as one transaction, so both reports would share one now(); a
-- millisecond orders them without moving either to another day)
update public.reports set created_at = created_at - interval '1 millisecond' where id = test.uid('r_meetup');
select test.ok((select kind from public.reports where id = test.uid('r_meetup')) = 'meetup' and (select kind from public.reports where id = test.uid('r_person')) = 'person',
  'reports record whether they are about the meet-up or a person');

set role authenticated;
select test.as_user(:'MOD');
select test.ok(jsonb_array_length(public.admin_report_queue()) = 2, 'the moderator sees both open reports');
select test.ok((public.admin_report_queue() -> 0 ->> 'id')::uuid = test.uid('r_meetup'), 'oldest first');
select test.ok((select q -> 'meetup' ->> 'title' = 'Before your puppy: checklists and cake' and q -> 'meetup' ->> 'area' = 'EH6'
                  and q -> 'meetup' ->> 'venue' = 'Leith Library' and (q -> 'meetup' ->> 'going')::int = 3
                from jsonb_array_elements(public.admin_report_queue()) q where q ->> 'id' = test.id('r_meetup')), 'a report shows the meet-up''s title, place, area and numbers');
select test.ok((select q ->> 'reason' = 'home_address' and q ->> 'note' = 'The venue looked like a house to me'
                from jsonb_array_elements(public.admin_report_queue()) q where q ->> 'id' = test.id('r_meetup')), 'the reporter''s reason and note');
select test.ok((select q -> 'reported' ->> 'first_name' = 'Alice' and jsonb_array_length(q -> 'reported' -> 'recent_meetups') = 2
                from jsonb_array_elements(public.admin_report_queue()) q where q ->> 'id' = test.id('r_person')), 'the reported person''s first name (first word only) and recent meet-ups');
select test.ok(position('@' in public.admin_report_queue()::text) = 0, 'the queue holds no email addresses');
select test.ok(position('Smith' in public.admin_report_queue()::text) = 0, 'or surnames');
select test.expect_error(format('select public.admin_report_action(%L, %L, %L)', test.id('r_meetup'), 'hide_meetup', ''), 'reason_required', 'every action needs a reason');
select test.expect_error(format('select public.admin_report_action(%L, %L, %L)', test.id('r_meetup'), 'explode', 'testing'), 'invalid_input', 'unknown actions are refused');
select public.admin_add_note('report', test.uid('r_meetup'), 'Checked the venue: it is the public library.');
select public.admin_add_note('report', test.uid('r_meetup'), 'Referred to Police Scotland on 101, ref 1234.', 'escalation');
select test.ok((select jsonb_array_length(q -> 'notes') = 2 and q -> 'notes' -> 1 ->> 'kind' = 'escalation'
                from jsonb_array_elements(public.admin_report_queue()) q where q ->> 'id' = test.id('r_meetup')), 'notes and escalations show on the report');
select public.admin_report_action(test.uid('r_meetup'), 'hide_meetup', 'Organiser asked for a home address in the chat');
reset role;
select test.ok((select hidden from public.meetups where id = test.uid('m1')), 'hide meet-up sets the hidden flag');
select test.ok((select status = 'actioned' and resolution = 'hidden' and resolved_by = :'MOD' and resolved_at is not null from public.reports where id = test.uid('r_meetup')),
  'and closes the report as actioned, with who and when');
select test.ok((select count(*) from public.admin_audit where action = 'report_hidden' and actor_id = :'MOD' and actor_email = 'mo@trialrun.example'
                  and actor_role = 'moderator' and target_id = test.id('r_meetup') and reason = 'Organiser asked for a home address in the chat') = 1,
  'the audit log records who, what, on what and why');
select test.ok((select count(*) from public.moderation_actions where action = 'hide_meetup' and meetup_id = test.uid('m1')) = 1, 'and the moderation record too');
set role authenticated;
select test.as_user(:'B');
select test.ok((select count(*) from public.list_meetups('EH6') where id = test.uid('m1')) = 0, 'the hidden meet-up disappears from lists');
select test.as_user(:'MOD');
select test.expect_error(format('select public.admin_report_action(%L, %L, %L)', test.id('r_meetup'), 'dismiss', 'twice'), 'already_closed', 'a closed report cannot be acted on again');
select test.ok(jsonb_array_length(public.admin_report_queue()) = 1 and jsonb_array_length(public.admin_report_queue('closed')) = 1, 'the open queue shrinks; closed reports are kept');
select public.admin_hide_meetup(test.uid('m1'), false, 'The library confirmed the booking');
reset role;
select test.ok(not (select hidden from public.meetups where id = test.uid('m1')), 'a moderator can show a hidden meet-up again');

\echo '--- the audit log is append-only'
select test.expect_error($$ update public.admin_audit set reason = 'changed' $$, 'audit_append_only', 'audit rows cannot be changed, even by the database owner');
select test.expect_error($$ delete from public.admin_audit $$, 'audit_append_only', 'or deleted');
select test.expect_error($$ truncate public.admin_audit $$, 'audit_append_only', 'or truncated');
set role authenticated;
select test.as_user(:'MOD');
select test.ok((select count(*) from public.admin_audit) = 0, 'moderators cannot read the audit log (admins only, 0012)');
select test.as_user(:'ADM');
select test.ok((select count(*) from public.admin_audit) >= 4, 'admins can read the audit log');
select test.expect_error($$ insert into public.admin_audit (action) values ('made up') $$, '42501', 'but nobody can write to it directly');
reset role;

\echo '--- suspensions and bans are enforced in the meet-up functions and RLS'
set role authenticated;
select test.as_user(:'MOD');
select test.expect_error(format('select public.admin_report_action(%L, %L, %L, %s)', test.id('r_person'), 'suspend', 'Harassment confirmed by two members', 0), 'invalid_input', 'a suspension needs 1 to 365 days');
select public.admin_report_action(test.uid('r_person'), 'suspend', 'Harassment confirmed by two members', 7);
reset role;
select test.ok((select count(*) from public.community_sanctions where user_id = :'A' and kind = 'suspension' and ends_at > now() + interval '6 days' and ends_at < now() + interval '8 days') = 1,
  'suspending for 7 days records a suspension that ends in 7 days');
select test.ok((select status from public.meetups where id = test.uid('m2')) = 'cancelled', 'the suspended organiser''s upcoming meet-ups are cancelled');
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select * from public.list_meetups('EH6') $$, 'meetups_suspended', 'a suspended person cannot list meet-ups');
select test.expect_error($$ select public.create_meetup('Another chat', 'before', now() + interval '3 days', 'Leith Library', 'EH6', 6, '2026-12') $$, 'meetups_suspended', 'or create one');
select test.expect_error(format('select public.join_meetup(%L)', test.id('m1')), 'meetups_suspended', 'or join one');
update public.meetups set title = 'Renamed while suspended' where id = test.uid('m1');
select test.ok((select title from public.meetups where id = test.uid('m1')) = 'Before your puppy: checklists and cake', 'RLS: a suspended organiser cannot edit their meet-up');
select test.ok((select count(*) from public.community_sanctions) = 1 and (select kind from public.community_sanctions) = 'suspension', 'people can see their own suspension (to know why and until when)');
select test.expect_error($$ select email_hash from public.community_sanctions $$, '42501', 'but not the email hash column');
select test.as_user(:'B');
select test.ok((select count(*) from public.community_sanctions) = 0, 'and nobody else''s');
select test.as_user(:'MOD');
select public.admin_lift_sanction((select id from public.community_sanctions where user_id = :'A'), 'Appeal upheld: messages were from someone else');
select test.as_user(:'A');
select test.ok((select count(*) from public.list_meetups('EH6')) >= 1, 'once lifted (an appeal), they can use meet-ups again');

-- A warning is recorded but does not stop anyone.
select test.as_user(:'MOD');
select test.ok(public.admin_sanction_user(:'C', 'warning', 'Off-topic posts') is not null, 'a moderator can warn someone');
select test.as_user(:'C');
select test.ok((select count(*) from public.list_meetups('EH6')) >= 1, 'a warning does not stop them using meet-ups');
insert into test.ids values ('m3', public.create_meetup('Puppy prep at the cafe', 'before', now() + interval '6 days', 'Leith Library', 'EH6', 6, '2026-12'));

-- A ban needs a typed confirmation and survives deleting the account and signing up again with the same email.
select test.as_user(:'D');
select public.join_meetup(test.uid('m3'));
select test.as_user(:'MOD');
select test.expect_error(format('select public.admin_sanction_user(%L, %L, %L)', :'D', 'ban', 'Threats at a walk'), 'confirm_required', 'a ban without typing BAN is refused');
select test.expect_error(format('select public.admin_sanction_user(%L, %L, %L, null, %L)', :'D', 'ban', 'Threats at a walk', 'ban'), 'confirm_required', 'the confirmation must be exactly BAN');
select test.expect_error(format('select public.admin_sanction_user(%L, %L, %L, null, %L)', :'MOD', 'ban', 'Testing myself', 'BAN'), 'not_allowed', 'moderators cannot sanction themselves');
select public.admin_sanction_user(:'D', 'ban', 'Threats at a walk', null, 'BAN');
reset role;
select test.ok((select count(*) from public.meetup_attendees where user_id = :'D') = 0, 'a banned person is taken out of upcoming meet-ups');
set role authenticated;
select test.as_user(:'D');
select test.expect_error($$ select * from public.list_meetups('EH6') $$, 'meetups_suspended', 'a banned person cannot use meet-ups');
select public.delete_my_account();
reset role;
insert into auth.users (id, email) values ('0d000000-0000-0000-0000-0000000000dd', 'Dan@Example.com');
insert into public.profiles (id, first_name, adult_confirmed) values ('0d000000-0000-0000-0000-0000000000dd', 'Daniel', true);
select test.ok((select user_id is null and email_hash is not null from public.community_sanctions where kind = 'ban'), 'after deletion the ban keeps only a hash of the email');
set role authenticated;
select test.as_user('0d000000-0000-0000-0000-0000000000dd');
select test.expect_error($$ select * from public.list_meetups('EH6') $$, 'meetups_suspended', 'signing up again with the same email does not lift a ban');
reset role;

\echo '--- the word filter'
set role authenticated;
select test.as_user(:'C');
select test.expect_error($$ select public.create_meetup('Puppy chat, no fucking idiots', 'before', now() + interval '3 days', 'Leith Library', 'EH6', 6, '2026-12') $$, 'objectionable', 'a blocked word in a title is refused');
select test.expect_error($$ select public.create_meetup('Puppy chat', 'before', now() + interval '3 days', 'Sh1t Park', 'EH6', 6, '2026-12') $$, 'objectionable', 'look-alike digits are caught (Sh1t)');
select test.expect_error($$ select public.create_meetup('FUUUCK this weather walk', 'walk', now() + interval '3 days', 'Leith Links', 'EH6', 6, '2026-12') $$, 'objectionable', 'and stretched words (FUUUCK)');
select test.expect_error($$ select public.create_meetup('Puppy chat 07700 900123', 'before', now() + interval '3 days', 'Leith Library', 'EH6', 6, '2026-12') $$, 'contact_details', 'the contact-detail checks still run first');
insert into test.ids values ('m_ok', public.create_meetup('Walk past the rapeseed fields', 'walk', now() + interval '3 days', 'Scunthorpe Park', 'EH6', 6, '2026-12'));
select test.ok(test.id('m_ok') is not null, 'allow-listed words (rapeseed) and whole-word matching (Scunthorpe) let ordinary text through');
insert into test.ids values ('m_review', public.create_meetup('Meet our stud dog, pups for sale', 'walk', now() + interval '4 days', 'Leith Links', 'EH6', 6, '2026-12'));
select test.expect_error(format('update public.meetups set title = %L where id = %L', 'What the fuck walk', test.id('m_ok')), 'objectionable', 'an organiser''s direct edit is filtered too');
reset role;
select test.ok((select count(*) from public.filter_reviews where meetup_id = test.uid('m_review') and status = 'open' and terms @> array['stud dog', 'pups for sale']) = 1,
  'a "review" word lets the meet-up through and puts it in the review queue');
select test.ok((select count(*) from public.filter_reviews where meetup_id = test.uid('m_ok')) = 0, 'ordinary meet-ups are not queued');
select test.ok(public.word_filter_hits('Bitches welcome, cocker spaniels too') -> 'review' = '["bitches"]'::jsonb
               and public.word_filter_hits('Bitches welcome, cocker spaniels too') -> 'block' = '[]'::jsonb, 'dog words like "bitch" are for review, not blocked');
set role authenticated;
select test.as_user(:'C');
select test.expect_error($$ select public.word_filter_hits('x') $$, '42501', 'people cannot probe the filter directly');
select test.ok((select count(*) from public.word_filter_terms) = 0, 'or read the word list');
select test.as_user(:'MOD');
select test.ok((public.admin_word_filter_test('Pups for sale, rapeseed, shit') -> 'block') = '["shit"]'::jsonb, 'moderators can try text against the filter');
select test.ok(jsonb_array_length(public.admin_word_filter_terms()) > 100, 'and read the word list');
select test.ok(jsonb_array_length(public.admin_filter_queue()) = 1, 'the review queue lists the flagged meet-up');
select public.admin_filter_decision((public.admin_filter_queue() -> 0 ->> 'id')::uuid, 'hide', 'Selling puppies is not allowed at meet-ups');
reset role;
select test.ok((select hidden from public.meetups where id = test.uid('m_review')) and (select status from public.filter_reviews where meetup_id = test.uid('m_review')) = 'hidden',
  'hiding from the review queue hides the meet-up');
-- First names are filtered where they are shown (to fellow attendees).
update public.profiles set first_name = 'Cunty' where id = :'C';
set role authenticated;
select test.as_user(:'C');
select test.expect_error($$ select * from public.list_meetups('EH6') $$, 'name_not_allowed', 'a first name the filter blocks cannot be used at meet-ups');
reset role;
update public.profiles set first_name = 'Cara' where id = :'C';

\echo '--- concern reports (www/support.html)'
set role anon;
select test.as_user('');
insert into test.ids values ('c1', public.submit_concern('safeguarding', 'Sunday walk, Leith Links', 'A teenager came to the walk on their own and an adult asked for their number.', 'Worried@Example.com'));
select test.ok(char_length(test.id('c1')) = 8, 'anyone can report a concern, and gets a reference back');
select test.expect_error($$ select public.submit_concern('gossip', null, 'Something happened at a walk.', null) $$, 'invalid_input', 'unknown categories are refused');
select test.expect_error($$ select public.submit_concern('other', null, 'short', null) $$, 'invalid_input', 'very short reports are refused');
select test.expect_error($$ select public.submit_concern('other', null, 'Something happened at a walk.', 'not an email') $$, 'invalid_email', 'a contact email must look like one');
select public.submit_concern('other', null, 'Second report from the same person.', 'worried@example.com');
select public.submit_concern('other', null, 'Third report from the same person.', 'worried@example.com');
select test.expect_error($$ select public.submit_concern('other', null, 'Fourth report from the same person.', 'worried@example.com') $$, 'too_many_reports', 'at most 3 an hour from the same email');
select test.expect_error($$ select * from public.concern_reports $$, '42501', 'the public key cannot read concerns');
reset role;
set role authenticated;
select test.as_user(:'B');
select test.ok(public.submit_concern('meetup', null, 'Signed-in report about a meet-up.', null) is not null, 'signed-in people can report a concern too');
select test.ok((select count(*) from public.concern_reports) = 0, 'but cannot read concerns back');
select test.as_user(:'MOD');
select test.ok(jsonb_array_length(public.admin_concerns()) = 4, 'the moderator sees every open concern');
select test.ok((select c ->> 'contact_email' = 'worried@example.com' and c ->> 'category' = 'safeguarding' from jsonb_array_elements(public.admin_concerns()) c where c ->> 'reference' = test.id('c1')),
  'with the category and the email to reply to');
select public.admin_concern_action((select (c ->> 'id')::uuid from jsonb_array_elements(public.admin_concerns()) c where c ->> 'reference' = test.id('c1')), 'actioned', 'Referred to police; organiser suspended');
select test.ok(jsonb_array_length(public.admin_concerns()) = 3, 'closing a concern takes it out of the open list');
reset role;
-- 60 an hour from people who are not signed in, all together.
select test.as_user('');
insert into public.concern_reports (category, details, created_at) select 'other', 'Flood of reports', now() from generate_series(1, 60);
set role anon;
select test.expect_error($$ select public.submit_concern('other', null, 'One more from somewhere else.', null) $$, 'too_many_requests', 'a flood of anonymous reports is cut off');
reset role;

\echo '--- partner verification'
set role authenticated;
select test.as_user(:'P');
insert into test.ids values ('org', public.create_partner_org('Happy Paws Rescue', 'rescue', 'Bristol', 'https://happypaws.example', '1234567', 'Pat'));
select test.as_user(:'ADM');
select test.ok((select o ->> 'name' = 'Happy Paws Rescue' and o ->> 'reg_number' = '1234567' and o ->> 'website' = 'https://happypaws.example'
                  and o ->> 'owner_email' = 'pat@rescue.example' and (o ->> 'staff')::int = 1
                from jsonb_array_elements(public.admin_partner_orgs('pending')) o), 'pending organisations are listed with their details');
select test.expect_error(format('select public.admin_partner_verify(%L, %L, %L)', test.id('org'), 'rejected', 'Charity number not found'), 'note_required', 'rejecting needs a note for the organisation');
select public.admin_partner_verify(test.uid('org'), 'verified', 'Charity Commission register checked: 1234567');
reset role;
select test.ok((select verification = 'verified' and verified_at is not null from public.partner_orgs where id = test.uid('org')), 'verify sets the organisation to verified');
select test.ok((select count(*) from public.partner_audit where org_id = test.uid('org') and action = 'verification_changed' and actor_id = :'ADM') = 1, 'the partner''s own audit shows the change');
select test.ok((select count(*) from public.admin_audit where action = 'partner_verified' and target_id = test.id('org')) = 1, 'and so does the admin audit');
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_partner_plan(%L, %L, null, null, %L)', test.id('org'), 'platinum', 'Upgrade'), 'invalid_input', 'unknown plans are refused');
select public.admin_partner_plan(test.uid('org'), 'rescue', (current_date + 365), 15, 'Invoice INV-001 paid');
reset role;
select test.ok((select plan = 'rescue' and seats_override = 15 from public.partner_orgs where id = test.uid('org')) and (public.partner_limits(test.uid('org'))).seats = 15,
  'plan and seats can be changed; the seat override applies to the limits');

\echo '--- people and data requests'
set role authenticated;
select test.as_user(:'B');
insert into test.ids values ('cert', public.issue_certificate('Bob', 'sco', '{"theory": 12}'::jsonb));
insert into public.progress (user_id, state) values (:'B', '{"onboard": {"done": true}, "test": {"mc": {"passed": true}, "hz": {"passed": true}, "rd": {"passed": true}}}');
reset role;
insert into public.entitlements (user_id, pass, source, source_ref, market) values (:'B', 'learner', 'stripe', 'cs_test_1', 'uk');
insert into public.waitlist (email, first_name, marketing_consent, consent_wording) values ('bob@example.com', 'Bob', true, 'Yes please'), ('nope@example.com', 'Nope', false, 'No');
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_find_user('bob@example.com', '') $$, 'reason_required', 'a lookup needs a reason');
select test.ok((select u ->> 'email' = 'bob@example.com' and jsonb_array_length(u -> 'entitlements') = 1 and jsonb_array_length(u -> 'certificates') = 1
                  and (u -> 'meetups' ->> 'joined')::int = 1 and (u -> 'meetups' ->> 'reports_made')::int = 1
                from public.admin_find_user('BOB@example.com', 'Support ticket 12') u), 'an admin finds someone by email, with passes, certificates and meet-up counts');
select test.ok(public.admin_find_user('nobody@example.com', 'Support ticket 13') is null, 'an unknown email finds nobody');
reset role;
select test.ok((select count(*) from public.admin_audit where action = 'user_lookup' and reason = 'Support ticket 12') = 1, 'lookups are audited');
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_revoke_certificate(%L, %L, %L)', test.id('cert'), 'Cheated on the test', 'WRONG'), 'confirm_required', 'revoking a certificate needs its code typed');
select public.admin_revoke_certificate(test.id('cert'), 'Cheated on the test', lower(test.id('cert')));
select test.ok((select not valid from public.verify_certificate(test.id('cert'))), 'a revoked certificate no longer verifies');
reset role;
select test.ok((select revoke_reason = 'Cheated on the test' and revoked_at is not null from public.certificates where code = test.id('cert')), 'with the reason and time kept');
set role authenticated;
select test.as_user(:'ADM');
insert into test.ids values ('pass', public.admin_grant_pass(:'B', 'household', 'Goodwill: the app crashed during the test'));
reset role;
select test.ok((select source = 'admin' and pass = 'household' and revoked_at is null from public.entitlements where id = test.uid('pass')), 'an admin can grant a pass (source admin)');
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_revoke_pass(%L, %L, %L)', test.id('pass'), 'Refund within 14 days', 'yes'), 'confirm_required', 'revoking a pass needs REVOKE typed');
select public.admin_revoke_pass(test.uid('pass'), 'Refund within 14 days', 'REVOKE');
reset role;
select test.ok((select revoked_at is not null and revoke_reason = 'admin' from public.entitlements where id = test.uid('pass')), 'and revoke one (support refunds)');
set role authenticated;
select test.as_user(:'ADM');
create temporary table sar as select public.admin_export_user(:'B', 'SAR-2026-001') as j;
select test.ok((select j -> 'account' ->> 'email' = 'bob@example.com' and j -> 'progress' -> 'state' -> 'onboard' ->> 'done' = 'true'
                  and jsonb_array_length(j -> 'certificates') = 1 and jsonb_array_length(j -> 'waitlist') = 1 and jsonb_array_length(j -> 'meetups_joined') = 1
                  and jsonb_array_length(j -> 'reports_made') = 1 and jsonb_array_length(j -> 'concerns_submitted') = 1 and jsonb_array_length(j -> 'entitlements') = 2 from sar),
  'the data export holds the account, progress, certificates, waitlist, meet-ups, reports, concerns and passes');
select test.ok((select j ? 'emails' and j ? 'insurance' from sar), 'the data export also holds the email and insurance sections (0008)');
select test.ok((select j ? 'ai_answer_reports' from sar), 'the data export also lists AI answers the person reported');
select test.ok((select (public.admin_waitlist(false) -> 0) ? 'confirmed_at'), 'the waitlist view shows when each address was confirmed');
select test.as_user(:'MOD');
select test.expect_error(format('select public.admin_export_user(%L, %L)', :'A', 'SAR'), 'not_admin', 'moderators cannot export data');
select test.as_user(:'ADM');
select test.ok((select jsonb_array_length(public.admin_export_user(:'A', 'SAR-2026-002') -> 'reports_about_them') = 2), 'reports about someone are in their export');
select test.ok(position('bob@example.com' in public.admin_export_user(:'A', 'SAR-2026-002')::text) = 0
               and position('Kept messaging me' in public.admin_export_user(:'A', 'SAR-2026-002')::text) = 0, 'but never who reported them or the reporter''s note');
-- The waitlist, with and without marketing consent.
select test.ok(jsonb_array_length(public.admin_waitlist(false)) = 2 and jsonb_array_length(public.admin_waitlist(true)) = 1, 'the waitlist can be filtered to people who agreed to marketing');
select test.expect_error($$ select public.admin_log_export('everything', 10, 'because') $$, 'invalid_input', 'only known exports are logged');
select public.admin_log_export('waitlist_csv', 1, 'Launch email');
-- Deleting an account: typed email, never an admin, the same path as "Delete my account".
select test.expect_error(format('select public.admin_delete_user(%L, %L, %L)', :'B', 'Erasure request by email', 'someone@example.com'), 'confirm_required', 'deleting needs the person''s email typed');
select test.expect_error(format('select public.admin_delete_user(%L, %L, %L)', :'MOD', 'Testing', 'mo@trialrun.example'), 'not_allowed', 'admins and moderators cannot be deleted here');
select public.admin_delete_user(:'B', 'Erasure request by email, ticket 14', 'BOB@example.com');
reset role;
select test.ok(not exists (select 1 from auth.users where id = :'B') and not exists (select 1 from public.profiles where id = :'B')
               and not exists (select 1 from public.waitlist where email = 'bob@example.com') and not exists (select 1 from public.certificates where user_id = :'B'),
  'the account, profile, certificates and waitlist rows are gone');
select test.ok((select user_id is null from public.entitlements where source_ref = 'cs_test_1'), 'a bought pass stays as a sales record without the person');
select test.ok((select count(*) from public.admin_audit where action = 'account_deleted' and target_id = :'B') = 1, 'and the deletion is in the audit log');

\echo '--- the dashboard: aggregates only'
set role authenticated;
select test.as_user(:'MOD');
create temporary table dash as select public.admin_dashboard() as j;
select test.ok((select (j -> 'moderation' ->> 'open_reports')::int = 0 and (j -> 'moderation' ->> 'open_concerns')::int = 63 and (j -> 'certificates' ->> 'revoked')::int = 0
                  and jsonb_array_length(j -> 'signups_weekly') >= 1 and jsonb_array_length(j -> 'partners') = 1 from dash), 'the dashboard returns counts');
select test.ok((select position('@' in j::text) = 0 and position('Alice' in j::text) = 0 and position(:'A' in j::text) = 0 from dash), 'with no emails, names or account ids');
select test.ok((select (p ->> 'active')::int = 1 and p ->> 'pass' = 'learner' from dash, jsonb_array_elements(j -> 'passes') p where p ->> 'channel' = 'stripe')
               and (select (p ->> 'revoked')::int = 1 from dash, jsonb_array_elements(j -> 'passes') p where p ->> 'channel' = 'admin'), 'passes by product and channel, active and revoked');
reset role;

\echo '--- the same deletion path for "Delete my account"'
set role authenticated;
select test.as_user(:'C');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from auth.users where id = :'C') and not exists (select 1 from public.meetup_attendees where user_id = :'C'), 'delete_my_account still deletes everything');
select test.ok((select count(*) from public.community_sanctions where kind = 'warning' and user_id is null) = 1, 'the moderation record stays, without the link to the account');
\echo 'All admin RLS checks passed.'
