-- Security checks (docs/security-review.md, migration 0012_security.sql), on a local PostgreSQL.
-- Run with supabase/tests/run.sh: it loads supabase-shim.sql, supabase-defaults.sql (Supabase's default privileges, so
-- a table or function nobody revoked shows up here as granted, as it would on a real project), every migration and
-- word-filter.sql, then this file. Every check raises an error when it fails, so the script stops at the first problem.
--
-- Part 1 reads the catalog: every public table has RLS, every SECURITY DEFINER function pins search_path, the public
-- (anon) key can run only the functions it needs and touch only the waitlist and the partner price list, and nobody but
-- the server can use the sequences or the admin statistics views.
-- Part 2 tries the abuses 0012 closes: a moderator reading the admin audit log, a push subscription pointing the push
-- Worker at any https address, a flood of waitlist sign-ups through the public key (each one queues an email), and one
-- person emailing household invites to the same address again and again.

\set ON_ERROR_STOP 1
\set QUIET 1
\set ADM '0e000000-0000-0000-0000-000000000011'
\set MOD '0e000000-0000-0000-0000-000000000012'
\set A   '0f000000-0000-0000-0000-000000000011'
\set B   '0f000000-0000-0000-0000-000000000012'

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
-- Lists what a catalog check found, so a failure says what to fix.
create function test.none(what text, items text[], label text) returns void language plpgsql as $$
begin
  if coalesce(cardinality(items), 0) > 0 then raise exception 'FAIL % : % %', label, what, array_to_string(items, ', '); end if;
  raise notice 'ok   %', label;
end $$;
create function test.as_user(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false) $$;
create table test.kv (k text primary key, v text);
grant all on test.kv to anon, authenticated, service_role;
create function test.get(key text) returns text language sql as $$ select v from test.kv where k = key $$;
create function test.put(key text, val text) returns void language sql as $$
  insert into test.kv values (key, val) on conflict (k) do update set v = excluded.v $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

\echo '--- the catalog, with Supabase''s default privileges'
select test.none('tables without RLS:', array(
  select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity order by 1),
  'every public table has row level security');

select test.none('SECURITY DEFINER functions without search_path:', array(
  select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') order by 1),
  'every SECURITY DEFINER function pins search_path');

select test.none('SECURITY DEFINER functions with a search_path other than '''':', array(
  select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%' and c not in ('search_path=""', 'search_path='))
  order by 1),
  'and pins it to nothing (every name in them is schema-qualified)');

-- The public key may call only these. Anything new that anon can run has to be added here on purpose.
select test.none('functions the public key can run that are not on the list:', array(
  select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
    and p.proname not in ('normalise_code', 'verify_certificate', 'partner_share_version', 'partner_colour_ok',
                          'partner_invite_info', 'submit_concern', 'email_category', 'confirm_waitlist', 'report_ai_answer',
                          'analytics_ingest', 'analytics_forget',   -- 0014: usage statistics by install id, no account
                          'directory_apply', 'directory_listings',  -- 0026: the provider application page; approved listings (public fields)
                          'partners2_certificate_brand',           -- 0034: "issued with <partner>" on the public certificate check
                          'qa_board', 'qa_question',               -- 0036: the expert Q&A board (published questions and visible answers)
                          'video_published', 'video_object_public', -- 0037: approved lesson clips; the storage read policy's check
                          'council_code_info',                      -- 0035: a council's invite link (name, area, colour, approved logo)
                          'launch_join', 'launch_confirm',          -- 0042: the launch kit's waitlist queue (join, confirm,
                          'launch_status', 'launch_public_count')   --       own place by a secret key, a public count rounded to 5)
  order by 1),
  'the public key can run only the functions the signed-out pages need');

select test.none('tables or views the public key can use:', array(
  select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p', 'f')
    and (has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger')
         or has_any_column_privilege('anon', c.oid, 'select,insert,update,references'))
    and c.relname not in ('waitlist', 'partner_plans', 'backer_supporters')   -- 0019: approved supporter names only
  order by 1),
  'the public key can touch only the waitlist, the partner price list and the approved supporter names');
select test.ok(not has_table_privilege('anon', 'public.backer_supporters', 'insert,update,delete,truncate,references,trigger'),
  'and only read the supporter names');
select test.ok(not has_table_privilege('anon', 'public.waitlist', 'select,update,delete,truncate,references,trigger')
               and not has_any_column_privilege('anon', 'public.waitlist', 'select,update'),
  'it can only add to the waitlist (not read, change or delete)');
select test.ok(not has_table_privilege('anon', 'public.partner_plans', 'insert,update,delete,truncate,references,trigger'),
  'and only read the partner price list');

select test.none('tables signed-in people can truncate, add triggers to or reference:', array(
  select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
    and has_table_privilege('authenticated', c.oid, 'truncate,trigger,references') order by 1),
  'signed-in people cannot truncate tables, add triggers or references');

select test.none('views signed-in people or the public key can read:', array(
  select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('v', 'm')
    and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))
    and c.relname <> 'backer_supporters'   -- 0019: made to be read (grp, name, rescue of approved names; backers_check.sql)
  order by 1),
  'the admin statistics views are not readable through the API (admin_stats() is)');

select test.none('sequences the public key or signed-in people can use:', array(
  select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'S'
    and (has_sequence_privilege('anon', c.oid, 'usage,select,update') or has_sequence_privilege('authenticated', c.oid, 'usage,select,update'))
  order by 1),
  'nobody but the server can use or reset the audit and event sequences');

select test.none('tables signed-in people may insert into or update directly (outside the known list):', array(
  select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
    and (has_table_privilege('authenticated', c.oid, 'insert,update')) order by 1),
  'signed-in people never get table-wide insert or update (only named columns, checked by policies)');

-- People: Ada (admin), Mo (moderator), Alice and Bob use the app.
insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'MOD', 'mo@trialrun.example'),
  (:'A', 'alice@example.org'), (:'B', 'bob@example.org');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder'), (:'MOD', 'moderator', 'Named moderator');
insert into public.admin_audit (actor_id, actor_email, actor_role, action, target_type, target_id, reason, detail)
  values (:'ADM', 'ada@trialrun.example', 'admin', 'grant_pass', 'user', :'A', 'refund goodwill', '{"note":"private"}');

\echo '--- the admin audit log is for admins'
set role authenticated;
select test.as_user(:'MOD');
select test.ok((select count(*) from public.admin_audit) = 0, 'a moderator cannot read the audit log directly');
select test.expect_error($$ select * from public.admin_audit_log() $$, 'not_admin', 'nor through admin_audit_log()');
select test.as_user(:'ADM');
select test.ok((select count(*) from public.admin_audit) = 1, 'an admin can');
select test.ok((select count(*) from public.admin_audit_log()) = 1, 'and through admin_audit_log()');
select test.as_user(:'A');
select test.ok((select count(*) from public.admin_audit) = 0, 'someone who is not staff sees nothing');
reset role;

\echo '--- push subscriptions go only to the browsers'' push services'
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select public.push_subscribe('web', 'https://attacker.example/collect', repeat('k', 87), 'authsecret1') $$,
  'invalid_input', 'a web push address on any other host is refused (the push Worker would POST to it)');
select test.expect_error($$ select public.push_subscribe('web', 'https://169.254.169.254/latest', repeat('k', 87), 'authsecret1') $$,
  'invalid_input', 'so is an IP address');
select test.expect_error($$ select public.push_subscribe('web', 'https://fcm.googleapis.com.attacker.example/x', repeat('k', 87), 'authsecret1') $$,
  'invalid_input', 'or a look-alike host');
select test.expect_error($$ select public.push_subscribe('web', 'https://fcm.googleapis.com@attacker.example/x', repeat('k', 87), 'authsecret1') $$,
  'invalid_input', 'or a user name in front of another host');
select test.expect_error($$ select public.push_subscribe('web', 'https://fcm.googleapis.com:8443/x', repeat('k', 87), 'authsecret1') $$,
  'invalid_input', 'or another port');
select test.ok(public.push_subscribe('web', 'https://fcm.googleapis.com/fcm/send/abc:def', repeat('k', 87), 'authsecret1') is not null, 'Chrome (FCM) is fine');
select test.ok(public.push_subscribe('web', 'https://updates.push.services.mozilla.com/wpush/v2/gAAAA', repeat('k', 87), 'authsecret1') is not null, 'Firefox is fine');
select test.ok(public.push_subscribe('web', 'https://web.push.apple.com/QGuQyavXutnMH', repeat('k', 87), 'authsecret1') is not null, 'Safari is fine');
select test.ok(public.push_subscribe('web', 'https://wns2-par02p.notify.windows.com/w/?token=BQYAAA', repeat('k', 87), 'authsecret1') is not null, 'Edge (WNS) is fine');
select test.ok(public.push_subscribe('apns', 'a1b2c3d4e5f6', null, null) is not null, 'phone device tokens are unchanged');
reset role;
select test.expect_error($$ insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth)
                            values ('0f000000-0000-0000-0000-000000000011', 'web', 'https://attacker.example/x', repeat('k', 87), 'authsecret1') $$,
  '23514', 'the table refuses other hosts too, whoever writes');

\echo '--- the subject access export includes live household data (0011)'
set role authenticated;
select test.as_user(:'ADM');
create temporary table sar as select public.admin_export_user(:'A', 'SAR-SEC-001') as j;
reset role;
select test.ok((select jsonb_array_length(j -> 'live_households' -> 'push_devices') = 5 from sar), 'an admin''s export lists the person''s push devices');
select test.ok((select (j -> 'live_households') ? 'live_actions' and (j -> 'live_households') ? 'push_prefs' from sar), 'and their live trial actions and reminder choices');
select test.ok((select position('fcm.googleapis.com' in j::text) = 0 from sar), 'but not the push addresses themselves');
select test.ok((select (j ? 'emails') and (j ? 'insurance') and (j ? 'ai_answer_reports') from sar), 'everything 0010 exported is still there');
set role authenticated;
select test.as_user(:'MOD');
select test.expect_error(format('select public.admin_export_user(%L, %L)', :'A', 'SAR'), 'not_admin', 'moderators still cannot export');
reset role;

\echo '--- the waitlist cannot be used to send emails in bulk'
set role anon;
insert into public.waitlist (email, marketing_consent, consent_wording) values ('victim@example.org', false, 'w');
insert into public.waitlist (email, marketing_consent, consent_wording) values ('Victim@Example.org', false, 'w');
insert into public.waitlist (email, marketing_consent, consent_wording) values ('victim@example.org', false, 'w');
insert into public.waitlist (email, marketing_consent, consent_wording) values ('victim@example.org', false, 'w');
insert into public.waitlist (email, marketing_consent, consent_wording) values ('victim@example.org', false, 'w');
reset role;
select test.ok((select count(*) from public.waitlist where lower(email) = 'victim@example.org') = 3,
  'the same address is saved at most 3 times a day through the public key (more are dropped quietly, so it tells nobody anything)');
set role anon;
insert into public.waitlist (email, marketing_consent, consent_wording)
  select 'person' || g || '@example.org', false, 'w' from generate_series(1, 297) g;
select test.expect_error($$ insert into public.waitlist (email, marketing_consent, consent_wording) values ('one-too-many@example.org', false, 'w') $$,
  'too_many_requests', 'after 300 sign-ups in an hour through the public key, the next is refused');
reset role;
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ insert into public.waitlist (email, marketing_consent, consent_wording) values ('alice@example.org', false, 'w') $$,
  'too_many_requests', 'signed-in people go through the same limit');
reset role;
set role service_role;
insert into public.waitlist (email, marketing_consent, consent_wording) values ('checked@example.org', false, 'w');
reset role;
select test.ok(exists (select 1 from public.waitlist where email = 'checked@example.org'),
  'the email Worker (service role, after its Turnstile check) is not limited');
select test.ok((select count(*) from public.scheduled_sends where template = 'waitlist_confirm')
               = (select count(distinct lower(email)) from public.waitlist), 'still one confirmation a day per address');

\echo '--- household invites cannot be sent to the same address over and over'
set role authenticated;
select test.as_user(:'A');
select test.put('hid', public.create_household('Alice''s', 'Alice')::text);
insert into public.household_invites (household_id) select test.get('hid')::uuid from generate_series(1, 5);
select test.ok(public.queue_email('household_invite', (select code from public.household_invites order by code offset 0 limit 1), 'friend@example.org'), 'an invite to a friend');
select test.ok(public.queue_email('household_invite', (select code from public.household_invites order by code offset 0 limit 1), 'friend@example.org'), 'asking again for the same invite is fine (one email)');
select test.ok(public.queue_email('household_invite', (select code from public.household_invites order by code offset 1 limit 1), 'Friend@Example.org'), 'a second invite to the same address');
select test.ok(public.queue_email('household_invite', (select code from public.household_invites order by code offset 2 limit 1), 'friend@example.org'), 'and a third');
select test.expect_error(format('select public.queue_email(%L, %L, %L)', 'household_invite',
                                (select code from public.household_invites order by code offset 3 limit 1), 'friend@example.org'),
  'too_many_invites', 'a fourth new invite to the same address within a week is refused');
select test.ok(public.queue_email('household_invite', (select code from public.household_invites order by code offset 3 limit 1), 'other@example.org'), 'other addresses still work');
reset role;
select test.ok((select count(*) from public.scheduled_sends where template = 'household_invite') = 4, 'four invite emails queued in all');

\echo 'All security checks passed.'
