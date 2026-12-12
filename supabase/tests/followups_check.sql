-- Checks the grants of 0039_followups.sql with Supabase's default privileges applied first (run.sh "fresh defaults"),
-- as a real project has them. The rules themselves are checked in partners2_check.sql (partner code counts with
-- "fewer than 5", bulk invites left out of the hourly single-invite limit) and referrals_check.sql.
-- No tables are added by 0039, so there is no row-level security to check here.

\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on

create schema test;
create function test.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;

\echo '--- 0039 grants'
select test.ok(not has_function_privilege('anon', 'public.partners2_code_counts(uuid)', 'execute'), 'the public key cannot run partners2_code_counts');
select test.ok(has_function_privilege('authenticated', 'public.partners2_code_counts(uuid)', 'execute'), 'signed-in people can (it checks membership itself)');
select test.ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.partners2_code_counts(uuid)'::regprocedure),
  'it is SECURITY DEFINER with an empty search_path');
select test.ok(not has_function_privilege('anon', 'public.partner_code_counts(uuid)', 'execute')
               and not has_function_privilege('authenticated', 'public.partner_code_counts(uuid)', 'execute'), '0033''s exact counts: nobody through the API');
select test.ok(not has_function_privilege('anon', 'public.create_partner_invite(uuid, text, text, boolean)', 'execute')
               and has_function_privilege('authenticated', 'public.create_partner_invite(uuid, text, text, boolean)', 'execute'),
  'create_partner_invite keeps 0004''s grants (signed-in people only)');
select test.ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.create_partner_invite(uuid, text, text, boolean)'::regprocedure),
  'and stays SECURITY DEFINER with an empty search_path');
\echo 'followups: all checks passed'
