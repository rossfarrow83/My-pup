-- Checks the row-level security and rules of 0007_insurer.sql on a local PostgreSQL.
-- Run with supabase/tests/run.sh (fresh database: shim, every migration, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set A 'f1000000-0000-0000-0000-000000000001'
\set B 'f1000000-0000-0000-0000-000000000002'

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
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'A', 'ada@example.com'), (:'B', 'ben@example.com');

\echo '--- ships empty; only an admin adds insurers'
select test.ok((select count(*) from public.partners_insurers) = 0, 'no insurer partner ships with the app');
set role anon;
select test.expect_error($$ select * from public.partners_insurers $$, '42501', 'the public key cannot read insurers');
select test.expect_error($$ select * from public.insurer_leads $$, '42501', 'or leads');
select test.expect_error($$ select * from public.insurer_consents $$, '42501', 'or consents');
select test.expect_error($$ select * from public.insurer_referrals $$, '42501', 'or referrals');
reset role;
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ insert into public.partners_insurers (id, name) values ('mine', 'My insurer') $$, '42501', 'a signed-in person cannot add an insurer');
select test.expect_error(format('insert into public.insurer_consents (insurer_id, email_hash, granted, wording, version, fields) values (%L, %L, true, %L, %L, %L)',
  'x', repeat('a', 64), 'I agree', '1', '{email}'), '42501', 'or record a consent themselves');
reset role;
set role service_role;
select test.expect_error($$ insert into public.partners_insurers (id, name) values ('example-pet', 'Example Pet Insurance') $$, '42501', 'the Worker cannot add insurers either (dashboard only)');
reset role;

-- An admin adds a test insurer in the dashboard.
insert into public.partners_insurers (id, name, active, delivery, endpoint, fee_terms)
  values ('example-pet', 'Example Pet Insurance', true, 'api', 'https://api.example-insurer.test/leads', 'Test only');
select test.expect_error($$ insert into public.partners_insurers (id, name, active, delivery) values ('no-endpoint', 'No endpoint', true, 'api') $$, '23514', 'an active API insurer needs an endpoint');
select test.expect_error($$ update public.partners_insurers set certificate_confirmed_at = current_date $$, '23514', 'a certificate claim needs the insurer''s exact confirmed wording, and the date it was confirmed');

\echo '--- the Worker records consent first, then the lead'
set role service_role;
insert into public.insurer_consents (id, insurer_id, user_id, email_hash, granted, wording, version, fields)
  values ('c1000000-0000-0000-0000-000000000001', 'example-pet', :'A', repeat('b', 64), true,
          'I agree to Trial Run sharing my first name, email, puppy''s age, breed and postcode district with Example Pet Insurance.', '2026-12',
          '{first_name,email,puppy_age,breed,postcode_district}');
select test.expect_error($$ insert into public.insurer_consents (insurer_id, email_hash, granted, wording, version, fields) values ('example-pet', repeat('b', 64), true, 'x', '1', '{phone}') $$, '23514', 'only the five named fields can ever be listed');
insert into public.insurer_leads (id, insurer_id, user_id, consent_id, request_id, first_name, email, puppy_age_weeks, breed, postcode_district, withdraw_token_hash)
  values ('d1000000-0000-0000-0000-000000000001', 'example-pet', :'A', 'c1000000-0000-0000-0000-000000000001', 'req-00000001', 'Ada', 'ada@example.com', 10, 'Labrador Retriever', 'EH6', repeat('c', 64));
select test.expect_error($$ insert into public.insurer_leads (insurer_id, consent_id, request_id, first_name, email, postcode_district, withdraw_token_hash)
  values ('example-pet', 'c1000000-0000-0000-0000-000000000001', 'req-00000002', 'Ada', 'ada@example.com', 'EH6 4AB', repeat('c', 64)) $$, '23514', 'a full postcode is refused: the district only');
select test.expect_error($$ insert into public.insurer_leads (insurer_id, consent_id, request_id, first_name, email, withdraw_token_hash)
  values ('example-pet', 'c1000000-0000-0000-0000-000000000099', 'req-00000003', 'Ada', 'ada@example.com', repeat('c', 64)) $$, '23503', 'no lead without a consent record');
select test.expect_error($$ insert into public.insurer_leads (insurer_id, consent_id, request_id, first_name, email, withdraw_token_hash)
  values ('example-pet', 'c1000000-0000-0000-0000-000000000001', 'req-00000001', 'Ada', 'ada@example.com', repeat('c', 64)) $$, '23505', 'the same request makes one lead');
update public.insurer_leads set status = 'forwarded', forwarded_at = now() where id = 'd1000000-0000-0000-0000-000000000001';
insert into public.insurer_referrals (lead_id, insurer_id, forwarded_at) values ('d1000000-0000-0000-0000-000000000001', 'example-pet', now());
select test.expect_error($$ update public.insurer_consents set granted = false $$, '42501', 'the Worker cannot change a consent record');
select test.expect_error($$ delete from public.insurer_consents $$, '42501', 'or delete one');
reset role;

\echo '--- people see their own consents and leads'
set role authenticated;
select test.as_user(:'A');
select test.ok((select count(*) from public.insurer_consents) = 1, 'Ada sees her consent, with its wording');
select test.ok((select status from public.insurer_leads) = 'forwarded', 'and that her details were passed on');
select test.expect_error($$ select email from public.insurer_leads $$, '42501', 'the app does not read the details back');
select test.expect_error($$ select email_hash from public.insurer_consents $$, '42501', 'or the address hash');
select test.expect_error($$ update public.insurer_leads set status = 'pending' $$, '42501', 'and cannot change a lead');
select test.as_user(:'B');
select test.ok((select count(*) from public.insurer_consents) = 0 and (select count(*) from public.insurer_leads) = 0, 'Ben sees none of it');
reset role;

\echo '--- subject access export'
select test.ok((public.insurer_export_for(:'A')->'consents'->0->>'wording') is not null
  and jsonb_array_length(public.insurer_export_for(:'A')->'details_shared') = 1, 'an export holds her consent wording and the details shared');
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.insurer_export_for(auth.uid()) $$, '42501', 'the app cannot call the export itself');
reset role;

\echo '--- withdrawal, retention and erasure'
set role service_role;
insert into public.insurer_consents (insurer_id, user_id, email_hash, lead_id, granted, wording, version, fields)
  values ('example-pet', :'A', repeat('b', 64), 'd1000000-0000-0000-0000-000000000001', false, 'I withdraw my consent.', '2026-12', '{first_name,email,puppy_age,breed,postcode_district}');
update public.insurer_referrals set withdrawn_at = now();
delete from public.insurer_leads where id = 'd1000000-0000-0000-0000-000000000001';
select test.ok((select count(*) from public.insurer_consents) = 2, 'withdrawing adds a record; the original consent stays as evidence');
select test.ok((select count(*) from public.insurer_leads) = 0, 'our copy of the details is deleted');
select test.ok((select withdrawn_at is not null from public.insurer_referrals), 'the referral (no personal data) stays for fee reconciliation');
insert into public.insurer_leads (insurer_id, user_id, consent_id, request_id, first_name, email, withdraw_token_hash, status, forwarded_at)
  values ('example-pet', :'B', 'c1000000-0000-0000-0000-000000000001', 'req-00000009', 'Ben', 'ben@example.com', repeat('d', 64), 'forwarded', now() - interval '31 days');
select test.ok(public.purge_old_insurer_leads() = 1, 'details are deleted 30 days after the insurer has them');
reset role;
delete from auth.users where id = :'A';
select test.ok((select count(*) from public.insurer_consents where user_id is null) = 2, 'deleting an account keeps the consent record without the account link');

select 'All insurer RLS checks passed.' as result;
