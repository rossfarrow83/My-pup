-- Checks 0024_checkins.sql on a local PostgreSQL: agreeing to check-ins (validation, the consent record), the outbox
-- (an email per wave only with the person's say-so; answering, turning emails off, the email's unsubscribe link and
-- withdrawing cancel what is waiting), saving answers (only when due, only known answers, "no longer have" keeps only
-- the reason and the score, a skip holds nothing), row-level security (own rows only, direct inserts only for your own
-- enrolment, no updates or deletes), withdrawing (answers deleted, the withdrawal recorded), the reports (admins only,
-- counts only, nothing for a group under 10, no species split that would give a small group away, partners see only
-- people sharing with them), the subject access export and deleting an account. Run with supabase/tests/run.sh.
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e000000-0000-0000-0000-0000000000c1'
\set MOD '0e000000-0000-0000-0000-0000000000c2'
\set A   '0f000000-0000-0000-0000-0000000000c1'
\set B   '0f000000-0000-0000-0000-0000000000c2'
\set P   '0f000000-0000-0000-0000-0000000000c3'
\set WORDING 'Check-ins: a few optional questions at 1, 6 and 12 months. Only counts are reported. Stop any time in Me.'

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
create function test.pending(uid uuid) returns bigint language sql security definer as $$
  select count(*) from public.scheduled_sends where user_id = uid and template = 'checkin_due' and status = 'pending' $$;
create function test.wave_of(j jsonb, w integer, sp text) returns jsonb language sql as $$
  select x from jsonb_array_elements(j -> 'waves') x where (x ->> 'wave')::integer = w and x ->> 'species' = sp $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'),
  (:'A', 'alice@example.org'), (:'B', 'bob@example.org'), (:'P', 'pat@rescue.example');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');

\echo '--- nobody without an account; nothing readable by the public key'
set role anon;
select test.as_user('');
select test.expect_error($$ select * from public.checkin_answers $$, '42501', 'the public key cannot read answers');
select test.expect_error($$ select * from public.checkin_enrolments $$, '42501', 'or enrolments');
select test.expect_error($$ select public.checkin_enrol('dog', 'arrival', current_date, false, 'x', '2026-12') $$, '42501', 'or agree to check-ins');
select test.expect_error($$ select public.admin_checkin_outcomes() $$, '42501', 'or read the report');
reset role;

\echo '--- agreeing'
set role authenticated;
select test.as_user(:'A');
select test.expect_error(format('select public.checkin_enrol(%L, %L, current_date - 40, true, %L, %L)', 'fish', 'arrival', :'WORDING', '2026-12'), 'invalid_input', 'dogs and cats only');
select test.expect_error(format('select public.checkin_enrol(%L, %L, current_date + 10, true, %L, %L)', 'dog', 'arrival', :'WORDING', '2026-12'), 'invalid_input', 'not a date in the future');
select test.expect_error(format('select public.checkin_enrol(%L, %L, current_date - 500, true, %L, %L)', 'dog', 'arrival', :'WORDING', '2026-12'), 'invalid_input', 'nor more than 13 months ago');
select test.expect_error(format('select public.checkin_enrol(%L, %L, current_date - 40, true, %L, %L)', 'dog', 'arrival', 'ok', '2026-12'), 'invalid_input', 'the wording shown is kept, so it must be there');
select test.expect_error(format('select public.checkin_enrol(%L, %L, current_date - 40, true, %L, %L)', 'dog', 'arrival', :'WORDING', 'Version 1!'), 'invalid_input', 'and its version');
select test.ok((public.checkin_enrol('dog', 'arrival', current_date - 40, true, :'WORDING', '2026-12', 'cy') -> 'waves' -> 0 ->> 'due') = (current_date - 40 + interval '1 month')::date::text,
  'Alice agrees, with emails; the first check-in is a month after her puppy came home');
select test.ok((select count(*) = 1 and bool_and(granted and emails and wording = :'WORDING') from public.checkin_consents), 'the exact wording she saw is kept with her yes');
select test.ok((select count(*) = 1 from public.checkin_enrolments), 'she can read her enrolment');
select test.expect_error($$ update public.checkin_enrolments set emails = false $$, '42501', 'but not change it directly');
select test.expect_error($$ insert into public.checkin_consents (user_id, species, granted, wording, version) values (auth.uid(), 'dog', true, 'x', '1') $$, '42501', 'or write consent records');
reset role;
select test.ok(test.pending(:'A') = 3, 'an email is waiting for each of the three check-ins');
select test.ok((select due_at <= now() + interval '1 minute' and locale = 'cy' and vars = '{"wave": "1", "species": "dog"}'::jsonb
                from public.scheduled_sends where user_id = :'A' and vars ->> 'wave' = '1'), 'the overdue one goes now, in her language, with no answers in it');
select test.ok((select due_at = ((current_date - 40 + interval '12 months')::timestamp + interval '9 hours') at time zone 'UTC'
                from public.scheduled_sends where user_id = :'A' and vars ->> 'wave' = '12'), 'the later ones on their day at 9am');
select test.ok(public.email_category('checkin_due') = 'checkins' and public.email_category('stalled_1') = 'reminders'
               and public.email_category('moderator_alert') = 'staff', 'check-in emails have their own category; the others are unchanged');

set role authenticated;
select test.as_user(:'B');
select public.checkin_enrol('cat', 'certificate', current_date - 200, false, :'WORDING', '2026-12');
reset role;
select test.ok(test.pending(:'B') = 0, 'no emails for Bob, who did not ask for them');

\echo '--- answering'
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.checkin_submit('dog', 6, '{"still_have": "yes"}') $$, 'not_due', 'not before a check-in is due');
select test.expect_error($$ select public.checkin_submit('cat', 1, '{}') $$, 'not_enrolled', 'only for an animal she agreed for');
select test.expect_error($$ select public.checkin_submit('dog', 3, '{}') $$, 'invalid_input', 'only waves 1, 6 and 12');
select test.expect_error(format('select public.checkin_submit(%L, 1, %L)', 'dog', jsonb_build_object('other', repeat('x', 2100))), 'invalid_input', 'answers are small');
select public.checkin_submit('dog', 1, '{"still_have": "yes", "vet_registered": "not_yet", "insured": "maybe", "microchip_ok": "yes",
  "behaviour": ["chewing", "alone", "litter", "chewing", "unknown"], "confidence": 7, "name": "Biscuit", "not_kept_reason": "died"}');
select test.ok((select still_have = 'yes' and vet_registered = 'not_yet' and insured is null and microchip_ok = 'yes' and behaviour = array['alone', 'chewing']
                and confidence = 7 and not_kept_reason is null and not skipped from public.checkin_answers where wave = 1),
  'known answers are kept; unknown ones, other species'' codes and a reason that does not apply are left out');
select public.checkin_submit('dog', 1, '{"still_have": "yes", "behaviour": ["fear", "none"], "confidence": 11}');
select test.ok((select behaviour = array['none'] and confidence is null and vet_registered is null and (select count(*) from public.checkin_answers) = 1
                from public.checkin_answers where wave = 1), 'answering again replaces the answers; "none" stands alone; scores are 0 to 10');
select test.expect_error($$ update public.checkin_answers set confidence = 1 $$, '42501', 'answers cannot be changed directly');
select test.expect_error($$ delete from public.checkin_answers $$, '42501', 'or deleted directly');
select test.expect_error(format('insert into public.checkin_answers (user_id, species, wave, still_have) values (%L, %L, 6, %L)', :'B', 'cat', 'yes'), '42501', 'nor added for someone else');
select test.expect_error($$ insert into public.checkin_answers (user_id, species, wave, still_have) values (auth.uid(), 'cat', 6, 'yes') $$, '42501', 'or for an animal she did not agree for');
select test.expect_error($$ insert into public.checkin_answers (user_id, species, wave, still_have, insured) values (auth.uid(), 'dog', 6, 'no', 'yes') $$, '23514',
  'the table refuses animal questions when they no longer have the animal');
select test.expect_error($$ insert into public.checkin_answers (user_id, species, wave, behaviour) values (auth.uid(), 'dog', 6, array['none', 'fear']) $$, '23514', 'and "none" with a problem');
reset role;
select test.ok(test.pending(:'A') = 2 and (select status from public.scheduled_sends where user_id = :'A' and vars ->> 'wave' = '1') = 'cancelled',
  'answering a check-in cancels its email; the later ones still wait');

set role authenticated;
select test.as_user(:'B');
select public.checkin_submit('cat', 6, '{"skipped": true, "still_have": "yes", "confidence": 5}');
select test.ok((select skipped and still_have is null and confidence is null from public.checkin_answers), 'a skipped check-in is recorded with no answers');
select public.checkin_submit('cat', 1, '{"still_have": "no", "not_kept_reason": "rehomed", "vet_registered": "yes", "behaviour": ["biting"], "confidence": 3}');
select test.ok((select still_have = 'no' and not_kept_reason = 'rehomed' and vet_registered is null and behaviour is null and confidence = 3
                from public.checkin_answers where wave = 1), 'no longer having the cat keeps only the reason and the score');
select test.ok((select count(*) from public.checkin_answers) = 2 and (select count(*) from public.checkin_enrolments) = 1, 'Bob sees only his own rows');
select test.ok(jsonb_array_length(public.checkin_mine() -> 'answers') = 2 and not (public.checkin_mine()::text like '%user_id%'), 'checkin_mine gives them back for another phone');
reset role;

\echo '--- emails off: in the app, and from the link in an email'
set role authenticated;
select test.as_user(:'B');
select public.checkin_set_emails('cat', true);
reset role;
select test.ok(test.pending(:'B') = 1, 'Bob turns emails on: only his 12-month check-in is still to come');
set role authenticated;
select public.checkin_set_emails('cat', false);
select test.expect_error($$ select public.checkin_set_emails('dog', true) $$, 'not_enrolled', 'only for an animal he agreed for');
reset role;
select test.ok(test.pending(:'B') = 0, 'and off again: nothing waits');
set role authenticated;
select test.expect_error(format('select public.checkin_emails_off(%L)', :'A'), '42501', 'the unsubscribe function is the email Worker''s alone');
reset role;
set role service_role;
select public.checkin_emails_off(:'A');
reset role;
select test.ok(test.pending(:'A') = 0 and (select not emails from public.checkin_enrolments where user_id = :'A'), 'the unsubscribe link turns Alice''s check-in emails off');
select test.ok((select wording like '%unsubscribe link%' and granted and not emails from public.checkin_consents where user_id = :'A' order by id desc limit 1),
  'and records it');

\echo '--- reports: counts only, and nothing for a small group'
-- 9 more dog people answer the 1-month check-in (10 with Alice); 3 cat people (4 with Bob).
insert into auth.users (id, email) select ('0f000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid, 'p' || i || '@example.org' from generate_series(1, 12) i;
insert into public.checkin_enrolments (user_id, species, anchor_kind, anchor_date, version)
  select ('0f000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid, case when i <= 9 then 'dog' else 'cat' end, 'arrival', current_date - 60, '2026-12'
  from generate_series(1, 12) i;
insert into public.checkin_answers (user_id, species, wave, still_have, vet_registered, insured, behaviour, confidence)
  select ('0f000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid, case when i <= 9 then 'dog' else 'cat' end, 1, 'yes',
         case when i <= 6 then 'yes' else 'not_yet' end, case when i % 2 = 0 then 'yes' else 'no' end,
         case when i <= 9 then array['barking'] else array['scratching'] end, i % 11
  from generate_series(1, 12) i;

set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.admin_checkin_outcomes() $$, 'not_admin', 'not for someone who is not staff');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_checkin_outcomes() $$, 'not_admin', 'nor for a moderator (admins only)');
select test.ok((select count(*) from public.checkin_answers) = 0, 'staff see no rows directly');
select test.as_user(:'ADM');
create temp table rep as select public.admin_checkin_outcomes() as j;
select test.ok((select (j ->> 'min_group')::integer = 10 and (j ->> 'enrolled')::integer = 14 from rep), 'the report says the minimum group size and how many take part');
select test.ok((select test.wave_of(j, 1, 'all') ->> 'answered' = '14' and test.wave_of(j, 1, 'all') ->> 'suppressed' = 'false'
                and test.wave_of(j, 1, 'all') -> 'still_have' ->> 'no' = '1' and test.wave_of(j, 1, 'all') -> 'not_kept' ->> 'rehomed' = '1'
                and test.wave_of(j, 1, 'all') -> 'behaviour' ->> 'barking' = '9' and test.wave_of(j, 1, 'all') -> 'behaviour' ->> 'none' = '1' from rep),
  '1 month: 14 answers, counted');
select test.ok((select test.wave_of(j, 1, 'dog') ->> 'suppressed' = 'true' and test.wave_of(j, 1, 'cat') ->> 'suppressed' = 'true'
                and test.wave_of(j, 1, 'dog') ->> 'answered' is null from rep),
  'with only 4 cat answers, neither species is shown (dogs would give the cats away by subtraction)');
select test.ok((select test.wave_of(j, 6, 'all') ->> 'suppressed' = 'true' and test.wave_of(j, 6, 'all') ->> 'skipped' is null from rep),
  '6 months: one skip and no answers, so no numbers at all');
select test.ok((select j::text !~ '0f000000|alice|Biscuit' from rep), 'no account ids or emails in the report');
-- Two more cat people answer: 6 cats is still too few; with 10 cats the species split appears.
reset role;
insert into auth.users (id, email) select ('0f000000-0000-0000-0000-0000000002' || lpad(i::text, 2, '0'))::uuid, 'q' || i || '@example.org' from generate_series(1, 6) i;
insert into public.checkin_enrolments (user_id, species, anchor_kind, anchor_date, version)
  select ('0f000000-0000-0000-0000-0000000002' || lpad(i::text, 2, '0'))::uuid, 'cat', 'arrival', current_date - 60, '2026-12' from generate_series(1, 6) i;
insert into public.checkin_answers (user_id, species, wave, still_have, confidence)
  select ('0f000000-0000-0000-0000-0000000002' || lpad(i::text, 2, '0'))::uuid, 'cat', 1, 'yes', 8 from generate_series(1, 6) i;
set role authenticated;
select test.as_user(:'ADM');
select test.ok(test.wave_of(public.admin_checkin_outcomes(), 1, 'cat') ->> 'answered' = '10' and test.wave_of(public.admin_checkin_outcomes(), 1, 'dog') ->> 'answered' = '10',
  'with 10 of each, each species is shown');
select test.expect_error($$ select public.admin_checkin_export(-1) $$, 'invalid_input', 'a CSV download states its row count');
select public.admin_checkin_export(42);
reset role;
select test.ok((select count(*) = 1 from public.admin_audit where action = 'export_outcomes_csv' and actor_id = :'ADM' and detail ->> 'rows' = '42'),
  'a CSV download of the counts is recorded in the audit log');

\echo '--- partners: only their own group, only people sharing with them'
insert into public.partner_orgs (id, name, type, area, verification) values ('0d000000-0000-0000-0000-0000000000c1', 'Happy Paws Rescue', 'rescue', 'Leith', 'verified');
insert into public.partner_members (org_id, user_id, role) values ('0d000000-0000-0000-0000-0000000000c1', :'P', 'owner');
insert into public.cohort_memberships (org_id, user_id, sharing, sharing_since)
  select '0d000000-0000-0000-0000-0000000000c1', ('0f000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid, i <= 9, case when i <= 9 then now() end
  from generate_series(1, 12) i;
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.partner_checkin_outcomes('0d000000-0000-0000-0000-0000000000c1') $$, 'not_partner_member', 'only the partner''s own staff');
select test.as_user(:'P');
select test.ok((select test.wave_of(j, 1, 'all') ->> 'suppressed' = 'true' and j ->> 'enrolled' is null
                and jsonb_array_length(j -> 'waves') = 3 from (select public.partner_checkin_outcomes('0d000000-0000-0000-0000-0000000000c1') j) z),
  'with 9 people sharing, the partner sees no numbers (and never a species split)');
reset role;
update public.cohort_memberships set sharing = true, sharing_since = now() where org_id = '0d000000-0000-0000-0000-0000000000c1';
set role authenticated;
select test.as_user(:'P');
select test.ok((select test.wave_of(j, 1, 'all') ->> 'answered' = '12' from (select public.partner_checkin_outcomes('0d000000-0000-0000-0000-0000000000c1') j) z),
  'with 12 sharing, their 12 answers are counted, and nobody else''s');
reset role;

\echo '--- withdrawing'
set role authenticated;
select test.as_user(:'B');
select public.checkin_set_emails('cat', true);
select public.checkin_withdraw(null, 'Stop check-ins: your answers are deleted and no more questions or emails.');
select test.ok((select count(*) from public.checkin_answers) = 0 and (select count(*) from public.checkin_enrolments) = 0, 'Bob''s answers and enrolment are deleted');
select test.ok((select not granted and wording like 'Stop check-ins%' from public.checkin_consents order by id desc limit 1), 'his withdrawal is recorded with the wording shown');
select test.expect_error($$ select public.checkin_submit('cat', 1, '{}') $$, 'not_enrolled', 'no more answers after withdrawing');
reset role;
select test.ok(test.pending(:'B') = 0, 'and no more emails');

\echo '--- download my data, and deleting an account'
set role authenticated;
select test.as_user(:'A');
select test.ok((select jsonb_array_length(j -> 'checkins' -> 'answers') = 1 and jsonb_array_length(j -> 'checkins' -> 'consents') = 2
                and j -> 'checkins' -> 'enrolments' -> 0 ->> 'species' = 'dog' and not (j -> 'checkins')::text like '%user_id%'
                from (select public.export_my_data() j) z), 'Alice''s download has her check-ins, consents and enrolment');
reset role;
delete from auth.users where id = :'A';
select test.ok(not exists (select 1 from public.checkin_answers where user_id = :'A') and not exists (select 1 from public.checkin_consents where user_id = :'A')
               and not exists (select 1 from public.checkin_enrolments where user_id = :'A'), 'deleting her account deletes every check-in row');
select test.ok(exists (select 1 from public.retention_settings where item = 'checkin_answers' and period is null), 'the retention item is there, off until a period is set');

\echo 'checkins_check: all passed'
