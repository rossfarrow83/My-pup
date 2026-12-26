-- Checks the row-level security and the household pass rule of 0003_entitlements.sql (as changed by
-- 0052_subscriptions.sql: the add-on seat covers ONE more person) on a local PostgreSQL.
-- Run with supabase/tests/run.sh, after rls_check.sql (it reuses the test.* helpers that file creates).
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set F '66666666-6666-6666-6666-666666666666'
\set G '77777777-7777-7777-7777-777777777777'
\set H '88888888-8888-8888-8888-888888888888'
\set I '99999999-9999-9999-9999-999999999999'
\set J 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
\set K 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

grant usage on schema test to service_role;
grant execute on all functions in schema test to service_role;
insert into auth.users (id, email) values (:'F', 'f@example.com'), (:'G', 'g@example.com'), (:'H', 'h@example.com'),
  (:'I', 'i@example.com'), (:'J', 'j@example.com'), (:'K', 'k@example.com');

\echo '--- only the server (service role) writes passes'
set role service_role;
insert into public.entitlements (user_id, pass, source, source_ref, payment_ref, market)
  values (:'F', 'learner', 'stripe', 'cs_test_F', 'pi_F', 'uk'), (:'G', 'household', 'app_store', '2000000123', null, 'uk');
insert into public.payment_events (id, source, type) values ('evt_1', 'stripe', 'checkout.session.completed');
select test.expect_error($$ insert into public.payment_events (id, source, type) values ('evt_1', 'stripe', 'checkout.session.completed') $$, '23505', 'a webhook event id can only be recorded once');
select test.expect_error($$ insert into public.entitlements (user_id, pass, source, source_ref) values (null, 'learner', 'stripe', 'cs_test_F') $$, '23505', 'one row per Checkout session or store transaction');
select test.expect_error($$ insert into public.entitlements (pass, source, source_ref) values ('lifetime', 'stripe', 'cs_x') $$, '23514', 'only learner and household passes exist');
reset role;

set role authenticated;
select test.as_user(:'F');
select test.ok((select count(*) from public.entitlements) = 1, 'F sees only their own pass');
select test.ok((select pass from public.entitlements) = 'learner', 'and it is the learner pass');
select test.expect_error(format('insert into public.entitlements (user_id, pass, source, source_ref) values (%L, %L, %L, %L)', :'F', 'household', 'admin', 'free'), '42501', 'a signed-in person cannot grant themselves a pass');
select test.expect_error($$ update public.entitlements set revoked_at = null $$, '42501', 'or change one');
select test.expect_error($$ delete from public.entitlements $$, '42501', 'or delete one');
select test.expect_error($$ select * from public.payment_events $$, '42501', 'webhook records are not readable');
select test.as_user(:'H');
select test.ok((select count(*) from public.entitlements) = 0, 'someone without a pass sees no rows at all');
reset role;
set role anon;
select test.expect_error($$ select * from public.entitlements $$, '42501', 'the public (anon) key cannot read passes');
select test.expect_error($$ select public.household_pass_for_me() $$, '42501', 'or ask about household passes');
reset role;

\echo '--- the plan with the add-on seat covers the holder and one more person (0052)'
-- G holds a household pass and owns a household; H, I, J and K join in that order.
set role authenticated;
select test.as_user(:'G');
insert into test.ids values ('hh', public.create_household('The Gs', 'G'));
reset role;
insert into public.household_members (household_id, user_id, role, joined_at)
  select (select v from test.ids where k = 'hh'), u, 'member', now() + (n || ' minutes')::interval
  from (values (:'H'::uuid, 1), (:'I'::uuid, 2), (:'J'::uuid, 3), (:'K'::uuid, 4)) v(u, n);
set role authenticated;
select test.as_user(:'G');
select test.ok(public.household_pass_for_me(), 'the holder is covered');
select test.as_user(:'H');
select test.ok(public.household_pass_for_me(), 'the first member to join is covered');
select test.ok((select count(*) from public.entitlements) = 0, 'and still cannot read the holder''s row');
select test.as_user(:'I');
select test.ok(not public.household_pass_for_me(), 'the second member to join is not (two people in all, since 0052)');
select test.as_user(:'J');
select test.ok(not public.household_pass_for_me(), 'nor the third');
select test.as_user(:'K');
select test.ok(not public.household_pass_for_me(), 'nor the fourth');
select test.as_user(:'F');
select test.ok(not public.household_pass_for_me(), 'someone outside the household is not');
select test.as_user('');
select test.ok(not public.household_pass_for_me(), 'signed out: not covered');
reset role;

\echo '--- refunds and deleted accounts'
set role service_role;
update public.entitlements set revoked_at = now(), revoke_reason = 'store_refund' where source = 'app_store' and source_ref = '2000000123';
reset role;
set role authenticated;
select test.as_user(:'H');
select test.ok(not public.household_pass_for_me(), 'a refunded household pass covers nobody');
reset role;
set role authenticated;
select test.as_user(:'F');
select public.delete_my_account();
reset role;
select test.ok((select user_id from public.entitlements where source_ref = 'cs_test_F') is null, 'deleting an account keeps the sale but not who made it');

\echo 'All entitlement RLS checks passed.'
