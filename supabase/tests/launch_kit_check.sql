-- Checks 0042_launch_kit.sql on a local PostgreSQL: row-level security and grants (nobody reads the queue or the
-- settings through the API; the public key may only join, confirm, ask its own status and the rounded public count),
-- joining (the form's checks, the invite code, no self-referral, campaign tags only with a consent, the quiet drop that
-- still answers), confirming (a new key for that phone, the last 3 keys work), the place (confirmed only, each address
-- once, the referral bonus and cap, unconfirmed friends never count, no place or total under 5), the public count,
-- the admin Launch tab (admins only, parts under 5 hidden, codes not addresses, the audit log, settings with a reason),
-- the hourly limit from the settings, Download my data and deleting. Run with supabase/tests/run.sh. Every check raises
-- an error when it fails, so the script stops at the first.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\set ADM '0e000000-0000-0000-0000-0000000000f1'
\set U   '0f000000-0000-0000-0000-0000000000f1'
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
-- A join as the form sends it.
create function test.form(email text, extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object('email', email, 'first_name', 'Sam', 'nation', 'sco', 'plans_when', '1_3_months', 'marketing_consent', false,
    'consent_wording', 'Yes, send me occasional emails with news, tips and offers from Trial Run. I can unsubscribe at any time.') || extra $$;
-- Confirm a waitlist row as the email's link would (the token is set here, as the email Worker's claim does).
create function test.token_for(addr text) returns text language plpgsql as $$
declare tok text := 'tok' || md5(addr || random()::text) || 'abcdefghij';
begin
  update public.waitlist w set confirm_token_hash = encode(extensions.digest(tok, 'sha256'), 'hex'), confirm_expires_at = now() + interval '7 days'
    where w.id = (select x.id from public.waitlist x where lower(x.email) = lower(addr) order by x.created_at desc limit 1);
  return tok;
end $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@trialrun.example'), (:'U', 'una@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder');

\echo '--- the catalogue: row-level security and grants'
select test.ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.waitlist_queue'::regclass, 'public.launch_settings'::regclass)),
  'row-level security is on for both tables');
select test.ok(not has_table_privilege('anon', 'public.waitlist_queue', 'select,insert,update,delete')
  and not has_table_privilege('authenticated', 'public.waitlist_queue', 'select,insert,update,delete')
  and not has_table_privilege('anon', 'public.launch_settings', 'select,insert,update,delete')
  and not has_table_privilege('authenticated', 'public.launch_settings', 'select,insert,update,delete'), 'nobody reads or writes them through the API');
select test.ok(has_function_privilege('anon', 'public.launch_join(jsonb)', 'execute') and has_function_privilege('anon', 'public.launch_confirm(text)', 'execute')
  and has_function_privilege('anon', 'public.launch_status(text)', 'execute') and has_function_privilege('anon', 'public.launch_public_count()', 'execute'),
  'the public key may join, confirm, ask its status and the public count');
select test.ok(not has_function_privilege('anon', 'public.launch_queue()', 'execute') and not has_function_privilege('authenticated', 'public.launch_queue()', 'execute')
  and not has_function_privilege('anon', 'public.admin_launch_overview()', 'execute') and not has_function_privilege('anon', 'public.launch_new_key()', 'execute')
  and not has_function_privilege('anon', 'public.waitlist_queue_after_insert()', 'execute') and not has_function_privilege('authenticated', 'public.user_data_export_before_launch(uuid)', 'execute'),
  'but not the whole queue, the admin tab, the key maker, the trigger or the export');
select test.ok((select count(*) from public.analytics_catalogue where event in ('campaign_arrived', 'launch_invite_shared')) = 2,
  'the two usage statistics events are in the catalogue');
select test.ok((select referral_bonus = 5 and referral_cap = 10 and anon_hourly_limit = 300 and placeholder from public.launch_settings), 'the settings start as the placeholder');

set role anon;
select test.as_user('');
select test.expect_error($$ select * from public.waitlist_queue $$, '42501', 'the public key cannot read the queue');
select test.expect_error($$ select * from public.launch_settings $$, '42501', 'or the settings');
select test.expect_error($$ select * from public.launch_queue() $$, '42501', 'or call the queue');
select test.expect_error($$ select public.admin_launch_overview() $$, '42501', 'or the admin tab');

\echo '--- joining'
select test.expect_error($$ select public.launch_join(test.form('not-an-email')) $$, 'invalid_email', 'a bad address is refused');
select test.expect_error($$ select public.launch_join(test.form('a@example.test', '{"first_name": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"}')) $$, 'invalid_input', 'so is an over-long name');
select test.expect_error($$ select public.launch_join(test.form('a@example.test', '{"marketing_consent": "yes"}')) $$, 'invalid_input', 'and a consent that is not true or false');
select test.expect_error($$ select public.launch_join('[]'::jsonb) $$, 'invalid_input', 'and anything but an object');
select test.put('amy', public.launch_join(test.form('Amy@Example.test', '{"campaign": {"source": "TikTok", "campaign": "launch week!"}}')));
select test.ok(test.get('amy')->>'code' ~ '^[A-HJ-NP-Z2-9]{10}$' and test.get('amy')->>'key' ~ '^[A-Za-z0-9_-]{43}$', 'joining returns an opaque code and a status key');
reset role;
select test.ok((select q.utm_source is null and q.campaign_consent is null and q.referred_by is null and cardinality(q.key_hashes) = 1
  from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id where w.email = 'amy@example.test'),
  'without a consent the campaign tags are thrown away; only the key''s hash is kept');
select test.ok(not exists (select 1 from public.waitlist_queue q where q.key_hashes @> array[test.get('amy')->>'key']), 'the key itself is never stored');
select test.ok((select q.code from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id where w.email = 'amy@example.test') = test.get('amy')->>'code',
  'the code is the row''s');
set role anon;
select test.put('ben', public.launch_join(test.form('ben@example.test', jsonb_build_object('invite', lower(test.get('amy')->>'code'),
  'campaign_consent', 'form', 'campaign', jsonb_build_object('source', 'TikTok', 'medium', 'Social Video', 'campaign', 'launch week!', 'content', '<b>x</b>')))));
select test.put('amy2', public.launch_join(test.form('AMY@example.test', jsonb_build_object('invite', test.get('amy')->>'code'))));
reset role;
-- Amy's first row came first (each check runs as one transaction, so both rows would share one now())
update public.waitlist set created_at = created_at - interval '1 millisecond'
  where id = (select q.waitlist_id from public.waitlist_queue q where q.code = test.get('amy')->>'code');
select test.ok((select q.utm_source = 'tiktok' and q.utm_medium = 'social_video' and q.utm_campaign = 'launch_week_' and q.utm_content = 'b_x_b_'
  and q.campaign_consent = 'form' from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id where w.email = 'ben@example.test'),
  'with a consent the tags are kept, cleaned to short codes');
select test.ok((select q.referred_by = (select id from public.waitlist where email = 'amy@example.test' order by created_at limit 1)
  from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id where w.email = 'ben@example.test'), 'an invite code links the friend');
select test.ok((select q.referred_by is null from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id
  where lower(w.email) = 'amy@example.test' order by w.created_at desc limit 1), 'your own link never counts (same address)');
select test.expect_error($$ insert into public.waitlist_queue (waitlist_id, code, utm_source) select id, 'ABCDEFGH22', 'x' from public.waitlist limit 1 $$,
  '23514', 'the table itself refuses campaign tags without a consent');

\echo '--- the quiet drop and the hourly limit'
set role anon;
select public.launch_join(test.form('cat@example.test'));
select public.launch_join(test.form('cat@example.test'));
select public.launch_join(test.form('cat@example.test'));
select test.put('cat4', public.launch_join(test.form('cat@example.test')));
reset role;
select test.ok(test.get('cat4')->>'code' ~ '^[A-HJ-NP-Z2-9]{10}$' and (select count(*) from public.waitlist where email = 'cat@example.test') = 3
  and not exists (select 1 from public.waitlist_queue where code = test.get('cat4')->>'code'),
  'a fourth sign-up of the same address in a day is dropped, but the answer looks the same');
update public.launch_settings set anon_hourly_limit = 50;
insert into public.waitlist (email, marketing_consent, consent_wording) select 'bulk' || i || '@example.test', false, :'WORDING' from generate_series(1, 45) i;
set role anon;
select test.expect_error($$ select public.launch_join(test.form('dee@example.test')) $$, 'too_many_requests', 'the hourly limit comes from the settings');
reset role;
update public.launch_settings set anon_hourly_limit = 300;
set role anon;
select test.ok((select public.launch_join(test.form('dee@example.test')) ? 'code'), 'and raising it lets sign-ups through again');
reset role;
select test.ok((select count(*) from public.waitlist w where not exists (select 1 from public.waitlist_queue q where q.waitlist_id = w.id)) = 0,
  'every waitlist row has a queue row, however it was added');
delete from public.waitlist where email like 'bulk%';

\echo '--- confirming and the status'
set role anon;
select test.ok((select public.launch_status(test.get('amy')->>'key')->>'state') = 'pending', 'before confirming: pending');
select test.ok((select public.launch_status('nobody-has-this-key-0123456789012345678901234')) - 'placeholder' - 'bonus' - 'cap' = '{"state": "pending"}'::jsonb,
  'an unknown key looks the same as an unconfirmed one');
select test.ok((select public.launch_status('<script>')->>'state') = 'pending', 'and so does a malformed one');
select test.ok((select public.launch_confirm('far-too-short')->>'ok') = 'false', 'a bad confirmation token confirms nothing');
reset role;
select test.put('amytok', to_jsonb(test.token_for('amy@example.test')));
set role anon;
select test.put('amyc', public.launch_confirm(test.get('amytok')#>>'{}'));
select test.ok((test.get('amyc')->>'ok')::boolean and test.get('amyc')->>'code' = test.get('amy2')->>'code', 'confirming says ok, with that sign-up''s code');
reset role;
select test.ok(exists (select 1 from public.waitlist where lower(email) = 'amy@example.test' and confirmed_at is not null), 'the row is confirmed (confirm_waitlist)');
set role anon;
select test.ok((select public.launch_status(test.get('amyc')->>'key')->>'state') = 'confirmed', 'the confirming phone''s key works');
select public.launch_confirm(test.get('amytok')#>>'{}');
select public.launch_confirm(test.get('amytok')#>>'{}');
select public.launch_confirm(test.get('amytok')#>>'{}');
reset role;
select test.ok((select max(cardinality(q.key_hashes)) from public.waitlist_queue q) = 3, 'at most 3 keys are kept');
set role anon;
select test.ok((select public.launch_status(test.get('amyc')->>'key')->>'state') = 'pending', 'so an old key stops working');
select test.put('amyc', public.launch_confirm(test.get('amytok')#>>'{}'));
select test.ok((select s->'position' = 'null'::jsonb and s->'total' = 'null'::jsonb and (s->>'referrals')::int = 0
  from public.launch_status(test.get('amyc')->>'key') s), 'with fewer than 5 confirmed, no place and no total are shown');
select test.ok(public.launch_public_count() is null, 'and the public count is not shown');
reset role;

\echo '--- the place: confirmed only, each address once, the referral bonus and cap'
-- Amy (confirmed, above). Then 7 more people join and confirm in order: p1 .. p7. Then three friends join through p7's
-- link: f1 and f2 confirm, f3 does not; f2 also joins a second time through the link (counted once).
insert into public.waitlist (email, marketing_consent, consent_wording, created_at, confirmed_at)
  select 'p' || i || '@example.test', false, :'WORDING', now() + (i || ' seconds')::interval, now() + (i || ' seconds')::interval from generate_series(1, 7) i;
update public.waitlist set created_at = now() - interval '1 hour' where email = 'amy@example.test';
update public.waitlist set confirmed_at = now() + interval '8 seconds', created_at = now() + interval '8 seconds' where email = 'ben@example.test';   -- Ben, invited by Amy, confirms
select test.put('p7code', to_jsonb((select q.code from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id where w.email = 'p7@example.test')));
set role anon;
select public.launch_join(test.form('f1@example.test', jsonb_build_object('invite', test.get('p7code')#>>'{}')));
select public.launch_join(test.form('f2@example.test', jsonb_build_object('invite', test.get('p7code')#>>'{}')));
select public.launch_join(test.form('f2@example.test', jsonb_build_object('invite', test.get('p7code')#>>'{}')));
select public.launch_join(test.form('f3@example.test', jsonb_build_object('invite', test.get('p7code')#>>'{}')));
reset role;
update public.waitlist set confirmed_at = now() + interval '1 minute', created_at = now() + interval '1 minute' where email = 'f1@example.test';
update public.waitlist set confirmed_at = now() + interval '2 minutes', created_at = now() + interval '2 minutes' where email = 'f2@example.test';
select test.ok((select referrals from public.launch_queue() where email_key = 'p7@example.test') = 2, 'p7: two confirmed friends (f2 counted once, f3 not confirmed)');
select test.ok((select count(*) from public.launch_queue() where email_key = 'f2@example.test') = 1, 'each address is in the queue once');
select test.ok(not exists (select 1 from public.launch_queue() where email_key in ('f3@example.test', 'cat@example.test', 'dee@example.test')), 'unconfirmed people are not in it');
-- Join order: amy 1, p1..p7 2..8, ben 9, f1 10, f2 11. Scores: amy 1-5 = -4 (Ben), p7 8-10 = -2.
select test.ok((select string_agg(email_key, ',' order by place) from public.launch_queue()) =
  'amy@example.test,p7@example.test,p1@example.test,p2@example.test,p3@example.test,p4@example.test,p5@example.test,p6@example.test,ben@example.test,f1@example.test,f2@example.test',
  'confirmed referrals move people up 5 places each');
select test.ok((select string_agg(place::text, ',' order by place) from public.launch_queue()) = '1,2,3,4,5,6,7,8,9,10,11', 'places run 1 to 11 with no gaps');
update public.launch_settings set referral_cap = 1;
select test.ok((select place from public.launch_queue() where email_key = 'p7@example.test') = 4, 'with the cap at 1, p7 moves up 5 places only (8 - 5 = 3, after p1 and p2)');
update public.launch_settings set referral_cap = 10;
set role anon;
select test.ok((select (s->>'position')::int = 1 and (s->>'total')::int = 11 and (s->>'referrals')::int = 1 and (s->>'bonus')::int = 5 and (s->>'placeholder')::boolean
  from public.launch_status(test.get('amyc')->>'key') s), 'Amy''s status: place 1 of 11, one friend, the rule (not final)');
select test.ok(public.launch_public_count() = 10, 'the public count is rounded down to a multiple of 5');
reset role;

\echo '--- the admin Launch tab'
set role authenticated;
select test.as_user(:'U');
select test.expect_error($$ select public.admin_launch_overview() $$, 'not_admin', 'someone signed in who is not an admin is refused');
select test.expect_error($$ select public.admin_launch_settings(3, 5, 300, 'try') $$, 'not_admin', 'and cannot change the settings');
select test.expect_error($$ select * from public.waitlist_queue $$, '42501', 'or read the queue');
select test.as_user(:'ADM');
select test.put('ov', public.admin_launch_overview());
reset role;
select test.ok((test.get('ov')->>'confirmed')::int = 11 and (test.get('ov')->>'referred')::int = 3, 'the totals: 11 confirmed, 3 through an invite');
select test.ok(test.get('ov')->'tagged' = 'null'::jsonb, 'one consented tag is fewer than 5, so the tagged count is hidden');
select test.ok((select bool_and(x->'people' = 'null'::jsonb) from jsonb_array_elements(test.get('ov')->'sources') x)
  and (select bool_and(x->'people' = 'null'::jsonb) from jsonb_array_elements(test.get('ov')->'campaigns') x), 'and so is every source and campaign');
-- (the invite codes are left out of the search: a random code can hold the letters AMY)
select test.ok(regexp_replace(test.get('ov')::text, '"code": "[A-HJ-NP-Z2-9]{10}"', '', 'g') !~* '@example|amy|p7@'
  and test.get('ov')::text ~ '"code": "[A-HJ-NP-Z2-9]{10}"' and (test.get('ov')->'leaderboard'->0->>'code') ~ '^[A-HJ-NP-Z2-9]{10}$'
  and (test.get('ov')->'leaderboard'->0->>'referrals')::int = 2, 'the leaderboard shows codes only, never addresses');
select test.ok(jsonb_array_length(test.get('ov')->'daily') = 30, 'joins and confirmations for 30 days');
select test.ok(exists (select 1 from public.admin_audit where action = 'launch_viewed'), 'viewing is in the audit log');
-- Five more consented TikTok sign-ups: the source can be shown, the smaller campaign still cannot be worked out.
insert into public.waitlist (email, marketing_consent, consent_wording, created_at, confirmed_at)
  select 't' || i || '@example.test', false, :'WORDING', now() + interval '3 minutes', now() + interval '3 minutes' from generate_series(1, 5) i;
update public.waitlist_queue q set utm_source = 'tiktok', utm_campaign = 'launch_week_', campaign_consent = 'analytics'
  from public.waitlist w where w.id = q.waitlist_id and w.email in ('t1@example.test', 't2@example.test', 't3@example.test', 't4@example.test');
update public.waitlist_queue q set utm_source = 'tiktok', utm_campaign = 'other', campaign_consent = 'analytics'
  from public.waitlist w where w.id = q.waitlist_id and w.email = 't5@example.test';
set role authenticated;
select test.as_user(:'ADM');
select test.put('ov', public.admin_launch_overview());
reset role;
select test.ok((test.get('ov')->>'tagged')::int = 6 and (test.get('ov')->'sources'->0->>'people')::int = 6, 'six tagged: the source shows 6');
select test.ok((select bool_and(x->'people' = 'null'::jsonb) from jsonb_array_elements(test.get('ov')->'campaigns') x),
  'campaigns of 5 and 1: the 1 is hidden, and the 5 too, so it cannot be worked out from the total');
set role authenticated;
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_launch_settings(3, 5, 300, '') $$, 'reason_required', 'changing the settings needs a reason');
select test.expect_error($$ select public.admin_launch_settings(-1, 5, 300, 'Owner decided') $$, 'invalid_input', 'and sensible numbers');
select test.expect_error($$ select public.admin_launch_settings(3, 5, 10, 'Owner decided') $$, 'invalid_input', 'the hourly limit is at least 50');
select test.ok((select (public.admin_launch_settings(3, 4, 2000, 'Owner decided the rule')->>'placeholder')::boolean = false), 'saving takes the placeholder off');
reset role;
select test.ok((select referral_bonus = 3 and referral_cap = 4 and anon_hourly_limit = 2000 and updated_by = :'ADM' from public.launch_settings), 'the new rule is saved');
select test.ok(exists (select 1 from public.admin_audit where action = 'launch_settings' and reason = 'Owner decided the rule' and detail->'before'->>'bonus' = '5'),
  'with the reason and the old values in the audit log');

\echo '--- Download my data and deleting'
insert into public.waitlist (email, marketing_consent, consent_wording) values ('una@example.test', false, :'WORDING');
update public.waitlist_queue q set utm_source = 'newsletter', campaign_consent = 'analytics' from public.waitlist w where w.id = q.waitlist_id and w.email = 'una@example.test';
select test.ok((select jsonb_array_length(public.user_data_export(:'U')->'waitlist_queue') = 1
  and public.user_data_export(:'U')->'waitlist_queue'->0->>'utm_source' = 'newsletter'
  and public.user_data_export(:'U') ? 'waitlist'), 'Download my data has the queue row (and still the waitlist)');
delete from public.waitlist where email = 'una@example.test';
select test.ok((select count(*) from public.waitlist_queue) = (select count(*) from public.waitlist)
  and not exists (select 1 from public.waitlist_queue q where q.utm_source = 'newsletter'), 'deleting a waitlist row deletes its queue row');
select test.ok((select count(*) from public.waitlist_queue q where q.referred_by is not null) = 5, 'the friends'' rows keep pointing at their friend');
delete from public.waitlist where email = 'p7@example.test';
select test.ok((select count(*) from public.waitlist_queue q where q.referred_by is not null) = 1, 'and lose the link (not the row) when the friend leaves');
select test.ok((select count(*) from public.waitlist where email like 'f_@example.test') = 4, 'their own sign-ups stay');

