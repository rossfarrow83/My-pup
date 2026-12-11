-- Checks the row-level security and rules of 0006_email.sql on a local PostgreSQL.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, then every migration, then this file, on a fresh
-- database). Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set A 'e1000000-0000-0000-0000-000000000001'
\set B 'e1000000-0000-0000-0000-000000000002'
\set C 'e1000000-0000-0000-0000-000000000003'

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
grant execute on all functions in schema test to anon, authenticated, service_role;

-- Ada owns a household and passes; Ben is a member who stalls; Cy has nothing.
insert into auth.users (id, email) values (:'A', 'ada@example.com'), (:'B', 'Ben@Example.com'), (:'C', 'cy@example.com');
insert into public.profiles (id, first_name, adult_confirmed) values (:'A', 'Ada Lovelace', true), (:'B', 'Ben', true);

\echo '--- waitlist double opt-in'
set role anon;
insert into public.waitlist (email, first_name, nation, plans_when, marketing_consent, consent_wording)
  values ('rosie@example.org', 'Rosie', 'sco', 'exploring', true, 'Yes, send me occasional emails with news, tips and offers from Trial Run. I can unsubscribe at any time.');
insert into public.waitlist (email, first_name, nation, plans_when, marketing_consent, consent_wording)
  values ('ROSIE@Example.org', 'Rosie', 'sco', 'exploring', true, 'Yes, send me occasional emails.');
insert into public.waitlist (email, first_name, nation, plans_when, marketing_consent, consent_wording)
  values ('tom@example.org', 'Tom', 'eng', 'exploring', false, 'Yes, send me occasional emails.');
select test.expect_error($$ insert into public.waitlist (email, marketing_consent, consent_wording, confirmed_at) values ('x@example.org', true, 'w', now()) $$, '42501', 'the form cannot mark itself confirmed');
select test.expect_error($$ select * from public.scheduled_sends $$, '42501', 'the public key cannot read the outbox');
select test.expect_error($$ select * from public.email_preferences $$, '42501', 'or preferences');
select test.expect_error($$ select * from public.email_suppression $$, '42501', 'or the suppression list');
select test.expect_error($$ select * from public.email_events $$, '42501', 'or email events');
select test.expect_error($$ select * from public.email_claim_due(10) $$, '42501', 'or claim emails to send');
select test.expect_error($$ select public.queue_email('welcome') $$, '42501', 'or queue emails');
select test.ok(public.confirm_waitlist('not-a-real-token-but-long-enough-0000000') = false, 'a wrong token confirms nothing');
select test.ok(public.confirm_waitlist(null) = false and public.confirm_waitlist('x') = false, 'nor does an empty or short one');
reset role;
select test.ok((select count(*) from public.scheduled_sends where template = 'waitlist_confirm') = 2, 'each sign-up queues a confirmation, at most one a day per address');

\echo '--- the Worker claims due emails (service role)'
set role service_role;
create temp table claimed as select * from public.email_claim_due(50);
select test.ok((select count(*) from claimed) = 2, 'both confirmations are claimed');
select test.ok((select count(*) from public.email_claim_due(50)) = 0, 'claiming again gets nothing (no double sends)');
select test.ok((select bool_and(confirm_token ~ '^[A-Za-z0-9_-]{43,44}$') from claimed), 'each confirmation gets a fresh single-use token');
select test.ok((select bool_and(category = 'service' and not confirmed and not suppressed and pref_id is not null) from claimed), 'they are service emails, with a preferences row for the unsubscribe link');
select test.ok((select first_name from claimed where email = 'rosie@example.org') = 'Rosie', 'the first name comes with it');
reset role;
select test.ok((select count(*) from public.waitlist where confirm_token_hash is not null) = 2 and
               not exists (select 1 from public.waitlist w join claimed c on w.confirm_token_hash = c.confirm_token), 'only the token''s hash is stored');
set role service_role;
insert into test.kv select 'rosie_token', confirm_token from claimed where email = 'rosie@example.org';
insert into test.kv select 'tom_token', confirm_token from claimed where email = 'tom@example.org';
insert into test.kv select 'rosie_send', id::text from claimed where email = 'rosie@example.org';
insert into test.kv select 'tom_send', id::text from claimed where email = 'tom@example.org';
select public.email_mark((select v::uuid from test.kv where k = 'rosie_send'), 'sent', 'log', 'log-1');
select public.email_mark((select v::uuid from test.kv where k = 'rosie_send'), 'failed', 'log', null, 'late');
select test.ok((select status = 'sent' and sent_at is not null and provider_id = 'log-1' from public.scheduled_sends where id = (select v::uuid from test.kv where k = 'rosie_send')),
  'a sent email is marked sent, and a repeated or late outcome changes nothing');
select public.email_mark((select v::uuid from test.kv where k = 'tom_send'), 'retry', 'resend', null, 'rate_limited');
select test.ok((select status = 'pending' and due_at > now() + interval '4 minutes' from public.scheduled_sends where id = (select v::uuid from test.kv where k = 'tom_send')),
  'a temporary failure is tried again later');
select test.ok((select count(*) from public.email_events where event = 'sent') = 1, 'the send is recorded as an event');
select test.ok(not exists (select 1 from public.email_events where detail::text ~* 'example'), 'events never hold an address');
reset role;

set role anon;
select test.ok(public.confirm_waitlist((select v from test.kv where k = 'rosie_token')), 'the link in the email confirms the sign-up');
select test.ok(public.confirm_waitlist((select v from test.kv where k = 'rosie_token')), 'opening it twice is fine');
select test.ok(public.confirm_waitlist((select v from test.kv where k = 'tom_token')), 'Tom confirms too');
reset role;
select test.ok((select confirmed_at is not null from public.waitlist where email = 'rosie@example.org'), 'confirmed_at is stored');
select test.ok((select marketing and marketing_source = 'waitlist' and marketing_wording like 'Yes, send me occasional emails with news%'
                from public.email_preferences where email_hash = public.email_hash('rosie@example.org')),
  'marketing consent from the form counts only after confirming, with the exact wording');
select test.ok((select not marketing from public.email_preferences where email_hash = public.email_hash('tom@example.org')), 'no marketing for someone who did not tick the box');
update public.waitlist set confirm_expires_at = now() - interval '1 minute' where email = 'tom@example.org';
set role anon;
select test.ok(public.confirm_waitlist((select v from test.kv where k = 'tom_token')) = false, 'an expired link does nothing');
reset role;

\echo '--- the app asks for service emails (queue_email)'
set role authenticated;
select test.as_user('');
select test.expect_error($$ select public.queue_email('welcome') $$, 'not_signed_in', 'signed out: nothing is queued');
select test.as_user(:'A');
select test.ok(public.queue_email('welcome', null, null, 'de') and public.queue_email('welcome'), 'welcome after sign-up');
select test.expect_error($$ select public.queue_email('reengage') $$, 'invalid_input', 'the app cannot queue marketing or reminders');
select test.expect_error($$ select public.queue_email('certificate', 'NOPE12345678') $$, 'invalid_input', 'or a certificate that is not theirs');
insert into test.kv values ('cert', public.issue_certificate('Ada', 'sco'));
select test.ok(public.queue_email('certificate', (select v from test.kv where k = 'cert')), 'certificate issued: queued');
select test.ok(public.create_household('Our house', 'Ada') is not null, 'Ada sets up a household');
insert into public.household_invites (household_id) select household_id from public.household_members where user_id = auth.uid();
insert into test.kv select 'hinv', code from public.household_invites;
select test.expect_error(format('select public.queue_email(%L, %L, %L)', 'household_invite', (select v from test.kv where k = 'hinv'), 'not an email'), 'invalid_email', 'household invite: the address must look right');
select test.ok(public.queue_email('household_invite', (select v from test.kv where k = 'hinv'), 'Ben@Example.com'), 'household invite: queued to the address Ada typed');
select test.ok(public.queue_email('household_invite', (select v from test.kv where k = 'hinv'), 'ben@example.com '), 'asking again for the same address is fine');
select test.as_user(:'C');
select test.expect_error(format('select public.queue_email(%L, %L, %L)', 'household_invite', (select v from test.kv where k = 'hinv'), 'cy@example.com'), 'not_household_owner', 'only the owner can email an invite');
select test.expect_error(format('select public.queue_email(%L, %L)', 'certificate', (select v from test.kv where k = 'cert')), 'invalid_input', 'and only the holder can ask for the certificate email');
reset role;
select test.ok((select count(*) from public.scheduled_sends where template = 'welcome') = 1, 'one welcome per account, however often it is asked for');
select test.ok((select locale from public.scheduled_sends where template = 'welcome') = 'de', 'in the language they use');
update auth.users set created_at = now() - interval '30 days' where id = :'C';
set role authenticated;
select test.as_user(:'C');
select test.ok(not public.queue_email('welcome'), 'no welcome for an account made before emails were switched on');
reset role;
update auth.users set created_at = now() where id = :'C';
select test.ok((select count(*) from public.scheduled_sends where template = 'welcome') = 1, '(nothing queued for it)');
select test.ok((select count(*) from public.scheduled_sends where template = 'household_invite') = 1, 'one household invite per invite and address');
select test.ok((select vars->>'inviter' from public.scheduled_sends where template = 'household_invite') = 'Ada', 'the inviter is named by first word only');
update public.household_members set display_name = 'Visit evil.example now' where user_id = :'A';
set role authenticated;
select test.as_user(:'A');
select public.queue_email('household_invite', (select v from test.kv where k = 'hinv'), 'cy@example.com');
reset role;
select test.ok((select vars->>'inviter' from public.scheduled_sends where template = 'household_invite' and to_email = 'cy@example.com') = 'Visit',
  'no links or extra words from a display name reach someone else''s inbox');
do $$ begin
  for i in 1..8 loop perform set_config('request.jwt.claim.sub', 'e1000000-0000-0000-0000-000000000001', false);
    insert into public.scheduled_sends (template, ref, to_email, dedupe_key, created_by, status) values ('household_invite', 'X', 'n' || i || '@example.com', 'flood' || i, 'e1000000-0000-0000-0000-000000000001', 'skipped'); end loop;
end $$;
set role authenticated;
select test.as_user(:'A');
select test.expect_error(format('select public.queue_email(%L, %L, %L)', 'household_invite', (select v from test.kv where k = 'hinv'), 'z@example.com'), 'too_many_invites', 'at most 10 invite emails a day');
reset role;

\echo '--- partner invites: only with the person''s agreement, from a verified organisation'
set role authenticated;
select test.as_user(:'C');
insert into test.kv values ('org', public.create_partner_org('Happy Paws Rescue', 'rescue', 'Edinburgh'));
insert into test.kv select 'pinv_noemail', code from public.create_partner_invite((select v::uuid from test.kv where k = 'org'), 'Pat');
insert into test.kv select 'pinv', code from public.create_partner_invite((select v::uuid from test.kv where k = 'org'), 'Pat', 'pat@example.com', true);
select test.expect_error(format('select public.queue_email(%L, %L)', 'partner_invite', (select v from test.kv where k = 'pinv_noemail')), 'email_consent', 'no email without the person''s agreement');
select test.expect_error(format('select public.queue_email(%L, %L)', 'partner_invite', (select v from test.kv where k = 'pinv')), 'org_pending', 'not while the organisation is being checked');
reset role;
update public.partner_orgs set verification = 'verified';
set role authenticated;
select test.as_user(:'C');
select test.ok(public.queue_email('partner_invite', (select v from test.kv where k = 'pinv')), 'a verified partner''s invite with consent is queued');
select test.as_user(:'B');
select test.expect_error(format('select public.queue_email(%L, %L)', 'partner_invite', (select v from test.kv where k = 'pinv')), 'not_partner_member', 'only its staff can send it');
reset role;

\echo '--- preferences, suppression and what the Worker sees'
insert into public.email_suppression (email_hash, reason) values (public.email_hash('cy@example.com'), 'hard_bounce');
set role service_role;
create temp table c2 as select * from public.email_claim_due(50);
select test.ok((select count(*) from c2) = 5, 'welcome, certificate, two household invites and the partner invite are claimed');
select test.ok((select passed from c2 where template = 'certificate'), 'Ada has passed (she has a certificate)');
select test.ok((select suppressed from c2 where template = 'household_invite' and email = 'cy@example.com'), 'a bounced address is flagged as suppressed');
select test.ok((select email = 'pat@example.com' and vars->>'org' = 'Happy Paws Rescue' and category = 'invite' from c2 where template = 'partner_invite'), 'the partner invite goes to the agreed address, naming the organisation');
select test.ok((select email = 'ben@example.com' and category = 'invite' from c2 where template = 'household_invite' and email ilike 'ben%'), 'the household invite goes to the typed address');
select test.ok((select first_name from c2 where template = 'welcome') = 'Ada', 'first word of the first name');
select public.email_mark(id, 'sent', 'log', 'x') from c2 where template = 'household_invite';
select test.ok(not exists (select 1 from public.scheduled_sends where template = 'household_invite' and to_email is not null and status = 'sent'), 'the typed address is wiped once the invite email is handled');
reset role;
set role authenticated;
select test.as_user(:'A');
select test.ok((select count(*) from public.email_preferences) = 1, 'Ada can read her own preferences row');
select test.expect_error($$ update public.email_preferences set marketing = true $$, '42501', 'but cannot change it directly (consent goes through the Worker or the consents table)');
select test.expect_error($$ select email_hash from public.email_preferences $$, '42501', 'or see the address hash');
select test.expect_error($$ select * from public.scheduled_sends $$, '42501', 'and cannot read the outbox');
insert into public.consents (user_id, kind, granted, wording) values (auth.uid(), 'marketing', true, 'Send me news and offers.');
select test.ok((select marketing and marketing_source = 'app' from public.email_preferences), 'marketing consent given in the app turns marketing on, with its wording');
insert into public.consents (user_id, kind, granted, wording) values (auth.uid(), 'marketing', false, 'Stop.');
select test.ok((select not marketing from public.email_preferences), 'and withdrawing it turns it off');
select test.as_user(:'B');
select test.ok((select count(*) from public.email_preferences) = 0, 'Ben sees nobody else''s preferences');
reset role;

\echo '--- the daily planner''s facts'
insert into public.progress (user_id, state) values (:'B', '{"v":1,"pup":{"name":"Biscuit"},"locale":"cy"}'), (:'A', '{"v":1,"code":"TR-AAAA-BBBB"}');
alter table public.progress disable trigger progress_updated_at;
update public.progress set updated_at = now() - interval '3 days';
alter table public.progress enable trigger progress_updated_at;
set role service_role;
select test.ok((select count(*) from public.email_reminder_candidates()) = 2, 'people inactive for 2 days or more are candidates');
select test.ok((select not passed and reminders and not marketing and locale = 'cy' from public.email_reminder_candidates() where user_id = :'B'), 'Ben has not passed, gets reminders, no marketing, in Welsh');
select test.ok((select passed from public.email_reminder_candidates() where user_id = :'A'), 'Ada has passed');
insert into public.scheduled_sends (template, user_id, dedupe_key) values ('stalled_1', :'B', 'stalled_1:' || :'B');
select test.ok((select sent = '{stalled_1}' from public.email_reminder_candidates() where user_id = :'B'), 'what was already queued is listed, so nothing goes twice');
create temp table c3 as select * from public.email_claim_due(5);
select test.ok((select vars->>'puppy' from c3 where template = 'stalled_1') = 'Biscuit', 'the puppy''s name comes from saved progress');
update public.scheduled_sends set status = 'pending', due_at = now(), expires_at = now() - interval '1 second' where template = 'stalled_1';
select test.ok((select count(*) from public.email_claim_due(5)) = 0, 'an email past its expiry is not claimed');
select test.ok((select status from public.scheduled_sends where template = 'stalled_1') = 'expired', 'it is marked expired and never sent');
update public.scheduled_sends set status = 'sending', claimed_at = now() - interval '20 minutes', attempts = 1 where template = 'stalled_1';
update public.scheduled_sends set expires_at = now() + interval '1 day' where template = 'stalled_1';
select test.ok((select count(*) from public.email_claim_due(5) where template = 'stalled_1') = 1, 'a row stuck while sending for 15 minutes goes back to pending and is claimed again');
select test.ok((select attempts from public.scheduled_sends where template = 'stalled_1') = 2, 'counting the attempt');
reset role;

\echo '--- subject access export'
select test.ok(jsonb_array_length(public.email_export_for(:'B')->'emails') >= 1 and (public.email_export_for(:'B') ? 'preferences'),
  'an export lists the emails queued for Ben and his preferences');
set role authenticated;
select test.as_user(:'B');
select test.expect_error($$ select public.email_export_for(auth.uid()) $$, '42501', 'the app cannot call the export itself');
reset role;

\echo '--- erasure'
set role authenticated;
select test.as_user(:'A');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from public.email_preferences where email_hash = public.email_hash('ada@example.com')), 'deleting an account deletes its email preferences');
select test.ok(not exists (select 1 from public.email_events where email_hash = public.email_hash('ada@example.com')), 'and its email events');
select test.ok(not exists (select 1 from public.scheduled_sends where user_id = :'A'), 'and its queued emails');
select test.ok(exists (select 1 from public.email_suppression where email_hash = public.email_hash('cy@example.com')), 'the suppression list keeps its hashes');

select 'All email RLS checks passed.' as result;
