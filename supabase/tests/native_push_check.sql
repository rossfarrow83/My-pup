-- Checks 0027_native_push.sql (which kinds of remote reminder each person allows, for the iPhone and Android apps)
-- on a local PostgreSQL. Run with supabase/tests/run.sh (a fresh database with Supabase's default grants, then every
-- migration, then this file). Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set A 'a2700000-0000-0000-0000-00000000000a'
\set B 'a2700000-0000-0000-0000-00000000000b'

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
grant execute on all functions in schema test to anon, authenticated, service_role;

-- Ada and Ben share a household and a running live trial; Ben is on duty for the open moment.
insert into auth.users (id, email) values (:'A', 'ada@example.com'), (:'B', 'ben@example.com');
set role authenticated;
select test.as_user(:'A');
select test.put('hid', public.create_household('The Lovelaces', 'Ada Lovelace')::text);
insert into public.household_invites (household_id) values (test.get('hid')::uuid);
select test.put('inv', (select code from public.household_invites where household_id = test.get('hid')::uuid limit 1));
select test.as_user(:'B');
select household_id from public.accept_invite(test.get('inv'), 'Ben Smith') \g /dev/null
select test.as_user(:'A');
select test.put('tid', public.live_start(test.get('hid')::uuid, '{"days":3,"quiet":{"from":23,"to":7}}',
  jsonb_build_array(test.mom('breakfast', 'meal', 'morning', -5, 30), test.mom('night', 'night', 'night', -2, 20)),
  jsonb_build_object('morning', :'B', 'day', :'B', 'evening', :'A', 'night', :'B'), 'device-a1', 'act-a-0001')::text);
reset role;

\echo '--- the public key and strangers'
set role anon;
select test.expect_error($$ select public.push_set_categories(array['moments']) $$, '42501', 'the public key cannot set anyone''s categories');
select test.expect_error($$ select * from public.live_push_due() $$, '42501', 'or read who is due a reminder');
reset role;
set role authenticated;
select test.as_user('');
select test.expect_error($$ select public.push_set_categories(array['moments']) $$, 'not_signed_in', 'signed out: nothing is saved');
select test.as_user(:'A');
select test.expect_error($$ select * from public.live_push_due() $$, '42501', 'the app cannot read who is due a reminder');
reset role;

\echo '--- before anyone chooses, the server keeps 0011''s behaviour'
set role service_role;
select test.ok((select bool_and(categories = '{moments,nights,handovers}') from public.live_push_due()), 'everyone allows all three kinds');
select test.ok((select count(*) from public.live_push_due()) = 4, 'both moments, both members');
reset role;

\echo '--- choosing categories'
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.push_set_categories(array['moments', 'marketing']) $$, 'invalid_input', 'an unknown kind is refused, not dropped');
select test.expect_error($$ select public.push_set_categories(array['checkins']) $$, 'invalid_input', 'check-ins and seasonal tips stay on the phone');
select test.expect_error($$ select public.push_set_categories(null) $$, 'invalid_input', 'a missing list is refused');
select test.ok(public.push_set_categories(array['handovers', 'moments', 'moments']) = '{handovers,moments}', 'repeats are folded and the list is sorted');
select test.ok((select categories from public.push_prefs) = '{handovers,moments}', 'Ada keeps her own choice');
select test.ok((select live_reminders and quiet_from is null and tz = 'Europe/London' from public.push_prefs), 'the other choices keep their defaults');
select public.push_set_prefs(true, 22::smallint, 7::smallint, 'Europe/Berlin');
select test.ok((select categories from public.push_prefs) = '{handovers,moments}', 'quiet hours leave the categories alone');
select public.push_set_categories(array['moments']) \g /dev/null
select test.ok((select quiet_from = 22 and tz = 'Europe/Berlin' from public.push_prefs), 'and categories leave the quiet hours alone');
select test.expect_error($$ update public.push_prefs set categories = '{moments,nights,handovers}' $$, '42501', 'categories change only through push_set_categories()');
select public.push_subscribe('apns', repeat('ab', 32), null, null) \g /dev/null
select test.as_user(:'B');
select test.ok((select count(*) from public.push_prefs) = 0, 'Ben cannot see Ada''s choices');
select test.ok(public.push_set_categories(array[]::text[]) = '{}', 'an empty list turns every kind off');
select public.push_subscribe('fcm', 'fcm-token:' || repeat('x', 40), null, null) \g /dev/null
reset role;
select test.expect_error($$ insert into public.push_prefs (user_id, categories) values ('a2700000-0000-0000-0000-0000000000ff', '{spam}') $$, '23514', 'the table refuses unknown kinds too');

\echo '--- the push Worker sees each person''s choice'
set role service_role;
create temp table due as select * from public.live_push_due();
select test.ok((select bool_and(categories = '{moments}') from due where user_id = :'A'::uuid), 'Ada: moments only');
select test.ok((select bool_and(categories = '{}') from due where user_id = :'B'::uuid), 'Ben: nothing');
select test.ok((select subs -> 0 ->> 'platform' from due where user_id = :'A'::uuid limit 1) = 'apns'
  and (select subs -> 0 ->> 'platform' from due where user_id = :'B'::uuid limit 1) = 'fcm', 'with their phones'' device tokens');
reset role;

\echo '--- download my data, signing out and deleting the account'
set role service_role;
select test.ok(public.live_export_for(:'A'::uuid) -> 'push_prefs' -> 'categories' = '["moments"]'::jsonb, 'the subject access export lists the categories');
reset role;
set role authenticated;
select test.as_user(:'A');
select public.push_unsubscribe(repeat('ab', 32));
select test.ok((select count(*) from public.push_subscriptions) = 0, 'signing out removes the phone''s token');
select test.as_user(:'B');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from public.push_subscriptions where user_id = :'B'::uuid)
  and not exists (select 1 from public.push_prefs where user_id = :'B'::uuid), 'deleting the account removes the tokens and choices');

\echo '--- catalog'
select test.ok((select proconfig = array['search_path=""'] and prosecdef from pg_proc where oid = 'public.push_set_categories(text[])'::regprocedure),
  'push_set_categories runs with an empty search path');
select test.ok(not has_function_privilege('anon', 'public.push_set_categories(text[])', 'execute')
  and not has_function_privilege('anon', 'public.live_push_due(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.live_push_due(timestamptz)', 'execute')
  and has_function_privilege('service_role', 'public.live_push_due(timestamptz)', 'execute'), 'only the Worker reads who is due');

\echo 'all native push checks passed'
