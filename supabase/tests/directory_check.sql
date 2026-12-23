-- Checks 0026_directory.sql on a local PostgreSQL: the verified provider directory.
--   1. the tables are closed to the API (anon and signed-in people read nothing, change nothing);
--   2. anyone can apply through directory_apply(): every field is checked, postcode districts only, breeders and puppy
--      or kitten sellers refused, rate limits, one open application per business; an application is always "pending"
--      (never approved by itself) and nothing about it is listed;
--   3. role checks: someone who is not staff gets nothing; moderators see the queue, tick evidence, add notes and move
--      an application to "in review", but cannot approve, reject, suspend, label, export, remove or edit the bodies;
--      admins can, every action needs a reason and is in the audit log;
--   4. approval needs every required check, and for trainers and behaviourists a body on the accepted list (which
--      starts empty); approved listings show public fields only, by postcode area or all, ordered by name (never by
--      payment); suspended, lapsed (past the re-verification date) and removed listings are not shown;
--   5. removal needs the reference typed; the audit log keeps the reference and nothing else about the business;
--   6. download my data includes applications with the account's email; deleting the account deletes the ones that
--      were never listed and keeps an approved listing.
-- Test businesses and numbers are obviously fake. Run with supabase/tests/run.sh. Every check raises an error when it fails.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\set ADM '0e000000-0000-0000-0000-0000000000d1'
\set MOD '0e000000-0000-0000-0000-0000000000d2'
\set A   '0f000000-0000-0000-0000-0000000000d1'
\set P   '0f000000-0000-0000-0000-0000000000d2'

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
-- An application, with fields replaced by those in extra.
create function test.app(t text, extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'type', t, 'business_name', 'Example ' || t || ' Ltd (test)', 'description', 'A test business that does not exist.',
    'website', 'https://example.org/' || t, 'public_phone', '01632 960000', 'public_email', t || '@example.org', 'town', 'Testtown', 'nation', 'sco',
    'areas', jsonb_build_array('EH6', 'eh7'), 'contact_name', 'Test Person', 'contact_email', t || '-contact@example.org', 'contact_phone', null,
    'evidence', case t
      when 'vet' then jsonb_build_object('rcvs_kind', 'practice', 'rcvs_number', 'TEST-0000')
      when 'trainer' then jsonb_build_object('body_name', 'Example Trainers Association (test)', 'membership_number', 'TEST-123', 'insurer', 'Example Insurance (test)')
      when 'behaviourist' then jsonb_build_object('body_name', 'Example Trainers Association (test)', 'membership_number', 'TEST-124', 'insurer', 'Example Insurance (test)')
      when 'groomer' then jsonb_build_object('licence_needed', false, 'insurer', 'Example Insurance (test)')
      when 'walker' then jsonb_build_object('licence_needed', false, 'insurer', 'Example Insurance (test)')
      when 'boarding' then jsonb_build_object('licence_council', 'Example Council (test)', 'licence_number', 'TEST-LIC-1', 'licence_expiry', to_char(current_date + 200, 'YYYY-MM-DD'), 'insurer', 'Example Insurance (test)')
      else jsonb_build_object('charity_number', 'TEST000', 'regulator', 'oscr') end,
    'declarations', jsonb_build_object('accurate', true, 'not_breeder', true, 'terms', true, 'notice', true, 'methods', true, 'insurance', true),
    'consent_wording', 'Test consent wording: we keep these details to check and list the business.', 'terms_version', 'draft-test') || extra $$;
create function test.ids(j jsonb) returns text[] language sql as $$ select coalesce(array_agg(e ->> 'ref' order by o), '{}') from jsonb_array_elements(j) with ordinality as x(e, o) $$;
create function test.id_of(ref text) returns uuid language sql security definer as $$ select id from public.directory_applications where reference = ref $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- Ada (admin), Mo (moderator), Alice uses the app, Pat runs a (fake) walking business and has an app account.
insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'),
  (:'A', 'alice@example.org'), (:'P', 'walker-contact@example.org');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');

\echo '--- 1. the tables are closed to the API'
set role anon;
select test.expect_error('select * from public.directory_applications', '42501', 'anon cannot read applications');
select test.expect_error('select * from public.directory_bodies', '42501', 'anon cannot read the bodies table');
select test.expect_error($$ insert into public.directory_applications (type, business_name, town, nation, areas, contact_name, contact_email, consent_wording, terms_version, status)
  values ('vet', 'X', 'Y', 'sco', '{EH6}', 'Z', 'z@example.org', repeat('x', 30), 'v', 'approved') $$, '42501', 'anon cannot insert an approved listing directly');
select test.expect_error('select public.admin_directory_queue()', '42501', 'anon cannot run the staff functions');
select test.expect_error('select public.directory_expire()', '42501', 'or the expiry');
reset role;
set role authenticated;
select test.as_user(:'A');
select test.expect_error('select * from public.directory_applications', '42501', 'signed-in people cannot read applications');
select test.expect_error('update public.directory_applications set status = ''approved''', '42501', 'or change them');
select test.expect_error('select * from public.directory_history', '42501', 'or the status history');
select test.expect_error('select * from public.directory_notes', '42501', 'or staff notes');
reset role;

\echo '--- 2. applying'
set role anon;
select test.put('vet', public.directory_apply(test.app('vet')));
select test.ok(test.get('vet') ~ '^D[A-Z2-9]{7}$', 'anyone can apply and gets a reference');
select test.expect_error($$ select public.directory_apply(test.app('breeder')) $$, 'invalid_input', 'an unknown type is refused');
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"areas": ["EH6 4AB"]}')) $$, 'invalid_input', 'a full postcode is refused (districts only)');
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"areas": []}')) $$, 'invalid_input', 'at least one district');
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"areas": ["Edinburgh"]}')) $$, 'invalid_input', 'a town is not a district');
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"nation": "fr"}')) $$, 'invalid_input', 'UK nations only');
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"contact_email": "not-an-email"}')) $$, 'invalid_email', 'the contact email is checked');
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"website": "http://example.org"}')) $$, 'invalid_input', 'websites must be https');
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"business_name": "Example <b>Vets</b>"}')) $$, 'invalid_input', 'no markup in names');
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"evidence": {"rcvs_kind": "practice"}}')) $$, 'invalid_input', 'a vet needs an RCVS number');
select test.expect_error($$ select public.directory_apply(test.app('trainer', '{"evidence": {"membership_number": "TEST-1", "insurer": "Example (test)"}}')) $$, 'invalid_input', 'a trainer needs a membership body');
select test.expect_error($$ select public.directory_apply(test.app('trainer', '{"declarations": {"accurate": true, "not_breeder": true, "terms": true, "notice": true, "insurance": true}}')) $$,
  'invalid_input', 'trainers must sign the reward-based methods promise');
select test.expect_error($$ select public.directory_apply(test.app('groomer', '{"declarations": {"accurate": true, "not_breeder": true, "terms": true, "notice": true}}')) $$,
  'invalid_input', 'a groomer must confirm their insurance');
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"declarations": {"accurate": true, "not_breeder": true, "terms": true}}')) $$,
  'invalid_input', 'the data-use notice must be acknowledged');
select test.expect_error($$ select public.directory_apply(test.app('groomer', '{"evidence": {"licence_needed": true, "insurer": "Example (test)"}}')) $$,
  'invalid_input', 'a groomer who says a licence is needed must give it');
select test.expect_error(format('select public.directory_apply(test.app(%L, %L))', 'boarding',
  jsonb_build_object('evidence', jsonb_build_object('licence_council', 'Example Council (test)', 'licence_number', 'TEST-LIC-2', 'licence_expiry', to_char(current_date - 1, 'YYYY-MM-DD'), 'insurer', 'Example (test)'))),
  'invalid_input', 'boarding needs a licence that has not expired');
select test.expect_error($$ select public.directory_apply(test.app('boarding', '{"evidence": {"licence_council": "Example Council (test)", "licence_number": "TEST-LIC-2", "licence_expiry": "2026-02-31", "insurer": "Example (test)"}}')) $$,
  'invalid_input', 'and a real date');
select test.expect_error($$ select public.directory_apply(test.app('groomer', '{"business_name": "Example Puppies for Sale (test)"}')) $$, 'no_breeders', 'puppy sellers are refused');
select test.expect_error($$ select public.directory_apply(test.app('walker', '{"description": "We also do breeding."}')) $$, 'no_breeders', 'breeders are refused');
select test.expect_error($$ select public.directory_apply(test.app('boarding', '{"description": "Kittens for sale sometimes."}')) $$, 'no_breeders', 'kitten sellers are refused');
select test.expect_error($$ select public.directory_apply(test.app('vet')) $$, 'already_applied', 'one open application per business and contact');
select test.put('trainer', public.directory_apply(test.app('trainer')));
select test.put('behaviourist', public.directory_apply(test.app('behaviourist')));
select test.put('walker', public.directory_apply(test.app('walker', '{"contact_email": "walker-contact@example.org", "areas": ["G1", "G2"]}')));
select test.put('boarding', public.directory_apply(test.app('boarding')));
select test.put('rescue', public.directory_apply(test.app('rescue', '{"business_name": "Another Example Rescue (test)"}')));
select test.put('groomer', public.directory_apply(test.app('groomer', '{"areas": ["EH6"], "business_name": "Aardvark Example Grooming (test)"}')));
select public.directory_apply(test.app('vet', '{"business_name": "Example Vets Two (test)", "contact_email": "busy@example.org"}'));
select public.directory_apply(test.app('vet', '{"business_name": "Example Vets Three (test)", "contact_email": "busy@example.org"}'));
select public.directory_apply(test.app('vet', '{"business_name": "Example Vets Four (test)", "contact_email": "busy@example.org"}'));
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"business_name": "Example Vets Five (test)", "contact_email": "busy@example.org"}')) $$,
  'too_many_requests', 'at most 3 applications a day from one contact email');
select test.ok(public.directory_listings() = '[]'::jsonb, 'nothing is listed before staff approve it');
select test.ok(public.directory_listings('EH') = '[]'::jsonb, 'not even by area');
select test.expect_error($$ select public.directory_listings('EH6') $$, 'invalid_input', 'the listing call takes area letters only, never a district');
select test.expect_error($$ select public.directory_listings('EH6 4AB') $$, 'invalid_input', 'or a postcode');
reset role;
select test.ok((select bool_and(status = 'pending') and count(*) = 10 from public.directory_applications), 'every application is pending: nothing approves itself');
select test.ok((select areas = '{EH6,EH7}' from public.directory_applications where reference = test.get('vet')), 'districts are saved in capitals');
select test.ok((select evidence = '{"rcvs_kind": "practice", "rcvs_number": "TEST-0000"}'::jsonb from public.directory_applications where reference = test.get('vet')),
  'only the evidence fields of the type are kept');
select test.ok((select count(*) = 1 from public.directory_history h join public.directory_applications a on a.id = h.application_id
  where a.reference = test.get('vet') and h.to_status = 'pending' and h.actor_id is null), 'the application starts its status history');
-- The hourly limit for everyone together
insert into public.directory_applications (type, business_name, town, nation, areas, contact_name, contact_email, consent_wording, terms_version)
  select 'vet', 'Flood test ' || g, 'Testtown', 'sco', '{EH1}', 'Test', 'flood' || g || '@example.org', repeat('x', 30), 'v' from generate_series(1, 30) g;
set role anon;
select test.expect_error($$ select public.directory_apply(test.app('vet', '{"business_name": "One Too Many (test)", "contact_email": "late@example.org"}')) $$,
  'too_many_requests', 'at most 40 applications an hour in all');
reset role;
delete from public.directory_applications where business_name like 'Flood test %';

\echo '--- 3. role checks'
set role authenticated;
select test.as_user(:'A');
select test.expect_error('select public.admin_directory_queue()', 'not_admin', 'someone who is not staff cannot see the queue');
select test.expect_error(format('select public.admin_directory_decide(%L, %L, %L)', test.id_of(test.get('vet')), 'approved', 'I like them'), 'not_admin', 'or approve');
select test.as_user(:'MOD');
select test.ok(jsonb_array_length(public.admin_directory_queue('open')) = 10, 'a moderator sees the open queue');
select test.ok((select (e ->> 'contact_email') = 'vet-contact@example.org' and (e -> 'required') = '["rcvs", "identity", "not_breeder"]'::jsonb
  from jsonb_array_elements(public.admin_directory_queue('open')) e where e ->> 'reference' = test.get('vet')), 'with the contact details and the checks the type needs');
select test.expect_error(format('select public.admin_directory_check(%L, %L, %L, %L)', test.id_of(test.get('vet')), 'rcvs', 'done', ''), 'reason_required', 'ticking a check needs a reason');
select test.expect_error(format('select public.admin_directory_check(%L, %L, %L, %L)', test.id_of(test.get('vet')), 'charity', 'done', 'Checked'), 'invalid_input', 'only the checks of the type');
select test.expect_error(format('select public.admin_directory_check(%L, %L, %L, %L)', test.id_of(test.get('vet')), 'rcvs', 'not_needed', 'Checked'), 'invalid_input', 'and "not needed" only for a groomer''s or walker''s licence');
select public.admin_directory_check(test.id_of(test.get('vet')), 'rcvs', 'done', 'RCVS register: practice TEST-0000 matches name and town');
select public.admin_directory_check(test.id_of(test.get('vet')), 'identity', 'done', 'Replied from the email on the practice website');
select test.expect_error(format('select public.admin_directory_decide(%L, %L, %L)', test.id_of(test.get('vet')), 'approved', 'All checked'), 'not_admin', 'a moderator cannot approve');
select test.expect_error(format('select public.admin_directory_decide(%L, %L, %L)', test.id_of(test.get('vet')), 'rejected', 'Not enough'), 'not_admin', 'or reject');
select test.ok((public.admin_directory_decide(test.id_of(test.get('vet')), 'in_review', 'Checking the register') ->> 'status') = 'in_review', 'but can move it to in review');
select public.admin_directory_note(test.id_of(test.get('vet')), 'Called the practice; waiting for the manager.');
select test.expect_error(format('select public.admin_directory_labels(%L, true, false, %L)', test.id_of(test.get('vet')), 'Paid'), 'not_admin', 'a moderator cannot set labels');
select test.expect_error(format('select public.admin_directory_remove(%L, %L, %L)', test.id_of(test.get('vet')), 'Remove', test.get('vet')), 'not_admin', 'or remove');
select test.expect_error(format('select public.admin_directory_export(%L, %L)', test.id_of(test.get('vet')), 'Request'), 'not_admin', 'or export');
select test.expect_error($$ select public.admin_directory_body_save(null, 'Example Trainers Association (test)', '{trainer}', null, null, true, 'Decided') $$, 'not_admin', 'or edit the accepted bodies');
select test.ok(public.admin_directory_bodies() = '[]'::jsonb, 'the accepted bodies list starts empty');
reset role;
select test.ok((select count(*) from public.admin_audit where action = 'directory_check' and actor_role = 'moderator') = 2
  and (select count(*) from public.admin_audit where action = 'directory_queue_viewed') >= 2
  and exists (select 1 from public.admin_audit where action = 'directory_status' and reason = 'Checking the register')
  and exists (select 1 from public.admin_audit where action = 'directory_note'), 'every staff action is in the audit log, with its reason');
select test.ok((select count(*) from public.directory_notes) = 1, 'the note is kept');

\echo '--- 4. approving'
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_directory_decide(%L, %L, %L)', test.id_of(test.get('vet')), 'approved', 'All checked'), 'checks_incomplete', 'an admin cannot approve with a check missing');
select public.admin_directory_check(test.id_of(test.get('vet')), 'not_breeder', 'done', 'Website and adverts checked');
select test.expect_error(format('select public.admin_directory_decide(%L, %L, %L, %L::date)', test.id_of(test.get('vet')), 'approved', 'All checked', current_date + 800), 'invalid_input', 'the re-verification date is at most 24 months away');
-- 12 months from today in London, as the function counts (from 23:00 UTC in summer London is already on the next day)
select test.ok((select (j ->> 'status') = 'approved' and (j ->> 'reverify_by')::date = ((now() at time zone 'Europe/London')::date + interval '12 months')::date
  from (select public.admin_directory_decide(test.id_of(test.get('vet')), 'approved', 'All three checks done') j) x), 'with every check done it is approved, due again in 12 months');
-- Trainers: the body must be on the accepted list, which starts empty
select public.admin_directory_check(test.id_of(test.get('trainer')), c, 'done', 'Checked') from unnest(array['membership', 'insurance', 'identity', 'not_breeder', 'methods']) c;
select test.expect_error(format('select public.admin_directory_check(%L, %L, %L, %L)', test.id_of(test.get('trainer')), 'body_accepted', 'done', 'Looks fine'),
  'body_not_accepted', 'a trainer''s body cannot be ticked while it is not on the accepted list');
select test.expect_error(format('select public.admin_directory_decide(%L, %L, %L)', test.id_of(test.get('trainer')), 'approved', 'Approve'), 'checks_incomplete', 'so the trainer cannot be approved');
select test.put('body', public.admin_directory_body_save(null, 'Example Trainers Association (test)', '{trainer}', 'https://example.org/register', 'Test body', true, 'Owner decision TEST-1')::text);
select public.admin_directory_check(test.id_of(test.get('trainer')), 'body_accepted', 'done', 'On the accepted list');
select public.admin_directory_decide(test.id_of(test.get('trainer')), 'approved', 'All checks done', current_date + 90);
select test.expect_error(format('select public.admin_directory_check(%L, %L, %L, %L)', test.id_of(test.get('behaviourist')), 'body_accepted', 'done', 'Same body'),
  'body_not_accepted', 'the body is accepted for trainers only, not behaviourists');
select test.expect_error(format('select public.admin_directory_body_save(null, %L, %L, %L, null, true, %L)', 'Example Trainers Association (test)', '{trainer}', null, 'Again'),
  'invalid_input', 'the same body cannot be added twice');
select test.expect_error(format('select public.admin_directory_body_save(null, %L, %L, %L, null, true, %L)', 'Another Body (test)', '{trainer}', 'http://example.org', 'Bad'),
  'invalid_input', 'a register address must be https');
-- A walker (licence not needed), the groomer (labelled paid), the boarding
select public.admin_directory_check(test.id_of(test.get('walker')), 'licence', 'not_needed', 'Dog walking only: no licence needed (our reading)');
select public.admin_directory_check(test.id_of(test.get('walker')), c, 'done', 'Checked') from unnest(array['insurance', 'identity', 'not_breeder', 'methods']) c;
select public.admin_directory_decide(test.id_of(test.get('walker')), 'approved', 'Checked');
select public.admin_directory_check(test.id_of(test.get('groomer')), c, 'done', 'Checked') from unnest(array['licence', 'insurance', 'identity', 'not_breeder']) c;
select public.admin_directory_decide(test.id_of(test.get('groomer')), 'approved', 'Checked');
select public.admin_directory_labels(test.id_of(test.get('groomer')), true, false, 'Signed paid partnership TEST-1');
select public.admin_directory_decide(test.id_of(test.get('rescue')), 'rejected', 'Charity number does not match');
select test.expect_error(format('select public.admin_directory_decide(%L, %L, %L)', test.id_of(test.get('rescue')), 'suspended', 'Not allowed'), 'not_allowed', 'a rejected application cannot be suspended');
reset role;
select test.ok((select count(*) from public.directory_history h join public.directory_applications a on a.id = h.application_id where a.reference = test.get('vet')) = 3,
  'the status history has applied, in review and approved');

set role anon;
select test.ok(test.ids(public.directory_listings()) = array[test.get('groomer'), test.get('trainer'), test.get('vet'), test.get('walker')]::text[],
  'approved listings are public, ordered by name (the paid one is not moved up)');
select test.ok(test.ids(public.directory_listings('eh')) = array[test.get('groomer'), test.get('trainer'), test.get('vet')]::text[], 'by postcode area: EH');
select test.ok(test.ids(public.directory_listings('G')) = array[test.get('walker')]::text[], 'G (only districts G and a number, not GL or GU)');
select test.ok(public.directory_listings('ZE') = '[]'::jsonb, 'an area with nobody');
select test.ok((select bool_and(not (e ?| array['contact_name', 'contact_email', 'contact_phone', 'evidence', 'declarations', 'checks', 'status', 'id', 'verified_by', 'consent_wording']))
  from jsonb_array_elements(public.directory_listings()) e), 'only public fields: no contact details, evidence, declarations, ids or staff');
select test.ok((select position('TEST-0000' in public.directory_listings()::text) = 0 and position('TEST-123' in public.directory_listings()::text) = 0),
  'no registration or membership numbers');
select test.ok((select e -> 'checked' = '["rcvs", "identity", "not_breeder"]'::jsonb and e ->> 'verified_on' = to_char(now() at time zone 'Europe/London', 'YYYY-MM-DD')
  from jsonb_array_elements(public.directory_listings()) e where e ->> 'ref' = test.get('vet')), 'each listing says what was checked and when');
select test.ok((select e ->> 'body' = 'Example Trainers Association (test)' from jsonb_array_elements(public.directory_listings()) e where e ->> 'ref' = test.get('trainer')),
  'a trainer''s listing names their body');
select test.ok((select e -> 'checked' = '["insurance", "identity", "not_breeder", "methods"]'::jsonb from jsonb_array_elements(public.directory_listings()) e where e ->> 'ref' = test.get('walker')),
  'a licence marked "not needed" is not shown as checked');
select test.ok((select (e ->> 'paid')::boolean and not (e ->> 'referral')::boolean from jsonb_array_elements(public.directory_listings()) e where e ->> 'ref' = test.get('groomer')),
  'the paid label is shown');
reset role;

\echo '--- expiry, suspension and removal'
update public.directory_applications set reverify_by = current_date - 1 where reference = test.get('trainer');
set role anon;
select test.ok(not (test.get('trainer') = any (test.ids(public.directory_listings()))), 'a listing past its re-verification date is not shown, even before the nightly run');
reset role;
select test.ok(public.directory_expire() = 1, 'the expiry marks it lapsed');
select test.ok((select status = 'lapsed' from public.directory_applications where reference = test.get('trainer'))
  and exists (select 1 from public.directory_history h join public.directory_applications a on a.id = h.application_id
              where a.reference = test.get('trainer') and h.to_status = 'lapsed' and h.reason = 'Re-verification date passed'), 'with a line in its history');
set role authenticated;
select test.as_user(:'MOD');
select test.ok(test.get('trainer') = any (select e ->> 'reference' from jsonb_array_elements(public.admin_directory_queue('due')) e), 'lapsed listings are in the "due" queue');
select test.as_user(:'ADM');
select test.ok((public.admin_directory_decide(test.id_of(test.get('trainer')), 'approved', 'Re-verified: membership and insurance checked again') ->> 'status') = 'approved',
  're-verifying approves it again with a new date');
select public.admin_directory_decide(test.id_of(test.get('walker')), 'suspended', 'Report being looked into');
set role anon;
select test.ok(not (test.get('walker') = any (test.ids(public.directory_listings()))), 'a suspended listing is not shown');
reset role;
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_directory_remove(%L, %L, %L)', test.id_of(test.get('groomer')), 'Business asked', 'WRONG'), 'confirm_required', 'removal needs the reference typed');
select test.expect_error(format('select public.admin_directory_remove(%L, %L, %L)', test.id_of(test.get('groomer')), '', test.get('groomer')), 'reason_required', 'and a reason');
select test.ok((public.admin_directory_export(test.id_of(test.get('groomer')), 'Business asked for its record') -> 'record' ->> 'contact_email') = 'groomer-contact@example.org',
  'an admin can export a business''s record');
select public.admin_directory_remove(test.id_of(test.get('groomer')), 'Business asked to be removed', lower(test.get('groomer')));
reset role;
select test.ok(not exists (select 1 from public.directory_applications where reference = test.get('groomer')), 'the listing is gone');
select test.ok(not exists (select 1 from public.directory_history h where not exists (select 1 from public.directory_applications a where a.id = h.application_id)), 'with its history');
select test.ok((select detail = '{"type": "groomer", "status": "approved"}'::jsonb and target_id = test.get('groomer') from public.admin_audit where action = 'directory_removed'),
  'the audit log keeps the reference, the type and the status');
select test.ok((select count(*) from public.admin_audit where position('Aardvark' in detail::text) > 0 or position('groomer-contact' in detail::text) > 0) = 0,
  'and nothing else about the business');
select test.ok((select count(*) from public.admin_audit where action in ('directory_status', 'directory_labels', 'directory_exported', 'directory_body_added') and actor_role = 'admin') >= 8,
  'the admin actions are in the audit log');

\echo '--- 6. download my data and delete my data'
-- Pat, whose app account has the walker's contact email, also has a pending application.
set role anon;
select public.directory_apply(test.app('groomer', '{"contact_email": "Walker-Contact@example.org", "business_name": "Pat Example Grooming (test)"}'));
reset role;
set role authenticated;
select test.as_user(:'P');
create temporary table pat_export as select public.export_my_data() as j;
select test.ok((select jsonb_array_length(j -> 'directory_applications') = 2 from pat_export), 'download my data lists the applications with the account''s email');
select test.ok((select bool_and(e ? 'contact_email' and e ? 'evidence' and not (e ? 'checks')) from pat_export, jsonb_array_elements(j -> 'directory_applications') e),
  'with what was sent, but not the staff checks or notes');
select test.as_user(:'ADM');
select test.ok((select jsonb_array_length(public.admin_export_user(:'P', 'SAR-DIR-001') -> 'directory_applications') = 2), 'the admin export has them too');
select test.as_user(:'A');
select test.ok((select jsonb_array_length(public.export_my_data() -> 'directory_applications') = 0), 'other people''s downloads do not');
select test.as_user(:'P');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from public.directory_applications where business_name = 'Pat Example Grooming (test)'), 'deleting the account deletes the application that was never listed');
select test.ok(exists (select 1 from public.directory_applications where reference = test.get('walker')), 'and keeps the approved (now suspended) listing as a business record');
select test.ok(exists (select 1 from public.directory_applications where reference = test.get('vet')), 'other businesses are untouched');

\echo 'directory_check: all passed'
