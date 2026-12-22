-- Checks 0044_pilot_report_kitten.sql on a local PostgreSQL: the weekly pilot report counts a kitten trial that is
-- still running (the hour-by-hour or live kitten trial in state.cat.trial, the realistic kitten trial in state.cat.ksim)
-- as a trial started, as it already did for the puppy's trials; finished, idle and untouched trials count as before;
-- and the function is still for admins only (not moderators, not members, not the public key), with its grants.
-- Found by the pilot dry run (tests/pilot-dryrun.js, docs/pilot-dryrun.md). Run with supabase/tests/run.sh.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e000000-0000-0000-0000-0000000044a1'
\set MOD '0e000000-0000-0000-0000-0000000044a2'
\set K1  '0f000000-0000-0000-0000-0000000044b1'
\set K2  '0f000000-0000-0000-0000-0000000044b2'
\set K3  '0f000000-0000-0000-0000-0000000044b3'
\set K4  '0f000000-0000-0000-0000-0000000044b4'
\set K5  '0f000000-0000-0000-0000-0000000044b5'
\set P1  '0f000000-0000-0000-0000-0000000044c1'
\set P2  '0f000000-0000-0000-0000-0000000044c2'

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
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@example.test'), (:'MOD', 'mo@example.test'), (:'K1', 'k1@example.test'), (:'K2', 'k2@example.test'),
  (:'K3', 'k3@example.test'), (:'K4', 'k4@example.test'), (:'K5', 'k5@example.test'), (:'P1', 'p1@example.test'), (:'P2', 'p2@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Owner'), (:'MOD', 'moderator', 'Moderator');
insert into public.pilot_cohorts (id, label) values ('44000000-0000-0000-0000-00000000000a', 'Pilot kitten'), ('44000000-0000-0000-0000-00000000000b', 'Pilot puppy');
insert into public.pilot_members (user_id, cohort_id) values
  (:'K1', '44000000-0000-0000-0000-00000000000a'), (:'K2', '44000000-0000-0000-0000-00000000000a'), (:'K3', '44000000-0000-0000-0000-00000000000a'),
  (:'K4', '44000000-0000-0000-0000-00000000000a'), (:'K5', '44000000-0000-0000-0000-00000000000a'),
  (:'P1', '44000000-0000-0000-0000-00000000000b'), (:'P2', '44000000-0000-0000-0000-00000000000b');
-- The kitten course's saves, as the app keeps them (the puppy's trial untouched, the kitten's in cat):
-- K1 a live kitten trial running; K2 the realistic kitten trial (kitSim) being played; K3 a kitten trial finished
-- (the app then also sets trial.status and road.trialDone); K4 a kitten trial set up but not started; K5 no save.
-- P1 the realistic puppy trial being played; P2 a puppy save with no trial (as before).
insert into public.progress (user_id, state) values
  (:'K1', '{"species": "cat", "trial": {"status": "idle"}, "road": {"trialDone": false}, "cat": {"trial": {"status": "running", "mode": "live"}}}'),
  (:'K2', '{"species": "cat", "trial": {"status": "idle"}, "road": {"trialDone": false}, "cat": {"trial": {"status": "idle"}, "ksim": {"phase": "play"}}}'),
  (:'K3', '{"species": "cat", "trial": {"status": "done"}, "road": {"trialDone": true}, "cat": {"trial": {"status": "done"}}}'),
  (:'K4', '{"species": "cat", "trial": {"status": "idle"}, "road": {"trialDone": false}, "cat": {"trial": {"status": "idle"}, "ksim": {"phase": "idle"}}}'),
  (:'P1', '{"trial": {"status": "idle"}, "road": {"trialDone": false}, "sim": {"phase": "play"}}'),
  (:'P2', '{"trial": {"status": "idle"}, "road": {"trialDone": false}, "sim": null}');

\echo '--- still admins only'
select test.ok(not has_function_privilege('anon', 'public.admin_pilot_report()', 'execute'), 'the public key cannot call the report');
select test.ok(has_function_privilege('authenticated', 'public.admin_pilot_report()', 'execute'), 'signed-in sessions can call it (it checks admin_users itself)');
set role authenticated;
select test.as_user(:'K1');
select test.expect_error($$ select public.admin_pilot_report() $$, 'not_admin', 'a pilot member cannot read the report');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_pilot_report() $$, 'not_admin', 'nor can a moderator');
select test.as_user(:'ADM');
create temp table rep as select public.admin_pilot_report() as j;
reset role;

\echo '--- a kitten trial still running counts as started'
create temp table kit as select x as c from rep, jsonb_array_elements(j -> 'cohorts') x where x ->> 'label' = 'Pilot kitten';
create temp table pup as select x as c from rep, jsonb_array_elements(j -> 'cohorts') x where x ->> 'label' = 'Pilot puppy';
select test.ok((select (c ->> 'joined')::int = 5 and (c ->> 'with_progress')::int = 4 from kit), 'kitten group: 5 joined, 4 with progress saved');
select test.ok((select (c ->> 'trial_started')::int from kit) = 3, 'started: the live kitten trial running, the realistic kitten trial being played and the finished one (not the idle one, nor no save)');
select test.ok((select (c ->> 'trial_finished')::int from kit) = 1, 'finished: only the one that ended');
select test.ok((select (c ->> 'trial_started')::int = 1 and (c ->> 'trial_finished')::int = 0 from pup), 'puppy group as before: the simulation being played counts as started');
select test.ok(position(:'K1' in (select j::text from rep)) = 0 and position('example.test' in (select j::text from rep)) = 0, 'the report still has no account ids or emails');
