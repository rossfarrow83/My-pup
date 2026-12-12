-- Checks 0025_ops.sql on a local PostgreSQL: the Support inbox (who sees what: moderators get support concerns and
-- items logged by hand, never pilot feedback or data requests; admins get everything), triage (status, assign to me,
-- kind, notes, closing a concern), data requests due one month after they arrive and counted as overdue after that,
-- opening the person's record (admins only, recorded), the Purchases lookup (admins only, recorded; passes with their
-- payment references and Kickstarter rewards; granting and revoking through 0005's functions, recorded), the backlog
-- counts for Service health, the tables closed to the API, the admin data export, and what happens when feedback, a
-- concern or an account is deleted. Run with supabase/tests/run.sh. Every check raises an error when it fails.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e000000-0000-0000-0000-0000000000e1'
\set MOD '0e000000-0000-0000-0000-0000000000e2'
\set A   '0f000000-0000-0000-0000-0000000000e1'
\set B   '0f000000-0000-0000-0000-0000000000e2'
\set C   '0f000000-0000-0000-0000-0000000000e3'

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
-- The keys of the inbox list, as text, for the caller.
create function test.inbox(st text) returns text[] language sql as $$
  select coalesce(array_agg(e ->> 'key' order by o), '{}') from jsonb_array_elements(public.admin_support_inbox(st)) with ordinality as t(e, o) $$;
create function test.item(st text, k text) returns jsonb language sql as $$
  select e from jsonb_array_elements(public.admin_support_inbox(st)) e where e ->> 'key' = k $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- Ada (admin), Mo (moderator); Alice and Bob use the app; Cat bought a pass and backed on Kickstarter.
insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'),
  (:'A', 'alice@example.org'), (:'B', 'bob@example.org'), (:'C', 'cat@example.org');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');
insert into public.pilot_cohorts (id, label) values ('10000000-0000-0000-0000-0000000000e1', 'Edinburgh rescue cohort');
insert into public.pilot_feedback (id, user_id, client_id, cohort_id, what, rating, created_at) values
  ('20000000-0000-0000-0000-0000000000e1', :'A', gen_random_uuid(), '10000000-0000-0000-0000-0000000000e1', 'The test page froze on my phone', 2, now() - interval '3 days');
insert into public.concern_reports (id, reporter_id, category, about, details, contact_email, created_at) values
  ('30000000-0000-0000-0000-0000000000e1', :'B', 'account', 'Sign-in', 'I never get the sign-in email, please help', 'bob@example.org', now() - interval '2 days'),
  ('30000000-0000-0000-0000-0000000000e2', null, 'safeguarding', null, 'Someone at a meet-up seemed to be a child on their own', null, now() - interval '1 day'),
  ('30000000-0000-0000-0000-0000000000e3', null, 'privacy', 'My data', 'Please send me a copy of everything you hold about me', 'zed@example.org', now() - interval '5 hours');
insert into public.entitlements (id, user_id, pass, source, source_ref, payment_ref, market) values
  ('40000000-0000-0000-0000-0000000000e1', :'C', 'learner', 'stripe', 'cs_test_cat', 'pi_test_cat', 'GB');
insert into public.backers (batch, backer_ref, tier, email, code_hash, code_hint, redeemed_by, redeemed_at) values
  ('ks-1', 'KS-1001', 'founding-household', 'cat@example.org', repeat('a', 64), 'ABCD', :'C', now() - interval '10 days');

\echo '--- the tables are closed to the API'
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error($$ select * from public.support_items $$, '42501', 'even an admin cannot read support items directly');
select test.expect_error($$ select * from public.support_notes $$, '42501', 'or notes');
select test.expect_error($$ insert into public.support_items (source, subject) values ('manual', 'x x x') $$, '42501', 'or write them');
reset role;
set role anon;
select test.as_user('');
select test.expect_error($$ select public.admin_support_inbox('open') $$, '42501', 'the public key cannot call the inbox');
select test.expect_error($$ select public.admin_ops_backlog() $$, '42501', 'or the backlog');
reset role;
select test.ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.support_items'::regclass, 'public.support_notes'::regclass)),
  'both tables have row level security');

\echo '--- people who are not staff get nothing'
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.admin_support_inbox('open') $$, 'not_admin', 'not staff: no inbox');
select test.expect_error($$ select public.admin_support_update('concern', '30000000-0000-0000-0000-0000000000e1', 'closed', null, null, 'tidy up') $$, 'not_admin', 'not staff: no triage');
select test.expect_error($$ select public.admin_support_create('general', 'Phone call', null, null, null, 'logged') $$, 'not_admin', 'not staff: cannot log items');
select test.expect_error($$ select public.admin_purchases('cat@example.org', 'curious') $$, 'not_admin', 'not staff: no purchases');
select test.expect_error($$ select public.admin_ops_backlog() $$, 'not_admin', 'not staff: no backlog');

\echo '--- a moderator: support concerns and items by hand, never feedback or data requests'
select test.as_user(:'MOD');
select test.ok(test.inbox('open') = array['concern:30000000-0000-0000-0000-0000000000e1', 'concern:30000000-0000-0000-0000-0000000000e3'],
  'the moderator sees the account and privacy concerns, oldest first; not the safeguarding concern (Concerns tab) and not pilot feedback');
select test.ok((test.item('open', 'concern:30000000-0000-0000-0000-0000000000e1') ->> 'status') = 'new'
  and (test.item('open', 'concern:30000000-0000-0000-0000-0000000000e1') ->> 'kind') = 'account'
  and (test.item('open', 'concern:30000000-0000-0000-0000-0000000000e1') ->> 'reference') is not null,
  'an untouched concern is new, with its kind from the category and its reference');
select test.expect_error($$ select public.admin_support_update('feedback', '20000000-0000-0000-0000-0000000000e1', 'in_progress', null, null, 'looking') $$, 'not_admin', 'the moderator cannot triage feedback');
select test.expect_error($$ select public.admin_support_update('concern', '30000000-0000-0000-0000-0000000000e2', 'in_progress', null, null, 'looking') $$, 'not_found', 'or a moderation concern through the inbox');
select test.expect_error($$ select public.admin_support_update('concern', '30000000-0000-0000-0000-0000000000e1', 'in_progress', 'me', null, '') $$, 'reason_required', 'a reason is required');
select test.expect_error($$ select public.admin_support_update('concern', '30000000-0000-0000-0000-0000000000e1', 'done', null, null, 'tidy') $$, 'invalid_input', 'only the four statuses');
select test.ok(public.admin_support_update('concern', '30000000-0000-0000-0000-0000000000e1', 'in_progress', 'me', null, 'Picked up') is not null, 'the moderator takes the account concern');
select test.ok((test.item('mine', 'concern:30000000-0000-0000-0000-0000000000e1') ->> 'mine')::boolean
  and (test.item('mine', 'concern:30000000-0000-0000-0000-0000000000e1') ->> 'assignee') = 'mo@trialrun.example', 'it is assigned to them and shows under mine');
select test.ok(public.admin_support_note('concern', '30000000-0000-0000-0000-0000000000e1', 'Asked them to check spam folder') is not null, 'a note is added');
select test.expect_error($$ select public.admin_support_note('concern', '30000000-0000-0000-0000-0000000000e1', '') $$, 'reason_required', 'an empty note is refused');
select test.ok(jsonb_array_length(test.item('open', 'concern:30000000-0000-0000-0000-0000000000e1') -> 'notes') = 1, 'the note is on the item');
select test.expect_error($$ select public.admin_support_update('concern', '30000000-0000-0000-0000-0000000000e3', null, null, 'data_access', 'is a SAR') $$, 'not_admin', 'a moderator cannot make an item a data request');
select test.expect_error($$ select public.admin_support_create('data_erasure', 'Erasure by email', null, 'zed@example.org', null, 'logged') $$, 'not_admin', 'or log one');
select test.put('phone', public.admin_support_create('general', 'Phone call about the test', 'Asked when the pass renews', null, null, 'Logged a call')::text);
select test.ok(test.get('phone') is not null and 'manual:' || test.get('phone') = any (test.inbox('open')), 'the moderator logs a general item by hand');
select test.expect_error($$ select public.admin_support_create('general', 'x', null, null, null, 'logged') $$, 'invalid_input', 'a subject of at least 3 characters');
select test.expect_error($$ select public.admin_support_create('general', 'Wrong email', null, 'not-an-email', null, 'logged') $$, 'invalid_email', 'a contact email must look like one');
select test.expect_error($$ select public.admin_support_person('concern', '30000000-0000-0000-0000-0000000000e1', 'to open') $$, 'not_admin', 'opening the person''s record is for admins');
select test.ok((public.admin_ops_backlog() ->> 'open_reports')::int = 0 and (public.admin_ops_backlog() ->> 'support_open')::int = 3, 'the moderator sees the backlog counts (3 support items, without feedback)');

\echo '--- the admin: feedback, data requests, the person, closing'
select test.as_user(:'ADM');
select test.ok(test.inbox('open') @> array['feedback:20000000-0000-0000-0000-0000000000e1', 'concern:30000000-0000-0000-0000-0000000000e1', 'concern:30000000-0000-0000-0000-0000000000e3', 'manual:' || test.get('phone')]
  and cardinality(test.inbox('open')) = 4, 'the admin sees the feedback too');
select test.ok((test.item('open', 'feedback:20000000-0000-0000-0000-0000000000e1') ->> 'text') = 'The test page froze on my phone'
  and (test.item('open', 'feedback:20000000-0000-0000-0000-0000000000e1') ->> 'cohort') = 'Edinburgh rescue cohort'
  and not (test.item('open', 'feedback:20000000-0000-0000-0000-0000000000e1') ? 'contact_email'), 'feedback shows the text and group, not who sent it');
select test.ok(public.admin_support_update('concern', '30000000-0000-0000-0000-0000000000e3', 'in_progress', 'me', 'data_access', 'Subject access request') is not null, 'the admin marks the privacy concern as a data request');
reset role;
select test.ok((select s.due_at = c.created_at + interval '1 month' from public.support_items s join public.concern_reports c on c.id = s.source_id
  where s.source_id = '30000000-0000-0000-0000-0000000000e3'), 'it is due one month after it arrived');
set role authenticated;
select test.put('old', public.admin_support_create('data_erasure', 'Erasure request by email', 'Please delete my account', 'Bob@Example.org', current_date - 40, 'Email of 40 days ago')::text);
reset role;
select test.ok((select s.user_id = :'B'::uuid and s.contact_email = 'bob@example.org' from public.support_items s where s.id = test.get('old')::uuid), 'an item logged by hand is linked to the account with that email');
set role authenticated;
select test.ok((test.inbox('open'))[1] = 'manual:' || test.get('old') and (test.item('open', 'manual:' || test.get('old')) ->> 'overdue')::boolean, 'an overdue data request is first and marked overdue');
select test.expect_error($$ select public.admin_support_create('general', 'Future', null, null, current_date + 1, 'logged') $$, 'invalid_input', 'the day it arrived cannot be in the future');
select test.ok((public.admin_ops_backlog() ->> 'data_requests_open')::int = 2 and (public.admin_ops_backlog() ->> 'data_requests_overdue')::int = 1
  and (public.admin_ops_backlog() ->> 'support_open')::int = 5, 'the backlog counts data requests open and past their date');
reset role;
select test.ok((select count(*) from public.support_items) = 4, 'only the items someone acted on have a row (the feedback has none yet)');
set role authenticated;
select test.as_user(:'MOD');
select test.ok(not ('concern:30000000-0000-0000-0000-0000000000e3' = any (test.inbox('all'))) and not ('manual:' || test.get('old') = any (test.inbox('all'))),
  'once it is a data request the moderator no longer sees it');
select test.expect_error(format('select public.admin_support_note(%L, %L, %L)', 'manual', test.get('old'), 'peek'), 'not_admin', 'nor can they add notes to it');
select test.ok((public.admin_ops_backlog() ->> 'support_open')::int = 2, 'and the moderator''s count leaves data requests out');
select test.as_user(:'ADM');
select test.ok(public.admin_support_person('feedback', '20000000-0000-0000-0000-0000000000e1', 'Bug report follow-up') = 'alice@example.org', 'the admin can look up who sent feedback, with a reason');
select test.expect_error($$ select public.admin_support_person('feedback', '20000000-0000-0000-0000-0000000000e1', '') $$, 'reason_required', 'and only with a reason');
select test.ok(public.admin_support_person('concern', '30000000-0000-0000-0000-0000000000e3', 'SAR identity') = 'zed@example.org', 'a concern from someone not signed in gives the email they typed');
select test.ok(public.admin_support_update('concern', '30000000-0000-0000-0000-0000000000e1', 'closed', null, null, 'Resolved: email was in spam') is not null, 'the admin closes the account concern');
reset role;
select test.ok((select c.status = 'actioned' and c.resolved_by = :'ADM'::uuid from public.concern_reports c where c.id = '30000000-0000-0000-0000-0000000000e1'),
  'closing it in the inbox also closes the concern');
set role authenticated;
select test.ok('concern:30000000-0000-0000-0000-0000000000e1' = any (test.inbox('closed')) and not ('concern:30000000-0000-0000-0000-0000000000e1' = any (test.inbox('open'))), 'it moves to closed');
select test.ok(public.admin_support_update('feedback', '20000000-0000-0000-0000-0000000000e1', 'waiting', null, 'bug', 'Waiting for the fix') is not null, 'feedback is triaged as a bug');
reset role;
select test.ok((select count(*) from public.admin_audit where action = 'support_updated') = 4
  and (select count(*) from public.admin_audit where action = 'support_note') = 1
  and (select count(*) from public.admin_audit where action = 'support_created') = 2
  and (select count(*) from public.admin_audit where action = 'support_person_viewed') = 2
  and (select count(*) from public.admin_audit where action = 'support_inbox_viewed') > 5,
  'every change, note, item, person lookup and opening of the inbox is in the audit log');
select test.ok((select a.reason from public.admin_audit a where a.action = 'support_updated' order by a.id desc limit 1) = 'Waiting for the fix', 'with the reason given');

\echo '--- purchases (admins only)'
set role authenticated;
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_purchases('cat@example.org', 'Ticket 7') $$, 'not_admin', 'a moderator cannot look up purchases');
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_purchases('cat@example.org', '') $$, 'reason_required', 'a reason is required');
select test.expect_error($$ select public.admin_purchases('cat', 'Ticket 7') $$, 'invalid_email', 'the email must look like one');
select test.ok(public.admin_purchases('nobody@example.org', 'Ticket 7') is null, 'no account: nothing');
create temp table p as select public.admin_purchases('CAT@example.org', 'Ticket 7') as j;
select test.ok((select j -> 'entitlements' -> 0 ->> 'payment_ref' = 'pi_test_cat' and j -> 'entitlements' -> 0 ->> 'source_ref' = 'cs_test_cat' from p),
  'the pass comes with its Stripe references, to find it in the dashboard');
select test.ok((select j -> 'backers' -> 0 ->> 'tier' = 'founding-household' and j -> 'backers' -> 0 ->> 'backer_ref' = 'KS-1001' from p), 'and the Kickstarter reward');
select test.put('grant', public.admin_grant_pass(:'C', 'household', 'Goodwill: Ticket 7')::text);
select test.ok(jsonb_array_length((select public.admin_purchases('cat@example.org', 'Ticket 7') -> 'entitlements')) = 2, 'a granted pass shows up');
select public.admin_revoke_pass(test.get('grant')::uuid, 'Granted in error', 'REVOKE');
reset role;
select test.ok((select count(*) from public.admin_audit where action = 'purchases_lookup') = 3
  and exists (select 1 from public.admin_audit where action = 'pass_granted' and reason = 'Goodwill: Ticket 7')
  and exists (select 1 from public.admin_audit where action = 'pass_revoked' and reason = 'Granted in error'),
  'lookups, grants and revocations are all in the audit log');

\echo '--- the admin export, and deletions'
set role authenticated;
select test.as_user(:'ADM');
select test.ok(jsonb_array_length(public.admin_export_user(:'B', 'SAR-OPS-1') -> 'support') = 2, 'Bob''s export has his concern and his erasure request, with their notes');
select test.ok(exists (select 1 from jsonb_array_elements(public.admin_export_user(:'B', 'SAR-OPS-1') -> 'support') e, jsonb_array_elements(e -> 'notes') n
  where n ->> 'note' = 'Asked them to check spam folder' and not (n ? 'author')), 'notes are included, without who wrote them');
reset role;
delete from public.pilot_feedback where id = '20000000-0000-0000-0000-0000000000e1';
select test.ok(not exists (select 1 from public.support_items where source = 'feedback'), 'deleting feedback deletes its triage row');
select public.delete_user_data(:'B');
select test.ok((select s.user_id is null and s.contact_email is null and s.status <> 'closed' from public.support_items s where s.id = test.get('old')::uuid),
  'deleting an account keeps the record of its request but not the account or the email');
select test.ok(not exists (select 1 from public.support_items where contact_email ilike 'bob@%' or user_id = :'B'::uuid), 'nothing in support points at Bob any more');
delete from public.admin_users where user_id = :'MOD';
delete from auth.users where id = :'MOD';
select test.ok(not exists (select 1 from public.support_items where assignee = :'MOD'::uuid), 'a staff member''s deleted account is unassigned');

\echo 'ops_check.sql: all checks passed'
