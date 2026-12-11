-- Trial Run: store readiness. Run after 0001 to 0008 (it uses require_admin(), admin_log() and the consents table).
--
-- What this creates
--   ai_answer_reports    "Report this answer" under each answer from the AI helper (Google Play's AI-generated content
--                        policy). Anyone may report, signed in or not, through report_ai_answer(); only admins
--                        (moderators and admins) can read reports, through admin_ai_reports(), and close them with
--                        admin_ai_report_action(), which is recorded in admin_audit.
--   consents.kind        gains 'ai_helper': the AI helper consent (Apple 5.1.2(i)), recorded with its exact wording when
--                        the person is signed in. Withdrawing adds a row with granted = false, as for the other kinds.
--   review_demo_reset()  for the App Review demo account (docs/store-review.md): puts the demo account's profile and
--                        progress back to a known, part-way state. Only the service role (the email Worker, when the
--                        reviewer signs in with the fixed code) can call it, and it only works for the address passed in,
--                        which the Worker takes from its own settings. Nothing here knows the address or the code.
--
-- Security model (same approach as 0001 to 0008)
--   RLS is on for the new table and it has no policies, so the public and signed-in keys cannot read or write it
--   directly. report_ai_answer() checks the input and rate limits itself.

-- ---------------------------------------------------------------------------------------------------
-- AI helper consent
-- ---------------------------------------------------------------------------------------------------
alter table public.consents drop constraint consents_kind_check;
alter table public.consents add constraint consents_kind_check check (kind in ('marketing', 'terms', 'privacy', 'ai_helper'));


-- ---------------------------------------------------------------------------------------------------
-- Reports about AI answers
-- ---------------------------------------------------------------------------------------------------
create table public.ai_answer_reports (
  id          uuid primary key default gen_random_uuid(),
  reference   text not null unique default public.random_code(8),
  reporter_id uuid default auth.uid() references auth.users (id) on delete set null,
  answer_id   text check (answer_id ~ '^[0-9a-f-]{36}$'),       -- the id the ask Worker gave the answer (also in its log)
  reason      text not null check (reason in ('harmful', 'wrong', 'offensive', 'other')),
  note        text check (char_length(note) <= 500),
  question    text not null check (char_length(btrim(question)) between 1 and 500),
  answer      text not null check (char_length(btrim(answer)) between 1 and 6000),
  safety      text check (safety in ('ok', 'vet', 'emergency')),
  nation      text check (char_length(nation) <= 20),
  status      text not null default 'open' check (status in ('open', 'reviewed', 'actioned')),
  resolved_at timestamptz,
  resolved_by uuid,
  created_at  timestamptz not null default now()
);
create index ai_answer_reports_status_idx on public.ai_answer_reports (status, created_at);
create index ai_answer_reports_reporter_idx on public.ai_answer_reports (reporter_id, created_at);
create unique index ai_answer_reports_once_idx on public.ai_answer_reports (answer_id, coalesce(reporter_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where answer_id is not null;

alter table public.ai_answer_reports enable row level security;
-- No policies: read through admin_ai_reports(), written through report_ai_answer().

-- Report an answer. Returns the reference. Rate limits: 20 a day per signed-in person, 100 an hour from people who are
-- not signed in (all together). Reporting the same answer twice returns the first reference.
-- Errors: invalid_input, too_many_reports, too_many_requests.
create or replace function public.report_ai_answer(p_reason text, p_question text, p_answer text, p_note text default null,
                                                   p_answer_id text default null, p_safety text default null, p_nation text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  aid text := nullif(lower(btrim(coalesce(p_answer_id, ''))), '');
  ref text;
begin
  if p_reason is null or p_reason not in ('harmful', 'wrong', 'offensive', 'other')
     or char_length(btrim(coalesce(p_question, ''))) not between 1 and 500
     or char_length(btrim(coalesce(p_answer, ''))) not between 1 and 6000
     or char_length(coalesce(p_note, '')) > 500
     or (aid is not null and aid !~ '^[0-9a-f-]{36}$')
     or (p_safety is not null and p_safety not in ('ok', 'vet', 'emergency'))
     or char_length(coalesce(p_nation, '')) > 20 then
    raise exception 'invalid_input';
  end if;
  if aid is not null then
    select r.reference into ref from public.ai_answer_reports r
      where r.answer_id = aid and r.reporter_id is not distinct from uid;
    if ref is not null then return ref; end if;
  end if;
  if uid is not null and (select count(*) from public.ai_answer_reports r where r.reporter_id = uid and r.created_at > now() - interval '1 day') >= 20 then
    raise exception 'too_many_reports';
  end if;
  if uid is null and (select count(*) from public.ai_answer_reports r where r.reporter_id is null and r.created_at > now() - interval '1 hour') >= 100 then
    raise exception 'too_many_requests';
  end if;
  insert into public.ai_answer_reports (reporter_id, answer_id, reason, note, question, answer, safety, nation)
    values (uid, aid, p_reason, nullif(btrim(coalesce(p_note, '')), ''), btrim(p_question), btrim(p_answer), p_safety, nullif(btrim(coalesce(p_nation, '')), ''))
    returning reference into ref;
  return ref;
end;
$$;

-- Reports about AI answers, oldest first (p_status: open, closed or all).
create or replace function public.admin_ai_reports(p_status text default 'open')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'reference', r.reference, 'answer_id', r.answer_id, 'reason', r.reason,
      'note', r.note, 'question', r.question, 'answer', r.answer, 'safety', r.safety, 'nation', r.nation,
      'signed_in', r.reporter_id is not null, 'status', r.status, 'created_at', r.created_at, 'resolved_at', r.resolved_at)
      order by r.created_at), '[]'::jsonb)
    from public.ai_answer_reports r
    where coalesce(p_status, 'open') = 'all' or (p_status = 'open' and r.status = 'open') or (p_status = 'closed' and r.status <> 'open'));
end;
$$;

-- Close a report about an AI answer: 'actioned' (for example the prompt or the source list was changed) or
-- 'reviewed' (nothing to do). Recorded in admin_audit with the reason.
create or replace function public.admin_ai_report_action(p_report uuid, p_status text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator', p_reason);
  if p_status is null or p_status not in ('actioned', 'reviewed') then raise exception 'invalid_input'; end if;
  update public.ai_answer_reports r set status = p_status, resolved_at = now(), resolved_by = auth.uid()
    where r.id = p_report and r.status = 'open';
  if not found then raise exception 'not_found'; end if;
  perform public.admin_log('ai_report_' || p_status, 'ai_report', p_report::text, p_reason, '{}'::jsonb);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- App Review demo account
-- ---------------------------------------------------------------------------------------------------
-- Puts the demo account back to a known state: a profile, and progress part-way along the road (the breed matcher
-- done, lessons 1 to 4 done, the first toilet trip done, a named puppy), so a reviewer sees a lived-in app and can
-- carry on from there. Called by the email Worker (service role) each time the reviewer signs in with the fixed code.
-- Returns the account id, or null if no account has that address (create it once in the Supabase dashboard).
create or replace function public.review_demo_reset(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  seed jsonb := jsonb_build_object(
    'v', 1, 'ver', 2, 'view', 'road', 'name', 'Alex', 'nation', 'eng', 'breed', 'lab', 'xp', 120,
    'match', jsonb_build_object('step', 0, 'a', '{}'::jsonb, 'done', true),
    'onboard', jsonb_build_object('done', true, 'step', 'done', 'wee', true),
    'pup', jsonb_build_object('name', 'Biscuit', 'look', 1, 'collar', 'red'),
    'learn', jsonb_build_object('done', jsonb_build_object('1', true, '2', true, '3', true, '4', true)),
    'road', jsonb_build_object('seeded', true));
begin
  if nullif(btrim(coalesce(p_email, '')), '') is null then return null; end if;
  select u.id into uid from auth.users u where lower(u.email) = lower(btrim(p_email));
  if uid is null then return null; end if;
  insert into public.profiles (id, first_name, nation, plans_when, adult_confirmed)
    values (uid, 'Alex', 'eng', 'within 3 months', true)
    on conflict (id) do update set first_name = excluded.first_name, nation = excluded.nation,
      plans_when = excluded.plans_when, adult_confirmed = true;
  insert into public.progress (user_id, state, client_version) values (uid, seed, 1)
    on conflict (user_id) do update set state = excluded.state, client_version = excluded.client_version;
  return uid;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.ai_answer_reports from anon, authenticated;
revoke execute on function public.report_ai_answer(text, text, text, text, text, text, text), public.admin_ai_reports(text),
  public.admin_ai_report_action(uuid, text, text), public.review_demo_reset(text)
  from public, anon, authenticated;
grant execute on function public.report_ai_answer(text, text, text, text, text, text, text) to anon, authenticated;
-- Both check admin_users themselves, so these grants only let an admin's own session in.
grant execute on function public.admin_ai_reports(text), public.admin_ai_report_action(uuid, text, text) to authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.review_demo_reset(text) to service_role;
  end if;
end $$;
