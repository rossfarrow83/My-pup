-- Checks the store readiness migrations on a local PostgreSQL: 0009_store.sql (reports about AI answers, the AI helper
-- consent kind, the App Review demo account reset) and 0010_moderator_alerts.sql (an email to the moderator, through
-- the outbox, when something is reported).
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, every migration and word-filter.sql, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e000000-0000-0000-0000-000000000001'
\set MOD '0e000000-0000-0000-0000-000000000002'
\set A   '0f000000-0000-0000-0000-000000000001'
\set B   '0f000000-0000-0000-0000-000000000002'
\set R   '0f000000-0000-0000-0000-000000000003'
\set ANS1 '7a7a7a7a-0000-4000-8000-000000000001'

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
grant all on test.ids to anon, authenticated, service_role;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- Ada is an admin, Mo a moderator; Alice and Bob use the app; the review demo account exists but has nothing yet.
insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'),
  (:'A', 'alice@example.com'), (:'B', 'bob@example.com'), (:'R', 'App.Review@trialrun.example');
insert into public.profiles (id, first_name, adult_confirmed) values (:'A', 'Alice', true), (:'B', 'Bob', true);
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');

\echo '--- AI helper consent (consents.kind ai_helper)'
set role authenticated;
select test.as_user(:'A');
insert into public.consents (kind, granted, wording) values ('ai_helper', true, 'I agree that my questions are sent to Anthropic to write the answers.');
insert into public.consents (kind, granted, wording) values ('ai_helper', false, 'Withdrawn in Me.');
select test.ok((select count(*) from public.consents where kind = 'ai_helper') = 2, 'a signed-in person records and withdraws the AI helper consent');
select test.expect_error($$ insert into public.consents (kind, granted, wording) values ('ai_whatever', true, 'x') $$, '23514', 'unknown consent kinds are still refused');
select test.expect_error($$ update public.consents set granted = true where kind = 'ai_helper' $$, '42501', 'consents stay append-only');
reset role;

\echo '--- reporting an AI answer'
set role anon;
select test.as_user('');
select test.expect_error($$ select * from public.ai_answer_reports $$, '42501', 'the public key cannot read AI reports');
select test.expect_error($$ insert into public.ai_answer_reports (reason, question, answer) values ('wrong', 'q', 'a') $$, '42501', 'or write them directly');
insert into test.ids values ('r1', public.report_ai_answer('harmful', 'Can my puppy eat grapes?', 'Yes, a few are fine.', 'Grapes are toxic to dogs.', :'ANS1', 'ok', 'eng'));
select test.ok(test.id('r1') ~ '^[A-Z0-9]{8}$', 'anyone can report an answer and gets a reference');
select test.ok(public.report_ai_answer('harmful', 'Can my puppy eat grapes?', 'Yes, a few are fine.', null, :'ANS1') = test.id('r1'), 'reporting the same answer again returns the same reference');
select test.expect_error($$ select public.report_ai_answer('rude', 'q', 'a') $$, 'invalid_input', 'unknown reasons are refused');
select test.expect_error($$ select public.report_ai_answer('wrong', '', 'a') $$, 'invalid_input', 'an empty question is refused');
select test.expect_error($$ select public.report_ai_answer('wrong', 'q', repeat('a', 6001)) $$, 'invalid_input', 'over-long answers are refused');
select test.expect_error($$ select public.report_ai_answer('wrong', 'q', 'a', repeat('n', 501)) $$, 'invalid_input', 'over-long notes are refused');
select test.expect_error($$ select public.report_ai_answer('wrong', 'q', 'a', null, 'not-an-id') $$, 'invalid_input', 'answer ids must look like ids');
select test.expect_error($$ select public.report_ai_answer('wrong', 'q', 'a', null, null, 'panic') $$, 'invalid_input', 'unknown safety flags are refused');
select test.expect_error($$ select public.admin_ai_reports() $$, '42501', 'the public key cannot list AI reports');
select test.expect_error($$ select public.review_demo_reset('app.review@trialrun.example') $$, '42501', 'or reset the review demo account');
reset role;
set role authenticated;
select test.as_user(:'B');
insert into test.ids values ('r2', public.report_ai_answer('wrong', 'How often should a puppy go out?', 'Once a day.', null, null, 'ok', 'sco'));
select test.expect_error($$ select public.admin_ai_reports() $$, 'not_admin', 'people who are not admins cannot list AI reports');
select test.expect_error($$ select public.review_demo_reset('app.review@trialrun.example') $$, '42501', 'or reset the review demo account');
reset role;
select test.ok((select reporter_id from public.ai_answer_reports where reference = test.id('r2')) = :'B'::uuid, 'a signed-in report records who sent it');
select test.ok((select reporter_id from public.ai_answer_reports where reference = test.id('r1')) is null, 'an anonymous report records nobody');
-- 20 a day per signed-in person
insert into public.ai_answer_reports (reporter_id, reason, question, answer) select :'B', 'other', 'q', 'a' from generate_series(1, 19);
set role authenticated;
select test.as_user(:'B');
select test.expect_error($$ select public.report_ai_answer('other', 'q', 'a') $$, 'too_many_reports', 'at most 20 reports a day per person');
reset role;
-- 100 an hour from people who are not signed in
insert into public.ai_answer_reports (reporter_id, reason, question, answer) select null, 'other', 'q', 'a' from generate_series(1, 99);
set role anon;
select test.as_user('');
select test.expect_error($$ select public.report_ai_answer('other', 'q', 'a') $$, 'too_many_requests', 'at most 100 an hour from people who are not signed in');
reset role;
delete from public.ai_answer_reports where question = 'q';

\echo '--- the admin console reads and closes AI reports'
-- the grapes answer was reported first (each check runs as one transaction, so the reports would share one now())
update public.ai_answer_reports set created_at = created_at - interval '1 millisecond' where reference = test.id('r1');
insert into test.ids select 'r1id', id::text from public.ai_answer_reports where reference = test.id('r1');
set role authenticated;
select test.as_user(:'MOD');
select test.ok(jsonb_array_length(public.admin_ai_reports('open')) = 2, 'a moderator sees the open AI reports');
select test.ok((public.admin_ai_reports('open') -> 0 ->> 'question') = 'Can my puppy eat grapes?' and (public.admin_ai_reports('open') -> 0 ->> 'answer_id') = :'ANS1', 'with the question, the answer and the answer id, oldest first');
select test.ok((public.admin_ai_reports('open') -> 0 ->> 'signed_in')::boolean = false and (public.admin_ai_reports('open') -> 1 ->> 'signed_in')::boolean = true, 'and whether the reporter was signed in (no account id)');
select test.ok(not (public.admin_ai_reports('open') -> 0 ? 'reporter_id'), 'the reporter''s account is not shown');
select test.expect_error(format($$ select public.admin_ai_report_action(%L, 'actioned', '') $$, test.id('r1id')), 'reason_required', 'closing a report needs a reason');
select test.expect_error(format($$ select public.admin_ai_report_action(%L, 'deleted', 'tidy') $$, test.id('r1id')), 'invalid_input', 'only actioned or reviewed');
select public.admin_ai_report_action(test.id('r1id')::uuid, 'actioned', 'Added grapes to the emergency phrases');
select test.ok(jsonb_array_length(public.admin_ai_reports('open')) = 1 and jsonb_array_length(public.admin_ai_reports('closed')) = 1, 'a closed report moves to the closed list');
select test.expect_error(format($$ select public.admin_ai_report_action(%L, 'reviewed', 'again') $$, test.id('r1id')), 'not_found', 'a closed report cannot be closed twice');
reset role;
select test.ok(exists (select 1 from public.admin_audit where action = 'ai_report_actioned' and actor_id = :'MOD' and reason = 'Added grapes to the emergency phrases'), 'closing is recorded in the audit log with the reason');

\echo '--- the App Review demo account'
set role service_role;
select test.ok(public.review_demo_reset('nobody@trialrun.example') is null, 'an address with no account resets nothing');
select test.ok(public.review_demo_reset('') is null and public.review_demo_reset(null) is null, 'nor does an empty one');
select test.ok(public.review_demo_reset(' app.review@TRIALRUN.example ') = :'R'::uuid, 'the service role resets the demo account, matched without case');
reset role;
select test.ok((select first_name from public.profiles where id = :'R') = 'Alex' and (select adult_confirmed from public.profiles where id = :'R'), 'the demo account gets a profile');
select test.ok((select state #>> '{pup,name}' from public.progress where user_id = :'R') = 'Biscuit'
           and (select state #>> '{learn,done,4}' from public.progress where user_id = :'R') = 'true'
           and (select state #>> '{onboard,done}' from public.progress where user_id = :'R') = 'true', 'and progress part-way along the road');
update public.progress set state = '{"v":1,"pup":{"name":"Changed"}}' where user_id = :'R';
set role service_role;
select public.review_demo_reset('app.review@trialrun.example');
reset role;
select test.ok((select state #>> '{pup,name}' from public.progress where user_id = :'R') = 'Biscuit', 'signing in again puts it back to the same state');
select test.ok((select count(*) from public.progress where user_id in (:'A', :'B')) = 0, 'nobody else''s progress is touched');

\echo '--- moderator alerts through the email outbox (0010)'
delete from public.scheduled_sends;
select test.ok(public.email_category('moderator_alert') = 'staff', 'moderator alerts are staff emails');
set role anon;
select test.as_user('');
select public.submit_concern('safeguarding', null, 'Someone asked a teenager for their phone number at a walk.', null);
reset role;
select test.ok((select count(*) from public.scheduled_sends where template = 'moderator_alert') = 1, 'a concern queues an alert');
select test.ok((select to_email is null and user_id is null from public.scheduled_sends where template = 'moderator_alert'), 'with no address in the database (the Worker adds MODERATOR_EMAIL)');
select test.ok((select vars ->> 'count' = '1' and vars ->> 'concern' = '1' from public.scheduled_sends where template = 'moderator_alert'), 'saying one concern is waiting');
select test.ok((select vars::text !~* 'teenager|phone' from public.scheduled_sends where template = 'moderator_alert'), 'and none of the report''s words');
set role authenticated;
select test.as_user(:'A');
select public.report_ai_answer('offensive', 'Why does my puppy bite?', 'Some answer.');
reset role;
insert into public.reports (reporter_id, reported_user_id, reason, kind) values (:'A', :'B', 'harassment', 'person');
select test.ok((select count(*) from public.scheduled_sends where template = 'moderator_alert') = 1, 'while an alert waits, new reports add to it instead of queuing more');
select test.ok((select vars ->> 'count' = '3' and vars ->> 'ai_answer' = '1' and vars ->> 'person' = '1' from public.scheduled_sends where template = 'moderator_alert'), 'its counts go up');

set role service_role;
create temp table claimed as select * from public.email_claim_due(50);
select test.ok((select count(*) from claimed where template = 'moderator_alert' and category = 'staff' and email is null) = 1, 'the Worker claims it, with no address from the database');
select public.email_mark(id, 'sent', 'log', 'msg-1') from claimed where template = 'moderator_alert';
reset role;
insert into public.reports (reporter_id, reported_user_id, reason, kind) values (:'B', :'A', 'spam', 'person');
select test.ok((select count(*) from public.scheduled_sends where template = 'moderator_alert' and status = 'pending') = 1, 'once sent, the next report queues a new alert');
-- No more than 20 alerts an hour.
update public.scheduled_sends set status = 'sent' where template = 'moderator_alert';
insert into public.scheduled_sends (template, ref, dedupe_key, status) select 'moderator_alert', 'x' || g, 'moderator_alert:test:' || g, 'sent' from generate_series(1, 19) g;
insert into public.reports (reporter_id, reported_user_id, reason, kind) values (:'B', :'A', 'other', 'person');
select test.ok((select count(*) from public.scheduled_sends where template = 'moderator_alert' and status = 'pending') = 0, 'after 20 alerts in an hour no more are queued');
select test.ok((select count(*) from public.reports) = 3, 'and the reports are still saved');
-- A failure while queuing never stops a report.
alter table public.scheduled_sends add constraint test_block check (template <> 'moderator_alert') not valid;
delete from public.scheduled_sends where template = 'moderator_alert';
insert into public.reports (reporter_id, reported_user_id, reason, kind) values (:'A', :'B', 'other', 'person');
select test.ok((select count(*) from public.reports) = 4, 'a report is saved even if its alert cannot be queued');
alter table public.scheduled_sends drop constraint test_block;
set role anon;
select test.expect_error($$ select public.queue_moderator_alert('concern', 'X') $$, '42501', 'the public key cannot queue alerts itself');
reset role;


-- 0020: waitlist.source (the Kickstarter page's launch sign-up, saved by the email Worker with the service role).
reset role;
insert into public.waitlist (email, marketing_consent, consent_wording, source) values ('kick@example.com', false, 'Yes please', 'kickstarter');
select test.ok((select source from public.waitlist where email = 'kick@example.com') = 'kickstarter', 'waitlist: a sign-up from the Kickstarter page keeps its source');
select test.expect_error($$ insert into public.waitlist (email, marketing_consent, consent_wording, source) values ('x@example.com', false, 'Yes', 'facebook') $$, '23514', 'waitlist: an unknown source is refused');
set role anon;
select test.expect_error($$ insert into public.waitlist (email, marketing_consent, consent_wording, source) values ('y@example.com', false, 'Yes', 'kickstarter') $$, '42501', 'waitlist: the public key cannot set source (only the Worker does)');
insert into public.waitlist (email, marketing_consent, consent_wording) values ('z@example.com', false, 'Yes');
reset role;
select test.ok((select source from public.waitlist where email = 'z@example.com') is null, 'waitlist: join.html sign-ups are saved as before, with no source');

\echo 'store checks passed'
