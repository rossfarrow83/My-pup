-- Checks 0053_research_heading.sql on a local PostgreSQL: the research data dictionary's heading names no product
-- ("# Research dataset: data dictionary", not the working name), and nothing else about admin_research_export changed:
-- still security definer with an empty search path, executable by signed-in people only (the public key cannot), admins
-- only inside (moderators and others get not_admin), the export records unreadable through the API (no grants, row-level
-- security unchanged), and the dictionary's hash in the manifest and the export record worked out from the new text.
-- Run with supabase/tests/run.sh. Every check raises an error when it fails, so the script stops at the first.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\set ADM '0e000000-0000-0000-0000-0000000005e1'
\set MOD '0e000000-0000-0000-0000-0000000005e2'
\set A   '0f000000-0000-0000-0000-0000000005e1'
\set REF 'DSA-PLACEHOLDER-053 (test fixture, no real partner)'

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
create function test.sha(t text) returns text language sql immutable as $$ select encode(extensions.digest(convert_to(t, 'UTF8'), 'sha256'), 'hex') $$;
grant execute on all functions in schema test to anon, authenticated, service_role;
create table test.kv (k text primary key, v jsonb);
grant all on test.kv to anon, authenticated, service_role;

\echo '--- the function as defined'
select test.ok((select position('# Research dataset: data dictionary' in pg_get_functiondef('public.admin_research_export(text, boolean)'::regprocedure)) > 0),
  'the heading is brand-neutral');
select test.ok((select position('Trial Run' in pg_get_functiondef('public.admin_research_export(text, boolean)'::regprocedure)) = 0),
  'and the working name is gone from the function');
select test.ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'public.admin_research_export(text, boolean)'::regprocedure),
  'still security definer, with an empty search path');
select test.ok(not has_function_privilege('anon', 'public.admin_research_export(text, boolean)', 'execute'), 'the public key cannot run it');
select test.ok(has_function_privilege('authenticated', 'public.admin_research_export(text, boolean)', 'execute'), 'signed-in people can call it (it checks for an admin inside)');
select test.ok(not exists (select 1 from information_schema.routine_privileges where specific_schema = 'public' and routine_name = 'admin_research_export'
                           and grantee = 'PUBLIC'), 'nothing granted to PUBLIC');
select test.ok(not has_table_privilege('authenticated', 'public.research_exports', 'select') and not has_table_privilege('anon', 'public.research_exports', 'select'),
  'the export records stay unreadable through the API');
select test.ok((select relrowsecurity from pg_class where oid = 'public.research_exports'::regclass), 'row-level security on the export records is still on');

\echo '--- ten consenting people, one staff member'
insert into auth.users (id, email) values (:'ADM', 'ada@example.test'), (:'MOD', 'mo@example.test'), (:'A', 'alice@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');
insert into auth.users (id, email) select test.uid(i), 'person' || i || '@example.test' from generate_series(1, 10) i;
insert into public.research_enrolments (user_id, version, age_band) select test.uid(i), 'research-1', '25-34' from generate_series(1, 10) i;

\echo '--- who can export'
set role anon;
select test.as_user('');
select test.expect_error(format('select public.admin_research_export(%L)', :'REF'), '42501', 'the public key cannot export');
set role authenticated;
select test.as_user(:'A');
select test.expect_error(format('select public.admin_research_export(%L)', :'REF'), 'not_admin', 'a signed-in person cannot');
select test.as_user(:'MOD');
select test.expect_error(format('select public.admin_research_export(%L)', :'REF'), 'not_admin', 'nor a moderator');
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_research_export('  ') $$, 'reason_required', 'an admin still needs the agreement reference');

\echo '--- the export and its dictionary'
insert into test.kv select 'e', public.admin_research_export(:'REF');
reset role;
create temporary table e as select v as j, v -> 'files' ->> 'data-dictionary.md' as dict, (v -> 'files' ->> 'manifest.json')::jsonb as m from test.kv where k = 'e';
select test.ok((select split_part(dict, E'\n', 1) = '# Research dataset: data dictionary' from e), 'the dictionary starts with the brand-neutral heading');
select test.ok((select position('Trial Run' in dict) = 0 from e), 'and does not name the working name anywhere');
select test.ok((select position(:'REF' in dict) > 0 and position('k = 10' in dict) > 0 and position('## Columns of research-data.csv' in dict) > 0 from e),
  'the rest of the dictionary is as before: the agreement, k, the columns');
select test.ok((select (j -> 'report' ->> 'rows')::integer = 10 from e), 'the ten people are in the file');
select test.ok((select m -> 'files' ->> 'data-dictionary.md' = test.sha(dict) and m ->> 'format' = 'trial-run-research-v1' from e),
  'the manifest''s hash is of the new text, and the format name is unchanged');
select test.ok((select x.dictionary_sha256 = test.sha(e.dict) from public.research_exports x, e where x.id = (e.j ->> 'export_id')::uuid),
  'the export record keeps the same hash');
select test.ok((select count(*) from public.admin_audit where action = 'research_export' and reason = :'REF') = 1, 'the export is in the audit log');
\echo 'All research heading (0053) checks passed.'
