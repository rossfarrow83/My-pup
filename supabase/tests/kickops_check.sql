-- Checks the Kickstarter operations (0028_kickops.sql) on a local PostgreSQL.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, then every migration, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.
--
-- Covers: admins only, with a reason; importing without codes and with them; a messy file (bad email, pledge,
-- currency, tier, source); re-importing the same file changes nothing (idempotent on the backer number or UID);
-- a later export fills in what is new and reports a changed tier instead of applying it; issuing codes for a
-- mail-merge (single use, an earlier code stops working); emailing codes (typed confirmation with the number, the
-- 24-hour limit, who is skipped and why), the Worker's claim (the address only while the code is live; the code wiped
-- from the outbox once handled; emailed and failed recorded on the backer); flags; the dashboard's numbers; the
-- funded total and checklist; the launch email (only confirmed back.html sign-ups, not suppressed or unsubscribed, one
-- per address, ever; consent checked again when sending); downloads are recorded. All fixtures are made up.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e300000-0000-0000-0000-000000000001'
\set MOD '0e300000-0000-0000-0000-000000000002'
\set ONE '0e400000-0000-0000-0000-000000000001'
\set TWO '0e400000-0000-0000-0000-000000000002'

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
create function test.ok(cond boolean, label text, detail text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL % (%)', label, left(detail, 800); end if;
  raise notice 'ok   %', label;
end $$;
create function test.as_user(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false) $$;
create table test.kv (k text primary key, v text);
grant all on test.kv to anon, authenticated, service_role;
create function test.get(key text) returns text language sql as $$ select v from test.kv where k = key $$;
create function test.put(key text, val text) returns void language sql as $$
  insert into test.kv values (key, val) on conflict (k) do update set v = excluded.v $$;
create function test.id(r text) returns uuid language sql security definer set search_path = '' as $$ select b.id from public.backers b where b.backer_ref = r $$;
create function test.stage(r text) returns text language sql security definer set search_path = '' as $$ select public.kickops_stage(b) from public.backers b where b.backer_ref = r $$;
create function test.b(r text) returns public.backers language sql security definer set search_path = '' as $$ select b from public.backers b where b.backer_ref = r $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'admin1@example.test'), (:'MOD', 'moderator1@example.test'),
  (:'ONE', 'backer1@example.test'), (:'TWO', 'backer2@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Test admin'), (:'MOD', 'moderator', 'Test moderator');

\echo '--- the public key, signed-in people and moderators'
set role anon;
select test.expect_error($$ select * from public.backer_sends $$, '42501', 'the public key cannot read which emails carried codes');
select test.expect_error($$ select * from public.kickops_campaign $$, '42501', 'or the campaign row');
select test.expect_error($$ select public.admin_kickops_dashboard() $$, '42501', 'or run the admin functions');
reset role;
set role authenticated;
select test.as_user(:'ONE');
select test.expect_error($$ select * from public.kickops_campaign $$, '42501', 'signed-in people cannot read the campaign row');
select test.expect_error($$ select public.kickops_stage(null::public.backers) $$, '42501', 'or the helpers');
select test.expect_error($$ select public.admin_kickops_import('KS', '[]', 'Import') $$, 'not_admin', 'or import');
select test.expect_error($$ select public.admin_kickops_launch_list() $$, 'not_admin', 'or see the launch list');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_kickops_dashboard() $$, 'not_admin', 'a moderator cannot see the campaign dashboard');
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_kickops_import('KS', '[]', '') $$, 'reason_required', 'an admin must give a reason');
reset role;

\echo '--- importing without codes, from a messy file'
set role authenticated;
select test.as_user(:'ADM');
select test.put('imp1', public.admin_kickops_import('KS test', $j$[
  {"ref":"T-1","tier":"founding-household","email":" Backer1@Example.TEST ","pledge":"45","currency":"GBP","name":"The Test Household"},
  {"ref":"T-2","tier":"learner","email":"backer2@example.test","pledge":"15.00","currency":"gbp"},
  {"ref":"T-3","tier":"household","email":"backer3@example.test","pledge":"25","currency":"EUR"},
  {"ref":"T-4","tier":"sponsor-rescue","email":"backer4@example.test","pledge":"250","rescue":"Test Rescue One"},
  {"ref":"T-5","tier":"thank-you","email":null,"pledge":"5"},
  {"ref":"T-6","tier":"learner","email":"not an email","pledge":"15"},
  {"ref":"T-7","tier":"learner","email":"backer7@example.test","pledge":"fifteen"},
  {"ref":"T-8","tier":"mystery-box","email":"backer8@example.test"},
  {"ref":"T-9","tier":"learner","email":"backer9@example.test","currency":"POUNDS"},
  {"ref":"","tier":"learner","email":"backer10@example.test"},
  {"ref":"T-11","tier":"household","email":"backer11@example.test","pledge":"25","source":"late"},
  {"ref":"T-12","tier":"learner","email":"backer12@example.test","source":"sneaky"},
  "not a row"
]$j$, 'Kickstarter campaign ended')::text);
select test.ok(jsonb_array_length(test.get('imp1')::jsonb -> 'created') = 6, 'six backers imported');
select test.ok(not exists (select 1 from jsonb_array_elements(test.get('imp1')::jsonb -> 'created') x where x ? 'code'), 'and no codes were made');
select test.ok((select jsonb_agg(x ->> 'problem' order by (x ->> 'row')::int) from jsonb_array_elements(test.get('imp1')::jsonb -> 'invalid') x)
  = '["bad_email","bad_pledge","no_tier","bad_currency","no_backer_number","bad_source","not_a_row"]'::jsonb, 'each bad row is reported with its problem');
reset role;
select test.ok((select b.code_hash is null and b.code_hint is null and b.email = 'backer1@example.test' and b.pledge_amount = 45 and b.pledge_currency = 'GBP'
  and b.credit_status = 'pending' and b.source = 'import' from public.backers b where b.backer_ref = 'T-1'), 'stored: tidied email, pledge, currency, survey name waiting for approval, no code');
select test.ok((select pledge_currency = 'GBP' from public.backers where backer_ref = 'T-2'), 'currency in capitals');
select test.ok((select source = 'late' from public.backers where backer_ref = 'T-11'), 'a late pledge is marked late');
select test.ok(test.stage('T-1') = 'imported' and test.stage('T-5') = 'imported', 'their stage is imported');

\echo '--- re-importing is idempotent; a later export fills in what is new'
set role authenticated;
select test.as_user(:'ADM');
select test.put('imp2', public.admin_kickops_import('KS test', $j$[
  {"ref":"T-1","tier":"founding-household","email":"backer1@example.test","pledge":"45","currency":"GBP","name":"The Test Household"},
  {"ref":"T-2","tier":"learner","email":"backer2@example.test","pledge":"15.00","currency":"GBP"},
  {"ref":"T-4","tier":"sponsor-rescue","email":"backer4@example.test","pledge":"250","rescue":"Test Rescue One"}
]$j$, 'Same file again', true)::text);
select test.ok(jsonb_array_length(test.get('imp2')::jsonb -> 'created') = 0 and jsonb_array_length(test.get('imp2')::jsonb -> 'unchanged') = 3
  and jsonb_array_length(test.get('imp2')::jsonb -> 'updated') = 0, 'the same file again: nothing new, nothing changed, no codes');
select test.put('imp3', public.admin_kickops_import('KS test', $j$[
  {"ref":"T-2","tier":"learner","email":"backer2-new@example.test","pledge":"20","currency":"GBP"},
  {"ref":"T-3","tier":"founding-household","email":"backer3@example.test"},
  {"ref":"T-5","tier":"thank-you","email":"backer5@example.test","name":"Test Supporter Five"}
]$j$, 'Survey answers in', false)::text);
select test.ok((test.get('imp3')::jsonb -> 'updated') @> '[{"ref":"T-2","fields":["pledge","email"]},{"ref":"T-5","fields":["email","name"]}]'::jsonb,
  'a later export updates the pledge, a corrected email and the survey name', test.get('imp3'));
select test.ok((test.get('imp3')::jsonb -> 'conflicts') @> '[{"ref":"T-3","problem":"tier_differs"}]'::jsonb, 'a different tier is reported, not applied');
reset role;
select test.ok((select tier = 'household' from public.backers where backer_ref = 'T-3'), 'the tier stayed');
select test.ok((select credit_status = 'pending' and credit_name = 'Test Supporter Five' from public.backers where backer_ref = 'T-5'), 'the survey name waits for approval');

\echo '--- codes for a mail-merge'
set role authenticated;
select test.as_user(:'ADM');
select test.put('issue', public.admin_kickops_issue(array[test.id('T-1'), test.id('T-2'), test.id('T-5')], 'Mail-merge')::text);
select test.ok(jsonb_array_length(test.get('issue')::jsonb) = 3, 'three codes, returned once');
select test.put('code1', (select x ->> 'code' from jsonb_array_elements(test.get('issue')::jsonb) x where x ->> 'ref' = 'T-1'));
select test.ok(test.get('code1') ~ '^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$', 'a code looks like K7QM-3XRA-PZ2D-HN8W');
reset role;
select test.ok((select code_hash = encode(extensions.digest(public.normalise_code(test.get('code1')), 'sha256'), 'hex') from public.backers where backer_ref = 'T-1'), 'only the hash is stored');
select test.ok(test.stage('T-1') = 'issued', 'stage: code issued');
set role authenticated;
select test.as_user(:'ONE');
select test.ok((public.backer_redeem(test.get('code1')) ->> 'ok')::boolean, 'the backer redeems it after signing in');
select test.as_user(:'TWO');
select test.ok(public.backer_redeem(test.get('code1')) ->> 'error' = 'code_used', 'the code works once');
select test.as_user(:'ADM');
select test.put('code2old', (select x ->> 'code' from jsonb_array_elements(test.get('issue')::jsonb) x where x ->> 'ref' = 'T-2'));
select test.put('reissue', public.admin_kickops_issue(array[test.id('T-1'), test.id('T-2')], 'Lost the file')::text);
select test.ok(jsonb_array_length(test.get('reissue')::jsonb) = 1, 'a redeemed backer gets no new code');
select test.as_user(:'TWO');
select test.ok(public.backer_redeem(test.get('code2old')) ->> 'error' = 'code_invalid', 'an earlier code stops working');
reset role;
select test.ok(test.stage('T-1') = 'redeemed', 'stage: redeemed');
select test.ok((select entitlement_id is not null from public.backers where backer_ref = 'T-1'), 'redeeming granted the tier''s entitlement');

\echo '--- emailing codes'
set role authenticated;
select test.as_user(:'ADM');
-- someone on the suppression list (a hard bounce from before)
reset role;
insert into public.email_suppression (email_hash, reason, note) values (public.email_hash('backer4@example.test'), 'hard_bounce', 'test');
set role authenticated;
select test.as_user(:'ADM');
select test.put('ids', array[test.id('T-1'), test.id('T-2'), test.id('T-4'), test.id('T-5'), test.id('T-11')]::text);
select test.expect_error($$ select public.admin_kickops_email_codes(test.get('ids')::uuid[], 'en', 'Send codes', 'SEND') $$, 'confirm_required', 'sending needs SEND and the number');
select test.expect_error($$ select public.admin_kickops_email_codes(test.get('ids')::uuid[], 'en', 'Send codes', 'SEND 4') $$, 'confirm_required', 'the right number');
select test.expect_error($$ select public.admin_kickops_email_codes(test.get('ids')::uuid[], 'fr', 'Send codes', 'SEND 5') $$, 'invalid_input', 'a language we have');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_kickops_email_codes(test.get('ids')::uuid[], 'en', 'Send codes', 'SEND 5') $$, 'not_admin', 'admins only');
select test.as_user(:'ADM');
select test.put('sent1', public.admin_kickops_email_codes(test.get('ids')::uuid[], 'cy', 'Send codes', 'SEND 5')::text);
select test.ok((test.get('sent1')::jsonb ->> 'queued')::int = 3, 'three queued', test.get('sent1'));
select test.ok((test.get('sent1')::jsonb -> 'skipped') @> '[{"ref":"T-1","why":"redeemed"},{"ref":"T-4","why":"suppressed"}]'::jsonb, 'redeemed and suppressed are skipped, with why');
select test.ok(test.stage('T-2') = 'queued', 'stage: queued');
select test.put('sent2', public.admin_kickops_email_codes(array[test.id('T-2')], 'en', 'Again', 'SEND 1')::text);
select test.ok((test.get('sent2')::jsonb -> 'skipped') @> '[{"ref":"T-2","why":"already_queued"}]'::jsonb, 'not twice while one is waiting');
reset role;
select test.ok((select count(*) = 3 and bool_and(s.locale = 'cy' and s.to_email is not null and s.ref ~ '^[A-Z2-9-]{19}$' and s.template = 'backer_code')
  from public.scheduled_sends s join public.backer_sends k on k.send_id = s.id), 'outbox rows: Welsh, the address and the new code');
select test.ok((select max(due_at) - min(due_at) >= interval '12 seconds' from public.scheduled_sends where template = 'backer_code'), 'queued 10 a minute, not all at once');
select test.ok(public.email_category('backer_code') = 'service' and public.email_category('campaign_live') = 'marketing' and public.email_category('welcome') = 'service', 'the two templates have their categories; the others keep theirs');

\echo '--- the Worker claims and sends'
update public.scheduled_sends set due_at = now() - interval '1 minute' where template = 'backer_code';
-- T-5's code changes after queuing (an admin issued a CSV code): its email must not go out with the dead code
set role authenticated;
select test.as_user(:'ADM');
select public.admin_kickops_issue(array[test.id('T-5')], 'Changed my mind') is not null;
reset role;
set role service_role;
create temp table kc as select * from public.email_claim_due(50) where template = 'backer_code';
select test.put('code2mail', ref) from kc where email like 'backer2%';
reset role;
select test.ok((select count(*) from kc) = 3, 'three claimed');
select test.ok((select email = 'backer2-new@example.test' and public.backer_code_hash(ref) = (test.b('T-2')).code_hash and pref_id is not null and not suppressed and vars = '{}'::jsonb
  from kc where email like 'backer2%'), 'the live code goes to the backer''s address, with nothing else');
select test.ok((select count(*) = 1 from kc where email is null and ref is null), 'a code that changed while waiting: no address, no code (the Worker skips it)');
set role service_role;
select public.email_mark(id, 'sent', 'log', 'log-1') from kc where email like 'backer2%';
select public.email_mark(id, 'failed', 'log', null, 'provider_rejected') from kc where email like 'backer11%';
select public.email_mark(id, 'skipped', 'log', null, 'no_address') from kc where email is null;
reset role;
select test.ok(not exists (select 1 from public.scheduled_sends where template = 'backer_code' and ref <> 'handled'), 'once handled, no code is left in the outbox');
select test.ok(test.stage('T-2') = 'emailed' and (test.b('T-2')).emailed_at is not null, 'stage: emailed');
select test.ok((test.b('T-11')).contact_flag = 'failed' and test.stage('T-11') = 'issued', 'a failed send flags the backer');
select test.ok((test.b('T-5')).contact_flag is null and test.stage('T-5') = 'issued', 'a skipped send for a dead code flags nothing');
set role authenticated;
select test.as_user(:'TWO');
select test.ok((public.backer_redeem(test.get('code2mail')) ->> 'ok')::boolean, 'the emailed code redeems');
reset role;
select test.ok(test.stage('T-2') = 'redeemed', 'stage: redeemed');

\echo '--- flags, resend and the 24-hour limit'
set role authenticated;
select test.as_user(:'ADM');
select public.admin_kickops_flag(test.id('T-3'), 'bounced', 'Provider dashboard shows a bounce');
select test.expect_error($$ select public.admin_kickops_flag(test.id('T-3'), 'lost', 'x y z') $$, 'invalid_input', 'only bounced or failed');
select test.put('resend', public.admin_kickops_email_codes(array[test.id('T-11')], 'en', 'Resend after failure', 'SEND 1')::text);
select test.ok((test.get('resend')::jsonb ->> 'queued')::int = 1, 'resend: queued again');
reset role;
select test.ok((test.b('T-11')).contact_flag is null, 'and the flag is cleared');
insert into public.backer_sends (backer_id, locale) select test.id('T-5'), 'en' from generate_series(1, 1996);
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_kickops_email_codes(array[test.id('T-5'), test.id('T-3')], 'en', 'More', 'SEND 2') $$, 'rate_limited', 'at most 2,000 code emails in 24 hours');
reset role;
delete from public.backer_sends where send_id is null;

\echo '--- the dashboard'
set role authenticated;
select test.as_user(:'ADM');
select public.admin_kickops_set_funded(31234.5, 812, 'manual', 'From the Kickstarter dashboard');
select test.expect_error($$ select public.admin_kickops_set_funded(-1, null, 'manual', 'x y z') $$, 'invalid_input', 'no negative totals');
select test.ok(public.admin_kickops_checklist('survey-sent', true, 'Checklist') ? 'survey-sent', 'a checklist item ticked');
select test.expect_error($$ select public.admin_kickops_checklist('Bad Item!', true, 'Checklist') $$, 'invalid_input', 'item ids are checked');
select test.put('dash', public.admin_kickops_dashboard()::text);
reset role;
select test.ok((test.get('dash')::jsonb -> 'campaign' ->> 'funded_gbp')::numeric = 31234.5 and test.get('dash')::jsonb -> 'campaign' ->> 'funded_source' = 'manual'
  and test.get('dash')::jsonb -> 'campaign' -> 'checklist' ? 'survey-sent', 'funded total and checklist');
select test.ok((test.get('dash')::jsonb -> 'imported' ->> 'backers')::int = 6 and (test.get('dash')::jsonb -> 'imported' ->> 'pledged_gbp')::numeric = 45 + 20 + 250 + 5 + 25
  and (test.get('dash')::jsonb -> 'imported' ->> 'other_currency')::int = 1 and (test.get('dash')::jsonb -> 'imported' ->> 'late')::int = 1, 'import totals (pounds only; other currencies counted apart)', test.get('dash'));
select test.ok((select (x ->> 'redeemed')::int = 1 and (x ->> 'backers')::int = 1 from jsonb_array_elements(test.get('dash')::jsonb -> 'tiers') x where x ->> 'tier' = 'learner')
  and (select (x ->> 'backers')::int = 2 and (x ->> 'issued')::int = 0 and (x ->> 'queued')::int = 1 from jsonb_array_elements(test.get('dash')::jsonb -> 'tiers') x where x ->> 'tier' = 'household')
  and (select (x ->> 'redeemed')::int = 1 from jsonb_array_elements(test.get('dash')::jsonb -> 'tiers') x where x ->> 'tier' = 'founding-household'), 'per tier: backers and redeemed');
select test.ok((test.get('dash')::jsonb -> 'flags' ->> 'bounced')::int = 1 and (test.get('dash')::jsonb -> 'flags' ->> 'suppressed')::int = 1
  and (test.get('dash')::jsonb -> 'outstanding' ->> 'licences_to_give')::int = 1 and (test.get('dash')::jsonb -> 'outstanding' ->> 'credits_pending')::int = 2, 'flags and outstanding items');

\echo '--- the launch email'
reset role;
insert into public.waitlist (id, email, first_name, marketing_consent, consent_wording, source, confirmed_at, created_at) values
  ('0e500000-0000-0000-0000-000000000001', 'signup1@example.test', 'Testone', false, 'Tell me', 'kickstarter', now(), now() - interval '3 days'),
  ('0e500000-0000-0000-0000-000000000002', 'signup2@example.test', null, true, 'Tell me', 'kickstarter', now(), now() - interval '3 days'),
  ('0e500000-0000-0000-0000-000000000003', 'signup3@example.test', null, true, 'Tell me', 'kickstarter', null, now() - interval '3 days'),
  ('0e500000-0000-0000-0000-000000000004', 'signup4@example.test', null, true, 'Tell me', 'kickstarter', now(), now() - interval '3 days'),
  ('0e500000-0000-0000-0000-000000000005', 'signup5@example.test', null, true, 'Tell me', 'kickstarter', now(), now() - interval '3 days'),
  ('0e500000-0000-0000-0000-000000000006', 'SIGNUP1@example.test', null, false, 'Tell me', 'kickstarter', now(), now() - interval '1 day'),
  ('0e500000-0000-0000-0000-000000000007', 'joinpage@example.test', null, true, 'Join', null, now(), now() - interval '3 days');
insert into public.email_suppression (email_hash, reason) values (public.email_hash('signup4@example.test'), 'do_not_contact');
insert into public.email_events (email_hash, event, detail) values (public.email_hash('signup5@example.test'), 'unsubscribed', '{"choice":"all"}');
set role authenticated;
select test.as_user(:'ADM');
select test.put('ll', public.admin_kickops_launch_list()::text);
select test.ok(jsonb_array_length(test.get('ll')::jsonb) = 5, 'one row per address, back.html sign-ups only');
select test.ok((select jsonb_object_agg(x ->> 'email', coalesce(x ->> 'why_not', 'ok')) from jsonb_array_elements(test.get('ll')::jsonb) x)
  = '{"SIGNUP1@example.test":"ok","signup2@example.test":"ok","signup3@example.test":"not_confirmed","signup4@example.test":"suppressed","signup5@example.test":"unsubscribed"}'::jsonb,
  'who may get it, and why not', test.get('ll'));
select test.expect_error($$ select public.admin_kickops_launch_email('http://example.test/x', 'en', 'Launch', 'SEND 2') $$, 'invalid_input', 'an https campaign address');
select test.expect_error($$ select public.admin_kickops_launch_email('https://www.kickstarter.com/projects/example/test', 'en', 'Launch', 'SEND 3') $$, 'confirm_required', 'SEND and the right number');
select test.put('le', public.admin_kickops_launch_email('https://www.kickstarter.com/projects/example/test', 'en', 'Launch day', 'SEND 2')::text);
select test.ok((test.get('le')::jsonb ->> 'queued')::int = 2, 'two queued');
select test.expect_error($$ select public.admin_kickops_launch_email('https://www.kickstarter.com/projects/example/test', 'en', 'Launch day', 'SEND 2') $$, 'nothing_to_send', 'one per address, ever');
reset role;
-- signup2 unsubscribes before the Worker gets to it
insert into public.email_events (email_hash, event, detail) values (public.email_hash('signup2@example.test'), 'unsubscribed', '{"choice":"marketing"}');
update public.scheduled_sends set due_at = now() - interval '1 minute' where template = 'campaign_live';
set role service_role;
create temp table lc as select * from public.email_claim_due(50) where template = 'campaign_live';
reset role;
select test.ok((select count(*) from lc) = 2, 'both claimed');
select test.ok((select marketing and category = 'marketing' and pref_id is not null and vars = '{"campaignUrl":"https://www.kickstarter.com/projects/example/test"}'::jsonb
  from lc where lower(email) = 'signup1@example.test'), 'consent holds: marketing, an unsubscribe link, only the campaign address');
select test.ok((select not marketing from lc where email = 'signup2@example.test'), 'an unsubscribe since queuing: the Worker skips it (no consent)');

\echo '--- downloads are recorded'
set role authenticated;
select test.as_user(:'ADM');
select public.admin_kickops_exported('launch_list_csv', 2, 'Launch mailing in our own tool');
select test.expect_error($$ select public.admin_kickops_exported('everything', 2, 'x y z') $$, 'invalid_input', 'only the known downloads');
reset role;
select test.ok((select count(*) from public.admin_audit where action like 'kickops_%' or action like 'export_kickops_%') >= 10
  and exists (select 1 from public.admin_audit where action = 'kickops_codes_emailed' and reason = 'Send codes'), 'every action is in the audit log with its reason');

\echo 'kickops checks passed'
