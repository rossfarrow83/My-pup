-- Checks the rules of 0023_companion.sql ("Puppy's here" companion: records, entries, household sharing, download and
-- delete) on a local PostgreSQL. Run with supabase/tests/run.sh (shim, every migration, then this file, on a fresh
-- database). Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set A  'c0230000-0000-4000-8000-00000000000a'
\set B  'c0230000-0000-4000-8000-00000000000b'
\set C  'c0230000-0000-4000-8000-00000000000c'
\set P1 'c0231000-0000-4000-8000-000000000001'
\set P2 'c0231000-0000-4000-8000-000000000002'
\set E1 'c0232000-0000-4000-8000-000000000001'
\set E2 'c0232000-0000-4000-8000-000000000002'
\set E3 'c0232000-0000-4000-8000-000000000003'
\set E4 'c0232000-0000-4000-8000-000000000004'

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
-- Milliseconds since 1970, as the app sends times, offset minutes from now.
create function test.ms(offset_min int default 0) returns bigint language sql as $$
  select (extract(epoch from now() + make_interval(mins => offset_min)) * 1000)::bigint $$;
create function test.pet(id text, name text, household text default null, upd_min int default 0) returns jsonb language sql as $$
  select jsonb_build_object('id', id, 'species', 'dog', 'name', name, 'born', '2026-10-01', 'age_weeks', null,
    'arrived', '2026-11-28', 'household', household, 'updated', test.ms(upd_min)) $$;
create function test.entry(id text, kind text, data jsonb, upd_min int default 0, deleted boolean default false) returns jsonb language sql as $$
  select jsonb_build_object('id', id, 'kind', kind, 'at', test.ms(-30), 'data', data, 'deleted', deleted, 'updated', test.ms(upd_min)) $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- Ada owns a household that Ben joins; Cy is a stranger.
insert into auth.users (id, email) values (:'A', 'ada@example.com'), (:'B', 'ben@example.com'), (:'C', 'cy@example.com');
set role authenticated;
select test.as_user(:'A');
select test.put('hid', public.create_household('The Lovelaces', 'Ada Lovelace')::text);
insert into public.household_invites (household_id) values (test.get('hid')::uuid);
select test.put('inv', (select code from public.household_invites where household_id = test.get('hid')::uuid limit 1));
select test.as_user(:'B');
select household_id from public.accept_invite(test.get('inv'), 'Ben Smith') \g /dev/null
reset role;

\echo '--- the public key gets nothing'
set role anon;
select test.expect_error($$ select * from public.companion_pets $$, '42501', 'the public key cannot read records');
select test.expect_error($$ select * from public.companion_entries $$, '42501', 'or entries');
select test.expect_error($$ select public.companion_pull(null) $$, '42501', 'or pull');
select test.expect_error(format('select public.companion_save_pet(%L)', test.pet('c0231000-0000-4000-8000-000000000009', 'X')), '42501', 'or save a record');
reset role;

\echo '--- a record and its entries, kept for their owner'
set role authenticated;
select test.as_user('');
select test.expect_error(format('select public.companion_save_pet(%L)', test.pet(:'P1', 'Biscuit')), 'not_signed_in', 'saving needs a signed-in person');
select test.as_user(:'A');
select test.ok((public.companion_save_pet(test.pet(:'P1', 'Biscuit')) ->> 'mine')::boolean, 'Ada saves a record of her puppy');
select test.ok(public.companion_push(:'P1', jsonb_build_array(
  test.entry(:'E1', 'toilet', '{"what": "wee", "place": "outside", "ok": true}'),
  test.entry(:'E2', 'weight', '{"kg": 4.2, "note": "at the vet"}'),
  test.entry(:'E3', 'date', '{"type": "vaccination", "on": "2026-12-20", "time": "10:30", "remind": "before"}'))) = 3,
  'and three entries: a toilet trip, a weight and a date she entered');
select test.ok((select jsonb_array_length(j -> 'pets') = 1 and jsonb_array_length(j -> 'entries') = 3
                       and (j -> 'entries' -> 0 ->> 'mine')::boolean and j ->> 'more' = 'false' from (select public.companion_pull(null) j) x),
  'she pulls her record with its entries, marked as hers');
select test.ok((select jsonb_array_length(public.companion_pull(now() + interval '1 minute') -> 'entries') = 0),
  'and nothing that changed before the time she gives');
select test.ok((select count(*) from public.companion_entries) = 3 and (select count(*) from public.companion_pets) = 1, 'she can read them directly too');
select test.expect_error(format('insert into public.companion_entries (id, pet_id, kind, at, client_updated_at) values (%L, %L, %L, now(), now())', :'E4', :'P1', 'meal'),
  '42501', 'but nobody writes to the tables directly');
select test.expect_error(format('update public.companion_pets set name = %L', 'X'), '42501', 'or changes them');
select test.expect_error(format('delete from public.companion_entries where id = %L', :'E1'), '42501', 'or deletes from them');

\echo '--- only what the app sends is kept'
select test.expect_error(format('select public.companion_push(%L, %L)', :'P1', jsonb_build_array(test.entry(:'E4', 'diagnosis', '{}'))), 'invalid_input', 'an unknown kind of entry is refused');
select test.expect_error(format('select public.companion_push(%L, %L)', :'P1', jsonb_build_array(test.entry(:'E4', 'meal', '{"ate": "all", "dose": "2 tablets"}'))), 'invalid_input', 'and a key that kind does not have');
select test.expect_error(format('select public.companion_push(%L, %L)', :'P1', jsonb_build_array(test.entry(:'E4', 'meal', jsonb_build_object('note', repeat('x', 301))))), 'invalid_input', 'and a note over 300 characters');
select test.expect_error(format('select public.companion_push(%L, %L)', :'P1', jsonb_build_array(jsonb_build_object('id', 'not-a-uuid', 'kind', 'meal', 'at', test.ms(), 'data', '{}'))), 'invalid_input', 'and an id that is not one');
select test.expect_error(format('select public.companion_push(%L, %L)', :'P1', jsonb_build_array(jsonb_build_object('id', :'E4', 'kind', 'meal', 'at', 12, 'data', '{}'))), 'invalid_input', 'and a time that is not one');
select test.expect_error(format('select public.companion_push(%L, %L)', :'P1', (select jsonb_agg(test.entry(gen_random_uuid()::text, 'meal', '{"ate": "all"}')) from generate_series(1, 201))), 'invalid_input', 'and more than 200 entries at once');
select test.expect_error(format('select public.companion_save_pet(%L)', test.pet(:'P2', repeat('n', 41))), 'invalid_input', 'a name over 40 characters is refused');
select test.expect_error(format('select public.companion_save_pet(%L)', test.pet(:'P2', 'Rex') || '{"species": "parrot"}'), 'invalid_input', 'and a species other than a dog or a cat');
select test.expect_error(format('select public.companion_save_pet(%L)', test.pet(:'P2', 'Rex') || '{"born": "2026-12-01", "arrived": "2026-11-01"}'), 'invalid_input', 'and being born after arriving');

\echo '--- the later change wins, and removing keeps no data'
select public.companion_push(:'P1', jsonb_build_array(test.entry(:'E2', 'weight', '{"kg": 4.4}', 5))) \g /dev/null
select public.companion_push(:'P1', jsonb_build_array(test.entry(:'E2', 'weight', '{"kg": 9.9}', 1))) \g /dev/null
select test.ok((select data ->> 'kg' = '4.4' from public.companion_entries where id = :'E2'), 'an older change does not overwrite a newer one');
select public.companion_push(:'P1', jsonb_build_array(test.entry(:'E1', 'toilet', '{"what": "wee", "place": "outside", "ok": true}', 5, true))) \g /dev/null
select test.ok((select deleted and data = '{}'::jsonb from public.companion_entries where id = :'E1'), 'a removed entry keeps no data, so other phones learn it went');
select public.companion_push(:'P1', jsonb_build_array(test.entry(:'E1', 'toilet', '{"what": "poo"}', 9))) \g /dev/null
select test.ok((select deleted from public.companion_entries where id = :'E1'), 'and it does not come back');

\echo '--- strangers get nothing'
select test.as_user(:'C');
select test.ok((select count(*) from public.companion_pets) = 0 and (select count(*) from public.companion_entries) = 0, 'Cy cannot read Ada''s record or entries');
select test.ok((select jsonb_array_length(j -> 'pets') = 0 and jsonb_array_length(j -> 'entries') = 0 from (select public.companion_pull(null) j) x), 'or pull them');
select test.expect_error(format('select public.companion_push(%L, %L)', :'P1', jsonb_build_array(test.entry(:'E4', 'meal', '{"ate": "all"}'))), 'not_allowed', 'or add to them');
select test.expect_error(format('select public.companion_save_pet(%L)', test.pet(:'P1', 'Mine now')), 'not_allowed', 'or change the record');
select test.expect_error(format('select public.companion_delete_pet(%L)', :'P1'), 'not_allowed', 'or delete it');
select test.expect_error(format('select public.companion_save_pet(%L)', test.pet(:'P2', 'Rex', test.get('hid'))), 'not_household_member', 'and cannot share a record with a household that is not theirs');

\echo '--- the household shares one record'
select test.as_user(:'B');
select test.ok((select count(*) from public.companion_pets) = 0, 'before Ada shares it, Ben cannot see it');
select test.as_user(:'A');
select test.ok((public.companion_save_pet(test.pet(:'P1', 'Biscuit', test.get('hid'), 10)) ->> 'household_id') = test.get('hid'), 'Ada shares it with her household');
select test.as_user(:'B');
select test.ok((select jsonb_array_length(j -> 'pets') = 1 and j -> 'pets' -> 0 ->> 'name' = 'Biscuit' and not (j -> 'pets' -> 0 ->> 'mine')::boolean
                       and jsonb_array_length(j -> 'entries') = 3 and not (j -> 'entries' -> 0 ->> 'mine')::boolean from (select public.companion_pull(null) j) x),
  'Ben pulls the shared record and its entries, none marked as his');
select test.ok(public.companion_push(:'P1', jsonb_build_array(test.entry(:'E4', 'meal', '{"ate": "some"}'))) = 1, 'Ben adds a meal');
select test.ok((public.companion_save_pet(test.pet(:'P1', 'Biscuit Bun', null, 20)) ->> 'household_id') = test.get('hid'), 'Ben can rename the puppy, but not stop sharing it');
select test.ok((select name = 'Biscuit Bun' and household_id = test.get('hid')::uuid from public.companion_pets where id = :'P1'), 'the name changed, the sharing did not');
select test.expect_error(format('select public.companion_delete_pet(%L)', :'P1'), 'not_allowed', 'and only the owner can delete the record');
select test.as_user(:'A');
select test.ok((select bool_or(e ->> 'kind' = 'meal' and not (e ->> 'mine')::boolean) from jsonb_array_elements(public.companion_pull(null) -> 'entries') e),
  'Ada sees Ben''s meal, not marked as hers');
select test.ok(position(:'B' in public.companion_pull(null)::text) = 0, 'and nothing says who Ben is');

\echo '--- limits'
select public.companion_save_pet(test.pet(gen_random_uuid()::text, 'Two')), public.companion_save_pet(test.pet(gen_random_uuid()::text, 'Three')),
       public.companion_save_pet(test.pet(gen_random_uuid()::text, 'Four')), public.companion_save_pet(test.pet(gen_random_uuid()::text, 'Five')) \g /dev/null
select test.expect_error(format('select public.companion_save_pet(%L)', test.pet(gen_random_uuid()::text, 'Six')), 'too_many_pets', 'at most 5 records each');
reset role;
delete from public.companion_pets where name in ('Two', 'Three', 'Four', 'Five');

\echo '--- download my data'
set role authenticated;
select test.as_user(:'A');
select public.companion_save_pet(test.pet(:'P2', 'Solo')) \g /dev/null
select public.companion_push(:'P2', jsonb_build_array(test.entry(gen_random_uuid()::text, 'sleep', '{"type": "nap", "end": null}'))) \g /dev/null
create temporary table ada_export as select public.export_my_data() as j;
select test.ok((select jsonb_array_length(j -> 'companion' -> 'records') = 2 from ada_export), 'Ada''s download has both her records');
select test.ok((select jsonb_array_length(r -> 'entries') = 3 and bool_or((x ->> 'entered_by_me')::boolean) and bool_or(not (x ->> 'entered_by_me')::boolean)
                from ada_export, jsonb_array_elements(j -> 'companion' -> 'records') r, jsonb_array_elements(r -> 'entries') x
                where r ->> 'name' = 'Biscuit Bun' group by r),
  'the shared one with every entry left in it (not the removed one), saying which she made');
select test.ok((select position(:'B' in j::text) = 0 and position('Ben' in j::text) = 0 from ada_export), 'and nothing about Ben');
select test.as_user(:'B');
select test.ok((select jsonb_array_length(j -> 'companion' -> 'records') = 0 and jsonb_array_length(j -> 'companion' -> 'entries_in_shared_records') = 1
                from (select public.export_my_data() j) x), 'Ben''s download has the meal he added to Ada''s record');
reset role;

\echo '--- delete my data'
set role authenticated;
select test.as_user(:'A');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from public.companion_pets where id = :'P2'), 'Ada''s own record goes with her account');
select test.ok((select owner_id = :'B' from public.companion_pets where id = :'P1'), 'the record she shared passes to Ben, who is left in the household');
select test.ok((select count(*) from public.companion_entries where pet_id = :'P1') = 4
               and not exists (select 1 from public.companion_entries where entered_by = :'A'), 'with every entry, none linked to her any more');
set role authenticated;
select test.as_user(:'B');
select test.ok(public.companion_push(:'P1', jsonb_build_array(test.entry(gen_random_uuid()::text, 'weight', '{"kg": 5}'))) = 1, 'Ben carries on with it');
select public.delete_my_account();
reset role;
select test.ok((select count(*) from public.companion_pets) = 0 and (select count(*) from public.companion_entries) = 0,
  'when Ben deletes his account too, with nobody left to pass it to, the record goes');

\echo 'All companion checks passed.'
