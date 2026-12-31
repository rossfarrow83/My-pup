-- Checks 0056_withdrawal.sql (the EU withdrawal function) on a local PostgreSQL: row-level security and grants on
-- withdrawal_requests (nobody but the payments Worker, and only through its two functions), recording a statement once
-- per request id with its acknowledgement queued, settling once, the input checks, the acknowledgement as a service
-- email read from the row at sending time (suppression respected, no preference row made), the older email categories
-- unchanged, and the retention inventory row.
-- Run with supabase/tests/run.sh (on a fresh database). Every check raises an error when it fails.

\set ON_ERROR_STOP 1
\set QUIET 1
\set U '16161616-1616-4616-8616-161616161616'

create schema wdtest;
grant usage on schema wdtest to anon, authenticated, service_role;
create function wdtest.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
create function wdtest.expect_error(stmt text, expected text, label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlerrm = expected or sqlstate = expected then raise notice 'ok   %', label; return; end if;
    raise exception 'FAIL % : expected "%" but got "%" (%)', label, expected, sqlerrm, sqlstate;
  end;
  raise exception 'FAIL % : expected "%" but it worked', label, expected;
end $$;
create function wdtest.as_user(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false) $$;
grant execute on all functions in schema wdtest to anon, authenticated, service_role;
create table wdtest.ids (k text primary key, v jsonb);
grant all on wdtest.ids to service_role;

insert into auth.users (id, email) values (:'U', 'u@example.test');

\echo '--- the table is closed: row-level security on, no policies, no grants for the public key or a sign-in'
select wdtest.ok((select relrowsecurity from pg_class where oid = 'public.withdrawal_requests'::regclass), 'row-level security is on');
select wdtest.ok(not exists (select 1 from pg_policies where tablename = 'withdrawal_requests'), 'and there are no policies');
select wdtest.ok(not has_table_privilege('anon', 'public.withdrawal_requests', 'select') and not has_table_privilege('anon', 'public.withdrawal_requests', 'insert'),
  'the public key can neither read nor add statements');
select wdtest.ok(not has_table_privilege('authenticated', 'public.withdrawal_requests', 'select') and not has_table_privilege('authenticated', 'public.withdrawal_requests', 'insert')
  and not has_table_privilege('authenticated', 'public.withdrawal_requests', 'update') and not has_table_privilege('authenticated', 'public.withdrawal_requests', 'delete'),
  'a signed-in person can neither read, add, change nor delete statements');
select wdtest.ok(not has_table_privilege('service_role', 'public.withdrawal_requests', 'insert') and not has_table_privilege('service_role', 'public.withdrawal_requests', 'delete')
  and has_table_privilege('service_role', 'public.withdrawal_requests', 'select'), 'the Worker reads rows, but writes only through its two functions');
select wdtest.ok(has_column_privilege('service_role', 'public.withdrawal_requests', 'handled_at', 'update') and has_column_privilege('service_role', 'public.withdrawal_requests', 'handled_note', 'update')
  and not has_column_privilege('service_role', 'public.withdrawal_requests', 'outcome', 'update') and not has_column_privilege('service_role', 'public.withdrawal_requests', 'received_at', 'update'),
  'staff may mark a row handled; nobody can change what was received or what happened');
set role anon;
select wdtest.expect_error($$ select public.withdrawal_record('req-anon-0001', 'Ann', 'a@example.test', 'learner') $$, '42501', 'the public key cannot record a statement');
reset role;
set role authenticated;
select wdtest.as_user(:'U');
select wdtest.expect_error($$ select public.withdrawal_record('req-user-0001', 'Ann', 'a@example.test', 'learner') $$, '42501', 'nor can a signed-in person (only the Worker records)');
select wdtest.expect_error($$ select public.withdrawal_settle(gen_random_uuid(), 'cancelled') $$, '42501', 'or settle one');
select wdtest.expect_error($$ select * from public.withdrawal_requests $$, '42501', 'or read the table');
select wdtest.expect_error($$ select * from public.email_claim_due(5) $$, '42501', 'or claim emails');
reset role;

\echo '--- the Worker records a statement once per request id, with its acknowledgement queued'
set role service_role;
insert into wdtest.ids values ('a', public.withdrawal_record('req-aaaa-0001', ' Siân O''Neill-Jones ', 'Sian@Example.test', 'household', 'cy', true, 'cs_test_abcdefghij12'));
select wdtest.ok((select (v ->> 'duplicate')::boolean = false and v ->> 'outcome' = 'received' and v ->> 'refund' = 'none' and (v ->> 'received_at') is not null from wdtest.ids where k = 'a'),
  'a new statement: received, with the time, nothing done yet');
insert into wdtest.ids values ('a2', public.withdrawal_record('req-aaaa-0001', 'Someone Else', 'other@example.test', 'learner'));
select wdtest.ok((select (b.v ->> 'duplicate')::boolean and b.v ->> 'id' = a.v ->> 'id' from wdtest.ids a, wdtest.ids b where a.k = 'a' and b.k = 'a2'),
  'the same request id again (a double tap, a retry) gives the same row');
select wdtest.ok((select count(*) from public.withdrawal_requests) = 1, 'and adds nothing');
select wdtest.ok((select name = 'Siân O''Neill-Jones' and email = 'sian@example.test' and pass = 'household' and locale = 'cy' and signed_in and from_device
  and checkout_session = 'cs_test_abcdefghij12' and outcome = 'received' and settled_at is null from public.withdrawal_requests), 'what the person gave is kept (trimmed, the address in lower case)');
select wdtest.expect_error($$ insert into public.withdrawal_requests (request_id, name, email, pass) values ('req-direct-01', 'A', 'a@example.test', 'learner') $$, '42501',
  'the Worker cannot insert rows directly');
select wdtest.expect_error($$ delete from public.withdrawal_requests $$, '42501', 'or delete them');
select wdtest.expect_error($$ update public.withdrawal_requests set outcome = 'cancelled' $$, '42501', 'or change what happened, except through withdrawal_settle');
update public.withdrawal_requests set handled_note = 'checked in Stripe', handled_at = now();
select wdtest.ok((select handled_note = 'checked in Stripe' from public.withdrawal_requests), 'staff can mark a row handled');
reset role;
select wdtest.ok((select count(*) from public.scheduled_sends s, wdtest.ids i where i.k = 'a' and s.template = 'withdrawal_ack' and s.ref = i.v ->> 'id'
  and s.locale = 'cy' and s.status = 'pending' and s.due_at > now() and s.user_id is null and s.to_email is null) = 1,
  'one acknowledgement queued, in the person''s language, a minute later, with no address stored in the outbox');

\echo '--- what the database refuses'
set role service_role;
select wdtest.expect_error($$ select public.withdrawal_record('req-bad-0001', '<a href=x>', 'a@example.test', 'learner') $$, '23514', 'a name with markup');
select wdtest.expect_error($$ select public.withdrawal_record('req-bad-0002', 'Visit example.test/win', 'a@example.test', 'learner') $$, '23514', 'a name with a link in it');
select wdtest.expect_error($$ select public.withdrawal_record('req-bad-0003', '   ', 'a@example.test', 'learner') $$, '23514', 'an empty name');
select wdtest.expect_error($$ select public.withdrawal_record('req-bad-0004', 'Ann', 'not an address', 'learner') $$, '23514', 'an address that is not one');
select wdtest.expect_error($$ select public.withdrawal_record('req-bad-0005', 'Ann', 'a@example.test', 'lifetime') $$, '23514', 'a plan that does not exist');
select wdtest.expect_error($$ select public.withdrawal_record('bad id', 'Ann', 'a@example.test', 'learner') $$, '23514', 'a request id of the wrong shape');
select wdtest.expect_error($$ select public.withdrawal_record('req-bad-0006', 'Ann', 'a@example.test', 'learner', 'en', false, 'cs_nope') $$, '23514', 'a Checkout session id of the wrong shape');
insert into wdtest.ids values ('b', public.withdrawal_record('req-bbbb-0002', 'Bo', 'bo@example.test', 'learner', 'xx_bad'));
select wdtest.ok((select locale = 'en' and not signed_in and not from_device from public.withdrawal_requests w join wdtest.ids i on i.k = 'b' and w.id = (i.v ->> 'id')::uuid),
  'an unknown language falls back to English; signed out, nothing named from a device');

\echo '--- settling: once only'
select wdtest.ok(public.withdrawal_settle((select (v ->> 'id')::uuid from wdtest.ids where k = 'a'), 'cancelled', 'sub_1234567890', true, true, 'eu:2026-12-sub-draft', 'review', null, true),
  'the Worker records what it did');
select wdtest.ok(not public.withdrawal_settle((select (v ->> 'id')::uuid from wdtest.ids where k = 'a'), 'not_found'), 'a second settle changes nothing');
select wdtest.ok((select outcome = 'cancelled' and subscription = 'sub_1234567890' and within_period and waiver_recorded and consent_version = 'eu:2026-12-sub-draft'
  and refund = 'review' and sandbox and settled_at is not null from public.withdrawal_requests w join wdtest.ids i on i.k = 'a' and w.id = (i.v ->> 'id')::uuid), 'and it is kept as first settled');
select wdtest.expect_error($$ select public.withdrawal_settle((select (v ->> 'id')::uuid from wdtest.ids where k = 'b'), 'refunded_everything') $$, '23514', 'an outcome that does not exist');
select wdtest.expect_error($$ select public.withdrawal_settle((select (v ->> 'id')::uuid from wdtest.ids where k = 'b'), 'cancelled', 'not-a-sub') $$, '23514', 'a subscription id of the wrong shape');
reset role;

\echo '--- the acknowledgement: a service email, its details read from the row when it is sent'
select wdtest.ok(public.email_category('withdrawal_ack') = 'service', 'withdrawal_ack is a service email');
select wdtest.ok(public.email_category('welcome') = 'service' and public.email_category('reengage') = 'marketing' and public.email_category('partner_bulk_invite') = 'service'
  and public.email_category('backer_code') = 'service' and public.email_category('nonsense') is null, 'the other emails keep their categories');
update public.scheduled_sends set due_at = now() - interval '1 second' where template = 'withdrawal_ack';
insert into public.email_suppression (email_hash, reason) values (public.email_hash('bo@example.test'), 'manual');
set role service_role;
create temporary table wd_claimed as select * from public.email_claim_due(10);
reset role;
select wdtest.ok((select count(*) from wd_claimed) = 2, 'both acknowledgements are claimed');
select wdtest.ok((select c.email = 'sian@example.test' and c.category = 'service' and c.locale = 'cy' and c.first_name = 'Siân' and not c.suppressed and c.pref_id is null
  and c.vars ->> 'fullName' = 'Siân O''Neill-Jones' and c.vars ->> 'plan' = 'household' and c.vars ->> 'outcome' = 'cancelled' and c.vars ->> 'refund' = 'review'
  and c.vars ->> 'receivedAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$' and c.vars ->> 'reference' ~ '^W-[0-9A-F]{8}$'
  from wd_claimed c join wdtest.ids i on i.k = 'a' and c.ref = i.v ->> 'id'), 'the address, name, plan, time (UTC), reference and what happened come from the row');
select wdtest.ok((select c.suppressed and c.vars ->> 'outcome' = 'received' from wd_claimed c join wdtest.ids i on i.k = 'b' and c.ref = i.v ->> 'id'),
  'a suppressed address is marked suppressed (the email Worker then does not send), and an unsettled row says received');
select wdtest.ok(not exists (select 1 from public.email_preferences p where p.email_hash in (public.email_hash('sian@example.test'), public.email_hash('bo@example.test'))),
  'no preference row is made for these addresses');
insert into public.scheduled_sends (template, ref, dedupe_key) values ('withdrawal_ack', '00000000-0000-4000-8000-000000000000', 'withdrawal_ack:gone'),
  ('withdrawal_ack', 'not-a-uuid', 'withdrawal_ack:bad');
set role service_role;
create temporary table wd_claimed2 as select * from public.email_claim_due(10);
reset role;
select wdtest.ok((select count(*) = 2 and bool_and(email is null and ref is null and vars = '{}'::jsonb) from wd_claimed2), 'an acknowledgement with no statement behind it has no address (nothing is sent)');

\echo '--- retention and grants'
select wdtest.ok((select rule = 'unset' and items = '{}' from public.retention_inventory where tbl = 'public.withdrawal_requests'), 'in the retention inventory: kept, no period set yet (P175)');
select wdtest.ok(not has_function_privilege('anon', 'public.email_claim_due(integer)', 'execute') and not has_function_privilege('authenticated', 'public.email_claim_due(integer)', 'execute')
  and has_function_privilege('service_role', 'public.email_claim_due(integer)', 'execute'), 'only the email Worker claims emails, as before');
select wdtest.ok(has_function_privilege('authenticated', 'public.email_category(text)', 'execute') and has_function_privilege('anon', 'public.email_category(text)', 'execute'),
  'email_category is still usable in the outbox''s table check');
select wdtest.ok(not has_function_privilege('anon', 'public.withdrawal_settle(uuid, text, text, boolean, boolean, text, text, text, boolean)', 'execute')
  and has_function_privilege('service_role', 'public.withdrawal_record(text, text, text, text, text, boolean, text)', 'execute'), 'the two calls are the Worker''s only');
