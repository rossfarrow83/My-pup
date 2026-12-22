-- Download my data and delete my data (0021_privacy.sql), on a local PostgreSQL.
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, every migration and word-filter.sql, then this file).
-- Every check raises an error when it fails, so the script stops at the first problem.
--
-- Zelda has data in every table that can hold a person's data. Yusuf shares her household, Xena runs a meet-up and a
-- rescue with her and reported her once. Then:
--   1. every link to an account in the database (each foreign key to auth.users) is listed below with the export section
--      that covers it, so a new table that holds people's data fails here until it is added to the export;
--   2. export_my_data() gives Zelda every section, each with her rows, and nothing about anyone else (not who reported
--      her, not other people's emails, ids or names, no push addresses, invite codes or code hashes);
--   3. the admin export still has everything it had (including reports about her) plus the new sections;
--   4. delete_my_account() leaves no row linked to her account, her name and email nowhere in the database, and her
--      email's hash only in the three "never again" records; the records kept on purpose (her concerns and AI answer
--      reports, a shared trial's copy, sales and reward records, consents to an insurer, a report about her) stay
--      without her; her household with Yusuf passes to him under the default name, her own household goes; a tombstone
--      records the deletion; Yusuf's and Xena's data are untouched;
--   5. an admin deletion goes the same way and is recorded as such.

\set ON_ERROR_STOP 1
\set QUIET 1
\set Z   '3a000000-0000-4000-8000-00000000000a'
\set Y   '3a000000-0000-4000-8000-00000000000b'
\set X   '3a000000-0000-4000-8000-00000000000c'
\set W   '3a000000-0000-4000-8000-00000000000d'
\set ADM '3a000000-0000-4000-8000-0000000000ad'
\set H1  '3b000000-0000-4000-8000-000000000001'
\set H2  '3b000000-0000-4000-8000-000000000002'
\set H3  '3b000000-0000-4000-8000-000000000003'
\set O1  '3c000000-0000-4000-8000-000000000001'
\set O2  '3c000000-0000-4000-8000-000000000002'
\set T1  '3d000000-0000-4000-8000-000000000001'

create schema test;
grant usage on schema test to anon, authenticated, service_role;
create function test.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
create function test.none(what text, items text[], label text) returns void language plpgsql as $$
begin
  if coalesce(cardinality(items), 0) > 0 then raise exception 'FAIL % : % %', label, what, array_to_string(items, ', '); end if;
  raise notice 'ok   %', label;
end $$;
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
create function test.as_user(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false) $$;
-- The tables (public and auth.users) with a row whose text contains needle, case ignored.
create function test.tables_with(needle text) returns text[] language plpgsql as $$
declare r record; n bigint; out text[] := '{}';
begin
  for r in select c.oid::regclass::text as t from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where c.relkind in ('r', 'p') and (s.nspname = 'public' or (s.nspname = 'auth' and c.relname = 'users')) order by 1 loop
    execute format('select count(*) from %s x where x::text ilike $1', r.t) into n using '%' || needle || '%';
    if n > 0 then out := out || r.t; end if;
  end loop;
  return out;
end $$;
-- Every column with a foreign key to auth.users that still holds uid.
create function test.links_to(uid uuid) returns text[] language plpgsql as $$
declare r record; n bigint; out text[] := '{}';
begin
  for r in select c.conrelid::regclass::text as t, a.attname::text as col from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
           where c.contype = 'f' and c.confrelid = 'auth.users'::regclass order by 1, 2 loop
    execute format('select count(*) from %s where %I = $1', r.t, r.col) into n using uid;
    if n > 0 then out := out || (r.t || '.' || r.col); end if;
  end loop;
  return out;
end $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- People and their data
-- ---------------------------------------------------------------------------------------------------
insert into auth.users (id, email) values (:'Z', 'Zelda.Quartermaine@example.org'), (:'Y', 'yusuf@example.org'), (:'X', 'xena@example.org'),
  (:'W', 'wanda@example.org'), (:'ADM', 'ada@trialrun.example');
insert into public.profiles (id, first_name, nation, adult_confirmed) values
  (:'Z', 'Zelda Quartermaine', 'sco', true), (:'Y', 'Yusuf', 'sco', true), (:'X', 'Xena', 'eng', true), (:'W', 'Wanda', 'eng', true);
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Founder');

-- households: one shared with Yusuf (she owns it), one of her own, and Xena's, which she joined
insert into public.households (id, name, created_by) values (:'H1', 'Quartermaine house', :'Z'), (:'H2', 'Quartermaine flat', :'Z'), (:'H3', 'Xena home', :'X');
insert into public.household_members (household_id, user_id, role, display_name, joined_at) values
  (:'H1', :'Z', 'owner', 'Zelda Quartermaine', now() - interval '10 days'), (:'H1', :'Y', 'member', 'Yusuf Member', now() - interval '5 days'),
  (:'H2', :'Z', 'owner', 'Zelda Quartermaine', now() - interval '9 days'),
  (:'H3', :'X', 'owner', 'Xena', now() - interval '8 days'), (:'H3', :'Z', 'member', 'Zelda Quartermaine', now() - interval '7 days');
insert into public.household_invites (code, household_id, created_by) values ('ZINVITE222', :'H1', :'Z');
insert into public.household_invites (code, household_id, created_by, used_by, used_at) values ('XINVITE222', :'H3', :'X', :'Z', now() - interval '7 days');

insert into public.consents (user_id, kind, granted, wording) values (:'Z', 'marketing', true, 'Email me news'), (:'Z', 'ai_helper', true, 'Use the AI helper');
insert into public.progress (user_id, state, client_version) values
  (:'Z', '{"v": 1, "name": "Zelda Quartermaine", "house": {"people": ["Zelda Quartermaine", "Yusuf"]}, "pup": {"name": "Quibble"}, "local": {"area": "EH6"}}', 1);
insert into public.certificates (code, user_id, first_name, nation) values ('ZCERT2345678', :'Z', 'Zelda Quartermaine', 'sco');
insert into public.test_attempts (user_id, bank, nation, question_ids, expires_at) values (:'Z', 'dog', 'sco', '{q1,q2}', now() + interval '1 hour');
insert into public.waitlist (email, first_name, marketing_consent, consent_wording) values ('zelda.quartermaine@example.org', 'Zelda Quartermaine', true, 'Email me');

-- meet-ups: she organises one that Xena joins, and joins one of Xena's
insert into public.meetups (id, organiser_id, title, format, starts_at, venue, area, max_people, conduct_version) values
  ('3e000000-0000-4000-8000-000000000001', :'Z', 'Puppy walk', 'walk', now() + interval '2 days', 'Leith Links', 'Leith', 6, 'v1'),
  ('3e000000-0000-4000-8000-000000000002', :'X', 'Before the puppy', 'before', now() + interval '3 days', 'Leith Library', 'Leith', 6, 'v1');
insert into public.meetup_attendees (meetup_id, user_id, first_name) values
  ('3e000000-0000-4000-8000-000000000001', :'Z', 'Zelda Quartermaine'), ('3e000000-0000-4000-8000-000000000001', :'X', 'Xena'),
  ('3e000000-0000-4000-8000-000000000002', :'X', 'Xena'), ('3e000000-0000-4000-8000-000000000002', :'Z', 'Zelda Quartermaine');
insert into public.reports (reporter_id, reported_user_id, reason, note, kind) values
  (:'Z', :'X', 'spam', 'Quartermaine saw adverts', 'person'), (:'X', :'Z', 'harassment', 'Xena note about her', 'person');
insert into public.blocks (blocker_id, blocked_id) values (:'Z', :'X'), (:'X', :'Z');
insert into public.concern_reports (reporter_id, category, details, contact_email) values
  (:'Z', 'animal_welfare', 'ZQKEPT a dog left in a hot car', 'zelda.quartermaine@example.org'),
  (null, 'other', 'ZQKEPT sent before signing in', 'Zelda.Quartermaine@Example.org');
insert into public.community_sanctions (user_id, kind, reason, created_by) values (:'Z', 'warning', 'Late to cancel twice', :'ADM');
insert into public.ai_answer_reports (reporter_id, reason, note, question, answer) values (:'Z', 'wrong', 'ZQKEPT note', 'ZQKEPT can a puppy eat grapes?', 'No.');
insert into public.entitlements (user_id, pass, source, source_ref, market) values (:'Z', 'learner', 'stripe', 'cs_test_zelda', 'GB');

-- partners: she owns a rescue with Xena as staff, belongs to a breeder's group, and accepted its invitation
insert into public.partner_orgs (id, name, type, area, created_by) values (:'O1', 'Leith Rescue', 'rescue', 'Leith', :'Z'), (:'O2', 'Portobello Breeders', 'breeder', 'Portobello', :'X');
insert into public.partner_members (org_id, user_id, role, display_name, joined_at) values
  (:'O1', :'Z', 'owner', 'Zelda Quartermaine', now() - interval '10 days'), (:'O1', :'X', 'staff', 'Xena', now() - interval '5 days'),
  (:'O2', :'X', 'owner', 'Xena', now() - interval '10 days');
insert into public.partner_staff_invites (code, org_id, created_by) values ('ZSTAFF2222', :'O1', :'Z');
insert into public.partner_invites (code, org_id, reference, email, email_consent_at, created_by, accepted_by, accepted_at) values
  ('ZPINVITE22', :'O2', 'Litter 4 pup 2', 'zelda.quartermaine@example.org', now(), :'X', :'Z', now()),
  ('ZPINVITE33', :'O2', 'Litter 5 pup 1', 'ZELDA.QUARTERMAINE@example.org', now(), :'X', null, null);
insert into public.cohort_memberships (org_id, user_id, invite_code, sharing, sharing_since, stops_done) values (:'O2', :'Z', 'ZPINVITE22', true, now(), 3);
insert into public.partner_consents (user_id, org_id, org_name, granted, wording, wording_version) values (:'Z', :'O2', 'Portobello Breeders', true, 'Share my progress', 'p1');

-- emails (the marketing consent above already made her preferences)
insert into public.scheduled_sends (template, user_id, dedupe_key) values ('welcome', :'Z', 'welcome:zelda');
insert into public.scheduled_sends (template, to_email, created_by, ref, dedupe_key) values ('household_invite', 'friend@example.org', :'Z', 'ZINVITE222', 'invite:zelda');
insert into public.email_events (email_hash, template, event) values (public.email_hash('zelda.quartermaine@example.org'), 'welcome', 'delivered');
insert into public.email_suppression (email_hash, reason) values (public.email_hash('zelda.quartermaine@example.org'), 'complaint');

-- the insurer hand-off
insert into public.partners_insurers (id, name) values ('petco', 'PetCo Insurance');
insert into public.insurer_consents (id, insurer_id, user_id, email_hash, granted, wording, version, fields) values
  ('3f000000-0000-4000-8000-000000000001', 'petco', :'Z', public.email_hash('zelda.quartermaine@example.org'), true, 'Share my details with PetCo', 'i1', '{first_name,email}');
insert into public.insurer_leads (insurer_id, user_id, consent_id, request_id, first_name, email, withdraw_token_hash) values
  ('petco', :'Z', '3f000000-0000-4000-8000-000000000001', 'req-zelda-0001', 'Zelda Quartermaine', 'zelda.quartermaine@example.org', repeat('a', 64));

-- a shared live trial in the household with Yusuf
insert into public.live_trials (id, household_id, started_by, config, members, cover, snapshot, starts_at, ends_at) values
  (:'T1', :'H1', :'Z', '{"days": 3}', array[:'Z', :'Y']::uuid[], jsonb_build_object('night', :'Z'), '{"people": ["ZQSHARED Zelda", "Yusuf"]}', now() - interval '1 hour', now() + interval '2 days');
insert into public.live_moments (trial_id, moment_id, kind, grp, at, win_min, status, done_by, done_at) values
  (:'T1', '2026-12-11-meal1', 'meal', 'morning', now(), 15, 'done', :'Z', now());
insert into public.live_actions (trial_id, seq, household_id, actor, client_id, client_action_id, kind, moment_id, occurred_at) values
  (:'T1', 1, :'H1', :'Z', 'clientZ1', 'actionZ1', 'moment', '2026-12-11-meal1', now());
insert into public.live_swaps (trial_id, household_id, grp, from_user, to_user) values (:'T1', :'H1', 'night', :'Z', :'Y');
insert into public.push_subscriptions (user_id, platform, endpoint) values (:'Z', 'fcm', 'zelda-device-token-123');
insert into public.push_prefs (user_id, quiet_from, quiet_to) values (:'Z', 22, 7);
insert into public.live_pings (trial_id, moment_id, user_id, stage) values (:'T1', '2026-12-11-meal1', :'Z', 'duty');

-- the pilot
insert into public.pilot_cohorts (id, label) values ('3f100000-0000-4000-8000-000000000001', 'Leith pilot');
insert into public.pilot_codes (code, cohort_id) values ('PILOTCODE1', '3f100000-0000-4000-8000-000000000001');
insert into public.pilot_members (user_id, cohort_id, code) values (:'Z', '3f100000-0000-4000-8000-000000000001', 'PILOTCODE1');
insert into public.pilot_code_tries (user_id) values (:'Z');
insert into public.pilot_feedback (user_id, client_id, cohort_id, what, rating) values (:'Z', gen_random_uuid(), '3f100000-0000-4000-8000-000000000001', 'Quartermaine likes the puppy', 5);
insert into public.pilot_survey_responses (user_id, survey, answers, free_text) values (:'Z', 'entry', '{"S1":"puppy"}', '{"S5":"Quartermaine worries about nights"}');   -- 0043

-- Kickstarter: a reward she redeemed, a try, and a vote
insert into public.backers (id, batch, backer_ref, tier, email, code_hash, code_hint, credit_name, credit_status, redeemed_by, redeemed_at) values
  ('3f200000-0000-4000-8000-000000000001', 'ks1', 'KS-1001', 'founding-household', 'zelda.quartermaine@example.org', repeat('b', 64), 'ABCD',
   'Zelda Quartermaine', 'approved', :'Z', now());
insert into public.backer_attempts (user_id, ok) values (:'Z', true);
insert into public.backer_polls (id, question, status) values ('3f300000-0000-4000-8000-000000000001', 'Which feature next?', 'open');
insert into public.backer_poll_options (id, poll_id, label, position) values ('3f300000-0000-4000-8000-000000000002', '3f300000-0000-4000-8000-000000000001', 'Cats', 1);
insert into public.backer_votes (poll_id, option_id, backer_id, user_id) values
  ('3f300000-0000-4000-8000-000000000001', '3f300000-0000-4000-8000-000000000002', '3f200000-0000-4000-8000-000000000001', :'Z');

-- the "Puppy's here" companion (0023): her own record and one she shares with Yusuf, with an entry each of them made,
-- and an entry she made in a record Xena shares with her
insert into public.companion_pets (id, owner_id, household_id, species, name, arrived_on) values
  ('3f400000-0000-4000-8000-000000000001', :'Z', :'H1', 'dog', 'Quibble', '2026-11-28'),
  ('3f400000-0000-4000-8000-000000000002', :'Z', null, 'cat', 'Pip', '2026-11-30'),
  ('3f400000-0000-4000-8000-000000000003', :'X', :'H3', 'dog', 'Xeno', '2026-11-01');
insert into public.companion_entries (id, pet_id, kind, at, data, entered_by, client_updated_at) values
  ('3f410000-0000-4000-8000-000000000001', '3f400000-0000-4000-8000-000000000001', 'weight', now(), '{"kg": 4.2}', :'Z', now()),
  ('3f410000-0000-4000-8000-000000000002', '3f400000-0000-4000-8000-000000000001', 'meal', now(), '{"ate": "all"}', :'Y', now()),
  ('3f410000-0000-4000-8000-000000000003', '3f400000-0000-4000-8000-000000000002', 'toilet', now(), '{"what": "wee", "place": "tray", "ok": true}', :'Z', now()),
  ('3f410000-0000-4000-8000-000000000004', '3f400000-0000-4000-8000-000000000003', 'sleep', now(), '{"type": "nap", "end": null}', :'Z', now());
-- outcome check-ins (0024): her enrolment, the consent record and a 1-month answer
insert into public.checkin_enrolments (user_id, species, anchor_kind, anchor_date, emails, version) values (:'Z', 'dog', 'arrival', current_date - 40, true, '2026-12');
insert into public.checkin_consents (user_id, species, granted, emails, wording, version) values (:'Z', 'dog', true, true, 'Yes to check-ins', '2026-12');
insert into public.checkin_answers (user_id, species, wave, still_have, vet_registered, behaviour, confidence) values (:'Z', 'dog', 1, 'yes', 'yes', array['chewing'], 8);

-- Features from 0030 on (docs/security-review.md #25): Zelda has rows in every one of their tables too, so the export
-- and deletion checks below cover them (before, nothing here put data in them, so a section could be empty or a
-- deletion could leave her name behind and this file would still pass).
\set O3 '3c000000-0000-4000-8000-000000000003'
\set O4 '3c000000-0000-4000-8000-000000000004'
-- meet-ups v2 (0030): she verified as an organiser, waits for Xena's meet-up, answered its check-in and has a notice
insert into public.meetup_organisers (user_id, conduct_version, road_stops) values (:'Z', 'v1', 10);
insert into public.meetup_waitlist (meetup_id, user_id) values ('3e000000-0000-4000-8000-000000000002', :'Z');
insert into public.meetup_checkins (meetup_id, user_id, answer) values ('3e000000-0000-4000-8000-000000000002', :'Z', 'ok');
insert into public.meetup_notices (user_id, meetup_id, kind, by_whom) values (:'Z', '3e000000-0000-4000-8000-000000000002', 'promoted', null);
-- lifecycle (0031)
insert into public.lifecycle_settings (user_id, emails, wording, version) values (:'Z', true, 'Email me about my course, Quartermaine', 'l1');
-- referrals and gifts (0033): her link and device, Xena referred her and she referred Yusuf (rewarded), a try, a gift
-- she bought with a message naming her, a gift from Xena she redeemed, and a partner code she used
insert into public.referral_links (user_id, code) values (:'Z', 'ZQREFER222');
insert into public.referral_devices (device_hash, user_id, role) values (repeat('c', 64), :'Z', 'referrer');
insert into public.referrals (id, referrer, referred, device_hash, status) values
  ('3f500000-0000-4000-8000-000000000001', :'X', :'Z', repeat('d', 64), 'pending'),
  ('3f500000-0000-4000-8000-000000000002', :'Z', :'Y', repeat('e', 64), 'rewarded');
insert into public.referral_rewards (referral_id, referrer, kind, rule_id, month) values ('3f500000-0000-4000-8000-000000000002', :'Z', 'badge', 'r1', date_trunc('month', now())::date);
insert into public.referral_attempts (user_id, ok) values (:'Z', false);
insert into public.gifts (buyer, pass, message, status, paid_at) values (:'Z', 'learner', 'ZQGIFT happy puppy day, love Quartermaine', 'paid', now());
insert into public.gifts (buyer, pass, message, status, paid_at, redeemed_by, redeemed_at) values (:'X', 'learner', 'From Xena to a friend', 'paid', now(), :'Z', now());
insert into public.partner_codes (id, org_id, partner_label, partner_kind, pass, code_hash, code_hint, max_uses, uses, expires_at) values
  ('3f510000-0000-4000-8000-000000000001', :'O2', 'Portobello litters', 'breeder', 'learner', repeat('f', 64), 'WXYZ', 10, 1, now() + interval '30 days');
insert into public.partner_code_uses (code_id, user_id) values ('3f510000-0000-4000-8000-000000000001', :'Z');
-- partners2 (0034): she shares her name and certificate with the breeders' group she belongs to
-- (0034's trigger made her partner2_members row and her 'started' milestone when she joined)
update public.partner2_members set share_name = true, display_name = 'Zelda Quartermaine', name_since = now(), cert_brand = true, cert_brand_since = now()
  where membership_id = (select id from public.cohort_memberships where user_id = :'Z' and org_id = :'O2');
insert into public.partner2_milestones (membership_id, org_id, milestone) select id, :'O2', 'halfway' from public.cohort_memberships where user_id = :'Z' and org_id = :'O2';
-- council and examiner portal (0035): linked to a council, a hand-off to an examiner with her name and email
insert into public.partner_orgs (id, name, type, area, created_by, verification) values
  (:'O3', 'Leith Council', 'council', 'Leith', :'X', 'verified'), (:'O4', 'Bremen Examiners', 'examiner', 'Bremen', :'X', 'verified');
insert into public.council_orgs (org_id, kind) values (:'O3', 'council'), (:'O4', 'examiner');
insert into public.council_codes (code, org_id, label) values ('ZQCOUNCIL2', :'O3', 'Library');
insert into public.council_links (org_id, user_id, code) values (:'O3', :'Z', 'ZQCOUNCIL2');
insert into public.council_consents (user_id, org_id, org_name, scope, granted, fields, wording, wording_version) values
  (:'Z', :'O3', 'Leith Council', 'link', true, null, 'Link my progress', '2026-12-c1'),
  (:'Z', :'O4', 'Bremen Examiners', 'handoff', true, '{first_name,email}', 'Hand off to the examiner', '2026-12-c1');
insert into public.examiner_handoffs (user_id, org_id, place, fields, first_name, email, expires_at) values
  (:'Z', :'O4', 'de-hb', '{first_name,email}', 'Zelda Quartermaine', 'zelda.quartermaine@example.org', now() + interval '90 days');
-- expert Q&A (0036): she asked a question, is a verified vet who answered Xena's, and voted on an answer
insert into public.qa_experts (user_id, profession, display_name, register_number, evidence, verified_at, recheck_by, conflicts_none) values
  (:'Z', 'vet', 'Dr Zelda Quartermaine', 'RCVS-ZQ-1', 'Checked on the register by hand', current_date, current_date + 365, true);
insert into public.qa_questions (id, user_id, title, body, topic, age_band, status, published_at) values
  ('3f600000-0000-4000-8000-000000000001', :'Z', 'ZQASK how do I settle a puppy at night?', 'Quartermaine here: our puppy cries in the crate every night.', 'sleep', 'under_12w', 'published', now()),
  ('3f600000-0000-4000-8000-000000000002', :'X', 'How long should walks be at 12 weeks?', 'Xena asking about short walks for a young puppy.', 'training', '3_6m', 'published', now());
insert into public.qa_answers (id, question_id, expert_id, body) values
  ('3f610000-0000-4000-8000-000000000001', '3f600000-0000-4000-8000-000000000002', :'Z', 'ZQANSWER a few minutes at a time, building up slowly over weeks.');
insert into public.qa_votes (answer_id, user_id) values ('3f610000-0000-4000-8000-000000000001', :'Z');
-- the micro-video hub (0037): she reviews clips as a vet
insert into public.video_staff (user_id, role, initials) values (:'Z', 'vet', 'ZQ');
-- research data (0038): she agreed, and was in one export
insert into public.research_enrolments (user_id, version, age_band) values (:'Z', 'r1', '35-44');
insert into public.research_consents (user_id, granted, adult, age_band, wording, version) values (:'Z', true, true, '35-44', 'Use my data for research', 'r1');
insert into public.research_exports (id, agreement_ref, k, max_suppress_pct, people, rows_out, suppressed, generalisation, consent_versions, csv_sha256, aggregates_sha256, dictionary_sha256)
  values ('3f700000-0000-4000-8000-000000000001', 'DSA-1', 10, 5, 12, 12, 0, '{}', '{}', repeat('0', 64), repeat('0', 64), repeat('0', 64));
insert into public.research_inclusions (export_id, user_id) values ('3f700000-0000-4000-8000-000000000001', :'Z');
-- and the older links she had no row in: a swap Yusuf offered her that she answered, a moderator's warning to her, and
-- a colleague link of Xena's she used (she is not staff of Trial Run, so admin_users stays empty for her)
insert into public.live_swaps (trial_id, household_id, grp, from_user, to_user, status, answered_at, answered_by) values
  (:'T1', :'H1', 'morning', :'Y', :'Z', 'accepted', now(), :'Z');
insert into public.moderation_actions (action, target_user_id, reason, actor_id) values ('warn', :'Z', 'Late to cancel twice', :'ADM');
insert into public.partner_staff_invites (code, org_id, created_by, used_by, used_at) values ('XSTAFF2222', :'O2', :'X', :'Z', now());

\echo '--- 1. every link to an account is covered by the export'
-- table.column (each foreign key to auth.users) and the export section that holds it. "withheld: ..." marks the few
-- links that are other people's records about the person, which a self-service download leaves out on purpose.
create temporary table coverage (link text primary key, section text not null);
insert into coverage values
  ('profiles.id', 'profile'), ('consents.user_id', 'consents'), ('progress.user_id', 'progress'),
  ('households.created_by', 'households'), ('household_members.user_id', 'households'),
  ('household_invites.created_by', 'household_invites_created'), ('household_invites.used_by', 'households'),
  ('certificates.user_id', 'certificates'), ('test_attempts.user_id', 'test_attempts'),
  ('meetups.organiser_id', 'meetups_organised'), ('meetup_attendees.user_id', 'meetups_joined'),
  ('reports.reporter_id', 'reports_made'), ('reports.reported_user_id', 'withheld: reports about them (admin export only)'),
  ('blocks.blocker_id', 'blocks_made'), ('blocks.blocked_id', 'withheld: other people''s blocks'),
  ('concern_reports.reporter_id', 'concerns_submitted'), ('community_sanctions.user_id', 'sanctions'),
  ('moderation_actions.target_user_id', 'sanctions'), ('ai_answer_reports.reporter_id', 'ai_answer_reports'),
  ('entitlements.user_id', 'entitlements'),
  ('partner_orgs.created_by', 'partner_staff'), ('partner_members.user_id', 'partner_staff'),
  ('partner_staff_invites.created_by', 'partner_colleague_links_created'), ('partner_staff_invites.used_by', 'partner_staff'),
  ('partner_invites.created_by', 'withheld: invitations staff sent to other people'), ('partner_invites.accepted_by', 'partner_invites_received'),
  ('cohort_memberships.user_id', 'partner_groups'), ('partner_consents.user_id', 'partner_consents'),
  ('partner_audit.actor_id', 'withheld: the organisation''s activity log'),
  ('admin_users.user_id', 'staff'),
  ('email_preferences.user_id', 'emails'), ('scheduled_sends.user_id', 'emails'),
  ('scheduled_sends.created_by', 'withheld: invitation emails to other people'),
  ('insurer_consents.user_id', 'insurance'), ('insurer_leads.user_id', 'insurance'),
  ('live_actions.actor', 'live_households'), ('live_trials.started_by', 'live_households'), ('live_moments.done_by', 'live_households'),
  ('live_swaps.from_user', 'live_households'), ('live_swaps.to_user', 'live_households'), ('live_swaps.answered_by', 'live_households'),
  ('push_subscriptions.user_id', 'live_households'), ('push_prefs.user_id', 'live_households'), ('live_pings.user_id', 'live_households'),
  ('pilot_members.user_id', 'pilot'), ('pilot_code_tries.user_id', 'pilot'), ('pilot_feedback.user_id', 'pilot'),
  ('backers.redeemed_by', 'backers'), ('backer_attempts.user_id', 'backers'), ('backer_votes.user_id', 'backers'),
  ('companion_pets.owner_id', 'companion'), ('companion_entries.entered_by', 'companion'),
  ('checkin_enrolments.user_id', 'checkins'), ('checkin_consents.user_id', 'checkins'), ('checkin_answers.user_id', 'checkins'),
  ('meetup_waitlist.user_id', 'meetup_activity'), ('meetup_organisers.user_id', 'meetup_activity'),
  ('meetup_checkins.user_id', 'meetup_activity'), ('meetup_notices.user_id', 'meetup_activity'),
  ('referral_links.user_id', 'referrals'), ('referral_devices.user_id', 'referrals'), ('referrals.referrer', 'referrals'),
  ('referrals.referred', 'referrals'), ('referral_rewards.referrer', 'referrals'), ('referral_attempts.user_id', 'referrals'),
  ('gifts.buyer', 'referrals'), ('gifts.redeemed_by', 'referrals'), ('partner_code_uses.user_id', 'referrals'),
  ('lifecycle_settings.user_id', 'lifecycle'),
  ('partner2_logos.uploaded_by', 'withheld: an organisation''s logo uploads'), ('partner2_logos.decided_by', 'withheld: admin decisions on logos'),
  ('partner2_packs.created_by', 'withheld: an organisation''s hand-over packs'), ('partner2_batches.created_by', 'withheld: invitations staff sent to other people'),
  ('qa_questions.user_id', 'expert_qa'), ('qa_answers.expert_id', 'expert_qa'), ('qa_votes.user_id', 'expert_qa'), ('qa_experts.user_id', 'expert_qa'),
  ('video_staff.user_id', 'staff'),
  ('research_enrolments.user_id', 'research'), ('research_consents.user_id', 'research'), ('research_inclusions.user_id', 'research'),
  ('council_links.user_id', 'council_links'), ('council_consents.user_id', 'council_consents'), ('examiner_handoffs.user_id', 'examiner_handoffs'),
  ('pilot_survey_responses.user_id', 'pilot_surveys');
create temporary table fks as
  select c.conrelid::regclass::text || '.' || a.attname as link from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
  where c.contype = 'f' and c.confrelid = 'auth.users'::regclass;
select test.none('links to accounts with no export section (add them to user_data_export in a new migration, then here):',
  array(select link from fks except select link from coverage order by 1), 'every foreign key to an account has an export section');
select test.none('listed links that no longer exist:', array(select link from coverage except select link from fks order by 1), 'and the list has nothing stale');
-- Every link the download covers holds a row of Zelda's here, so the export and deletion checks below really cover it:
-- a new table needs fixture rows above as well as a line in the list (security review #25).
select test.none('links with no row of Zelda''s in this file (add some above):', array(
  select link from coverage where section not like 'withheld:%' and link <> 'admin_users.user_id'   -- she is not staff
  except select unnest(test.links_to(:'Z')) order by 1),
  'Zelda has data behind every link the download covers');

\echo '--- 2. download my data'
set role anon;
select test.expect_error($$ select public.export_my_data() $$, '42501', 'the public key cannot download anyone''s data');
select test.expect_error(format('select public.user_data_export(%L)', :'Z'), '42501', 'or call the export for any account');
reset role;
set role authenticated;
select test.as_user('');
select test.expect_error($$ select public.export_my_data() $$, 'not_signed_in', 'downloading needs a signed-in person');
select test.expect_error(format('select public.user_data_export(%L)', :'Z'), '42501', 'signed-in people cannot export another account');
select test.as_user(:'Z');
create temporary table mine as select public.export_my_data() as j;
reset role;
select test.none('sections in the coverage list missing from the download:',
  array(select distinct section from coverage where section not like 'withheld:%' except select k from mine, jsonb_object_keys(j) k order by 1),
  'the download has every section the coverage list names');
select test.ok((select j -> 'export' ->> 'format' = 'trial-run-my-data-v1' and j -> 'export' ->> 'account_id' = :'Z'
                       and jsonb_array_length(j -> 'export' -> 'notes') = 4 from mine), 'it says what it is, whose it is and what is not in it');
select test.ok((select j -> 'account' ->> 'email' = 'Zelda.Quartermaine@example.org' and j -> 'profile' ->> 'first_name' = 'Zelda Quartermaine'
                       and jsonb_array_length(j -> 'consents') = 2 and j -> 'progress' -> 'state' -> 'pup' ->> 'name' = 'Quibble' from mine),
  'account, profile, consents and progress');
select test.ok((select jsonb_array_length(j -> 'households') = 3 and jsonb_array_length(j -> 'household_invites_created') = 1
                       and jsonb_array_length(j -> 'certificates') = 1 and jsonb_array_length(j -> 'test_attempts') = 1
                       and jsonb_array_length(j -> 'waitlist') = 1 from mine),
  'households, invites she made, certificates, test attempts and the waitlist (matched on her email, any case)');
select test.ok((select jsonb_array_length(j -> 'meetups_organised') = 1 and jsonb_array_length(j -> 'meetups_joined') = 1
                       and jsonb_array_length(j -> 'reports_made') = 1 and (j ->> 'blocks_made')::int = 1
                       and jsonb_array_length(j -> 'concerns_submitted') = 1 and jsonb_array_length(j -> 'sanctions') = 1
                       and jsonb_array_length(j -> 'ai_answer_reports') = 1 from mine),
  'meet-ups, reports and concerns she made, people she blocked, her sanctions and AI answer reports');
select test.ok((select jsonb_array_length(j -> 'entitlements') = 1 and jsonb_array_length(j -> 'partner_staff') = 1
                       and (j ->> 'partner_colleague_links_created')::int = 1 and jsonb_array_length(j -> 'partner_groups') = 1
                       and jsonb_array_length(j -> 'partner_consents') = 1 and jsonb_array_length(j -> 'partner_invites_received') = 1 from mine),
  'passes, partner staff roles, colleague links, partner groups, sharing consents and the invitation she accepted');
select test.ok((select j -> 'emails' -> 'preferences' ->> 'marketing' = 'true' and jsonb_array_length(j -> 'emails' -> 'emails') = 1
                       and jsonb_array_length(j -> 'emails' -> 'events') >= 1 and j -> 'emails' -> 'suppressed' ->> 'reason' = 'complaint'
                       and jsonb_array_length(j -> 'insurance' -> 'consents') = 1 and jsonb_array_length(j -> 'insurance' -> 'details_shared') = 1 from mine),
  'emails (preferences, sent, events, do-not-email) and the insurer hand-off');
select test.ok((select jsonb_array_length(j -> 'live_households' -> 'live_actions') = 1 and jsonb_array_length(j -> 'live_households' -> 'push_devices') = 1
                       and j -> 'live_households' -> 'push_prefs' ->> 'quiet_from' = '22' and jsonb_array_length(j -> 'live_households' -> 'swaps') = 2
                       and (j -> 'live_households' ->> 'reminders_sent')::int = 1 from mine),
  'the shared live trial: her actions, swaps, reminder devices, choices and reminders sent');
select test.ok((select j -> 'pilot' -> 'cohort' ->> 'cohort' = 'Leith pilot' and jsonb_array_length(j -> 'pilot' -> 'feedback') = 1
                       and (j -> 'pilot' ->> 'wrong_codes_typed')::int = 1 from mine), 'the pilot');
select test.ok((select jsonb_array_length(j -> 'backers' -> 'rewards') = 1 and jsonb_array_length(j -> 'backers' -> 'votes') = 1
                       and (j -> 'backers' ->> 'redeem_attempts')::int = 1 and j -> 'staff' -> 'admin_role' = 'null'::jsonb from mine),
  'Kickstarter rewards, votes and tries, and staff role (none)');
select test.ok((select jsonb_array_length(j -> 'companion' -> 'records') = 2 and jsonb_array_length(j -> 'companion' -> 'entries_in_shared_records') = 1 from mine),
  'the companion: her two records (with the entry Yusuf made in the shared one, not saying who) and her entry in Xena''s');
select test.ok((select jsonb_array_length(j -> 'checkins' -> 'enrolments') = 1 and jsonb_array_length(j -> 'checkins' -> 'consents') = 1
                       and j -> 'checkins' -> 'answers' -> 0 ->> 'confidence' = '8' from mine), 'outcome check-ins: her enrolment, consent record and answers');
select test.ok((select jsonb_array_length(j -> 'meetup_activity' -> 'waitlists') = 1 and jsonb_array_length(j -> 'meetup_activity' -> 'checkins') = 1
                       and jsonb_array_length(j -> 'meetup_activity' -> 'notices') = 1 and j -> 'meetup_activity' -> 'organiser_verification' ->> 'road_stops' = '10'
                       and j -> 'lifecycle' ->> 'wording' like 'Email me about my course%' from mine),
  'meet-ups v2 (waitlist, check-in, notice, organiser step) and lifecycle email choices');
select test.ok((select j -> 'referrals' -> 'link' ->> 'code' = 'ZQREFER222' and jsonb_array_length(j -> 'referrals' -> 'gifts_bought') = 1
                       and jsonb_array_length(j -> 'referrals' -> 'gifts_received') = 1 and jsonb_array_length(j -> 'referrals' -> 'partner_codes_used') = 1
                       and jsonb_array_length(j -> 'referrals' -> 'rewards') = 1 and (j -> 'referrals' ->> 'referral_code_tries')::int = 1 from mine),
  'referrals: her link, rewards, gifts bought and received, partner codes used and tries');
select test.ok((select j -> 'partner_sharing_choices' -> 0 ->> 'name_shared' = 'Zelda Quartermaine' and jsonb_array_length(j -> 'council_links') = 1
                       and jsonb_array_length(j -> 'council_consents') = 2 and j -> 'examiner_handoffs' -> 0 ->> 'email' = 'zelda.quartermaine@example.org' from mine),
  'partner sharing choices (the name she shares), council links and consents, and the examiner hand-off with what it shares');
select test.ok((select jsonb_array_length(j -> 'expert_qa' -> 'questions') = 1 and jsonb_array_length(j -> 'expert_qa' -> 'answers') = 1
                       and j -> 'expert_qa' -> 'expert' ->> 'register_number' = 'RCVS-ZQ-1' and j -> 'staff' -> 'video' ->> 'role' = 'vet'
                       and j -> 'research' -> 'enrolment' ->> 'age_band' = '35-44' and jsonb_array_length(j -> 'research' -> 'exports_included_in') = 1 from mine),
  'expert Q&A (questions, answers, her expert record), her video reviewer role and research consent and exports');
select test.none('other people''s data, or secrets, in Zelda''s download:', array(
  select x from unnest(array['xena@example.org', 'yusuf@example.org', 'wanda@example.org', 'ada@trialrun.example', 'friend@example.org',
                             :'X', :'Y', :'ADM', 'Yusuf Member', 'Xena note about her', 'harassment', 'zelda-device-token-123', 'ZINVITE222',
                             'XINVITE222', 'ZSTAFF2222', repeat('a', 64), repeat('b', 64)]) x, mine
  where position(lower(x) in lower(j::text)) > 0),
  'nothing about anyone else: no emails, ids or names of others, not who reported her, no push address, invite code or hash');

\echo '--- 3. the admin export keeps everything it had, plus the new sections'
set role authenticated;
select test.as_user(:'ADM');
create temporary table sar as select public.admin_export_user(:'Z', 'SAR-PRIV-001') as j;
reset role;
select test.ok((select j -> 'export' ->> 'format' = 'trial-run-subject-access-v1' and jsonb_array_length(j -> 'reports_about_them') = 1 from sar),
  'the admin export keeps its format and the reports about her (reason and date only)');
select test.none('download sections missing from the admin export:', array(select k from mine, jsonb_object_keys(j) k where k <> 'export'
  except select k from sar, jsonb_object_keys(j) k order by 1), 'and has every section of the download');
select test.ok((select position('Xena note about her' in j::text) = 0 and position('xena@example.org' in j::text) = 0 from sar),
  'still never who reported her or what they wrote');
set role authenticated;
select test.as_user(:'Y');
select test.expect_error(format('select public.admin_export_user(%L, %L)', :'Z', 'curious'), 'not_admin', 'and only admins can run it');
reset role;

\echo '--- 4. delete my data'
create temporary table before_others as
  select (select count(*) from public.household_members where user_id in (:'X', :'Y')) as members,
         (select count(*) from public.meetups where organiser_id = :'X') as meetups,
         (select count(*) from public.meetup_attendees where user_id = :'X' and meetup_id = '3e000000-0000-4000-8000-000000000002') as attending,
         (select count(*) from public.partner_members where user_id = :'X') as staff,
         (select count(*) from public.reports where reporter_id = :'X') as reports;
set role authenticated;
select test.as_user(:'Z');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from auth.users where id = :'Z'), 'the account is gone');
select test.none('columns still linked to her account:', test.links_to(:'Z'), 'no row anywhere is linked to her account any more');
select test.none('tables that still hold her name or email:', test.tables_with('quartermaine'), 'her name and email are nowhere in the database');
select test.ok(test.tables_with(public.email_hash('zelda.quartermaine@example.org')) <@ array['email_suppression', 'insurer_consents'],
  'her email''s hash is kept only on the do-not-email list and as evidence of her insurer consent');
select test.ok(test.tables_with('ZQKEPT') = array['ai_answer_reports', 'concern_reports'],
  'what she wrote in a concern or an AI answer report is kept for safety, without her account or email');
select test.ok((select bool_and(contact_email is null and reporter_id is null) from public.concern_reports), 'both concerns lost her email, including the one sent before signing in');
select test.ok(test.tables_with('ZQSHARED') = array['live_trials'], 'the household''s copy of the shared trial stays with the household until it is purged');
select test.ok(test.tables_with(:'Z') = array['account_deletions', 'admin_audit', 'live_trials'],
  'her account id is left only in the tombstone, the staff audit log (her subject access request) and the shared trial''s list of places');
select test.ok((select via = 'self' and deleted_at > now() - interval '1 minute' from public.account_deletions where account_id = :'Z'), 'the tombstone says she deleted it herself');

select test.ok((select name = 'Our household' from public.households where id = :'H1'), 'the household she shared keeps going under the default name, since it had hers');
select test.ok((select role = 'owner' from public.household_members where household_id = :'H1' and user_id = :'Y'), 'and Yusuf, the longest-standing member left, owns it');
select test.ok(exists (select 1 from public.live_trials where id = :'T1') and (select actor is null from public.live_actions where trial_id = :'T1'),
  'the shared trial carries on for Yusuf, her actions shown as "Someone"');
select test.ok(not exists (select 1 from public.households where id = :'H2'), 'her own household, with nobody else in it, is deleted');
select test.ok((select name = 'Xena home' from public.households where id = :'H3') and not exists (select 1 from public.household_members where household_id = :'H3' and user_id = :'Z'),
  'she leaves the household she joined; its name is not hers and stays');
select test.ok((select role = 'owner' from public.partner_members where org_id = :'O1' and user_id = :'X'), 'her rescue passes to Xena, her colleague');
select test.ok((select bool_and(email is null and email_consent_at is null) from public.partner_invites), 'partner invitations sent to her lose her email (the partner''s reference stays)');
select test.ok((select user_id is null from public.entitlements where source_ref = 'cs_test_zelda'), 'the sales record stays without her');
select test.ok((select redeemed_by is null and email is null and credit_name is null from public.backers where backer_ref = 'KS-1001')
               and (select user_id is null from public.backer_votes), 'the reward record and her vote stay without her, her email or her name');
select test.ok((select user_id is null from public.insurer_consents) and not exists (select 1 from public.insurer_leads), 'the insurer consent stays as evidence, the details shared go');
select test.ok((select buyer is null and message is null from public.gifts where pass = 'learner' and message_purged_at is not null)
               and (select redeemed_by is null from public.gifts where message = 'From Xena to a friend')
               and (select referrer is null from public.referrals where id = '3f500000-0000-4000-8000-000000000002')
               and (select referred is null from public.referrals where id = '3f500000-0000-4000-8000-000000000001'),
  'gifts and referrals stay as records of a sale and of counts, without her or the message she wrote');
select test.ok(not exists (select 1 from public.partner2_members where display_name like '%Quartermaine%')
               and not exists (select 1 from public.examiner_handoffs) and not exists (select 1 from public.council_links)
               and not exists (select 1 from public.qa_questions where title like 'ZQASK%') and not exists (select 1 from public.qa_answers where body like 'ZQANSWER%')
               and not exists (select 1 from public.research_enrolments) and not exists (select 1 from public.video_staff),
  'the name she shared with a partner, her council link and examiner hand-off, her questions and answers, research and video roles go');
select test.ok((select reported_user_id is null from public.reports where reporter_id = :'X') and not exists (select 1 from public.reports where note like 'Quartermaine%'),
  'a report about her stays without the link; reports she made go');
select test.ok((select user_id is null from public.community_sanctions), 'her warning stays without her account');
select test.ok((select owner_id = :'Y' from public.companion_pets where name = 'Quibble') and not exists (select 1 from public.companion_pets where name = 'Pip')
               and (select count(*) from public.companion_entries where pet_id in ('3f400000-0000-4000-8000-000000000001', '3f400000-0000-4000-8000-000000000003')) = 3,
  'the companion record she shared passes to Yusuf, her own goes; entries she made in shared records stay without her');
select test.ok((select members = (select count(*) from public.household_members where user_id in (:'X', :'Y'))
                       and meetups = (select count(*) from public.meetups where organiser_id = :'X')
                       and attending = (select count(*) from public.meetup_attendees where user_id = :'X' and meetup_id = '3e000000-0000-4000-8000-000000000002')
                       and staff = (select count(*) from public.partner_members where user_id = :'X')
                       and reports = (select count(*) from public.reports where reporter_id = :'X') from before_others),
  'Yusuf''s and Xena''s own data are untouched');
select test.ok((select count(*) from public.meetup_attendees where meetup_id = '3e000000-0000-4000-8000-000000000001') = 0,
  'her meet-up goes with her, with its attendee list');

\echo '--- 5. an admin deletion goes the same way'
insert into public.concern_reports (reporter_id, category, details, contact_email) values (:'W', 'other', 'Wanda wants to know something', 'wanda@example.org');
set role authenticated;
select test.as_user(:'ADM');
select public.admin_delete_user(:'W', 'Erasure request by email', 'wanda@example.org');
reset role;
select test.ok((select via = 'admin' from public.account_deletions where account_id = :'W'), 'an admin deletion leaves a tombstone marked admin');
select test.none('tables that still hold her email:', test.tables_with('wanda@example.org'), 'and the same clean-up of her email');

\echo 'All privacy checks passed.'
