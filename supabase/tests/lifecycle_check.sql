-- Checks the lifecycle messages (0031_lifecycle.sql) on a local PostgreSQL, with Supabase's default grants.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, supabase-defaults.sql, then every migration, then this
-- file, from the repository root). Every check raises an error when it fails, so the script stops at the first problem.
--
-- Covers: who can read and change what (RLS and grants: the public key nothing, people only their own row and only
-- through the functions, the Worker its own functions, admins counts only); the plan in SQL matches
-- www/content/en/lifecycle.json; turning emails on needs the consent wording and is recorded; the daily queue (only
-- people who opted in, not suppressed, one email per run, countdown first, never twice); the caps (2 a week, one nudge
-- a week counting the "carry on" reminders, none after 3 ignored); stop conditions (milestones, a changed date, a step
-- turned off) cancel what waits; the marketing-type email needs marketing consent; the Worker's claim decides again;
-- off and the unsubscribe link delete the row; the download has a "lifecycle" section; the admin counts carry no ids.
-- All fixtures are made up (@example.test).

\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\set ADM '0e310000-0000-0000-0000-000000000001'
\set MOD '0e310000-0000-0000-0000-000000000002'
\set A   '0e320000-0000-0000-0000-000000000001'
\set B   '0e320000-0000-0000-0000-000000000002'
\set C   '0e320000-0000-0000-0000-000000000003'
\set D   '0e320000-0000-0000-0000-000000000004'
\set E   '0e320000-0000-0000-0000-000000000005'
\set F   '0e320000-0000-0000-0000-000000000006'
\set G   '0e320000-0000-0000-0000-000000000007'
\set H   '0e320000-0000-0000-0000-000000000008'
\set W 'Yes, email me about my progress and the day my puppy comes home. I can turn these emails off at any time.'
\set plan `tr -d '\n' < www/content/en/lifecycle.json`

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
create function test.ok(cond boolean, label text, detail text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL % (%)', label, left(coalesce(detail, 'null'), 800); end if;
  raise notice 'ok   %', label;
end $$;
create function test.as_user(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false) $$;
-- What waits in the outbox for someone, as "template:status" sorted (security definer: the tests read it as anyone).
create function test.rows(u uuid) returns text language sql security definer set search_path = '' as $$
  select coalesce(string_agg(s.template || ':' || s.status, ',' order by s.template, s.status), '') from public.scheduled_sends s
  where s.user_id = u and s.template like 'lifecycle%' $$;
create function test.why(u uuid, tpl text) returns text language sql security definer set search_path = '' as $$
  select s.last_error from public.scheduled_sends s where s.user_id = u and s.template = tpl order by s.created_at desc limit 1 $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email, created_at) values
  (:'ADM', 'admin1@example.test', now() - interval '90 days'), (:'MOD', 'moderator1@example.test', now() - interval '90 days'),
  (:'A', 'person1@example.test', now() - interval '4 days'),    -- signed up 4 days ago: the stop 1 nudge is due
  (:'B', 'person2@example.test', now() - interval '4 days'),    -- the same, but never opts in
  (:'C', 'person3@example.test', now() - interval '4 days'),    -- a puppy day in a week
  (:'D', 'person4@example.test', now() - interval '4 days'),    -- suppressed address
  (:'E', 'person5@example.test', now() - interval '60 days'),   -- puppy day 3 days ago (the marketing-type email)
  (:'F', 'person6@example.test', now() - interval '4 days'),    -- just had a "carry on" reminder
  (:'G', 'person7@example.test', now() - interval '4 days'),    -- ignored three nudges (earlier "carry on" reminders)
  (:'H', 'person8@example.test', now() - interval '1 day');     -- too soon for the nudge
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Test admin'), (:'MOD', 'moderator', 'Test moderator');

\echo '--- the plan in SQL is the plan in www/content/en/lifecycle.json'
create temp table planfile as select (:'plan')::jsonb as j;
grant select on planfile to authenticated;
select test.ok((select array(select x ->> 'id' from planfile, jsonb_array_elements(j -> 'items') x) = public.lifecycle_steps() from planfile),
  'the same steps, in the same order');
select test.ok((select (j -> 'rules' ->> 'nudgeGapDays') = (public.lifecycle_email_plan() -> 'rules' ->> 'nudgeGapDays')
                   and (j -> 'rules' ->> 'stopAfterIgnored') = (public.lifecycle_email_plan() -> 'rules' ->> 'stopAfterIgnored')
                   and (j -> 'rules' ->> 'maxEmailsPerWeek') = (public.lifecycle_email_plan() -> 'rules' ->> 'maxEmailsPerWeek')
                   and (j -> 'rules' ->> 'otherNudges') = (public.lifecycle_email_plan() -> 'rules' ->> 'otherNudges') from planfile),
  'the same rules (one nudge a week, none after 3 ignored, 2 emails a week, the "carry on" reminders count as nudges)');
create temp table file_emails as
  select jsonb_build_object('step', i ->> 'id', 'template', e ->> 'template', 'type', e ->> 'type', 'kind', e ->> 'kind', 'from', e ->> 'from',
                            'delayDays', (e ->> 'delayDays')::integer, 'windowDays', (e ->> 'windowDays')::integer) as x
  from planfile, jsonb_array_elements(j -> 'items') i, jsonb_array_elements(coalesce(i -> 'emails', '[]')) e where coalesce((e ->> 'existing')::boolean, false) = false;
create temp table sql_emails as
  select jsonb_build_object('step', e ->> 'step', 'template', e ->> 'template', 'type', e ->> 'type', 'kind', e ->> 'kind', 'from', e ->> 'from',
                            'delayDays', (e ->> 'delayDays')::integer, 'windowDays', (e ->> 'windowDays')::integer) as x
  from jsonb_array_elements(public.lifecycle_email_plan() -> 'emails') e;
select test.ok((select count(*) from file_emails) = 5 and not exists (select x from file_emails except select x from sql_emails)
               and not exists (select x from sql_emails except select x from file_emails),
  'the same five emails with the same type, kind, start, delay and window',
  (select string_agg(x::text, ' ') from (select x from file_emails except select x from sql_emails) z));
select test.ok(array(select e ->> 'template' from jsonb_array_elements(public.lifecycle_email_plan() -> 'emails') e order by 1)
               = array(select t from unnest(public.lifecycle_templates()) t order by 1), 'lifecycle_templates() lists them');
select test.ok((select bool_and(public.email_category(t) = 'lifecycle') from unnest(public.lifecycle_templates()) t)
               and public.email_category('welcome') = 'service' and public.email_category('campaign_live') = 'marketing'
               and public.email_category('checkin_due') = 'checkins' and public.email_category('stalled_1') = 'reminders',
  'they are in their own email category, and the earlier ones are unchanged');

\echo '--- the public key: nothing'
set role anon;
select test.expect_error($$ select * from public.lifecycle_settings $$, '42501', 'the public key cannot read the settings');
select test.expect_error($$ select public.lifecycle_set(true, '{}', null, 'x', 'lc-1', 'en') $$, '42501', 'or turn emails on');
select test.expect_error($$ select public.lifecycle_queue_due() $$, '42501', 'or queue emails');
select test.expect_error(format('select public.lifecycle_emails_off(%L)', :'A'), '42501', 'or turn someone''s emails off');
select test.expect_error($$ select public.admin_lifecycle_stats() $$, '42501', 'or read the counts');
select test.expect_error($$ select public.lifecycle_email_plan() $$, '42501', 'or the helpers');
reset role;

\echo '--- signed in: only through the functions, only their own'
set role authenticated;
select test.as_user(:'A');
select test.expect_error(format($$ insert into public.lifecycle_settings (user_id, wording, version) values (%L, %L, 'lc-1') $$, :'A', :'W'), '42501', 'nobody writes the table directly');
select test.expect_error(format($$ select public.lifecycle_allowed(%L, 'lifecycle_first_stop') $$, :'A'), '42501', 'or runs the rules for someone');
select test.expect_error($$ select public.lifecycle_queue_due() $$, '42501', 'or the daily queue');
select test.expect_error(format('select public.lifecycle_emails_off(%L)', :'B'), '42501', 'or the unsubscribe function (the Worker''s alone)');
select test.expect_error(format('select public.lifecycle_tidy(%L)', :'B'), '42501', 'or the tidy-up');
select test.expect_error($$ select public.lifecycle_set(true, '{}', null, 'too short', 'lc-1', 'en') $$, 'invalid_input', 'on needs the consent wording as shown');
select test.expect_error(format($$ select public.lifecycle_set(true, '{nope}', null, %L, 'lc-1', 'en') $$, :'W'), 'invalid_input', 'only known steps can be turned off');
select test.expect_error(format($$ select public.lifecycle_set(true, '{}', current_date + 400, %L, 'lc-1', 'en') $$, :'W'), 'invalid_input', 'a puppy day at most a year ahead');
select test.expect_error(format($$ select public.lifecycle_set(true, '{}', null, %L, 'Version 1!', 'en') $$, :'W'), 'invalid_input', 'and a plain version');
select test.ok(public.lifecycle_mine() is null, 'nothing is held before they opt in');
select test.ok(public.lifecycle_note(array['first_stop']) = false, 'and milestones are not kept for someone who has not opted in');
select test.ok((select public.lifecycle_set(true, '{}', null, :'W', 'lc-1', 'en') ->> 'emails') = 'true', 'Alice turns lifecycle emails on');
select test.ok((select count(*) from public.lifecycle_settings) = 1, 'she reads her own row');
select test.expect_error(format($$ update public.lifecycle_settings set steps_off = '{}' where user_id = %L $$, :'A'), '42501', 'but cannot change it directly');
select test.as_user(:'C');
select public.lifecycle_set(true, '{}', current_date + 7, :'W', 'lc-1', 'en');
select test.ok((select count(*) from public.lifecycle_settings) = 1 and (select user_id from public.lifecycle_settings) = :'C', 'Carol sees only her own row');
select test.as_user(:'D'); select public.lifecycle_set(true, '{}', null, :'W', 'lc-1', 'cy');
select test.as_user(:'E'); select public.lifecycle_set(true, '{}', current_date + 1, :'W', 'lc-1', 'en');   -- (moved to 3 days ago below)
select test.as_user(:'F'); select public.lifecycle_set(true, '{}', null, :'W', 'lc-1', 'en');
select test.as_user(:'G'); select public.lifecycle_set(true, '{test_ready}', null, :'W', 'lc-1', 'en');
select test.as_user(:'H'); select public.lifecycle_set(true, '{}', null, :'W', 'lc-1', 'de');
select test.as_user(:'B');
select test.ok(public.lifecycle_mine() is null, 'Bob never opted in');
reset role;
select test.ok((select wording = :'W' and version = 'lc-1' and consented_at is not null from public.lifecycle_settings where user_id = :'A'),
  'the consent wording, its version and when are kept');
select test.ok((select count(*) from public.email_events where category = 'lifecycle' and event = 'preferences' and detail ->> 'lifecycle' = 'true') = 7,
  'turning them on is recorded (address hash only)');

\echo '--- the daily queue'
update public.lifecycle_settings set arrival_date = current_date - 3 where user_id = :'E';   -- Erin's puppy day was 3 days ago
insert into public.email_suppression (email_hash, reason, note) values (public.email_hash('person4@example.test'), 'hard_bounce', 'test');
-- F had a "carry on" reminder yesterday: it counts as a nudge.
insert into public.scheduled_sends (template, user_id, dedupe_key, status, sent_at) values ('stalled_1', :'F', 'stalled_1:F', 'sent', now() - interval '1 day');
-- G: three nudges sent weeks ago, nothing saved in the app since.
insert into public.progress (user_id, state) values (:'G', '{}');
set session_replication_role = replica;   -- (the updated_at trigger would set it to now)
update public.progress set updated_at = now() - interval '50 days' where user_id = :'G';
set session_replication_role = origin;
insert into public.scheduled_sends (template, user_id, dedupe_key, status, sent_at, created_at)
  select t, :'G', t || ':G', 'sent', now() - (i * 10 || ' days')::interval, now() - (i * 10 || ' days')::interval
  from (values ('stalled_1', 3), ('stalled_2', 2), ('stalled_3', 1)) v(t, i);
set role service_role;
select test.ok(public.lifecycle_queue_due() = 2, 'the first run queues two emails');
reset role;
select test.ok(test.rows(:'A') = 'lifecycle_first_stop:pending', 'Alice: the stop 1 nudge (4 days after signing up)', test.rows(:'A'));
select test.ok(test.rows(:'C') = 'lifecycle_week:pending', 'Carol: the countdown first (a week to go), and one email per run', test.rows(:'C'));
select test.ok((select vars ->> 'date' = (current_date + 7)::text and expires_at <= now() + interval '2 days' and locale = 'en'
                from public.scheduled_sends where user_id = :'C' and template = 'lifecycle_week'), 'queued for that date, expiring in 2 days');
select test.ok(test.rows(:'B') = '', 'Bob gets nothing: he never opted in');
select test.ok(test.rows(:'D') = '', 'nothing for a suppressed address');
select test.ok(test.rows(:'E') = '', 'Erin: the email after puppy day is marketing-type, and she has not agreed to marketing');
select test.ok(test.rows(:'F') = '', 'Frank: a "carry on" reminder yesterday, so no nudge this week');
select test.ok(test.rows(:'G') = '', 'Gwen: three nudges ignored, so no more');
select test.ok(test.rows(:'H') = '', 'Huw: too soon (1 day after signing up)');
set role service_role;
select public.lifecycle_queue_due();
reset role;
select test.ok(test.rows(:'A') = 'lifecycle_first_stop:pending', 'running again never queues the same email twice', test.rows(:'A'));
select test.ok(test.rows(:'C') = 'lifecycle_first_stop:pending,lifecycle_week:pending', 'Carol''s stop 1 nudge follows on the next run (2 a week at most)', test.rows(:'C'));
set role service_role;
select test.ok(public.lifecycle_queue_due() = 0, 'a third run queues nothing new');
reset role;

\echo '--- marketing-type: only with marketing consent'
insert into public.email_preferences (email_hash, user_id, marketing, marketing_wording, marketing_source, marketing_at)
  values (public.email_hash('person5@example.test'), :'E', true, 'Yes, send me occasional emails with news, tips and offers.', 'app', now());
set role service_role;
select public.lifecycle_queue_due();
reset role;
select test.ok(test.rows(:'E') = 'lifecycle_arrival:pending', 'with recorded marketing consent, Erin gets the email after puppy day', test.rows(:'E'));

\echo '--- the Worker''s claim decides again'
set role authenticated;
select test.as_user(:'C');
select public.lifecycle_set(true, '{first_stop}', current_date + 7, :'W', 'lc-1', 'en');   -- Carol turns the stop 1 nudge off
reset role;
select test.ok(test.rows(:'C') = 'lifecycle_first_stop:cancelled,lifecycle_week:pending' and test.why(:'C', 'lifecycle_first_stop') = 'lifecycle_step_off',
  'turning a step off cancels what waits for it', test.rows(:'C'));
update public.email_preferences set marketing = false, marketing_wording = null, marketing_source = null, marketing_at = null where user_id = :'E';
set role service_role;
create temp table claim as select * from public.email_claim_due(25);
reset role;
select test.ok((select count(*) from claim where template like 'lifecycle%') = 3, 'the Worker claims the three waiting lifecycle emails', (select string_agg(template, ',') from claim));
select test.ok((select category = 'lifecycle' and reminders and not passed and vars = '{"days": "7"}'::jsonb and email = 'person3@example.test'
                from claim where template = 'lifecycle_week'), 'the countdown may go: only the number of days, no date', (select row_to_json(claim)::text from claim where template = 'lifecycle_week'));
select test.ok((select reminders and not passed and vars = '{}'::jsonb from claim where template = 'lifecycle_first_stop'), 'Alice''s nudge may go');
select test.ok((select not reminders and not marketing and vars ->> 'skip' = 'no_consent' from claim where template = 'lifecycle_arrival'),
  'Erin withdrew marketing consent after it was queued: the claim says it may not go');
update public.scheduled_sends set status = 'sent', sent_at = now() where template like 'lifecycle%' and status = 'sending' and user_id in (:'A', :'C');
update public.scheduled_sends set status = 'skipped', last_error = 'no_consent' where template like 'lifecycle%' and status = 'sending' and user_id = :'E';

\echo '--- the caps'
-- Alice's test is ready (reported 3 days ago): the nudge for it waits, she had a nudge today.
update public.lifecycle_settings set test_ready_at = now() - interval '3 days' where user_id = :'A';
select test.ok(public.lifecycle_allowed(:'A', 'lifecycle_test_ready') = 'gap', 'one nudge a week: Alice''s test-ready nudge waits');
update public.scheduled_sends set sent_at = now() - interval '8 days', created_at = now() - interval '8 days' where user_id = :'A' and template = 'lifecycle_first_stop';
select test.ok(public.lifecycle_allowed(:'A', 'lifecycle_test_ready') is null, 'a week later it may go');
-- Carol: a week email sent; a second lifecycle email this week is fine, a third is not.
update public.lifecycle_settings set arrival_date = current_date + 1 where user_id = :'C';
select test.ok(public.lifecycle_allowed(:'C', 'lifecycle_tomorrow') is null, 'Carol''s "tomorrow" email may go (2 in a week)');
insert into public.scheduled_sends (template, user_id, dedupe_key, status, sent_at) values ('lifecycle_test_ready', :'C', 'x:C', 'sent', now());
select test.ok(public.lifecycle_allowed(:'C', 'lifecycle_tomorrow') = 'cap', 'but not a third lifecycle email in the same 7 days');
delete from public.scheduled_sends where dedupe_key = 'x:C';
update public.lifecycle_settings set arrival_date = current_date + 7 where user_id = :'C';
-- Gwen: one more save in the app since, and she is no longer "ignoring".
select test.ok(public.lifecycle_allowed(:'G', 'lifecycle_first_stop') = 'ignored', 'three ignored nudges: no more');
update public.progress set updated_at = now() where user_id = :'G';
select test.ok(public.lifecycle_allowed(:'G', 'lifecycle_first_stop') is distinct from 'ignored', 'until she saves something in the app again');

\echo '--- stop conditions'
set role authenticated;
select test.as_user(:'H');
select test.ok(public.lifecycle_note(array['first_stop', 'test_ready']), 'Huw reports stop 1 done and his test ready');
select test.expect_error($$ select public.lifecycle_note(array['hacked']) $$, 'invalid_input', 'only known milestones');
reset role;
update auth.users set created_at = now() - interval '4 days' where id = :'H';
select test.ok(public.lifecycle_allowed(:'H', 'lifecycle_first_stop') = 'done', 'the stop 1 nudge stops once stop 1 is done');
insert into public.certificates (user_id, first_name) values (:'H', 'Huw');
select test.ok(public.lifecycle_allowed(:'H', 'lifecycle_test_ready') = 'done', 'the test nudge stops with a certificate');
-- A waiting email is cancelled when the thing is done.
insert into public.scheduled_sends (template, user_id, dedupe_key) values ('lifecycle_first_stop', :'F', 'lifecycle_first_stop:F');
set role authenticated;
select test.as_user(:'F');
select public.lifecycle_note(array['first_stop']);
reset role;
select test.ok(test.rows(:'F') = 'lifecycle_first_stop:cancelled' and test.why(:'F', 'lifecycle_first_stop') = 'lifecycle_done', 'what waits is cancelled once it is done');
-- A changed date: the countdown email for the old date does not go.
insert into public.scheduled_sends (template, user_id, dedupe_key, vars) values ('lifecycle_tomorrow', :'C', 'lifecycle_tomorrow:C:old', jsonb_build_object('date', (current_date + 1)::text));
set role authenticated;
select test.as_user(:'C');
select public.lifecycle_set(true, '{first_stop}', current_date + 20, :'W', 'lc-1', 'en');
reset role;
select test.ok(test.why(:'C', 'lifecycle_tomorrow') = 'lifecycle_changed', 'a changed puppy day cancels the countdown email for the old date');
select test.ok(public.lifecycle_allowed(:'C', 'lifecycle_week', null, (current_date + 1)) = 'changed', 'and the claim would refuse it');

\echo '--- off, and the unsubscribe link'
insert into public.scheduled_sends (template, user_id, dedupe_key) values ('lifecycle_test_ready', :'A', 'lifecycle_test_ready:A');
set role authenticated;
select test.as_user(:'A');
select test.ok(public.lifecycle_set(false) is null, 'Alice turns lifecycle emails off');
select test.ok(public.lifecycle_mine() is null and (select count(*) from public.lifecycle_settings) = 0, 'nothing is kept');
reset role;
select test.ok(test.why(:'A', 'lifecycle_test_ready') = 'lifecycle_off', 'what waited is cancelled');
select test.ok((select count(*) from public.email_events where category = 'lifecycle' and detail ->> 'lifecycle' = 'false' and detail ->> 'source' = 'app') = 1, 'and it is recorded');
-- Carol's earlier countdown email was queued earlier (each check runs as one transaction, so they would share one now()).
update public.scheduled_sends set created_at = created_at - interval '1 millisecond' where user_id = :'C' and template = 'lifecycle_week';
insert into public.scheduled_sends (template, user_id, dedupe_key, vars) values ('lifecycle_week', :'C', 'lifecycle_week:C:new', jsonb_build_object('date', (current_date + 20)::text));
set role service_role;
select public.lifecycle_emails_off(:'C');
reset role;
select test.ok(not exists (select 1 from public.lifecycle_settings where user_id = :'C') and test.why(:'C', 'lifecycle_week') = 'lifecycle_unsubscribed',
  'the one-click unsubscribe deletes Carol''s row and cancels what waits');
set role authenticated;
select test.as_user(:'C');
select test.ok(public.lifecycle_note(array['first_stop']) = false, 'her phone learns they are off');
reset role;

\echo '--- download and delete'
set role authenticated;
select test.as_user(:'E');
select test.ok((select j -> 'lifecycle' ->> 'arrival_date' = (current_date - 3)::text and j -> 'lifecycle' ->> 'wording' = :'W' and not (j -> 'lifecycle' ? 'user_id')
                from (select public.export_my_data() j) z), 'Erin''s download has her lifecycle settings');
select test.as_user(:'B');
select test.ok((select j -> 'lifecycle' = '{}'::jsonb from (select public.export_my_data() j) z), 'Bob''s has an empty section');
reset role;
delete from auth.users where id = :'E';
select test.ok(not exists (select 1 from public.lifecycle_settings where user_id = :'E') and test.rows(:'E') = '', 'deleting the account deletes the row and the outbox rows');

\echo '--- the admin counts'
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.admin_lifecycle_stats() $$, 'not_admin', 'not for someone who is not staff');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_lifecycle_stats() $$, 'not_admin', 'nor for a moderator (admins only)');
select test.ok((select count(*) from public.lifecycle_settings) = 0, 'staff see no rows directly');
select test.as_user(:'ADM');
create temp table st as select public.admin_lifecycle_stats() as j;
select test.ok((select (j -> 'people' ->> 'emails_on')::integer = 4 and (j -> 'people' -> 'steps_off' ->> 'test_ready')::integer = 1 from st),
  'people with emails on, and the steps they turned off', (select j::text from st));
select test.ok((select jsonb_array_length(j -> 'emails') = 5
                and (select (e ->> 'sent')::integer from jsonb_array_elements(j -> 'emails') e where e ->> 'template' = 'lifecycle_first_stop') = 1
                and (select (e -> 'reasons' ->> 'lifecycle_done')::integer from jsonb_array_elements(j -> 'emails') e where e ->> 'template' = 'lifecycle_first_stop') = 1 from st),
  'each email: how many were sent, and why others were not');
select test.ok((select (j -> 'opt_outs' ->> 'in_app')::integer = 1 from st), 'opt-outs in the app are counted');
select test.ok((select j::text !~ '0e3[12]0000|example\.test|person' from st), 'no account ids or addresses in the counts');
reset role;
