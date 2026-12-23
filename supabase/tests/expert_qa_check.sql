-- The expert Q&A board (0036_expert_qa.sql), on a local PostgreSQL. Run with supabase/tests/run.sh.
-- Every check raises an error when it fails, so the script stops at the first problem.
--
--   1. who may call what: the public key reads the board only; nobody reads the tables directly
--   2. the emergency and health screen (the AI helper's rules): an emergency is never posted; a health question needs
--      the "not a diagnosis" tick and is marked
--   3. what text may hold: contact details, personal data, "message me", the word filter; ordinary puppy words pass
--   4. 18+ and sanctions
--   5. pre-moderation: nobody else sees a question until a moderator approves it; reject with a reason; alerts
--   6. rate limits
--   7. experts: granted by an admin after a manual check (evidence, dates, accepted bodies from the directory, the one
--      directory link), the declaration, answering, self-promotion, lapsed, suspended and revoked experts
--   8. the public board: published only, never who asked, never the staff fields
--   9. helpful votes: no downvotes, not your own answer
--  10. reports in the shared queue, the Q&A beside them, "hide" from a report, deleting under review
--  11. no private messages anywhere
--  12. retention: off by default, then exactly what is due (never waiting or reported questions)
--  13. download and delete my data
-- Every person and business here is made up.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\set A   'b0000000-0000-4000-8000-00000000000a'
\set B   'b0000000-0000-4000-8000-00000000000b'
\set C   'b0000000-0000-4000-8000-00000000000c'
\set K   'b0000000-0000-4000-8000-00000000000d'
\set V   'b0000000-0000-4000-8000-000000000010'
\set T   'b0000000-0000-4000-8000-000000000011'
\set X   'b0000000-0000-4000-8000-000000000012'
\set MOD 'b0000000-0000-4000-8000-0000000000ad'
\set ADM 'b0000000-0000-4000-8000-0000000000ae'
\set BODY 'b1000000-0000-4000-8000-000000000001'
\set OLD  'b1000000-0000-4000-8000-000000000002'

create schema test;
grant usage on schema test to anon, authenticated;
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
create table test.ids (k text primary key, v uuid);
create function test.id(k text) returns uuid language sql stable as $$ select v from test.ids where test.ids.k = $1 $$;
create function test.ask(title text, body text, ack boolean default false) returns uuid language sql as $$
  select public.qa_ask(title, body, 'training', 'under_12w', ack) $$;
grant execute on all functions in schema test to anon, authenticated;
grant all on test.ids to anon, authenticated;

-- Ada asks, Ben and Cara read and vote, Kit has never confirmed 18+. Dr Vera Example is a vet, Tom Example a trainer,
-- Xavi an expert who will be revoked. Mo moderates, Adele is an admin.
insert into auth.users (id, email, created_at) values
  (:'A', 'ada@example.org', now() - interval '40 days'), (:'B', 'ben@example.org', now() - interval '40 days'),
  (:'C', 'cara@example.org', now() - interval '40 days'), (:'K', 'kit@example.org', now() - interval '2 days'),
  (:'V', 'vera.vet@example.org', now() - interval '100 days'), (:'T', 'tom.trainer@example.org', now() - interval '100 days'),
  (:'X', 'xavi@example.org', now() - interval '100 days'),
  (:'MOD', 'mo@trialrun.example', now() - interval '400 days'), (:'ADM', 'adele@trialrun.example', now() - interval '400 days');
insert into public.profiles (id, first_name, adult_confirmed) values
  (:'A', 'Ada Quistworth', true), (:'B', 'Ben', true), (:'C', 'Cara', true), (:'K', 'Kit', false),
  (:'V', 'Vera', true), (:'T', 'Tom', true), (:'X', 'Xavi', true);
insert into public.admin_users (user_id, role, note) values (:'MOD', 'moderator', 'Test moderator'), (:'ADM', 'admin', 'Test admin');

\echo '--- 1. who may call what'
select test.ok((select s.questions_per_day = 3 and s.questions_per_week = 10 and s.pending_max = 3 and s.answers_per_day = 40
                       and s.votes_per_day = 200 and s.recheck_months_default = 12 from public.qa_settings s), 'the default limits');
set role anon;
select test.ok((select (b ->> 'more')::boolean = false and jsonb_array_length(b -> 'items') = 0 from (select public.qa_board() b) x), 'the public key may read the (empty) board');
select test.expect_error($$ select public.qa_ask('How do I start crate training?', 'Our puppy arrives next week and we want to start well.', 'training', 'not_home') $$, '42501', 'but not ask');
select test.expect_error($$ select public.qa_me() $$, '42501', 'or see who it is');
select test.expect_error(format('select public.qa_vote(%L, true)', gen_random_uuid()), '42501', 'or vote');
select test.expect_error(format('select public.qa_report(%L, null, %L)', gen_random_uuid(), 'spam'), '42501', 'or report (the support page is for signed-out reports)');
select test.expect_error($$ select public.admin_qa_queue('pending') $$, '42501', 'or open the moderation queue');
select test.expect_error($$ select public.qa_health_screen('x') $$, '42501', 'the helpers are internal');
select test.expect_error($$ select * from public.qa_questions $$, '42501', 'and the tables are closed');
reset role;
set role authenticated;
select test.as_user(:'B');
select test.expect_error($$ select * from public.qa_questions $$, '42501', 'signed-in people cannot read questions directly');
select test.expect_error($$ select * from public.qa_answers $$, '42501', 'or answers');
select test.expect_error($$ select * from public.qa_experts $$, '42501', 'or the experts'' records (evidence, register numbers)');
select test.expect_error($$ select * from public.qa_votes $$, '42501', 'or who voted');
select test.expect_error($$ select * from public.qa_settings $$, '42501', 'or the settings');
select test.expect_error($$ insert into public.qa_experts (user_id, profession, display_name, register_number, evidence, verified_at, recheck_by) values (auth.uid(), 'vet', 'Me', '123', 'I say so, honestly', current_date, current_date + 30) $$, '42501', 'nobody makes themselves an expert');
select test.expect_error($$ select public.admin_qa_queue('pending') $$, 'not_admin', 'the queue is for moderators');
select test.expect_error($$ select public.admin_qa_experts() $$, 'not_admin', 'expert records are for admins');
reset role;

\echo '--- 2. the emergency and health screen'
select test.ok(public.qa_health_screen('My puppy ate chocolate an hour ago, what should I do?') = 'emergency', 'a toxin eaten now is an emergency');
select test.ok(public.qa_health_screen('She has collapsed and is breathing strangely') = 'emergency', 'collapse is an emergency');
select test.ok(public.qa_health_screen('He keeps retching but nothing comes up') = 'emergency', 'retching (possible bloat) is an emergency');
select test.ok(public.qa_health_screen('Can puppies eat chocolate at all?') = 'ok', 'a hypothetical question is not');
select test.ok(public.qa_health_screen('He has been vomiting since yesterday') = 'vet', 'vomiting needs a vet''s judgement');
select test.ok(public.qa_health_screen('I think he has worms') = 'vet', 'worms too');
select test.ok(public.qa_health_screen('How do I stop him biting my hands?') = 'ok', 'a training question is fine');
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select test.ask('Help, my puppy swallowed some grapes', 'Our 10 week old just ate grapes from the table. Is that bad?') $$, 'health_emergency', 'an emergency is never posted');
select test.expect_error($$ select test.ask('Puppy limping after a walk', 'She is limping on her front leg after a long walk today.') $$, 'health_ack_required', 'a health question needs the "not a diagnosis" tick');
insert into test.ids values ('qvet', test.ask('Puppy limping after a walk', 'She is limping on her front leg after a long walk today.', true));
reset role;
select test.ok((select health = 'vet' and status = 'pending' from public.qa_questions where id = test.id('qvet')), 'with the tick it is sent, marked as a health question, and waits');
select test.ok(not exists (select 1 from public.qa_questions where title like 'Help, my puppy%'), 'the emergency left nothing behind');

\echo '--- 3. what text may hold'
set role authenticated;
select test.as_user(:'A');
select test.expect_error($$ select test.ask('Crate training at night', 'Please ring me on 07700 900123 to talk it through.') $$, 'contact_details', 'phone numbers are refused');
select test.expect_error($$ select test.ask('Crate training at night', 'Email me at ada@example.org with any tips please.') $$, 'contact_details', 'email addresses');
select test.expect_error($$ select test.ask('Crate training at night', 'I read about it on puppytips.co.uk but it did not help.') $$, 'contact_details', 'web addresses');
select test.expect_error($$ select test.ask('Crate training at night', 'We live at 12 Sample Road and the neighbours complain.') $$, 'contact_details', 'street addresses');
select test.expect_error($$ select test.ask('Crate training at night', 'Can a trainer DM me about this? He cries all night.') $$, 'personal_data', '"DM me" (no private messages here)');
select test.expect_error($$ select test.ask('Crate training at night', 'Follow me on insta @adapuppy for videos of the crying.') $$, 'personal_data', 'social handles');
select test.expect_error($$ select test.ask('Crate training at night', 'My name is Ada Quistworth and he cries every night.') $$, 'personal_data', '"my name is"');
select test.expect_error($$ select public.qa_ask('Crate training at night', 'He cries all night in the crate, what should we do?', 'cooking', 'under_12w') $$, 'invalid_input', 'topics come from the list');
select test.expect_error($$ select public.qa_ask('Crate', 'He cries all night in the crate, what should we do?', 'training', 'under_12w') $$, 'invalid_input', 'a title needs at least 10 characters');
insert into test.ids values ('q1', test.ask('Crate training at night', 'He cries all night in the crate in my house. How do we help him settle in our home?'));
reset role;
select test.ok(test.id('q1') is not null, '"my house" and "our home" are fine in a question (unlike a meet-up venue)');
-- the vet question was asked first (each check runs as one transaction, so both would share one now())
update public.qa_questions set created_at = created_at - interval '1 millisecond' where id = test.id('qvet');
select test.ok(public.qa_contact_details('Visit www.example.test') and public.qa_contact_details('Flat 3 above the shop')
               and public.qa_contact_details('postcode ZZ1 1AA') and not public.qa_contact_details('He is 9 weeks old and weighs 4 kg'),
  'links, flats and full postcodes are caught; ages and weights are not');

\echo '--- 4. 18+ and sanctions'
set role authenticated;
select test.as_user(:'K');
select test.ok((select (m ->> 'adult')::boolean = false and m -> 'expert' = 'null'::jsonb from (select public.qa_me() m) x), 'Kit has not confirmed 18+');
select test.expect_error($$ select test.ask('Puppy chewing furniture', 'How do we stop our puppy chewing the table legs?') $$, 'adult_required', 'so cannot ask');
select public.qa_confirm_adult();
select test.ok((select (m ->> 'adult')::boolean from (select public.qa_me() m) x), 'after "I am 18 or over" Kit can');
reset role;
select test.ok((select first_name = 'Kit' and adult_confirmed from public.profiles where id = :'K'), 'and the rest of the profile is kept');
set role authenticated;
select test.as_user(:'MOD');
select public.admin_sanction_user(:'K', 'suspension', 'Abusive reports elsewhere', 7);
select test.as_user(:'K');
select test.expect_error($$ select test.ask('Puppy chewing furniture', 'How do we stop our puppy chewing the table legs?') $$, 'qa_suspended', 'a suspension (0005) covers the board too');
select test.ok((select (m ->> 'suspended')::boolean from (select public.qa_me() m) x), 'and qa_me says so');
reset role;

\echo '--- 5. pre-moderation'
select test.ok((select count(*) from public.scheduled_sends where template = 'moderator_alert' and (vars ->> 'qa')::int >= 1) = 1,
  'a question waiting queues one moderator alert (0010), counted under qa');
set role anon;
select test.ok((select jsonb_array_length(b -> 'items') = 0 from (select public.qa_board() b) x), 'pending questions are not on the board');
select test.expect_error(format('select public.qa_question(%L)', test.id('q1')), 'question_not_found', 'or reachable by id');
reset role;
set role authenticated;
select test.as_user(:'B');
select test.expect_error(format('select public.qa_question(%L)', test.id('q1')), 'question_not_found', 'not even for another signed-in person');
select test.as_user(:'A');
select test.ok((select q ->> 'status' = 'pending' and (q ->> 'mine')::boolean from (select public.qa_question(test.id('q1')) q) x), 'Ada sees her own, waiting');
select test.ok((select jsonb_array_length(m) = 2 and m -> 0 ->> 'status' = 'pending' from (select public.qa_my_questions() m) x), 'and both in My questions');
select test.as_user(:'MOD');
select test.ok((select jsonb_array_length(q) = 2 and q -> 0 ->> 'id' = test.id('qvet')::text and q -> 0 ->> 'screen' = 'vet'
                       and q -> 0 -> 'asker' ->> 'first_name' = 'Ada' and (q -> 0 -> 'asker' ->> 'questions_30_days')::int = 2
                       from (select public.admin_qa_queue('pending') q) x), 'the moderator sees both, oldest first, with the screen result and the asker''s context');
select test.expect_error(format('select public.admin_qa_decision(%L, %L, %L)', test.id('q1'), 'approve', ''), 'reason_required', 'every decision needs a reason');
select test.expect_error(format('select public.admin_qa_decision(%L, %L, %L)', test.id('qvet'), 'reject', 'Needs a vet'), 'invalid_input', 'a rejection needs a category the asker sees');
select public.admin_qa_decision(test.id('q1'), 'approve', 'Ordinary training question');
select public.admin_qa_decision(test.id('qvet'), 'reject', 'Lameness: told to phone the vet', 'urgent');
select test.expect_error(format('select public.admin_qa_decision(%L, %L, %L)', test.id('q1'), 'approve', 'again'), 'already_closed', 'deciding twice is refused');
reset role;
select test.ok(exists (select 1 from public.moderation_actions where action = 'approve_qa' and qa_question_id = test.id('q1') and target_user_id = :'A')
               and exists (select 1 from public.moderation_actions where action = 'reject_qa' and qa_question_id = test.id('qvet'))
               and exists (select 1 from public.admin_audit where action = 'qa_question_approved' and target_type = 'qa_question' and target_id = test.id('q1')::text)
               and exists (select 1 from public.admin_audit where action = 'qa_question_rejected' and reason like 'Lameness%'),
  'both decisions are in moderation_actions and the audit log, with the reasons');
set role authenticated;
select test.as_user(:'A');
select test.ok((select q ->> 'status' = 'rejected' and q ->> 'reject_category' = 'urgent' and position('Lameness' in q::text) = 0
                from (select public.qa_question(test.id('qvet')) q) x), 'Ada sees her question was not published, and why in general terms, never the moderator''s note');
reset role;

\echo '--- 6. rate limits'
set role authenticated;
select test.as_user(:'B');
select test.ask('Question number one here', 'This is the first of several questions today.');
select test.ask('Question number two here', 'This is the second of several questions today.');
select test.ask('Question number three now', 'This is the third of several questions today.');
select test.expect_error($$ select test.ask('Question number four now', 'This is the fourth of several questions today.') $$, 'too_many_pending', 'at most 3 waiting at once');
reset role;
update public.qa_questions set status = 'rejected', reject_category = 'duplicate', reviewed_at = now() where user_id = :'B';
set role authenticated;
select test.as_user(:'B');
select test.expect_error($$ select test.ask('Question number four now', 'This is the fourth of several questions today.') $$, 'too_many_questions', 'and at most 3 a day');
reset role;
delete from public.qa_questions where user_id = :'B';

\echo '--- 7. experts'
insert into public.directory_bodies (id, name, types, active) values (:'BODY', 'Example Trainers Guild', array['trainer', 'behaviourist'], true),
  (:'OLD', 'Old Example Society', array['trainer'], false);
insert into public.directory_applications (reference, type, status, business_name, website, town, nation, areas, contact_name, contact_email,
                                           consent_wording, terms_version, verified_at, reverify_by) values
  ('DVET0001', 'vet', 'approved', 'Example Vets', 'https://vets.example.test', 'Testville', 'eng', array['ZZ1'], 'Vera', 'practice@example.org',
   'I agree to the directory terms (draft).', 'directory-draft-1', now(), current_date + 200),
  ('DOLD0001', 'trainer', 'lapsed', 'Old Trainers', 'https://old.example.test', 'Testville', 'eng', array['ZZ1'], 'Tom', 'old@example.org',
   'I agree to the directory terms (draft).', 'directory-draft-1', now() - interval '400 days', current_date - 10);
set role authenticated;
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_qa_expert_grant('vera.vet@example.org', 'vet', 'Dr Vera Example', '1234567', null, 'RCVS register checked', null, null, null, 'New vet expert') $$,
  'not_admin', 'moderators cannot make experts');
select test.as_user(:'ADM');
select test.expect_error($$ select public.admin_qa_expert_grant('nobody@example.org', 'vet', 'Dr No', '1234567', null, 'RCVS register checked by hand', null, null, null, 'New vet') $$, 'user_not_found', 'only an existing account');
select test.expect_error($$ select public.admin_qa_expert_grant('vera.vet@example.org', 'vet', 'Dr Vera Example', '1234567', null, 'short', null, null, null, 'New vet') $$, 'invalid_input', 'evidence must say what was checked');
select test.expect_error($$ select public.admin_qa_expert_grant('vera.vet@example.org', 'vet', 'Dr Vera Example', '1234567', null, 'RCVS register checked by hand', null, current_date + 800, null, 'New vet') $$, 'invalid_input', 'the re-check is at most 24 months away');
select test.expect_error($$ select public.admin_qa_expert_grant('vera.vet@example.org', 'vet', 'Dr Vera Example', '1234567', null, 'RCVS register checked by hand', (now() at time zone 'Europe/London')::date + 1, null, null, 'New vet') $$, 'invalid_input', 'and "verified on" is not in the future');
select test.expect_error(format('select public.admin_qa_expert_grant(%L, %L, %L, %L, %L, %L, null, null, null, %L)', 'tom.trainer@example.org', 'trainer', 'Tom Example', 'M-555',
  :'OLD', 'Membership confirmed with the body by phone', 'New trainer'), 'body_not_accepted', 'a trainer needs a body on the directory''s accepted list (an inactive one is refused)');
select test.expect_error($$ select public.admin_qa_expert_grant('tom.trainer@example.org', 'trainer', 'Tom Example', 'M-555', null, 'Membership confirmed with the body', null, null, null, 'New trainer') $$, 'invalid_input', 'and cannot do without one');
select test.expect_error($$ select public.admin_qa_expert_grant('vera.vet@example.org', 'vet', 'Dr Vera Example', '1234567', null, 'RCVS register checked by hand', null, null, 'DOLD0001', 'New vet') $$, 'listing_not_found', 'a lapsed directory listing cannot be the profile link');
select public.admin_qa_expert_grant('vera.vet@example.org', 'vet', 'Dr Vera Example', '1234567', null,
  'RCVS register of veterinary surgeons: name, number 1234567 and practice town match; checked 2026-12-10', null, null, 'dvet0001', 'New vet expert');
select public.admin_qa_expert_grant('tom.trainer@example.org', 'trainer', 'Tom Example', 'M-555', :'BODY', 'Membership confirmed on the guild''s public register', null, null, null, 'New trainer expert');
select public.admin_qa_expert_grant('xavi@example.org', 'behaviourist', 'Xavi Example', 'B-1', :'BODY', 'Membership confirmed with the guild by email', null, null, null, 'New behaviourist');
select test.expect_error($$ select public.admin_qa_expert_grant('vera.vet@example.org', 'vet', 'Dr Vera Example', '1234567', null, 'RCVS register checked by hand', null, null, null, 'Again') $$, 'already_expert', 'granting twice is refused');
select test.ok((select jsonb_array_length(e) = 3 and (select count(*) from jsonb_array_elements(e) x where x ->> 'state' = 'active') = 3
                       and position('1234567' in e::text) > 0 from (select public.admin_qa_experts() e) y), 'admins see the experts with their evidence and register numbers');
reset role;
-- "today" is London's date, as the functions count (from 23:00 UTC in summer London is already on the next day)
select test.ok((select recheck_by = (now() at time zone 'Europe/London')::date + interval '12 months' and verified_at = (now() at time zone 'Europe/London')::date and directory_ref = 'DVET0001' and granted_by = :'ADM'
                from public.qa_experts where user_id = :'V'), 'verified today, re-check in 12 months, the listing reference tidied');
select test.ok((select count(*) from public.admin_audit where action = 'qa_expert_granted') = 3
               and (select detail ->> 'evidence' from public.admin_audit where action = 'qa_expert_granted' and target_id = :'V'::text) like 'RCVS register%',
  'each grant is in the audit log with the evidence');
set role authenticated;
select test.as_user(:'V');
select test.ok((select m -> 'expert' ->> 'profession' = 'vet' and (m -> 'expert' ->> 'can_answer')::boolean = false
                       and m -> 'expert' -> 'listing' ->> 'url' = 'https://vets.example.test' from (select public.qa_me() m) x), 'Vera is an expert, with her listing as her one link, but cannot answer yet');
select test.expect_error(format('select public.qa_answer_post(%L, %L)', test.id('q1'), 'Make the crate cosy and stay close the first nights.'), 'conflicts_required', 'the conflicts declaration comes first');
select test.expect_error($$ select public.qa_expert_declare(false, null) $$, 'invalid_input', 'declaring interests means saying what they are');
select test.expect_error($$ select public.qa_expert_declare(false, 'Paid by a food brand, see www.example.test') $$, 'contact_details', 'without links');
select test.ok((select (m -> 'expert' ->> 'can_answer')::boolean and m -> 'expert' ->> 'conflicts' = 'Paid talks for a pet food company'
                from (select public.qa_expert_declare(false, 'Paid talks for a pet food company') m) x), 'Vera declares a paid relationship');
select test.expect_error(format('select public.qa_answer_post(%L, %L)', test.id('q1'), 'Book a session with me and we will sort the crate out.'), 'self_promotion', 'no advertising her own business');
select test.expect_error(format('select public.qa_answer_post(%L, %L)', test.id('q1'), 'Message me privately and I will explain the steps.'), 'personal_data', 'no private contact');
select test.expect_error(format('select public.qa_answer_post(%L, %L)', test.id('q1'), 'See https://vets.example.test/crates for the full guide.'), 'contact_details', 'and no links in answers');
insert into test.ids values ('av', public.qa_answer_post(test.id('q1'), 'Make the crate cosy, keep it next to your bed for the first nights, and take him out to toilet before bed.'));
select test.expect_error(format('select public.qa_answer_post(%L, %L)', test.id('q1'), 'A second answer from the same vet.'), 'already_answered', 'one answer per expert per question');
select test.as_user(:'T');
select public.qa_expert_declare(true);
insert into test.ids values ('at', public.qa_answer_post(test.id('q1'), 'Practise short, calm crate sessions in the day with a chew, so night time is familiar.'));
select test.as_user(:'X');
select public.qa_expert_declare(true);
insert into test.ids values ('ax', public.qa_answer_post(test.id('q1'), 'Crying at night is common in the first week; build up time alone slowly.'));
select test.as_user(:'A');
select test.expect_error(format('select public.qa_answer_post(%L, %L)', test.id('q1'), 'I am not an expert but here is my answer.'), 'not_expert', 'only experts answer');
reset role;

\echo '--- 8. the public board'
set role anon;
create temporary table board as select public.qa_board() as b, public.qa_question(test.id('q1')) as q;
reset role;
select test.ok((select jsonb_array_length(b -> 'items') = 1 and b -> 'items' -> 0 ->> 'title' = 'Crate training at night' and (b -> 'items' -> 0 ->> 'answers')::int = 3
                       and b -> 'items' -> 0 -> 'professions' @> '["vet", "trainer", "behaviourist"]' from board), 'the board: the published question with three expert answers');
select test.ok((select position(:'A' in (b::text || q::text)) = 0 and position('Ada' in (b::text || q::text)) = 0 and position('ada@' in (b::text || q::text)) = 0
                from board), 'never who asked: no account id, name or email');
select test.ok((select position('1234567' in q::text) = 0 and position('RCVS register' in q::text) = 0 and position(:'V' in q::text) = 0
                       and position('vera.vet@' in q::text) = 0 from board), 'never the experts'' register numbers, evidence, ids or emails');
select test.ok((select a -> 'expert' ->> 'name' = 'Dr Vera Example' and a -> 'expert' ->> 'profession' = 'vet' and (a -> 'expert' ->> 'verified_on')::date = (now() at time zone 'Europe/London')::date
                       and (a -> 'expert' ->> 'current')::boolean and a -> 'expert' ->> 'conflicts' = 'Paid talks for a pet food company'
                       and a -> 'expert' -> 'listing' ->> 'url' = 'https://vets.example.test'
                from board, jsonb_array_elements(q -> 'answers') a where a ->> 'id' = test.id('av')::text), 'an answer shows the badge: profession, verified on, the declaration, the one link');
select test.ok((select a -> 'expert' ->> 'body' = 'Example Trainers Guild' and (a -> 'expert' ->> 'conflicts_none')::boolean
                from board, jsonb_array_elements(q -> 'answers') a where a ->> 'id' = test.id('at')::text), 'a trainer''s badge names the accepted body');
set role anon;
select test.ok((select jsonb_array_length(b -> 'items') = 1 from (select public.qa_board('training', 'crate') b) x)
               and (select jsonb_array_length(b -> 'items') = 0 from (select public.qa_board('sleep', null) b) x)
               and (select jsonb_array_length(b -> 'items') = 0 from (select public.qa_board(null, '100%_') b) x), 'topic and search filter; % and _ are matched literally');
select test.expect_error($$ select public.qa_board('cooking') $$, 'invalid_input', 'unknown topics are refused');
reset role;

\echo '--- 9. helpful votes'
set role authenticated;
select test.as_user(:'B');
select test.ok((select (v ->> 'helpful')::int = 1 and (v ->> 'voted')::boolean from (select public.qa_vote(test.id('av'), true) v) x), 'Ben finds Vera''s answer helpful');
select test.ok((select (v ->> 'helpful')::int = 1 from (select public.qa_vote(test.id('av'), true) v) x), 'twice counts once');
select test.as_user(:'C');
select public.qa_vote(test.id('av'), true);
select test.ok((select (v ->> 'helpful')::int = 1 and not (v ->> 'voted')::boolean from (select public.qa_vote(test.id('av'), false) v) x), 'Cara changes her mind: the vote is taken back (there is no downvote)');
select test.as_user(:'V');
select test.expect_error(format('select public.qa_vote(%L, true)', test.id('av')), 'own_answer', 'experts cannot vote for themselves');
select test.as_user(:'B');
select test.ok((select q -> 'answers' -> 0 ->> 'id' = test.id('av')::text and (q -> 'answers' -> 0 ->> 'voted')::boolean from (select public.qa_question(test.id('q1')) q) x),
  'the most helpful answer comes first, and Ben sees his vote');
reset role;

\echo '--- 10. reports'
delete from public.scheduled_sends;
set role authenticated;
select test.as_user(:'C');
select test.expect_error(format('select public.qa_report(%L, %L, %L)', test.id('q1'), test.id('ax'), 'rude'), 'invalid_input', 'reasons come from the list');
select public.qa_report(test.id('q1'), test.id('ax'), 'harmful_advice', 'This could make the crying worse');
select test.as_user(:'A');
select test.expect_error(format('select public.qa_withdraw(%L)', test.id('q1')), 'under_review', 'a question with an open report cannot be deleted until a moderator finishes');
reset role;
select test.ok((select kind = 'qa' and reported_user_id = :'X' and qa_question_id = test.id('q1') and qa_answer_id = test.id('ax') and status = 'open'
                from public.reports where reporter_id = :'C'), 'the report is in the shared queue, about the expert who wrote it');
insert into test.ids select 'r1', id from public.reports where reporter_id = :'C';
select test.ok(exists (select 1 from public.scheduled_sends where template = 'moderator_alert' and vars ->> 'qa' = '1'), 'and the moderator gets an alert');
set role authenticated;
select test.as_user(:'MOD');
select test.ok((select r -> 0 ->> 'kind' = 'qa' and r -> 0 -> 'qa' -> 'answer' ->> 'body' like 'Crying at night%' and r -> 0 -> 'qa' -> 'question' ->> 'title' = 'Crate training at night'
                       and r -> 0 -> 'reported' ->> 'first_name' = 'Xavi'
                from (select public.admin_report_queue('open') r) x), 'Reports shows the answer and its question beside the report');
select test.ok((select jsonb_array_length(q) = 1 and (q -> 0 -> 'answers' -> 2 ->> 'open_reports')::int = 1 from (select public.admin_qa_queue('reported') q) x), 'and the Q&A tab lists it as reported');
select test.expect_error(format('select public.admin_report_action(%L, %L, %L)', test.id('r1'), 'hide_qa', ''), 'reason_required', 'hiding needs a reason');
select public.admin_report_action(test.id('r1'), 'hide_qa', 'Advice contradicts the course; asked the expert to rephrase');
reset role;
select test.ok((select hidden and hidden_reason like 'Advice contradicts%' from public.qa_answers where id = test.id('ax'))
               and (select status = 'actioned' and resolution = 'hidden' from public.reports where reporter_id = :'C')
               and exists (select 1 from public.moderation_actions where action = 'hide_qa' and qa_answer_id = test.id('ax') and target_user_id = :'X')
               and exists (select 1 from public.admin_audit where action = 'report_hidden_qa'), '"Hide" from Reports hides the answer, closes the report, and is recorded');
set role anon;
select test.ok((select jsonb_array_length(q -> 'answers') = 2 from (select public.qa_question(test.id('q1')) q) x), 'a hidden answer is off the board');
reset role;
set role authenticated;
select test.as_user(:'MOD');
select public.admin_qa_answer_hide(test.id('ax'), false, 'Rephrased after a word with the expert');
select test.as_user(:'ADM');
select test.expect_error(format('select public.admin_qa_expert_status(%L, %L, %L)', :'X', 'revoked', 'Membership lapsed'), 'confirm_required', 'revoking needs REVOKE typed');
select public.admin_qa_expert_status(:'X', 'suspended', 'Looking into a complaint');
reset role;
set role anon;
select test.ok((select jsonb_array_length(q -> 'answers') = 2 from (select public.qa_question(test.id('q1')) q) x), 'a suspended expert''s answers are off the board');
reset role;
set role authenticated;
select test.as_user(:'X');
select test.expect_error(format('select public.qa_answer_post(%L, %L)', test.id('q1'), 'Another answer while suspended.'), 'not_expert', 'and they cannot answer');
select test.as_user(:'ADM');
select public.admin_qa_expert_status(:'X', 'revoked', 'Membership lapsed with the guild', 'REVOKE');
select test.expect_error(format('select public.admin_qa_expert_status(%L, %L, %L)', :'X', 'active', 'Oops'), 'expert_not_found', 'a revoked expert is not reinstated by a click (grant again with new evidence)');
select test.as_user(:'X');
select test.ok((select m -> 'expert' = 'null'::jsonb from (select public.qa_me() m) x), 'Xavi is no longer an expert');
reset role;
select test.ok(exists (select 1 from public.admin_audit where action = 'qa_expert_suspended') and exists (select 1 from public.admin_audit where action = 'qa_expert_revoked'),
  'suspending and revoking are in the audit log');

-- Lapsed: past the re-check date, the badge says so and no new answers until checked again.
update public.qa_experts set verified_at = current_date - 400, recheck_by = current_date - 1 where user_id = :'T';
set role authenticated;
select test.as_user(:'B');
select test.ok((select not (a -> 'expert' ->> 'current')::boolean from (select public.qa_question(test.id('q1')) q) x, jsonb_array_elements(q -> 'answers') a
                where a ->> 'id' = test.id('at')::text), 'a lapsed expert''s badge is shown as no longer current');
select test.as_user(:'A');
insert into test.ids values ('q2', test.ask('Lead pulling on walks', 'He pulls so hard on the lead that walks are no fun. What can we try?'));
select test.as_user(:'MOD');
select public.admin_qa_decision(test.id('q2'), 'approve', 'Fine');
select test.as_user(:'T');
select test.expect_error(format('select public.qa_answer_post(%L, %L)', test.id('q2'), 'Stop when he pulls and reward a loose lead.'), 'expert_lapsed', 'and cannot answer until checked again');
select test.as_user(:'ADM');
select test.ok((select x ->> 'state' = 'lapsed' from (select public.admin_qa_experts() e) y, jsonb_array_elements(e) x where x ->> 'id' = :'T'), 'admins see them as lapsed');
select public.admin_qa_expert_recheck(:'T', 'Guild register checked again, membership current', null, null, 'Annual re-check');
select test.as_user(:'T');
select test.ok((select public.qa_answer_post(test.id('q2'), 'Stop walking when he pulls, and reward him when the lead is loose.') is not null), 'checked again, Tom can answer');
select test.as_user(:'ADM');
select public.admin_qa_expert_link(:'V', null, 'Practice asked us to remove the link');
reset role;
select test.ok((select directory_ref is null from public.qa_experts where user_id = :'V') and exists (select 1 from public.admin_audit where action = 'qa_expert_link'), 'the profile link can be removed, recorded');
set role authenticated;
select test.as_user(:'ADM');
select test.ok((select jsonb_array_length(a) >= 8 and a::text like '%qa_expert_granted%' and a::text like '%qa_question_approved%' from (select public.admin_qa_audit() a) x),
  'the Q&A audit log lists every decision');
select test.as_user(:'MOD');
select test.expect_error($$ select public.admin_qa_audit() $$, 'not_admin', 'and is for admins');
reset role;

\echo '--- 11. no private messages'
select test.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                           where n.nspname = 'public' and p.proname ~ '(^|_)(message|messages|chat|dm|inbox|conversation)(_|$)'
                             and p.proname !~ '^admin_' and has_function_privilege('authenticated', p.oid, 'execute')),
  'there is no function to send anyone a message (the staff Support inbox is not person to person)');
select test.ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                           where n.nspname = 'public' and c.relkind = 'r' and c.relname ~ '(message|chat|inbox|conversation)'),
  'and no table for messages');

\echo '--- 12. retention'
select test.ok(exists (select 1 from public.retention_settings where item = 'expert_qa' and period is null), 'expert_qa is off until the owner sets a period');
select test.ok((public.run_retention(true) -> 'items' ->> 'expert_qa') = 'off', 'so nothing is deleted');
set role authenticated;
select test.as_user(:'C');
insert into test.ids values ('q3', test.ask('Old question about sleep', 'This one is long ago and has no answers at all.'));
insert into test.ids values ('q4', test.ask('Old question still waiting', 'This one is long ago but still waits for a moderator.'));
select test.as_user(:'MOD');
select public.admin_qa_decision(test.id('q3'), 'approve', 'Fine');
reset role;
update public.qa_questions set created_at = now() - interval '200 days', reviewed_at = now() - interval '200 days', published_at = now() - interval '200 days'
  where id = test.id('q3');
update public.qa_questions set created_at = now() - interval '200 days' where id = test.id('q4');
update public.retention_settings set period = interval '90 days', note = 'test' where item = 'expert_qa';
select test.ok((public.run_retention(true) -> 'items' ->> 'expert_qa')::int = 1, 'the dry run counts the old published question, not the old one still waiting');
update public.qa_questions set created_at = now() - interval '200 days', reviewed_at = now() - interval '200 days', published_at = now() - interval '200 days'
  where id = test.id('q1');
update public.qa_answers set created_at = now() - interval '200 days' where question_id = test.id('q1');
insert into public.reports (reporter_id, reported_user_id, reason, kind, qa_question_id) values (:'B', :'A', 'other', 'qa', test.id('q1'));
update public.retention_control set retention_enabled = true;   -- the switch (0045)
select test.ok((public.run_retention(false) -> 'items' ->> 'expert_qa')::int = 1, 'the run deletes it; q1 has an open report and stays');
update public.retention_control set retention_enabled = false;
select test.ok(not exists (select 1 from public.qa_questions where id = test.id('q3')) and exists (select 1 from public.qa_questions where id = test.id('q1'))
               and exists (select 1 from public.qa_questions where id = test.id('q4')) and exists (select 1 from public.qa_questions where id = test.id('q2')), 'exactly that one');
update public.retention_settings set period = null, note = null where item = 'expert_qa';
update public.reports set status = 'reviewed', resolved_at = now() where kind = 'qa';

\echo '--- 13. download and delete my data'
set role authenticated;
select test.as_user(:'A');
create temporary table ada as select public.export_my_data() as j;
select test.as_user(:'V');
create temporary table vera as select public.export_my_data() as j;
select test.as_user(:'B');
create temporary table ben as select public.export_my_data() as j;
reset role;
select test.ok((select jsonb_array_length(j -> 'expert_qa' -> 'questions') = 3 and j -> 'expert_qa' -> 'expert' = 'null'::jsonb from ada), 'Ada''s download has her three questions (one rejected)');
select test.ok((select position('Dr Vera' in (j -> 'expert_qa')::text) = 0 and position(:'V' in j::text) = 0 from ada), 'and not who answered them');
select test.ok((select j -> 'expert_qa' -> 'expert' ->> 'register_number' = '1234567' and j -> 'expert_qa' -> 'expert' ->> 'evidence' like 'RCVS%'
                       and jsonb_array_length(j -> 'expert_qa' -> 'answers') = 1 and position(:'ADM' in j::text) = 0 from vera),
  'Vera''s has her expert record (what staff recorded about her, not who) and her answer');
select test.ok((select jsonb_array_length(j -> 'expert_qa' -> 'helpful_votes') = 1 and position(:'V' in j::text) = 0 from ben), 'Ben''s has his helpful vote');
set role authenticated;
select test.as_user(:'ADM');
select test.ok((select j ? 'expert_qa' from (select public.admin_export_user(:'V', 'SAR-QA-001') j) x), 'the admin export has the section too');
select test.as_user(:'V');
select public.delete_my_account();
select test.as_user(:'A');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from public.qa_experts where user_id = :'V') and not exists (select 1 from public.qa_answers where expert_id = :'V')
               and not exists (select 1 from public.qa_questions where user_id = :'A'), 'deleting an account removes its expert record, answers and questions');
select test.ok(not exists (select 1 from public.qa_votes where user_id = :'B') and exists (select 1 from public.qa_experts where user_id = :'T')
               and exists (select 1 from auth.users where id = :'B'), 'votes on deleted answers go with them; other people are untouched');

\echo 'expert_qa_check: all passed'
