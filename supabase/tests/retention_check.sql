-- Retention clean-ups (0021_privacy.sql, decision D10), on a local PostgreSQL.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, every migration and word-filter.sql, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.
--
-- For each item in retention_settings, rows on both sides of the cut-off are made. Then:
--   1. with every period empty (the default), run_retention() deletes nothing at all;
--   2. a dry run with the periods set counts exactly the rows that are due, and deletes nothing;
--   3. the real run deletes exactly those rows (checked row by row) and records the run;
--   4. a second run finds nothing more; retention_preview() counts without deleting;
--   5. the settings refuse silly periods, and only the database owner (and the service role, for a Worker's cron) can
--      run the clean-up or read and change the settings.
-- Since 0045 there is also one switch (retention_control, off by default), more items, and periods set where the privacy
-- notice states one. This file checks the items of 0021 to 0036 on their own, with the switch on and every period
-- emptied first; 0045 itself is checked in retention_schedule_check.sql.

\set ON_ERROR_STOP 1
\set QUIET 1
\set U1 '1a000000-0000-4000-8000-000000000001'
\set U2 '1a000000-0000-4000-8000-000000000002'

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
create table test.kv (k text primary key, v text);
create function test.put(key text, val text) returns void language sql as $$
  insert into test.kv values (key, val) on conflict (k) do update set v = excluded.v $$;
create function test.get(key text) returns text language sql as $$ select v from test.kv where k = key $$;
-- Whether the row saved under key is still in table (by its id column).
create function test.has(tbl text, col text, key text) returns boolean language plpgsql as $$
declare found boolean;
begin
  execute format('select exists (select 1 from %s where %I::text = $1)', tbl, col) into found using test.get(key);
  return found;
end $$;
-- Row counts of every table an item can delete from, to prove "nothing changed".
create function test.counts() returns jsonb language sql as $$
  select jsonb_build_object(
    'waitlist', (select count(*) from public.waitlist), 'household_invites', (select count(*) from public.household_invites),
    'partner_staff_invites', (select count(*) from public.partner_staff_invites), 'pilot_codes', (select count(*) from public.pilot_codes),
    'pilot_members', (select count(*) from public.pilot_members), 'pilot_feedback', (select count(*) from public.pilot_feedback),
    'ai_answer_reports', (select count(*) from public.ai_answer_reports), 'consents', (select count(*) from public.consents),
    'account_deletions', (select count(*) from public.account_deletions), 'reports', (select count(*) from public.reports),
    'concern_reports', (select count(*) from public.concern_reports), 'moderation_notes', (select count(*) from public.moderation_notes),
    'checkin_answers', (select count(*) from public.checkin_answers))
$$;
grant execute on all functions in schema test to anon, authenticated, service_role;

\echo '--- the settings: one row per item, every period empty (off)'
create temporary table old_items (item text primary key);
insert into old_items values ('waitlist_unconfirmed'), ('household_invites'), ('partner_staff_invites'), ('pilot_codes'), ('pilot_feedback'),
  ('ai_answer_reports'), ('consent_history'), ('account_deletions'), ('moderation_reports'), ('moderation_reports_escalated'),
  ('checkin_answers'), ('meetups_past'), ('expert_qa');
select test.ok((select array_agg(item order by item) from public.retention_settings)
               = (select array_agg(distinct item order by item) from (select item from public.retention_targets() union all select item from public.retention_clears()) x),
  'every item in retention_settings has a clean-up, and every clean-up has a setting');
select test.ok((select count(*) from public.retention_settings where item in (select item from old_items)) = 13, 'the thirteen kinds of data of 0021 to 0036 are covered');
select test.ok(not (select retention_enabled from public.retention_control), 'the switch starts off: nothing is deleted until D10 is decided');
select test.ok(not exists (select 1 from public.retention_settings where period is not null and item in (select item from old_items) and item not in ('pilot_feedback', 'meetups_past')),
  'the periods the privacy notice leaves "to be confirmed" start empty');
-- The items of 0021 to 0036 on their own: every period empty, the switch on.
update public.retention_settings set period = null;
update public.retention_control set retention_enabled = true;

-- ---------------------------------------------------------------------------------------------------
-- Rows on both sides of a 30-day cut-off for every item
-- ---------------------------------------------------------------------------------------------------
insert into auth.users (id, email) values (:'U1', 'una@example.com'), (:'U2', 'vic@example.com');
insert into public.profiles (id, first_name, adult_confirmed) values (:'U1', 'Una', true), (:'U2', 'Vic', true);

-- waitlist
insert into public.waitlist (email, marketing_consent, consent_wording) values ('old-unconfirmed@example.com', true, 'Yes please');
select test.put('w_old_unconf', (select id::text from public.waitlist where email = 'old-unconfirmed@example.com'));
insert into public.waitlist (email, marketing_consent, consent_wording) values ('old-confirmed@example.com', true, 'Yes please');
select test.put('w_old_conf', (select id::text from public.waitlist where email = 'old-confirmed@example.com'));
insert into public.waitlist (email, marketing_consent, consent_wording) values ('new-unconfirmed@example.com', false, 'No thanks');
select test.put('w_new_unconf', (select id::text from public.waitlist where email = 'new-unconfirmed@example.com'));
update public.waitlist set created_at = now() - interval '40 days' where email like 'old-%';
update public.waitlist set confirmed_at = now() - interval '39 days' where email = 'old-confirmed@example.com';
update public.waitlist set created_at = now() - interval '3 days' where email = 'new-unconfirmed@example.com';

-- household invites
insert into public.households (id, name, created_by) values ('1b000000-0000-4000-8000-000000000001', 'Una and Vic', :'U1');
insert into public.household_members (household_id, user_id, role) values ('1b000000-0000-4000-8000-000000000001', :'U1', 'owner');
insert into public.household_invites (code, household_id, created_by, created_at, expires_at, used_by, used_at) values
  ('USEDOLD222', '1b000000-0000-4000-8000-000000000001', :'U1', now() - interval '60 days', now() - interval '53 days', :'U2', now() - interval '59 days'),
  ('EXPIRED222', '1b000000-0000-4000-8000-000000000001', :'U1', now() - interval '60 days', now() - interval '53 days', null, null),
  ('LIVEINVITE', '1b000000-0000-4000-8000-000000000001', :'U1', now() - interval '1 day', now() + interval '6 days', null, null),
  ('USEDRECENT', '1b000000-0000-4000-8000-000000000001', :'U1', now() - interval '3 days', now() + interval '4 days', :'U2', now() - interval '2 days'),
  ('EXPIRENEW2', '1b000000-0000-4000-8000-000000000001', :'U1', now() - interval '10 days', now() - interval '3 days', null, null);

-- partner colleague invitations
insert into public.partner_orgs (id, name, type, area, created_by) values ('1c000000-0000-4000-8000-000000000001', 'Leith Dog Rescue', 'rescue', 'Leith', :'U1');
insert into public.partner_members (org_id, user_id, role) values ('1c000000-0000-4000-8000-000000000001', :'U1', 'owner');
insert into public.partner_staff_invites (code, org_id, created_by, created_at, expires_at, used_by, used_at) values
  ('STAFFOLD22', '1c000000-0000-4000-8000-000000000001', :'U1', now() - interval '50 days', now() - interval '43 days', null, null),
  ('STAFFNEW22', '1c000000-0000-4000-8000-000000000001', :'U1', now() - interval '2 days', now() + interval '5 days', null, null);

-- pilot codes and feedback
insert into public.pilot_cohorts (id, label) values ('1d000000-0000-4000-8000-000000000001', 'Leith pilot');
insert into public.pilot_codes (code, cohort_id, expires_at, revoked_at) values
  ('PREVOKED01', '1d000000-0000-4000-8000-000000000001', null, now() - interval '45 days'),
  ('PEXPIRED01', '1d000000-0000-4000-8000-000000000001', now() - interval '45 days', null),
  ('PFOREVER01', '1d000000-0000-4000-8000-000000000001', null, null),
  ('PEXPNEW001', '1d000000-0000-4000-8000-000000000001', now() - interval '5 days', null);
insert into public.pilot_members (user_id, cohort_id, code) values (:'U1', '1d000000-0000-4000-8000-000000000001', 'PEXPIRED01');
insert into public.pilot_feedback (id, user_id, client_id, cohort_id, what, created_at) values
  ('1e000000-0000-4000-8000-000000000001', :'U1', gen_random_uuid(), '1d000000-0000-4000-8000-000000000001', 'Old feedback', now() - interval '31 days'),
  ('1e000000-0000-4000-8000-000000000002', :'U1', gen_random_uuid(), '1d000000-0000-4000-8000-000000000001', 'New feedback', now() - interval '29 days');

-- AI answer reports
insert into public.ai_answer_reports (id, reporter_id, reason, question, answer, status, resolved_at, created_at) values
  ('1f000000-0000-4000-8000-000000000001', :'U1', 'wrong', 'Old open question', 'An answer', 'open', null, now() - interval '90 days'),
  ('1f000000-0000-4000-8000-000000000002', :'U1', 'wrong', 'Old closed question', 'An answer', 'reviewed', now() - interval '60 days', now() - interval '90 days'),
  ('1f000000-0000-4000-8000-000000000003', null, 'harmful', 'Recently closed question', 'An answer', 'actioned', now() - interval '5 days', now() - interval '90 days');

-- consent history: marketing yes (200 days ago), no (100 days ago), yes again (2 days ago); terms once (200 days ago)
insert into public.consents (id, user_id, kind, granted, wording, created_at) values
  ('2a000000-0000-4000-8000-000000000001', :'U1', 'marketing', true, 'Email me news', now() - interval '200 days'),
  ('2a000000-0000-4000-8000-000000000002', :'U1', 'marketing', false, 'Email me news', now() - interval '100 days'),
  ('2a000000-0000-4000-8000-000000000003', :'U1', 'marketing', true, 'Email me news', now() - interval '2 days'),
  ('2a000000-0000-4000-8000-000000000004', :'U1', 'terms', true, 'I agree to the terms', now() - interval '200 days'),
  ('2a000000-0000-4000-8000-000000000005', :'U2', 'marketing', true, 'Email me news', now() - interval '200 days');

-- account deletion tombstones
insert into public.account_deletions (account_id, via, deleted_at) values
  ('2b000000-0000-4000-8000-000000000001', 'self', now() - interval '31 days'),
  ('2b000000-0000-4000-8000-000000000002', 'admin', now() - interval '29 days');

-- reports and concerns: open (old), closed (old), closed and escalated (old), closed (recent)
insert into public.reports (id, reporter_id, reported_user_id, reason, kind) values
  ('2c000000-0000-4000-8000-000000000001', :'U1', :'U2', 'harassment', 'person'),
  ('2c000000-0000-4000-8000-000000000002', :'U1', :'U2', 'spam', 'person'),
  ('2c000000-0000-4000-8000-000000000003', :'U1', :'U2', 'unsafe', 'person'),
  ('2c000000-0000-4000-8000-000000000004', :'U1', :'U2', 'other', 'person');
update public.reports set created_at = now() - interval '100 days';
update public.reports set status = 'reviewed', resolved_at = now() - interval '60 days', resolution = 'dismissed'
  where id in ('2c000000-0000-4000-8000-000000000002', '2c000000-0000-4000-8000-000000000003');
update public.reports set status = 'actioned', resolved_at = now() - interval '5 days', resolution = 'warned' where id = '2c000000-0000-4000-8000-000000000004';
insert into public.concern_reports (id, reporter_id, category, details, contact_email, status, resolved_at, created_at) values
  ('2d000000-0000-4000-8000-000000000001', null, 'other', 'An open concern from long ago', 'someone@example.com', 'open', null, now() - interval '100 days'),
  ('2d000000-0000-4000-8000-000000000002', null, 'other', 'A closed concern from long ago', 'someone@example.com', 'reviewed', now() - interval '60 days', now() - interval '100 days'),
  ('2d000000-0000-4000-8000-000000000003', null, 'safeguarding', 'An escalated concern from long ago', null, 'actioned', now() - interval '60 days', now() - interval '100 days'),
  ('2d000000-0000-4000-8000-000000000004', :'U1', 'other', 'A concern closed this week', null, 'reviewed', now() - interval '5 days', now() - interval '100 days');
insert into public.moderation_notes (id, report_id, concern_id, kind, note) values
  ('2e000000-0000-4000-8000-000000000001', '2c000000-0000-4000-8000-000000000002', null, 'note', 'Looked at it, nothing to do'),
  ('2e000000-0000-4000-8000-000000000002', '2c000000-0000-4000-8000-000000000003', null, 'escalation', 'Passed to the police'),
  ('2e000000-0000-4000-8000-000000000003', null, '2d000000-0000-4000-8000-000000000003', 'escalation', 'Passed to the council');

-- outcome check-in answers (0024): one given 100 days ago, one this week
insert into public.checkin_enrolments (user_id, species, anchor_kind, anchor_date, version) values (:'U1', 'dog', 'arrival', current_date - 200, '2026-12');
insert into public.checkin_answers (user_id, species, wave, still_have, confidence, answered_at) values
  (:'U1', 'dog', 1, 'yes', 7, now() - interval '100 days'), (:'U1', 'dog', 6, 'yes', 8, now() - interval '5 days');

\echo '--- 1. off by default: nothing is deleted'
select test.put('before', test.counts()::text);
create temporary table r1 as select public.run_retention() as j;
select test.ok((select count(*) from r1, jsonb_each(r1.j -> 'items') e where e.value = '"off"') = (select count(*) from public.retention_settings), 'every item reports "off"');
select test.ok(test.counts()::text = test.get('before'), 'and not one row of any table is deleted');
select test.ok((select count(*) from public.retention_runs) = 1, 'the run is recorded');

\echo '--- 2. a dry run counts exactly what is due, and deletes nothing'
update public.retention_settings set period = interval '30 days', note = 'test' where item in (select item from old_items);
create temporary table r2 as select public.run_retention(true) as j;
select test.ok((select j -> 'items' from r2) - array(select item from public.retention_settings where item not in (select item from old_items)) = jsonb_build_object(
  'waitlist_unconfirmed', 1, 'household_invites', 2, 'partner_staff_invites', 1, 'pilot_codes', 2, 'pilot_feedback', 1,
  'ai_answer_reports', 1, 'consent_history', 1, 'account_deletions', 1, 'moderation_reports', 2, 'moderation_reports_escalated', 2,
  'checkin_answers', 1, 'meetups_past', 0, 'expert_qa', 0),
  'the dry run counts the rows past each 30-day cut-off');
select test.ok(test.counts()::text = test.get('before'), 'and deletes nothing');
select test.ok((select count(*) from public.retention_runs) = 2 and (select dry_run from public.retention_runs order by id desc limit 1),
  'a dry run is recorded, marked as a dry run (0045)');
select test.ok(public.retention_preview('household_invites', interval '90 days') = 0
               and public.retention_preview('household_invites', interval '50 days') = 2
               and public.retention_preview('household_invites', interval '1 day') = 4,
  'retention_preview counts for any period without deleting');
select test.ok(test.counts()::text = test.get('before'), 'still nothing deleted');
select test.expect_error($$ select public.retention_preview('everything', interval '1 day') $$, 'invalid_input', 'preview only knows the listed items');

\echo '--- 3. switched on: exactly the right rows go'
create temporary table r3 as select public.run_retention() as j;
select test.ok((select j -> 'items' from r3) = (select j -> 'items' from r2), 'the real run deletes as many rows as the dry run counted');
select test.ok((select count(*) from public.retention_runs) = 3 and (select deleted from public.retention_runs order by id desc limit 1) = (select j -> 'items' from r3),
  'and is recorded with its counts');

select test.ok(not test.has('public.waitlist', 'id', 'w_old_unconf'), 'waitlist: an address never confirmed after 40 days is deleted');
select test.ok(test.has('public.waitlist', 'id', 'w_old_conf'), 'waitlist: a confirmed address is kept');
select test.ok(test.has('public.waitlist', 'id', 'w_new_unconf'), 'waitlist: a recent unconfirmed sign-up is kept');

select test.ok((select array_agg(code order by code) from public.household_invites) = array['EXPIRENEW2', 'LIVEINVITE', 'USEDRECENT'],
  'household invites: used or run out more than 30 days ago are deleted; live, recently used and recently expired codes stay');
select test.ok((select array_agg(code) from public.partner_staff_invites) = array['STAFFNEW22'], 'partner colleague links: the old expired one is deleted');
select test.ok((select array_agg(code order by code) from public.pilot_codes) = array['PEXPNEW001', 'PFOREVER01'],
  'pilot codes: cancelled or expired more than 30 days ago are deleted; open-ended and recently expired codes stay');
select test.ok((select code is null from public.pilot_members where user_id = :'U1'), 'and the person who joined with a deleted code stays in the pilot group');
select test.ok((select array_agg(what) from public.pilot_feedback) = array['New feedback'], 'pilot feedback: older than 30 days is deleted');
select test.ok((select array_agg(question order by question) from public.ai_answer_reports) = array['Old open question', 'Recently closed question'],
  'AI answer reports: closed more than 30 days ago are deleted; open ones are never deleted, however old');
select test.ok((select array_agg(id::text order by id) from public.consents)
               = array['2a000000-0000-4000-8000-000000000002', '2a000000-0000-4000-8000-000000000003', '2a000000-0000-4000-8000-000000000004', '2a000000-0000-4000-8000-000000000005'],
  'consent history: only an answer replaced more than 30 days ago is deleted; each person''s latest answer of each kind is kept');
select test.ok((select array_agg(account_id::text) from public.account_deletions) = array['2b000000-0000-4000-8000-000000000002'],
  'tombstones: older than 30 days are deleted');
select test.ok((select array_agg(id::text order by id) from public.reports) = array['2c000000-0000-4000-8000-000000000001', '2c000000-0000-4000-8000-000000000004'],
  'reports: closed more than 30 days ago are deleted, escalated or not (both periods set); open and recently closed stay');
select test.ok((select array_agg(id::text order by id) from public.concern_reports) = array['2d000000-0000-4000-8000-000000000001', '2d000000-0000-4000-8000-000000000004'],
  'concerns: the same');
select test.ok(not exists (select 1 from public.moderation_notes), 'the moderation notes of deleted reports and concerns go with them');
select test.ok((select array_agg(wave) from public.checkin_answers) = array[6::smallint] and exists (select 1 from public.checkin_enrolments where user_id = :'U1'),
  'check-in answers: given more than 30 days ago are deleted; the recent one and the enrolment stay');
select test.ok((select count(*) from auth.users) = 2 and (select count(*) from public.households) = 1 and (select count(*) from public.partner_orgs) = 1
               and (select count(*) from public.pilot_cohorts) = 1, 'accounts, households, organisations and pilot groups are untouched');

\echo '--- 4. nothing more on the next run; escalated reports keep their own period'
select test.ok((select bool_and(value in ('0', '"off"')) from jsonb_each(public.run_retention() -> 'items')), 'a second run deletes nothing');
-- Escalated records can be kept longer than the rest: put two back and give them a longer period.
insert into public.reports (id, reporter_id, reason, kind) values
  ('2c000000-0000-4000-8000-000000000005', :'U1', 'unsafe', 'person'), ('2c000000-0000-4000-8000-000000000006', :'U1', 'spam', 'person');
update public.reports set status = 'actioned', resolved_at = now() - interval '60 days' where id in ('2c000000-0000-4000-8000-000000000005', '2c000000-0000-4000-8000-000000000006');
insert into public.moderation_notes (report_id, kind, note) values ('2c000000-0000-4000-8000-000000000005', 'escalation', 'Passed to the council');
update public.retention_settings set period = interval '6 years' where item = 'moderation_reports_escalated';
select test.ok((public.run_retention() -> 'items' ->> 'moderation_reports')::int = 1, 'with a longer period for escalated ones, only the ordinary closed report goes');
select test.ok(exists (select 1 from public.reports where id = '2c000000-0000-4000-8000-000000000005'), 'the escalated one stays');

\echo '--- 5. the settings refuse silly periods'
select test.expect_error($$ update public.retention_settings set period = interval '7 days' where item = 'waitlist_unconfirmed' $$, '23514',
  'the waitlist period cannot be shorter than the 7 days a confirmation link works');
select test.expect_error($$ update public.retention_settings set period = interval '2 hours' where item = 'pilot_feedback' $$, '23514',
  'no period is shorter than a day');
select test.expect_error($$ select public.retention_preview('pilot_feedback', interval '1 hour') $$, 'invalid_input', 'and preview refuses one too');
update public.retention_settings set period = null where item = 'pilot_feedback';
select test.ok((public.run_retention() -> 'items' ->> 'pilot_feedback') = 'off', 'emptying a period switches that item off again');

\echo '--- 6. only the database owner and the service role'
set role anon;
select test.expect_error($$ select * from public.retention_settings $$, '42501', 'the public key cannot read the settings');
select test.expect_error($$ select public.run_retention() $$, '42501', 'or run the clean-up');
reset role;
set role authenticated;
select test.ok(set_config('request.jwt.claim.sub', :'U1', false) = :'U1', 'signed in as Una');
select test.expect_error($$ select * from public.retention_settings $$, '42501', 'signed-in people cannot read the settings');
select test.expect_error($$ update public.retention_settings set period = null $$, '42501', 'or change them');
select test.expect_error($$ select * from public.retention_runs $$, '42501', 'or read the runs');
select test.expect_error($$ select * from public.account_deletions $$, '42501', 'or the tombstones');
select test.expect_error($$ select public.run_retention() $$, '42501', 'or run the clean-up');
select test.expect_error($$ select public.retention_preview('pilot_feedback', interval '1 day') $$, '42501', 'or preview it');
select test.expect_error($$ select public.retention_apply('pilot_feedback', interval '1 day', false) $$, '42501', 'or call the worker function directly');
reset role;
set role service_role;
select test.ok(public.run_retention(true) -> 'items' ? 'pilot_codes', 'the service role can run it (a Worker''s daily cron instead of pg_cron)');
reset role;

\echo 'All retention checks passed.'
