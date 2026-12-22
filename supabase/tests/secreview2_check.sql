-- Checks 0048_secreview2.sql (docs/security-review-2.md) on a local PostgreSQL with Supabase's default privileges:
--   #31 launch_join() lets the public key add a sign-up only while the public key may still insert into the waitlist
--       itself (the "waitlist: anyone can join" policy and the insert grant); once the owner withdraws either (owner
--       action 4 of the first review), only the service role (the email Worker, after Turnstile) can. The waitlist's own
--       caps still apply through it.
--   #32 pilot survey answers: an admin's session reads no one's rows directly (free text included); the admin functions,
--       quotes only with E14 yes, still work; people still read their own.
-- Run with supabase/tests/run.sh. Every check raises an error when it fails, so the script stops at the first.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\set ADM '0e000000-0000-0000-0000-0000000000a8'
\set A   '0f000000-0000-0000-0000-0000000000a8'
\set B   '0f000000-0000-0000-0000-0000000000b8'
\set K1  '0c000000-0000-0000-0000-0000000000a8'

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
create table test.kv (k text primary key, v jsonb);
grant all on test.kv to anon, authenticated, service_role;
create function test.put(key text, val jsonb) returns void language sql as $$
  insert into test.kv values (key, val) on conflict (k) do update set v = excluded.v $$;
create function test.get(key text) returns jsonb language sql as $$ select v from test.kv where k = key $$;
create function test.form(email text) returns jsonb language sql as $$
  select jsonb_build_object('email', email, 'first_name', 'Sam', 'marketing_consent', false,
    'consent_wording', 'Yes, send me occasional emails with news, tips and offers from Trial Run. I can unsubscribe at any time.') $$;
create function test.rows(addr text) returns bigint language sql security definer as $$ select count(*) from public.waitlist w where lower(w.email) = lower($1) $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'A', 'alice@example.test'), (:'B', 'bob@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder');
insert into public.pilot_cohorts (id, label) values (:'K1', 'Cardiff puppy cohort');
insert into public.pilot_members (user_id, cohort_id) values (:'A', :'K1'), (:'B', :'K1');


\echo '--- #31 the catalogue'
select test.ok(has_function_privilege('anon', 'public.launch_join(jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.launch_join(jsonb)', 'execute'), 'the public key and the Worker may still call launch_join');
select test.ok(not has_function_privilege('anon', 'public.launch_join_unchecked(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.launch_join_unchecked(jsonb)', 'execute'), 'but not the unchecked join underneath it');
select test.ok(not has_function_privilege('anon', 'public.waitlist_public_insert_open(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.waitlist_public_insert_open(text)', 'execute'), 'or the helper');
select test.ok((select bool_and(p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c in ('search_path=""', 'search_path=')))
  from pg_proc p where p.oid = 'public.launch_join(jsonb)'::regprocedure), 'launch_join runs as its owner with an empty search_path');

\echo '--- #31 while the public key may join the waitlist itself (as shipped), launch_join works for it'
set role anon;
select test.as_user('');
select test.ok((public.launch_join(test.form('pat@example.test')) ->> 'code') ~ '^[A-HJ-NP-Z2-9]{10}$', 'a sign-up through the public key gets a code');
select test.ok(test.rows('pat@example.test') = 1, 'and the row is there');
select public.launch_join(test.form('pat@example.test'));
select public.launch_join(test.form('pat@example.test'));
select test.ok((public.launch_join(test.form('pat@example.test')) ->> 'code') ~ '^[A-HJ-NP-Z2-9]{10}$', 'a fourth try the same day still answers with a code');
select test.ok(test.rows('pat@example.test') = 3, 'but the waitlist''s own cap (3 a day per address) still applies through it');
reset role;

\echo '--- #31 owner action 4: the policy is dropped and the grant withdrawn'
drop policy "waitlist: anyone can join" on public.waitlist;
revoke insert on public.waitlist from anon, authenticated;
select test.ok(not public.waitlist_public_insert_open('anon') and not public.waitlist_public_insert_open('authenticated'), 'the public key may no longer insert');
set role anon;
select test.expect_error($$ select public.launch_join(test.form('quinn@example.test')) $$, 'not_allowed', 'then launch_join refuses the public key too');
select test.expect_error($$ insert into public.waitlist (email, consent_wording, marketing_consent) values ('quinn@example.test', 'x', false) $$, '42501', 'as a direct insert is refused');
reset role;
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.launch_join(test.form('quinn@example.test')) $$, 'not_allowed', 'and a signed-in session');
reset role;
select test.ok(test.rows('quinn@example.test') = 0, 'nothing was added, so no confirmation email is queued');
set role service_role;
select test.ok((public.launch_join(test.form('quinn@example.test')) ->> 'code') ~ '^[A-HJ-NP-Z2-9]{10}$', 'the email Worker (service role, after Turnstile) still adds sign-ups');
reset role;
select test.ok(test.rows('quinn@example.test') = 1, 'its row is there');

\echo '--- #31 withdrawing either one is enough'
grant insert (email, first_name, nation, plans_when, marketing_consent, consent_wording) on public.waitlist to anon, authenticated;
select test.ok(not public.waitlist_public_insert_open('anon'), 'the grant back without the policy: still closed');
set role anon;
select test.expect_error($$ select public.launch_join(test.form('rae@example.test')) $$, 'not_allowed', 'so launch_join refuses');
reset role;
create policy "waitlist: anyone can join" on public.waitlist for insert to anon, authenticated with check (true);
revoke insert on public.waitlist from anon, authenticated;
select test.ok(not public.waitlist_public_insert_open('anon'), 'the policy back without the grant: still closed');
set role anon;
select test.expect_error($$ select public.launch_join(test.form('rae@example.test')) $$, 'not_allowed', 'so launch_join refuses');
reset role;
grant insert (email, first_name, nation, plans_when, marketing_consent, consent_wording) on public.waitlist to anon, authenticated;
select test.ok(public.waitlist_public_insert_open('anon'), 'both back: open again');
set role anon;
select test.ok((public.launch_join(test.form('rae@example.test')) ->> 'code') ~ '^[A-HJ-NP-Z2-9]{10}$', 'and the public key can join again');
reset role;


\echo '--- #32 pilot survey answers'
set role authenticated;
select test.as_user(:'A');
insert into public.pilot_survey_responses (survey, answers, free_text, quote_consent) values ('exit', '{"E1":"puppy"}', '{"E11":"Alice would not want this quoted"}', 'no');
select test.as_user(:'B');
insert into public.pilot_survey_responses (survey, answers, free_text) values ('entry', '{"S1":"kitten"}', '{"S5":"Bob''s private worry"}');
insert into public.pilot_survey_responses (survey, answers, free_text, quote_consent) values ('exit', '{"E1":"kitten"}', '{"E12":"Bob is happy to be quoted"}', 'yes');
select test.ok((select count(*) from public.pilot_survey_responses) = 2, 'a person still reads their own rows');
select test.as_user(:'ADM');
select test.ok((select count(*) from public.pilot_survey_responses) = 0, 'an admin''s session reads no one''s rows directly');
select test.ok(not exists (select 1 from public.pilot_survey_responses where free_text::text ilike '%private worry%' or free_text::text ilike '%not want this quoted%'),
  'so free text from entry surveys and from people who said no to quotes cannot be read in bulk, unlogged');
select test.put('s', public.admin_pilot_surveys(null));
select test.ok(jsonb_array_length(test.get('s') -> 'rows') = 3, 'the Surveys section still has every row (choices only)');
select test.put('q', public.admin_pilot_survey_quotes('Weekly report'));
select test.ok(jsonb_array_length(test.get('q')) = 1 and test.get('q') -> 0 ->> 'text' = 'Bob is happy to be quoted', 'and the quotes are only those with E14 yes');
select test.ok((select count(*) from jsonb_array_elements(public.admin_pilot_report() -> 'surveys' -> 'cohorts') c where (c ->> 'exit')::int = 2) = 1,
  'the weekly report still counts them');
reset role;
select test.ok(not exists (select 1 from pg_policies p where p.tablename = 'pilot_survey_responses' and p.cmd = 'SELECT' and p.qual ilike '%admin%'),
  'no read policy on the table mentions the admin role');

\o
\echo 'secreview2_check: all checks passed'
