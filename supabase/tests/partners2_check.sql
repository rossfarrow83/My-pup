-- Checks the rules, row-level security and grants of 0034_partners2.sql (partner portal, second version) on a local
-- PostgreSQL. Run with supabase/tests/run.sh (shim, every migration, then this file). Every check raises an error when
-- it fails, so the script stops at the first problem. All addresses are made up (example.test / example.org).
--
-- Olivia owns Happy Paws Rescue (verified) with Sam as staff; Bea runs a licensed breeder (checked by Ada, an admin);
-- people A1 to A6 are adopting. Then: the tables are closed; bulk codes (hash only, single use, the invite's own code
-- refused, limits); the breeder rule; sharing turns into milestones and counts with "fewer than 5"; names only with
-- their own consent and only while sharing; hand-over packs from a fixed list; the webhook (https only, secret once,
-- signature, retries, sharing stopped, rotation); email invites through the outbox as a service email; logos approved
-- by an admin; "issued with" on the public certificate check only with the person's choice; the CSV; download my data.

\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\set O   '3e000000-0000-4000-8000-000000000001'
\set S   '3e000000-0000-4000-8000-000000000002'
\set B   '3e000000-0000-4000-8000-000000000003'
\set ADM '3e000000-0000-4000-8000-0000000000ad'
\set A1  '3f000000-0000-4000-8000-000000000001'
\set A2  '3f000000-0000-4000-8000-000000000002'
\set A3  '3f000000-0000-4000-8000-000000000003'
\set A4  '3f000000-0000-4000-8000-000000000004'
\set A5  '3f000000-0000-4000-8000-000000000005'
\set A6  '3f000000-0000-4000-8000-000000000006'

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
create table test.codes (n integer, code text);
-- A PNG header (signature and IHDR) of the given size, padded: enough for the server's byte checks.
create function test.png(w integer, h integer) returns text language sql as $$
  select translate(encode('\x89504e470d0a1a0a0000000d49484452'::bytea || int4send(w) || int4send(h) || '\x0806000000'::bytea || decode(repeat('00', 80), 'hex'), 'base64'), E'\n', '')
$$;
grant all on test.ids, test.codes to anon, authenticated, service_role;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'O', 'olivia@example.test'), (:'S', 'sam@example.test'), (:'B', 'bea@example.test'),
  (:'ADM', 'ada@example.test'), (:'A1', 'a1@example.test'), (:'A2', 'a2@example.test'), (:'A3', 'a3@example.test'),
  (:'A4', 'a4@example.test'), (:'A5', 'a5@example.test'), (:'A6', 'a6@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Test admin');

\echo '--- set-up: a verified rescue with a colleague, a breeder'
set role authenticated;
select test.as_user(:'O');
insert into test.ids values ('hp', public.create_partner_org('Happy Paws Rescue', 'rescue', 'Leeds'));
insert into test.ids select 'staff', code from public.create_partner_staff_invite(test.uid('hp'), 'staff');
select test.as_user(:'S');
select public.accept_partner_staff_invite(test.id('staff'), 'Sam');
select test.as_user(:'B');
insert into test.ids values ('br', public.create_partner_org('Hilltop Labradors', 'breeder', 'York', null, 'LIC-2026-77'));
reset role;
update public.partner_orgs set verification = 'verified' where id in (test.uid('hp'), test.uid('br'));
update public.partner_orgs set plan = 'rescue' where id = test.uid('hp');   -- 600 invites a year

\echo '--- the tables are closed; only the functions open them'
set role anon;
select test.expect_error($$ select * from public.partner2_codes_do_not_exist $$, '42P01', 'there is no table holding codes');
select test.expect_error($$ select * from public.partner2_batch_invites $$, '42501', 'the public key cannot read bulk invites');
select test.expect_error($$ select * from public.partner2_webhooks $$, '42501', 'or webhooks');
select test.expect_error(format('select public.partners2_overview(%L)', test.id('hp')), '42501', 'or call the partner functions');
select test.expect_error($$ select * from public.partner2_webhook_claim(5) $$, '42501', 'or the webhook sender''s claim');
select test.ok((select count(*) from public.partners2_certificate_brand('NOPE')) = 0, 'it can run the public certificate check (nothing found)');
reset role;
set role authenticated;
select test.as_user(:'O');
select test.expect_error($$ select * from public.partner2_members $$, '42501', 'signed in, the member table is closed too');
select test.expect_error($$ select secret from public.partner2_webhooks $$, '42501', 'and the webhook secret');
select test.expect_error($$ select * from public.partner2_deliveries $$, '42501', 'and the delivery log');
select test.expect_error($$ select * from public.partner2_webhook_claim(5) $$, '42501', 'only the sender (service role) claims deliveries');
select test.expect_error($$ select public.partner2_webhook_mark(gen_random_uuid(), 200) $$, '42501', 'or marks them');
reset role;

\echo '--- the breeder rule: nothing works until an admin checks the licence'
set role authenticated;
select test.as_user(:'B');
select test.expect_error(format('select * from public.partners2_create_codes(%L, 2, %L)', test.id('br'), 'Litter'), 'licence_needed', 'an unchecked breeder cannot make codes');
select test.expect_error(format('select public.partners2_cohort(%L)', test.id('br')), 'licence_needed', 'or see the cohort');
select test.ok((public.partners2_overview(test.uid('br')) ->> 'licence_needed')::boolean, 'the overview says the licence check is needed');
select test.as_user(:'O');
select test.expect_error(format('select public.admin_partners2_licence(%L, true, %L)', test.id('br'), 'Licence seen'), 'not_admin', 'only an admin records the check');
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_partners2_licence(%L, true, %L)', test.id('br'), ''), 'reason_required', 'with a reason');
select test.expect_error(format('select public.admin_partners2_licence(%L, true, %L)', test.id('hp'), 'Not a breeder'), 'not_found', 'and only for breeders');
select public.admin_partners2_licence(test.uid('br'), true, 'Council licence LIC-2026-77 checked on the register', 'York council, LIC-2026-77');
select test.ok((select count(*) from public.admin_audit where action = 'partner_licence_checked' and target_id = test.id('br')) = 1, 'the check is in the admin audit log');
select test.as_user(:'B');
select test.ok(not (public.partners2_overview(test.uid('br')) ->> 'licence_needed')::boolean, 'once checked, the breeder can use partners2');
reset role;

\echo '--- hand-over packs: a fixed list of fields, no free text'
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select public.partners2_save_pack(%L, null, %L, %L::jsonb)', test.id('hp'), 'Adult dogs', '{"values":{"notes":"Has a skin condition"}}'),
  'invalid_input', 'a field that is not on the list is refused (no place for health notes)');
select test.expect_error(format('select public.partners2_save_pack(%L, null, %L, %L::jsonb)', test.id('hp'), 'Adult dogs', '{"values":{"meals":"five"}}'),
  'invalid_input', 'a value that is not on the list is refused');
select test.expect_error(format('select public.partners2_save_pack(%L, null, %L, %L::jsonb)', test.id('hp'), 'Adult dogs', '{"checklist":["vet_register","vet_register"]}'),
  'invalid_input', 'a tick cannot be repeated');
select test.expect_error(format('select public.partners2_save_pack(%L, null, %L, %L::jsonb)', test.id('hp'), 'Adult dogs', '{}'),
  'invalid_input', 'an empty pack is refused');
select test.expect_error(format('select public.partners2_save_pack(%L, null, %L, %L::jsonb)', test.id('hp'), 'Call 07700 900123', '{"checklist":["id_tag"]}'),
  'contact_details', 'the staff label cannot hold contact details');
insert into test.ids values ('pack_default', public.partners2_save_pack(test.uid('hp'), null, 'Everyone',
  '{"values":{"meals":"two","toilet":"mostly"},"checklist":["vet_register","microchip_details","id_tag"]}'::jsonb, true));
insert into test.ids values ('pack_pup', public.partners2_save_pack(test.uid('hp'), null, 'Puppies',
  '{"values":{"meals":"four","crate":"used"},"checklist":["quiet_days"]}'::jsonb, false));
select test.ok((select count(*) from jsonb_array_elements(public.partners2_overview(test.uid('hp')) -> 'packs')) = 2, 'staff save packs');
select test.ok((select count(*) from jsonb_array_elements(public.partners2_overview(test.uid('hp')) -> 'packs') p where (p ->> 'is_default')::boolean) = 1, 'one is the default');
reset role;

\echo '--- bulk codes: returned once, only the hash kept, single use'
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select * from public.partners2_create_codes(%L, 0, %L)', test.id('hp'), 'Open day'), 'invalid_input', 'at least one code');
select test.expect_error(format('select * from public.partners2_create_codes(%L, 201, %L)', test.id('hp'), 'Open day'), 'invalid_input', 'at most 200 a batch');
select test.expect_error(format('select * from public.partners2_create_codes(%L, 2, %L)', test.id('hp'), 'Ring 07700 900123'), 'contact_details', 'the label cannot hold contact details');
insert into test.codes select n, code from public.partners2_create_codes(test.uid('hp'), 6, 'Open day March', test.uid('pack_pup'));
select test.ok((select count(*) from test.codes) = 6 and (select count(distinct code) from test.codes) = 6 and (select bool_and(code ~ '^[A-Z2-9]{12}$') from test.codes),
  'six distinct 12-character codes come back');
reset role;
select test.ok(not exists (select 1 from public.partner_invites i, test.codes c where i::text like '%' || c.code || '%')
               and not exists (select 1 from public.partner2_batch_invites b, test.codes c where b::text like '%' || c.code || '%')
               and not exists (select 1 from public.partner_audit a, test.codes c where a::text like '%' || c.code || '%'),
  'no code is stored anywhere, only its SHA-256 hash');
select test.ok((select count(*) from public.partner2_batch_invites b join test.codes c on b.code_hash = public.partner2_code_hash(lower(c.code))) = 6,
  'each hash matches its code (case does not matter)');
select test.ok((select count(*) from public.partner_invites i join public.partner2_batch_invites b on b.invite_code = i.code where i.reference like 'Open day March #%') = 6,
  'each code is an invite in the dashboard ("Open day March #1"...)');
insert into test.ids select 'internal1', b.invite_code from public.partner2_batch_invites b where b.n = 1 and b.code_hash is not null;
set role anon;
select test.ok((select valid and org_name = 'Happy Paws Rescue' from public.partner_invite_info((select code from test.codes where n = 1))), 'a code opens the invite');
select test.ok((select not valid and reason = 'invite_invalid' from public.partner_invite_info(test.id('internal1'))), 'the invite''s own code does not (it was never handed out)');
reset role;
set role authenticated;
select test.as_user(:'A1');
select test.expect_error(format('select * from public.accept_partner_invite(%L)', test.id('internal1')), 'invite_invalid', 'and cannot be accepted');
select test.ok((select not sharing from public.accept_partner_invite((select code from test.codes where n = 1))), 'A1 joins with code #1, not sharing yet');
select test.as_user(:'A2');
select test.expect_error(format('select * from public.accept_partner_invite(%L)', (select code from test.codes where n = 1)), 'invite_used', 'a code works once');
reset role;
set role anon;
select test.ok((select not valid and reason = 'invite_used' from public.partner_invite_info((select code from test.codes where n = 1))), 'and then shows as used to anyone else');
reset role;
set role authenticated;
select test.as_user(:'A2');  select public.accept_partner_invite((select code from test.codes where n = 2));
select test.as_user(:'A3');  select public.accept_partner_invite((select code from test.codes where n = 3));
select test.as_user(:'A4');  select public.accept_partner_invite((select code from test.codes where n = 4));
select test.as_user(:'A5');  select public.accept_partner_invite((select code from test.codes where n = 5));
select test.as_user(:'S');
select test.ok((select count(*) from public.partner_dashboard(test.uid('hp')) d where d.reference like 'Open day March #%' and d.status = 'invited') = 6,
  'in the dashboard, used and unused codes look the same ("invited") while nobody shares');
select test.ok((select jsonb_array_length(public.partners2_overview(test.uid('hp')) -> 'bulk_codes')) = 6, 'the overview names the rows whose own link does not work');
-- limits: 5 batches a day, and the plan's invites a year
select public.partners2_create_codes(test.uid('hp'), 1, 'Batch b');
select public.partners2_create_codes(test.uid('hp'), 1, 'Batch c');
select public.partners2_create_codes(test.uid('hp'), 1, 'Batch d');
select public.partners2_create_codes(test.uid('hp'), 1, 'Batch e');
select test.expect_error(format('select * from public.partners2_create_codes(%L, 1, %L)', test.id('hp'), 'Batch f'), 'too_many_batches', 'at most 5 batches a day');
reset role;
delete from public.partner2_batches where label like 'Batch %';
update public.partner_orgs set plan = 'pilot' where id = test.uid('hp');   -- 60 a year; 10 invites made so far
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select * from public.partners2_create_codes(%L, 60, %L)', test.id('hp'), 'Too many'), 'plan_limit', 'the plan''s invites a year count every code');
reset role;
update public.partner_orgs set plan = 'rescue' where id = test.uid('hp');
-- a pending organisation cannot hand out codes
update public.partner_orgs set verification = 'pending' where id = test.uid('br');
set role authenticated;
select test.as_user(:'B');
select test.expect_error(format('select * from public.partners2_create_codes(%L, 1, %L)', test.id('br'), 'Litter'), 'org_pending', 'nor can a pending one');
reset role;
update public.partner_orgs set verification = 'verified' where id = test.uid('br');

\echo '--- cohort counts: only people sharing, "fewer than 5" below 5'
set role authenticated;
select test.as_user(:'S');
select test.ok((select (j ->> 'sharing')::int = 0 and (j ->> 'started')::int = 0 and jsonb_array_length(j -> 'named') = 0 from public.partners2_cohort(test.uid('hp')) j),
  'with five people in the group and nobody sharing, every count is 0 (their progress is not counted)');
select test.ok((select jsonb_array_length(j -> 'weeks') = 12 from public.partners2_cohort(test.uid('hp')) j), 'the weekly trend has 12 weeks');
-- A1 shares, with a certificate
reset role;
insert into public.certificates (code, user_id, first_name, nation) values ('P2CERTA1XYZ', :'A1', 'Ash', 'eng');
set role authenticated;
select test.as_user(:'A1');
select public.set_partner_sharing(test.uid('hp'), true, 'Share my progress with Happy Paws Rescue', public.partner_share_version());
select public.share_partner_progress(test.uid('hp'), 10, array['theory', 'hazards', 'reading'], 'P2CERTA1XYZ');
select test.as_user(:'S');
select test.ok((select (j ->> 'sharing') is null and (j ->> 'certificate') is null from public.partners2_cohort(test.uid('hp')) j), 'one person sharing shows as "fewer than 5"');
-- A2 to A5 share too: five in all
select test.as_user(:'A2'); select public.set_partner_sharing(test.uid('hp'), true, 'Share', public.partner_share_version()); select public.share_partner_progress(test.uid('hp'), 6, array['theory'], null);
select test.as_user(:'A3'); select public.set_partner_sharing(test.uid('hp'), true, 'Share', public.partner_share_version()); select public.share_partner_progress(test.uid('hp'), 3, array[]::text[], null);
select test.as_user(:'A4'); select public.set_partner_sharing(test.uid('hp'), true, 'Share', public.partner_share_version()); select public.share_partner_progress(test.uid('hp'), 1, array[]::text[], null);
select test.as_user(:'A5'); select public.set_partner_sharing(test.uid('hp'), true, 'Share', public.partner_share_version());
select test.as_user(:'S');
select test.ok((select (j ->> 'sharing')::int = 5 and (j ->> 'started')::int = 5 and (j ->> 'halfway') is null and (j ->> 'test_passed') is null
                       and (j ->> 'certificate') is null from public.partners2_cohort(test.uid('hp')) j),
  'five sharing: started 5; stop 5, test and certificate (2 and 1) stay "fewer than 5"');
select test.ok((select (w ->> 'started')::int = 5 from public.partners2_cohort(test.uid('hp')) j, jsonb_array_elements(j -> 'weeks') w where w ->> 'from' = (date_trunc('week', now() at time zone 'Europe/London'))::date::text),
  'this week''s trend shows the five who started');
select test.ok((select bool_and((w ->> 'started')::int = 0) from public.partners2_cohort(test.uid('hp')) j, jsonb_array_elements(j -> 'weeks') w
                where w ->> 'from' <> (date_trunc('week', now() at time zone 'Europe/London'))::date::text), 'and the other weeks none');
reset role;
select test.ok((select count(*) from public.partner2_milestones m join public.cohort_memberships cm on cm.id = m.membership_id where cm.user_id = :'A1') = 5,
  'A1 reached every milestone: started, halfway, all stops, test passed, certificate');

\echo '--- names: only with their own consent, only while sharing'
set role authenticated;
select test.as_user(:'A6');
select public.accept_partner_invite((select code from test.codes where n = 6));
select test.expect_error(format('select public.partners2_share_name(%L, true, %L, %L, %L)', test.id('hp'), 'Alex', 'Share my name', public.partner2_version()),
  'sharing_needed', 'a name can be shared only while progress is shared');
select test.as_user(:'A1');
select test.expect_error(format('select public.partners2_share_name(%L, true, %L, %L, %L)', test.id('hp'), 'Ash', 'Share my name', 'old'),
  'consent_required', 'the consent wording must be the current version');
select test.expect_error(format('select public.partners2_share_name(%L, true, %L, %L, %L)', test.id('hp'), 'Ash 07700 900123', 'Share my name', public.partner2_version()),
  'invalid_name', 'a name with a phone number is refused');
select public.partners2_share_name(test.uid('hp'), true, 'Ash', 'Share my name, Ash, with Happy Paws Rescue', public.partner2_version());
select test.ok((select count(*) from public.partner_consents where scope = 'name' and granted and wording like 'Share my name, Ash%') = 1, 'the consent is recorded with its wording and scope');
select test.as_user(:'S');
select test.ok((select jsonb_array_length(j -> 'named') = 1 and j -> 'named' -> 0 ->> 'name' = 'Ash' and (j -> 'named' -> 0 ->> 'certificate')::boolean
                from public.partners2_cohort(test.uid('hp')) j), 'staff see Ash by name, with progress');

\echo '--- the CSV: opaque ids, a name only where agreed'
select test.ok((select count(*) from public.partners2_export(test.uid('hp'))) = 5, 'one row per person sharing');
select test.ok((select count(*) from public.partners2_export(test.uid('hp')) x where x.name is not null) = 1
               and (select bool_and(x.member ~ '^m_[a-z0-9]{16}$') from public.partners2_export(test.uid('hp')) x), 'members by opaque id, one name');
reset role;
select test.ok((select count(*) from public.partner_audit where org_id = test.uid('hp') and action = 'p2_csv_exported') = 3, 'each download is in the audit log');
select test.ok(not exists (select 1 from public.partner2_members pm join public.cohort_memberships cm on cm.id = pm.membership_id
                           where pm.ref like '%' || replace(cm.user_id::text, '-', '') || '%'), 'the opaque id is not made from the account id');

\echo '--- the webhook: https only, the secret once, signed, retried, and told when sharing stops'
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select public.partners2_set_webhook(%L, %L, %L::text[])', test.id('hp'), 'https://hooks.example.org/tr', '{member.started}'),
  'not_partner_owner', 'only owners set up the webhook');
select test.as_user(:'O');
select test.expect_error(format('select public.partners2_set_webhook(%L, %L, %L::text[])', test.id('hp'), 'http://hooks.example.org/tr', '{member.started}'), 'invalid_url', 'plain http is refused');
select test.expect_error(format('select public.partners2_set_webhook(%L, %L, %L::text[])', test.id('hp'), 'https://10.0.0.7/tr', '{member.started}'), 'invalid_url', 'so is an IP address');
select test.expect_error(format('select public.partners2_set_webhook(%L, %L, %L::text[])', test.id('hp'), 'https://localhost/tr', '{member.started}'), 'invalid_url', 'and localhost');
select test.expect_error(format('select public.partners2_set_webhook(%L, %L, %L::text[])', test.id('hp'), 'https://crm.office.internal/tr', '{member.started}'), 'invalid_url', 'and internal names');
select test.expect_error(format('select public.partners2_set_webhook(%L, %L, %L::text[])', test.id('hp'), 'https://user:pw@hooks.example.org/tr', '{member.started}'), 'invalid_url', 'and a password in the address');
select test.expect_error(format('select public.partners2_set_webhook(%L, %L, %L::text[])', test.id('hp'), 'https://hooks.example.org/tr', '{member.email_changed}'), 'invalid_input', 'only the four events');
insert into test.ids values ('secret', public.partners2_set_webhook(test.uid('hp'), 'https://hooks.example.org/trialrun',
  array['member.started', 'member.test_passed', 'member.certificate_issued', 'member.sharing_stopped']));
select test.ok(test.id('secret') ~ '^[0-9a-f]{64}$', 'a 256-bit secret comes back once');
select test.ok(public.partners2_overview(test.uid('hp')) -> 'webhook' ->> 'secret_hint' = right(test.id('secret'), 4)
               and public.partners2_overview(test.uid('hp'))::text not like '%' || test.id('secret') || '%', 'after that, only its last 4 characters show');
select test.ok(public.partners2_set_webhook(test.uid('hp'), 'https://hooks.example.org/trialrun/v2', array['member.started', 'member.certificate_issued', 'member.sharing_stopped']) is null,
  'changing the address keeps the secret (nothing returned)');
-- A6 shares and gets a certificate: two events (started, certificate); the test part is not subscribed
reset role;
insert into public.certificates (code, user_id, first_name, nation) values ('P2CERTA6XYZ', :'A6', 'Alex', 'wal');
set role authenticated;
select test.as_user(:'A6');
select public.set_partner_sharing(test.uid('hp'), true, 'Share', public.partner_share_version());
select public.share_partner_progress(test.uid('hp'), 10, array['theory', 'hazards', 'reading'], 'P2CERTA6XYZ');
reset role;
select test.ok((select string_agg(event, ',' order by event) from public.partner2_deliveries) = 'member.certificate_issued,member.started', 'started and certificate issued are queued, not the unsubscribed test event');
select test.ok((select bool_and(body::jsonb - 'id' - 'created' - 'type' - 'member' = '{}'::jsonb and (body::jsonb ->> 'member') ~ '^m_[a-z0-9]{16}$') from public.partner2_deliveries),
  'each body is only { id, type, created, member } with the opaque id');
select test.ok(not exists (select 1 from public.partner2_deliveries d where d.body ilike '%alex%' or d.body like '%P2CERT%' or d.body like '%' || :'A6' || '%'),
  'no name, certificate code or account id is sent');
set role service_role;
create temporary table claimed as select * from public.partner2_webhook_claim(10);
reset role;
select test.ok((select count(*) from claimed) = 2 and (select bool_and(url = 'https://hooks.example.org/trialrun/v2') from claimed), 'the sender claims both, with the address');
select test.ok((select bool_and(headers ->> 'X-TrialRun-Signature' = 't=' || split_part(split_part(headers ->> 'X-TrialRun-Signature', ',', 1), '=', 2) || ',v1='
                 || encode(extensions.hmac(split_part(split_part(headers ->> 'X-TrialRun-Signature', ',', 1), '=', 2) || '.' || body, test.id('secret'), 'sha256'), 'hex')) from claimed),
  'the signature is HMAC-SHA256 of "<t>.<body>" with the secret');
select test.ok((select bool_and(headers ->> 'Content-Type' = 'application/json' and headers ->> 'X-TrialRun-Delivery' = id::text) from claimed), 'with the delivery id and content type');
set role service_role;
select public.partner2_webhook_mark((select id from claimed where body like '%member.started%'), 200);
select public.partner2_webhook_mark((select id from claimed where body like '%certificate%'), 503, 'Service Unavailable');
reset role;
select test.ok((select status = 'delivered' from public.partner2_deliveries where event = 'member.started'), 'a 2xx answer marks it delivered');
select test.ok((select status = 'pending' and attempts = 1 and last_code = 503 and next_at > now() from public.partner2_deliveries where event = 'member.certificate_issued'),
  'a 503 is retried later');
set role service_role;
select test.ok((select count(*) from public.partner2_webhook_claim(10)) = 0, 'not before its time');
reset role;
update public.partner2_deliveries set next_at = now() - interval '1 second' where event = 'member.certificate_issued';
set role service_role;
select public.partner2_webhook_mark(id, 410, 'Gone') from public.partner2_webhook_claim(10);
reset role;
select test.ok((select status = 'failed' and attempts = 2 from public.partner2_deliveries where event = 'member.certificate_issued'), 'a 410 (Gone) stops at once');
select test.ok((select failures = 1 from public.partner2_webhooks), 'and counts as a failure');
-- stopping sharing: one event, and the name and milestones go
set role authenticated;
select test.as_user(:'A1');
select public.set_partner_sharing(test.uid('hp'), false, 'Stop sharing', public.partner_share_version());
reset role;
select test.ok((select count(*) from public.partner2_deliveries where event = 'member.sharing_stopped') = 1, 'stopping sharing tells the partner''s system');
select test.ok((select not share_name and display_name is null from public.partner2_members pm join public.cohort_memberships cm on cm.id = pm.membership_id where cm.user_id = :'A1'),
  'and clears the shared name at once');
select test.ok((select count(*) from public.partner2_milestones m join public.cohort_memberships cm on cm.id = m.membership_id where cm.user_id = :'A1') = 0, 'and the milestones');
set role authenticated;
select test.as_user(:'S');
select test.ok((select jsonb_array_length(j -> 'named') = 0 and (j ->> 'sharing')::int = 5 from public.partners2_cohort(test.uid('hp')) j), 'the dashboard no longer shows Ash');
select test.as_user(:'A2');
select public.leave_partner_cohort(test.uid('hp'), 'Left');
reset role;
select test.ok((select count(*) from public.partner2_deliveries where event = 'member.sharing_stopped') = 2, 'leaving the group while sharing does too');
-- people not sharing never produce events
select test.ok(not exists (select 1 from public.partner2_deliveries d join public.partner2_members pm on pm.ref = d.member_ref
                           join public.cohort_memberships cm on cm.id = pm.membership_id where cm.user_id = :'A3' and d.event <> 'member.started'),
  'someone sharing only stops 3 produced nothing but "started"');
-- rotation: the old secret signs too for 24 hours
set role authenticated;
select test.as_user(:'O');
insert into test.ids values ('secret2', public.partners2_rotate_secret(test.uid('hp')));
select public.partners2_test_webhook(test.uid('hp'));
reset role;
set role service_role;
create temporary table claimed2 as select * from public.partner2_webhook_claim(10) where body like '%"ping"%';
reset role;
select test.ok(test.id('secret2') ~ '^[0-9a-f]{64}$' and test.id('secret2') <> test.id('secret'), 'rotating gives a new secret');
select test.ok((select headers ->> 'X-TrialRun-Signature' like '%,v1=%,v1=%' from claimed2), 'for 24 hours a delivery carries both signatures');
select test.ok((select headers ->> 'X-TrialRun-Event' = 'ping' and body::jsonb ->> 'member' is null from claimed2), 'a test event has no member');
-- after 10 final failures in a row, the webhook switches itself off
update public.partner2_webhooks set failures = 9;
set role service_role;
select public.partner2_webhook_mark(id, 410) from claimed2;
reset role;
select test.ok((select not active and disabled_reason = 'too_many_failures' from public.partner2_webhooks), 'after 10 failures in a row it switches itself off');
set role authenticated;
select test.as_user(:'O');
select test.ok((select count(*) from public.partners2_deliveries(test.uid('hp'))) >= 4, 'the owner sees the delivery log');
select test.as_user(:'S');
select test.expect_error(format('select * from public.partners2_deliveries(%L)', test.id('hp')), 'not_partner_owner', 'staff do not');
select test.as_user(:'O');
select public.partners2_webhook_active(test.uid('hp'), true);
reset role;
select test.ok((select active and failures = 0 and disabled_reason is null from public.partner2_webhooks), 'the owner can switch it on again');

\echo '--- email invites: a service email through the outbox, only with consent'
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select public.partners2_email_invites(%L, %L::jsonb, false, %L)', test.id('hp'), '[{"email":"x1@example.test"}]', 'Spring'),
  'email_consent', 'staff must confirm each person agreed to one email');
reset role;
insert into public.email_suppression (email_hash, reason) values (public.email_hash('blocked@example.test'), 'do_not_contact');
set role authenticated;
select test.as_user(:'S');
insert into test.ids select 'emails', public.partners2_email_invites(test.uid('hp'),
  '[{"email":"x1@example.test","reference":"Adopter 114"},{"email":"X1@example.test"},{"email":"not-an-email"},{"email":"blocked@example.test"},{"email":"x2@example.test","reference":"Call 07700 900123"},{"email":"x3@example.test"}]'::jsonb,
  true, 'Spring adopters', test.uid('pack_default'), 'cy')::text;
select test.ok((select (j ->> 'created')::int = 2 and (j ->> 'duplicate')::int = 1 and (j ->> 'invalid')::int = 2 and (j ->> 'suppressed')::int = 1 from (select test.id('emails')::jsonb j) x),
  'two invites made; a repeat, two bad rows and a "never email" address skipped and counted');
reset role;
select test.ok((select count(*) from public.scheduled_sends where template = 'partner_bulk_invite' and locale = 'cy') = 2, 'two emails queued in the outbox, in the language chosen');
select test.ok(public.email_category('partner_bulk_invite') = 'service', 'as service emails');
select test.ok((select count(*) from public.scheduled_sends where template = 'partner_bulk_invite' and to_email is not null) = 0, 'the outbox row holds no address');
set role service_role;
create temporary table mails as select * from public.email_claim_due(25);
reset role;
select test.ok((select count(*) from mails where template = 'partner_bulk_invite' and category = 'service' and email in ('x1@example.test', 'x3@example.test')
                and vars = '{"org": "Happy Paws Rescue"}'::jsonb and first_name is null and pref_id is not null) = 2,
  'the Worker gets the address and the organisation''s name at sending time, nothing else');
select test.ok((select count(*) from public.partner_invites where email = 'x1@example.test' and reference = 'Adopter 114' and email_consent_at is not null) = 1, 'the invite keeps the reference and the consent time');
-- a cancelled batch sends nothing still waiting
set role authenticated;
select test.as_user(:'S');
insert into test.ids select 'emails2', public.partners2_email_invites(test.uid('hp'), '[{"email":"x9@example.test"}]'::jsonb, true, 'Late')::text;
select test.ok(public.partners2_cancel_batch(test.uid('hp'), (test.id('emails2')::jsonb ->> 'batch')::uuid) = 1, 'staff cancel a batch');
reset role;
select test.ok((select status = 'cancelled' from public.scheduled_sends s join public.partner_invites i on i.code = s.ref where i.email = 'x9@example.test'), 'and its email is not sent');

\echo '--- the pack people see'
set role authenticated;
select test.as_user(:'A3');
select test.ok((select pack -> 'values' ->> 'meals' = 'four' from public.partners2_my() where org_id = test.uid('hp')), 'a code with a pack brings that pack');
select test.as_user(:'A1');
select test.ok((select sharing = false and share_name = false from public.partners2_my() where org_id = test.uid('hp')), 'with the person''s own choices');
reset role;

\echo '--- logos: PNG only, small, approved by an admin before use'
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select public.partners2_upload_logo(%L, %L)', test.id('hp'), test.png(64, 64)), 'not_partner_owner', 'only owners upload a logo');
select test.as_user(:'O');
select test.expect_error(format('select public.partners2_upload_logo(%L, %L)', test.id('hp'), encode('<svg onload="alert(1)"/>', 'base64')), 'logo_invalid', 'an SVG is refused');
select test.expect_error(format('select public.partners2_upload_logo(%L, %L)', test.id('hp'), test.png(2000, 64)), 'logo_invalid', 'so is a PNG wider than 1024 px');
select test.expect_error(format('select public.partners2_upload_logo(%L, %L)', test.id('hp'), test.png(16, 16)), 'logo_invalid', 'or smaller than 32 px');
select test.expect_error(format('select public.partners2_upload_logo(%L, %L)', test.id('hp'), translate(encode(decode(test.png(64, 64), 'base64') || decode(repeat('00', 102400), 'hex'), 'base64'), E'\n', '')),
  'logo_invalid', 'or over 100 KB');
select test.expect_error(format('select public.partners2_upload_logo(%L, %L)', test.id('hp'), 'not base64!'), 'logo_invalid', 'or not base64');
select public.partners2_upload_logo(test.uid('hp'), test.png(64, 48));
select test.ok((select l ->> 'status' = 'pending' and (l ->> 'width')::int = 64 and (l ->> 'height')::int = 48 and l ->> 'data' like 'data:image/png;base64,%'
                from (select public.partners2_overview(test.uid('hp')) -> 'logo' l) x), 'a PNG waits for an admin, its size read from the file');
select test.ok(not (public.partners2_overview(test.uid('hp')) ->> 'logo_approved')::boolean, 'and is not used yet');
select test.as_user(:'ADM');
select test.ok((select jsonb_array_length(public.admin_partners2_overview() -> 'logos')) = 1, 'the admin sees it waiting');
select test.expect_error(format('select public.admin_partners2_logo(%L, %L, %L)', (public.admin_partners2_overview() -> 'logos' -> 0 ->> 'id')::uuid, 'reject', 'Blurry'),
  'note_required', 'a rejection needs a note for the organisation');
select public.admin_partners2_logo((public.admin_partners2_overview() -> 'logos' -> 0 ->> 'id')::uuid, 'approve', 'Matches their website');
select test.as_user(:'O');
select test.ok((public.partners2_overview(test.uid('hp')) ->> 'logo_approved')::boolean, 'approved, it is used');
select public.partners2_upload_logo(test.uid('hp'), test.png(128, 128));
select test.as_user(:'ADM');
select public.admin_partners2_logo((public.admin_partners2_overview() -> 'logos' -> 0 ->> 'id')::uuid, 'approve', 'New logo');
reset role;
select test.ok((select count(*) from public.partner2_logos where status = 'approved') = 1 and (select count(*) from public.partner2_logos where status = 'replaced') = 1,
  'a new approval replaces the old logo');

\echo '--- certificates: "issued with" only with the person''s choice'
set role authenticated;
select test.as_user(:'A6');
select test.expect_error(format('select public.partners2_cert_brand(%L, true, %L, %L)', test.id('hp'), 'Show Happy Paws on my certificate', public.partner2_version()),
  'branding_off', 'not while the organisation has not switched it on');
select test.as_user(:'S');
select test.expect_error(format('select public.partners2_set_branding(%L, true)', test.id('hp')), 'not_partner_owner', 'owners decide');
select test.as_user(:'O');
select public.partners2_set_branding(test.uid('hp'), true);
reset role;
set role anon;
select test.ok((select count(*) from public.partners2_certificate_brand('P2CERTA6XYZ')) = 0, 'switched on, nothing shows until the person chooses it');
reset role;
set role authenticated;
select test.as_user(:'A6');
select test.ok((select can_brand from public.partners2_my() where org_id = test.uid('hp')), 'the person is offered it');
select public.partners2_cert_brand(test.uid('hp'), true, 'Show Happy Paws Rescue on my certificate', public.partner2_version());
reset role;
set role anon;
select test.ok((select org_name = 'Happy Paws Rescue' and org_type = 'rescue' and logo like 'data:image/png;base64,%' from public.partners2_certificate_brand('p2cert-a6xyz')),
  'the public check shows "issued with Happy Paws Rescue", with the approved logo');
select test.ok((select count(*) from public.partners2_certificate_brand('P2CERTA1XYZ')) = 0, 'not on someone else''s certificate');
reset role;
update public.certificates set revoked = true where code = 'P2CERTA6XYZ';
set role anon;
select test.ok((select count(*) from public.partners2_certificate_brand('P2CERTA6XYZ')) = 0, 'not on a withdrawn certificate');
reset role;
update public.certificates set revoked = false where code = 'P2CERTA6XYZ';
set role authenticated;
select test.as_user(:'A6');
select public.partners2_cert_brand(test.uid('hp'), false, 'Stop showing Happy Paws Rescue on my certificate', public.partner2_version());
reset role;
set role anon;
select test.ok((select count(*) from public.partners2_certificate_brand('P2CERTA6XYZ')) = 0, 'and not once the person stops it');
reset role;
select test.ok((select count(*) from public.partner_consents where scope = 'certificate') = 2, 'both choices are recorded with their wording');

\echo '--- download my data, deletion and retention'
set role authenticated;
select test.as_user(:'A6');
select public.partners2_cert_brand(test.uid('hp'), true, 'Show Happy Paws Rescue on my certificate', public.partner2_version());
reset role;
select test.ok((select jsonb_array_length(j -> 'partner_sharing_choices') = 1 and j -> 'partner_sharing_choices' -> 0 ->> 'org' = 'Happy Paws Rescue'
                       and (j -> 'partner_sharing_choices' -> 0 ->> 'certificate_shows_org')::boolean
                       and j -> 'partner_sharing_choices' -> 0 -> 'milestones' ? 'certificate' from (select public.user_data_export(:'A6') j) x),
  'download my data includes the partners2 choices and milestones');
delete from public.partner2_deliveries;
delete from auth.users where id = :'A6';
select test.ok((select count(*) from public.partner2_deliveries where event = 'member.sharing_stopped') = 1, 'deleting a sharing account tells the partner''s system (opaque id only)');
select test.ok(not exists (select 1 from public.partner2_members pm left join public.cohort_memberships cm on cm.id = pm.membership_id where cm.id is null),
  'and leaves no partners2 row behind');
update public.partner2_deliveries set created_at = now() - interval '31 days', status = 'delivered';
select test.ok(public.purge_partners2() >= 1, 'the clean-up runs');
select test.ok(not exists (select 1 from public.partner2_deliveries), 'the delivery log is purged after 30 days');

\echo '--- 0004 still works as before for ordinary invites'
set role authenticated;
select test.as_user(:'S');
insert into test.ids select 'plain', code from public.create_partner_invite(test.uid('hp'), 'Plain invite');
reset role;
set role anon;
select test.ok((select valid from public.partner_invite_info(test.id('plain'))), 'an ordinary invite link still opens');
reset role;
set role authenticated;
select test.as_user(:'A2');
select test.ok((select org_name = 'Happy Paws Rescue' from public.accept_partner_invite(test.id('plain'))), 'and can be accepted as before');
select test.ok((select pack -> 'values' ->> 'meals' = 'two' from public.partners2_my() where org_id = test.uid('hp')), 'an invite with no pack brings the organisation''s default pack');
reset role;

\echo '--- 0039: partner code counts in the portal, own codes only, "fewer than 5"'
set role authenticated;
select test.as_user(:'ADM');
insert into test.ids values ('pc_few',  public.admin_partner_code_issue('Happy Paws adopters', 'rescue', 'learner', 10, current_date + 30, 'Pilot partner (test)', test.uid('hp')) ->> 'id');
insert into test.ids values ('pc_many', public.admin_partner_code_issue('Happy Paws open day', 'rescue', 'household', 50, current_date + 60, 'Pilot partner (test)', test.uid('hp')) ->> 'id');
insert into test.ids values ('pc_none', public.admin_partner_code_issue('Happy Paws spare', 'rescue', 'learner', 5, current_date + 90, 'Pilot partner (test)', test.uid('hp')) ->> 'id');
insert into test.ids values ('pc_br',   public.admin_partner_code_issue('Hilltop buyers', 'breeder', 'learner', 5, current_date + 30, 'Pilot partner (test)', test.uid('br')) ->> 'id');
insert into test.ids values ('pc_free', public.admin_partner_code_issue('Riverside vets', 'vet', 'learner', 5, current_date + 30, 'Vet pilot (test)') ->> 'id');
reset role;
-- issued in this order (each check runs as one transaction, so they would share one now())
update public.partner_codes set created_at = created_at - interval '2 milliseconds' where id = test.uid('pc_few');
update public.partner_codes set created_at = created_at - interval '1 millisecond' where id = test.uid('pc_many');
update public.partner_codes set uses = 3 where id = test.uid('pc_few');
update public.partner_codes set uses = 7 where id = test.uid('pc_many');
update public.partner_codes set uses = 2 where id in (test.uid('pc_br'), test.uid('pc_free'));
insert into public.partner_code_uses (code_id, user_id) values (test.uid('pc_few'), :'A1'), (test.uid('pc_few'), :'A3'), (test.uid('pc_many'), :'A4');
set role anon;
select test.expect_error(format('select public.partners2_code_counts(%L)', test.id('hp')), '42501', 'the public key cannot ask for partner code counts');
reset role;
set role authenticated;
select test.as_user(:'S');
create temporary table pcc as select public.partners2_code_counts(test.uid('hp')) j;
select test.ok((select jsonb_array_length(j) = 3 from pcc), 'staff see their own organisation''s three codes, not the breeder''s or an unlinked one');
select test.ok((select j -> 0 ->> 'label' = 'Happy Paws spare' and (j -> 0 ->> 'uses')::int = 0 from pcc), 'newest first; no uses shows as 0');
select test.ok((select x ->> 'uses' is null and (x ->> 'max_uses')::int = 10 and x ->> 'pass' = 'learner' and (x ->> 'active')::boolean
                from pcc, jsonb_array_elements(j) x where x ->> 'label' = 'Happy Paws adopters'), '3 uses come back as null ("fewer than 5"), with the limit and the pass');
select test.ok((select (x ->> 'uses')::int = 7 from pcc, jsonb_array_elements(j) x where x ->> 'label' = 'Happy Paws open day'), '7 uses are shown');
select test.ok((select bool_and(x ->> 'hint' ~ '^[A-Z0-9]{4}$') and bool_and(not (x ? 'id') and not (x ? 'code') and not (x ? 'total')) from pcc, jsonb_array_elements(j) x),
  'each code shows only its last 4 characters; no id, no code, no total across codes');
select test.ok((select position(:'A1' in j::text) = 0 and position(:'A3' in j::text) = 0 and position(:'A4' in j::text) = 0 and position('used_at' in j::text) = 0 from pcc),
  'never who used a code, or when');
select test.expect_error(format('select public.partner_code_counts(%L)', test.id('hp')), '42501', '0033''s exact counts are no longer open to signed-in people');
select test.as_user(:'B');
select test.expect_error(format('select public.partners2_code_counts(%L)', test.id('hp')), 'not_partner_member', 'another organisation''s staff cannot see them');
select test.ok((select jsonb_array_length(public.partners2_code_counts(test.uid('br'))) = 1), 'the licence-checked breeder sees its own code only');
select test.as_user(:'A1');
select test.expect_error(format('select public.partners2_code_counts(%L)', test.id('hp')), 'not_partner_member', 'nor can someone who used a code');
reset role;
update public.partner_orgs set verification = 'pending' where id = test.uid('hp');
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select public.partners2_code_counts(%L)', test.id('hp')), 'org_pending', 'an organisation waiting for its check sees nothing yet');
reset role;
update public.partner_orgs set verification = 'verified' where id = test.uid('hp');
update public.partner_codes set revoked_at = now() where id = test.uid('pc_many');
set role authenticated;
select test.as_user(:'S');
select test.ok((select not (x ->> 'active')::boolean from jsonb_array_elements(public.partners2_code_counts(test.uid('hp'))) x where x ->> 'label' = 'Happy Paws open day'),
  'a revoked code shows as no longer active');
reset role;

\echo '--- 0039: bulk invites do not count towards the hourly limit for single invites'
update public.partner_invites set created_at = now() - interval '2 hours' where org_id = test.uid('hp');   -- a clean hour
set role authenticated;
select test.as_user(:'S');
select test.ok((select count(*) = 40 from public.partners2_create_codes(test.uid('hp'), 40, 'Open day April')), 'a batch of 40 codes');
select test.ok((select count(*) = 30 from generate_series(1, 30) g, lateral public.create_partner_invite(test.uid('hp'), 'Single ' || g)),
  'straight after it, 30 single invites can still be made in the hour');
select test.expect_error(format('select * from public.create_partner_invite(%L, %L)', test.id('hp'), 'Single 31'), 'too_many_invites', 'the 31st single invite in the hour is refused, as before');
select test.ok((select count(*) = 5 from public.partners2_create_codes(test.uid('hp'), 5, 'Open day May')), 'a bulk batch is not held back by the single-invite limit (it has its own)');
reset role;
update public.partner_orgs set plan = 'pilot' where id = test.uid('hp');   -- 60 a year; far more made already
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select * from public.partners2_create_codes(%L, 1, %L)', test.id('hp'), 'Over plan'), 'plan_limit', 'bulk invites still count towards the plan''s invites a year');
reset role;
update public.partner_invites set created_at = now() - interval '2 hours' where org_id = test.uid('hp');
set role authenticated;
select test.as_user(:'S');
select test.expect_error(format('select * from public.create_partner_invite(%L, %L)', test.id('hp'), 'Over plan'), 'plan_limit', 'and so towards the single invites'' yearly limit too');
reset role;
update public.partner_orgs set plan = 'rescue' where id = test.uid('hp');
\echo 'partners2: all checks passed'
