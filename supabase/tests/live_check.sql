-- Checks the rules of 0011_live_households.sql (shared live trials, the action log, the rota and swaps, push
-- subscriptions and the push Worker's functions) on a local PostgreSQL.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, then every migration, then this file, on a fresh
-- database). Every check raises an error when it fails, so the script stops at the first problem.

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
-- A moment as the app sends it: { id, kind, g, at (ms), win }, at = now() + offset.
create function test.mom(id text, kind text, g text, offset_min int, win int) returns jsonb language sql as $$
  select jsonb_build_object('id', to_char(now(), 'YYYY-MM-DD') || '-' || id, 'kind', kind, 'g', g,
    'at', (extract(epoch from now() + make_interval(mins => offset_min)) * 1000)::bigint, 'win', win) $$;
create function test.mid(id text) returns text language sql as $$ select to_char(now(), 'YYYY-MM-DD') || '-' || id $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- Ada owns the household, Ben joins, Cy is a stranger, Dee joins later.
insert into auth.users (id, email) values (:'A', 'ada@example.com'), (:'B', 'ben@example.com'), (:'C', 'cy@example.com'), (:'D', 'dee@example.com');

set role authenticated;
select test.as_user(:'A');
select test.put('hid', public.create_household('The Lovelaces', 'Ada Lovelace')::text);
insert into public.household_invites (household_id) values (test.get('hid')::uuid);
select test.put('inv', (select code from public.household_invites where household_id = test.get('hid')::uuid limit 1));
select test.as_user(:'B');
select household_id from public.accept_invite(test.get('inv'), 'Ben Smith') \g /dev/null
reset role;

\echo '--- strangers and the public key get nothing'
set role anon;
select test.expect_error($$ select * from public.live_trials $$, '42501', 'the public key cannot read trials');
select test.expect_error($$ select public.live_load(test.get('hid')::uuid) $$, '42501', 'or load one');
select test.expect_error($$ select * from public.push_subscriptions $$, '42501', 'or read push subscriptions');
reset role;
set role authenticated;
select test.as_user(:'C');
select test.expect_error($$ select public.live_load(test.get('hid')::uuid) $$, 'not_household_member', 'a stranger cannot load the household''s trial');
select test.expect_error($$ select public.live_start(test.get('hid')::uuid, '{"days":3,"quiet":{"from":23,"to":7}}', jsonb_build_array(test.mom('breakfast', 'meal', 'morning', -5, 30)), '{}', 'device-c1', 'act-c-0001') $$,
  'not_household_member', 'or start one');
select test.as_user('');
select test.expect_error($$ select public.live_load(test.get('hid')::uuid) $$, 'not_signed_in', 'signed out: nothing');
reset role;

\echo '--- starting a shared live trial'
set role authenticated;
select test.as_user(:'A');
select test.ok(public.live_load(test.get('hid')::uuid) -> 'trial' = 'null'::jsonb, 'nothing is running yet');
select test.expect_error($$ select public.live_start(test.get('hid')::uuid, '{"days":4,"quiet":{"from":23,"to":7}}', jsonb_build_array(test.mom('breakfast', 'meal', 'morning', -5, 30)), '{}', 'device-a1', 'act-a-0001') $$,
  'invalid_input', 'only 3 or 7 days');
select test.expect_error($$ select public.live_start(test.get('hid')::uuid, '{"days":3,"quiet":{"from":23,"to":7}}', jsonb_build_array(test.mom('breakfast', 'cuddle', 'morning', -5, 30)), '{}', 'device-a1', 'act-a-0001') $$,
  'invalid_input', 'only the routine''s kinds of moment');
select test.expect_error($$ select public.live_start(test.get('hid')::uuid, '{"days":3,"quiet":{"from":23,"to":7}}', jsonb_build_array(test.mom('breakfast', 'meal', 'morning', 60 * 24 * 30, 30)), '{}', 'device-a1', 'act-a-0001') $$,
  'invalid_input', 'no moments weeks ahead');
select test.expect_error($$ select public.live_start(test.get('hid')::uuid, '{"days":3,"quiet":{"from":23,"to":7}}', jsonb_build_array(test.mom('breakfast', 'meal', 'morning', -5, 30)), '{}', 'x', 'act-a-0001') $$,
  'invalid_input', 'a device id is needed');
select test.put('tid', public.live_start(test.get('hid')::uuid, '{"days":3,"quiet":{"from":23,"to":7},"breed":"lab","lid":"abc123","name":"Ada Lovelace"}',
  jsonb_build_array(
    test.mom('breakfast', 'meal', 'morning', -5, 30),
    test.mom('wake', 'toilet', 'morning', -25, 30),
    test.mom('lunch', 'meal', 'day', 120, 30),
    test.mom('night', 'night', 'night', -2, 20),
    test.mom('dinner', 'meal', 'evening', -60, 30)),
  jsonb_build_object('morning', :'A', 'day', :'B', 'evening', :'C', 'night', :'B'), 'device-a1', 'act-a-0001')::text);
select test.ok((select config from public.live_trials where id = test.get('tid')::uuid) ? 'name' = false, 'only the known settings are kept (no names in the settings)');
select test.ok((select cover from public.live_trials where id = test.get('tid')::uuid) = jsonb_build_object('morning', :'A', 'day', :'B', 'evening', :'A', 'night', :'B'),
  'the rota keeps members and gives anyone else''s part to the starter');
select test.ok((select members from public.live_trials where id = test.get('tid')::uuid) = array[:'A', :'B']::uuid[], 'every member takes part, longest-standing first');
select test.ok((select count(*) from public.live_moments where trial_id = test.get('tid')::uuid) = 5, 'the moments are stored');
select test.ok((select seq from public.live_trials where id = test.get('tid')::uuid) = 1 and (select kind from public.live_actions where trial_id = test.get('tid')::uuid) = 'start',
  'the start is the first action in the log');
select test.expect_error($$ select public.live_start(test.get('hid')::uuid, '{"days":3,"quiet":{"from":23,"to":7}}', jsonb_build_array(test.mom('breakfast', 'meal', 'morning', -5, 30)), '{}', 'device-a1', 'act-a-0002') $$,
  'trial_running', 'one running trial per household');
reset role;

\echo '--- loading on another phone'
set role authenticated;
select test.as_user(:'B');
create temp table loaded as select public.live_load(test.get('hid')::uuid) as j;
select test.ok((select j -> 'trial' ->> 'id' from loaded) = test.get('tid'), 'Ben loads the running trial');
select test.ok((select j -> 'members' from loaded) = jsonb_build_array(
  jsonb_build_object('id', :'A', 'name', 'Ada', 'is_me', false, 'owner', true),
  jsonb_build_object('id', :'B', 'name', 'Ben', 'is_me', true, 'owner', false)), 'members appear by first name only');
select test.ok(jsonb_array_length((select j -> 'moments' from loaded)) = 5 and jsonb_array_length((select j -> 'actions' from loaded)) = 1, 'with every moment and the log');
select test.ok((select count(*) from public.live_actions) = 1 and (select count(*) from public.live_moments) = 5, 'members can read the log and moments directly (for Realtime)');
select test.expect_error($$ insert into public.live_actions (trial_id, seq, household_id, actor, client_id, client_action_id, kind, occurred_at)
  values (test.get('tid')::uuid, 99, test.get('hid')::uuid, auth.uid(), 'device-b1', 'act-b-9999', 'moment', now()) $$, '42501', 'nobody writes the log directly');
select test.expect_error($$ update public.live_moments set status = 'done' $$, '42501', 'or marks moments done directly');
select test.expect_error($$ update public.live_trials set cover = '{}' $$, '42501', 'or edits the rota directly');
select test.expect_error($$ delete from public.live_actions $$, '42501', 'or deletes from the log');
reset role;
set role authenticated;
select test.as_user(:'C');
select test.ok((select count(*) from public.live_actions) = 0 and (select count(*) from public.live_trials) = 0 and (select count(*) from public.live_moments) = 0,
  'a stranger sees no rows');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'moment', test.mid('breakfast'), '{}', 'device-c1', 'act-c-0002') $$, 'not_household_member', 'or acts on the trial');
select test.expect_error($$ select public.live_since(test.get('tid')::uuid, 0) $$, 'not_household_member', 'or catches up on it');
reset role;

\echo '--- two people feeding at once: counted once'
set role authenticated;
select test.as_user(:'A');
select test.ok(public.live_act(test.get('tid')::uuid, 'moment', test.mid('breakfast'), '{}', 'device-a1', 'act-a-0010') ->> 'status' = 'applied', 'Ada gives breakfast');
select test.as_user(:'B');
create temp table second_try as select public.live_act(test.get('tid')::uuid, 'moment', test.mid('breakfast'), '{}', 'device-b1', 'act-b-0010') as j;
select test.ok((select j ->> 'status' from second_try) = 'already_done' and (select j ->> 'done_by' from second_try) = :'A' and (select j ->> 'name' from second_try) = 'Ada',
  'Ben pressing at the same time is told Ada already did it');
select test.ok((select count(*) from public.live_actions where moment_id = test.mid('breakfast')) = 1, 'only one breakfast in the log');
select test.ok((select done_by from public.live_moments where moment_id = test.mid('breakfast')) = :'A'::uuid, 'and it is Ada''s');
select test.as_user(:'A');
create temp table again as select public.live_act(test.get('tid')::uuid, 'moment', test.mid('breakfast'), '{}', 'device-a1', 'act-a-0010') as j;
select test.ok((select j ->> 'status' from again) = 'duplicate' and (select (j ->> 'seq')::int from again) = 2, 'the same action sent twice is recognised');
select test.ok((select seq from public.live_trials where id = test.get('tid')::uuid) = 2, 'and nothing new is logged');
reset role;
-- Two connections really at the same time: the row lock in live_act() makes the second wait for the first, then
-- see the moment as done. The order of these two calls stands in for that queue.

\echo '--- the offline queue and the window'
set role authenticated;
select test.as_user(:'B');
select test.ok(public.live_act(test.get('tid')::uuid, 'moment', test.mid('wake'), '{}', 'device-b1', 'act-b-0011', now() - interval '20 minutes') ->> 'status' = 'applied',
  'an action made offline inside its window counts when it arrives later');
select test.ok((select done_at from public.live_moments where moment_id = test.mid('wake')) < now() - interval '19 minutes', 'with the time it really happened');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'moment', test.mid('lunch'), '{}', 'device-b1', 'act-b-0012') $$, 'window_closed', 'a moment that has not opened yet cannot be answered');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'moment', test.mid('dinner'), '{}', 'device-b1', 'act-b-0013') $$, 'window_closed', 'nor one that closed');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'moment', test.mid('breakfast'), '{}', 'device-b1', 'act-b-0014', now() + interval '1 hour') $$, 'bad_time', 'a time in the future is refused');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'moment', test.mid('nope'), '{}', 'device-b1', 'act-b-0015') $$, 'moment_not_found', 'an unknown moment is refused');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'moment', test.mid('night'), '{"opt": 9}', 'device-b1', 'act-b-0016') $$, 'invalid_input', 'only the night choices offered');
select test.ok(public.live_act(test.get('tid')::uuid, 'moment', test.mid('night'), '{"opt": 1}', 'device-b1', 'act-b-0017') ->> 'status' = 'applied', 'Ben answers the night trip');
select test.ok((select payload from public.live_actions where client_action_id = 'act-b-0017') = '{"opt": 1}', 'with his choice in the log');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'dance', null, '{}', 'device-b1', 'act-b-0018') $$, 'invalid_input', 'unknown kinds of action are refused');
reset role;

\echo '--- the rota and swaps'
set role authenticated;
select test.as_user(:'B');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'cover', null, jsonb_build_object('grp', 'morning', 'to', auth.uid()), 'device-b1', 'act-b-0020') $$,
  'not_allowed', 'Ben cannot take Ada''s mornings without asking');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'cover', null, jsonb_build_object('grp', 'day', 'to', 'a1100000-0000-0000-0000-00000000000c'), 'device-b1', 'act-b-0021') $$,
  'invalid_input', 'or give his daytime to someone not in the trial');
select test.ok(public.live_act(test.get('tid')::uuid, 'cover', null, jsonb_build_object('grp', 'day', 'to', :'A'), 'device-b1', 'act-b-0022') ->> 'status' = 'applied',
  'Ben can hand his own daytime to Ada');
select test.as_user(:'A');
select test.ok(public.live_act(test.get('tid')::uuid, 'cover', null, jsonb_build_object('grp', 'day', 'to', :'B'), 'device-a1', 'act-a-0020') ->> 'status' = 'applied',
  'the owner can set any part of the rota');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'swap_request', null, jsonb_build_object('grp', 'night'), 'device-a1', 'act-a-0021') $$,
  'not_allowed', 'only whoever covers nights can ask to swap them');
select test.as_user(:'B');
select test.put('swap', public.live_act(test.get('tid')::uuid, 'swap_request', null, jsonb_build_object('grp', 'night', 'to', :'A'), 'device-b1', 'act-b-0023') ->> 'swap');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'swap_request', null, jsonb_build_object('grp', 'night'), 'device-b1', 'act-b-0024') $$,
  'swap_open', 'one open request per part of the day');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'swap_answer', null, jsonb_build_object('swap', test.get('swap'), 'accept', true), 'device-b1', 'act-b-0025') $$,
  'not_allowed', 'you cannot accept your own request');
select test.as_user(:'A');
select test.ok(public.live_act(test.get('tid')::uuid, 'swap_answer', null, jsonb_build_object('swap', test.get('swap'), 'accept', true), 'device-a1', 'act-a-0022') ->> 'status' = 'applied',
  'Ada accepts');
select test.ok((select cover ->> 'night' from public.live_trials where id = test.get('tid')::uuid) = :'A', 'and now covers nights');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'swap_answer', null, jsonb_build_object('swap', test.get('swap'), 'accept', true), 'device-a1', 'act-a-0023') $$,
  'swap_not_found', 'a request is answered once');
select test.put('swap2', public.live_act(test.get('tid')::uuid, 'swap_request', null, jsonb_build_object('grp', 'night'), 'device-a1', 'act-a-0024') ->> 'swap');
select test.ok(public.live_act(test.get('tid')::uuid, 'swap_cancel', null, jsonb_build_object('swap', test.get('swap2')), 'device-a1', 'act-a-0025') ->> 'status' = 'applied',
  'whoever asked can take it back');
select test.ok((select count(*) from public.live_swaps where status = 'open') = 0, 'no open requests left');
reset role;

\echo '--- catching up and snapshots'
set role authenticated;
select test.as_user(:'B');
select test.ok(jsonb_array_length(public.live_since(test.get('tid')::uuid, 2) -> 'actions') = (select count(*) from public.live_actions where seq > 2),
  'catching up returns only what came after');
select test.ok((public.live_since(test.get('tid')::uuid, 0) -> 'cover' ->> 'night') = :'A', 'with the current rota');
select test.ok(public.live_save_snapshot(test.get('tid')::uuid, 3, '{"m":{"food":90}}') = true, 'a phone saves a snapshot');
select test.ok(public.live_save_snapshot(test.get('tid')::uuid, 2, '{"m":{"food":10}}') = false, 'an older one never replaces it');
select test.ok(public.live_save_snapshot(test.get('tid')::uuid, 999, '{"m":{"food":10}}') = false, 'nor one from the future');
select test.ok((select (j -> 'trial' ->> 'snapshot_seq')::int = 3 and jsonb_array_length(j -> 'actions') = (select count(*) from public.live_actions where seq > 3)
  from (select public.live_load(test.get('hid')::uuid) j) x), 'loading starts from the snapshot');
select test.expect_error($$ select public.live_save_snapshot(test.get('tid')::uuid, 4, jsonb_build_object('big', repeat('x', 300001))) $$, 'invalid_input', 'snapshots have a size limit');
reset role;

\echo '--- the log is append-only'
select test.expect_error($$ update public.live_actions set kind = 'end' $$, 'append_only', 'even the database owner cannot change a logged action');

\echo '--- a member who joins later'
set role authenticated;
select test.as_user(:'A');
insert into public.household_invites (household_id) values (test.get('hid')::uuid);
select test.put('inv2', (select code from public.household_invites where household_id = test.get('hid')::uuid and used_at is null limit 1));
select test.as_user(:'D');
select household_id from public.accept_invite(test.get('inv2'), '  Dee  ') \g /dev/null
select test.ok((select jsonb_array_length(j -> 'members') = 3 and j -> 'members' -> 2 ->> 'name' = 'Dee' from (select public.live_load(test.get('hid')::uuid) j) x),
  'joins the running trial on loading it');
reset role;

\echo '--- Realtime channel rules'
set role authenticated;
select test.as_user(:'B');
select test.ok(public.live_topic_ok('live:' || test.get('hid')), 'members may use their household''s channel');
select test.ok(not public.live_topic_ok('live:not-a-uuid') and not public.live_topic_ok(null) and not public.live_topic_ok('room:' || test.get('hid')), 'and nothing else');
select test.as_user(:'C');
select test.ok(not public.live_topic_ok('live:' || test.get('hid')), 'strangers may not');
reset role;
-- A small stand-in for Supabase Realtime's realtime.messages, to check the rules live_enable_realtime() adds.
create schema realtime;
create table realtime.messages (id bigserial primary key, topic text not null, extension text not null, payload jsonb);
create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
alter table realtime.messages enable row level security;
grant usage on schema realtime to authenticated;
grant select, insert on realtime.messages to authenticated;
grant usage on sequence realtime.messages_id_seq to authenticated;
grant execute on function realtime.topic() to authenticated;
select test.ok(public.live_enable_realtime() = 'channel', 'the channel rules are added when Realtime exists');
insert into realtime.messages (topic, extension, payload) values ('live:' || test.get('hid'), 'presence', '{"name":"Ada"}');
set role authenticated;
select test.as_user(:'B');
select set_config('realtime.topic', 'live:' || test.get('hid'), false) \g /dev/null
select test.ok((select count(*) from realtime.messages) = 1, 'a member receives presence on the household channel');
insert into realtime.messages (topic, extension, payload) values ('live:' || test.get('hid'), 'broadcast', '{"hello":1}');
select test.as_user(:'C');
select test.ok((select count(*) from realtime.messages) = 0, 'a stranger receives nothing');
select test.expect_error($$ insert into realtime.messages (topic, extension, payload) values ('live:' || test.get('hid'), 'broadcast', '{}') $$, '42501', 'and cannot send');
reset role;
select set_config('realtime.topic', '', false) \g /dev/null

\echo '--- push subscriptions and reminder choices'
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.push_subscribe('web', 'http://push.example/abc', repeat('k', 87), 'authsecret1') $$, 'invalid_input', 'web push needs an https address');
select test.expect_error($$ select public.push_subscribe('web', 'https://push.example/abc', null, null) $$, 'invalid_input', 'and the browser''s keys');
select test.expect_error($$ select public.push_subscribe('apns', 'token with spaces', null, null) $$, 'invalid_input', 'device tokens are checked');
select test.put('subA', public.push_subscribe('web', 'https://fcm.googleapis.com/fcm/send/device-1', repeat('k', 87), 'authsecret1')::text);
select public.push_subscribe('apns', 'a1b2c3d4e5f6', null, null) \g /dev/null
select test.ok((select count(*) from public.push_subscriptions) = 2, 'Ada sees her two devices');
select test.expect_error($$ insert into public.push_subscriptions (user_id, platform, endpoint) values (auth.uid(), 'apns', 'deadbeef00') $$, '42501', 'devices are added only through push_subscribe()');
select test.expect_error($$ select public.push_set_prefs(true, 22::smallint, 7::smallint, 'Mars/Olympus') $$, 'invalid_input', 'an unknown time zone is refused');
select test.expect_error($$ select public.push_set_prefs(true, 22::smallint, null, 'Europe/London') $$, 'invalid_input', 'quiet hours need a start and an end');
select public.push_set_prefs(true, 22::smallint, 7::smallint, 'Europe/London');
select test.ok((select quiet_from = 22 and quiet_to = 7 from public.push_prefs), 'Ada keeps her own quiet hours');
select test.as_user(:'B');
select test.ok((select count(*) from public.push_subscriptions) = 0 and (select count(*) from public.push_prefs) = 0, 'Ben cannot see Ada''s devices or choices');
select public.push_subscribe('web', 'https://fcm.googleapis.com/fcm/send/device-1', repeat('j', 87), 'authsecret2') \g /dev/null
select test.ok((select count(*) from public.push_subscriptions) = 1, 'a device someone else signs in on moves to them');
select test.as_user(:'A');
select test.ok((select count(*) from public.push_subscriptions) = 1, 'and leaves the last person''s list');
select public.push_unsubscribe('a1b2c3d4e5f6');
select test.ok((select count(*) from public.push_subscriptions) = 0, 'unsubscribing removes the device');
select public.push_subscribe('web', 'https://fcm.googleapis.com/fcm/send/device-2', repeat('k', 87), 'authsecret3') \g /dev/null
select test.expect_error($$ select * from public.live_push_due() $$, '42501', 'the app cannot read who is due a reminder');
select test.expect_error($$ select * from public.live_push_claim('[]') $$, '42501', 'or claim reminders');
select test.expect_error($$ select * from public.live_pings $$, '42501', 'or read who was reminded');
reset role;

\echo '--- the push Worker (service role)'
-- A fresh open moment nobody has answered: Ben is on daytime duty.
insert into public.live_moments (trial_id, moment_id, kind, grp, at, win_min)
  values (test.get('tid')::uuid, test.mid('train1'), 'train', 'day', now() - interval '12 minutes', 30);
set role service_role;
create temp table due as select * from public.live_push_due();
select test.ok((select count(*) from due where moment_id = test.mid('train1')) = 3, 'every member is listed for the open moment');
select test.ok((select bool_and(on_duty = (user_id = :'B'::uuid)) from due where moment_id = test.mid('train1')), 'Ben is the one on duty');
select test.ok((select first_name from due where user_id = :'A'::uuid and moment_id = test.mid('train1')) = 'Ada', 'first names only');
select test.ok((select jsonb_array_length(subs) from due where user_id = :'A'::uuid and moment_id = test.mid('train1')) = 1
  and (select jsonb_array_length(subs) from due where user_id = :'B'::uuid and moment_id = test.mid('train1')) = 1, 'with each person''s devices');
select test.ok((select quiet_from = 22 and quiet_to = 7 from due where user_id = :'A'::uuid and moment_id = test.mid('train1')), 'and their quiet hours');
select test.ok(not exists (select 1 from due where moment_id in (test.mid('breakfast'), test.mid('lunch'), test.mid('dinner'))), 'done, future and closed moments are not listed');
select test.ok((select count(*) from public.live_push_claim(jsonb_build_array(jsonb_build_object('trial_id', test.get('tid'), 'moment_id', test.mid('train1'), 'user_id', :'B', 'stage', 'duty')))) = 1,
  'the Worker claims Ben''s reminder');
select test.ok((select count(*) from public.live_push_claim(jsonb_build_array(jsonb_build_object('trial_id', test.get('tid'), 'moment_id', test.mid('train1'), 'user_id', :'B', 'stage', 'duty')))) = 0,
  'an overlapping run cannot claim it again');
select test.ok((select pinged from public.live_push_due() where user_id = :'B'::uuid and moment_id = test.mid('train1')) = 'duty', 'the next run sees he was reminded');
select public.push_report(array[]::uuid[], array[]::uuid[], array[(select id from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/device-1')]);
select test.ok(not exists (select 1 from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/device-1'), 'a device the push service says is gone is removed');
select public.push_report(array[]::uuid[], array[(select id from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/device-2')], array[]::uuid[]);
select test.ok((select failures from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/device-2') = 1, 'a failed send is counted');
select test.ok(jsonb_array_length(public.live_export_for(:'A'::uuid) -> 'live_actions') = (select count(*) from public.live_actions where actor = :'A'::uuid),
  'the subject access export lists a person''s actions');
reset role;

\echo '--- ending the trial'
set role authenticated;
select test.as_user(:'D');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'end', null, '{}', 'device-d1', 'act-d-0001') $$, 'not_allowed', 'a member who did not start it cannot end it for everyone');
select test.as_user(:'A');
select test.ok(public.live_act(test.get('tid')::uuid, 'end', null, '{}', 'device-a1', 'act-a-0030') ->> 'status' = 'applied', 'the owner ends it');
select test.expect_error($$ select public.live_act(test.get('tid')::uuid, 'moment', test.mid('train1'), '{}', 'device-a1', 'act-a-0031') $$, 'trial_ended', 'nothing more is applied');
select test.ok(public.live_load(test.get('hid')::uuid) -> 'trial' = 'null'::jsonb, 'and nothing is running');
reset role;
set role service_role;
select test.ok((select count(*) from public.live_push_due()) = 0, 'no reminders for an ended trial');
reset role;

\echo '--- a kitten''s live trial (0021)'
set role authenticated;
select test.as_user(:'A');
select test.put('kid', public.live_start(test.get('hid')::uuid, '{"days":3,"quiet":{"from":23,"to":7},"breed":"","lid":"k1t2n3","species":"cat"}',
  jsonb_build_array(
    test.mom('litter1', 'litter', 'morning', -5, 60),
    test.mom('play1', 'play', 'day', 60, 60),
    test.mom('bedtime', 'bedtime', 'evening', 600, 45),
    test.mom('vet', 'vet', 'day', 1500, 60),
    test.mom('zoomies', 'night', 'night', 1200, 20)),
  jsonb_build_object('morning', :'A', 'day', :'A', 'evening', :'A', 'night', :'A'), 'device-a1', 'act-a-0040')::text);
select test.ok((select count(*) from public.live_moments where trial_id = test.get('kid')::uuid) = 5, 'a kitten trial''s moments are stored (litter, play, bedtime, vet, night)');
select test.ok((select config ->> 'species' from public.live_trials where id = test.get('kid')::uuid) = 'cat'
  and (public.live_load(test.get('hid')::uuid) -> 'trial' -> 'config' ->> 'species') = 'cat', 'the species is kept in the settings, for the other phones');
select test.ok(public.live_act(test.get('kid')::uuid, 'moment', test.mid('litter1'), '{}', 'device-a1', 'act-a-0041') ->> 'status' = 'applied', 'Ada does the morning litter check');
select test.ok(public.live_act(test.get('kid')::uuid, 'end', null, '{}', 'device-a1', 'act-a-0042') ->> 'status' = 'applied', 'and ends the kitten trial');
select test.expect_error($$ select public.live_start(test.get('hid')::uuid, '{"days":3,"quiet":{"from":23,"to":7},"species":"cat"}', jsonb_build_array(test.mom('litter1', 'hairball', 'morning', 5, 30)), '{}', 'device-a1', 'act-a-0043') $$,
  'invalid_input', 'still only the routines'' kinds of moment');
reset role;
select test.ok((select config ->> 'species' from public.live_trials where id = test.get('tid')::uuid) = 'dog', 'a trial started without a species is a puppy''s');

\echo '--- deleting an account keeps the household''s log, without the person'
set role authenticated;
select test.as_user(:'B');
select public.delete_my_account();
reset role;
select test.ok((select count(*) from public.live_actions where client_id = 'device-b1') > 0 and (select count(*) from public.live_actions where actor = :'B'::uuid) = 0,
  'Ben''s actions stay in the household''s log, no longer linked to him');
select test.ok(not exists (select 1 from public.push_subscriptions s where s.user_id = :'B'::uuid)
  and not exists (select 1 from public.live_swaps where from_user = :'B'::uuid), 'his devices and swap requests go with him');

\echo '--- retention'
update public.live_trials set ended_at = now() - interval '31 days' where id = test.get('tid')::uuid;
set role service_role;
select public.purge_old_live_data();
reset role;
select test.ok(not exists (select 1 from public.live_trials where id = test.get('tid')::uuid)
  and not exists (select 1 from public.live_actions where trial_id = test.get('tid')::uuid)
  and not exists (select 1 from public.live_pings where trial_id = test.get('tid')::uuid), 'a trial and its log are deleted 30 days after it ends');

\echo 'All live household RLS checks passed.'
