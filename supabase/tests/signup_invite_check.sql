-- Checks 0054_signup_invite.sql on a local PostgreSQL: in 'open' mode (as shipped) a new account needs nothing, as
-- before; in 'invite' mode a new account needs a valid pilot code in its sign-up data (not missing, unknown, cancelled,
-- expired or used up), joins that code's pilot group and uses the code once; accounts an admin adds are let through;
-- an existing account signing in is untouched; only admins change the mode, with a reason, in the audit log; the
-- settings table is closed to the API; grants and the retention inventory. Run with supabase/tests/run.sh after
-- "fresh defaults" (Supabase's default grants). Every check raises an error when it fails.
--
-- Supabase Auth makes an account by inserting into auth.users as its own database role; the inserts here stand in for
-- that, with the sign-up data in raw_user_meta_data as GoTrue stores it.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e000000-0000-0000-0000-0000000005a1'
\set MOD '0e000000-0000-0000-0000-0000000005a2'
\set OLD '0f000000-0000-0000-0000-0000000005b0'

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
-- a new account as Supabase Auth adds it: a fresh id, the address, and the sign-up data
create function test.signup(addr text, meta jsonb default '{}'::jsonb, app jsonb default '{}'::jsonb, invited timestamptz default null)
returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, invited_at) values (u, addr, meta, app, invited);
  return u;
end $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@example.test'), (:'MOD', 'mo@example.test'), (:'OLD', 'old@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');

-- Codes as 0018 makes them: GOODCODE01 for 2 accounts, SPENTCODE1 used up, OLDCODE001 expired, STOPCODE01 cancelled.
insert into public.pilot_cohorts (id, label) values ('0c000000-0000-0000-0000-0000000005c1', 'Invite pilot');
insert into public.pilot_codes (code, cohort_id, max_uses, uses, expires_at, revoked_at) values
  ('GOODCODE01', '0c000000-0000-0000-0000-0000000005c1', 2, 0, null, null),
  ('SPENTCODE1', '0c000000-0000-0000-0000-0000000005c1', 1, 1, null, null),
  ('OLDCODE001', '0c000000-0000-0000-0000-0000000005c1', null, 0, now() - interval '1 day', null),
  ('STOPCODE01', '0c000000-0000-0000-0000-0000000005c1', null, 0, null, now());

\echo '--- open, as shipped: nothing changes'
select test.ok(public.signup_mode() = 'open', 'the mode starts open');
select test.ok((select count(*) from public.signup_settings) = 1, 'one row of settings');
select test.ok((select test.signup('new1@example.test')) is not null, 'open: a new account needs no code');
select test.ok((select test.signup('new2@example.test', '{"invite_code": "nonsense"}')) is not null, 'open: a wrong code does not matter either');
select test.ok(not exists (select 1 from public.pilot_members m join auth.users u on u.id = m.user_id where u.email like 'new_@example.test'),
  'open: and nobody joins a pilot group on the way');
select test.ok((select uses from public.pilot_codes where code = 'GOODCODE01') = 0, 'open: no code is used');

\echo '--- only admins change the mode'
set role anon;
select test.expect_error($$ select public.signup_mode() $$, 'permission denied for function signup_mode', 'the public key cannot read the mode (nothing signed out needs it)');
select test.expect_error($$ select public.admin_set_signup_mode('invite', 'launch week') $$, 'permission denied for function admin_set_signup_mode', 'the public key cannot change it');
select test.expect_error($$ select * from public.signup_settings $$, 'permission denied for table signup_settings', 'nor read the table');
set role authenticated;
select test.as_user(:'OLD');
select test.expect_error($$ select public.admin_set_signup_mode('invite', 'launch week') $$, 'not_admin', 'someone signed in cannot change it');
select test.expect_error($$ update public.signup_settings set mode = 'invite' $$, 'permission denied for table signup_settings', 'nor write the table');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_set_signup_mode('invite', 'launch week') $$, 'not_admin', 'nor can a moderator');
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_set_signup_mode('invite', '') $$, 'reason_required', 'an admin gives a reason');
select test.expect_error($$ select public.admin_set_signup_mode('closed', 'launch week') $$, 'invalid_input', 'open or invite only');
select test.ok(public.admin_set_signup_mode('invite', 'launch week: invited people only') = 'invite', 'an admin switches to invite');
reset role;
select test.ok(public.signup_mode() = 'invite', 'and the mode is invite');
select test.ok((select actor_id = :'ADM' and detail = '{"from": "open", "to": "invite"}'::jsonb and reason like 'launch week%'
  from public.admin_audit where action = 'signup_mode_set' order by created_at desc limit 1), 'recorded in the audit log, with the reason');

\echo '--- invite: a new account needs a valid code'
select test.expect_error($$ select test.signup('nocode@example.test') $$, 'signup_invite_required', 'no code: no account');
select test.expect_error($$ select test.signup('blank@example.test', '{"invite_code": ""}') $$, 'signup_invite_required', 'an empty code: no account');
select test.expect_error($$ select test.signup('wrong@example.test', '{"invite_code": "ZZZZZZZZZZ"}') $$, 'signup_invite_required', 'an unknown code: no account');
select test.expect_error($$ select test.signup('spent@example.test', '{"invite_code": "SPENTCODE1"}') $$, 'signup_invite_required', 'a used-up code: no account');
select test.expect_error($$ select test.signup('late@example.test', '{"invite_code": "OLDCODE001"}') $$, 'signup_invite_required', 'an expired code: no account');
select test.expect_error($$ select test.signup('stop@example.test', '{"invite_code": "STOPCODE01"}') $$, 'signup_invite_required', 'a cancelled code: no account');
select test.expect_error($$ select test.signup('x@example.test', '{"invite_code": {"code": "GOODCODE01"}}') $$, 'signup_invite_required', 'a code that is not text: no account');
select test.ok(not exists (select 1 from auth.users where email in ('nocode@example.test', 'blank@example.test', 'wrong@example.test',
  'spent@example.test', 'late@example.test', 'stop@example.test', 'x@example.test')), 'none of those accounts was made');
select test.ok((select uses from public.pilot_codes where code = 'SPENTCODE1') = 1 and (select uses from public.pilot_codes where code = 'GOODCODE01') = 0,
  'and no code was used');

create temp table made (u uuid);
insert into made select test.signup('first@example.test', '{"invite_code": "goodcode-01"}');
select test.ok(exists (select 1 from auth.users where email = 'first@example.test'), 'a valid code (typed in any case, with a dash): the account is made');
select test.ok((select m.cohort_id = '0c000000-0000-0000-0000-0000000005c1' and m.code = 'GOODCODE01' from public.pilot_members m where m.user_id = (select u from made)),
  'and joins the code''s pilot group');
select test.ok((select uses from public.pilot_codes where code = 'GOODCODE01') = 1, 'and the code is used once');
select test.ok((select test.signup('second@example.test', '{"invite_code": "GOODCODE01"}')) is not null, 'the second use of a code for two');
select test.expect_error($$ select test.signup('third@example.test', '{"invite_code": "GOODCODE01"}') $$, 'signup_invite_required', 'a third is refused: it is used up');
select test.ok((select uses from public.pilot_codes where code = 'GOODCODE01') = 2, 'two uses, no more');

\echo '--- invite: what is let through'
update auth.users set last_sign_in_at = now() where id = :'OLD';
select test.ok((select last_sign_in_at is not null from auth.users where id = :'OLD'), 'an existing account signs in as before (no new row, no check)');
select test.ok((select test.signup('invited@example.test', '{}', '{}', now())) is not null, 'invited from the dashboard (invited_at): made without a code');
select test.ok((select test.signup('staff@example.test', '{}', '{"signup_gate": "exempt"}')) is not null, 'made by the service role with app_metadata signup_gate exempt: made without a code');
select test.expect_error($$ select test.signup('sneaky@example.test', '{"signup_gate": "exempt"}') $$, 'signup_invite_required',
  'the same in the person''s own sign-up data (user metadata): refused');
select test.ok(not exists (select 1 from public.pilot_members m join auth.users u on u.id = m.user_id where u.email in ('invited@example.test', 'staff@example.test')),
  'accounts let through join no pilot group');

\echo '--- back to open'
set role authenticated;
select test.as_user(:'ADM');
select test.ok(public.admin_set_signup_mode('open', 'invite period over') = 'open', 'an admin switches back');
reset role;
select test.ok((select test.signup('after@example.test')) is not null, 'open again: no code needed');

\echo '--- grants and the inventory'
select test.ok(not has_table_privilege('anon', 'public.signup_settings', 'select') and not has_table_privilege('authenticated', 'public.signup_settings', 'select')
  and not has_table_privilege('authenticated', 'public.signup_settings', 'update'), 'the table is closed to the API');
select test.ok(not has_function_privilege('anon', 'public.signup_mode()', 'execute') and has_function_privilege('authenticated', 'public.signup_mode()', 'execute'),
  'the mode can be read by anyone signed in, not with the public key');
select test.ok(not has_function_privilege('anon', 'public.admin_set_signup_mode(text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_set_signup_mode(text, text)', 'execute'), 'the switch: signed-in sessions only (admins, checked inside)');
select test.ok(not has_function_privilege('anon', 'public.signup_gate()', 'execute') and not has_function_privilege('authenticated', 'public.signup_gate()', 'execute'),
  'the trigger function cannot be called through the API');
select test.ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.signup_gate()'::regprocedure),
  'the trigger runs as its owner with an empty search path');
select test.ok(exists (select 1 from public.retention_inventory where tbl = 'public.signup_settings' and rule = 'none'), 'the table has its retention inventory row');
select test.ok(not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and n.nspname = 'public'
      and not exists (select 1 from public.retention_inventory i where i.tbl = 'public.' || c.relname)),
  'every table in the database still has an inventory row');

\echo 'signup_invite_check: all passed'
