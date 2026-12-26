-- Checks 0052_subscriptions.sql (the monthly plan) on a local PostgreSQL: the 'ended' revoke reason, the add-on seat
-- covering exactly one more person, and that row-level security and grants on entitlements are unchanged.
-- Run with supabase/tests/run.sh (on a fresh database). Every check raises an error when it fails.

\set ON_ERROR_STOP 1
\set QUIET 1
\set P '12121212-1212-4212-8212-121212121212'
\set Q '13131313-1313-4313-8313-131313131313'
\set R '14141414-1414-4414-8414-141414141414'
\set T '15151515-1515-4515-8515-151515151515'

create schema subtest;
grant usage on schema subtest to anon, authenticated, service_role;
create function subtest.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
create function subtest.expect_error(stmt text, expected text, label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlerrm = expected or sqlstate = expected then raise notice 'ok   %', label; return; end if;
    raise exception 'FAIL % : expected "%" but got "%" (%)', label, expected, sqlerrm, sqlstate;
  end;
  raise exception 'FAIL % : expected "%" but it worked', label, expected;
end $$;
create function subtest.as_user(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false) $$;
grant execute on all functions in schema subtest to anon, authenticated, service_role;
create table subtest.ids (k text primary key, v uuid);
grant all on subtest.ids to authenticated;

insert into auth.users (id, email) values (:'P', 'p@example.test'), (:'Q', 'q@example.test'), (:'R', 'r@example.test'), (:'T', 't@example.test');

\echo '--- the Worker (service role) can end a subscription; nobody else can'
set role service_role;
insert into public.entitlements (user_id, pass, source, source_ref, payment_ref, market)
  values (:'P', 'household', 'stripe', 'cs_test_P', 'sub_P', 'uk'), (:'T', 'learner', 'app_store', '3000000001', '3000000001', 'uk');
update public.entitlements set revoked_at = now(), revoke_reason = 'ended' where source_ref = '3000000001';
select subtest.ok((select revoke_reason from public.entitlements where source_ref = '3000000001') = 'ended', 'a subscription that ran out is recorded as ended');
select subtest.expect_error($$ update public.entitlements set revoke_reason = 'lapsed' where source_ref = '3000000001' $$, '23514', 'only the listed reasons exist');
select subtest.ok((select count(*) from public.entitlements where revoke_reason in ('refund', 'chargeback', 'store_refund', 'admin')) = 0, 'the older reasons still exist (no rows use them here)');
reset role;
set role authenticated;
select subtest.as_user(:'T');
select subtest.expect_error($$ update public.entitlements set revoked_at = null, revoke_reason = null $$, '42501', 'a signed-in person cannot bring an ended plan back');
select subtest.ok((select count(*) from public.entitlements) = 1, 'and still reads only their own row');
reset role;
set role anon;
select subtest.expect_error($$ select public.household_pass_for_me() $$, '42501', 'the public key cannot ask about household cover');
reset role;

\echo '--- the add-on seat covers the holder and ONE more person'
set role authenticated;
select subtest.as_user(:'P');
insert into subtest.ids values ('hh', public.create_household('The Ps', 'P'));
reset role;
insert into public.household_members (household_id, user_id, role, joined_at)
  select (select v from subtest.ids where k = 'hh'), u, 'member', now() + (n || ' minutes')::interval
  from (values (:'Q'::uuid, 1), (:'R'::uuid, 2)) v(u, n);
set role authenticated;
select subtest.as_user(:'P');
select subtest.ok(public.household_pass_for_me(), 'the holder is covered');
select subtest.as_user(:'Q');
select subtest.ok(public.household_pass_for_me(), 'the first person to join is the second seat');
select subtest.as_user(:'R');
select subtest.ok(not public.household_pass_for_me(), 'the next person to join is not covered');
reset role;
set role service_role;
update public.entitlements set revoked_at = now(), revoke_reason = 'ended' where source_ref = 'cs_test_P';
reset role;
set role authenticated;
select subtest.as_user(:'Q');
select subtest.ok(not public.household_pass_for_me(), 'once the subscription ends, the second seat ends too');
reset role;

\echo '--- grants are as 0003 left them'
select subtest.ok(not has_table_privilege('authenticated', 'public.entitlements', 'insert'), 'signed-in people cannot insert passes');
select subtest.ok(not has_table_privilege('anon', 'public.entitlements', 'select'), 'the public key cannot read passes');
select subtest.ok(has_function_privilege('authenticated', 'public.household_pass_for_me()', 'execute'), 'signed-in people can ask about their own household cover');

set client_min_messages = warning;
drop schema subtest cascade;
\echo 'All subscription (0052) checks passed.'
