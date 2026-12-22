-- Checks 0049_secreview3.sql (docs/security-review-2.md, "Accepted, or for the owner to decide", acted on) on a local
-- PostgreSQL with Supabase's default privileges:
--   1. launch_status() gives exactly the answers 0042's version gave (worked out here the old way, the queue twice), for
--      everyone in a queue with referrals, below and above 5 confirmed; it is volatile now and still open to the public
--      key; a sign-up's keys may ask 30 times a minute, then get too_many_requests until the minute is over; other
--      people, unknown and unconfirmed keys are not affected and touch no row.
--   2. admin_pilot_surveys(): dates only (no times), no locale on any row, the languages as counts per pilot group.
--   3. retention: the service role cannot insert, update, delete or truncate retention_control, retention_settings,
--      retention_runs or retention_inventory; run_retention() (as the service role), retention_switch() and the admin
--      switch still work.
-- Run with supabase/tests/run.sh. Every check raises an error when it fails, so the script stops at the first.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\set ADM '0e000000-0000-0000-0000-0000000000a9'
\set A   '0f000000-0000-0000-0000-0000000000a9'
\set B   '0f000000-0000-0000-0000-0000000000b9'
\set C   '0f000000-0000-0000-0000-0000000000c9'
\set K1  '0c000000-0000-0000-0000-0000000000a9'
\set K2  '0c000000-0000-0000-0000-0000000000b9'
\set WORDING 'Yes, send me occasional emails with news, tips and offers from Trial Run. I can unsubscribe at any time.'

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
-- A status key for each test address (43 characters, the shape launch_new_key() makes).
create function test.key(addr text) returns text language sql immutable as $$ select rpad(translate(md5(addr), '0123456789', 'ghijklmnop') || md5(addr || 'k'), 43, 'x') $$;
-- 0042's launch_status(), worked out as it did (the queue twice), to compare with.
create function test.old_status(p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.launch_settings%rowtype; e text; conf timestamptz; tot integer; me record; rule jsonb;
begin
  select * into s from public.launch_settings l where l.id;
  rule := jsonb_build_object('bonus', coalesce(s.referral_bonus, 0), 'cap', coalesce(s.referral_cap, 0), 'placeholder', coalesce(s.placeholder, true));
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{40,64}$' then return rule || jsonb_build_object('state', 'pending'); end if;
  select lower(w.email), w.confirmed_at into e, conf from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id
    where q.key_hashes @> array[public.launch_key_hash(p_key)] limit 1;
  if e is null or conf is null then return rule || jsonb_build_object('state', 'pending'); end if;
  select count(*)::integer into tot from public.launch_queue();
  select * into me from public.launch_queue() x where x.email_key = e;
  if not found then return rule || jsonb_build_object('state', 'pending'); end if;
  return rule || jsonb_build_object('state', 'confirmed', 'referrals', me.referrals,
    'position', case when tot >= 5 then me.place end, 'total', case when tot >= 5 then tot end);
end $$;
create function test.addrs() returns setof text language sql security definer as $$ select w.email from public.waitlist w union all select 'nobody@example.test' $$;
-- True when launch_status() and the old way agree for every test address (and two keys that match nobody).
create function test.same_answers() returns boolean language plpgsql as $$
declare a text; ok boolean := true;
begin
  for a in select test.addrs() loop
    if public.launch_status(test.key(a)) is distinct from test.old_status(test.key(a)) then
      raise notice 'differs for %: % against %', a, public.launch_status(test.key(a)), test.old_status(test.key(a));
      ok := false;
    end if;
  end loop;
  return ok and public.launch_status('<script>') = test.old_status('<script>') and public.launch_status(null) = test.old_status(null);
end $$;
create function test.reset_calls() returns void language sql security definer as $$ update public.waitlist_queue set status_calls = 0, status_window = null $$;
create function test.calls(addr text) returns integer language sql security definer as $$
  select q.status_calls from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id where w.email = addr $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'A', 'alice@example.test'), (:'B', 'bob@example.test'), (:'C', 'cai@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder');


\echo '--- 1. launch_status(): the catalogue'
select test.ok((select provolatile = 'v' and prosecdef from pg_proc where oid = 'public.launch_status(text)'::regprocedure), 'launch_status is volatile now (it counts the call) and runs as its owner');
select test.ok(has_function_privilege('anon', 'public.launch_status(text)', 'execute') and has_function_privilege('authenticated', 'public.launch_status(text)', 'execute')
  and has_function_privilege('service_role', 'public.launch_status(text)', 'execute'), 'the public key may still ask its status');
select test.ok(not has_table_privilege('anon', 'public.waitlist_queue', 'select,insert,update,delete')
  and not has_column_privilege('anon', 'public.waitlist_queue', 'status_calls', 'update')
  and not has_column_privilege('authenticated', 'public.waitlist_queue', 'status_window', 'update'), 'the call counters are not reachable through the API');

\echo '--- 1. the same answers as before, below 5 confirmed'
-- p1 .. p3 confirmed, u1 not; each with its own key.
insert into public.waitlist (email, marketing_consent, consent_wording, created_at, confirmed_at)
  select 'p' || i || '@example.test', false, :'WORDING', now() - interval '1 day' + (i || ' minutes')::interval, now() - interval '1 day' + (i || ' minutes')::interval from generate_series(1, 3) i;
insert into public.waitlist (email, marketing_consent, consent_wording) values ('u1@example.test', false, :'WORDING');
update public.waitlist_queue q set key_hashes = array[public.launch_key_hash(test.key(w.email))] from public.waitlist w where w.id = q.waitlist_id;
set role anon;
select test.ok(test.same_answers(), 'with 3 confirmed: the same answers (no place or total under 5)');
select test.ok((public.launch_status(test.key('p2@example.test')) ->> 'state') = 'confirmed' and public.launch_status(test.key('p2@example.test')) ->> 'position' is null, 'p2 is confirmed, with no place shown');
reset role;

\echo '--- 1. the same answers as before, with referrals and the cap'
-- p4 .. p12 confirmed; f1 .. f4 join through p9 (f1, f2, f3 confirmed), g1 through p2 (confirmed), and p5 joins twice.
insert into public.waitlist (email, marketing_consent, consent_wording, created_at, confirmed_at)
  select 'p' || i || '@example.test', false, :'WORDING', now() - interval '1 day' + (i || ' minutes')::interval, now() - interval '1 day' + (i || ' minutes')::interval from generate_series(4, 12) i;
insert into public.waitlist (email, marketing_consent, consent_wording, created_at, confirmed_at)
  select 'f' || i || '@example.test', false, :'WORDING', now() - interval '2 hours' + (i || ' minutes')::interval,
         case when i < 4 then now() - interval '1 hour' + (i || ' minutes')::interval end from generate_series(1, 4) i;
insert into public.waitlist (email, marketing_consent, consent_wording, created_at, confirmed_at)
  values ('g1@example.test', false, :'WORDING', now() - interval '90 minutes', now() - interval '80 minutes'),
         ('P5@example.test', false, :'WORDING', now() - interval '10 minutes', now() - interval '5 minutes');
update public.waitlist_queue q set referred_by = (select id from public.waitlist where email = 'p9@example.test')
  from public.waitlist w where w.id = q.waitlist_id and w.email like 'f%';
update public.waitlist_queue q set referred_by = (select id from public.waitlist where email = 'p2@example.test')
  from public.waitlist w where w.id = q.waitlist_id and w.email = 'g1@example.test';
update public.waitlist_queue q set key_hashes = array[public.launch_key_hash(test.key(w.email))] from public.waitlist w where w.id = q.waitlist_id;
select test.ok((select count(*) from public.launch_queue()) = 16 and (select referrals from public.launch_queue() where email_key = 'p9@example.test') = 3,
  'the queue: 16 confirmed addresses, p9 with 3 confirmed friends');
set role anon;
select test.ok(test.same_answers(), 'with 16 confirmed and referrals: the same answers for every key');
select test.ok((select (s ->> 'total')::int = 16 and (s ->> 'referrals')::int = 3 and (s ->> 'position')::int < 9 from public.launch_status(test.key('p9@example.test')) s),
  'p9 has moved up, out of 16');
reset role;
update public.launch_settings set referral_cap = 1, referral_bonus = 7;
select test.reset_calls();
set role anon;
select test.ok(test.same_answers(), 'with another bonus and cap: still the same answers');
reset role;
update public.launch_settings set referral_cap = 10, referral_bonus = 5;
select test.ok(test.calls('u1@example.test') = 0 and test.calls('f4@example.test') = 0, 'asking with an unconfirmed key changes no row');

\echo '--- 1. at most 30 calls a minute per sign-up'
select test.reset_calls();
set role anon;
do $$ begin for i in 1 .. 30 loop perform public.launch_status(test.key('p3@example.test')); end loop; end $$;
select test.expect_error($$ select public.launch_status(test.key('p3@example.test')) $$, 'too_many_requests', 'the 31st call in a minute is refused');
select test.expect_error($$ select public.launch_status(test.key('p3@example.test')) $$, 'too_many_requests', 'and so is the next');
select test.ok((public.launch_status(test.key('p4@example.test')) ->> 'state') = 'confirmed', 'someone else is not affected');
do $$ begin for i in 1 .. 50 loop perform public.launch_status('nobody-has-this-key-0123456789012345678901234'); perform public.launch_status(test.key('u1@example.test')); end loop; end $$;
select test.ok((public.launch_status('nobody-has-this-key-0123456789012345678901234') ->> 'state') = 'pending', 'an unknown key is never limited: it still looks like an unconfirmed one');
reset role;
select test.ok(test.calls('p3@example.test') = 30 and test.calls('u1@example.test') = 0, 'the count stays at 30 (the refusals are rolled back); unconfirmed keys count nothing');
update public.waitlist_queue q set status_window = now() - interval '61 seconds' from public.waitlist w where w.id = q.waitlist_id and w.email = 'p3@example.test';
set role anon;
select test.ok((public.launch_status(test.key('p3@example.test')) ->> 'state') = 'confirmed', 'once the minute is over, it answers again');
reset role;
select test.ok(test.calls('p3@example.test') = 1, 'with the count started again');

\echo '--- 1. one sign-up''s keys share the limit'
update public.waitlist_queue q set key_hashes = array[public.launch_key_hash(test.key('p6@example.test')), public.launch_key_hash(test.key('p6-phone2@example.test'))]
  from public.waitlist w where w.id = q.waitlist_id and w.email = 'p6@example.test';
select test.reset_calls();
set role anon;
do $$ begin for i in 1 .. 15 loop perform public.launch_status(test.key('p6@example.test')); perform public.launch_status(test.key('p6-phone2@example.test')); end loop; end $$;
select test.expect_error($$ select public.launch_status(test.key('p6-phone2@example.test')) $$, 'too_many_requests', 'two phones of one sign-up share the 30');
reset role;
select test.reset_calls();


\echo '--- 2. admin_pilot_surveys(): dates only, languages as counts'
insert into public.pilot_cohorts (id, label) values (:'K1', 'Swansea puppy cohort'), (:'K2', 'Leeds kitten cohort');
insert into public.pilot_members (user_id, cohort_id) values (:'A', :'K1'), (:'B', :'K1'), (:'C', :'K2');
set role authenticated;
select test.as_user(:'A');
insert into public.pilot_survey_responses (survey, answers, locale, started_at, completed_at) values ('entry', '{"S1":"puppy"}', 'cy', now() - interval '3 days 7 minutes', now() - interval '3 days');
insert into public.pilot_survey_responses (survey, answers, locale, started_at, completed_at) values ('exit', '{"E10":"neither"}', 'cy', now() - interval '9 minutes', now());
select test.as_user(:'B');
insert into public.pilot_survey_responses (survey, answers, locale, completed_at) values ('entry', '{"S1":"rescue"}', 'en', now() - interval '2 days');
select test.as_user(:'C');
insert into public.pilot_survey_responses (survey, answers, locale, started_at, completed_at) values ('entry', '{"S1":"kitten"}', 'de', now() - interval '1 day 4 minutes', now() - interval '1 day');
select test.as_user(:'ADM');
select test.put('s', public.admin_pilot_surveys(null));
select test.ok(jsonb_array_length(test.get('s') -> 'rows') = 4, 'every row is there');
select test.ok(not exists (select 1 from jsonb_array_elements(test.get('s') -> 'rows') r where r ? 'locale' or r ? 'started_at' or r ? 'completed_at' or r ? 'user_id' or r ? 'free_text'),
  'no row has a locale, a time, an account or free text');
select test.ok((select bool_and((r ->> 'completed_on') ~ '^\d{4}-\d{2}-\d{2}$' and (r ->> 'started_on' is null or (r ->> 'started_on') ~ '^\d{4}-\d{2}-\d{2}$'))
  from jsonb_array_elements(test.get('s') -> 'rows') r), 'started_on and completed_on are dates, with no time of day');
select test.ok((test.get('s') -> 'rows')::text !~ '\d{2}:\d{2}', 'nothing in the rows has a time of day');
select test.ok((select count(*) from jsonb_array_elements(test.get('s') -> 'rows') r where r ->> 'started_on' is null) = 1, 'a survey with no start time has started_on null');
select test.ok((select r ->> 'completed_on' from jsonb_array_elements(test.get('s') -> 'rows') r where r ->> 'survey' = 'exit') = to_char(now() at time zone 'UTC', 'YYYY-MM-DD'),
  'completed_on is the day it was finished (UTC)');
select test.ok((test.get('s') -> 'locales') = jsonb_build_array(
    jsonb_build_object('cohort_id', :'K2', 'cohort', 'Leeds kitten cohort', 'locale', 'de', 'surveys', 1),
    jsonb_build_object('cohort_id', :'K1', 'cohort', 'Swansea puppy cohort', 'locale', 'cy', 'surveys', 2),
    jsonb_build_object('cohort_id', :'K1', 'cohort', 'Swansea puppy cohort', 'locale', 'en', 'surveys', 1)),
  'the languages come only as counts per pilot group');
select test.ok(jsonb_array_length(public.admin_pilot_surveys(:'K2') -> 'locales') = 1 and jsonb_array_length(public.admin_pilot_surveys(:'K2') -> 'rows') = 1, 'and follow the group asked for');
select test.ok((select count(*) from jsonb_array_elements(test.get('s') -> 'rows') r where r ->> 'respondent' = (select r2 ->> 'respondent' from jsonb_array_elements(test.get('s') -> 'rows') r2 where r2 ->> 'survey' = 'exit')) = 2,
  'the respondent number still pairs one person''s entry and exit');
select test.as_user(:'B');
select test.expect_error($$ select public.admin_pilot_surveys(null) $$, 'not_admin', 'still admins only');
reset role;
set role anon;
select test.expect_error($$ select public.admin_pilot_surveys(null) $$, '42501', 'and closed to the public key');
reset role;


\echo '--- 3. retention: only the functions change the switch, the periods, the run log and the inventory'
select test.ok(not has_table_privilege('service_role', 'public.retention_control', 'insert') and not has_table_privilege('service_role', 'public.retention_control', 'update')
  and not has_table_privilege('service_role', 'public.retention_control', 'delete') and not has_table_privilege('service_role', 'public.retention_control', 'truncate'),
  'the service role may not insert, update, delete or truncate retention_control');
select test.ok((select bool_and(not has_table_privilege('service_role', t, 'insert') and not has_table_privilege('service_role', t, 'update')
    and not has_table_privilege('service_role', t, 'delete') and not has_table_privilege('service_role', t, 'truncate'))
  from unnest(array['public.retention_settings', 'public.retention_runs', 'public.retention_inventory']) t), 'nor retention_settings, retention_runs or retention_inventory');
set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);   -- as PostgREST sets it for the service key
select test.expect_error($$ update public.retention_control set retention_enabled = true $$, '42501', 'a Worker cannot flip the switch in the table');
select test.expect_error($$ insert into public.retention_settings (item, what) values ('x_test', 'x') $$, '42501', 'or add a period');
select test.expect_error($$ update public.retention_settings set period = interval '1 day' $$, '42501', 'or change one');
select test.expect_error($$ delete from public.retention_runs $$, '42501', 'or delete the run log');
select test.expect_error($$ truncate public.retention_inventory $$, '42501', 'or empty the inventory');
select test.ok((public.run_retention(null) ->> 'dry_run')::boolean, 'run_retention() still works for the service role (a dry run while the switch is off)');
select test.expect_error($$ select public.retention_switch(true, 'From a Worker') $$, '42501', 'and the switch function is still closed to it');
reset role;
select set_config('request.jwt.claim.role', '', false);
select test.ok((select count(*) from public.retention_runs where via = 'service') = 1, 'the service role''s run is in the log');
select test.ok((public.retention_switch(true, 'D10 agreed (test)') ->> 'enabled')::boolean, 'retention_switch() still works (the owner, in the SQL editor)');
select test.ok((select retention_enabled from public.retention_control), 'and turns it on');
set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);
select test.ok(not (public.run_retention(null) ->> 'dry_run')::boolean, 'and with the switch on, the service role''s run is a real one');
reset role;
select set_config('request.jwt.claim.role', '', false);
set role authenticated;
select test.as_user(:'ADM');
select test.ok(not (public.admin_retention_switch(false, 'Paused while we check (test)') ->> 'enabled')::boolean, 'the admin console''s switch still works');
reset role;
select test.ok(not (select retention_enabled from public.retention_control), 'and the switch is off again');

\echo 'secreview3 checks passed'
