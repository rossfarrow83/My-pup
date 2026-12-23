-- Checks 0032_offline_households.sql (live_replay: the offline queue replayed with the phone's clock, moments counted
-- once for the earliest answer, the rota settled by time and permission whatever order phones reconnect in) on a
-- local PostgreSQL, with its grants and row-level security. Run with supabase/tests/run.sh (a fresh database with
-- every migration). Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set A 'a1100000-0000-0000-0000-00000000000a'
\set B 'a1100000-0000-0000-0000-00000000000b'
\set C 'a1100000-0000-0000-0000-00000000000c'
\set D 'a1100000-0000-0000-0000-00000000000d'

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
create table test.kv (k text primary key, v text);
grant all on test.kv to anon, authenticated, service_role;
create function test.get(key text) returns text language sql as $$ select v from test.kv where k = key $$;
create function test.put(key text, val text) returns void language sql as $$
  insert into test.kv values (key, val) on conflict (k) do update set v = excluded.v $$;
create function test.mom(id text, kind text, g text, offset_min int, win int) returns jsonb language sql as $$
  select jsonb_build_object('id', to_char(now(), 'YYYY-MM-DD') || '-' || id, 'kind', kind, 'g', g,
    'at', (extract(epoch from now() + make_interval(mins => offset_min)) * 1000)::bigint, 'win', win) $$;
create function test.mid(id text) returns text language sql as $$ select to_char(now(), 'YYYY-MM-DD') || '-' || id $$;
-- One queued action replayed from a phone whose clock reads `now() + clock`, done `ago` before it was sent.
create function test.replay(kind text, moment text, payload jsonb, cid text, ago interval, clock interval default interval '0')
returns jsonb language sql as $$
  select public.live_replay(test.get('tid')::uuid, kind, moment, payload, 'device-' || left(cid, 1), cid,
    now() + clock - ago, now() + clock) $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- Ada owns the household; Ben and Cy join; Dee is a stranger.
insert into auth.users (id, email) values (:'A', 'ada@example.test'), (:'B', 'ben@example.test'), (:'C', 'cy@example.test'), (:'D', 'dee@example.test');
set role authenticated;
select test.as_user(:'A');
select test.put('hid', public.create_household('The Lovelaces', 'Ada Lovelace')::text);
insert into public.household_invites (household_id) values (test.get('hid')::uuid);
insert into public.household_invites (household_id) values (test.get('hid')::uuid);
select test.put('inv1', (select code from public.household_invites where household_id = test.get('hid')::uuid order by code limit 1));
select test.put('inv2', (select code from public.household_invites where household_id = test.get('hid')::uuid order by code desc limit 1));
select test.as_user(:'B');
select household_id from public.accept_invite(test.get('inv1'), 'Ben Smith') \g /dev/null
select test.as_user(:'C');
select household_id from public.accept_invite(test.get('inv2'), 'Cy Jones') \g /dev/null
select test.as_user(:'A');
select test.put('tid', public.live_start(test.get('hid')::uuid, '{"days":3,"quiet":{"from":23,"to":7},"breed":"lab","lid":"abc123"}',
  jsonb_build_array(
    test.mom('breakfast', 'meal', 'morning', -8, 30),
    test.mom('wake', 'toilet', 'morning', -25, 30),
    test.mom('lunch', 'meal', 'day', 120, 30)),
  jsonb_build_object('morning', :'A', 'day', :'A', 'evening', :'B', 'night', :'A'), 'device-a', 'act-a-0001')::text);
reset role;

\echo '--- who can call it'
select test.ok((select cover_start from public.live_trials where id = test.get('tid')::uuid)
  = jsonb_build_object('morning', :'A', 'day', :'A', 'evening', :'B', 'night', :'A'), 'a new trial keeps the rota it started with');
select test.ok((select members from public.live_trials where id = test.get('tid')::uuid) = array[:'A', :'B', :'C']::uuid[], 'all three take part');
select test.ok(not has_function_privilege('anon', 'public.live_replay(uuid, text, text, jsonb, text, text, timestamptz, timestamptz)', 'execute')
  and has_function_privilege('authenticated', 'public.live_replay(uuid, text, text, jsonb, text, text, timestamptz, timestamptz)', 'execute'),
  'only signed-in people can call live_replay');
select test.ok(not has_function_privilege('authenticated', 'public.live_cover_fold(public.live_trials, text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.live_is_owner(public.live_trials, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.live_cover_fold(public.live_trials, text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.live_trials_cover_start()', 'execute'), 'its helpers are not callable from the app');
set role anon;
select test.expect_error($$ select test.replay('moment', test.mid('breakfast'), '{}', 'b-anon-0001', interval '1 minute') $$, '42501', 'the public key cannot replay anything');
reset role;
set role authenticated;
select test.expect_error($$ select public.live_cover_fold(t, 'night', null) from public.live_trials t $$, '42501', 'nor can a member call the rota fold');
select test.as_user(:'D');
select test.expect_error($$ select test.replay('moment', test.mid('breakfast'), '{}', 'd-0000000001', interval '1 minute') $$, 'not_household_member', 'a stranger cannot replay into the trial');
select test.as_user('');
select test.expect_error($$ select test.replay('moment', test.mid('breakfast'), '{}', 'b-0000000001', interval '1 minute') $$, 'not_signed_in', 'signed out: nothing');
select test.as_user(:'B');
select test.expect_error($$ select public.live_replay(test.get('tid')::uuid, 'moment', test.mid('breakfast'), '{}', 'device-b', 'b-0000000002', now(), null) $$,
  'invalid_input', 'the phone''s clock is required');
select test.expect_error($$ select test.replay('moment', test.mid('breakfast'), '{}', 'x', interval '1 minute') $$, 'invalid_input', 'an action id is required');
reset role;

\echo '--- two phones feed the puppy while offline: both recorded, counted once, for the earliest'
set role authenticated;
select test.as_user(:'B');
select test.ok(test.replay('moment', test.mid('breakfast'), '{}', 'b-momen-00001', interval '3 minutes') ->> 'status' = 'applied', 'Ben reconnects first: his breakfast counts for now');
select test.as_user(:'A');
create temp table ada_bf as select test.replay('moment', test.mid('breakfast'), '{}', 'a-momen-00001', interval '5 minutes') as j;
select test.ok((select j ->> 'status' from ada_bf) = 'applied' and (select j ->> 'took_over_from' from ada_bf) = :'B',
  'Ada''s breakfast, given earlier while she was offline, arrives later and takes it over');
select test.as_user(:'C');
create temp table cy_bf as select test.replay('moment', test.mid('breakfast'), '{}', 'c-momen-00001', interval '4 minutes') as j;
select test.ok((select j ->> 'status' from cy_bf) = 'already_done' and (select j ->> 'done_by' from cy_bf) = :'A' and (select j ->> 'name' from cy_bf) = 'Ada'
  and (select (j ->> 'recorded')::int from cy_bf) > 0, 'Cy''s, in between, is told Ada did it first, and is recorded');
select test.ok((select done_by from public.live_moments where moment_id = test.mid('breakfast')) = :'A'::uuid, 'the moment counts once, for Ada');
select test.ok((select string_agg(kind || ':' || client_action_id, ',' order by seq) from public.live_actions where moment_id = test.mid('breakfast'))
  = 'moment:b-momen-00001,moment:a-momen-00001,moment_also:c-momen-00001', 'all three are in the log, the last one marked as also done');
create temp table cy_again as select test.replay('moment', test.mid('breakfast'), '{}', 'c-momen-00001', interval '4 minutes') as j;
select test.ok((select j ->> 'status' from cy_again) = 'duplicate' and (select j ->> 'kind' from cy_again) = 'moment_also'
  and (select count(*) from public.live_actions where moment_id = test.mid('breakfast')) = 3, 'sent again after a lost answer: a duplicate, nothing new');
select test.expect_error($$ select test.replay('moment', test.mid('lunch'), '{}', 'c-momen-00002', interval '0') $$, 'window_closed', 'a moment not open yet is refused');
select test.expect_error($$ select test.replay('moment', test.mid('breakfast'), '{"opt": 9}', 'c-momen-00003', interval '1 minute') $$, 'invalid_input', 'only the night choices offered');
reset role;

\echo '--- the phone''s clock'
set role authenticated;
select test.as_user(:'B');
select test.ok(test.replay('moment', test.mid('wake'), '{}', 'b-momen-00002', interval '10 minutes', interval '1 hour') ->> 'status' = 'applied',
  'a phone an hour fast: its action still lands inside the window');
select test.ok((select occurred_at from public.live_actions where client_action_id = 'b-momen-00002') between now() - interval '11 minutes' and now() - interval '9 minutes',
  'at the time it happened on the server''s clock');
select test.ok((select occurred_at = date_trunc('milliseconds', occurred_at) from public.live_actions where client_action_id = 'b-momen-00002'), 'kept to the millisecond');
select test.expect_error($$ select test.replay('cover', null, jsonb_build_object('grp', 'evening', 'to', 'a1100000-0000-0000-0000-00000000000a'), 'b-cover-00009', interval '13 hours') $$,
  'bad_time', 'an action from more than 12 hours ago is refused');
reset role;

\echo '--- the rota: the same result whichever phone reconnects first'
-- Ben holds the evening. Offline, Ada (the owner) gives it to Cy 10 minutes ago; Ben, offline too, gives it to Ada 5
-- minutes ago. By then it was Cy's, so Ben's change does not stand.
savepoint first_order;
set local role authenticated;
select test.as_user(:'B');
select test.ok(test.replay('cover', null, jsonb_build_object('grp', 'evening', 'to', :'A'), 'b-cover-00001', interval '5 minutes') ->> 'status' = 'applied',
  'order 1: Ben reconnects first, and his change is applied (it is all the server knows)');
select test.as_user(:'A');
create temp table ada_cov1 as select test.replay('cover', null, jsonb_build_object('grp', 'evening', 'to', :'C'), 'a-cover-00001', interval '10 minutes') as j;
select test.ok((select j ->> 'status' from ada_cov1) = 'applied' and (select j ->> 'holder' from ada_cov1) = :'C', 'then Ada''s earlier change overrules it');
select test.ok((select payload from public.live_actions where client_action_id = 'a-cover-00001') = jsonb_build_object('grp', 'evening', 'to', :'C', 'asked', :'C'),
  'its row says who holds the part now, for phones that apply rows in order');
select cover ->> 'evening' as ev1 from public.live_trials where id = test.get('tid')::uuid \gset
rollback to savepoint first_order;
release savepoint first_order;
set role authenticated;
select test.as_user(:'A');
select test.ok(test.replay('cover', null, jsonb_build_object('grp', 'evening', 'to', :'C'), 'a-cover-00001', interval '10 minutes') ->> 'status' = 'applied',
  'order 2: Ada reconnects first');
select test.as_user(:'B');
create temp table ben_cov2 as select test.replay('cover', null, jsonb_build_object('grp', 'evening', 'to', :'A'), 'b-cover-00001', interval '5 minutes') as j;
select test.ok((select j ->> 'status' from ben_cov2) = 'superseded' and (select j ->> 'holder' from ben_cov2) = :'C'
  and (select j ->> 'by' from ben_cov2) = :'A' and (select j ->> 'name' from ben_cov2) = 'Ada' and (select j ->> 'at' from ben_cov2) is not null,
  'Ben''s later change is superseded, and he is told who holds it, who decided and when');
select cover ->> 'evening' as ev2 from public.live_trials where id = test.get('tid')::uuid \gset
select test.ok(:'ev1' = :'ev2' and :'ev2' = :'C', 'both orders end with Cy holding the evening');
select test.ok((select string_agg(kind, ',' order by seq) from public.live_actions where client_action_id in ('a-cover-00001', 'b-cover-00001')) = 'cover,cover_superseded',
  'both changes are recorded');
create temp table ben_again as select test.replay('cover', null, jsonb_build_object('grp', 'evening', 'to', :'A'), 'b-cover-00001', interval '5 minutes') as j;
select test.ok((select j ->> 'status' from ben_again) = 'duplicate' and (select j ->> 'kind' from ben_again) = 'cover_superseded' and (select j ->> 'holder' from ben_again) = :'C',
  'sent again: a duplicate that still says what became of it');
select test.ok(test.replay('cover', null, jsonb_build_object('grp', 'morning', 'to', :'B'), 'b-cover-00002', interval '1 minute') ->> 'status' = 'superseded', 'Ben, who never held the morning, cannot take it');
select test.ok((select cover ->> 'morning' from public.live_trials where id = test.get('tid')::uuid) = :'A', 'Ada keeps it');
select test.as_user(:'A');
select test.ok(test.replay('cover', null, jsonb_build_object('grp', 'night', 'to', :'B'), 'a-cover-00002', interval '2 minutes') ->> 'status' = 'applied', 'Ada gives the night to Ben');
select test.ok(test.replay('cover', null, jsonb_build_object('grp', 'night', 'to', :'C'), 'a-cover-00003', interval '3 minutes') ->> 'status' = 'superseded',
  'her earlier change (to Cy), arriving later, is superseded by it');
select test.ok((select cover ->> 'night' from public.live_trials where id = test.get('tid')::uuid) = :'B', 'the latest change that stands wins, even when it arrives first');
select test.expect_error($$ select test.replay('cover', null, jsonb_build_object('grp', 'night', 'to', 'a1100000-0000-0000-0000-00000000000d'), 'a-cover-00004', interval '1 minute') $$,
  'invalid_input', 'nobody outside the trial can be given a part');
reset role;

\echo '--- other actions go through live_act, and a change to the rota cancels its open swap'
set role authenticated;
select test.as_user(:'C');
select test.put('swap', test.replay('swap_request', null, jsonb_build_object('grp', 'evening', 'to', :'B'), 'c-swap_-00001', interval '0') ->> 'swap');
select test.ok(test.get('swap') is not null and (select status from public.live_swaps where id = test.get('swap')::uuid) = 'open', 'Cy asks Ben to take the evening');
select test.expect_error($$ select test.replay('swap_request', null, jsonb_build_object('grp', 'evening'), 'c-swap_-00002', interval '0') $$, 'swap_open', 'with live_act''s rules');
select test.as_user(:'A');
select test.ok(test.replay('cover', null, jsonb_build_object('grp', 'evening', 'to', :'A'), 'a-cover-00005', interval '0') ->> 'status' = 'applied', 'Ada takes the evening herself');
select test.ok((select status from public.live_swaps where id = test.get('swap')::uuid) = 'cancelled', 'so the open request no longer stands');
select test.as_user(:'B');
select test.ok(public.live_act(test.get('tid')::uuid, 'moment', test.mid('breakfast'), '{}', 'device-b', 'b-old-000001') ->> 'status' = 'already_done',
  'a phone without the flag still uses live_act, unchanged');
reset role;

\echo '--- who can read it'
set role authenticated;
select test.as_user(:'C');
select test.ok((select count(*) from public.live_actions where kind in ('moment_also', 'cover_superseded')) >= 2, 'members read the new rows (the household''s record)');
select test.ok(jsonb_array_length(public.live_since(test.get('tid')::uuid, 0) -> 'actions') = (select count(*) from public.live_actions), 'and catch up on them');
select test.expect_error($$ insert into public.live_actions (trial_id, seq, household_id, actor, client_id, client_action_id, kind, occurred_at)
  values (test.get('tid')::uuid, 999, test.get('hid')::uuid, auth.uid(), 'device-c', 'c-forged-0001', 'moment_also', now()) $$, '42501', 'nobody writes them directly');
select test.expect_error($$ update public.live_trials set cover_start = '{}' $$, '42501', 'or changes where the rota started');
select test.as_user(:'D');
select test.ok((select count(*) from public.live_actions) = 0 and (select count(*) from public.live_trials) = 0, 'a stranger sees none of it');
reset role;
select test.ok((public.live_export_for(:'C'::uuid) -> 'live_actions') @> '[{"kind": "moment_also"}]', 'a member''s also-done answers are in their data export');

\echo '--- after the end'
set role authenticated;
select test.as_user(:'A');
select test.ok(test.replay('end', null, '{}', 'a-end__-00001', interval '0') ->> 'status' = 'applied', 'Ada ends it for everyone');
select test.as_user(:'B');
select test.expect_error($$ select test.replay('moment', test.mid('wake'), '{}', 'b-momen-00003', interval '1 minute') $$, 'trial_ended', 'an action queued after the end is refused, with a reason');
select test.ok(test.replay('moment', test.mid('breakfast'), '{}', 'b-momen-00001', interval '3 minutes') ->> 'status' = 'duplicate', 'a copy of one already in the log is still recognised');
reset role;

\echo 'All offline household checks passed.'
