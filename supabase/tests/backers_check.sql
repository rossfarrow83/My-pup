-- Checks the Kickstarter backer rewards (0019_backers.sql) on a local PostgreSQL.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, then every migration, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.
--
-- Covers: codes are stored hashed and cannot be listed or read; each works once; redemption is rate limited (per
-- account and for everyone); each tier gives the right pass; a licence code goes on an organisation the person owns and a
-- sponsored licence on the rescue an admin picks;
-- credit names appear only after an admin approves them; the supporters view shows approved names and nothing else;
-- one vote per founding backer, only for founding backers; every admin function is for admins only; reissue, revoke,
-- account deletion and retention.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e100000-0000-0000-0000-000000000001'
\set MOD '0e100000-0000-0000-0000-000000000002'
\set FAY '0e200000-0000-0000-0000-000000000001'
\set LOU '0e200000-0000-0000-0000-000000000002'
\set HAL '0e200000-0000-0000-0000-000000000003'
\set ROS '0e200000-0000-0000-0000-000000000004'
\set BRI '0e200000-0000-0000-0000-000000000005'
\set EVE '0e200000-0000-0000-0000-000000000006'
\set TOM '0e200000-0000-0000-0000-000000000007'
\set GIL '0e200000-0000-0000-0000-000000000008'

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
-- The code made for a backer number in the first import.
create function test.code(r text) returns text language sql as $$
  select x ->> 'code' from jsonb_array_elements(test.get('import')::jsonb -> 'created') x where x ->> 'ref' = r $$;
create function test.redeem(code text, org uuid default null) returns jsonb language sql as $$ select public.backer_redeem(code, org) $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'),
  (:'FAY', 'fay@example.org'), (:'LOU', 'lou@example.org'), (:'HAL', 'hal@example.org'), (:'ROS', 'ros@example.org'),
  (:'BRI', 'bri@example.org'), (:'EVE', 'eve@example.org'), (:'TOM', 'tom@example.org'), (:'GIL', 'gil@example.org');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');

\echo '--- the public key and people without the admin role'
set role anon;
select test.expect_error($$ select * from public.backers $$, '42501', 'the public key cannot read backers');
select test.expect_error($$ select * from public.backer_tiers $$, '42501', 'or the tiers');
select test.expect_error($$ select * from public.backer_votes $$, '42501', 'or votes');
select test.expect_error($$ select public.backer_redeem('ABCD-EFGH-JKLM-NPQR') $$, '42501', 'or redeem a code');
select test.ok((select count(*) from public.backer_supporters) = 0, 'it can read the supporters view (empty so far)');
reset role;
set role authenticated;
select test.as_user(:'LOU');
select test.expect_error($$ select * from public.backers $$, '42501', 'signed-in people cannot read backers either');
select test.expect_error($$ select * from public.backer_attempts $$, '42501', 'or redemption attempts');
select test.expect_error($$ update public.backers set redeemed_by = auth.uid() $$, '42501', 'or change them');
select test.expect_error($$ select public.admin_backers_import('KS', '[{"ref":"1","tier":"founding-household"}]', 'Kickstarter import') $$, 'not_admin', 'they cannot import backers');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_backers_import('KS', '[{"ref":"1","tier":"founding-household"}]', 'Kickstarter import') $$, 'not_admin', 'nor can a moderator');
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_backers_import('KS', '[{"ref":"1","tier":"founding-household"}]', '') $$, 'reason_required', 'an admin must give a reason');
reset role;

\echo '--- importing backers makes one code each, stored as a hash'
set role authenticated;
select test.as_user(:'ADM');
select test.put('import', public.admin_backers_import('Kickstarter 2027', $$[
  {"ref":"KS-1", "tier":"thank-you",          "email":"Tom@Example.org", "name":"Tom Thumb"},
  {"ref":"KS-2", "tier":"learner",         "email":"lou@example.org", "name":"Lou (not shown: learner tier)"},
  {"ref":"KS-3", "tier":"household",       "email":"eve@example.org"},
  {"ref":"KS-4", "tier":"founding-household",        "email":"fay@example.org", "name":"The Fay Family"},
  {"ref":"KS-5", "tier":"founding-licence",         "email":"bri@example.org"},
  {"ref":"KS-6", "tier":"sponsor-rescue",         "email":"ros@example.org", "name":"Ros", "rescue":"Happy Paws Rescue"},
  {"ref":"KS-7", "tier":"early-learner",   "email":"gil@example.org", "name":"Call 07700 900123"},
  {"ref":"KS-8", "tier":"founding-household",        "email":"x@example.org",   "name":"Call me on 07700 900123"},
  {"ref":"KS-9", "tier":"early-household", "email":"y@example.org"},
  {"ref":"KS-10","tier":"sponsor-rescue",         "email":"z@example.org",   "name":"Zed", "rescue":"Second Chance"},
  {"ref":"",     "tier":"learner",         "email":"nobody@example.org"},
  {"ref":"KS-11","tier":"platinum",        "email":"who@example.org"},
  {"ref":"KS-12","tier":"learner",         "email":"not an email"}
]$$::jsonb, 'Kickstarter backer report, campaign end')::text);
reset role;
select test.ok(jsonb_array_length(test.get('import')::jsonb -> 'created') = 10, 'ten codes made');
select test.ok(jsonb_array_length(test.get('import')::jsonb -> 'invalid') = 3, 'rows with no backer number, an unknown tier or a bad email are reported, not imported');
select test.ok((select bool_and(x ->> 'code' ~ '^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$') from jsonb_array_elements(test.get('import')::jsonb -> 'created') x),
  'codes are 16 characters from an alphabet with no 0, O, 1 or I, in four groups');
select test.ok((select count(distinct x ->> 'code') = 10 from jsonb_array_elements(test.get('import')::jsonb -> 'created') x), 'every code is different');
select test.ok(not exists (select 1 from public.backers b, jsonb_array_elements(test.get('import')::jsonb -> 'created') x
                           where position(public.normalise_code(x ->> 'code') in b::text) > 0 or position(x ->> 'code' in b::text) > 0),
  'no code is stored anywhere in the backers table, only hashes');
select test.ok((select bool_and(b.code_hash = encode(extensions.digest(public.normalise_code(test.code(b.backer_ref)), 'sha256'), 'hex')) from public.backers b),
  'each row holds the SHA-256 of its code');
select test.ok((select email from public.backers where backer_ref = 'KS-1') = 'tom@example.org', 'emails are kept in lower case, for the mailing');
select test.ok((select credit_status = 'pending' and credit_name = 'Tom Thumb' from public.backers where backer_ref = 'KS-1'), 'a survey name waits for approval');
select test.ok((select credit_name is null and credit_status = 'none' from public.backers where backer_ref = 'KS-2'), 'a name for a tier that shows no names is not kept');
select test.ok((select credit_name is null from public.backers where backer_ref = 'KS-8'), 'a name with a phone number in it is left out');
select test.ok((select rescue_name = 'Happy Paws Rescue' from public.backers where backer_ref = 'KS-6'), 'a sponsor''s rescue is kept');
select test.ok(exists (select 1 from public.admin_audit where action = 'backers_imported' and reason like 'Kickstarter backer report%'), 'the import is in the audit log');
select test.put('id_' || backer_ref, id::text) from public.backers;   -- for the admin calls below
set role authenticated;
select test.as_user(:'ADM');
select test.put('again', public.admin_backers_import('Kickstarter 2027', '[{"ref":"KS-1","tier":"thank-you"},{"ref":"KS-13","tier":"thank-you"}]', 'Second run of the import')::text);
reset role;
select test.ok((test.get('again')::jsonb -> 'skipped') = '["KS-1"]'::jsonb and jsonb_array_length(test.get('again')::jsonb -> 'created') = 1,
  'importing a backer number again skips it (its code is not made twice)');

\echo '--- redeeming: signed in, single use, the right pass for the tier'
set role authenticated;
select test.as_user('');
select test.expect_error(format('select public.backer_redeem(%L)', test.code('KS-2')), 'not_signed_in', 'signed out: not signed in');
select test.as_user(:'LOU');
select test.ok(test.redeem('ABCD-EFGH-JKLM-NPQR') ->> 'error' = 'code_invalid', 'a made-up code is not valid');
select test.ok((select test.redeem(lower(replace(test.code('KS-2'), '-', ' '))) -> 'backer' ->> 'tier') = 'learner',
  'a real code works, typed in lower case with spaces');
select test.ok((select count(*) from public.entitlements where pass = 'learner' and source = 'backer' and user_id = auth.uid()) = 1, 'it gives a Learner pass to the account');
select test.ok((test.redeem(test.code('KS-2')) ->> 'already')::boolean, 'redeeming it again on the same account just says so');
select test.ok((select count(*) from public.entitlements where user_id = auth.uid()) = 1, 'and gives nothing more');
select test.ok((public.backer_status() ->> 'founding')::boolean = false and jsonb_array_length(public.backer_status() -> 'backers') = 1, 'Lou''s status: one code, not a founding backer');
select test.as_user(:'EVE');
select test.ok(test.redeem(test.code('KS-2')) ->> 'error' = 'code_used', 'someone else cannot use a code that was used');
select test.ok(jsonb_array_length(public.backer_status() -> 'backers') = 0, 'and sees nothing of it in their status');
select test.as_user(:'GIL');
select test.ok(test.redeem(test.code('KS-7')) -> 'backer' ->> 'pass' = 'learner', 'early bird Learner: a Learner pass');
select test.as_user(:'TOM');
select test.ok(test.redeem(test.code('KS-1')) -> 'backer' ->> 'pass' is null, 'Thank you: no pass, but the code links the backer to their account');
select test.ok((select count(*) from public.entitlements where user_id = auth.uid()) = 0, 'and no entitlement row');
reset role;

\echo '--- rate limits'
set role authenticated;
select test.as_user(:'EVE');
select test.ok(test.redeem('ZZZZ-ZZZZ-ZZZZ-ZZZ' || n::text) ->> 'error' = 'code_invalid', 'guess ' || n) from generate_series(2, 5) n;
select test.ok(test.redeem(test.code('KS-3')) ->> 'error' = 'too_many_attempts', 'after 5 failed attempts in 15 minutes even a real code is refused');
reset role;
select test.ok((select redeemed_at is null from public.backers where backer_ref = 'KS-3'), 'and the code is not used up');
update public.backer_attempts set at = at - interval '20 minutes' where user_id = :'EVE';
set role authenticated;
select test.as_user(:'EVE');
select test.ok(test.redeem(test.code('KS-3')) -> 'backer' ->> 'pass' = 'household', '15 minutes later it works: a Household pass');
reset role;
insert into public.backer_attempts (user_id, ok, at) select :'EVE', false, now() - interval '2 hours' from generate_series(1, 20);
set role authenticated;
select test.as_user(:'EVE');
select test.ok(test.redeem('ANYT-HING-ATAL-LXXX') ->> 'error' = 'too_many_attempts', 'and after 20 failures in a day the account waits a day');
reset role;
insert into public.backer_attempts (user_id, ok) select null, false from generate_series(1, 300);
set role authenticated;
select test.as_user(:'HAL');
select test.ok(test.redeem('ANYT-HING-ATAL-LXXX') ->> 'error' = 'too_many_attempts', 'after 300 failures from anyone in 10 minutes, everyone waits');
reset role;
delete from public.backer_attempts where user_id is null;

\echo '--- the founding household: pass, badge, and the household it covers'
set role authenticated;
select test.as_user(:'FAY');
select test.ok(test.redeem(test.code('KS-4')) -> 'backer' ->> 'pass' = 'household', 'Founding household gives a Household pass');
select test.ok((public.backer_status() ->> 'founding')::boolean, 'and makes Fay a founding backer (the badge)');
select test.put('hh', public.create_household('The Fays', 'Fay')::text);
reset role;
insert into public.household_members (household_id, user_id, role) values (test.get('hh')::uuid, :'HAL', 'member');
set role authenticated;
select test.as_user(:'HAL');
select test.ok(public.household_pass_for_me(), 'Hal, in Fay''s household, is covered by the backer''s Household pass');
select test.ok((public.backer_status() ->> 'founding')::boolean = false, 'but is not a founding backer himself');
reset role;

\echo '--- partner licences go on an organisation the backer owns'
set role authenticated;
select test.as_user(:'BRI');
select test.ok(test.redeem(test.code('KS-5')) ->> 'error' = 'needs_org', 'a licence code with no organisation: set one up first');
select test.put('bri_club', public.create_partner_org('Fife Collie Club', 'club', 'Fife')::text);
reset role;
select test.ok((select redeemed_at is null from public.backers where backer_ref = 'KS-5'), 'and the code is not used up');
set role authenticated;
select test.as_user(:'BRI');
select test.ok(test.redeem(test.code('KS-5')) ->> 'error' = 'needs_org', 'a breed club does not count: the licence is for a rescue or a breeder');
select test.put('bri_org', public.create_partner_org('Brierley Spaniels', 'breeder', 'Kent')::text);
select test.ok((test.redeem(test.code('KS-5')) -> 'orgs' -> 0 ->> 'id') = test.get('bri_org'), 'now it asks which organisation, listing her breeder');
select test.ok(test.redeem(test.code('KS-5'), test.get('bri_club')::uuid) ->> 'error' = 'org_not_allowed', 'the club cannot be chosen');
select test.ok((test.redeem(test.code('KS-5'), test.get('bri_org')::uuid) -> 'backer' -> 'org' ->> 'plan') = 'breeder', 'the licence goes on the breeder');
reset role;
select test.ok((select plan = 'breeder' and plan_until = (current_date + interval '12 months')::date from public.partner_orgs where id = test.get('bri_org')::uuid),
  'a year of the breeder plan from today');
select test.ok(exists (select 1 from public.partner_audit where org_id = test.get('bri_org')::uuid and action = 'backer_licence'), 'the organisation''s log records it');
select test.ok((select count(*) from public.entitlements where user_id = :'BRI') = 0, 'a licence gives no personal pass');

\echo '--- a sponsored licence: the backer redeems, an admin puts the licence on their chosen rescue'
set role authenticated;
select test.as_user(:'ROS');
select test.put('ros_org', public.create_partner_org('Happy Paws Rescue', 'rescue', 'Leeds')::text);
reset role;
update public.partner_orgs set plan = 'rescue', plan_until = current_date + 90 where id = test.get('ros_org')::uuid;
set role authenticated;
select test.as_user(:'ROS');
select test.ok((test.redeem(test.code('KS-6'), test.get('bri_org')::uuid) -> 'backer' ->> 'tier') = 'sponsor-rescue', 'Ros redeems her sponsor code');
select test.ok((public.backer_status() ->> 'founding')::boolean, 'it makes her a founding backer');
reset role;
select test.ok((select plan_until = (current_date + interval '12 months')::date from public.partner_orgs where id = test.get('bri_org')::uuid),
  'redeeming puts no licence on any organisation, least of all someone else''s');
select test.ok((select plan_until = current_date + 90 from public.partner_orgs where id = test.get('ros_org')::uuid), 'not even her own rescue');
select test.ok((select count(*) from public.entitlements where user_id = :'ROS') = 0, 'and gives no personal pass');
set role authenticated;
select test.as_user(:'MOD');
select test.expect_error(format('select public.admin_backer_sponsor_licence(%L, %L, %L)', test.get('id_KS-6'), test.get('ros_org'), 'Sponsored'),
  'not_admin', 'a moderator cannot give a sponsored licence');
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_backer_sponsor_licence(%L, %L, %L)', test.get('id_KS-6'), test.get('bri_org'), 'Sponsored'),
  'org_not_allowed', 'a sponsored licence goes on a rescue, not a breeder');
select test.expect_error(format('select public.admin_backer_sponsor_licence(%L, %L, %L)', test.get('id_KS-5'), test.get('ros_org'), 'Sponsored'),
  'not_found', 'only a sponsor code gives one');
select test.ok(public.admin_backer_sponsor_licence(test.get('id_KS-6')::uuid, test.get('ros_org')::uuid, 'Sponsored rescue: Happy Paws')
  = (current_date + 90 + interval '12 months')::date, 'an admin puts the licence on the chosen rescue');
select test.expect_error(format('select public.admin_backer_sponsor_licence(%L, %L, %L)', test.get('id_KS-6'), test.get('ros_org'), 'Again'),
  'not_found', 'once per code');
reset role;
select test.ok((select plan = 'rescue' and plan_until = (current_date + 90 + interval '12 months')::date from public.partner_orgs where id = test.get('ros_org')::uuid),
  'it extends a plan the rescue already has by a year from its end date');
select test.ok(exists (select 1 from public.partner_plans p join public.partner_orgs o on o.plan = p.id where o.id = test.get('ros_org')::uuid),
  'the plan is one the partner portal knows (partner_limits reads it)');
select test.ok(exists (select 1 from public.partner_audit where org_id = test.get('ros_org')::uuid and action = 'backer_licence')
  and exists (select 1 from public.admin_audit where action = 'backer_sponsor_licence'), 'the rescue''s log and the admin log record it');
select test.ok((select licence_org = test.get('ros_org')::uuid and licence_at is not null from public.backers where backer_ref = 'KS-6'), 'the code records where it went');

\echo '--- credits: names appear only after an admin approves them'
select test.ok((select count(*) from public.backer_supporters) = 0, 'nothing is shown before any decision');
set role authenticated;
select test.as_user(:'FAY');
select test.put('fay_backer', public.backer_status() -> 'backers' -> 0 ->> 'id');
select test.expect_error(format('select public.backer_set_credit(%L, %L)', test.get('fay_backer'), 'Fay, fay@example.org'), 'contact_details', 'no contact details in a credit name');
select test.ok(public.backer_set_credit(test.get('fay_backer')::uuid, '  The   Fay  Family ') = 'pending', 'Fay gives her name: it waits for approval');
select test.as_user(:'LOU');
select test.expect_error(format('select public.backer_set_credit(%L, %L)', test.get('fay_backer'), 'Hijacked'), 'not_found', 'nobody else can change her name');
select test.expect_error(format('select public.backer_set_credit(%L, %L)', public.backer_status() -> 'backers' -> 0 ->> 'id', 'Lou'), 'not_allowed', 'a Learner pass backer has no name to show');
select test.as_user(:'ADM');
select test.ok((select count(*) from jsonb_array_elements(public.admin_backer_credits('pending'))) = 4, 'the admin queue lists the 4 waiting names');
select test.ok((select x -> 'filter' ? 'block' from jsonb_array_elements(public.admin_backer_credits('pending')) x limit 1), 'with word filter hits as a hint');
select public.admin_backer_credit(test.get('id_' || r)::uuid, 'approve', 'Checked: fine') from unnest(array['KS-1', 'KS-4', 'KS-6']) r;
select public.admin_backer_credit(test.get('id_KS-10')::uuid, 'reject', 'Not a name');
select test.expect_error(format('select public.admin_backer_credit(%L, %L, %L)', test.get('id_KS-2'), 'approve', 'No name here'),
  'not_found', 'there is nothing to approve for a backer with no name');
reset role;
set role anon;
select test.ok((select string_agg(grp || ':' || name || ':' || coalesce(rescue, '-'), ',' order by grp, name) from public.backer_supporters)
  = 'founding:The Fay Family:-,sponsor:Ros:Happy Paws Rescue,thanks:Tom Thumb:-', 'the supporters view shows the three approved names, grouped, with the sponsor''s rescue');
select test.ok((select string_agg(column_name::text, ',' order by ordinal_position) from information_schema.columns
                where table_schema = 'public' and table_name = 'backer_supporters') = 'grp,name,rescue', 'and nothing else: no ids, emails, tiers or codes');
reset role;
set role authenticated;
select test.as_user(:'FAY');
select test.ok(public.backer_set_credit(test.get('fay_backer')::uuid, 'The Fay Family') = 'approved', 'saving the same name keeps it approved');
select test.ok(public.backer_set_credit(test.get('fay_backer')::uuid, 'Fay and Hal') = 'pending', 'a new name goes back to waiting');
reset role;
select test.ok(not exists (select 1 from public.backer_supporters where name like 'Fay%' or name like 'The Fay%'), 'and is not shown until approved again');
set role authenticated;
select test.as_user(:'FAY');
select test.ok(public.backer_set_credit(test.get('fay_backer')::uuid, '') = 'none', 'withdrawing the name');
reset role;
select test.ok((select credit_name is null from public.backers where id = test.get('fay_backer')::uuid), 'deletes it');

\echo '--- the vote: founding backers only, one each'
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_backer_poll_create('What next?', array['Only one'], 'Poll for backers') $$, 'invalid_input', 'a poll needs at least two options');
select test.put('poll', public.admin_backer_poll_create('What should we build next?', array['Kitten course', 'Rescue dogs', 'Older dogs'], 'Backer vote 1')::text);
select test.put('poll2', public.admin_backer_poll_create('Second question?', array['Yes', 'No'], 'Backer vote 2')::text);
reset role;
select test.put('p2opt', (select id::text from public.backer_poll_options where poll_id = test.get('poll2')::uuid limit 1));
set role authenticated;
select test.as_user(:'FAY');
select test.ok(jsonb_array_length(public.backer_polls_for_me()) = 0, 'a draft poll is not shown');
select test.as_user(:'ADM');
select public.admin_backer_poll_status(test.get('poll')::uuid, 'open', 'Opening the vote');
select test.as_user(:'FAY');
select test.ok((public.backer_polls_for_me() -> 0 ->> 'question') = 'What should we build next?' and (public.backer_polls_for_me() -> 0 -> 'results') = 'null'::jsonb,
  'an open poll is shown to a founding backer, without results before they vote');
select test.put('opt1', public.backer_polls_for_me() -> 0 -> 'options' -> 0 ->> 'id');
select test.put('opt2', public.backer_polls_for_me() -> 0 -> 'options' -> 1 ->> 'id');
select test.expect_error(format('select public.backer_vote(%L, %L)', test.get('poll'), test.get('p2opt')),
  'invalid_input', 'an option from another poll is refused');
select test.ok((public.backer_vote(test.get('poll')::uuid, test.get('opt1')::uuid) -> 0 ->> 'pct') = '100', 'Fay votes and sees the results as percentages');
select test.expect_error(format('select public.backer_vote(%L, %L)', test.get('poll'), test.get('opt2')), 'already_voted', 'she cannot vote twice');
select test.ok((public.backer_polls_for_me() -> 0 ->> 'voted') = test.get('opt1'), 'her vote is remembered');
select test.ok(not (public.backer_polls_for_me() -> 0 -> 'results' -> 0 ? 'votes'), 'voters see percentages, not counts');
select test.as_user(:'HAL');
select test.expect_error(format('select public.backer_vote(%L, %L)', test.get('poll'), test.get('opt2')), 'not_backer', 'her household member cannot vote (one vote per founding household)');
select test.ok(jsonb_array_length(public.backer_polls_for_me()) = 0, 'and is not shown the poll');
select test.as_user(:'LOU');
select test.expect_error(format('select public.backer_vote(%L, %L)', test.get('poll'), test.get('opt2')), 'not_backer', 'a Learner pass backer cannot vote');
select test.as_user(:'EVE');
select test.expect_error(format('select public.backer_vote(%L, %L)', test.get('poll'), test.get('opt2')), 'not_backer', 'nor can a Household pass backer');
select test.as_user(:'ROS');
select test.ok((select string_agg(x ->> 'pct', ',' order by ord) from jsonb_array_elements(public.backer_vote(test.get('poll')::uuid, test.get('opt2')::uuid)) with ordinality as a(x, ord)) = '50,50,0',
  'a rescue sponsor (a founding tier) votes too: 50% and 50%');
select test.as_user(:'ADM');
select test.ok((select (x -> 'results' -> 0 ->> 'votes')::int = 1 and (x ->> 'votes')::int = 2 from jsonb_array_elements(public.admin_backer_polls() -> 'polls') x where x ->> 'id' = test.get('poll')),
  'admins see the counts');
select public.admin_backer_poll_status(test.get('poll')::uuid, 'closed', 'Closing the vote');
select test.as_user(:'BRI');
select test.expect_error(format('select public.backer_vote(%L, %L)', test.get('poll'), test.get('opt1')), 'poll_closed', 'a closed poll takes no more votes');
reset role;
select test.ok((select count(*) from public.backer_votes) = 2, 'two votes in all');

\echo '--- every admin function is for admins only'
set role authenticated;
select test.as_user(:'MOD');
select test.expect_error(s, 'not_admin', 'a moderator cannot: ' || left(s, 60)) from unnest(array[
  $$ select public.admin_backers(null, 10) $$,
  $$ select public.admin_backers_exported(3, 'Mailing') $$,
  $$ select public.admin_backer_reissue('00000000-0000-0000-0000-000000000000', 'Lost code') $$,
  $$ select public.admin_backer_revoke('00000000-0000-0000-0000-000000000000', 'Refund', 'REVOKE') $$,
  $$ select public.admin_backer_sponsor_licence('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000', 'Gift') $$,
  $$ select public.admin_backer_credits('pending') $$,
  $$ select public.admin_backer_credit('00000000-0000-0000-0000-000000000000', 'approve', 'Fine') $$,
  $$ select public.admin_backer_polls() $$,
  $$ select public.admin_backer_poll_create('What next?', array['A', 'B'], 'Poll') $$,
  $$ select public.admin_backer_poll_status('00000000-0000-0000-0000-000000000000', 'open', 'Open') $$,
  $$ select public.admin_backers_forget_emails('Mailed', 'DELETE') $$]) s;
select test.as_user(:'FAY');
select test.expect_error(s, 'not_admin', 'a backer cannot: ' || left(s, 60)) from unnest(array[
  $$ select public.admin_backers(null, 10) $$,
  $$ select public.admin_backer_credits('pending') $$,
  $$ select public.admin_backer_polls() $$,
  $$ select public.admin_backers_forget_emails('Mailed', 'DELETE') $$]) s;
select test.expect_error($$ select public.purge_backer_data() $$, '42501', 'nobody can run the retention job through the API');
select test.expect_error($$ select public.backer_code_hash('X') $$, '42501', 'or the hashing helper');
select test.expect_error($$ select public.backer_new_code() $$, '42501', 'or make codes');
select test.expect_error($$ select public.backer_extend_plan('00000000-0000-0000-0000-000000000000', 12, 'founding-licence') $$, '42501', 'or extend a plan directly');
reset role;

\echo '--- reissuing and revoking'
set role authenticated;
select test.as_user(:'ADM');
select test.put('new9', public.admin_backer_reissue(test.get('id_KS-9')::uuid, 'Backer lost the email'));
select test.expect_error(format('select public.admin_backer_reissue(%L, %L)', test.get('id_KS-2'), 'Lost'), 'not_found', 'a redeemed code cannot be reissued');
select test.ok((select count(*) from jsonb_array_elements(public.admin_backers('ks-9') -> 'backers')) = 1, 'admins can find a backer by number');
select test.ok((public.admin_backers(null) -> 'emails_held')::int >= 10, 'and see how many emails are held');
select test.as_user(:'HAL');
select test.ok(test.redeem(test.code('KS-9')) ->> 'error' = 'code_invalid', 'after a reissue the old code stops working');
select test.ok(test.redeem(test.get('new9')) -> 'backer' ->> 'tier' = 'early-household', 'and the new one works');
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_backer_revoke(%L, %L, %L)', test.get('id_KS-2'), 'Pledge refunded', 'yes'), 'confirm_required', 'revoking needs REVOKE typed');
select public.admin_backer_revoke(test.get('id_KS-2')::uuid, 'Pledge refunded on Kickstarter', 'REVOKE');
select test.as_user(:'LOU');
select test.ok((select count(*) from public.entitlements where revoked_at is null) = 0, 'revoking the code revokes the pass it gave');
select test.ok(jsonb_array_length(public.backer_status() -> 'backers') = 0, 'and it leaves Lou''s status');
reset role;
select test.ok(exists (select 1 from public.admin_audit where action = 'backer_code_revoked') and exists (select 1 from public.admin_audit where action = 'backer_code_reissued'),
  'both are in the audit log');

\echo '--- deleting an account, and retention'
set role authenticated;
select test.as_user(:'ROS');
select public.delete_my_account();
reset role;
select test.ok((select redeemed_at is not null and redeemed_by is null and credit_name is null and email is null from public.backers where backer_ref = 'KS-6'),
  'when a backer deletes their account, the reward stays recorded but their name and email go');
select test.ok(not exists (select 1 from public.backer_supporters where name = 'Ros'), 'and their name leaves the supporters page');
select test.ok((select count(*) from public.backer_votes where user_id is null) = 1, 'their vote still counts, with no account attached');
update public.backers set redeemed_at = now() - interval '31 days' where backer_ref = 'KS-4';
update public.backers set issued_at = now() - interval '19 months' where backer_ref = 'KS-10';
update public.backer_attempts set at = now() - interval '31 days' where user_id = :'LOU';
set role service_role;
select test.ok((public.purge_backer_data() ->> 'emails')::int >= 3, 'the retention job deletes emails 30 days after redemption, after 18 months unredeemed, and for revoked codes');
reset role;
select test.ok((select email is null from public.backers where backer_ref = 'KS-4') and (select email is null from public.backers where backer_ref = 'KS-10')
  and (select email is not null from public.backers where backer_ref = 'KS-5'), 'and keeps the rest');
select test.ok(not exists (select 1 from public.backer_attempts where user_id = :'LOU'), 'redemption attempts older than 30 days go');
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_backers_forget_emails('Codes mailed', 'yes') $$, 'confirm_required', 'deleting every email needs DELETE typed');
select test.ok(public.admin_backers_forget_emails('All codes mailed', 'DELETE') > 0, 'an admin can delete every backer email once the codes are mailed');
reset role;
select test.ok(not exists (select 1 from public.backers where email is not null), 'none are left');

\echo 'All backer checks passed.'
