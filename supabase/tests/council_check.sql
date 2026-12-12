-- Checks the rules, row-level security and grants of 0035_council.sql (council and examiner portal) on a local
-- PostgreSQL. Run with supabase/tests/run.sh (shim, every migration, then this file). Every check raises an error when
-- it fails, so the script stops at the first problem. All people and organisations are made up (example.test).
--
-- Ada (admin) creates Exampleshire Council (Cora owns it, Cal is staff) and two examiner organisations (Eve's and Fay's).
-- People P1 to P7 link to the council through its invite link. Then: the tables are closed to everyone, the public key
-- included; linking needs the exact consent and version; the dashboard and the CSV hold counts only, with every count
-- under 5 (zero too) as null; stopping deletes the link at once; a council in the portal can never make per-person
-- invites or change its type; the examiner list is empty until an admin lists one; a hand-off holds only the fields
-- chosen, from the person's own certificate and account; each examiner sees only its own; status; withdrawal deletes the
-- copy; expiry hides and the purge deletes; the audit log; download my data; deleting an account.

\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\set ADM '3c000000-0000-4000-8000-0000000000ad'
\set CO  '3c000000-0000-4000-8000-000000000001'
\set CA  '3c000000-0000-4000-8000-000000000002'
\set EV  '3c000000-0000-4000-8000-000000000003'
\set FY  '3c000000-0000-4000-8000-000000000004'
\set RS  '3c000000-0000-4000-8000-000000000005'
\set P1  '3d000000-0000-4000-8000-000000000001'
\set P2  '3d000000-0000-4000-8000-000000000002'
\set P3  '3d000000-0000-4000-8000-000000000003'
\set P4  '3d000000-0000-4000-8000-000000000004'
\set P5  '3d000000-0000-4000-8000-000000000005'
\set P6  '3d000000-0000-4000-8000-000000000006'
\set P7  '3d000000-0000-4000-8000-000000000007'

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
create table test.ids (k text primary key, v text);
create function test.id(key text) returns text language sql stable as $$ select v from test.ids where k = key $$;
create function test.uid(key text) returns uuid language sql stable as $$ select v::uuid from test.ids where k = key $$;
create function test.wording() returns text language sql as $$ select 'I agree to link my progress to Exampleshire Council (test wording).'::text $$;
grant all on test.ids to anon, authenticated, service_role;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@example.test'), (:'CO', 'cora@example.test'), (:'CA', 'cal@example.test'),
  (:'EV', 'eve@example.test'), (:'FY', 'fay@example.test'), (:'RS', 'rory@example.test'), (:'P1', 'p1@example.test'),
  (:'P2', 'p2@example.test'), (:'P3', 'p3@example.test'), (:'P4', 'p4@example.test'), (:'P5', 'p5@example.test'),
  (:'P6', 'p6@example.test'), (:'P7', 'p7@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Test admin');

\echo '--- the new tables are closed to everyone; the public key may only look up an invite link'
set role anon;
select test.expect_error($$ select * from public.council_links $$, '42501', 'the public key cannot read council links');
select test.expect_error($$ select * from public.council_codes $$, '42501', 'or invite links');
select test.expect_error($$ select * from public.council_orgs $$, '42501', 'or which organisations are in the portal');
select test.expect_error($$ select * from public.council_consents $$, '42501', 'or consent records');
select test.expect_error($$ select * from public.examiner_listings $$, '42501', 'or the examiner list');
select test.expect_error($$ select * from public.examiner_handoffs $$, '42501', 'or hand-offs');
select test.expect_error($$ select public.examiner_list('de-ni') $$, '42501', 'or call the examiner list');
select test.expect_error($$ select public.council_dashboard(gen_random_uuid()) $$, '42501', 'or a dashboard');
select test.expect_error($$ select public.admin_council_overview() $$, '42501', 'or the admin overview');
select test.ok((select not valid and reason = 'invite_invalid' from public.council_code_info('NOPE123456')), 'it can look an invite link up (nothing found)');
reset role;
set role authenticated;
select test.as_user(:'P1');
select test.expect_error($$ select * from public.council_links $$, '42501', 'signed in, the links table is closed too');
select test.expect_error($$ select * from public.examiner_handoffs $$, '42501', 'and the hand-offs table');
select test.expect_error($$ insert into public.council_links (org_id, user_id) values (gen_random_uuid(), auth.uid()) $$, '42501', 'nobody writes a link directly');
select test.expect_error($$ select public.purge_council() $$, '42501', 'only the nightly job purges');
select test.expect_error($$ select public.council_export_for(auth.uid()) $$, '42501', 'and the export piece is not callable');
select test.ok(not has_table_privilege('anon', 'public.council_links', 'select') and not has_table_privilege('authenticated', 'public.examiner_handoffs', 'select'),
  'no table privilege at all on the new tables');
reset role;

\echo '--- admins create and verify organisations; examiners only by admins'
set role authenticated;
select test.as_user(:'CO');
select test.expect_error($$ select public.create_partner_org('Exam Org', 'examiner', 'Hanover') $$, 'invalid_input', 'nobody can create an examiner organisation in the portal');
select test.expect_error($$ select public.admin_council_create_org('council', 'Exampleshire Council', 'Exampleshire', null, 'pilot') $$, 'not_admin', 'only an admin creates one here');
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_council_create_org('council', 'Exampleshire Council', 'Exampleshire', null, '') $$, 'reason_required', 'with a reason');
select test.expect_error($$ select public.admin_council_create_org('vet', 'X Org', 'Exampleshire', null, 'pilot') $$, 'invalid_input', 'and a known kind');
create temporary table made as select public.admin_council_create_org('council', 'Exampleshire Council', 'Exampleshire', 'https://council.example.test', 'Council pilot agreement (test)') as j;
insert into test.ids select 'council', j ->> 'org_id' from made;
insert into test.ids select 'council_link', j ->> 'owner_code' from made;
insert into test.ids select 'exam1', (public.admin_council_create_org('examiner', 'Example Examiners Hanover (test)', 'Hanover', null, 'Registered examiner (test)') ->> 'org_id');
insert into test.ids select 'exam2', (public.admin_council_create_org('examiner', 'Second Examiners (test)', 'Bremen', null, 'Registered examiner (test)') ->> 'org_id');
select test.ok((select count(*) from public.admin_audit where action = 'council_org_created') = 3, 'each creation is in the admin audit log');
reset role;
select test.ok((select verification from public.partner_orgs where id = test.uid('council')) = 'pending', 'a new organisation starts pending');
-- the owners take their links
set role authenticated;
select test.as_user(:'CO');
select public.accept_partner_staff_invite(test.id('council_link'), 'Cora');
select test.ok((select role from public.partner_members where org_id = test.uid('council') and user_id = :'CO') = 'owner', 'the owner link makes Cora the owner');
insert into test.ids select 'staff', code from public.create_partner_staff_invite(test.uid('council'), 'staff');
select test.as_user(:'CA');
select public.accept_partner_staff_invite(test.id('staff'), 'Cal');
select test.as_user(:'ADM');
insert into test.ids values ('e1link', public.admin_council_owner_link(test.uid('exam1'), 'First link for the examiner (test)'));
insert into test.ids values ('e2link', public.admin_council_owner_link(test.uid('exam2'), 'First link for the examiner (test)'));
select test.as_user(:'EV');
select public.accept_partner_staff_invite(test.id('e1link'), 'Eve');
select test.as_user(:'FY');
select public.accept_partner_staff_invite(test.id('e2link'), 'Fay');
-- pending: nothing works yet
select test.as_user(:'CO');
select test.expect_error(format('select public.council_dashboard(%L)', test.id('council')), 'org_pending', 'a pending council sees no dashboard');
select test.expect_error(format('select * from public.council_create_code(%L, %L)', test.id('council'), 'Library'), 'org_pending', 'and makes no invite links');
select test.ok((public.council_overview(test.uid('council')) ->> 'live')::boolean is false, 'the overview says it is not live yet');
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_council_verify(%L, %L, %L)', test.id('council'), 'rejected', 'Not checked yet'), 'note_required', 'a rejection needs a note for the organisation');
select public.admin_council_verify(test.uid('council'), 'verified', 'Checked on the council''s own website (test)');
select public.admin_council_verify(test.uid('exam1'), 'verified', 'Registration seen (test)');
select public.admin_council_verify(test.uid('exam2'), 'verified', 'Registration seen (test)');
select test.ok((select count(*) from public.admin_audit where action = 'council_verified') = 3, 'verifications are in the admin audit log');
reset role;

\echo '--- an organisation in the portal is aggregate-only, and its type is fixed'
set role authenticated;
select test.as_user(:'CO');
select test.expect_error(format('select * from public.create_partner_invite(%L, %L)', test.id('council'), 'Kim'), 'council_aggregate_only', 'a council cannot make a per-person invite');
select test.expect_error(format('update public.partner_orgs set type = %L where id = %L', 'rescue', test.id('council')), 'not_allowed', 'or change its type');
select test.as_user(:'EV');
select test.expect_error(format('select * from public.create_partner_invite(%L, %L)', test.id('exam1'), 'Kim'), 'council_aggregate_only', 'nor can an examiner');
select test.expect_error(format('update public.partner_orgs set type = %L where id = %L', 'club', test.id('exam1')), 'not_allowed', 'and an examiner stays an examiner');
-- an ordinary rescue cannot turn itself into an examiner
select test.as_user(:'RS');
insert into test.ids values ('rescue', public.create_partner_org('Example Rescue', 'rescue', 'Exampleshire'));
select test.expect_error(format('update public.partner_orgs set type = %L where id = %L', 'examiner', test.id('rescue')), 'not_allowed', 'no owner makes their organisation an examiner');
-- a 0004 council that already invited people one by one cannot be opened in the portal
insert into test.ids values ('oldcouncil', public.create_partner_org('Old Borough Council', 'council', 'Oldborough'));
select * from public.create_partner_invite(test.uid('oldcouncil'), 'Kim');
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_council_verify(%L, %L, %L)', test.id('oldcouncil'), 'verified', 'Try'), 'has_individual_invites', 'a council with per-person invites cannot be opened in the portal');
select test.expect_error(format('select public.admin_council_verify(%L, %L, %L)', test.id('rescue'), 'verified', 'Try'), 'not_found', 'and only councils and examiners are handled here');
reset role;

\echo '--- invite links, consent and linking'
set role authenticated;
select test.as_user(:'CA');
insert into test.ids select 'code', code from public.council_create_code(test.uid('council'), 'Library poster');
select test.expect_error(format('select * from public.council_create_code(%L, %L)', test.id('council'), 'call 07700 900123'), 'contact_details', 'labels hold no contact details');
select test.as_user(:'RS');
select test.expect_error(format('select public.council_dashboard(%L)', test.id('council')), 'not_partner_member', 'other organisations see nothing');
select test.expect_error(format('select public.council_dashboard(%L)', test.id('exam1')), 'not_partner_member', 'of anyone');
select test.as_user(:'EV');
select test.expect_error(format('select public.council_dashboard(%L)', test.id('exam1')), 'council_not_enabled', 'an examiner has no area dashboard');
reset role;
set role anon;
select test.ok((select valid and org_name = 'Exampleshire Council' and area = 'Exampleshire' and logo is null from public.council_code_info(test.id('code'))),
  'the link shows the council''s name and area before signing in');
select test.expect_error(format('select * from public.council_link(%L, %L, %L)', test.id('code'), 'x', '2026-12-c1'), '42501', 'linking needs an account');
reset role;
set role authenticated;
select test.as_user(:'P1');
select test.expect_error(format('select * from public.council_link(%L, %L, %L)', test.id('code'), test.wording(), '2025-01'), 'consent_required', 'linking needs the current wording version');
select test.expect_error(format('select * from public.council_link(%L, %L, %L)', test.id('code'), '', '2026-12-c1'), 'consent_required', 'and the wording shown');
select test.expect_error(format('select * from public.council_link(%L, %L, %L)', 'WRONGCODE1', test.wording(), '2026-12-c1'), 'invite_invalid', 'and a real link');
select test.ok((select org_name = 'Exampleshire Council' from public.council_link(test.id('code'), test.wording(), '2026-12-c1')), 'P1 links');
select test.ok((select count(*) from public.council_link(test.id('code'), test.wording(), '2026-12-c1')) = 1, 'linking again does nothing new');
reset role;
select test.ok((select count(*) from public.council_consents where user_id = :'P1' and scope = 'link' and granted and wording = test.wording()) = 1, 'the exact wording is recorded once');
set role authenticated;
select test.ok((select count(*) from public.council_my_links()) = 1, 'P1 sees the council they link to');
reset role;
-- P2 to P6 link too (six people)
do $$ declare u text; begin
  foreach u in array array['3d000000-0000-4000-8000-000000000002', '3d000000-0000-4000-8000-000000000003', '3d000000-0000-4000-8000-000000000004',
                           '3d000000-0000-4000-8000-000000000005', '3d000000-0000-4000-8000-000000000006'] loop
    perform set_config('request.jwt.claim.sub', u, false);
    perform public.council_link(test.id('code'), test.wording(), '2026-12-c1');
  end loop;
end $$;
set role authenticated;

\echo '--- the dashboard: counts only, every count under 5 (zero too) as "fewer than 5"'
select test.as_user(:'P1'); select public.council_progress(10, array['theory', 'hazards', 'reading']);
select test.as_user(:'P2'); select public.council_progress(10, array['theory', 'hazards', 'reading']);
select test.as_user(:'P3'); select public.council_progress(10, array['theory']);
select test.as_user(:'P4'); select public.council_progress(10, array['theory', 'hazards', 'reading']);
select test.as_user(:'P5'); select public.council_progress(10, array['theory', 'hazards', 'reading']);
select test.as_user(:'P6'); select public.council_progress(3, array[]::text[]);
select test.expect_error($$ select public.council_progress(11, array[]::text[]) $$, 'invalid_input', 'progress is checked');
select test.expect_error($$ select public.council_progress(5, array['bribery']) $$, 'invalid_input', 'test parts too');
select test.as_user(:'CO');
create temporary table dash as select public.council_dashboard(test.uid('council')) as j;
select test.ok((select (j #>> '{totals,started}')::int = 6 and (j #>> '{totals,finished}')::int = 5 from dash), 'six linked, five finished the 10 stops');
select test.ok((select j #> '{totals,passed}' = 'null'::jsonb and j #> '{totals,certificates}' = 'null'::jsonb from dash), 'four passed and no certificates: both "fewer than 5" (null)');
select test.ok((select jsonb_array_length(j -> 'months') = 12 from dash), 'twelve months');
select test.ok((select (j -> 'months' -> 11 ->> 'month') = to_char(now() at time zone 'Europe/London', 'YYYY-MM') and (j -> 'months' -> 11 ->> 'started')::int = 6 from dash),
  'the last month is this month, with the six who linked');
select test.ok((select bool_and(m -> 'started' = 'null'::jsonb) from dash, jsonb_array_elements(j -> 'months') with ordinality x(m, n) where n < 12),
  'months with nobody show "fewer than 5" too, never 0');
select test.ok((select position('@' in j::text) = 0 and position('p1' in lower(j::text)) = 0 and position(:'P1' in j::text) = 0 from dash),
  'no email address, name or account id anywhere in it');
-- certificates: two people get one (issued by the server); the next progress call records it
reset role;
insert into public.certificates (user_id, first_name, nation, parts) values
  (:'P1', 'Pat', 'de-ni', '{"mc": 23, "mc_total": 25, "hz": 6, "rd": 2}'), (:'P2', 'Sam', 'de-ni', '{"mc": 20, "hz": 5, "rd": 2}');
set role authenticated;
select test.as_user(:'P1'); select public.council_progress(10, array['theory', 'hazards', 'reading']);
select test.as_user(:'CO');
select test.ok((public.council_dashboard(test.uid('council')) #> '{totals,certificates}') = 'null'::jsonb, 'one certificate is still "fewer than 5"');
select test.ok((select count(*) = 13 and count(*) filter (where period = 'total' and started = 6 and finished = 5 and passed is null) = 1
                from public.council_export(test.uid('council'))), 'the CSV is 12 months and a total, the same counts');
select test.ok((select count(*) from public.partner_audit where org_id = test.uid('council') and action = 'council_csv_exported') = 1, 'downloading it is in the audit log');
reset role;
select test.ok((select count(*) from public.partner_audit where org_id = test.uid('council') and action = 'council_linked' and not org_visible) = 6,
  'each link is in the audit log for Trial Run''s admins only, with no detail about the person');
select test.ok((select bool_and(detail = '{}'::jsonb) from public.partner_audit where org_id = test.uid('council') and action = 'council_linked'), 'the entries carry nothing about who');
set role authenticated;
select test.as_user(:'CO');
select test.ok((select (x -> 0 ->> 'linked')::int = 6 from (select public.council_codes(test.uid('council')) x) y), 'the invite link shows how many linked through it (6)');

\echo '--- stopping deletes the link at once'
select test.as_user(:'P6');
select public.council_unlink(test.uid('council'), 'I stopped linking (test wording)');
select test.ok((select count(*) from public.council_my_links()) = 0, 'P6 no longer links');
reset role;
select test.ok((select count(*) from public.council_links where user_id = :'P6') = 0, 'the link row is gone');
select test.ok((select count(*) from public.council_consents where user_id = :'P6' and not granted and wording = 'I stopped linking (test wording)') = 1, 'the withdrawal is recorded with its wording');
set role authenticated;
select test.as_user(:'CO');
select test.ok((public.council_dashboard(test.uid('council')) #>> '{totals,started}')::int = 5, 'the dashboard counts five now');
select test.as_user(:'P5'); select public.council_unlink(test.uid('council'), 'Stop');
select test.as_user(:'CO');
select test.ok((public.council_dashboard(test.uid('council')) #> '{totals,started}') = 'null'::jsonb, 'four left: "fewer than 5"');
select test.ok((select (x -> 0 -> 'linked') = 'null'::jsonb from (select public.council_codes(test.uid('council')) x) y), 'per link too');
-- revoked links stop working; people already linked stay
select public.council_revoke_code(test.uid('council'), test.id('code'));
select test.as_user(:'P7');
select test.expect_error(format('select * from public.council_link(%L, %L, %L)', test.id('code'), test.wording(), '2026-12-c1'), 'invite_revoked', 'a revoked link cannot be used');
select test.as_user(:'P1');
select test.ok((select count(*) from public.council_my_links()) = 1, 'P1 stays linked');
reset role;

\echo '--- the examiner list is empty until an admin lists an examiner'
set role authenticated;
select test.as_user(:'P1');
select test.ok((select count(*) from public.examiner_list('de-ni')) = 0, 'no examiner is listed by default');
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_examiner_listing(%L, %L, true, %L)', test.id('exam1'), 'eng', 'Test'), 'invalid_input', 'only places with an official test');
select test.expect_error(format('select public.admin_examiner_listing(%L, %L, true, %L)', test.id('council'), 'de-ni', 'Test'), 'not_found', 'and only examiner organisations');
select public.admin_examiner_listing(test.uid('exam1'), 'de-ni', true, 'Listed for Lower Saxony (test)');
select public.admin_examiner_listing(test.uid('exam2'), 'de-hb', true, 'Listed for Bremen (test)');
select test.as_user(:'P1');
select test.ok((select count(*) = 1 and bool_and(name = 'Example Examiners Hanover (test)') from public.examiner_list('de-ni')), 'one examiner listed for Lower Saxony');
select test.ok((select count(*) from public.examiner_list('de-hb')) = 1 and (select count(*) from public.examiner_list('de-be')) = 0, 'one for Bremen, none for Berlin');

\echo '--- the hand-off: only the fields chosen, from the person''s own certificate and account'
select test.as_user(:'P3');
select test.expect_error($$ select public.handoff_preview() $$, 'certificate_needed', 'no certificate, no hand-off');
select test.expect_error(format('select public.handoff_create(%L, %L, array[%L], %L, %L)', test.id('exam1'), 'de-ni', 'email', 'Words', '2026-12-c1'), 'certificate_needed', 'not even by calling it');
select test.as_user(:'P1');
select test.ok((select j ->> 'first_name' = 'Pat' and j ->> 'email' = 'p1@example.test' and (j -> 'scores' ->> 'theory')::int = 23 and (j -> 'scores' ->> 'hazards')::int = 6 and (j ->> 'retention_days')::int = 90
                from (select public.handoff_preview() j) x), 'the preview shows exactly what each field would share');
select test.expect_error(format('select public.handoff_create(%L, %L, array[%L], %L, %L)', test.id('exam1'), 'de-ni', 'email', 'Words', '2025'), 'consent_required', 'the wording version is checked');
select test.expect_error(format('select public.handoff_create(%L, %L, array[]::text[], %L, %L)', test.id('exam1'), 'de-ni', 'Words', '2026-12-c1'), 'invalid_input', 'at least one field');
select test.expect_error(format('select public.handoff_create(%L, %L, array[%L], %L, %L)', test.id('exam1'), 'de-ni', 'address', 'Words', '2026-12-c1'), 'invalid_input', 'only the four known fields');
select test.expect_error(format('select public.handoff_create(%L, %L, array[%L, %L], %L, %L)', test.id('exam1'), 'de-ni', 'email', 'email', 'Words', '2026-12-c1'), 'invalid_input', 'each once');
select test.expect_error(format('select public.handoff_create(%L, %L, array[%L], %L, %L)', test.id('exam2'), 'de-ni', 'email', 'Words', '2026-12-c1'), 'examiner_not_listed', 'only an examiner listed for that place');
select test.expect_error(format('select public.handoff_create(%L, %L, array[%L], %L, %L)', test.id('council'), 'de-ni', 'email', 'Words', '2026-12-c1'), 'examiner_not_listed', 'never a council');
insert into test.ids values ('h1', public.handoff_create(test.uid('exam1'), 'de-ni', array['first_name', 'completed_on'], 'I agree to share my first name and completion date (test)', '2026-12-c1'));
select test.expect_error(format('select public.handoff_create(%L, %L, array[%L], %L, %L)', test.id('exam1'), 'de-ni', 'email', 'Words', '2026-12-c1'), 'already_sent', 'one hand-off per examiner');
reset role;
select test.ok((select first_name = 'Pat' and completed_on is not null and email is null and scores is null and fields = array['completed_on', 'first_name']
                from public.examiner_handoffs where id = test.uid('h1')), 'only the first name and completion date are stored');
select test.ok((select expires_at between now() + interval '89 days' and now() + interval '91 days' from public.examiner_handoffs where id = test.uid('h1')),
  'it expires after the retention period (a placeholder: 90 days)');
select test.ok((select count(*) from public.council_consents where user_id = :'P1' and scope = 'handoff' and granted and fields = array['completed_on', 'first_name']) = 1,
  'the consent is recorded with the fields chosen');
set role authenticated;
select test.as_user(:'P2');
insert into test.ids values ('h2', public.handoff_create(test.uid('exam2'), 'de-hb', array['email', 'scores'], 'I agree to share my email and scores (test)', '2026-12-c1'));
select test.as_user(:'EV');
create temporary table seen as select * from public.examiner_handoffs(test.uid('exam1'));
select test.ok((select count(*) = 1 and bool_and(first_name = 'Pat' and email is null and scores is null) from seen), 'Eve''s examiners see only the hand-off sent to them, with only its fields');
select test.expect_error(format('select public.examiner_handoffs(%L)', test.id('exam2')), 'not_partner_member', 'and not another examiner''s');
select test.expect_error(format('select public.examiner_set_status(%L, %L, %L)', test.id('exam1'), test.id('h2'), 'booked'), 'not_found', 'or change one sent elsewhere');
select test.expect_error(format('select public.examiner_set_status(%L, %L, %L)', test.id('exam1'), test.id('h1'), 'passed'), 'invalid_input', 'only booked, attended or withdrawn');
select public.examiner_set_status(test.uid('exam1'), test.uid('h1'), 'booked');
select test.as_user(:'P1');
select test.ok((select status = 'booked' and org_name = 'Example Examiners Hanover (test)' from public.handoff_mine()), 'the learner sees it was booked');
select test.as_user(:'FY');
select test.ok((select email = 'p2@example.test' and (scores ->> 'reading')::int = 2 and first_name is null from public.examiner_handoffs(test.uid('exam2'))),
  'Fay''s examiners see the email and scores P2 chose, and no name');
select test.as_user(:'CO');
select test.expect_error(format('select public.examiner_handoffs(%L)', test.id('exam1')), 'not_partner_member', 'a council sees no hand-offs');

\echo '--- withdrawing deletes the shared copy'
select test.as_user(:'P1');
select public.handoff_withdraw(test.uid('h1'), 'I withdraw the hand-off (test)');
select test.ok((select count(*) from public.handoff_mine()) = 0, 'gone from the learner''s list');
select test.as_user(:'EV');
select test.ok((select count(*) from public.examiner_handoffs(test.uid('exam1'))) = 0, 'and from the examiner''s');
reset role;
select test.ok((select count(*) from public.examiner_handoffs where id = test.uid('h1')) = 0, 'the row is deleted');
select test.ok((select count(*) from public.council_consents where user_id = :'P1' and scope = 'handoff' and not granted) = 1, 'the withdrawal is recorded');
select test.ok((select count(*) from public.partner_audit where org_id = test.uid('exam1') and action in ('handoff_received', 'handoff_status', 'handoff_withdrawn')) = 3,
  'the examiner''s audit log has received, status and withdrawn');
select test.ok((select bool_and(position('@' in detail::text) = 0 and position('Pat' in detail::text) = 0) from public.partner_audit where org_id = test.uid('exam1')),
  'with no name or email in it');

\echo '--- expiry and the purge'
update public.examiner_handoffs set expires_at = now() - interval '1 minute' where id = test.uid('h2');
set role authenticated;
select test.as_user(:'FY');
select test.ok((select count(*) from public.examiner_handoffs(test.uid('exam2'))) = 0, 'an expired hand-off is hidden from the examiner at once');
select test.expect_error(format('select public.examiner_set_status(%L, %L, %L)', test.id('exam2'), test.id('h2'), 'booked'), 'not_found', 'and cannot be changed');
reset role;
select test.ok(public.purge_council() >= 1, 'the purge deletes it');
select test.ok((select count(*) from public.examiner_handoffs where id = test.uid('h2')) = 0, 'and it is gone');

\echo '--- the admin overview and audit log'
set role authenticated;
select test.as_user(:'CO');
select test.expect_error($$ select public.admin_council_overview() $$, 'not_admin', 'only admins see the overview');
select test.as_user(:'ADM');
create temporary table ov as select public.admin_council_overview() as j;
select test.ok((select jsonb_array_length(j -> 'orgs') = 4 and j -> 'places' = '["de-ni", "de-hb", "de-nw", "de-be"]'::jsonb and (j ->> 'retention_days')::int = 90 from ov),
  'every council and examiner organisation, the places and the retention placeholder');
select test.ok((select count(*) from ov, jsonb_array_elements(j -> 'audit') a where a ->> 'action' in ('council_verified', 'examiner_listed', 'council_org_created')) >= 6, 'the audit log');
select test.ok((select position('p1@example.test' in j::text) = 0 and position('Pat' in j::text) = 0 from ov), 'with nothing about the people linking or handing off');
select public.admin_examiner_listing(test.uid('exam2'), 'de-hb', false, 'No longer registered (test)');
select test.as_user(:'P2');
select test.ok((select count(*) from public.examiner_list('de-hb')) = 0, 'an unlisted examiner disappears from the list');
reset role;

\echo '--- download my data, and deleting an account'
set role authenticated;
select test.as_user(:'P2');
insert into test.ids values ('h3', public.handoff_create(test.uid('exam1'), 'de-ni', array['first_name'], 'Share my first name (test)', '2026-12-c1'));
create temporary table mine as select public.export_my_data() as j;
select test.ok((select jsonb_array_length(j -> 'council_links') = 1 and jsonb_array_length(j -> 'examiner_handoffs') = 1 and jsonb_array_length(j -> 'council_consents') >= 3
                and j -> 'examiner_handoffs' -> 0 ->> 'first_name' = 'Sam' from mine), 'the download has the links, consents and hand-offs');
reset role;
delete from auth.users where id = :'P2';
select test.ok((select count(*) from public.council_links where user_id = :'P2') = 0 and (select count(*) from public.examiner_handoffs where user_id = :'P2') = 0
               and (select count(*) from public.council_consents where user_id = :'P2') = 0, 'deleting the account deletes all of it');

\echo 'council: all checks passed'
