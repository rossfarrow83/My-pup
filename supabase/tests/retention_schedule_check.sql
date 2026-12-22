-- Retention on a schedule, with one switch (0045_retention_schedule.sql, docs/retention.md, decision D10), on a local
-- PostgreSQL. Run with supabase/tests/run.sh (it loads supabase-shim.sql, every migration and word-filter.sql, then
-- this file). Every check raises an error when it fails, so the script stops at the first problem.
--
--   1. the inventory: every table in the database is listed with its rule; every clean-up's table is listed under its
--      item; "goes with" tables really cascade; the periods the privacy notice states are the periods in the database;
--   2. off by default: the schedule's call is a dry run that counts the rows past their period, deletes nothing and is
--      recorded; a real run is refused;
--   3. the schedule: with pg_cron (a stand-in here) the job runs run_retention(null) at 03:23, once;
--   4. who may: anon and signed-in people cannot run it, read it or switch it; moderators cannot either; admins see the
--      status, run a dry run, and switch it on only with ENABLE and a reason, all in the audit log; the service role
--      runs it but cannot switch it;
--   5. switched on: exactly the rows past their period go (row by row), rows inside it stay, cleared fields are cleared
--      and their rows kept, accounts are untouched; a second run finds nothing; deleting an account takes its rows;
--   6. off again, and the owner's one line in the SQL editor.

\set ON_ERROR_STOP 1
\set QUIET 1
\set U1 '45000000-0000-4000-8000-000000000001'
\set U2 '45000000-0000-4000-8000-000000000002'
\set ADM '45000000-0000-4000-8000-0000000000ad'
\set MOD '45000000-0000-4000-8000-0000000000d0'

create schema test;
grant usage on schema test to anon, authenticated, service_role;
create function test.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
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
create function test.none(what text, bad text[], label text) returns void language plpgsql as $$
begin
  if coalesce(cardinality(bad), 0) > 0 then raise exception 'FAIL % : % %', label, what, array_to_string(bad, ', '); end if;
  raise notice 'ok   %', label;
end $$;
create function test.as_user(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false) $$;
-- Row counts of every table with data in this file, to prove "nothing changed".
create function test.counts() returns jsonb language sql as $$
  select jsonb_build_object(
    'surveys', (select count(*) from public.pilot_survey_responses), 'tries', (select count(*) from public.pilot_code_tries),
    'feedback', (select count(*) from public.pilot_feedback), 'images', (select count(*) from public.pilot_feedback where image is not null),
    'analytics', (select count(*) from public.analytics_events), 'tokens', (select count(*) from public.waitlist where confirm_token_hash is not null),
    'waitlist', (select count(*) from public.waitlist), 'devices', (select count(*) from public.referral_devices),
    'audit', (select count(*) from public.referral_audit), 'attempts', (select count(*) from public.test_attempts),
    'push', (select count(*) from public.push_subscriptions), 'backers', (select count(*) from public.backers),
    'backer_emails', (select count(*) from public.backers where email is not null), 'gifts', (select count(*) from public.gifts),
    'messages', (select count(*) from public.gifts where message is not null), 'users', (select count(*) from auth.users),
    'profiles', (select count(*) from public.profiles))
$$;
grant execute on all functions in schema test to anon, authenticated, service_role;

\echo '--- 1. the inventory'
create temporary table all_tables as
  select n.nspname || '.' || c.relname as tbl from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname = 'public'
  union all select 'auth.users';
select test.none('tables with no row in retention_inventory (add one in a new migration; docs/retention.md):',
  array(select tbl from all_tables except select tbl from public.retention_inventory order by 1), 'every table in the database is in the inventory');
select test.none('inventory rows for tables that do not exist:', array(select tbl from public.retention_inventory except select tbl from all_tables order by 1),
  'and the inventory has nothing stale');
create temporary table cleanups as
  select item, tbl from public.retention_targets() union select item, tbl from public.retention_clears();
select test.none('clean-ups whose table is not listed under that item:',
  array(select c.item || ' on ' || c.tbl from cleanups c where not exists (select 1 from public.retention_inventory i where i.tbl = c.tbl and c.item = any (i.items)) order by 1),
  'every clean-up''s table is in the inventory under its item');
select test.none('inventory items with no setting:',
  array(select distinct x from public.retention_inventory i, unnest(i.items) x where x not in (select item from public.retention_settings) order by 1),
  'every item the inventory names is a setting');
select test.none('inventory items that do not clean that table:',
  array(select x || ' on ' || i.tbl from public.retention_inventory i, unnest(i.items) x where not exists (select 1 from cleanups c where c.item = x and c.tbl = i.tbl) order by 1),
  'and cleans that table');
select test.none('"goes with" tables that do not cascade from it:',
  array(select i.tbl || ' -> ' || i.via from public.retention_inventory i where i.via is not null and not exists (
    select 1 from pg_constraint k where k.contype = 'f' and k.conrelid = i.tbl::regclass and k.confrelid = i.via::regclass and k.confdeltype = 'c') order by 1),
  'each "goes with" table is deleted with the one it names (on delete cascade)');
select test.none('tables with a link to an account marked as holding no personal data:',
  array(select distinct k.conrelid::regclass::text from pg_constraint k join public.retention_inventory i on i.tbl = 'public.' || k.conrelid::regclass::text
        where k.contype = 'f' and k.confrelid = 'auth.users'::regclass and i.rule = 'none' order by 1),
  'no table linked to an account is marked "no personal data"');
select test.ok(not exists (select 1 from public.retention_settings where source is null), 'every period says where it comes from');
select test.ok((select array_agg(distinct item order by item) from cleanups) = (select array_agg(item order by item) from public.retention_settings),
  'every setting has a clean-up and every clean-up a setting');

-- The privacy notice (www/privacy.html) states these periods: the database has the same.
create temporary table stated (item text primary key, period interval);
insert into stated values
  ('pilot_surveys', '12 months'), ('pilot_feedback', '12 months'), ('pilot_feedback_images', '90 days'), ('pilot_code_tries', '2 days'),
  ('analytics_events', '13 months'), ('email_events', '24 months'), ('email_outbox', '90 days'), ('test_attempts', '24 months'),
  ('meetups_past', '90 days'), ('live_trials', '30 days'), ('push_subscriptions', '6 months'), ('insurer_leads_sent', '30 days'),
  ('insurer_leads_unsent', '7 days'), ('partner_invites_unused', '12 months'), ('backer_attempts', '30 days'), ('backer_emails_redeemed', '30 days'),
  ('backer_emails_unredeemed', '18 months'), ('gift_messages_used', '30 days'), ('gift_messages_unused', '13 months'), ('referral_attempts', '30 days'),
  ('referral_devices', '12 months'), ('referral_audit', '24 months'), ('waitlist_confirm_tokens', '1 day');
select test.none('periods that differ from the privacy notice:',
  array(select s.item || ' ' || coalesce(r.period::text, 'empty') || ' (notice: ' || s.period::text || ')' from stated s left join public.retention_settings r using (item)
        where r.period is distinct from s.period order by 1),
  'where the privacy notice states a period, the database has that period');
select test.ok(not exists (select 1 from public.retention_settings where item in ('waitlist_unconfirmed', 'household_invites', 'partner_staff_invites', 'pilot_codes',
    'ai_answer_reports', 'consent_history', 'account_deletions', 'moderation_reports', 'moderation_reports_escalated', 'checkin_answers', 'expert_qa') and period is not null),
  'where it says "to be confirmed", the period is empty: nothing is deleted for those');
select test.ok((select assumption from public.retention_settings where item = 'pilot_surveys') and (select assumption from public.retention_settings where item = 'council_handoffs')
               and not (select assumption from public.retention_settings where item = 'analytics_events'),
  'assumptions are flagged (pilot surveys P140, council hand-offs P126), stated periods are not');
select test.expect_error($$ update public.retention_settings set period = interval '12 months' where item = 'referral_audit' $$, '23514',
  'the referral log cannot be set below the 24 months its own guard allows');

-- ---------------------------------------------------------------------------------------------------
-- Rows on both sides of each period
-- ---------------------------------------------------------------------------------------------------
insert into auth.users (id, email) values (:'U1', 'una@example.test'), (:'U2', 'vic@example.test'), (:'ADM', 'ada@example.test'), (:'MOD', 'mo@example.test');
insert into public.profiles (id, first_name, adult_confirmed) values (:'U1', 'Una', true), (:'U2', 'Vic', true);
insert into public.admin_users (user_id, role) values (:'ADM', 'admin'), (:'MOD', 'moderator');

-- pilot surveys (12 months): Una's entry survey from 13 months ago goes; Vic's from last week stays
insert into public.pilot_cohorts (id, label) values ('45100000-0000-4000-8000-000000000001', 'Pilot A');
insert into public.pilot_members (user_id, cohort_id) values (:'U1', '45100000-0000-4000-8000-000000000001'), (:'U2', '45100000-0000-4000-8000-000000000001');
insert into public.pilot_survey_responses (id, user_id, survey, answers) values
  ('45200000-0000-4000-8000-000000000001', :'U1', 'entry', '{"S1":"puppy"}'),
  ('45200000-0000-4000-8000-000000000002', :'U2', 'entry', '{"S1":"kitten"}'),
  ('45200000-0000-4000-8000-000000000003', :'U1', 'exit', '{}');
update public.pilot_survey_responses set created_at = now() - interval '13 months' where id = '45200000-0000-4000-8000-000000000001';
update public.pilot_survey_responses set created_at = now() - interval '7 days' where id = '45200000-0000-4000-8000-000000000002';
update public.pilot_survey_responses set created_at = now() - interval '11 months' where id = '45200000-0000-4000-8000-000000000003';
-- wrong pilot codes (2 days), pilot feedback (12 months) and its pictures (90 days)
insert into public.pilot_code_tries (user_id, at) values (:'U1', now() - interval '3 days'), (:'U1', now() - interval '1 hour');
insert into public.pilot_feedback (id, user_id, client_id, cohort_id, what, image, created_at) values
  ('45300000-0000-4000-8000-000000000001', :'U1', gen_random_uuid(), null, 'Old feedback', null, now() - interval '13 months'),
  ('45300000-0000-4000-8000-000000000002', :'U1', gen_random_uuid(), null, 'Feedback with an old picture', 'data:image/png;base64,AAAA', now() - interval '100 days'),
  ('45300000-0000-4000-8000-000000000003', :'U1', gen_random_uuid(), null, 'Feedback with a new picture', 'data:image/png;base64,BBBB', now() - interval '10 days');
-- usage statistics (13 months), never linked to an account
insert into public.analytics_events (install_id, day, event) values
  ('45400000-0000-4000-8000-000000000001', ((now() at time zone 'utc')::date - interval '14 months')::date, 'onboarding_start'),
  ('45400000-0000-4000-8000-000000000001', (now() at time zone 'utc')::date, 'onboarding_start');
-- waitlist confirmation codes (a day after they run out): the sign-ups stay
insert into public.waitlist (id, email, marketing_consent, consent_wording) values
  ('45500000-0000-4000-8000-000000000001', 'old-link@example.test', true, 'Yes please'),
  ('45500000-0000-4000-8000-000000000002', 'live-link@example.test', true, 'Yes please');
update public.waitlist set confirm_token_hash = repeat('a', 64), confirm_expires_at = now() - interval '2 days' where id = '45500000-0000-4000-8000-000000000001';
update public.waitlist set confirm_token_hash = repeat('b', 64), confirm_expires_at = now() + interval '5 days' where id = '45500000-0000-4000-8000-000000000002';
-- invite device hashes (12 months) and the referral log (24 months, behind its own guard)
insert into public.referral_devices (device_hash, user_id, role, seen_at) values
  (repeat('c', 64), :'U1', 'referrer', now() - interval '13 months'), (repeat('d', 64), :'U2', 'referrer', now() - interval '1 month');
insert into public.referral_audit (at, actor, action, subject_type, subject_id) values
  (now() - interval '25 months', :'U1', 'link_created', 'link', 'old'), (now() - interval '23 months', :'U1', 'link_created', 'link', 'recent');
-- theory tries (24 months; never one a certificate was issued on)
insert into public.test_attempts (id, user_id, bank, nation, question_ids, started_at, expires_at, closed_at, outcome) values
  ('45600000-0000-4000-8000-000000000001', :'U1', 'dog', 'sco', '{q1}', now() - interval '25 months', now() - interval '25 months' + interval '1 hour', now() - interval '25 months', 'abandoned'),
  ('45600000-0000-4000-8000-000000000002', :'U1', 'dog', 'sco', '{q1}', now() - interval '25 months', now() - interval '25 months' + interval '1 hour', now() - interval '25 months', 'submitted'),
  ('45600000-0000-4000-8000-000000000003', :'U1', 'dog', 'sco', '{q1}', now() - interval '23 months', now() - interval '23 months' + interval '1 hour', now() - interval '23 months', 'abandoned');
insert into public.certificates (code, user_id, first_name, nation, attempt_id) values ('UNACERT23456', :'U1', 'Una', 'sco', '45600000-0000-4000-8000-000000000002');
-- reminder devices (6 months unused, or 10 failures)
insert into public.push_subscriptions (id, user_id, platform, endpoint, created_at, last_ok_at, failures) values
  ('45700000-0000-4000-8000-000000000001', :'U1', 'fcm', 'una-old-device', now() - interval '8 months', now() - interval '7 months', 0),
  ('45700000-0000-4000-8000-000000000002', :'U1', 'fcm', 'una-failing-device', now() - interval '1 month', null, 10),
  ('45700000-0000-4000-8000-000000000003', :'U2', 'fcm', 'vic-device', now() - interval '8 months', now() - interval '2 days', 0);
-- Kickstarter backers' email addresses (30 days after redemption; 18 months if never redeemed): the records stay
insert into public.backers (id, batch, backer_ref, tier, email, code_hash, code_hint, redeemed_by, redeemed_at, issued_at) values
  ('45800000-0000-4000-8000-000000000001', 'ks1', 'KS-4501', 'founding-household', 'redeemed-long-ago@example.test', repeat('e', 64), 'AAAA', :'U2', now() - interval '40 days', now() - interval '60 days'),
  ('45800000-0000-4000-8000-000000000002', 'ks1', 'KS-4502', 'founding-household', 'never-redeemed@example.test', repeat('f', 64), 'BBBB', null, null, now() - interval '19 months'),
  ('45800000-0000-4000-8000-000000000003', 'ks1', 'KS-4503', 'founding-household', 'redeemed-lately@example.test', repeat('0', 64), 'CCCC', :'U1', now() - interval '5 days', now() - interval '60 days');
-- gift messages (30 days after use; 13 months if never used) and gifts never paid for (7 days)
insert into public.gifts (id, buyer, pass, message, status, paid_at, redeemed_by, redeemed_at, created_at) values
  ('45900000-0000-4000-8000-000000000001', :'U1', 'learner', 'Used long ago', 'paid', now() - interval '50 days', :'U2', now() - interval '40 days', now() - interval '50 days'),
  ('45900000-0000-4000-8000-000000000002', :'U1', 'learner', 'Never used', 'paid', now() - interval '14 months', null, null, now() - interval '14 months'),
  ('45900000-0000-4000-8000-000000000003', :'U1', 'learner', 'Bought last week', 'paid', now() - interval '7 days', null, null, now() - interval '7 days'),
  ('45900000-0000-4000-8000-000000000004', :'U1', 'learner', null, 'pending', null, null, null, now() - interval '8 days');

\echo '--- 2. off by default: the scheduled call counts, deletes nothing, and is recorded'
select test.ok(not (select retention_enabled from public.retention_control), 'the switch starts off');
create temporary table snap as select test.counts() as c;
create temporary table d1 as select public.run_retention(null) as j;
select test.ok((select (j ->> 'dry_run')::boolean and not (j ->> 'enabled')::boolean from d1), 'the schedule''s call (no argument) is a dry run while the switch is off');
select test.ok((select test.counts() = c from snap), 'and deletes nothing at all');
create temporary table expected (item text primary key, n int);
insert into expected values ('pilot_surveys', 1), ('pilot_code_tries', 1), ('pilot_feedback', 1), ('pilot_feedback_images', 1), ('analytics_events', 1),
  ('waitlist_confirm_tokens', 1), ('referral_devices', 1), ('referral_audit', 1), ('test_attempts', 1), ('push_subscriptions', 2),
  ('backer_emails_redeemed', 1), ('backer_emails_unredeemed', 1), ('gift_messages_used', 1), ('gift_messages_unused', 1), ('gifts_unpaid', 1);
select test.none('items counted wrongly (item: counted, expected):',
  array(select e.item || ': ' || coalesce(d.j -> 'items' ->> e.item, 'missing') || ', ' || e.n from expected e, d1 d where (d.j -> 'items' ->> e.item) is distinct from e.n::text order by 1),
  'the dry run counts exactly the rows past each period');
select test.ok((select bool_and(value = '0' or value = '"off"') from d1, jsonb_each(d1.j -> 'items') where key not in (select item from expected)),
  'and nothing for the other items ("off" where the period is to be confirmed)');
select test.ok((select j -> 'items' ->> 'household_invites' from d1) = 'off', 'household invites: "off" (to be confirmed)');
select test.ok((select (j -> 'tables' ->> 'public.pilot_survey_responses')::int = 1 and (j -> 'tables' ->> 'public.push_subscriptions')::int = 2
                       and (j -> 'tables' ->> 'public.backers')::int = 2 from d1), 'counts are also given per table');
select test.ok((select bool_or(r ->> 'action' = 'clear' and r ->> 'table' = 'public.backers') and bool_or(r ->> 'action' = 'delete' and r ->> 'table' = 'public.pilot_survey_responses')
                from d1, jsonb_array_elements(d1.j -> 'rows') r), 'and per item, table and action (delete or clear)');
select test.ok((select count(*) = 1 from public.retention_runs) and (select dry_run and not enabled and via = 'database' and deleted = (select j -> 'items' from d1)
                                                                     and id = (select (j ->> 'run_id')::bigint from d1) from public.retention_runs),
  'the dry run is recorded: dry, switch off, run from the database, with its counts');
select test.expect_error($$ select public.run_retention(false) $$, 'retention_disabled', 'a real run is refused while the switch is off');
select test.ok((select test.counts() = c from snap), 'still nothing deleted');
select test.ok((select (public.run_retention() ->> 'dry_run')::boolean), 'run_retention() with no argument is a dry run too');
select test.ok((select test.counts() = c from snap), 'and deletes nothing');

\echo '--- 3. the schedule (a stand-in for pg_cron)'
select test.ok(public.retention_schedule() like 'pg_cron is not installed%', 'without pg_cron nothing is scheduled, and that is said');
create schema cron;
create table cron.job (jobid bigserial primary key, jobname text unique, schedule text not null, command text not null, active boolean not null default true);
create function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (p_name, p_schedule, p_command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
insert into cron.job (jobname, schedule, command) values ('trialrun-retention', '23 3 * * *', 'select public.run_retention();');   -- what 0021 scheduled
select test.ok(public.retention_schedule() like 'scheduled%', 'with pg_cron the job is scheduled');
select test.ok(public.retention_schedule() like 'scheduled%', 'and scheduling again is safe');
select test.ok((select count(*) = 1 and bool_and(schedule = '23 3 * * *' and command = 'select public.run_retention(null);') from cron.job where jobname = 'trialrun-retention'),
  'one nightly job at 03:23 UTC, 0021''s job given the new command: run_retention(null), which follows the switch');
do $$ begin execute (select command from cron.job where jobname = 'trialrun-retention'); end $$;
select test.ok((select dry_run and via = 'database' from public.retention_runs order by id desc limit 1) and (select test.counts() = c from snap),
  'the job''s command, while the switch is off: a dry run, recorded, nothing deleted');

\echo '--- 4. who may run it, see it and switch it'
set role anon;
select test.expect_error($$ select public.run_retention(true) $$, '42501', 'the public key cannot run it');
select test.expect_error($$ select public.admin_retention_status() $$, '42501', 'or see the status');
select test.expect_error($$ select * from public.retention_control $$, '42501', 'or read the switch');
select test.expect_error($$ select public.retention_switch(true, 'Because') $$, '42501', 'or switch it');
reset role;
set role authenticated;
select test.as_user(:'U1');
select test.expect_error($$ select public.run_retention(true) $$, '42501', 'a signed-in person cannot run it');
select test.expect_error($$ select public.retention_run_core(false, 'admin') $$, '42501', 'or the function behind it');
select test.expect_error($$ select public.retention_apply('pilot_surveys', interval '1 day', false) $$, '42501', 'or delete one item directly');
select test.expect_error($$ select public.retention_switch(true, 'Because') $$, '42501', 'or switch it');
select test.expect_error($$ update public.retention_control set retention_enabled = true $$, '42501', 'or change the switch');
select test.expect_error($$ select * from public.retention_inventory $$, '42501', 'or read the inventory');
select test.expect_error($$ select * from public.retention_runs $$, '42501', 'or the runs');
select test.expect_error($$ select public.admin_retention_status() $$, 'not_admin', 'the console''s functions refuse people who are not admins');
select test.expect_error($$ select public.admin_retention_switch(true, 'Because', 'ENABLE') $$, 'not_admin', 'including the switch');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_retention_status() $$, 'not_admin', 'and moderators: the Retention tab is for admins');
select test.expect_error($$ select public.admin_retention_dry_run('Checking') $$, 'not_admin', 'a moderator cannot run a dry run');
select test.expect_error($$ select public.admin_retention_switch(true, 'Because', 'ENABLE') $$, 'not_admin', 'or switch it on');
select test.as_user(:'ADM');
create temporary table st as select public.admin_retention_status() as j;
select test.ok((select not (j ->> 'enabled')::boolean and (j ->> 'pg_cron')::boolean and (j ->> 'scheduled')::boolean from st), 'admin: the status says off, pg_cron installed, the job scheduled');
select test.ok((select (j -> 'last_run' ->> 'dry_run')::boolean and (j -> 'last_dry_run' ->> 'total')::int = 16 and j -> 'last_real_run' = 'null'::jsonb from st),
  'with the last run (a dry run, its total) and no real run yet');
select test.ok((select bool_or(i ->> 'item' = 'pilot_surveys' and (i ->> 'months')::int = 12 and (i ->> 'assumption')::boolean and i -> 'tables' = '["public.pilot_survey_responses"]')
                       and bool_or(i ->> 'item' = 'household_invites' and i ->> 'months' is null and i ->> 'days' is null)
                from st, jsonb_array_elements(st.j -> 'items') i), 'and every item with its period (or none), assumption flag and tables');
select test.ok((select jsonb_array_length(j -> 'runs') = 3 from st), 'and the recent runs');
select test.ok(not exists (select 1 from public.admin_audit where action like 'retention%'), 'looking at counts is not recorded (no personal data)');
select test.expect_error($$ select public.admin_retention_dry_run('') $$, 'reason_required', 'a dry run from the console needs a reason');
create temporary table d2 as select public.admin_retention_dry_run('Before the D10 meeting') as j;
select test.ok((select (j ->> 'dry_run')::boolean and (j -> 'items' ->> 'pilot_surveys')::int = 1 from d2), 'admin: a dry run now, with the same counts');
select test.ok(exists (select 1 from public.admin_audit where action = 'retention_dry_run' and actor_email = 'ada@example.test' and reason = 'Before the D10 meeting'
                       and target_id = (select j ->> 'run_id' from d2) and (detail ->> 'total')::int = 16), 'recorded in the audit log with who, why and the total');
reset role;
select test.ok((select via = 'admin' and dry_run from public.retention_runs order by id desc limit 1), 'and in the runs, as from the console');
set role authenticated;
select test.expect_error($$ select public.admin_retention_switch(true, 'Owner agreed', null) $$, 'confirm_required', 'switching on needs the typed word');
select test.expect_error($$ select public.admin_retention_switch(true, 'Owner agreed', 'enable please') $$, 'confirm_required', 'exactly ENABLE');
select test.expect_error($$ select public.admin_retention_switch(true, '', 'ENABLE') $$, 'reason_required', 'and a reason');
reset role;
select test.ok(not (select retention_enabled from public.retention_control) and (select test.counts() = c from snap), 'so it is still off, and nothing is deleted');
set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);   -- as PostgREST sets it for the service key
select test.ok((public.run_retention(true) ->> 'dry_run')::boolean, 'the service role (a Worker''s daily cron) can run it');
select test.ok((select via from public.retention_runs order by id desc limit 1) = 'service', 'recorded as run by the service role');
select set_config('request.jwt.claim.role', '', false);
select test.expect_error($$ select public.retention_switch(true, 'From a Worker') $$, '42501', 'but cannot switch it');
select test.expect_error($$ select public.retention_apply('pilot_surveys', interval '1 day', false) $$, '42501', 'or delete without the switch');
reset role;

\echo '--- 5. switched on: exactly the rows past their period go'
set role authenticated;
select test.as_user(:'ADM');
select test.ok((public.admin_retention_switch(true, 'D10 agreed with the owner (test)', 'ENABLE') ->> 'enabled')::boolean, 'admin: switched on with ENABLE and a reason');
reset role;
select test.ok((select retention_enabled and changed_by = 'ada@example.test' and reason = 'D10 agreed with the owner (test)' from public.retention_control), 'the switch records who, when and why');
select test.ok(exists (select 1 from public.admin_audit where action = 'retention_enabled' and actor_email = 'ada@example.test' and actor_role = 'admin'
                       and reason = 'D10 agreed with the owner (test)' and detail -> 'periods' ->> 'pilot_surveys' = '1 year'),
  'and the audit log, with the periods in force at that moment');
create temporary table r1 as select public.run_retention(null) as j;
select test.ok((select not (j ->> 'dry_run')::boolean and (j ->> 'enabled')::boolean from r1), 'the schedule''s call is now a real run');
select test.ok((select r.j -> 'items' = d.j -> 'items' from r1 r, d1 d), 'it deletes and clears exactly what the dry run counted');
select test.ok((select not dry_run and enabled and deleted = (select j -> 'items' from r1) from public.retention_runs order by id desc limit 1), 'and is recorded');

select test.ok((select array_agg(id::text order by id) from public.pilot_survey_responses) = array['45200000-0000-4000-8000-000000000002', '45200000-0000-4000-8000-000000000003'],
  'pilot surveys: the 13-month-old answers go; 11 months and last week stay');
select test.ok((select count(*) from public.pilot_code_tries) = 1, 'wrong pilot codes: the 3-day-old one goes');
select test.ok((select array_agg(what order by what) from public.pilot_feedback) = array['Feedback with a new picture', 'Feedback with an old picture']
               and (select image is null from public.pilot_feedback where what = 'Feedback with an old picture')
               and (select image is not null from public.pilot_feedback where what = 'Feedback with a new picture'),
  'pilot feedback: 13 months old goes; a 100-day-old picture is cleared and its feedback kept; a recent picture stays');
select test.ok((select count(*) from public.analytics_events) = 1, 'usage statistics: the 14-month-old event goes');
select test.ok((select count(*) from public.waitlist) = 2 and (select confirm_token_hash is null and confirm_expires_at is null from public.waitlist where id = '45500000-0000-4000-8000-000000000001')
               and (select confirm_token_hash is not null from public.waitlist where id = '45500000-0000-4000-8000-000000000002'),
  'waitlist: the run-out confirmation code is cleared, the live one kept, both sign-ups kept');
select test.ok((select array_agg(user_id::text) from public.referral_devices) = array[:'U2'], 'invite device hashes: the 13-month-old one goes');
select test.ok((select array_agg(subject_id) from public.referral_audit) = array['recent'], 'the referral log: the 25-month-old line goes (through its guard), the 23-month-old stays');
select test.expect_error($$ delete from public.referral_audit $$, 'audit_append_only', 'and the guard is back on after the run');
select test.ok((select array_agg(id::text order by id) from public.test_attempts) = array['45600000-0000-4000-8000-000000000002', '45600000-0000-4000-8000-000000000003'],
  'theory tries: 25 months old goes, unless a certificate was issued on it; 23 months stays');
select test.ok((select array_agg(endpoint) from public.push_subscriptions) = array['vic-device'], 'reminder devices: unused for 7 months, or failing 10 times, go; one in use stays');
select test.ok((select count(*) from public.backers) = 3 and (select array_agg(backer_ref order by backer_ref) from public.backers where email is null) = array['KS-4501', 'KS-4502']
               and (select email_purged_at is not null from public.backers where backer_ref = 'KS-4501'),
  'backers: email addresses cleared 30 days after redemption and 18 months unredeemed, the records kept; the recent one keeps its address');
select test.ok((select array_agg(message order by message) from public.gifts where message is not null) = array['Bought last week']
               and (select count(*) from public.gifts) = 3,
  'gifts: messages cleared 30 days after use and 13 months unused, the gifts kept; the unpaid one from 8 days ago goes');
select test.ok((select count(*) from auth.users) = 4 and (select count(*) from public.profiles) = 2 and (select count(*) from public.pilot_members) = 2
               and (select count(*) from public.certificates) = 1,
  'accounts, profiles, pilot membership and certificates are untouched (kept while the account exists)');
select test.ok((select bool_and(value in ('0', '"off"')) from jsonb_each(public.run_retention() -> 'items')), 'a second run deletes and clears nothing more');
select test.ok((public.run_retention(true) -> 'items' ->> 'pilot_surveys')::int = 0, 'and a dry run while on is still only a count');

-- A row linked to an account goes with the account, whatever its age.
delete from auth.users where id = :'U2';
select test.ok(not exists (select 1 from public.pilot_survey_responses where user_id = :'U2') and not exists (select 1 from public.push_subscriptions where user_id = :'U2')
               and not exists (select 1 from public.referral_devices where user_id = :'U2'),
  'deleting an account takes its survey answers, devices and device hashes with it, however recent');
select test.ok((select redeemed_by is null and credit_name is null from public.backers where backer_ref = 'KS-4501'), 'and a reward record it redeemed stays, without the account (as the inventory says)');

-- Every clean-up statement runs (a real run with every item on, empty tables included).
update public.retention_settings set period = interval '400 days' where period is null;
select test.ok((select count(*) from jsonb_each(public.run_retention() -> 'items') where value = '"off"') = 0, 'with every period set, every item''s statements run without an error');
update public.retention_settings set period = null where item in ('waitlist_unconfirmed', 'household_invites', 'partner_staff_invites', 'pilot_codes',
  'ai_answer_reports', 'consent_history', 'account_deletions', 'moderation_reports', 'moderation_reports_escalated', 'checkin_answers', 'expert_qa');

\echo '--- 6. off again; the owner''s line in the SQL editor'
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_retention_switch(false, '') $$, 'reason_required', 'switching off needs a reason');
select test.ok(not (public.admin_retention_switch(false, 'Paused while we check the backups') ->> 'enabled')::boolean, 'but no typed word: off is the safe direction');
reset role;
select test.ok(exists (select 1 from public.admin_audit where action = 'retention_disabled' and reason = 'Paused while we check the backups'), 'recorded');
select test.ok((public.run_retention() ->> 'dry_run')::boolean, 'and the schedule''s call is a dry run again');
select test.as_user('');   -- the SQL editor: nobody signed in
select test.ok((public.retention_switch(true, 'D10 agreed on 2027-01-15 (test)') ->> 'enabled')::boolean, 'the owner can switch it on with one line in the SQL editor');
select test.ok(exists (select 1 from public.admin_audit where action = 'retention_enabled' and actor_id is null and reason = 'D10 agreed on 2027-01-15 (test)'
                       and detail ->> 'by' = 'database owner'), 'recorded in the audit log as the database owner');
select test.expect_error($$ select public.retention_switch(true, 'x') $$, 'reason_required', 'with a reason');
select public.retention_switch(false, 'Back off for the rest of the tests');
select test.ok(not (select retention_enabled from public.retention_control), 'and off again');

\echo 'All retention schedule checks passed.'
