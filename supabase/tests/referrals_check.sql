-- Checks referrals and gifting (0033_referrals.sql) on a local PostgreSQL.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, then every migration, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.
--
-- Covers: RLS and grants (nobody reads the tables; the public key runs nothing; the Worker's functions are for the
-- service role only; admin functions for admins only); the personal link (no personal data in it, counts only); no
-- self-referral (same account, same device, a device used before, the same household, old accounts); rate limits;
-- no reward for signing up, only after the qualifying step and only for steps after accepting; one reward per referred
-- household; caps per month and in all; gifts (contact details refused in the message, paid through the Worker, the
-- code made once and kept only as a hash, a new code stops the old one, not before the send date, not by the buyer,
-- once, a refund revokes an unredeemed code and flags a redeemed one); partner codes (issued by admins, once per
-- account, limit, expiry, revoke, counts for the partner only); backer codes still redeem through the wrapper; the
-- shared redeem rate limit; admin revoke and the rule; the audit log is append-only; download my data; retention.
-- All people are made up (example.test addresses).

\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\set ADM '0f100000-0000-0000-0000-000000000001'
\set RIA '0f200000-0000-0000-0000-000000000001'
\set NED '0f200000-0000-0000-0000-000000000002'
\set OLA '0f200000-0000-0000-0000-000000000003'
\set PIP '0f200000-0000-0000-0000-000000000004'
\set QUI '0f200000-0000-0000-0000-000000000005'
\set SAM '0f200000-0000-0000-0000-000000000006'
\set TEO '0f200000-0000-0000-0000-000000000007'
\set UMA '0f200000-0000-0000-0000-000000000008'
\set VAL '0f200000-0000-0000-0000-000000000009'
\set WIL '0f200000-0000-0000-0000-00000000000a'
\set OLD '0f200000-0000-0000-0000-00000000000b'
\set BUY '0f200000-0000-0000-0000-00000000000c'
\set GET '0f200000-0000-0000-0000-00000000000d'
\set STF '0f200000-0000-0000-0000-00000000000e'
\set ORG '0f300000-0000-0000-0000-000000000001'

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
create function test.err(j jsonb) returns text language sql as $$ select j ->> 'error' $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@example.test'), (:'RIA', 'ria@example.test'), (:'NED', 'ned@example.test'),
  (:'OLA', 'ola@example.test'), (:'PIP', 'pip@example.test'), (:'QUI', 'qui@example.test'), (:'SAM', 'sam@example.test'),
  (:'TEO', 'teo@example.test'), (:'UMA', 'uma@example.test'), (:'VAL', 'val@example.test'), (:'WIL', 'wil@example.test'),
  (:'BUY', 'buy@example.test'), (:'GET', 'get@example.test'), (:'STF', 'stf@example.test');
insert into auth.users (id, email, created_at) values (:'OLD', 'old@example.test', now() - interval '90 days');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder');

\echo '--- 1. nobody reads the tables; the public key runs nothing; the Worker''s functions are for the service role'
set role anon;
select test.expect_error($$ select * from public.gifts $$, '42501', 'the public key cannot read gifts');
select test.expect_error($$ select * from public.referrals $$, '42501', 'or referrals');
select test.expect_error($$ select * from public.partner_codes $$, '42501', 'or partner codes');
select test.expect_error($$ select public.referral_my_link('device-anon-000001') $$, '42501', 'or ask for a referral link');
select test.expect_error($$ select public.gift_create('learner') $$, '42501', 'or start a gift');
reset role;
set role authenticated;
select test.as_user(:'RIA');
select test.expect_error($$ select * from public.gifts $$, '42501', 'signed-in people cannot read gifts');
select test.expect_error($$ select * from public.referral_links $$, '42501', 'or referral links');
select test.expect_error($$ select * from public.referral_devices $$, '42501', 'or device hashes');
select test.expect_error($$ select * from public.referral_rules $$, '42501', 'or the rule table');
select test.expect_error($$ select * from public.referral_audit $$, '42501', 'or the log');
select test.expect_error($$ insert into public.referrals (referrer, referred) values (auth.uid(), auth.uid()) $$, '42501', 'or write a referral');
select test.expect_error($$ select public.gift_mark_paid(gen_random_uuid(), 'cs_test_x', 'pi_x', 'uk', true) $$, '42501', 'or mark a gift paid (the Worker''s job)');
select test.expect_error($$ select public.gift_refunded('pi_x', 'refund') $$, '42501', 'or refund one');
select test.expect_error($$ select public.gift_checkout_info(gen_random_uuid(), auth.uid()) $$, '42501', 'or read a gift for checkout');
select test.expect_error($$ select public.partner_code_lookup('ABCDEFGHJKLMNPQR') $$, '42501', 'or look up a partner code');
select test.expect_error($$ select public.partner_code_redeem_for('ABCDEFGHJKLMNPQR', auth.uid()) $$, '42501', 'or use one for someone else');
select test.expect_error($$ select public.referral_evaluate(auth.uid()) $$, '42501', 'or run the reward step directly');
select test.expect_error($$ select public.backer_redeem_before_referrals('ABCD', null) $$, '42501', 'or skip the wrapper');
select test.expect_error($$ select public.purge_referral_data() $$, '42501', 'or the clean-up');
select test.expect_error($$ select public.admin_referrals_overview() $$, 'not_admin', 'admin functions are for admins');
select test.expect_error($$ select public.admin_partner_code_issue('Hope Rescue', 'rescue', 'learner', 5, current_date + 30, 'pilot partner') $$, 'not_admin', 'issuing partner codes too');
select test.expect_error($$ select public.admin_referral_rule_set('badge', 'pass_held', 1, 1, 30, true, null, 'decided') $$, 'not_admin', 'and the rule');
select test.as_user('');
select test.expect_error($$ select public.referral_my_link('device-anon-000001') $$, 'not_signed_in', 'a link needs a signed-in person');
reset role;

\echo '--- 2. the personal link: a random code, nothing personal; counts only'
set role authenticated;
select test.as_user(:'RIA');
select test.put('ria', public.referral_my_link('device-ria-000000001')::text);
select test.ok((select (test.get('ria')::jsonb ->> 'code') ~ '^[A-Z0-9]{10}$'), 'Ria gets a 10-character code');
select test.ok((select position(lower(:'RIA') in lower(test.get('ria'))) = 0 and position('ria@' in test.get('ria')) = 0), 'with no account id or email in it');
select test.ok((select public.referral_my_link('device-ria-000000001') ->> 'code' = test.get('ria')::jsonb ->> 'code'), 'the same code every time');
select test.ok((select (test.get('ria')::jsonb -> 'rule' ->> 'reward') = 'badge' and (test.get('ria')::jsonb -> 'rule' ->> 'placeholder')::boolean
                       and (test.get('ria')::jsonb -> 'rule' ->> 'step') = 'certificate_issued'), 'the shipped rule is a placeholder: a badge once the friend has a certificate');
reset role;
select test.ok((select count(*) from public.referral_devices where user_id = :'RIA' and role = 'referrer' and device_hash ~ '^[0-9a-f]{64}$') = 1, 'her device is recorded as a hash');
select test.ok((select count(*) from public.referral_devices where device_hash like '%device-ria%') = 0, 'never the id itself');
select test.put('rcode', test.get('ria')::jsonb ->> 'code');

\echo '--- 3. no self-referral, no old accounts, rate limits'
set role authenticated;
select test.as_user(:'RIA');
select test.ok(test.err(public.referral_accept(test.get('rcode'), 'device-ria-000000002')) = 'self_referral', 'Ria cannot use her own link');
select test.as_user(:'NED');
select test.ok(test.err(public.referral_accept(test.get('rcode'), 'device-ria-000000001')) = 'same_device', 'Ned cannot accept on the phone that showed Ria''s link');
select test.ok(test.err(public.referral_accept(test.get('rcode'), null)) = 'device_required', 'or without an install id');
select test.as_user(:'OLD');
select test.ok(test.err(public.referral_accept(test.get('rcode'), 'device-old-000000001')) = 'not_new', 'an account older than the rule allows is not "new"');
reset role;
insert into public.households (id, name, created_by) values ('0f400000-0000-0000-0000-000000000001', 'Ria home', :'RIA');
insert into public.household_members (household_id, user_id, role) values ('0f400000-0000-0000-0000-000000000001', :'RIA', 'owner'),
  ('0f400000-0000-0000-0000-000000000001', :'WIL', 'member');
set role authenticated;
select test.as_user(:'WIL');
select test.ok(test.err(public.referral_accept(test.get('rcode'), 'device-wil-000000001')) = 'same_household', 'someone in Ria''s household cannot be her referral');
select test.as_user(:'NED');
select test.ok(test.err(public.referral_accept('ZZZZZZZZZZ', 'device-ned-000000001')) = 'code_invalid', 'an unknown code');
select test.ok(test.err(public.referral_accept('ZZZZZZZZZY', 'device-ned-000000001')) = 'code_invalid', 'two');
select test.ok(test.err(public.referral_accept('ZZZZZZZZZX', 'device-ned-000000001')) = 'code_invalid', 'three');
select test.ok(test.err(public.referral_accept(test.get('rcode'), 'device-ned-000000001')) = 'too_many_attempts', 'with the two refusals above that is 5 failed tries in 15 minutes: even the right code waits');
reset role;
update public.referral_attempts set at = now() - interval '20 minutes' where user_id = :'NED';
set role authenticated;
select test.as_user(:'NED');
select test.ok((public.referral_accept(test.get('rcode'), 'device-ned-000000001') ->> 'ok')::boolean, 'after the pause Ned accepts Ria''s link');
select test.ok((public.referral_accept(test.get('rcode'), 'device-ned-000000001') ->> 'already')::boolean, 'asking again is fine');
select test.as_user(:'OLA');
select test.ok(test.err(public.referral_accept(test.get('rcode'), 'device-ned-000000001')) = 'device_used', 'Ola cannot accept on Ned''s phone (one referral per device)');
select test.as_user(:'RIA');
select test.ok((select (j ->> 'joined')::int = 1 and (j ->> 'waiting')::int = 1 and (j ->> 'rewarded')::int = 0 from (select public.referral_my_link('device-ria-000000001') j) x),
  'Ria sees one friend joined, waiting; no reward for signing up');
select test.ok(position(:'NED' in public.referral_my_link('device-ria-000000001')::text) = 0, 'and never who');
reset role;
select test.ok((select count(*) from public.referral_rewards) = 0, 'no reward yet');
select test.ok((select count(*) from public.referral_audit where action = 'accept_refused') >= 5, 'each refusal is in the log');
select test.ok((select bool_and(detail::text !~ '@' and detail::text !~* 'device-') from public.referral_audit), 'the log holds no emails or device ids');

\echo '--- 4. the reward comes after the qualifying step, once'
-- a pass is not the shipped step (a certificate is)
insert into public.entitlements (user_id, pass, source, source_ref) values (:'NED', 'learner', 'stripe', 'cs_test_ned_1');
select test.ok((select status from public.referrals where referred = :'NED') = 'pending', 'a pass does not count under the shipped rule');
set role authenticated;
select test.as_user(:'NED');
select test.ok(public.issue_certificate('Ned', 'england') is not null, 'Ned finishes the course');
reset role;
select test.ok((select status from public.referrals where referred = :'NED') = 'rewarded', 'his referral is rewarded');
select test.ok((select count(*) from public.referral_rewards where referrer = :'RIA' and kind = 'badge') = 1, 'Ria gets the badge reward');
set role authenticated;
select test.as_user(:'NED');
select test.ok(public.issue_certificate('Ned', 'england') is not null, 'a second certificate');
select test.ok((public.referral_mine() ->> 'status') = 'rewarded', 'Ned sees his referral was rewarded');
reset role;
select test.ok((select count(*) from public.referral_rewards where referrer = :'RIA') = 1, 'still one reward');
-- a step done before accepting does not count
set role authenticated;
select test.as_user(:'OLA');
select test.ok(public.issue_certificate('Ola', 'wales') is not null, 'Ola already has a certificate');
-- issued just before she accepts (each check runs as one transaction, so both would otherwise share one now())
reset role;
update public.certificates set issued_at = issued_at - interval '1 millisecond' where user_id = :'OLA';
set role authenticated;
select test.ok((public.referral_accept(test.get('rcode'), 'device-ola-000000001') ->> 'ok')::boolean, 'then accepts Ria''s link');
select test.ok((public.referral_mine() ->> 'status') = 'pending', 'her earlier certificate does not count');
reset role;

\echo '--- 5. one reward per household; caps per month'
insert into public.households (id, name, created_by) values ('0f400000-0000-0000-0000-000000000002', 'Ned home', :'NED');
insert into public.household_members (household_id, user_id, role) values ('0f400000-0000-0000-0000-000000000002', :'NED', 'owner'),
  ('0f400000-0000-0000-0000-000000000002', :'PIP', 'member');
set role authenticated;
select test.as_user(:'PIP');
select test.ok((public.referral_accept(test.get('rcode'), 'device-pip-000000001') ->> 'ok')::boolean, 'Pip (Ned''s household) accepts too');
select test.ok(public.issue_certificate('Pip', 'england') is not null, 'and finishes');
reset role;
select test.ok((select status = 'blocked' and block_reason = 'household_already_rewarded' from public.referrals where referred = :'PIP'), 'one reward per household: Pip''s is blocked');
set role authenticated;
select test.as_user(:'QUI'); select public.referral_accept(test.get('rcode'), 'device-qui-000000001'); select public.issue_certificate('Qui', 'england');
select test.as_user(:'SAM'); select public.referral_accept(test.get('rcode'), 'device-sam-000000001'); select public.issue_certificate('Sam', 'england');
select test.as_user(:'TEO'); select public.referral_accept(test.get('rcode'), 'device-teo-000000001'); select public.issue_certificate('Teo', 'england');
reset role;
select test.ok((select count(*) from public.referral_rewards where referrer = :'RIA' and revoked_at is null) = 3, 'three rewards this month');
select test.ok((select status from public.referrals where referred = :'TEO') = 'capped', 'the fourth is over the monthly cap: no reward');

\echo '--- 6. gifts: start, pay (Worker), code once, redeem through the redeem box'
set role authenticated;
select test.as_user(:'BUY');
select test.expect_error($$ select public.gift_create('learner', 'Call me on 07700 900123') $$, 'contact_details', 'no phone numbers in a gift message');
select test.expect_error($$ select public.gift_create('platinum') $$, 'invalid_input', 'only the two passes');
select test.expect_error($$ select public.gift_create('learner', null, current_date - 1) $$, 'invalid_input', 'not a send date in the past');
select test.put('g1', public.gift_create('household', 'Happy birthday! For the new puppy.') ->> 'id');
select test.put('g2', public.gift_create('learner', null, current_date + 10) ->> 'id');
select test.expect_error(format('select public.gift_reveal(%L)', test.get('g1')), 'not_found', 'no code before it is paid');
select test.as_user(:'GET');
reset role;
set role service_role;
select test.ok(public.gift_checkout_info(test.get('g1')::uuid, :'GET') is null, 'the Worker will not take payment for someone else''s gift');
select test.ok(public.gift_checkout_info(test.get('g1')::uuid, :'BUY') ->> 'pass' = 'household', 'only for its buyer');
select test.ok(public.gift_mark_paid(test.get('g1')::uuid, 'cs_test_gift1', 'pi_gift1', 'uk', true) = 'paid', 'the webhook marks it paid');
select test.ok(public.gift_mark_paid(test.get('g1')::uuid, 'cs_test_gift1', 'pi_gift1', 'uk', true) = 'already', 'a repeat changes nothing');
select test.ok(public.gift_mark_paid(test.get('g2')::uuid, 'cs_test_gift2', 'pi_gift2', 'uk', true) = 'paid', 'the second too');
reset role;
select test.ok((select count(*) from public.entitlements where source = 'gift') = 0, 'paying gives nobody a pass yet');
set role authenticated;
select test.as_user(:'BUY');
select test.put('c1', public.gift_reveal(test.get('g1')::uuid) ->> 'code');
select test.ok(test.get('c1') ~ '^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$', 'the buyer gets a 16-character code');
select test.expect_error(format('select public.gift_reveal(%L)', test.get('g1')), 'already_revealed', 'shown once');
select test.put('c2', public.gift_reveal(test.get('g2')::uuid) ->> 'code');
reset role;
select test.ok((select count(*) from public.gifts where code_hash = public.backer_code_hash(test.get('c1'))) = 1
               and (select bool_and(position(replace(test.get('c1'), '-', '') in g::text) = 0) from public.gifts g), 'only the hash is stored');
set role authenticated;
select test.as_user(:'BUY');
select test.ok(test.err(public.backer_redeem(test.get('c1'))) = 'own_gift', 'the buyer cannot redeem their own gift');
select test.ok((select jsonb_array_length(public.gift_mine()) = 2), 'the buyer sees both gifts');
select test.ok(position(:'GET' in public.gift_mine()::text) = 0, 'never who redeemed them');
select test.as_user(:'GET');
select test.ok(test.err(public.backer_redeem(test.get('c2'))) = 'gift_not_yet', 'not before its send date');
select test.put('r1', public.backer_redeem(test.get('c1'))::text);
select test.ok((select (test.get('r1')::jsonb ->> 'ok')::boolean and test.get('r1')::jsonb ->> 'kind' = 'gift' and test.get('r1')::jsonb ->> 'pass' = 'household'
                       and test.get('r1')::jsonb ->> 'message' like 'Happy birthday%'), 'the recipient redeems it: a Household pass, with the message');
select test.ok((public.backer_redeem(lower(replace(test.get('c1'), '-', ' '))) ->> 'already')::boolean, 'again on the same account: already yours (case and spaces do not matter)');
select test.as_user(:'UMA');
select test.ok(test.err(public.backer_redeem(test.get('c1'))) = 'code_used', 'a second account cannot use it');
reset role;
select test.ok((select count(*) from public.entitlements where source = 'gift' and user_id = :'GET' and pass = 'household' and sandbox) = 1, 'one gift pass on the recipient''s account');

\echo '--- 7. a new code replaces a lost one; refunds'
set role authenticated;
select test.as_user(:'BUY');
select test.put('g3', public.gift_create('learner', 'Enjoy') ->> 'id');
reset role;
set role service_role;
select public.gift_mark_paid(test.get('g3')::uuid, 'cs_test_gift3', 'pi_gift3', 'de', false);
reset role;
set role authenticated;
select test.as_user(:'BUY');
select test.put('c3', public.gift_reveal(test.get('g3')::uuid) ->> 'code');
select test.put('c3b', public.gift_new_code(test.get('g3')::uuid) ->> 'code');
select test.as_user(:'VAL');
select test.ok(test.err(public.backer_redeem(test.get('c3'))) = 'code_invalid', 'the old code stops working');
reset role;
set role service_role;
select test.ok(public.gift_refunded('pi_gift3', 'refund') = 'revoked', 'a refund before it is redeemed revokes the gift');
select test.ok(public.gift_refunded('pi_gift1', 'refund') = 'redeemed', 'a refund after it was redeemed only flags it');
reset role;
set role authenticated;
select test.as_user(:'VAL');
select test.ok(test.err(public.backer_redeem(test.get('c3b'))) = 'code_invalid', 'the refunded gift''s code no longer works');
reset role;
select test.ok((select message is null and status = 'refunded' from public.gifts where id = test.get('g3')::uuid), 'and its message is gone');
select test.ok((select refund_after_redeem is not null from public.gifts where id = test.get('g1')::uuid)
               and (select revoked_at is null from public.entitlements where source = 'gift' and user_id = :'GET'), 'the redeemed gift''s pass stays, flagged for an admin');
set role authenticated;
select test.as_user(:'BUY');
select test.expect_error(format('select public.gift_new_code(%L)', test.get('g3')), 'not_found', 'no new code for a refunded gift');
reset role;

\echo '--- 8. partner codes: issued by admins, limits, expiry, counts only'
insert into public.partner_orgs (id, name, type, area, verification) values (:'ORG', 'Hope Rescue', 'rescue', 'Leeds', 'verified');
insert into public.partner_members (org_id, user_id, role) values (:'ORG', :'STF', 'owner');
update public.partner_orgs set verification = 'verified' where id = :'ORG';   -- the insert trigger starts every organisation as pending
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_partner_code_issue('Hope Rescue', 'rescue', 'learner', 2, current_date + 30, '') $$, 'reason_required', 'a reason is needed');
select test.expect_error($$ select public.admin_partner_code_issue('Hope Rescue', 'rescue', 'learner', 0, current_date + 30, 'pilot partner') $$, 'invalid_input', 'a limit of at least one');
select test.expect_error($$ select public.admin_partner_code_issue('Hope Rescue', 'rescue', 'learner', 2, current_date - 1, 'pilot partner') $$, 'invalid_input', 'an expiry in the future');
select test.put('p1', public.admin_partner_code_issue('Hope Rescue adopters', 'rescue', 'learner', 2, current_date + 30, 'pilot partner', :'ORG')::text);
select test.put('p2', public.admin_partner_code_issue('Riverside vets', 'vet', 'household', 5, current_date + 30, 'vet pilot')::text);
select test.ok(test.get('p1')::jsonb ->> 'code' ~ '^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$', 'the code is shown once to the admin');
select test.as_user(:'RIA');
select test.ok((public.backer_redeem(test.get('p1')::jsonb ->> 'code') ->> 'kind') = 'partner', 'Ria redeems it in the redeem box');
select test.ok((public.backer_redeem(test.get('p1')::jsonb ->> 'code') ->> 'already')::boolean, 'once per account');
select test.as_user(:'NED');
select test.ok((public.backer_redeem(test.get('p1')::jsonb ->> 'code') ->> 'ok')::boolean, 'Ned too');
select test.as_user(:'OLA');
select test.ok(test.err(public.backer_redeem(test.get('p1')::jsonb ->> 'code')) = 'code_used_up', 'the limit of 2 is reached');
select test.as_user(:'STF');
-- 0039: partners see their codes' counts through partners2_code_counts (the portal's Cohort tab), with 1 to 4 as null
-- ("fewer than 5"); 0033's exact partner_code_counts is no longer open to signed-in people.
select test.ok((select (x -> 0 ->> 'uses') is null and (x -> 0 ->> 'max_uses')::int = 2 and jsonb_array_length(x) = 1 from (select public.partners2_code_counts(:'ORG') x) y),
  'the partner sees counts for its own codes (2 uses: "fewer than 5")');
select test.ok((select position(:'RIA' in public.partners2_code_counts(:'ORG')::text) = 0 and position(:'NED' in public.partners2_code_counts(:'ORG')::text) = 0), 'never who used them');
select test.expect_error(format('select public.partner_code_counts(%L)', :'ORG'), '42501', 'the exact counts are not open to partner staff');
select test.as_user(:'RIA');
select test.expect_error(format('select public.partners2_code_counts(%L)', :'ORG'), 'not_partner_member', 'nobody else sees them');
reset role;
set role service_role;
select test.ok(public.partner_code_lookup(test.get('p2')::jsonb ->> 'code') ->> 'pass' = 'household', 'the Worker can look up a code that works');
select test.ok(public.partner_code_lookup(test.get('p1')::jsonb ->> 'code') is null, 'but not one that is used up');
select test.ok((public.partner_code_redeem_for(test.get('p2')::jsonb ->> 'code', :'UMA') ->> 'ok')::boolean, 'and use one for a signed-in person (the website''s code box)');
reset role;
select test.ok((select count(*) from public.entitlements where source = 'partner' and source_ref like 'pcode:%') = 3, 'three partner passes, none with the code in them');
select test.ok((select bool_and(position(replace(test.get('p2')::jsonb ->> 'code', '-', '') in source_ref) = 0) from public.entitlements), 'no code in any pass record');
set role authenticated;
select test.as_user(:'ADM');
select public.admin_partner_code_revoke((test.get('p2')::jsonb ->> 'id')::uuid, 'partner ended the pilot');
select test.as_user(:'VAL');
select test.ok(test.err(public.backer_redeem(test.get('p2')::jsonb ->> 'code')) = 'code_expired', 'a revoked partner code stops working');
reset role;
update public.partner_codes set expires_at = now() - interval '1 minute' where id = (test.get('p1')::jsonb ->> 'id')::uuid;
set role service_role;
select test.ok(public.partner_code_lookup(test.get('p1')::jsonb ->> 'code') is null, 'nor does an expired one');
reset role;

\echo '--- 9. backer codes still redeem through the wrapper; the redeem box shares one rate limit'
set role authenticated;
select test.as_user(:'ADM');
select test.put('bk', public.admin_backers_import('KS test', '[{"ref":"9001","tier":"learner","email":"backer@example.test"}]', 'Kickstarter import')::text);
select test.as_user(:'WIL');
select test.ok((public.backer_redeem(test.get('bk')::jsonb -> 'created' -> 0 ->> 'code') -> 'backer' ->> 'tier') = 'learner', 'a backer code works as before');
select test.as_user(:'SAM');
select test.ok(test.err(public.backer_redeem('AAAA-AAAA-AAAA-AAA2')) = 'code_invalid', 'a wrong code (1)');
select test.ok(test.err(public.backer_redeem('AAAA-AAAA-AAAA-AAA3')) = 'code_invalid', 'two');
select test.ok(test.err(public.backer_redeem('AAAA-AAAA-AAAA-AAA4')) = 'code_invalid', 'three');
select test.ok(test.err(public.backer_redeem('AAAA-AAAA-AAAA-AAA5')) = 'code_invalid', 'four');
select test.ok(test.err(public.backer_redeem('AAAA-AAAA-AAAA-AAA6')) = 'code_invalid', 'five');
select test.ok(test.err(public.backer_redeem(test.get('c2'))) = 'too_many_attempts', 'then a gift code waits too: one limit for the whole box');
reset role;

\echo '--- 10. admins: revoke, the rule, the log'
select test.put('nedref', (select id::text from public.referrals where referred = :'NED'));
set role authenticated;
select test.as_user(:'ADM');
select test.ok((select (x -> 'referrals' ->> 'rewarded')::int = 3 and (x -> 'blocked' ->> 'household_already_rewarded')::int = 1
                       and (x -> 'refused' ->> 'self_referral')::int = 1 and (x -> 'gifts' ->> 'redeemed')::int = 1
                       and (x ->> 'refund_after_redeem')::int = 1 and jsonb_array_length(x -> 'partner_codes') = 2 from (select public.admin_referrals_overview() x) y),
  'the overview counts referrals, why some were blocked or refused, gifts and partner codes');
select test.ok(position('Happy birthday' in public.admin_referrals_overview()::text) = 0, 'no gift messages in it');
select test.expect_error(format('select public.admin_referral_revoke(%L, %L, %L)', test.get('nedref'), 'fraud check', 'yes'), 'confirm_required', 'revoking needs REVOKE typed');
select public.admin_referral_revoke(test.get('nedref')::uuid, 'fraud check', 'REVOKE');
select test.ok((select jsonb_array_length(public.admin_gifts_find(right(replace(test.get('c1'), '-', ''), 4), 'support ticket 12')) >= 1), 'find a gift by its last 4 characters');
select public.admin_gift_revoke(test.get('g1')::uuid, 'refunded after redeeming', 'REVOKE');
select public.admin_referral_link_revoke(:'RIA', 'abuse');
select test.ok((public.admin_referral_rule_set('badge', 'theory_passed', 2, 10, 14, true, 'Owner decision 2027', 'owner decided') ->> 'placeholder')::boolean = false, 'the owner sets the rule');
reset role;
select test.ok((select revoked_at is not null from public.referral_rewards where referral_id = (select id from public.referrals where referred = :'NED')), 'a revoked referral loses its reward');
select test.ok((select revoked_at is not null from public.entitlements where source = 'gift' and user_id = :'GET'), 'revoking a redeemed gift revokes its pass');
select test.ok((select count(*) from public.admin_audit where action in ('referral_revoked', 'gift_revoked', 'referral_link_revoked', 'referral_rule_set', 'partner_code_issued', 'partner_code_revoked')) = 7,
  'every admin action is in the audit log');
set role authenticated;
select test.as_user(:'RIA');
select test.ok((select j ->> 'code' is null and (j ->> 'revoked')::boolean from (select public.referral_my_link('device-ria-000000001') j) x), 'Ria''s revoked link is gone and she cannot make another');
select test.as_user(:'UMA');
select test.ok(test.err(public.referral_accept(test.get('rcode'), 'device-uma-000000001')) = 'code_invalid', 'the revoked link no longer works');
reset role;
select test.expect_error($$ update public.referral_audit set action = 'changed' $$, 'audit_append_only', 'the log cannot be changed');
select test.expect_error($$ delete from public.referral_audit $$, 'audit_append_only', 'or emptied');

\echo '--- 11. download my data; account deletion; retention'
set role authenticated;
select test.as_user(:'BUY');
create temporary table mine as select public.export_my_data() as j;
reset role;
select test.ok((select jsonb_array_length(j -> 'referrals' -> 'gifts_bought') = 3 from mine), 'the buyer''s download has their gifts');
select test.ok((select position(:'GET' in j::text) = 0 and position('get@example' in j::text) = 0 from mine), 'and nothing about who redeemed them');
set role authenticated;
select test.as_user(:'RIA');
create temporary table ria as select public.export_my_data() as j;
reset role;
select test.ok((select (j -> 'referrals' -> 'people_you_referred' ->> 'joined')::int = 6 and jsonb_array_length(j -> 'referrals' -> 'rewards') = 3 from ria), 'the referrer''s download has counts and rewards');
select test.ok((select position(:'NED' in j::text) = 0 and position(:'PIP' in j::text) = 0 from ria), 'not who she referred');
delete from auth.users where id = :'BUY';
select test.ok((select count(*) from public.gifts where buyer is null) = 3, 'a deleted buyer''s gifts stay as a record of the sale');
select test.ok((select message is null from public.gifts where id = test.get('g2')::uuid), 'an unredeemed gift''s message goes with the buyer');
update public.gifts set redeemed_at = now() - interval '40 days' where id = test.get('g1')::uuid;
update public.referral_attempts set at = now() - interval '40 days';
set role service_role;
select test.ok((select (x ->> 'attempts')::int >= 1 from (select public.purge_referral_data() x) y), 'the clean-up deletes old tries');
reset role;
select test.ok((select count(*) from public.gifts where message is not null) = 0, 'and old messages');
select test.ok((select count(*) from public.referral_audit) > 0, 'recent log lines stay');

\echo 'All referrals checks passed.'
