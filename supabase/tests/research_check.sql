-- Checks 0038_research.sql on a local PostgreSQL: the research consent (signed in, 18 or over, versioned wording kept,
-- withdrawal recorded), row-level security and grants (own consent rows only; nobody reads the views or the export
-- records through the API), the research view (consenting non-staff people only, no account id, empty outside an
-- export), the export (admins only, a data-sharing agreement reference required, k-anonymity with generalisation and
-- suppression, the report, hashes that match the files, study ids that differ between exports, the audit log, noise on
-- aggregate counts only when asked), withdrawal leaving people out of later exports, Download my data and deleting an
-- account. Run with supabase/tests/run.sh. Every check raises an error when it fails, so the script stops at the first.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\set ADM '0e000000-0000-0000-0000-0000000000e1'
\set MOD '0e000000-0000-0000-0000-0000000000e2'
\set A   '0f000000-0000-0000-0000-0000000000e1'
\set Y   '0f000000-0000-0000-0000-0000000000e2'
\set WORDING 'Research use: an anonymised copy of coarse answers may be shared with a university research partner under a written agreement. Stop any time in Me.'
\set REF 'DSA-PLACEHOLDER-001 (test fixture, no real partner)'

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
create function test.uid(i integer) returns uuid language sql immutable as $$ select ('0a000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid $$;
-- The data lines of a CSV (no header, no empty line).
create function test.lines(csv text) returns setof text language sql immutable as $$
  select l from unnest(string_to_array(csv, E'\r\n')) with ordinality t(l, o) where o > 1 and l <> '' $$;
create function test.sha(t text) returns text language sql immutable as $$ select encode(extensions.digest(convert_to(t, 'UTF8'), 'sha256'), 'hex') $$;
grant execute on all functions in schema test to anon, authenticated, service_role;
create table test.kv (k text primary key, v jsonb);
grant all on test.kv to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'),
  (:'A', 'alice@example.test'), (:'Y', 'young@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');

\echo '--- the public key: nothing'
set role anon;
select test.as_user('');
select test.expect_error($$ select * from public.research_enrolments $$, '42501', 'the public key cannot read enrolments');
select test.expect_error($$ select * from public.research_dataset $$, '42501', 'or the research view');
select test.expect_error($$ select * from public.research_source $$, '42501', 'or its source');
select test.expect_error($$ select * from public.research_exports $$, '42501', 'or the export records');
select test.expect_error(format('select public.research_consent(%L, %L, true)', 'research-1', :'WORDING'), '42501', 'or agree to research use');
select test.expect_error($$ select public.admin_research_export('x') $$, '42501', 'or export');
reset role;

\echo '--- agreeing'
set role authenticated;
select test.as_user('');
select test.expect_error(format('select public.research_consent(%L, %L, true)', 'research-1', :'WORDING'), 'not_signed_in', 'agreeing needs an account');
select test.as_user(:'Y');
select test.expect_error(format('select public.research_consent(%L, %L, false)', 'research-1', :'WORDING'), 'adult_required', 'not without confirming 18 or over');
select test.expect_error(format('select public.research_consent(%L, %L, null)', 'research-1', :'WORDING'), 'adult_required', 'a missing answer is not a yes');
select test.ok((select count(*) from public.research_consents) = 0, 'and nothing was recorded');
select test.as_user(:'A');
select test.expect_error(format('select public.research_consent(%L, %L, true)', 'Research 1!', :'WORDING'), 'invalid_input', 'a version is a short code');
select test.expect_error(format('select public.research_consent(%L, %L, true)', 'research-1', 'too short'), 'invalid_input', 'the wording shown is required');
select test.expect_error(format('select public.research_consent(%L, %L, true, %L)', 'research-1', :'WORDING', '16-17'), 'invalid_input', 'no age band under 18');
select test.ok((select public.research_consent('research-1', :'WORDING', true, '25-34') ->> 'version') = 'research-1', 'Alice agrees, with an age band');
select test.ok((select count(*) from public.research_consents where granted and adult and version = 'research-1' and wording = :'WORDING') = 1,
  'the exact wording, version and 18-or-over answer are kept');
select test.ok((select public.research_mine() -> 'enrolment' ->> 'age_band') = '25-34', 'research_mine shows her consent');
select test.ok((select public.research_consent('research-2', :'WORDING' || ' New wording.', true) -> 'age_band') = 'null'::jsonb, 'agreeing again to new wording replaces the version');
select test.ok((select count(*) from public.research_consents) = 2 and (select version from public.research_enrolments) = 'research-2', 'each version is recorded');
select test.expect_error($$ insert into public.research_enrolments (user_id, version) values (auth.uid(), 'x') $$, '42501', 'no direct inserts');
select test.expect_error($$ update public.research_consents set granted = false $$, '42501', 'consent records cannot be changed');
select test.expect_error($$ delete from public.research_consents $$, '42501', 'or deleted');
select test.expect_error($$ select * from public.research_dataset $$, '42501', 'a signed-in person cannot read the research view');
select test.expect_error($$ select * from public.research_settings $$, '42501', 'or the settings');
select test.expect_error($$ select public.admin_research_summary() $$, 'not_admin', 'or the admin summary');
select test.expect_error(format('select public.admin_research_export(%L)', :'REF'), 'not_admin', 'or export');
select test.as_user(:'Y');
select test.ok((select count(*) from public.research_consents) = 0 and (select count(*) from public.research_enrolments) = 0, 'others see none of her rows');
reset role;

\echo '--- a population: 20 + 9 + 1 consenting people, staff and someone who never agreed'
-- 20 puppy people in England and 9 in Scotland, aged 25-34, who started the same month; one kitten person in New
-- Zealand, 65+, who started another month. With k = 10, Scotland alone is too small, so place goes up to uk; the
-- kitten person is alone in any group short of removing everything, so is left out (1 of 30 is within 5 per cent).
create temporary table pop as
  select i, test.uid(i) as uid, case when i <= 20 then 'eng' when i <= 29 then 'sco' else 'nz' end as nation,
         case when i = 30 then 'cat' else 'dog' end as species,
         (extract(epoch from date_trunc('month', now()) - interval '6 months' + interval '9 days') * 1000)::bigint as t0
  from generate_series(1, 30) i;
update pop set t0 = (extract(epoch from date_trunc('month', now()) - interval '3 months' + interval '2 days') * 1000)::bigint where i = 30;
insert into auth.users (id, email) select uid, 'person' || i || '@example.test' from pop;
insert into public.profiles (id, first_name, nation, adult_confirmed) select uid, 'Firstname' || i, nation, true from pop;
insert into public.progress (user_id, state) select uid, jsonb_build_object('v', 1, 'name', 'Secret Name ' || i, 'nation', nation, 'xp', 300 + i,
    'species', species, 'pup', jsonb_build_object('name', 'Biscuit' || i), 'onboard', jsonb_build_object('t0', t0),
    'test', jsonb_build_object('mc', jsonb_build_object('passed', i % 2 = 0, 'score', 18, 'total', 24), 'hz', jsonb_build_object('passed', i % 2 = 0), 'rd', jsonb_build_object('passed', true)),
    'road', jsonb_build_object('done', jsonb_build_object('s1', true, 's2', true, 's3', false), 'trialDone', true),
    'learn', jsonb_build_object('done', jsonb_build_object('1', true, '2', true)),
    'local', jsonb_build_object('area', 'SW1A 1AA'))
  from pop;
insert into public.certificates (user_id, first_name, nation, issued_at)
  select uid, 'Firstname' || i, nation, to_timestamp(t0 / 1000.0) + interval '20 days' from pop where i % 2 = 0;
insert into public.checkin_answers (user_id, species, wave, still_have, vet_registered, insured, behaviour, confidence)
  select uid, species, 1, 'yes', 'yes', case when i % 3 = 0 then 'no' else 'yes' end, array['chewing', 'barking'], 7 from pop where i <= 12;
insert into public.checkin_answers (user_id, species, wave, skipped) select uid, species, 6, true from pop where i between 13 and 15;
insert into public.research_enrolments (user_id, version, age_band) select uid, case when i <= 25 then 'research-1' else 'research-2' end,
  case when i = 30 then '65+' else '25-34' end from pop;
-- Staff who agreed are never included; Alice agreed above (and has no progress): she counts as a 31st person.
insert into public.research_enrolments (user_id, version) values (:'ADM', 'research-1');
delete from public.research_enrolments where user_id = :'A';

\echo '--- the research view'
select test.ok((select count(*) from public.research_dataset) = 0, 'the research view is empty outside an export, even for the database owner');
select test.ok((select count(*) from public.research_source) = 30, 'its source has the 30 consenting people, without staff');
select test.ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'research_dataset'
                           and column_name in ('user_id', 'email', 'first_name', 'name', 'nation', 'started_on', 'cert_at')),
  'the research view has no account id, name, email, fine place or exact date column');

\echo '--- admins only, and settings'
set role authenticated;
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_research_summary() $$, 'not_admin', 'moderators cannot see the summary');
select test.expect_error(format('select public.admin_research_export(%L)', :'REF'), 'not_admin', 'or export');
select test.as_user(:'ADM');
select test.ok((select (j ->> 'k')::integer = 10 and (j ->> 'consenting')::integer = 30 and jsonb_array_length(j -> 'versions') = 2
                       and (select x ->> 'people' from jsonb_array_elements(j -> 'versions') x where x ->> 'version' = 'research-2') is null
                from (select public.admin_research_summary() j) z), 'the summary: k, 30 consenting, a version with fewer than k people has no number');
select test.expect_error($$ select public.admin_research_settings_set(9, 5, 'lower it') $$, 'invalid_input', 'k cannot go below 10');
select test.expect_error($$ select public.admin_research_settings_set(10, 25, 'more') $$, 'invalid_input', 'nor suppression above 20 per cent');
select test.expect_error($$ select public.admin_research_settings_set(12, 5, '') $$, 'reason_required', 'a settings change needs a reason');
select test.ok((select (public.admin_research_settings_set(12, 5, 'trying a stricter k') ->> 'k')::integer = 12), 'k can go up');
select test.ok((select public.admin_research_settings_set(10, 5, 'back to the default') ->> 'k') = '10', 'and back');

\echo '--- an export needs a data-sharing agreement reference'
select test.expect_error($$ select public.admin_research_export(null) $$, 'reason_required', 'no export without an agreement reference');
select test.expect_error($$ select public.admin_research_export('  ') $$, 'reason_required', 'or with a blank one');
select test.expect_error(format('select public.admin_research_export(%L)', repeat('x', 201)), 'invalid_input', 'or one over 200 characters');
reset role;
select test.ok((select count(*) from public.research_exports) = 0, '(nothing recorded)');

\echo '--- the export'
set role authenticated;
select test.as_user(:'ADM');
insert into test.kv select 'e1', public.admin_research_export(:'REF');
reset role;
create temporary table e1 as select v as j, v -> 'files' ->> 'research-data.csv' as csv, v -> 'files' ->> 'aggregates.csv' as agg,
  v -> 'files' ->> 'data-dictionary.md' as dict, v -> 'files' ->> 'manifest.json' as mtext, (v -> 'files' ->> 'manifest.json')::jsonb as m from test.kv where k = 'e1';
select test.ok((select (j -> 'report' ->> 'people')::integer = 30 and (j -> 'report' ->> 'rows')::integer = 29 and (j -> 'report' ->> 'suppressed')::integer = 1 from e1),
  'report: 30 people, 29 rows, 1 left out');
select test.ok((select j -> 'report' -> 'generalisation' ->> 'place' like 'region%' and j -> 'report' -> 'generalisation' ->> 'course' like 'course%'
                       and j -> 'report' -> 'generalisation' ->> 'age_band' = '10-year band' and j -> 'report' -> 'generalisation' ->> 'start_month' = 'month' from e1),
  'the least generalisation: place up to region, everything else as it was');
select test.ok((select (j -> 'report' ->> 'smallest_class')::integer >= 10 from e1), 'the smallest group has at least k people');
select test.ok((select count(*) from test.lines((select csv from e1))) = 29, 'the CSV has 29 rows');
select test.ok((select split_part(csv, E'\r\n', 1) from e1) = (select string_agg(public.research_cell(name), ',' order by pos) from public.research_fields()),
  'its header is the data dictionary''s column list');
select test.ok((select count(*) from public.research_fields()) = 40 and (select bool_and(array_length(string_to_array(l, '","'), 1) = 40) from test.lines((select csv from e1)) l),
  'every row has the 40 columns');
select test.ok(not exists (select 1 from test.lines((select csv from e1)) l
                           group by split_part(l, ',', 2), split_part(l, ',', 3), split_part(l, ',', 4), split_part(l, ',', 5) having count(*) < 10),
  'checked from the file itself: every course, place, age band and start month combination has at least 10 rows');
select test.ok((select bool_and(split_part(l, ',', 3) = '"uk"') from test.lines((select csv from e1)) l), 'places are shown as uk');
select test.ok(not exists (select 1 from test.lines((select csv from e1)) l where l like '%kitten%' or l like '%"nz"%' or l like '%65+%'),
  'the person alone in their group is not in the file');
select test.ok((select position('@' in csv) = 0 and position('Firstname' in csv) = 0 and position('Secret' in csv) = 0 and position('Biscuit' in csv) = 0
                       and position('SW1A' in csv) = 0 from e1), 'no emails, names, pet names or postcodes');
select test.ok(not exists (select 1 from pop, e1 where position(uid::text in csv) > 0 or position(left(replace(uid::text, '-', ''), 16) in csv) > 0),
  'no account ids');
select test.ok(not exists (select 1 from e1 where csv ~ '\d{4}-\d{2}-\d{2}'), 'no dates finer than a month');
select test.ok((select bool_and(split_part(l, ',', 1) ~ '^"[0-9a-f]{16}"$') from test.lines((select csv from e1)) l), 'study ids are 16 hex characters');
select test.ok((select count(distinct split_part(l, ',', 1)) = 29 from test.lines((select csv from e1)) l), 'one study id per person');
select test.ok((select count(*) from test.lines((select csv from e1)) l where l like '%"answered","yes",""%"barking;chewing","7"%') = 12,
  'the 1-month check-in answers are in (12 people), behaviour codes joined with semicolons');
select test.ok((select count(*) from test.lines((select csv from e1)) l where split_part(l, ',', 25) = '"skipped"') = 3, 'skips at 6 months are marked');
select test.ok((select count(*) from test.lines((select csv from e1)) l where split_part(l, ',', 7) = '"yes"' and split_part(l, ',', 8) = '"2-4"') = 14,
  'certificates, with weeks to certificate banded (20 days: 2-4)');
select test.ok((select count(*) from test.lines((select csv from e1)) l where split_part(l, ',', 11) = '"70-79"') = 29, 'the theory score is banded (18 of 24: 70-79)');
select test.ok((select research_dataset_empty from (select count(*) = 0 as research_dataset_empty from public.research_dataset) z), 'the view is empty again afterwards');

\echo '--- the manifest, dictionary and hashes'
select test.ok((select m ->> 'format' = 'trial-run-research-v1' and m ->> 'data_sharing_agreement' = :'REF' and (m ->> 'k')::integer = 10
                       and m ->> 'generated_on' = to_char(now() at time zone 'UTC', 'YYYY-MM-DD') and (m ->> 'rows')::integer = 29 from e1),
  'the manifest: format, agreement, k, generation date, rows');
select test.ok((select (m -> 'consent_versions' ->> 'research-1')::integer = 25 and (m -> 'consent_versions' ->> 'research-2')::integer = 4 from e1),
  'consent version counts of the people in the file');
select test.ok((select m -> 'files' ->> 'research-data.csv' = test.sha(csv) and m -> 'files' ->> 'aggregates.csv' = test.sha(agg)
                       and m -> 'files' ->> 'data-dictionary.md' = test.sha(dict) from e1), 'the hashes in the manifest match the files');
select test.ok((select x.csv_sha256 = test.sha(e1.csv) and x.manifest_sha256 = test.sha(e1.mtext) and x.agreement_ref = :'REF' and x.rows_out = 29 and x.suppressed = 1
                       and x.actor_email = 'ada@trialrun.example' from public.research_exports x, e1), 'the export record keeps the hashes, the agreement and the counts');
select test.ok((select (m -> 'aggregate_noise' ->> 'applied')::boolean = false and m -> 'aggregate_noise' ->> 'row_level' = 'never' from e1), 'no noise unless asked; never on rows');
select test.ok((select dict like '# Trial Run research dataset: data dictionary%' and position(:'REF' in dict) > 0 and position('k = 10' in dict) > 0
                       and position('| w12_confidence |' in dict) > 0 and position('1 of 30' in dict) > 0 from e1),
  'the dictionary: columns, k, the agreement and what was suppressed');
select test.ok((select count(*) from public.admin_audit where action = 'research_export' and reason = :'REF' and target_id = (select j ->> 'export_id' from e1)
                       and (detail ->> 'rows')::integer = 29) = 1, 'the export is in the audit log, with the agreement reference as its reason');
select test.ok((select count(*) from public.research_inclusions) = 29 and not exists (select 1 from public.research_inclusions where user_id = test.uid(30)),
  'the people in the file are recorded as included (not which row), the one left out is not');

\echo '--- aggregates'
select test.ok((select bool_and(l like '"puppy",%') from test.lines((select agg from e1)) l), 'aggregates are per course group as generalised');
select test.ok((select count(*) from test.lines((select agg from e1)) l where l = '"puppy","people","all","29",""') = 1, 'everyone in the group is counted');
select test.ok((select count(*) from test.lines((select agg from e1)) l where l like '"puppy","w6_status","skipped","",%fewer than 10%') = 1,
  'a count under k is hidden');
select test.ok((select count(*) from test.lines((select agg from e1)) l where l like '"puppy","w6_status","not_answered","",%') = 1,
  'and when only one would be hidden, the next smallest is hidden too');
select test.ok((select count(*) from test.lines((select agg from e1)) l where l like '%noise added%') = 0, 'no noise');

\echo '--- a second export: new study ids; noise on aggregates only when asked'
set role authenticated;
select test.as_user(:'ADM');
insert into test.kv select 'e2', public.admin_research_export(:'REF', true);
reset role;
create temporary table e2 as select v -> 'files' ->> 'research-data.csv' as csv, v -> 'files' ->> 'aggregates.csv' as agg, (v -> 'files' ->> 'manifest.json')::jsonb as m from test.kv where k = 'e2';
select test.ok(not exists (select split_part(l, ',', 1) from test.lines((select csv from e1)) l intersect select split_part(l, ',', 1) from test.lines((select csv from e2)) l),
  'no study id is the same in two exports');
select test.ok((select (m -> 'aggregate_noise' ->> 'applied')::boolean and m -> 'aggregate_noise' ->> 'row_level' = 'never' from e2), 'the manifest says noise was added to aggregates');
select test.ok((select count(*) from test.lines((select agg from e2)) l where l like '%noise added%') > 0, 'aggregates are marked');
select test.ok((select count(*) from test.lines((select csv from e2))) = 29
                and (select string_agg(r, '|' order by r) from (select regexp_replace(l, '^"[0-9a-f]{16}",', '') r from test.lines((select csv from e2)) l) z)
                  = (select string_agg(r, '|' order by r) from (select regexp_replace(l, '^"[0-9a-f]{16}",', '') r from test.lines((select csv from e1)) l) z),
  'row-level data is exactly the same apart from the study ids: no noise there');

\echo '--- withdrawing'
set role authenticated;
select test.as_user(test.uid(5)::text);
select test.ok((select (public.research_withdraw('Stop research use? You will be left out of future exports.') ->> 'past_exports')::integer) = 2,
  'withdrawing says how many exports already included them');
select test.ok((select public.research_mine() -> 'enrolment') = 'null'::jsonb, 'they are no longer taking part');
select test.ok((select count(*) from public.research_consents where not granted and version = 'research-1') = 1, 'the withdrawal is recorded with the version');
select test.ok((select (public.research_withdraw() ->> 'withdrawn')::boolean), 'withdrawing twice is harmless');
select test.ok((select count(*) from public.research_consents where not granted) = 1, '(recorded once)');
select test.as_user(:'ADM');
insert into test.kv select 'e3', public.admin_research_export('DSA-PLACEHOLDER-002');
reset role;
select test.ok((select (v -> 'report' ->> 'people')::integer = 29 from test.kv where k = 'e3'), 'the next export leaves them out');
select test.ok((select count(*) from public.research_inclusions where user_id = test.uid(5)) = 2, 'past inclusions stay on record (those files cannot be recalled)');

\echo '--- too few people'
delete from public.research_enrolments where user_id <> test.uid(1);
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_research_export(%L)', :'REF'), 'too_few_people', 'fewer than k people: no export');
reset role;
select test.ok((select count(*) from public.research_exports) = 3, '(and nothing recorded)');

\echo '--- Download my data, and deleting an account'
set role authenticated;
select test.as_user(test.uid(5)::text);
select test.ok((select jsonb_array_length(j -> 'research' -> 'consents') = 1 and j -> 'research' -> 'enrolment' = 'null'::jsonb
                       and jsonb_array_length(j -> 'research' -> 'exports_included_in') = 2
                       and j -> 'research' -> 'exports_included_in' -> 0 ->> 'data_sharing_agreement' = :'REF' from (select public.export_my_data() j) z),
  'Download my data has the research section: consents and the exports they were in');
reset role;
delete from auth.users where id = test.uid(2);
select test.ok((select count(*) from public.research_enrolments where user_id = test.uid(2)) + (select count(*) from public.research_consents where user_id = test.uid(2))
               + (select count(*) from public.research_inclusions where user_id = test.uid(2)) = 0, 'deleting an account deletes its research rows');
select test.ok((select count(*) from public.research_exports) = 3, 'export records hold no account and stay');

\echo '--- grants'
select test.ok(not has_table_privilege('authenticated', 'public.research_dataset', 'select') and not has_table_privilege('anon', 'public.research_dataset', 'select')
               and not has_table_privilege('authenticated', 'public.research_source', 'select') and not has_table_privilege('authenticated', 'public.research_exports', 'select'),
  'nobody reads the views or export records through the API');
select test.ok(not has_function_privilege('authenticated', 'public.research_study_id(uuid)', 'execute')
               and not has_function_privilege('anon', 'public.research_consent(text, text, boolean, text)', 'execute')
               and not has_function_privilege('authenticated', 'public.user_data_export_before_research(uuid)', 'execute'),
  'internal functions are not callable');
select test.ok(not has_table_privilege('authenticated', 'public.research_consents', 'insert,update,delete')
               and not has_table_privilege('authenticated', 'public.research_enrolments', 'insert,update,delete'), 'changes only through the functions');
