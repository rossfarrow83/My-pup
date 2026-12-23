-- Checks 0017_server_marking.sql on a local PostgreSQL: the answer key is unreadable by the app, attempts are drawn,
-- marked and time-boxed on the server with the app's pass rules (17 of 20, at least 3 of 5 in every topic), answers to
-- other questions and other people's attempts are refused, attempts are rate limited, and certificates need a passing
-- server-marked attempt once require_server_marking is on (existing certificates and the old flow keep working).
-- Run with supabase/tests/run.sh (it loads supabase-shim.sql, every migration, word-filter.sql and answer-key.sql).
-- Every check raises an error when it fails, so the script stops at the first problem.

\set ON_ERROR_STOP 1
\set QUIET 1
\set A '0d000000-0000-0000-0000-0000000000a1'
\set B '0d000000-0000-0000-0000-0000000000b2'
\set C '0d000000-0000-0000-0000-0000000000c3'
\set D '0d000000-0000-0000-0000-0000000000d4'
\set E '0d000000-0000-0000-0000-0000000000e5'
\set S '0d000000-0000-0000-0000-0000000000f6'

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
-- Answers for an attempt (run as the superuser, who can read the key): right, except wrong[b] wrong ones in topic b.
create function test.answers(p_attempt uuid, wrong integer[]) returns jsonb language plpgsql as $$
declare a public.test_attempts; k public.test_answer_key; q text; out jsonb := '{}'; left_wrong integer[] := wrong;
begin
  select * into a from public.test_attempts where id = p_attempt;
  foreach q in array a.question_ids loop
    select * into k from public.test_answer_key where bank = a.bank and question_id = q;
    if left_wrong[k.block + 1] > 0 then
      out := out || jsonb_build_object(q, (k.answer + 1) % k.options);
      left_wrong[k.block + 1] := left_wrong[k.block + 1] - 1;
    else
      out := out || jsonb_build_object(q, k.answer);
    end if;
  end loop;
  return out;
end $$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'A', 'ann@example.com'), (:'B', 'bob@example.com'), (:'C', 'cat@example.com'),
  (:'D', 'dee@example.com'), (:'E', 'eve@example.com'), (:'S', 'sco@example.com');

\echo '--- the answer key'
select test.ok((select count(*) from public.test_answer_key where bank = 'dog') = 34 and (select count(*) from public.test_answer_key where bank = 'cat') = 32,
  'answer-key.sql loads both banks (34 dog and 32 cat questions)');
select test.ok(not has_table_privilege(r, t, p), format('%s cannot %s %s', r, p, t))
  from unnest(array['anon', 'authenticated']) r, unnest(array['public.test_answer_key', 'public.test_attempts', 'public.marking_settings']) t,
       unnest(array['select', 'insert', 'update', 'delete']) p;
select test.ok(not has_table_privilege(r, 'public.certificates', p), format('%s cannot %s certificates directly', r, p))
  from unnest(array['anon', 'authenticated']) r, unnest(array['insert', 'update', 'delete']) p;
select test.ok(not has_function_privilege(r, f, 'execute'), format('%s cannot run %s', r, f))
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public.marking_rules()', 'public.marking_required()', 'public.marking_export_for(uuid)', 'public.purge_old_test_attempts()']) f;
select test.ok(not has_function_privilege('anon', f, 'execute'), 'the public key cannot run ' || f)
  from unnest(array['public.start_test_attempt(text, text)', 'public.submit_test_attempt(uuid, jsonb)', 'public.issue_certificate(text, text, jsonb)']) f;
select test.ok(has_function_privilege('anon', 'public.verify_certificate(text)', 'execute'), 'the public key can still check a certificate');

set role authenticated;
select test.as_user(:'A');
select test.expect_error('select * from public.test_answer_key', '42501', 'a signed-in person cannot read the answer key');
select test.expect_error('select * from public.test_attempts', '42501', 'nor anyone''s attempts directly');
select test.expect_error('update public.marking_settings set require_server_marking = false', '42501', 'nor switch server marking off');
reset role;
set role anon;
select test.as_user('');
select test.expect_error('select * from public.test_answer_key', '42501', 'the public key cannot read the answer key');
select test.expect_error($$select public.start_test_attempt('dog', 'eng')$$, '42501', 'nor start an attempt');
reset role;

\echo '--- drawing an attempt'
set role authenticated;
select test.as_user('');
select test.expect_error($$select public.start_test_attempt('dog', 'eng')$$, 'not_signed_in', 'signed out: no attempt');
select test.as_user(:'A');
select test.expect_error($$select public.start_test_attempt('horse', 'eng')$$, 'invalid_input', 'only the dog and cat banks');
select public.start_test_attempt('dog', 'eng') as a1 \gset
reset role;
select test.ok(jsonb_array_length((:'a1'::jsonb)->'question_ids') = 20, '20 questions are drawn');
select test.ok((select count(distinct q) from jsonb_array_elements_text((:'a1'::jsonb)->'question_ids') q) = 20, 'all different');
select test.ok((select bool_and(n = 5) from (select count(*) n from jsonb_array_elements_text((:'a1'::jsonb)->'question_ids') q
  join public.test_answer_key k on k.bank = 'dog' and k.question_id = q group by k.block) x)
  and (select count(distinct k.block) from jsonb_array_elements_text((:'a1'::jsonb)->'question_ids') q join public.test_answer_key k on k.bank = 'dog' and k.question_id = q) = 4,
  '5 from each of the 4 topics');
select test.ok(not exists (select 1 from jsonb_array_elements_text((:'a1'::jsonb)->'question_ids') q
  join public.test_answer_key k on k.bank = 'dog' and k.question_id = q where k.nation is not null), 'no question about another nation');
select test.ok(((:'a1'::jsonb)->>'resumed')::boolean = false and ((:'a1'::jsonb)->>'expires_at')::timestamptz between now() + interval '59 minutes' and now() + interval '61 minutes',
  'a new attempt, open for 60 minutes');
set role authenticated;
select test.as_user(:'A');
select test.ok((public.start_test_attempt('dog', 'eng')) - 'resumed' = (:'a1'::jsonb) - 'resumed'
  and (public.start_test_attempt('dog', 'eng')->>'resumed')::boolean, 'asking again resumes the same attempt with the same questions');
select test.as_user(:'S');
select public.start_test_attempt('dog', 'sco') as s1 \gset
reset role;
select test.ok(exists (select 1 from jsonb_array_elements_text((:'s1'::jsonb)->'question_ids') q
  join public.test_answer_key k on k.bank = 'dog' and k.question_id = q where k.nation = 'sco'), 'someone in Scotland always gets the Scottish law question');
select test.ok((select count(*) from public.test_attempts where user_id = :'A' and closed_at is null) = 1, 'one open attempt per person');

\echo '--- marking'
select test.answers(((:'a1'::jsonb)->>'attempt_id')::uuid, '{0,0,0,0}') as ans_all \gset
set role authenticated;
select test.as_user(:'B');
select test.expect_error(format('select public.submit_test_attempt(%L, %L)', (:'a1'::jsonb)->>'attempt_id', :'ans_all'), 'attempt_not_found',
  'nobody can submit someone else''s attempt');
select test.as_user(:'A');
select test.expect_error(format('select public.submit_test_attempt(%L, %L)', (:'a1'::jsonb)->>'attempt_id', (:'ans_all'::jsonb) || '{"zz9": 0}'), 'invalid_answers',
  'an answer to a question not in the attempt is refused');
select test.expect_error(format('select public.submit_test_attempt(%L, %L)', (:'a1'::jsonb)->>'attempt_id',
  (:'ans_all'::jsonb) || jsonb_build_object((:'a1'::jsonb)->'question_ids'->>0, 4)), 'invalid_answers', 'an option that does not exist is refused');
select test.expect_error(format('select public.submit_test_attempt(%L, %L)', (:'a1'::jsonb)->>'attempt_id',
  (:'ans_all'::jsonb) || jsonb_build_object((:'a1'::jsonb)->'question_ids'->>0, 1.5)), 'invalid_answers', 'so is a fraction');
select test.expect_error(format('select public.submit_test_attempt(%L, %L)', (:'a1'::jsonb)->>'attempt_id',
  (:'ans_all'::jsonb) || jsonb_build_object((:'a1'::jsonb)->'question_ids'->>0, '1')), 'invalid_answers', 'and text');
select test.expect_error(format('select public.submit_test_attempt(%L, %L)', (:'a1'::jsonb)->>'attempt_id', '[0, 1, 2]'), 'invalid_answers',
  'answers must be an object of question ids');
select test.expect_error(format('select public.submit_test_attempt(%L, %L)', gen_random_uuid(), :'ans_all'), 'attempt_not_found', 'an unknown attempt');
select public.submit_test_attempt(((:'a1'::jsonb)->>'attempt_id')::uuid, :'ans_all') as r1 \gset
select test.ok((:'r1'::jsonb)->>'score' = '20' and (:'r1'::jsonb)->>'total' = '20' and (:'r1'::jsonb)->'blocks' = '[5, 5, 5, 5]'
  and ((:'r1'::jsonb)->>'passed')::boolean, 'all right: 20 of 20, 5 in every topic, passed');
select test.expect_error(format('select public.submit_test_attempt(%L, %L)', (:'a1'::jsonb)->>'attempt_id', :'ans_all'), 'attempt_closed',
  'an attempt is marked once');
reset role;
select test.ok((select outcome = 'submitted' and passed and score = 20 and answers = :'ans_all'::jsonb from public.test_attempts
  where id = ((:'a1'::jsonb)->>'attempt_id')::uuid), 'the mark and the answers are kept on the attempt');

-- Pass rules, person C: one attempt each, built with a number of wrong answers per topic.
\echo '--- the pass rules'
create function test.mark(who text, wrong integer[]) returns jsonb language plpgsql as $$
declare s jsonb; ans jsonb; r jsonb;
begin
  perform test.as_user(who);
  set local role authenticated;
  s := public.start_test_attempt('dog', 'eng');
  reset role;
  ans := test.answers((s->>'attempt_id')::uuid, wrong);
  set local role authenticated;
  r := public.submit_test_attempt((s->>'attempt_id')::uuid, ans);
  reset role;
  return r;
end $$;
savepoint pass_rules;
select test.ok((select (r->>'score')::int = 17 and (r->>'passed')::boolean and r->'blocks' = '[5, 5, 4, 3]' from test.mark(:'C', '{0,0,1,2}') r),
  '17 of 20 with at least 3 in every topic passes');
select test.ok((select (r->>'score')::int = 16 and not (r->>'passed')::boolean from test.mark(:'C', '{0,1,1,2}') r),
  '16 of 20 does not');
select test.ok((select (r->>'score')::int = 17 and not (r->>'passed')::boolean and r->'blocks' = '[5, 5, 5, 2]' from test.mark(:'C', '{0,0,0,3}') r),
  '17 of 20 with only 2 in one topic does not (at least 3 of 5 in every topic)');
select test.ok((select (r->>'score')::int = 0 and not (r->>'passed')::boolean from test.mark(:'C', '{5,5,5,5}') r), 'all wrong: 0');
release savepoint pass_rules;
-- Unanswered questions count as wrong.
set role authenticated;
select test.as_user(:'C');
select public.start_test_attempt('dog', 'eng') as c5 \gset
select test.ok((select (r->>'score')::int = 0 and r->'blocks' = '[0, 0, 0, 0]' from public.submit_test_attempt(((:'c5'::jsonb)->>'attempt_id')::uuid, '{}') r),
  'no answers: 0 of 20');
reset role;

\echo '--- time box and rate limit'
set role authenticated;
select test.as_user(:'C');
select test.expect_error($$select public.start_test_attempt('dog', 'eng')$$, 'too_many_attempts', 'at most 5 new attempts an hour');
reset role;
update public.test_attempts set started_at = started_at - interval '2 hours', expires_at = expires_at - interval '2 hours' where user_id = :'C';
set role authenticated;
select test.as_user(:'C');
select public.start_test_attempt('dog', 'eng') as c6 \gset
select test.ok(((:'c6'::jsonb)->>'resumed')::boolean = false, 'an hour later, a new attempt');
reset role;
update public.test_attempts set expires_at = now() - interval '1 second' where id = ((:'c6'::jsonb)->>'attempt_id')::uuid;
select test.answers(((:'c6'::jsonb)->>'attempt_id')::uuid, '{0,0,0,0}') as ans6 \gset
set role authenticated;
select test.as_user(:'C');
select test.expect_error(format('select public.submit_test_attempt(%L, %L)', (:'c6'::jsonb)->>'attempt_id', :'ans6'), 'attempt_expired',
  'answers after the time is up are refused');
select public.start_test_attempt('dog', 'eng') as c7 \gset
reset role;
select test.ok((select outcome = 'expired' and not passed from public.test_attempts where id = ((:'c6'::jsonb)->>'attempt_id')::uuid)
  and ((:'c7'::jsonb)->>'attempt_id') <> ((:'c6'::jsonb)->>'attempt_id'), 'the expired attempt is closed and a new one drawn');
-- Switching bank abandons the open attempt (and counts as a new one).
set role authenticated;
select test.as_user(:'C');
select public.start_test_attempt('cat', 'eng') as c8 \gset
reset role;
select test.ok((select outcome = 'abandoned' from public.test_attempts where id = ((:'c7'::jsonb)->>'attempt_id')::uuid)
  and exists (select 1 from jsonb_array_elements_text((:'c8'::jsonb)->'question_ids') q join public.test_answer_key k on k.bank = 'cat' and k.question_id = q),
  'starting the kitten test abandons the open dog attempt and draws cat questions');
insert into public.test_attempts (user_id, bank, nation, question_ids, started_at, expires_at, closed_at, outcome)
  select :'C', 'dog', 'eng', '{l1}', now() - interval '3 hours', now() - interval '2 hours', now() - interval '2 hours', 'abandoned' from generate_series(1, 14);
set role authenticated;
select test.as_user(:'C');
select test.ok((public.start_test_attempt('cat', 'eng')->>'resumed')::boolean, 'resuming the open attempt is never limited');
select test.expect_error($$select public.start_test_attempt('dog', 'eng')$$, 'too_many_attempts', 'and at most 20 a day');
reset role;

\echo '--- certificates'
-- With require_server_marking off (the default), the 0001 flow works as before, and says whether it was server-marked.
set role authenticated;
select test.as_user(:'D');
select public.issue_certificate('Dee', 'eng', '{"mc": 18, "hz": 6, "rd": 12}') as cert_d \gset
select test.ok((select not server_marked and attempt_id is null and parts = '{"mc": 18, "hz": 6, "rd": 12}' from public.certificates where code = :'cert_d'),
  'with server marking not required, a certificate is issued as before, marked as not server-marked');
select test.as_user(:'A');
select public.issue_certificate('Ann', 'eng', '{"mc": 3, "hz": 6, "rd": 12}') as cert_a0 \gset
select test.ok((select server_marked and attempt_id = ((:'a1'::jsonb)->>'attempt_id')::uuid and (parts->>'mc')::int = 20 and parts->>'hz' = '6'
  from public.certificates where code = :'cert_a0'), 'with a passing attempt it is linked, and the theory score is the server''s, not the app''s');
reset role;
select test.ok(not ((test.mark(:'E', '{5,5,5,5}'))->>'passed')::boolean, 'Eve fails her attempt');
update public.marking_settings set require_server_marking = true;
set role authenticated;
select test.as_user(:'D');
select test.expect_error($$select public.issue_certificate('Dee', 'eng', '{"mc": 20}')$$, 'server_marking_required',
  'once required: no certificate without a passing server-marked attempt');
select test.as_user(:'E');
select test.expect_error($$select public.issue_certificate('Eve', 'eng', '{"mc": 20}')$$, 'server_marking_required',
  'failed attempts do not count');
select test.expect_error($$insert into public.certificates (user_id, first_name, server_marked) values (auth.uid(), 'Eve', true)$$, '42501',
  'and a certificate cannot be inserted directly');
select test.expect_error(format($$update public.certificates set server_marked = true where code = %L$$, :'cert_d'), '42501',
  'nor marked as server-marked');
select test.as_user(:'A');
select public.issue_certificate('Ann', 'eng', '{}') as cert_a \gset
select test.ok((select server_marked from public.certificates where code = :'cert_a'), 'with a passing attempt it is issued');
reset role;
set role anon;
select test.as_user('');
select test.ok((select valid and server_marked and first_initial = 'A' from public.verify_certificate(:'cert_a')), 'the public check says it was server-marked');
select test.ok((select valid and not server_marked from public.verify_certificate(:'cert_d')), 'a certificate issued before stays valid, shown as not server-marked');
select test.ok((select not valid and not server_marked and first_initial is null from public.verify_certificate('NOPE12345678')), 'an unknown code: not valid');
reset role;
update public.certificates set revoked = true where code = :'cert_a0';
set role anon;
select test.ok((select not valid from public.verify_certificate(:'cert_a0')), 'revoking still works');
reset role;

\echo '--- the key must be loaded'
savepoint key_loaded;
delete from public.test_answer_key where bank = 'cat' and block = 3;
set local role authenticated;
select test.as_user(:'B');
select test.expect_error($$select public.start_test_attempt('cat', 'eng')$$, 'marking_unavailable', 'a missing topic in the key: no unfair test');
rollback to savepoint key_loaded;
release savepoint key_loaded;

\echo '--- retention and account deletion'
update public.test_attempts set started_at = now() - interval '25 months' where user_id in (:'A', :'C');
select test.ok(public.purge_old_test_attempts() > 0, 'old attempts are purged');
select test.ok(exists (select 1 from public.test_attempts where id = ((:'a1'::jsonb)->>'attempt_id')::uuid)
  and not exists (select 1 from public.test_attempts where user_id = :'C'), 'except those a certificate was issued on');
select test.ok(jsonb_array_length(public.marking_export_for(:'A')) = 1, 'the subject access export lists a person''s attempts');
set role authenticated;
select test.as_user(:'A');
select public.delete_my_account();
reset role;
select test.ok(not exists (select 1 from public.test_attempts where user_id = :'A'), 'deleting the account deletes its attempts');

\echo 'All server marking checks passed.'
