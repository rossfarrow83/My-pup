-- Trial Run: server-side marking of the theory questions (docs/security-review.md, "Certificates").
--
-- Until now the phone drew the questions, marked the answers and then asked issue_certificate() for a check code, which
-- trusted whatever the phone said. Anyone signed in could give themselves a certificate by editing the saved state.
-- This migration moves the theory part of the test to the server:
--
--   test_answer_key       the answer key for the theory questions (dog and cat banks). Readable by no app role: only
--                         these functions use it. Loaded by supabase/answer-key.sql, which scripts/answer-key.mjs
--                         generates from www/content/en/question-bank.json and cat-question-bank.json (CI checks the two
--                         cannot drift). Run that file after this migration, and again whenever the questions change.
--   test_attempts         one row per theory attempt: who, which questions the server drew, when it closes, the answers
--                         and the server's mark. Nobody reads or writes it directly; only the functions below.
--   marking_settings      one row. require_server_marking (default false): once true, issue_certificate() refuses anyone
--                         without a passing server-marked attempt. The owner switches it on with SQL (supabase/README.md)
--                         when the app with the serverMarking flag is live, so older app versions keep working until then.
--   certificates          two new columns: attempt_id (the passing attempt it was issued on) and server_marked.
--                         Existing certificates stay valid, with server_marked = false.
--
--   start_test_attempt(p_bank, p_nation)        signed in. Draws 5 questions per topic (4 topics, 20 in all) on the
--                                               server, preferring a question about the person's own nation, as the
--                                               app does. One open attempt per person: asking again while one is open
--                                               gives the same attempt back (resumed), unless the bank or nation changed
--                                               (then the old one is abandoned). An attempt is open for 60 minutes. At
--                                               most 5 new attempts an hour and 20 a day (too_many_attempts).
--   submit_test_attempt(p_attempt, p_answers)   signed in, own attempt only (anyone else's reads as attempt_not_found).
--                                               p_answers is { "<question id>": <option index> or null }. An answer to a
--                                               question not in the attempt, or an option that does not exist, is refused
--                                               (invalid_answers). Marks with the app's rules (features/test/theory.js):
--                                               pass with at least 17 of 20 and at least 3 of 5 in every topic.
--   issue_certificate(...)                      as in 0001, plus: links the newest passing server-marked attempt (the
--                                               theory score on the certificate is then the server's), and with
--                                               require_server_marking on, refuses without one (server_marking_required).
--   verify_certificate(code)                    as in 0001, plus server_marked, so the public check page can say
--                                               whether the theory answers were marked by Trial Run.
--   marking_export_for(user_id), purge_old_test_attempts()   for subject access and retention; closed to the app.
--
-- What is still trusted: the other two parts of the test (spot the hazards, reading your dog) and the puppy trial run on
-- the phone and are only reported. See docs/security-review.md.
-- Every function pins search_path and is revoked from public, anon and authenticated, then opened to who needs it.

-- ---------------------------------------------------------------------------------------------------
-- The rules, in one place (scripts/answer-key.mjs --check compares them with features/test/theory.js)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.marking_rules()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'blocks', 4,          -- topics: the law, finding a seller, health and food, behaviour and safety
    'per_block', 5,       -- PER_BLOCK
    'total', 20,          -- MC_TOTAL
    'pass_mark', 17,      -- MC_PASS
    'block_pass', 3,      -- MC_BLOCK_PASS
    'minutes', 60,        -- how long an attempt stays open
    'per_hour', 5,        -- new attempts per person per hour
    'per_day', 20         -- and per day
  );
$$;


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.test_answer_key (
  bank        text not null check (bank in ('dog', 'cat')),
  question_id text not null check (char_length(question_id) between 1 and 40),
  block       smallint not null check (block between 0 and 19),
  nation      text check (char_length(nation) <= 20),        -- only drawn for people in this nation; null: everyone
  answer      smallint not null check (answer >= 0),
  options     smallint not null check (options between 2 and 10),
  updated_at  timestamptz not null default now(),
  primary key (bank, question_id),
  check (answer < options)
);
alter table public.test_answer_key enable row level security;
-- No policies: no app role reads the key.

create table public.test_attempts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  bank         text not null check (bank in ('dog', 'cat')),
  nation       text check (char_length(nation) <= 20),
  question_ids text[] not null check (cardinality(question_ids) between 1 and 100),
  started_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  closed_at    timestamptz,
  outcome      text check (outcome in ('submitted', 'expired', 'abandoned')),
  answers      jsonb check (octet_length(answers::text) <= 4000),
  score        smallint,
  blocks       smallint[],
  passed       boolean not null default false,
  check ((closed_at is null) = (outcome is null)),
  check (not passed or outcome = 'submitted')
);
create unique index test_attempts_one_open on public.test_attempts (user_id) where closed_at is null;
create index test_attempts_user_started on public.test_attempts (user_id, started_at desc);
alter table public.test_attempts enable row level security;
-- No policies: attempts are reached only through start_test_attempt() and submit_test_attempt().

create table public.marking_settings (
  id                     boolean primary key default true check (id),   -- exactly one row
  require_server_marking boolean not null default false,
  updated_at             timestamptz not null default now()
);
insert into public.marking_settings default values;
alter table public.marking_settings enable row level security;

alter table public.certificates
  add column attempt_id    uuid references public.test_attempts (id) on delete set null,
  add column server_marked boolean not null default false;

create or replace function public.marking_required()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.require_server_marking from public.marking_settings s limit 1), false);
$$;


-- ---------------------------------------------------------------------------------------------------
-- Start (or resume) an attempt
-- ---------------------------------------------------------------------------------------------------
-- Returns { attempt_id, question_ids, expires_at, resumed }. The ids come in topic order, shuffled within each topic;
-- the app shuffles the options itself (answers are always the index in the content file's opts).
create or replace function public.start_test_attempt(p_bank text default 'dog', p_nation text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  r jsonb := public.marking_rules();
  v_bank text := coalesce(nullif(btrim(p_bank), ''), 'dog');
  v_nation text := nullif(btrim(p_nation), '');
  cur public.test_attempts;
  v_ids text[];
  v_id uuid;
  v_exp timestamptz;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if v_bank not in ('dog', 'cat') or char_length(v_nation) > 20 then raise exception 'invalid_input'; end if;
  -- One person at a time: two starts at once must not both make an attempt.
  perform pg_advisory_xact_lock(hashtextextended('test_attempt:' || uid::text, 0));

  update public.test_attempts a set closed_at = a.expires_at, outcome = 'expired'
    where a.user_id = uid and a.closed_at is null and a.expires_at <= now();

  select * into cur from public.test_attempts a where a.user_id = uid and a.closed_at is null;
  if found then
    if cur.bank = v_bank and cur.nation is not distinct from v_nation then
      return jsonb_build_object('attempt_id', cur.id, 'question_ids', to_jsonb(cur.question_ids),
                                'expires_at', cur.expires_at, 'resumed', true);
    end if;
    update public.test_attempts a set closed_at = now(), outcome = 'abandoned' where a.id = cur.id;
  end if;

  if (select count(*) from public.test_attempts a where a.user_id = uid and a.started_at > now() - interval '1 hour') >= (r->>'per_hour')::integer
     or (select count(*) from public.test_attempts a where a.user_id = uid and a.started_at > now() - interval '1 day') >= (r->>'per_day')::integer then
    raise exception 'too_many_attempts';
  end if;

  select array_agg(q.question_id order by q.block, q.shuffle) into v_ids
  from (
    select k.question_id, k.block, random() as shuffle,
           row_number() over (partition by k.block order by (k.nation is not null) desc, random()) as n
    from public.test_answer_key k
    where k.bank = v_bank and (k.nation is null or k.nation = v_nation)
  ) q
  where q.n <= (r->>'per_block')::integer;
  -- An empty or partial key (answer-key.sql not run, or a topic short of questions) cannot make a fair test.
  if coalesce(cardinality(v_ids), 0) <> (r->>'total')::integer
     or (select count(distinct k.block) from public.test_answer_key k where k.bank = v_bank) <> (r->>'blocks')::integer then
    raise exception 'marking_unavailable';
  end if;

  insert into public.test_attempts (user_id, bank, nation, question_ids, expires_at)
    values (uid, v_bank, v_nation, v_ids, now() + make_interval(mins => (r->>'minutes')::integer))
    returning id, expires_at into v_id, v_exp;
  return jsonb_build_object('attempt_id', v_id, 'question_ids', to_jsonb(v_ids), 'expires_at', v_exp, 'resumed', false);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Submit an attempt's answers and mark them
-- ---------------------------------------------------------------------------------------------------
-- Returns { attempt_id, score, total, blocks (correct per topic, in topic order), passed, pass_mark, block_pass, per_block }.
create or replace function public.submit_test_attempt(p_attempt uuid, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  r jsonb := public.marking_rules();
  a public.test_attempts;
  k public.test_answer_key;
  v_key text;
  v_val jsonb;
  v_qid text;
  v_score integer := 0;
  v_blocks smallint[];
  v_passed boolean;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_attempt is null then raise exception 'attempt_not_found'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or octet_length(p_answers::text) > 4000 then
    raise exception 'invalid_answers';
  end if;

  -- Someone else's attempt reads exactly like one that does not exist.
  select * into a from public.test_attempts t where t.id = p_attempt and t.user_id = uid for update;
  if not found then raise exception 'attempt_not_found'; end if;
  if a.closed_at is not null then raise exception 'attempt_closed'; end if;
  if a.expires_at <= now() then raise exception 'attempt_expired'; end if;

  -- Every answer must be to a question in this attempt, and an option that exists (or null: not answered).
  for v_key, v_val in select e.key, e.value from jsonb_each(p_answers) e loop
    if not (v_key = any (a.question_ids)) then raise exception 'invalid_answers'; end if;
    if jsonb_typeof(v_val) = 'null' then continue; end if;
    select * into k from public.test_answer_key x where x.bank = a.bank and x.question_id = v_key;
    if jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}') !~ '^[0-9]{1,2}$'
       or (found and (v_val #>> '{}')::integer >= k.options) then
      raise exception 'invalid_answers';
    end if;
  end loop;

  v_blocks := array_fill(0::smallint, array[(r->>'blocks')::integer]);
  foreach v_qid in array a.question_ids loop
    select * into k from public.test_answer_key x where x.bank = a.bank and x.question_id = v_qid;
    -- A question removed from the key since the attempt started counts as wrong.
    if found and jsonb_typeof(p_answers -> v_qid) = 'number' and (p_answers ->> v_qid)::integer = k.answer then
      v_score := v_score + 1;
      if k.block < cardinality(v_blocks) then v_blocks[k.block + 1] := v_blocks[k.block + 1] + 1; end if;
    end if;
  end loop;
  v_passed := v_score >= (r->>'pass_mark')::integer
              and (select bool_and(b >= (r->>'block_pass')::integer) from unnest(v_blocks) b);

  update public.test_attempts t
    set closed_at = now(), outcome = 'submitted', answers = p_answers, score = v_score, blocks = v_blocks, passed = v_passed
    where t.id = a.id;

  return jsonb_build_object('attempt_id', a.id, 'score', v_score, 'total', cardinality(a.question_ids), 'blocks', to_jsonb(v_blocks),
                            'passed', v_passed, 'pass_mark', (r->>'pass_mark')::integer, 'block_pass', (r->>'block_pass')::integer,
                            'per_block', (r->>'per_block')::integer);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Certificates: issued against a passing server-marked attempt
-- ---------------------------------------------------------------------------------------------------
-- Same signature and errors as 0001 (older app versions keep calling it the same way), plus server_marking_required.
create or replace function public.issue_certificate(p_first_name text, p_nation text, p_parts jsonb default '{}'::jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  att record;
  v_parts jsonb := coalesce(p_parts, '{}'::jsonb);
  new_code text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if nullif(btrim(p_first_name), '') is null then raise exception 'name_required'; end if;
  if (select count(*) from public.certificates c where c.user_id = uid) >= 50 then
    raise exception 'too_many_certificates';
  end if;
  select t.id, t.score, t.total into att
    from (select a.id, a.score, cardinality(a.question_ids) as total, a.closed_at
          from public.test_attempts a where a.user_id = uid and a.passed) t
    order by t.closed_at desc limit 1;
  if att.id is null and public.marking_required() then raise exception 'server_marking_required'; end if;
  if jsonb_typeof(v_parts) <> 'object' then v_parts := '{}'::jsonb; end if;
  if att.id is not null then
    -- The theory score is the server's, whatever the app sent.
    v_parts := v_parts || jsonb_build_object('mc', att.score, 'mc_total', att.total, 'mc_marked', 'server');
  end if;
  insert into public.certificates (user_id, first_name, nation, parts, attempt_id, server_marked)
    values (uid, left(btrim(p_first_name), 40), left(p_nation, 20), v_parts, att.id, att.id is not null)
    returning code into new_code;
  return new_code;
end;
$$;

-- The public check, as 0001, plus server_marked. The return type changes, so it is dropped and made again.
drop function public.verify_certificate(text);
create function public.verify_certificate(code text)
returns table (first_initial text, nation text, issued_at timestamptz, valid boolean, server_marked boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with hit as (
    select upper(left(c.first_name, 1)) as first_initial, c.nation, c.issued_at, not c.revoked as valid, c.server_marked
    from public.certificates c
    where c.code = public.normalise_code(verify_certificate.code)
  )
  select * from hit
  union all
  select null::text, null::text, null::timestamptz, false, false where not exists (select 1 from hit);
$$;


-- ---------------------------------------------------------------------------------------------------
-- Subject access and retention (closed to the app)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.marking_export_for(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('started_at', a.started_at, 'closed_at', a.closed_at, 'outcome', a.outcome,
           'bank', a.bank, 'nation', a.nation, 'question_ids', a.question_ids, 'answers', a.answers, 'score', a.score,
           'blocks', a.blocks, 'passed', a.passed) order by a.started_at), '[]'::jsonb)
  from public.test_attempts a where a.user_id = p_uid;
$$;

-- Attempts older than 24 months go, except those a certificate was issued on (the certificate's proof).
create or replace function public.purge_old_test_attempts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  delete from public.test_attempts a
    where a.started_at < now() - interval '24 months'
      and not exists (select 1 from public.certificates c where c.attempt_id = a.id);
  get diagnostics n = row_count;
  return n;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.test_answer_key, public.test_attempts, public.marking_settings from public, anon, authenticated;

revoke execute on function public.marking_rules(), public.marking_required(), public.start_test_attempt(text, text),
  public.submit_test_attempt(uuid, jsonb), public.issue_certificate(text, text, jsonb), public.verify_certificate(text),
  public.marking_export_for(uuid), public.purge_old_test_attempts()
  from public, anon, authenticated;

grant execute on function public.start_test_attempt(text, text)       to authenticated;
grant execute on function public.submit_test_attempt(uuid, jsonb)     to authenticated;
grant execute on function public.issue_certificate(text, text, jsonb) to authenticated;
grant execute on function public.verify_certificate(text)             to anon, authenticated;

-- Optional nightly clean-up, like the others (needs pg_cron):
-- select cron.schedule('trialrun-test-attempts', '41 3 * * *', $$ select public.purge_old_test_attempts(); $$);
