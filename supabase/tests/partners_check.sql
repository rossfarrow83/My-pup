-- Checks the row-level security, rules and rate limits of 0004_partners.sql on a local PostgreSQL.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, then every migration, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set O '0a000000-0000-0000-0000-000000000001'
\set S '0a000000-0000-0000-0000-000000000002'
\set X '0a000000-0000-0000-0000-000000000003'
\set T '0a000000-0000-0000-0000-000000000004'
\set P '0b000000-0000-0000-0000-000000000001'
\set Q '0b000000-0000-0000-0000-000000000002'
\set R '0b000000-0000-0000-0000-000000000003'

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

-- Olivia owns Happy Paws Rescue; Sam and Tess become colleagues; Xander runs a breed club.
-- Pat, Quinn and Rae are people about to adopt.
insert into auth.users (id, email) values (:'O', 'o@example.com'), (:'S', 's@example.com'), (:'X', 'x@example.com'), (:'T', 't@example.com'),
  (:'P', 'p@example.com'), (:'Q', 'q@example.com'), (:'R', 'r@example.com');
insert into public.profiles (id, first_name, adult_confirmed) values (:'P', 'Pat', true), (:'Q', 'Quinn', true);

\echo '--- plans and the public key'
set role anon;
select test.ok((select string_agg(id || ':' || price_gbp_per_year || ':' || seats || ':' || invites_per_year, ',' order by id) from public.partner_plans)
  = 'breeder:120:2:40,club:120:5:150,council:2500:25:5000,pilot:0:3:60,rescue:480:10:600', 'anyone can read the plans');
select test.expect_error($$ select * from public.partner_orgs $$, '42501', 'the public key cannot read organisations');
select test.expect_error($$ select public.create_partner_org('Happy Paws Rescue', 'rescue', 'Edinburgh') $$, '42501', 'or create one');
select test.expect_error($$ select * from public.cohort_memberships $$, '42501', 'or read group memberships');
reset role;

\echo '--- creating an organisation'
set role authenticated;
select test.as_user('');
select test.expect_error($$ select public.create_partner_org('Happy Paws Rescue', 'rescue', 'Edinburgh') $$, 'not_signed_in', 'signed out: not signed in');
select test.as_user(:'O');
select test.expect_error($$ select public.create_partner_org('Happy Paws', 'shop', 'Edinburgh') $$, 'invalid_input', 'the type must be rescue, breeder, club or council');
select test.expect_error($$ select public.create_partner_org('Call 07700 900123', 'rescue', 'Edinburgh') $$, 'contact_details', 'no phone numbers in the name');
insert into test.ids values ('hp', public.create_partner_org('Happy Paws Rescue', 'rescue', 'Edinburgh', 'https://happypaws.example', 'SC012345', 'Olivia'));
select test.ok((select verification = 'pending' and plan = 'pilot' from public.partner_orgs where id = test.uid('hp')), 'a new organisation is pending, on the pilot plan');
select test.ok((select role = 'owner' from public.partner_members where org_id = test.uid('hp') and user_id = auth.uid()), 'its creator is the owner');
select test.expect_error($$ update public.partner_orgs set verification = 'verified' $$, '42501', 'the owner cannot verify their own organisation');
select test.expect_error($$ update public.partner_orgs set plan = 'council' $$, '42501', 'or change its plan');
select test.expect_error($$ update public.partner_orgs set colour = '#FFEE88' $$, '23514', 'a brand colour too pale for white text is refused');
select test.expect_error($$ update public.partner_orgs set welcome = 'Questions? Email hello@happypaws.example' $$, '23514', 'contact details in the welcome message are refused');
select test.expect_error($$ update public.partner_orgs set logo_url = 'http://insecure.example/logo.png' $$, '23514', 'the logo must be https');
update public.partner_orgs set colour = '#1B5E8C', logo_url = 'https://happypaws.example/logo.png', welcome = 'We are so glad you are thinking of adopting.' where id = test.uid('hp');
select test.ok((select colour = '#1B5E8C' and welcome like 'We are%' from public.partner_orgs where id = test.uid('hp')), 'an accessible colour, an https logo and a plain welcome are saved');
select test.ok(public.partner_colour_ok('#000000') and public.partner_colour_ok('#767676') and not public.partner_colour_ok('#777777') and not public.partner_colour_ok('red'),
  'contrast: #767676 passes 4.5:1 with white text, #777777 does not');
select test.as_user(:'X');
insert into test.ids values ('club', public.create_partner_org('Border Collie Club of Fife', 'club', 'Fife'));
select test.ok((select count(*) from public.partner_orgs) = 1, 'Xander sees only his own organisation');
select test.ok((select count(*) from public.partner_members) = 1, 'and only its members');
update public.partner_orgs set name = 'Taken over' where id = test.uid('hp');
select test.expect_error(format('select * from public.partner_dashboard(%L)', test.id('hp')), 'not_partner_member', 'he cannot open another organisation''s dashboard');
select test.expect_error(format('select * from public.partner_counts(%L)', test.id('hp')), 'not_partner_member', 'or its counts');
select test.expect_error(format('select * from public.create_partner_invite(%L, %L)', test.id('hp'), 'Pat'), 'not_partner_member', 'or invite people for it');
select test.as_user(:'O');
select test.ok((select name = 'Happy Paws Rescue' from public.partner_orgs where id = test.uid('hp')), 'his update to Happy Paws changed nothing');
select public.create_partner_org('Second Chance Dogs', 'rescue', 'Leith');
select public.create_partner_org('Third Org', 'rescue', 'Leith');
select test.expect_error($$ select public.create_partner_org('Fourth Org', 'rescue', 'Leith') $$, 'too_many_orgs', 'one person owns at most 3 organisations');
reset role;

\echo '--- colleagues and seats (pilot: 3)'
set role authenticated;
select test.as_user(:'O');
insert into test.ids select 'staff1', code from public.create_partner_staff_invite(test.uid('hp'), 'staff');
insert into test.ids select 'staff2', code from public.create_partner_staff_invite(test.uid('hp'));
insert into test.ids select 'staff3', code from public.create_partner_staff_invite(test.uid('hp'));
select test.as_user(:'S');
select test.ok((select org_name from public.accept_partner_staff_invite(test.id('staff1'), 'Sam')) = 'Happy Paws Rescue', 'Sam joins with a colleague link');
select test.expect_error(format('select * from public.create_partner_staff_invite(%L)', test.id('hp')), 'not_partner_owner', 'staff cannot make colleague links');
select test.expect_error($$ update public.partner_members set role = 'owner' $$, '42501', 'or promote themselves');
select test.ok((select count(*) from public.partner_members where org_id = test.uid('hp')) = 2, 'Sam sees both colleagues');
select test.ok((select count(*) from public.partner_staff_invites) = 0, 'but not the colleague links (owners only)');
select test.expect_error(format('select public.remove_partner_member(%L, %L)', test.id('hp'), :'O'), 'not_partner_owner', 'staff cannot remove the owner');
select test.as_user(:'X');
select test.expect_error(format('select * from public.accept_partner_staff_invite(%L)', test.id('staff1')), 'invite_used', 'a colleague link works once');
select test.as_user(:'T');
select public.accept_partner_staff_invite(test.id('staff2'), 'Tess');
select test.as_user(:'X');
select test.expect_error(format('select * from public.accept_partner_staff_invite(%L)', test.id('staff3')), 'seat_limit', 'the plan''s seats are a limit (3 on the pilot)');
select test.as_user(:'O');
select public.remove_partner_member(test.uid('hp'), :'T');
select test.ok((select count(*) from public.partner_members where org_id = test.uid('hp')) = 2, 'the owner can remove a colleague');
select test.expect_error(format('select public.remove_partner_member(%L, %L)', test.id('hp'), :'O'), 'last_owner', 'the only owner cannot leave while colleagues remain');
reset role;

\echo '--- invites for people (organisation still pending)'
set role authenticated;
select test.as_user(:'S');
insert into test.ids select 'pat', code from public.create_partner_invite(test.uid('hp'), 'Pat (adopting Bramble)');
insert into test.ids select 'quinn', code from public.create_partner_invite(test.uid('hp'), 'Quinn', 'quinn@example.com', true);
insert into test.ids select 'rae', code from public.create_partner_invite(test.uid('hp'), 'Ref 2026-114');
select test.expect_error(format('select * from public.create_partner_invite(%L, %L, %L)', test.id('hp'), 'Zed', 'zed@example.com'), 'email_consent', 'an email is stored only when the person agreed');
select test.expect_error(format('select * from public.create_partner_invite(%L, %L)', test.id('hp'), 'Zed 07700 900123'), 'contact_details', 'no phone numbers in the reference');
select test.ok((select count(*) from public.partner_invites where email is not null) = 1 and (select email_consent_at is not null from public.partner_invites where code = test.id('quinn')),
  'share-link invites store no email; the emailed one records when consent was confirmed');
select test.expect_error($$ select accepted_by from public.partner_invites $$, '42501', 'staff cannot see who accepted an invite');
select test.expect_error($$ select accepted_at from public.partner_invites $$, '42501', 'or when');
reset role;
set role anon;
select test.ok((select not valid and reason = 'org_pending' and org_name is null from public.partner_invite_info(test.id('pat'))), 'while pending, an invite link does not open and shows no branding');
reset role;
set role authenticated;
select test.as_user(:'P');
select test.expect_error(format('select * from public.accept_partner_invite(%L)', test.id('pat')), 'org_pending', 'and cannot be accepted');
reset role;

\echo '--- an admin verifies (dashboard)'
select test.as_user('');
update public.partner_orgs set verification = 'verified', verification_note = 'Charity number checked' where id = test.uid('hp');
select test.ok((select verified_at is not null from public.partner_orgs where id = test.uid('hp')), 'verified, with a date');
select test.ok((select count(*) from public.partner_audit where org_id = test.uid('hp') and action = 'verification_changed' and actor_id is null and detail->>'to' = 'verified') = 1, 'the audit log records an admin change');
set role anon;
select test.ok((select valid and reason is null and org_name = 'Happy Paws Rescue' and colour = '#1B5E8C' from public.partner_invite_info(test.id('pat'))), 'now the link shows the organisation''s branding');
select test.ok((select not (to_jsonb(i) ?| array['reference', 'email', 'code']) from public.partner_invite_info(test.id('pat')) i), 'never the reference or email the organisation typed');
select test.ok((select not valid and reason = 'invite_invalid' from public.partner_invite_info('NOPE123456')), 'an unknown code says so');
select test.expect_error(format('select * from public.accept_partner_invite(%L)', test.id('pat')), '42501', 'the public key cannot accept an invite');
reset role;

\echo '--- a person joins; without sharing, the organisation sees nothing about them'
set role authenticated;
select test.as_user(:'P');
select test.ok((select org_name = 'Happy Paws Rescue' and sharing = false from public.accept_partner_invite(test.id('pat'))), 'Pat joins Happy Paws'' group, with sharing off');
select test.ok((select count(*) from public.accept_partner_invite(test.id('pat'))) = 1, 'joining twice is harmless');
select test.ok((select count(*) from public.my_partner_cohorts() where sharing = false) = 1, 'Pat sees the group in his list');
select test.expect_error(format('select public.share_partner_progress(%L, 3, array[%L])', test.id('hp'), 'theory'), 'consent_required', 'progress cannot be sent before he chooses to share');
select test.as_user(:'Q');
select test.expect_error(format('select * from public.accept_partner_invite(%L)', test.id('pat')), 'invite_used', 'someone else cannot use Pat''s link');
select test.ok((select reason = 'invite_used' from public.partner_invite_info(test.id('pat'))), 'and the link says it was used');
select test.as_user(:'S');
select test.ok((select status = 'invited' and not shared and stops_done is null and test_parts is null and certificate_code is null from public.partner_dashboard(test.uid('hp')) where code = test.id('pat')),
  'Sam''s dashboard shows Pat as "invited", with no progress');
select test.ok((select to_jsonb(d) - array['code', 'reference', 'email', 'created_at', 'expires_at'] from public.partner_dashboard(test.uid('hp')) d where code = test.id('pat'))
              = (select to_jsonb(d) - array['code', 'reference', 'email', 'created_at', 'expires_at'] from public.partner_dashboard(test.uid('hp')) d where code = test.id('rae')),
  'exactly like Rae, who never opened her link');
select test.ok((select count(*) from public.cohort_memberships) = 0, 'staff cannot read the group membership of someone not sharing');
select test.ok((select invites = 3 and starts is null and completions = 0 from public.partner_counts(test.uid('hp'))), 'counts: 3 invites; starts shown as "fewer than 5" because they include someone not sharing');
reset role;

\echo '--- sharing on: exact wording and time, then progress'
set role authenticated;
select test.as_user(:'P');
select test.expect_error(format('select public.set_partner_sharing(%L, true, %L, %L)', test.id('hp'), 'Share my progress', '2020-01'), 'consent_required', 'an out-of-date wording version is refused');
select test.expect_error(format('select public.set_partner_sharing(%L, true, %L, %L)', test.id('hp'), '', '2026-12'), 'consent_required', 'the wording is required');
select public.set_partner_sharing(test.uid('hp'), true, 'Happy Paws Rescue will see: road stops done, test parts passed, certificate code.', '2026-12');
select test.ok((select count(*) = 1 and bool_and(granted) and bool_and(wording like 'Happy Paws Rescue will see:%') and bool_and(created_at is not null) and bool_and(org_name = 'Happy Paws Rescue')
                from public.partner_consents), 'Pat''s consent is recorded with the exact wording, organisation and time');
select public.share_partner_progress(test.uid('hp'), 4, array['theory', 'theory'], 'NOTMINE12345');
select test.ok((select stops_done = 4 and test_parts = array['theory'] and certificate_code is null from public.cohort_memberships), 'progress is saved; a certificate code that is not his is dropped');
select test.expect_error(format('select public.share_partner_progress(%L, 11, null)', test.id('hp')), 'invalid_input', 'stops are 0 to 10');
select test.expect_error(format('select public.share_partner_progress(%L, 4, array[%L])', test.id('hp'), 'diary'), 'invalid_input', 'and only the three test parts');
insert into test.ids values ('cert', public.issue_certificate('Pat', 'sco', '{}'::jsonb));
select public.share_partner_progress(test.uid('hp'), 10, array['theory', 'hazards', 'reading'], test.id('cert'));
select test.as_user(:'S');
select test.ok((select status = 'shared' and shared and stops_done = 10 and test_parts = array['hazards', 'reading', 'theory'] and certificate_code = test.id('cert') and sharing_since is not null
                from public.partner_dashboard(test.uid('hp')) where code = test.id('pat')), 'now Sam sees Pat''s stops, test parts and certificate code');
select test.ok((select count(*) = 1 from public.cohort_memberships), 'and can read that one shared row');
select test.expect_error($$ select user_id from public.cohort_memberships $$, '42501', 'but never its account id');
select test.ok((select valid from public.verify_certificate(test.id('cert'))), 'the shared code checks out with verify_certificate');
select test.ok((select count(*) from public.partner_consents) = 0, 'staff cannot read people''s consent records');
select test.ok((select invites = 3 and starts = 1 and completions = 1 from public.partner_counts(test.uid('hp'))), 'counts are exact when everyone counted is sharing');
select test.as_user(:'X');
select test.ok((select count(*) from public.cohort_memberships) = 0, 'Xander still sees nothing');
select test.as_user(:'S');
select test.ok((select count(*) from public.profiles) = 0 and (select count(*) from public.progress) = 0 and (select count(*) from public.certificates) = 0,
  'Sam cannot read Pat''s profile, saved progress (answers, diary, household) or certificate row');
reset role;

\echo '--- withdrawing consent removes what was shared'
set role authenticated;
select test.as_user(:'P');
select public.set_partner_sharing(test.uid('hp'), false, 'Stop sharing my progress with Happy Paws Rescue', '2026-12');
reset role;
select test.ok((select not sharing and stops_done is null and test_parts is null and certificate_code is null and progress_at is null and sharing_since is null
                from public.cohort_memberships where user_id = :'P'), 'the shared progress is deleted at once');
select test.ok((select string_agg(granted::text, ',' order by created_at, granted desc) from public.partner_consents where user_id = :'P') = 'true,false', 'both choices stay on record for Pat');
set role authenticated;
select test.as_user(:'S');
select test.ok((select status = 'invited' and not shared and stops_done is null from public.partner_dashboard(test.uid('hp')) where code = test.id('pat')), 'Sam''s dashboard is back to "invited"');
select test.as_user(:'P');
select test.expect_error(format('select public.share_partner_progress(%L, 5, null)', test.id('hp')), 'consent_required', 'and the app can no longer send progress');
select test.expect_error($$ update public.partner_consents set granted = true $$, '42501', 'consent records cannot be edited');
select test.expect_error($$ delete from public.partner_consents $$, '42501', 'or deleted');
select test.expect_error($$ insert into public.partner_consents (org_name, granted, wording, wording_version) values ('X', true, 'x', '2026-12') $$, '42501', 'or written directly');
select test.expect_error($$ update public.cohort_memberships set sharing = true $$, '42501', 'sharing changes only through set_partner_sharing');
select public.set_partner_sharing(test.uid('hp'), true, 'Happy Paws Rescue will see: road stops done, test parts passed, certificate code.', '2026-12');
reset role;

\echo '--- revoked, expired and renamed'
set role authenticated;
select test.as_user(:'S');
select public.revoke_partner_invite(test.id('rae'));
select test.ok((select status = 'revoked' from public.partner_dashboard(test.uid('hp')) where code = test.id('rae')), 'a revoked invite shows as revoked');
select test.ok((select reason = 'invite_revoked' from public.partner_invite_info(test.id('rae'))), 'and its link stops working');
reset role;
update public.partner_invites set expires_at = now() - interval '1 day' where code = test.id('quinn');
set role authenticated;
select test.as_user(:'Q');
select test.expect_error(format('select * from public.accept_partner_invite(%L)', test.id('quinn')), 'invite_expired', 'an expired invite cannot be used');
select test.as_user(:'O');
update public.partner_orgs set name = 'Happy Paws Rescue Scotland' where id = test.uid('hp');
select test.ok((select verification = 'pending' from public.partner_orgs where id = test.uid('hp')), 'renaming a verified organisation sends it back to pending');
select test.expect_error(format('select public.set_partner_sharing(%L, true, %L, %L)', test.id('hp'), 'x', '2026-12'), 'not_allowed', 'Olivia is not in the group, so cannot set sharing for it');
reset role;
select test.as_user('');
update public.partner_orgs set verification = 'verified', name = 'Happy Paws Rescue' where id = test.uid('hp');
update public.partner_invites set expires_at = now() + interval '30 days' where code = test.id('quinn');

\echo '--- rate limits and plan limits'
set role authenticated;
select test.as_user(:'S');
select count(*) from (select public.create_partner_invite(test.uid('hp'), 'Ref ' || g) from generate_series(1, 27) g) x;
select test.expect_error(format('select * from public.create_partner_invite(%L, %L)', test.id('hp'), 'One more'), 'too_many_invites', 'at most 30 invites an hour per organisation');
reset role;
update public.partner_invites set created_at = now() - interval '2 hours';
set role authenticated;
select test.as_user(:'S');
select count(*) from (select public.create_partner_invite(test.uid('hp'), 'Batch ' || g) from generate_series(1, 30) g) x;
reset role;
update public.partner_invites set created_at = now() - interval '2 hours';
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select * from public.create_partner_invite(%L, %L)', test.id('hp'), 'One more'), 'plan_limit', 'the plan''s invites a year are a limit (60 on the pilot)');
reset role;
select test.as_user('');
update public.partner_orgs set plan = 'rescue', plan_until = current_date - 1 where id = test.uid('hp');
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select * from public.create_partner_invite(%L, %L)', test.id('hp'), 'One more'), 'plan_lapsed', 'a plan past its end date stops new invites');
reset role;
select test.as_user('');
update public.partner_orgs set plan_until = current_date + 365 where id = test.uid('hp');
set role authenticated;
select test.as_user(:'S');
select test.ok((select count(*) from public.create_partner_invite(test.uid('hp'), 'After upgrade')) = 1, 'the rescue plan (600 a year) allows more');
select public.log_partner_export(test.uid('hp'), 1);
reset role;

\echo '--- leaving a group'
set role authenticated;
select test.as_user(:'Q');
select public.accept_partner_invite(test.id('quinn'));
select public.set_partner_sharing(test.uid('hp'), true, 'Happy Paws Rescue will see: road stops done, test parts passed, certificate code.', '2026-12');
select public.leave_partner_cohort(test.uid('hp'), 'I left Happy Paws Rescue''s group');
select test.ok((select count(*) from public.my_partner_cohorts()) = 0, 'Quinn leaves the group');
select test.ok((select string_agg(granted::text, ',' order by created_at, granted desc) from public.partner_consents) = 'true,false', 'leaving while sharing records a withdrawal');
reset role;

\echo '--- the audit log'
set role authenticated;
select test.as_user(:'O');
select test.ok((select count(*) from public.partner_audit where action = 'invite_created') > 60, 'owners see staff actions (invites made)');
select test.ok((select count(*) from public.partner_audit where action = 'csv_exported') = 1, 'including CSV downloads');
select test.ok((select count(*) from public.partner_audit where action in ('cohort_joined', 'sharing_on', 'sharing_off', 'cohort_left')) = 0, 'but never people''s joining or consent choices');
select test.ok((select bool_and(not (detail::text ~ '(Pat|Quinn|Ref 2026|example\.com)')) from public.partner_audit), 'and no names or emails in the details');
select test.as_user(:'S');
select test.ok((select count(*) from public.partner_audit) = 0, 'staff (not owners) do not read the audit log');
reset role;
select test.ok((select count(*) from public.partner_audit where action in ('cohort_joined', 'sharing_on', 'sharing_off', 'cohort_left')) >= 6, 'admins see everything in the dashboard');

\echo '--- deleting accounts'
set role authenticated;
select test.as_user(:'P');
select public.delete_my_account();
reset role;
select test.ok((select count(*) from public.cohort_memberships where user_id = :'P') = 0, 'Pat''s group membership and shared progress are gone');
select test.ok((select count(*) from public.partner_consents where user_id = :'P') = 0, 'so are his consent records');
select test.ok((select accepted_by is null and accepted_at is not null from public.partner_invites where code = test.id('pat')), 'his invite stays used, with no link to him');
select test.ok((select count(*) from public.partner_audit where actor_id = :'P') = 0, 'the audit log keeps no link to him');
set role authenticated;
select test.as_user(:'O');
select public.delete_my_account();
reset role;
select test.ok((select role = 'owner' from public.partner_members where org_id = test.uid('hp') and user_id = :'S'), 'when the owner deletes her account, Sam becomes owner');
select test.ok((select count(*) from public.partner_orgs where name in ('Second Chance Dogs', 'Third Org')) = 0, 'Olivia''s organisations with nobody else in them are deleted');
set role authenticated;
select test.as_user(:'S');
select public.delete_my_account();
reset role;
select test.ok((select count(*) from public.partner_orgs where id = test.uid('hp')) = 0, 'when the last member goes, the organisation goes');
select test.ok((select count(*) from public.partner_invites where org_id = test.uid('hp')) = 0, 'with its invites (and the references and emails in them)');
select test.ok((select count(*) from public.partner_audit where action = 'org_deleted' and org_id is null) >= 3, 'the audit log records the deletions');
select test.ok((select count(*) from public.partner_orgs where id = test.uid('club')) = 1, 'other organisations are untouched');

\echo '--- retention'
set role authenticated;
select test.as_user(:'X');
insert into test.ids select 'old', code from public.create_partner_invite(test.uid('club'), 'Old');
select test.expect_error($$ select public.purge_old_partner_invites() $$, '42501', 'people cannot run the purge');
reset role;
update public.partner_invites set expires_at = now() - interval '13 months' where code = test.id('old');
select test.ok(public.purge_old_partner_invites() = 1, 'invites nobody used are purged 12 months after they expired');

\echo 'All partner RLS checks passed.'
