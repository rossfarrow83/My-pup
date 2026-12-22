-- Trial Run: the closed pilot's entry and exit surveys in the app (pilotSurveys flag, with pilot; docs/pilot-surveys.md).
-- Runs after 0001 to 0042 (it needs 0018's pilot tables and report, 0005's admin roles and audit log, 0014's
-- analytics_catalogue and 0021's user_data_export). Checked by supabase/tests/pilot_surveys_check.sql.
--
-- What this creates
--   pilot_survey_responses   one row per person per survey (entry, exit), sent by the app when the person presses
--                            Finish while signed in. Choices (answers), free text (free_text, kept apart so it can be
--                            left out of every count and export) and the exit survey's E14 answer (quote_consent: may we
--                            quote what you wrote, without your name: 'yes' or 'no', or null when skipped) as its own
--                            column. The pilot group is filled in from pilot_members when the row is saved.
--   pilot_survey_valid()     the answers each question may take (the same lists as
--                            www/js/app/features/pilotsurveys/questions.js); a row with anything else is refused.
--   pilot_survey_purge()     deletes rows older than 12 months (an ASSUMPTION, as for pilot feedback: legal item P140),
--                            run whenever a row is saved.
--   admin_pilot_surveys()    admins: every row's choices and pilot group, with a respondent number that pairs one
--                            person's entry and exit rows inside one answer (never the account id); never free text.
--   admin_pilot_survey_quotes(reason)   admins: free text, ONLY from exit surveys whose E14 answer is 'yes'; with a
--                            reason, recorded in the audit log.
--   admin_pilot_survey_export(kind, rows, reason)   records a CSV download (made in the browser) in the audit log.
--   admin_pilot_report()     (0018) gains a "surveys" section: entry, exit and both, per pilot group (counts only).
--   user_data_export()       (0021) gains a "pilot_surveys" section: the person's own rows, free text included.
--
-- Row-level security: people insert, read and delete only their own rows, and may insert only while their account is
-- in a pilot group; admins (not moderators) read every row, as for pilot feedback (0018); the public key has no access.
-- People cannot change a row once sent (no update grant): they delete it and, if they want, answer again.
-- Usage statistics: survey_shown, survey_started and survey_completed carry the survey and its number of questions
-- only (catalogue below); answers and free text never go there.


-- ---------------------------------------------------------------------------------------------------
-- The answers a survey may hold
-- ---------------------------------------------------------------------------------------------------
-- True when every answer is one the question offers, every free-text field belongs to the survey and is at most 1,000
-- characters, and quote_consent is only on the exit survey. Questions not answered are simply absent.
create or replace function public.pilot_survey_valid(p_survey text, p_answers jsonb, p_free jsonb, p_quote text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  v jsonb;
  r text;
  likely constant text[] := array['definitely', 'probably', 'not_sure', 'probably_not', 'definitely_not'];
  topics constant text[] := array['toilet', 'nights', 'alone', 'body', 'vet', 'safe'];
  parts constant text[] := array['lessons', 'sim', 'test', 'plate', 'clips'];
  courses constant text[] := array['puppy', 'kitten', 'rescue'];
  free_keys text[];
begin
  if p_survey is null or p_survey not in ('entry', 'exit') then return false; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or p_free is null or jsonb_typeof(p_free) <> 'object' then return false; end if;
  if p_quote is not null and (p_survey <> 'exit' or p_quote not in ('yes', 'no')) then return false; end if;
  free_keys := case p_survey when 'entry' then array['S3_which', 'S4', 'S5'] else array['E3_other', 'E7', 'E11', 'E12', 'E13'] end;
  for k, v in select e.key, e.value from jsonb_each(p_free) e loop
    if not (k = any (free_keys)) or jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') not between 1 and 1000 then return false; end if;
  end loop;
  for k, v in select e.key, e.value from jsonb_each(p_answers) e loop
    if p_survey = 'entry' then
      if k = 'S1' then if not (jsonb_typeof(v) = 'string' and (v #>> '{}') = any (courses)) then return false; end if;
      elsif k in ('S2', 'S3') then if not (jsonb_typeof(v) = 'string' and (v #>> '{}') in ('no', 'yes')) then return false; end if;
      elsif k = 'S2_days' then if not (jsonb_typeof(v) = 'number' and (v #>> '{}') ~ '^\d{1,4}$' and (v #>> '{}')::integer <= 3650) then return false; end if;
      elsif k = 'S6' then
        if jsonb_typeof(v) <> 'object' then return false; end if;
        for r in select jsonb_object_keys(v) loop
          if not (r = any (topics)) or jsonb_typeof(v -> r) <> 'number' or (v ->> r) not in ('1', '2', '3', '4', '5') then return false; end if;
        end loop;
      else return false;
      end if;
    else
      if k = 'E1' then if not (jsonb_typeof(v) = 'string' and (v #>> '{}') = any (courses)) then return false; end if;
      elsif k = 'E2' then if not (jsonb_typeof(v) = 'string' and (v #>> '{}') in ('all', 'most', 'half', 'little', 'hardly')) then return false; end if;
      elsif k = 'E3' then if not (jsonb_typeof(v) = 'string' and (v #>> '{}') in ('time', 'interest', 'broken', 'pet_home', 'expected', 'other')) then return false; end if;
      elsif k in ('E5', 'E8') then if not (jsonb_typeof(v) = 'string' and (v #>> '{}') = any (likely)) then return false; end if;
      elsif k = 'E9' then if not (jsonb_typeof(v) = 'string' and ((v #>> '{}') = any (likely) or (v #>> '{}') = 'only_one')) then return false; end if;
      elsif k = 'E10' then if not (jsonb_typeof(v) = 'string' and (v #>> '{}') in ('learner', 'household', 'neither')) then return false; end if;
      elsif k = 'E4' then
        if jsonb_typeof(v) <> 'object' then return false; end if;
        for r in select jsonb_object_keys(v) loop
          if not (r = any (parts)) or not ((jsonb_typeof(v -> r) = 'number' and (v ->> r) in ('1', '2', '3', '4', '5'))
                                          or (jsonb_typeof(v -> r) = 'string' and (v ->> r) = 'not_tried')) then return false; end if;
        end loop;
      elsif k = 'E6' then
        if jsonb_typeof(v) <> 'object' then return false; end if;
        for r in select jsonb_object_keys(v) loop
          if not (r = any (topics)) or jsonb_typeof(v -> r) <> 'number' or (v ->> r) not in ('1', '2', '3', '4', '5') then return false; end if;
        end loop;
      else return false;   -- E14 is quote_consent, never an answer
      end if;
    end if;
  end loop;
  return true;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The table
-- ---------------------------------------------------------------------------------------------------
create table public.pilot_survey_responses (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  cohort_id     uuid references public.pilot_cohorts (id) on delete set null,   -- set from pilot_members when saved
  survey        text not null check (survey in ('entry', 'exit')),
  answers       jsonb not null default '{}'::jsonb,
  free_text     jsonb not null default '{}'::jsonb,
  quote_consent text check (quote_consent in ('yes', 'no')),
  locale        text not null default 'en' check (locale ~ '^[a-z]{2}$'),
  started_at    timestamptz,
  completed_at  timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (user_id, survey),
  check (octet_length(answers::text) <= 4000 and octet_length(free_text::text) <= 30000),
  check (public.pilot_survey_valid(survey, answers, free_text, quote_consent))
);
create index pilot_survey_responses_cohort_idx on public.pilot_survey_responses (cohort_id, survey);
create index pilot_survey_responses_created_idx on public.pilot_survey_responses (created_at);

-- When a row is saved: the account and pilot group come from the server, not the app; the times are kept sensible.
create or replace function public.pilot_survey_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.user_id := coalesce(auth.uid(), new.user_id);
  new.cohort_id := (select m.cohort_id from public.pilot_members m where m.user_id = new.user_id);
  new.created_at := now();
  if new.completed_at is null or new.completed_at > now() + interval '1 day' then new.completed_at := now(); end if;
  if new.started_at is not null and (new.started_at > new.completed_at or new.started_at < new.completed_at - interval '400 days') then new.started_at := null; end if;
  return new;
end;
$$;
create trigger pilot_survey_before_insert before insert on public.pilot_survey_responses
  for each row execute function public.pilot_survey_before_insert();

-- Answers are kept 12 months (an ASSUMPTION to confirm: legal item P140), then deleted. Runs whenever answers are sent.
create or replace function public.pilot_survey_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.pilot_survey_responses r where r.created_at < now() - interval '12 months';
  get diagnostics n = row_count;
  return n;
end;
$$;
create or replace function public.pilot_survey_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.pilot_survey_purge();
  return null;
end;
$$;
create trigger pilot_survey_after_insert after insert on public.pilot_survey_responses
  for each statement execute function public.pilot_survey_after_insert();


-- ---------------------------------------------------------------------------------------------------
-- The admin console's Surveys section (Pilot tab)
-- ---------------------------------------------------------------------------------------------------
-- Every row's choices, without free text or the account. "respondent" is a number that is the same for one person's
-- entry and exit rows within this answer only (so before and after can be paired), and means nothing outside it.
-- Opening the section is recorded in the audit log.
create or replace function public.admin_pilot_surveys(p_cohort uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  perform public.admin_log('pilot_surveys_viewed', 'pilot_cohort', p_cohort::text, 'Viewed in the admin console', '{}'::jsonb);
  return jsonb_build_object('generated_at', now(), 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('respondent', x.respondent, 'cohort_id', x.cohort_id, 'cohort', x.label, 'survey', x.survey,
             'answers', x.answers, 'quote_consent', x.quote_consent, 'has_free_text', x.free_text <> '{}'::jsonb, 'locale', x.locale,
             'started_at', x.started_at, 'completed_at', x.completed_at) order by x.respondent, x.survey), '[]'::jsonb)
    from (select dense_rank() over (order by md5(r.user_id::text || r2.salt)) as respondent, r.cohort_id, k.label, r.survey, r.answers,
                 r.quote_consent, r.free_text, r.locale, r.started_at, r.completed_at
          from public.pilot_survey_responses r
          cross join (select gen_random_uuid()::text as salt) r2
          left join public.pilot_cohorts k on k.id = r.cohort_id
          where p_cohort is null or r.cohort_id = p_cohort) x));
end;
$$;

-- Free text for quoting: ONLY from exit surveys where the person answered yes to E14, without the account; each field
-- as its own row. Needs a reason, recorded in the audit log with the number of rows.
create or replace function public.admin_pilot_survey_quotes(p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  perform public.require_admin('admin', p_reason);
  select coalesce(jsonb_agg(jsonb_build_object('cohort', k.label, 'survey', r.survey, 'question', f.key, 'text', f.value #>> '{}',
           'completed_at', r.completed_at) order by r.completed_at, f.key), '[]'::jsonb)
    into out
    from public.pilot_survey_responses r
    cross join lateral jsonb_each(r.free_text) f
    left join public.pilot_cohorts k on k.id = r.cohort_id
    where r.survey = 'exit' and r.quote_consent = 'yes';
  perform public.admin_log('pilot_survey_quotes_viewed', 'export', 'pilot_survey_quotes', p_reason, jsonb_build_object('rows', jsonb_array_length(out)));
  return out;
end;
$$;

-- Records a CSV download of the surveys (made in the browser) in the audit log: 'answers' (choices only) or 'quotes'.
create or replace function public.admin_pilot_survey_export(p_kind text, p_rows integer, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  if p_kind is null or p_kind not in ('answers', 'quotes') or p_rows is null or p_rows < 0 or p_rows > 100000 then raise exception 'invalid_input'; end if;
  perform public.admin_log('export_pilot_survey_' || p_kind, 'export', 'pilot_survey_' || p_kind, p_reason, jsonb_build_object('rows', p_rows));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The weekly report (0018's admin_pilot_report): how many in each group did each survey (counts only)
-- ---------------------------------------------------------------------------------------------------
alter function public.admin_pilot_report() rename to admin_pilot_report_before_surveys;
revoke execute on function public.admin_pilot_report_before_surveys() from public, anon, authenticated;
create or replace function public.admin_pilot_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  out := public.admin_pilot_report_before_surveys();   -- checks admin
  return out || jsonb_build_object('surveys', jsonb_build_object(
    'cohorts', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'label', k.label,
        'entry', (select count(*) from public.pilot_survey_responses r where r.cohort_id = k.id and r.survey = 'entry'),
        'exit', (select count(*) from public.pilot_survey_responses r where r.cohort_id = k.id and r.survey = 'exit'),
        'both', (select count(*) from public.pilot_survey_responses r where r.cohort_id = k.id and r.survey = 'entry'
                   and exists (select 1 from public.pilot_survey_responses e where e.user_id = r.user_id and e.survey = 'exit')),
        'entry_7_days', (select count(*) from public.pilot_survey_responses r where r.cohort_id = k.id and r.survey = 'entry' and r.created_at > now() - interval '7 days'),
        'exit_7_days', (select count(*) from public.pilot_survey_responses r where r.cohort_id = k.id and r.survey = 'exit' and r.created_at > now() - interval '7 days'))
      order by k.created_at, k.label), '[]'::jsonb) from public.pilot_cohorts k),
    'no_cohort', jsonb_build_object(
      'entry', (select count(*) from public.pilot_survey_responses r where r.cohort_id is null and r.survey = 'entry'),
      'exit', (select count(*) from public.pilot_survey_responses r where r.cohort_id is null and r.survey = 'exit'))));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download my data (and the admin export, which builds on it): the person's own survey rows, free text included
-- ---------------------------------------------------------------------------------------------------
alter function public.user_data_export(uuid) rename to user_data_export_before_surveys;
revoke execute on function public.user_data_export_before_surveys(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_surveys(p_uid) || jsonb_build_object('pilot_surveys',
    (select coalesce(jsonb_agg(jsonb_build_object('survey', r.survey, 'answers', r.answers, 'free_text', r.free_text, 'quote_consent', r.quote_consent,
              'locale', r.locale, 'started_at', r.started_at, 'completed_at', r.completed_at, 'saved_at', r.created_at) order by r.survey), '[]'::jsonb)
       from public.pilot_survey_responses r where r.user_id = p_uid));
end;
$$;
-- Deleting the account deletes the rows (on delete cascade). Nothing to add to delete_user_data.


-- ---------------------------------------------------------------------------------------------------
-- Usage statistics: the three survey events (www/js/app/features/analytics/catalogue.js and docs/analytics.md)
-- ---------------------------------------------------------------------------------------------------
insert into public.analytics_catalogue (event, props) values
  ('survey_shown', '{"survey":"id","questions":"int"}'),
  ('survey_started', '{"survey":"id","questions":"int"}'),
  ('survey_completed', '{"survey":"id","questions":"int"}')
on conflict (event) do update set props = excluded.props;


-- ---------------------------------------------------------------------------------------------------
-- Row-level security and permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.pilot_survey_responses enable row level security;
revoke all on public.pilot_survey_responses from public, anon, authenticated;
-- People: insert (only the answer columns; the account, group and times come from the server), read and delete.
grant select, delete on public.pilot_survey_responses to authenticated;
grant insert (survey, answers, free_text, quote_consent, locale, started_at, completed_at) on public.pilot_survey_responses to authenticated;
create policy "pilot surveys: insert own while in a pilot group" on public.pilot_survey_responses for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.pilot_members m where m.user_id = (select auth.uid())));
create policy "pilot surveys: read own or admin" on public.pilot_survey_responses for select to authenticated
  using (user_id = (select auth.uid()) or (select public.my_admin_role()) = 'admin');
create policy "pilot surveys: delete own" on public.pilot_survey_responses for delete to authenticated
  using (user_id = (select auth.uid()));

revoke execute on function public.pilot_survey_valid(text, jsonb, jsonb, text), public.pilot_survey_before_insert(), public.pilot_survey_purge(),
  public.pilot_survey_after_insert(), public.admin_pilot_surveys(uuid), public.admin_pilot_survey_quotes(text),
  public.admin_pilot_survey_export(text, integer, text), public.admin_pilot_report(), public.user_data_export(uuid)
  from public, anon, authenticated;
-- The table's check constraint calls pilot_survey_valid as the person inserting: they need to be able to run it.
grant execute on function public.pilot_survey_valid(text, jsonb, jsonb, text) to authenticated;
-- Each admin_* function checks admin_users itself (admin role only), so these grants only let an admin's session in.
grant execute on function public.admin_pilot_surveys(uuid), public.admin_pilot_survey_quotes(text),
  public.admin_pilot_survey_export(text, integer, text), public.admin_pilot_report() to authenticated;
