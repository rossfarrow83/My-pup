-- Checks 0043_pilot_surveys.sql on a local PostgreSQL: row-level security and grants (the public key has no access;
-- signed-in people insert only the answer columns, only while in a pilot group, and read and delete only their own rows;
-- nobody updates; admins, not moderators, read every row only through the functions, never directly: 0048), the
-- answers each question may take, free text kept apart and at most 1,000 characters, E14 as its own column on the exit
-- survey only, one row per person per survey, the admin Surveys section (no free text, respondents paired only within
-- one answer, the audit log), quotes only with consent and a reason, the weekly report's survey counts, Download my
-- data, deleting the account, the 12-month purge and the three usage statistics events. Run with
-- supabase/tests/run.sh. Every check raises an error when it fails.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\set ADM '0e000000-0000-0000-0000-0000000000a3'
\set MOD '0e000000-0000-0000-0000-0000000000a4'
\set A   '0f000000-0000-0000-0000-0000000000a3'
\set B   '0f000000-0000-0000-0000-0000000000a4'
\set C   '0f000000-0000-0000-0000-0000000000a5'
\set K1  '0c000000-0000-0000-0000-0000000000a3'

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
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'),
  (:'A', 'alice@example.test'), (:'B', 'bob@example.test'), (:'C', 'cai@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');
insert into public.pilot_cohorts (id, label) values (:'K1', 'Edinburgh rescue cohort');
insert into public.pilot_members (user_id, cohort_id) values (:'A', :'K1'), (:'C', :'K1');   -- Bob is not in the pilot

\echo '--- the catalogue: row-level security and grants'
select test.ok((select c.relrowsecurity from pg_class c where c.oid = 'public.pilot_survey_responses'::regclass), 'row-level security is on');
select test.ok(not has_table_privilege('anon', 'public.pilot_survey_responses', 'select,insert,update,delete,truncate,references,trigger')
  and not has_any_column_privilege('anon', 'public.pilot_survey_responses', 'select,insert,update,references'), 'the public key has no access at all');
select test.ok(has_table_privilege('authenticated', 'public.pilot_survey_responses', 'select,delete')
  and not has_table_privilege('authenticated', 'public.pilot_survey_responses', 'insert')
  and not has_any_column_privilege('authenticated', 'public.pilot_survey_responses', 'update'), 'signed-in people read and delete; no table-wide insert; no update');
select test.ok(has_column_privilege('authenticated', 'public.pilot_survey_responses', 'answers', 'insert')
  and has_column_privilege('authenticated', 'public.pilot_survey_responses', 'free_text', 'insert')
  and has_column_privilege('authenticated', 'public.pilot_survey_responses', 'quote_consent', 'insert')
  and not has_column_privilege('authenticated', 'public.pilot_survey_responses', 'user_id', 'insert')
  and not has_column_privilege('authenticated', 'public.pilot_survey_responses', 'cohort_id', 'insert')
  and not has_column_privilege('authenticated', 'public.pilot_survey_responses', 'created_at', 'insert'), 'they insert only the answer columns, never the account, group or saved time');
select test.ok(not has_function_privilege('anon', 'public.admin_pilot_surveys(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_pilot_survey_quotes(text)', 'execute')
  and not has_function_privilege('anon', 'public.pilot_survey_valid(text, jsonb, jsonb, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.pilot_survey_purge()', 'execute')
  and not has_function_privilege('authenticated', 'public.pilot_survey_before_insert()', 'execute')
  and not has_function_privilege('authenticated', 'public.admin_pilot_report_before_surveys()', 'execute')
  and not has_function_privilege('authenticated', 'public.user_data_export_before_surveys(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.user_data_export(uuid)', 'execute'), 'the purge, the trigger, the wrapped report and the export are not callable');
select test.ok((select props from public.analytics_catalogue where event = 'survey_completed') = '{"survey": "id", "questions": "int"}'::jsonb
  and (select count(*) from public.analytics_catalogue where event in ('survey_shown', 'survey_started', 'survey_completed')) = 3,
  'the three usage statistics events carry the survey and its question count only');

\echo '--- the public key'
set role anon;
select test.as_user('');
select test.expect_error($$ select * from public.pilot_survey_responses $$, '42501', 'the public key cannot read answers');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('entry', '{}') $$, '42501', 'or send any');
select test.expect_error($$ select public.admin_pilot_surveys(null) $$, '42501', 'or open the admin section');
reset role;

\echo '--- a pilot participant sends the entry survey'
set role authenticated;
select test.as_user(:'A');
insert into public.pilot_survey_responses (survey, answers, free_text, locale, started_at, completed_at) values ('entry',
  '{"S1":"puppy","S2":"yes","S2_days":12,"S3":"no","S6":{"toilet":2,"nights":1,"alone":3,"body":2,"vet":4,"safe":3}}',
  '{"S4":"Feel ready for nights","S5":"Crying at night"}', 'en', now() - interval '6 minutes', now());
select test.ok((select count(*) from public.pilot_survey_responses) = 1, 'it is saved, and she reads it back');
select test.ok((select user_id = :'A'::uuid and cohort_id = :'K1'::uuid and created_at <= now() from public.pilot_survey_responses), 'the account and pilot group come from the server');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('entry', '{"S1":"kitten"}') $$, '23505', 'one entry survey per person');
select test.expect_error($$ insert into public.pilot_survey_responses (user_id, survey, answers) values ('0f000000-0000-0000-0000-0000000000a5', 'exit', '{}') $$, '42501', 'she cannot send for someone else');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers, cohort_id) values ('exit', '{}', '0c000000-0000-0000-0000-0000000000a3') $$, '42501', 'or choose the group');
select test.expect_error($$ update public.pilot_survey_responses set answers = '{"S1":"kitten"}' $$, '42501', 'nobody changes a row once sent');

\echo '--- the answers each question may take'
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('exit', '{"E5":"maybe"}') $$, '23514', 'a choice the question does not offer is refused');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('exit', '{"E6":{"toilet":6}}') $$, '23514', 'a confidence outside 1 to 5');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('exit', '{"E6":{"cooking":3}}') $$, '23514', 'a topic that is not on the list');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('exit', '{"S1":"puppy"}') $$, '23514', 'an entry question in the exit survey');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('exit', '{"E7":"free text among the choices"}') $$, '23514', 'free text among the choices');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('exit', '{"E14":"yes"}') $$, '23514', 'E14 only as its own column');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers, free_text) values ('exit', '{}', jsonb_build_object('E7', repeat('x', 1001))) $$, '23514', 'free text over 1,000 characters');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers, free_text) values ('exit', '{}', '{"S4":"wrong survey"}') $$, '23514', 'free text from the other survey');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers, free_text) values ('exit', '{}', '{"E7":""}') $$, '23514', 'empty free text');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('exit', '{"E4":{"sim":"loved it"}}') $$, '23514', 'an enjoyment that is not 1 to 5 or "not tried"');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('final', '{}') $$, '23514', 'a survey that does not exist');
reset role;
select test.ok(not public.pilot_survey_valid('entry', '{}', '{}', 'yes'), 'quote consent is never on the entry survey');
select test.ok(public.pilot_survey_valid('exit', '{"E4":{"sim":"not_tried","test":5},"E9":"only_one","E10":"household","E3":"other"}', '{"E3_other":"Moved house"}', 'no'),
  'the exit survey''s own answers, "not tried", "only one of us" and Other with its words are accepted');
select test.ok(public.pilot_survey_valid('entry', '{}', '{}', null) and public.pilot_survey_valid('exit', '{}', '{}', null), 'every question can be skipped');

set role authenticated;
select test.as_user(:'A');
insert into public.pilot_survey_responses (survey, answers, free_text, quote_consent, completed_at) values ('exit',
  '{"E1":"puppy","E2":"all","E4":{"lessons":5,"sim":4,"test":"not_tried"},"E5":"definitely","E6":{"toilet":4,"nights":3,"alone":4,"body":4,"vet":5,"safe":4},"E8":"probably","E9":"only_one","E10":"learner"}',
  '{"E7":"Crate before bed","E11":"The price"}', 'yes', now() + interval '3 days');
select test.ok((select completed_at <= now() + interval '1 day' from public.pilot_survey_responses where survey = 'exit'), 'a finish time from the future is replaced by the server''s');

\echo '--- people outside the pilot, and other people''s rows'
select test.as_user(:'B');
select test.expect_error($$ insert into public.pilot_survey_responses (survey, answers) values ('entry', '{"S1":"puppy"}') $$, '42501', 'someone not in a pilot group cannot send a survey');
select test.ok((select count(*) from public.pilot_survey_responses) = 0, 'and sees nobody else''s answers');
select test.as_user(:'C');
insert into public.pilot_survey_responses (survey, answers, free_text, quote_consent) values ('exit',
  '{"E5":"not_sure","E8":"probably_not","E9":"definitely_not","E10":"neither"}', '{"E13":"Shorter lessons please"}', 'no');
insert into public.pilot_survey_responses (survey, answers, free_text) values ('entry', '{"S1":"kitten"}', '{"S5":"A private worry"}');
select test.ok((select count(*) from public.pilot_survey_responses) = 2, 'Cai sees only his own two rows');
delete from public.pilot_survey_responses where user_id = :'A';
select test.as_user(:'A');
select test.ok((select count(*) from public.pilot_survey_responses) = 2, 'and cannot delete Alice''s');
select test.as_user(:'MOD');
select test.ok((select count(*) from public.pilot_survey_responses) = 0, 'a moderator reads none');
select test.expect_error($$ select public.admin_pilot_surveys(null) $$, 'not_admin', 'and cannot open the Surveys section');
select test.expect_error($$ select public.admin_pilot_survey_quotes('Weekly report') $$, 'not_admin', 'or the quotes');

\echo '--- the admin Surveys section'
select test.as_user(:'ADM');
select test.ok((select count(*) from public.pilot_survey_responses) = 0, 'an admin''s session reads no one''s rows directly, free text included (0048, finding 32): only through the functions below');
select test.put('s', public.admin_pilot_surveys(null));
select test.ok(jsonb_array_length(test.get('s') -> 'rows') = 4, 'the section has every row');
select test.ok(not exists (select 1 from jsonb_array_elements(test.get('s') -> 'rows') r where r ? 'free_text' or r ? 'user_id' or r::text ilike '%private worry%' or r::text ilike '%crate before bed%'),
  'with no free text and no account');
select test.ok((select count(distinct r ->> 'respondent') from jsonb_array_elements(test.get('s') -> 'rows') r) = 2
  and (select count(distinct r ->> 'survey') from jsonb_array_elements(test.get('s') -> 'rows') r group by r ->> 'respondent' limit 1) = 2,
  'one respondent number per person, pairing their entry and exit');
select test.ok((select bool_and((r ->> 'cohort') = 'Edinburgh rescue cohort') from jsonb_array_elements(test.get('s') -> 'rows') r), 'with the pilot group''s name');
select test.ok((select count(*) from jsonb_array_elements(test.get('s') -> 'rows') r where (r ->> 'has_free_text')::boolean) = 4, 'and whether text was written');
select test.ok(exists (select 1 from public.admin_audit a where a.action = 'pilot_surveys_viewed' and a.actor_id = :'ADM'), 'opening it is in the audit log');
select test.expect_error($$ select public.admin_pilot_survey_quotes('') $$, 'reason_required', 'quotes need a reason');
select test.put('q', public.admin_pilot_survey_quotes('Investor update, December'));
select test.ok(jsonb_array_length(test.get('q')) = 2 and (test.get('q'))::text ilike '%crate before bed%' and (test.get('q'))::text not ilike '%shorter lessons%'
  and (test.get('q'))::text not ilike '%private worry%' and (test.get('q'))::text not ilike '%feel ready%',
  'quotes come only from exit surveys with E14 yes: not from a no, nor from entry surveys');
select test.ok(exists (select 1 from public.admin_audit a where a.action = 'pilot_survey_quotes_viewed' and a.reason = 'Investor update, December' and (a.detail ->> 'rows')::integer = 2),
  'reading quotes is in the audit log with the reason and the number of rows');
select public.admin_pilot_survey_export('answers', 4, 'Weekly report');
select test.ok(exists (select 1 from public.admin_audit a where a.action = 'export_pilot_survey_answers' and (a.detail ->> 'rows')::integer = 4), 'a CSV download is in the audit log');
select test.expect_error($$ select public.admin_pilot_survey_export('free_text', 4, 'Weekly report') $$, 'invalid_input', 'only answers or quotes can be exported');
select test.put('r', public.admin_pilot_report());
select test.ok((test.get('r') #>> '{surveys,cohorts,0,entry}')::integer = 2 and (test.get('r') #>> '{surveys,cohorts,0,exit}')::integer = 2
  and (test.get('r') #>> '{surveys,cohorts,0,both}')::integer = 2 and (test.get('r') #>> '{surveys,no_cohort,entry}')::integer = 0,
  'the weekly report counts entry, exit and both per group');
select test.ok(jsonb_array_length(test.get('r') -> 'cohorts') = 1 and (test.get('r') #>> '{cohorts,0,joined}')::integer = 2, 'and the report is otherwise as before');
reset role;

\echo '--- Download my data, the purge and deleting the account'
select test.ok((public.user_data_export(:'A') -> 'pilot_surveys')::text ilike '%crate before bed%'
  and jsonb_array_length(public.user_data_export(:'A') -> 'pilot_surveys') = 2
  and (public.user_data_export(:'A') #>> '{pilot_surveys,1,quote_consent}') = 'yes', 'Download my data has her answers, free text and quote consent');
set role authenticated;
select test.as_user(:'A');
select test.ok((public.export_my_data() -> 'pilot_surveys') is not null, 'through export_my_data too');
reset role;
update public.pilot_survey_responses set created_at = now() - interval '13 months' where user_id = :'C' and survey = 'entry';
set role authenticated;
select test.as_user(:'A');
delete from public.pilot_survey_responses where survey = 'exit';
insert into public.pilot_survey_responses (survey, answers) values ('exit', '{"E5":"probably"}');
reset role;
select test.ok(not exists (select 1 from public.pilot_survey_responses where user_id = :'C' and survey = 'entry')
  and exists (select 1 from public.pilot_survey_responses where user_id = :'C' and survey = 'exit'), 'answers older than 12 months go when answers are next sent; newer ones stay');
select test.ok((select count(*) from public.pilot_survey_responses where user_id = :'A') = 2, 'she deleted her exit survey and sent it again');
delete from auth.users where id = :'A';
select test.ok(not exists (select 1 from public.pilot_survey_responses where user_id = :'A'), 'deleting the account deletes the answers');
delete from public.pilot_members where user_id = :'C';
select test.ok(exists (select 1 from public.pilot_survey_responses where user_id = :'C'), 'leaving the pilot group keeps answers already sent (they can delete them)');

\o
\echo 'pilot_surveys_check: all checks passed'
