-- Checks 0046_pilot_trends.sql on a local PostgreSQL: the weekly snapshots of the pilot report. Row-level security and
-- grants (nobody reads or writes the table through the API; the public key, signed-in people and moderators cannot take,
-- read or export snapshots; admins can, with a reason for taking one, in the audit log; the service role can only take
-- one); the counts match the weekly report's (per group, all groups, the surveys, day-1 and day-7 return as Insights
-- counts them); one row per ISO week and group however often it is taken (idempotent); counts only (no text, ids, dates
-- or unknown names can be stored); nothing while there is no pilot group; the weekly report itself unchanged; the
-- pg_cron job (a stand-in); deleting a group takes its rows; and the retention inventory row and its 24-month item
-- (an assumption, P158), counted by 0045's dry run. Run with supabase/tests/run.sh. Every check raises an error when it fails.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\set ADM '0e000000-0000-0000-0000-0000000046a1'
\set MOD '0e000000-0000-0000-0000-0000000046a2'
\set A   '0f000000-0000-0000-0000-0000000046b1'
\set B   '0f000000-0000-0000-0000-0000000046b2'
\set C   '0f000000-0000-0000-0000-0000000046b3'
\set D   '0f000000-0000-0000-0000-0000000046b4'
\set K1  '46000000-0000-4000-8000-00000000000a'
\set K2  '46000000-0000-4000-8000-00000000000b'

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
-- this week's row for a group (null: all groups), from an admin_pilot_snapshots() answer
create function test.row_for(j jsonb, cohort text) returns jsonb language sql as $$
  select x -> 'counts' from jsonb_array_elements(j -> 'snapshots') x
  where (x ->> 'week')::date = (j ->> 'week')::date and (x ->> 'cohort_id') is not distinct from cohort $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

\echo '--- the catalogue: row-level security and grants'
select test.ok((select c.relrowsecurity from pg_class c where c.oid = 'public.pilot_report_snapshots'::regclass), 'row-level security is on');
select test.ok(not exists (select 1 from pg_policies where tablename = 'pilot_report_snapshots'), 'with no policies: nobody reads or writes it through the API');
select test.ok(not has_table_privilege('anon', 'public.pilot_report_snapshots', 'select,insert,update,delete,truncate,references,trigger')
  and not has_table_privilege('authenticated', 'public.pilot_report_snapshots', 'select,insert,update,delete,truncate,references,trigger'),
  'the public key and signed-in people have no table rights at all');
select test.ok(not has_sequence_privilege('anon', 'public.pilot_report_snapshots_id_seq', 'usage,select,update')
  and not has_sequence_privilege('authenticated', 'public.pilot_report_snapshots_id_seq', 'usage,select,update'), 'nor its id sequence');
select test.ok(not has_function_privilege('anon', 'public.admin_pilot_snapshots()', 'execute')
  and not has_function_privilege('anon', 'public.admin_take_pilot_snapshot(text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_pilot_snapshot_export(integer)', 'execute')
  and not has_function_privilege('anon', 'public.take_pilot_snapshot()', 'execute'), 'the public key can call none of the functions');
select test.ok(has_function_privilege('authenticated', 'public.admin_pilot_snapshots()', 'execute')
  and has_function_privilege('authenticated', 'public.admin_take_pilot_snapshot(text)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_pilot_snapshot_export(integer)', 'execute'), 'signed-in sessions can call the console''s three (each checks admin_users)');
select test.ok(not has_function_privilege('authenticated', 'public.take_pilot_snapshot()', 'execute')
  and not has_function_privilege('authenticated', 'public.pilot_snapshot_core(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.pilot_snapshot_current()', 'execute')
  and not has_function_privilege('authenticated', 'public.pilot_report_counts()', 'execute')
  and not has_function_privilege('authenticated', 'public.pilot_snapshot_schedule()', 'execute')
  and not has_function_privilege('authenticated', 'public.admin_pilot_report_before_surveys()', 'execute'),
  'but not the taking itself, the counts without the admin check, or the schedule');
select test.ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
                from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('pilot_report_counts', 'pilot_snapshot_current', 'pilot_snapshot_core',
                  'take_pilot_snapshot', 'admin_take_pilot_snapshot', 'admin_pilot_snapshots', 'admin_pilot_snapshot_export', 'pilot_snapshot_schedule')),
  'every function that reads or writes snapshots is security definer with an empty search_path');
select test.ok(has_function_privilege('authenticated', 'public.admin_pilot_report()', 'execute') and not has_function_privilege('anon', 'public.admin_pilot_report()', 'execute'),
  'the weekly report keeps its grants');

\echo '--- the retention inventory (0045)'
select test.ok((select rule = 'period' and items = '{pilot_snapshots}' from public.retention_inventory where tbl = 'public.pilot_report_snapshots'),
  'the table has its retention inventory row, deleted on a period');
select test.ok((select period = interval '24 months' and assumption and source like '%P158%' from public.retention_settings where item = 'pilot_snapshots'),
  'the period: 24 months, flagged as an assumption (P158)');
select test.ok(exists (select 1 from public.retention_targets() where item = 'pilot_snapshots' and tbl = 'public.pilot_report_snapshots')
  and (select count(*) from public.retention_targets()) = (select count(*) from public.retention_targets_before_pilot_trends()) + 1,
  'the clean-up deletes from that table, and every earlier clean-up is still there');
select test.ok(not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and n.nspname = 'public'
      and not exists (select 1 from public.retention_inventory i where i.tbl = 'public.' || c.relname)),
  'every table in the database still has an inventory row');

\echo '--- nothing while there is no pilot group'
select test.ok((select (j ->> 'rows')::int = 0 and j ->> 'skipped' = 'no_pilot_groups' from (select public.take_pilot_snapshot() as j) x), 'no pilot group: nothing to take, and that is said');
select test.ok((select count(*) from public.pilot_report_snapshots) = 0, 'and nothing is saved');

\echo '--- people, groups, progress, feedback, surveys and usage statistics'
insert into auth.users (id, email) values (:'ADM', 'ada@example.test'), (:'MOD', 'mo@example.test'), (:'A', 'a@example.test'), (:'B', 'b@example.test'),
  (:'C', 'c@example.test'), (:'D', 'd@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Owner'), (:'MOD', 'moderator', 'Moderator');
insert into public.pilot_cohorts (id, label, created_at) values (:'K1', 'Pilot puppy', now() - interval '20 days'), (:'K2', 'Pilot kitten', now() - interval '10 days');
insert into public.pilot_members (user_id, cohort_id, joined_at) values (:'A', :'K1', now() - interval '19 days'), (:'B', :'K1', now() - interval '18 days'),
  (:'C', :'K1', now() - interval '2 days'), (:'D', :'K2', now() - interval '9 days');
-- A: puppy trial done, all three test parts passed; B: the realistic puppy trial running; C: no save yet; D: a kitten trial running
insert into public.progress (user_id, state) values
  (:'A', '{"trial": {"status": "done"}, "road": {"trialDone": true}, "test": {"mc": {"passed": true}, "hz": {"passed": true}, "rd": {"passed": true}}}'),
  (:'B', '{"trial": {"status": "idle"}, "road": {"trialDone": false}, "sim": {"phase": "play"}}'),
  (:'D', '{"species": "cat", "trial": {"status": "idle"}, "road": {"trialDone": false}, "cat": {"trial": {"status": "running", "mode": "live"}}}');
insert into public.pilot_feedback (user_id, client_id, cohort_id, what, rating) values
  (:'A', gen_random_uuid(), :'K1', 'Loved the walk game', 5), (:'B', gen_random_uuid(), :'K1', 'Hazard clip froze', 2),
  (:'D', gen_random_uuid(), :'K2', null, 4);
-- (the survey rows take their group from pilot_members when saved)
insert into public.pilot_survey_responses (user_id, survey, answers) values (:'A', 'entry', '{"S1":"puppy"}'), (:'A', 'exit', '{"E1":"puppy"}'),
  (:'B', 'entry', '{"S1":"puppy"}'), (:'D', 'entry', '{"S1":"kitten"}');
-- usage statistics: three installs first seen since the first group was made (two of them back on day 1, one on day 7),
-- one first seen before the pilot (not counted), one first seen today (not yet due for day 1)
insert into public.analytics_events (install_id, day, event, props) values
  ('46e00000-0000-4000-8000-000000000001', current_date - 15, 'app_opened', '{"days": 0}'), ('46e00000-0000-4000-8000-000000000001', current_date - 14, 'app_opened', '{"days": 1}'),
  ('46e00000-0000-4000-8000-000000000001', current_date - 8, 'app_opened', '{"days": 7}'),
  ('46e00000-0000-4000-8000-000000000002', current_date - 12, 'app_opened', '{"days": 0}'), ('46e00000-0000-4000-8000-000000000002', current_date - 11, 'app_opened', '{"days": 1}'),
  ('46e00000-0000-4000-8000-000000000003', current_date - 3, 'app_opened', '{"days": 0}'),
  ('46e00000-0000-4000-8000-000000000004', current_date - 40, 'app_opened', '{"days": 0}'), ('46e00000-0000-4000-8000-000000000004', current_date - 39, 'app_opened', '{"days": 1}'),
  ('46e00000-0000-4000-8000-000000000005', current_date, 'app_opened', '{"days": 0}');

\echo '--- the public key, signed-in people and moderators'
set role anon;
select test.as_user('');
select test.expect_error($$ select * from public.pilot_report_snapshots $$, '42501', 'the public key cannot read snapshots');
select test.expect_error($$ select public.take_pilot_snapshot() $$, '42501', 'or take one');
select test.expect_error($$ select public.admin_pilot_snapshots() $$, '42501', 'or open the Trends section');
reset role;
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select * from public.pilot_report_snapshots $$, '42501', 'a pilot member cannot read snapshots');
select test.expect_error($$ insert into public.pilot_report_snapshots (week, via, counts) values (date_trunc('week', now())::date, 'admin', '{}') $$, '42501', 'or write one');
select test.expect_error($$ select public.take_pilot_snapshot() $$, '42501', 'or take one directly');
select test.expect_error($$ select public.admin_take_pilot_snapshot('curious about it') $$, 'not_admin', 'or through the console');
select test.expect_error($$ select public.admin_pilot_snapshots() $$, 'not_admin', 'or read them');
select test.expect_error($$ select public.admin_pilot_snapshot_export(3) $$, 'not_admin', 'or record an export');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_pilot_snapshots() $$, 'not_admin', 'a moderator cannot read them');
select test.expect_error($$ select public.admin_take_pilot_snapshot('curious about it') $$, 'not_admin', 'or take one');

\echo '--- an admin takes a snapshot'
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_take_pilot_snapshot('') $$, 'reason_required', 'taking one needs a reason');
select test.expect_error($$ select public.admin_take_pilot_snapshot(null) $$, 'reason_required', 'not an empty one');
select test.put('t1', public.admin_take_pilot_snapshot('Mid-week check for the pilot meeting'));
select test.ok((select (v ->> 'rows')::int = 3 and (v ->> 'week')::date = date_trunc('week', now() at time zone 'utc')::date from test.kv where k = 't1'),
  'three rows (two groups and all groups) for this ISO week (its Monday, UTC)');
select test.ok((select extract(isodow from (v ->> 'week')::date) = 1 from test.kv where k = 't1'), 'the week is a Monday');
select test.put('s1', public.admin_pilot_snapshots());
select test.put('rep', public.admin_pilot_report());
reset role;
select test.ok((select count(*) = 1 from public.admin_audit where action = 'pilot_snapshot_taken' and actor_id = :'ADM' and reason = 'Mid-week check for the pilot meeting'
                and (detail ->> 'rows')::int = 3), 'taking it is in the audit log, with who, the reason and the number of rows');
select test.ok((select bool_and(via = 'admin') from public.pilot_report_snapshots), 'and the rows say they came from the console');

\echo '--- the counts are the weekly report''s'
select test.ok((select c = '{"joined": 3, "with_progress": 2, "trial_started": 2, "trial_finished": 1, "lesson_any": 0, "lessons_all": 0, "test_passed": 1, "certificate": 0, "feedback": 2, "rated": 2, "survey_entry": 2, "survey_exit": 1, "survey_both": 1}'::jsonb
                from test.row_for(test.get('s1'), :'K1') c), 'Pilot puppy: joined 3, started 2, finished 1, test passed 1, feedback 2, surveys 2 entry and 1 exit (1 both)');
select test.ok((select (c ->> 'joined')::int = 1 and (c ->> 'trial_started')::int = 1 and (c ->> 'trial_finished')::int = 0 and (c ->> 'feedback')::int = 1 and (c ->> 'survey_entry')::int = 1
                from test.row_for(test.get('s1'), :'K2') c), 'Pilot kitten: a running kitten trial counts as started (0044)');
select test.ok((select bool_and((c ->> m)::int = (r ->> m)::int)
                from jsonb_array_elements(test.get('rep') -> 'cohorts') r, test.row_for(test.get('s1'), r ->> 'id') c,
                     unnest(array['joined', 'with_progress', 'trial_started', 'trial_finished', 'lesson_any', 'lessons_all', 'test_passed', 'certificate', 'feedback', 'rated']) m),
  'every per-group count equals admin_pilot_report()''s');
select test.ok((select bool_and((c ->> ('survey_' || m))::int = (r ->> m)::int)
                from jsonb_array_elements(test.get('rep') -> 'surveys' -> 'cohorts') r, test.row_for(test.get('s1'), r ->> 'id') c, unnest(array['entry', 'exit', 'both']) m),
  'and the survey counts equal its "surveys" section (0043)');
select test.ok((select (c ->> 'joined')::int = 4 and (c ->> 'trial_started')::int = 3 and (c ->> 'test_passed')::int = 1 and (c ->> 'feedback')::int = 3
                       and (c ->> 'survey_entry')::int = 3 and (c ->> 'survey_exit')::int = 1 and (c ->> 'feedback_no_group')::int = 0
                from test.row_for(test.get('s1'), null) c), 'all groups: the sums, and feedback from people not in a group');
select test.ok((select (c ->> 'return_cohort')::int = 4 and (c ->> 'return_d1_eligible')::int = 3 and (c ->> 'return_d1')::int = 2
                       and (c ->> 'return_d7_eligible')::int = 2 and (c ->> 'return_d7')::int = 1
                from test.row_for(test.get('s1'), null) c),
  'all groups: day-1 return 2 of 3 and day-7 return 1 of 2, as Insights counts them, from installs first seen since the first group was made');
select test.ok((select (c ->> 'installs_7_days')::int = (test.get('rep') -> 'usage_7_days' ->> 'installs')::int from test.row_for(test.get('s1'), null) c),
  'and installs active in the last 7 days, as the report has them');
select test.ok((select jsonb_array_length(v -> 'current') = 3 and (v -> 'current' -> 0 -> 'counts') = test.row_for(v, :'K1') from test.kv where k = 's1'),
  'the counts now come with the snapshots (for this week against last week), worked out the same way');
select test.ok((select v -> 'cohorts' = jsonb_build_array(jsonb_build_object('id', :'K1', 'label', 'Pilot puppy'), jsonb_build_object('id', :'K2', 'label', 'Pilot kitten')) from test.kv where k = 's1'),
  'and the groups'' names, from the groups table (the snapshots hold none)');

\echo '--- counts only'
select test.ok((select bool_and(public.pilot_snapshot_counts_ok(counts)) from public.pilot_report_snapshots), 'every row holds counts only');
select test.ok((select bool_and(jsonb_typeof(e.value) = 'number') and bool_and(e.key = any (public.pilot_snapshot_measures()))
                from public.pilot_report_snapshots s, jsonb_each(s.counts) e), 'whole numbers under the listed names, nothing else');
select test.ok(not exists (select 1 from public.pilot_report_snapshots s where s.counts::text ~* 'walk|hazard|puppy|kitten|@|example|[0-9a-f]{8}-'),
  'no feedback text, group names, emails or ids in any row');
select test.ok((select array_agg(a.attname::text order by a.attnum) from pg_attribute a where a.attrelid = 'public.pilot_report_snapshots'::regclass and a.attnum > 0 and not a.attisdropped)
               = array['id', 'week', 'cohort_id', 'taken_at', 'via', 'counts'], 'the table has no column for an account, a label or free text');
select test.expect_error($$ insert into public.pilot_report_snapshots (week, via, counts) values (date_trunc('week', now())::date - 7, 'admin', '{"joined": "Ann"}') $$, '23514', 'text cannot be stored as a count');
select test.expect_error($$ insert into public.pilot_report_snapshots (week, via, counts) values (date_trunc('week', now())::date - 7, 'admin', '{"email": 1}') $$, '23514', 'nor a name that is not a measure');
select test.expect_error($$ insert into public.pilot_report_snapshots (week, via, counts) values (date_trunc('week', now())::date - 7, 'admin', '{"joined": -1}') $$, '23514', 'nor a negative number');
select test.expect_error($$ insert into public.pilot_report_snapshots (week, via, counts) values (date_trunc('week', now())::date - 7, 'admin', '{"joined": 1.5}') $$, '23514', 'nor a fraction');
select test.expect_error($$ insert into public.pilot_report_snapshots (week, via, counts) values (date_trunc('week', now())::date - 7, 'admin', '{"joined": {"a": 1}}') $$, '23514', 'nor anything nested');
select test.expect_error($$ insert into public.pilot_report_snapshots (week, via, counts) values (date_trunc('week', now())::date - 6, 'admin', '{"joined": 1}') $$, '23514', 'a week starts on a Monday');

\echo '--- idempotent per ISO week and group'
insert into public.pilot_members (user_id, cohort_id) values (:'MOD', :'K2');   -- one more joins the kitten group
select test.put('taken1', (select to_jsonb(max(taken_at)) from public.pilot_report_snapshots));
set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);   -- as PostgREST sets it for the service key
select test.as_user('');
select test.ok((public.take_pilot_snapshot() ->> 'rows')::int = 3, 'the service role (a Worker''s weekly cron) can take one');
select test.expect_error($$ select * from public.pilot_report_snapshots $$, '42501', 'but cannot read the table');
select test.expect_error($$ select public.pilot_snapshot_core('admin') $$, '42501', 'or call the inner function');
select test.expect_error($$ select public.admin_pilot_snapshots() $$, 'not_signed_in', 'or the console''s');
select set_config('request.jwt.claim.role', '', false);
reset role;
select public.take_pilot_snapshot();   -- and again, as the database owner (the schedule)
select test.ok((select count(*) from public.pilot_report_snapshots) = 3, 'taking it three times in one week still gives one row per group and one for all groups');
select test.ok((select (counts ->> 'joined')::int = 2 and via = 'database' and taken_at >= (test.get('taken1') #>> '{}')::timestamptz
                from public.pilot_report_snapshots where cohort_id = :'K2'), 'the latest taking replaces the week''s counts, with when and how');
select test.expect_error(format($$ insert into public.pilot_report_snapshots (week, cohort_id, via, counts) values (%L, %L, 'admin', '{"joined": 1}') $$,
  date_trunc('week', now() at time zone 'utc')::date, :'K1'), '23505', 'a second row for the same week and group is refused');
select test.expect_error(format($$ insert into public.pilot_report_snapshots (week, cohort_id, via, counts) values (%L, null, 'admin', '{"joined": 1}') $$,
  date_trunc('week', now() at time zone 'utc')::date), '23505', 'also for all groups (no two "all groups" rows in a week)');

\echo '--- earlier weeks'
-- last week's rows, as the schedule would have left them
insert into public.pilot_report_snapshots (week, cohort_id, taken_at, via, counts)
  select s.week - 7, s.cohort_id, s.taken_at - interval '7 days', 'database', s.counts || '{"joined": 1}' from public.pilot_report_snapshots s;
reset role;
set role authenticated;
select test.as_user(:'ADM');
select test.put('s2', public.admin_pilot_snapshots());
select test.ok((select jsonb_array_length(v -> 'snapshots') = 6 and (v -> 'snapshots' -> 0 ->> 'week')::date < (v -> 'snapshots' -> 5 ->> 'week')::date from test.kv where k = 's2'),
  'the console gets every week, oldest first');
select test.ok((select string_agg(coalesce(x ->> 'cohort_id', 'all'), ',' order by o) from test.kv, jsonb_array_elements(v -> 'snapshots') with ordinality q(x, o) where k = 's2')
               = format('%s,%s,all,%s,%s,all', :'K1', :'K2', :'K1', :'K2'), 'each week''s groups in the report''s order, then all groups');
select test.ok((select bool_and(x ? 'taken_on' and not x ? 'taken_at' and (x ->> 'taken_on') ~ '^\d{4}-\d{2}-\d{2}$') from jsonb_array_elements(test.get('s2') -> 'snapshots') x),
  'the console gets the day each snapshot was taken, never the time');
select test.ok(not (test.get('s2') ->> 'pg_cron')::boolean and not (test.get('s2') ->> 'scheduled')::boolean, 'without pg_cron, the console is told nothing is scheduled');
select public.admin_pilot_snapshot_export(6);
select test.expect_error($$ select public.admin_pilot_snapshot_export(-1) $$, 'invalid_input', 'an export''s row count is checked');
reset role;
select test.ok((select count(*) = 1 from public.admin_audit where action = 'export_pilot_trends_csv' and actor_id = :'ADM' and (detail ->> 'rows')::int = 6),
  'downloading the trends CSV is in the audit log with its row count');

\echo '--- the weekly report is unchanged'
set role authenticated;
select test.as_user(:'ADM');
select test.ok((select (j -> 'cohorts' -> 0 ->> 'joined')::int = 3 and j ? 'surveys' and j ? 'usage_7_days' and j ? 'no_cohort_feedback' from (select public.admin_pilot_report() as j) x),
  'admin_pilot_report() answers as before (0043''s survey counts included)');
select test.as_user(:'A');
select test.expect_error($$ select public.admin_pilot_report() $$, 'not_admin', 'and is still for admins only');
reset role;

\echo '--- the schedule (a stand-in for pg_cron)'
select test.ok(public.pilot_snapshot_schedule() like 'pg_cron is not installed%', 'without pg_cron nothing is scheduled, and that is said');
create schema cron;
create table cron.job (jobid bigserial primary key, jobname text unique, schedule text not null, command text not null, active boolean not null default true);
create function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (p_name, p_schedule, p_command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
select test.ok(public.pilot_snapshot_schedule() like 'scheduled%', 'with pg_cron the weekly job is scheduled');
select public.pilot_snapshot_schedule();
select test.ok((select count(*) = 1 and bool_and(schedule = '47 21 * * 0' and command = 'select public.take_pilot_snapshot();') from cron.job where jobname = 'trialrun-pilot-snapshot'),
  'once, on Sundays at 21:47 UTC (the end of the ISO week), taking the snapshot');
do $$ begin execute (select command from cron.job where jobname = 'trialrun-pilot-snapshot'); end $$;
select test.ok((select count(*) from public.pilot_report_snapshots) = 6, 'the job''s command runs, and keeps one row per week and group');
set role authenticated;
select test.as_user(:'ADM');
select test.ok((select (j ->> 'pg_cron')::boolean and (j ->> 'scheduled')::boolean from (select public.admin_pilot_snapshots() as j) x), 'and the console is told it is scheduled');
reset role;

\echo '--- retention: 24 months, counted by 0045''s nightly job (a dry run while its switch is off)'
update public.pilot_report_snapshots set taken_at = now() - interval '25 months' where week < date_trunc('week', now() at time zone 'utc')::date;
select test.put('dry', public.run_retention(null));
select test.ok((test.get('dry') ->> 'dry_run')::boolean and (test.get('dry') -> 'items' ->> 'pilot_snapshots')::int = 3, 'the dry run counts the three rows taken more than 24 months ago');
select test.ok((select count(*) from public.pilot_report_snapshots) = 6, 'and deletes nothing while the switch is off');
select test.ok(public.retention_apply('pilot_snapshots', interval '24 months', false) = 3, 'run for real, exactly those rows go');
select test.ok((select count(*) from public.pilot_report_snapshots where week = date_trunc('week', now() at time zone 'utc')::date) = 3
               and (select count(*) from public.pilot_report_snapshots) = 3, 'and this week''s stay');

\echo '--- deleting a group takes its rows'
delete from public.pilot_cohorts where id = :'K2';
select test.ok((select count(*) from public.pilot_report_snapshots) = 2 and not exists (select 1 from public.pilot_report_snapshots where cohort_id = :'K2'),
  'the group''s snapshots go with it; the others and all groups stay');

\echo 'All pilot snapshot checks passed.'
