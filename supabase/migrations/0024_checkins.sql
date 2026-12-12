-- 0024: outcome check-ins (C5; the `checkins` flag, off by default; docs/outcomes.md).
--
-- Needs 0001 to 0022 (it reads auth.users, the email outbox of 0006 and 0010, the partner cohorts of 0004, the admin
-- helpers of 0005 and the privacy and retention functions of 0021). It does not depend on 0023. It wraps three
-- functions the way 0008, 0018 and 0021 did (rename, then a new function of the same name that calls the old one), so
-- a later migration can wrap them again: user_data_export (download and admin export), retention_targets (the
-- retention clean-up) and email_category (one more email).
--
-- What it is
--   People who agree (a consent separate from usage statistics and marketing) are asked a few optional questions 1, 6
--   and 12 months after their puppy or kitten came home (or after their certificate, if they gave no date): do they
--   still have the animal (and if not, why), are they registered with a vet, insured, are the microchip details up to
--   date, any behaviour problems, and how confident they feel (0 to 10). Only signed-in people who agreed send answers
--   here; without accounts the answers stay on the phone (features/checkins).
--
-- Tables
--   checkin_enrolments  one row per account and species while the person takes part: the date the waves count from,
--                       whether they want an email when a check-in is due, the consent wording version and when
--   checkin_consents    every consent answer (agree, change, withdraw) with the exact wording shown: proof of consent
--   checkin_answers     one row per account, species and wave: the answers, or "skipped"
--
-- Who can read and write (row-level security on all three)
--   The person: reads their own rows; adds their own answers (direct insert only for a wave they are enrolled in, with
--   only the answer columns), and goes through checkin_enrol / checkin_set_emails / checkin_submit / checkin_withdraw.
--   Staff: never the rows. Admins (not moderators) get counts only, through admin_checkin_outcomes(); a group (a wave,
--   or a wave and species) shows numbers only when at least 10 people answered (CHECKIN_MIN_GROUP), and a species split
--   is shown only when neither species' group could be worked out by subtraction. CSV downloads are recorded in the
--   audit log (admin_checkin_export).
--   Partners: partner_checkin_outcomes(org) gives a partner's staff the same counts for their own group only, counting
--   only people who are sharing their progress with that partner (cohort_memberships.sharing), with the same minimum.
--   Nothing is sold or shared outside these counts.
--
-- Emails: with the person's say-so (emails = true), a check-in email (template checkin_due, category checkins) is put in
-- the outbox for each wave, due on the wave's day. Withdrawing, turning the emails off, answering the wave first, or the
-- one-click unsubscribe in the email (checkin_emails_off, called by the email Worker) cancel what is waiting. The
-- Worker still checks the suppression list ("never email me", bounces, complaints) at the moment of sending.
--
-- Privacy: export_my_data() and the admin export get a "checkins" section; deleting the account deletes every row
-- (foreign keys on delete cascade); withdrawing deletes the answers and the enrolment and keeps only the consent
-- record. Retention: one item, checkin_answers, OFF (no period) until the owner decides (D10).
--
-- Checks: supabase/tests/checkins_check.sql (and privacy_check.sql, retention_check.sql).


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.checkin_enrolments (
  user_id      uuid not null references auth.users (id) on delete cascade,
  species      text not null check (species in ('dog', 'cat')),
  anchor_kind  text not null check (anchor_kind in ('arrival', 'certificate')),   -- the date the waves count from
  anchor_date  date not null,
  emails       boolean not null default false,                                    -- an email when a check-in is due
  locale       text not null default 'en' check (locale ~ '^[a-z]{2}(-[a-z]{2})?$'),
  version      text not null check (version ~ '^[a-z0-9.-]{1,20}$'),            -- the consent wording's version
  consented_at timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (user_id, species)
);
create trigger checkin_enrolments_updated_at before update on public.checkin_enrolments
  for each row execute function public.set_updated_at();

create table public.checkin_consents (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  species    text not null check (species in ('dog', 'cat')),
  granted    boolean not null,
  emails     boolean not null default false,
  wording    text not null check (char_length(wording) between 1 and 4000),
  version    text not null check (version ~ '^[a-z0-9.-]{1,20}$'),
  created_at timestamptz not null default now()
);
create index checkin_consents_user_idx on public.checkin_consents (user_id, created_at);

-- The behaviour problems a person can tick, by species. 'none' stands alone.
create or replace function public.checkin_behaviours(p_species text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_species
    when 'dog' then array['toileting', 'chewing', 'alone', 'lead', 'jumping', 'mouthing', 'barking', 'reactive', 'guarding', 'fear', 'recall', 'other']
    when 'cat' then array['litter', 'scratching', 'biting', 'fear', 'night', 'aggression', 'spraying', 'alone', 'other']
  end
$$;

create table public.checkin_answers (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  species          text not null check (species in ('dog', 'cat')),
  wave             smallint not null check (wave in (1, 6, 12)),
  skipped          boolean not null default false,
  still_have       text check (still_have in ('yes', 'no')),
  not_kept_reason  text check (not_kept_reason in ('rehomed', 'returned', 'died', 'other')),
  vet_registered   text check (vet_registered in ('yes', 'not_yet', 'no')),
  insured          text check (insured in ('yes', 'no', 'unsure')),
  microchip_ok     text check (microchip_ok in ('yes', 'no', 'unsure')),
  behaviour        text[] check (behaviour is null or (cardinality(behaviour) between 1 and 12
                     and behaviour <@ (public.checkin_behaviours(species) || array['none'])
                     and (not ('none' = any (behaviour)) or cardinality(behaviour) = 1))),
  confidence       smallint check (confidence between 0 and 10),
  answered_at      timestamptz not null default now(),
  unique (user_id, species, wave),
  -- a reason only when they no longer have the animal; nothing else then (the other questions are about the animal)
  check (not_kept_reason is null or still_have = 'no'),
  check (still_have is distinct from 'no' or (vet_registered is null and insured is null and microchip_ok is null and behaviour is null)),
  -- a skipped check-in holds no answers
  check (not skipped or (still_have is null and not_kept_reason is null and vet_registered is null and insured is null
                         and microchip_ok is null and behaviour is null and confidence is null))
);
create index checkin_answers_wave_idx on public.checkin_answers (wave, species);

alter table public.checkin_enrolments enable row level security;
alter table public.checkin_consents   enable row level security;
alter table public.checkin_answers    enable row level security;
create policy "checkin_enrolments: read own" on public.checkin_enrolments for select to authenticated using (user_id = (select auth.uid()));
create policy "checkin_consents: read own" on public.checkin_consents for select to authenticated using (user_id = (select auth.uid()));
create policy "checkin_answers: read own" on public.checkin_answers for select to authenticated using (user_id = (select auth.uid()));
-- Adding an answer directly: only your own, only for a species you are enrolled for. (The app uses checkin_submit,
-- which also checks the wave is due and cancels its email.) No update or delete policies: changes go through the functions.
create policy "checkin_answers: add own" on public.checkin_answers for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.checkin_enrolments e where e.user_id = (select auth.uid()) and e.species = checkin_answers.species));


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------
-- Fewer people than this in a group and no number about it is shown (admins and partners alike).
create or replace function public.checkin_min_group()
returns integer language sql immutable set search_path = '' as $$ select 10 $$;

-- The day a wave is due: the anchor date plus 1, 6 or 12 calendar months.
create or replace function public.checkin_due(p_anchor date, p_wave integer)
returns date language sql immutable set search_path = '' as $$
  select (p_anchor + make_interval(months => p_wave))::date
$$;

-- Puts the outbox in step with one enrolment: every waiting check-in email for it is cancelled, then, if the person
-- wants emails, one is queued (or put back) for each wave not answered yet whose day is today or later (or passed in
-- the last 14 days), due at 09:00 UTC on that day, kept for 30 days.
create or replace function public.checkin_requeue(p_uid uuid, p_species text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.checkin_enrolments%rowtype;
  w integer;
  due timestamptz;
begin
  update public.scheduled_sends s set status = 'cancelled', last_error = 'checkin_requeue'
    where s.user_id = p_uid and s.template = 'checkin_due' and s.status = 'pending' and s.vars ->> 'species' = p_species;
  select * into e from public.checkin_enrolments x where x.user_id = p_uid and x.species = p_species;
  if not found or not e.emails then return; end if;
  foreach w in array array[1, 6, 12] loop
    continue when exists (select 1 from public.checkin_answers a where a.user_id = p_uid and a.species = p_species and a.wave = w);
    due := (public.checkin_due(e.anchor_date, w)::timestamp + interval '9 hours') at time zone 'UTC';
    continue when due < now() - interval '14 days';
    insert into public.scheduled_sends (template, user_id, locale, vars, dedupe_key, due_at, expires_at)
      values ('checkin_due', p_uid, e.locale, jsonb_build_object('wave', w::text, 'species', p_species),
              'checkin_due:' || p_uid || ':' || p_species || ':' || w || ':' || e.anchor_date,
              greatest(due, now()), greatest(due, now()) + interval '30 days')
      on conflict (dedupe_key) do update set status = 'pending', due_at = excluded.due_at, expires_at = excluded.expires_at,
        locale = excluded.locale, last_error = null
        where public.scheduled_sends.status = 'cancelled';
  end loop;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The app (signed in)
-- ---------------------------------------------------------------------------------------------------
-- Agree to check-ins, or change the date or the emails. p_wording is the exact text shown, kept with p_version as the
-- record of consent. Returns { species, anchor_date, waves: [{ wave, due }] }.
-- Errors: not_signed_in, invalid_input.
create or replace function public.checkin_enrol(p_species text, p_anchor_kind text, p_anchor_date date, p_emails boolean,
                                                p_wording text, p_version text, p_locale text default 'en')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  loc text := case when coalesce(p_locale, '') ~ '^[a-z]{2}(-[a-z]{2})?$' then p_locale else 'en' end;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_species is null or p_species not in ('dog', 'cat') or p_anchor_kind is null or p_anchor_kind not in ('arrival', 'certificate')
     or p_anchor_date is null or p_anchor_date > current_date + 1 or p_anchor_date < current_date - interval '13 months'
     or char_length(btrim(coalesce(p_wording, ''))) < 20 or char_length(p_wording) > 4000
     or coalesce(p_version, '') !~ '^[a-z0-9.-]{1,20}$' then
    raise exception 'invalid_input';
  end if;
  insert into public.checkin_enrolments (user_id, species, anchor_kind, anchor_date, emails, locale, version, consented_at)
    values (uid, p_species, p_anchor_kind, p_anchor_date, coalesce(p_emails, false), loc, p_version, now())
    on conflict (user_id, species) do update set anchor_kind = excluded.anchor_kind, anchor_date = excluded.anchor_date,
      emails = excluded.emails, locale = excluded.locale, version = excluded.version, consented_at = now();
  insert into public.checkin_consents (user_id, species, granted, emails, wording, version)
    values (uid, p_species, true, coalesce(p_emails, false), btrim(p_wording), p_version);
  perform public.checkin_requeue(uid, p_species);
  return jsonb_build_object('species', p_species, 'anchor_date', p_anchor_date,
    'waves', (select jsonb_agg(jsonb_build_object('wave', w, 'due', public.checkin_due(p_anchor_date, w)) order by w) from unnest(array[1, 6, 12]) w));
end;
$$;

-- Turn the check-in emails on or off. Errors: not_signed_in, not_enrolled.
create or replace function public.checkin_set_emails(p_species text, p_emails boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  e public.checkin_enrolments%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  update public.checkin_enrolments x set emails = coalesce(p_emails, false) where x.user_id = uid and x.species = p_species
    returning * into e;
  if not found then raise exception 'not_enrolled'; end if;
  insert into public.checkin_consents (user_id, species, granted, emails, wording, version)
    values (uid, p_species, true, e.emails, case when e.emails then 'Check-in emails turned on in the app.' else 'Check-in emails turned off in the app.' end, e.version);
  perform public.checkin_requeue(uid, p_species);
end;
$$;

-- Saves one check-in (or a skip). p_answers: { skipped, still_have, not_kept_reason, vet_registered, insured,
-- microchip_ok, behaviour: [codes], confidence }. Every answer is optional; anything not recognised is left out, and
-- when they no longer have the animal only the reason and the confidence are kept. Answering the same wave again
-- replaces the earlier answers. A wave can be answered from 3 days before its day (phone clocks differ).
-- Returns the wave. Errors: not_signed_in, not_enrolled, not_due, invalid_input.
create or replace function public.checkin_submit(p_species text, p_wave integer, p_answers jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  e public.checkin_enrolments%rowtype;
  a jsonb := coalesce(p_answers, '{}'::jsonb);
  skip boolean;
  still text; why text; vet text; ins text; chip text; beh text[]; conf smallint;
  pick text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_wave is null or p_wave not in (1, 6, 12) or jsonb_typeof(a) <> 'object' or octet_length(a::text) > 2000 then raise exception 'invalid_input'; end if;
  select * into e from public.checkin_enrolments x where x.user_id = uid and x.species = p_species;
  if not found then raise exception 'not_enrolled'; end if;
  if current_date < public.checkin_due(e.anchor_date, p_wave) - 3 then raise exception 'not_due'; end if;

  skip := coalesce((a ->> 'skipped') = 'true', false);
  if not skip then
    pick := a ->> 'still_have'; still := case when pick in ('yes', 'no') then pick end;
    pick := a ->> 'not_kept_reason'; why := case when still = 'no' and pick in ('rehomed', 'returned', 'died', 'other') then pick end;
    if still is distinct from 'no' then
      pick := a ->> 'vet_registered'; vet := case when pick in ('yes', 'not_yet', 'no') then pick end;
      pick := a ->> 'insured'; ins := case when pick in ('yes', 'no', 'unsure') then pick end;
      pick := a ->> 'microchip_ok'; chip := case when pick in ('yes', 'no', 'unsure') then pick end;
      if jsonb_typeof(a -> 'behaviour') = 'array' then
        select array_agg(distinct x order by x) into beh from jsonb_array_elements_text(a -> 'behaviour') x
          where x = any (public.checkin_behaviours(p_species) || array['none']);
        if beh is not null and 'none' = any (beh) then beh := array['none']; end if;
      end if;
    end if;
    if jsonb_typeof(a -> 'confidence') = 'number' and (a ->> 'confidence') ~ '^\d{1,2}$' and (a ->> 'confidence')::integer between 0 and 10 then
      conf := (a ->> 'confidence')::smallint;
    end if;
  end if;

  insert into public.checkin_answers (user_id, species, wave, skipped, still_have, not_kept_reason, vet_registered, insured,
                                      microchip_ok, behaviour, confidence, answered_at)
    values (uid, p_species, p_wave, skip, still, why, vet, ins, chip, beh, conf, now())
    on conflict (user_id, species, wave) do update set skipped = excluded.skipped, still_have = excluded.still_have,
      not_kept_reason = excluded.not_kept_reason, vet_registered = excluded.vet_registered, insured = excluded.insured,
      microchip_ok = excluded.microchip_ok, behaviour = excluded.behaviour, confidence = excluded.confidence, answered_at = now();
  perform public.checkin_requeue(uid, p_species);
  return p_wave;
end;
$$;

-- Stop taking part: deletes the answers and the enrolment (one species, or both when p_species is null), cancels the
-- waiting emails, and records the withdrawal with the wording shown. Errors: not_signed_in.
create or replace function public.checkin_withdraw(p_species text default null, p_wording text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  sp text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  for sp in select x.species from public.checkin_enrolments x where x.user_id = uid and (p_species is null or x.species = p_species) loop
    insert into public.checkin_consents (user_id, species, granted, emails, wording, version)
      select uid, sp, false, false, coalesce(nullif(btrim(left(p_wording, 4000)), ''), 'Check-ins stopped in the app.'), x.version
      from public.checkin_enrolments x where x.user_id = uid and x.species = sp;
  end loop;
  delete from public.checkin_answers a where a.user_id = uid and (p_species is null or a.species = p_species);
  delete from public.checkin_enrolments x where x.user_id = uid and (p_species is null or x.species = p_species);
  update public.scheduled_sends s set status = 'cancelled', last_error = 'checkin_withdrawn'
    where s.user_id = uid and s.template = 'checkin_due' and s.status = 'pending' and (p_species is null or s.vars ->> 'species' = p_species);
end;
$$;

-- What the server holds for the signed-in person (another phone, or after reinstalling): { enrolments, answers }.
create or replace function public.checkin_mine()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  return jsonb_build_object(
    'enrolments', (select coalesce(jsonb_agg(jsonb_build_object('species', e.species, 'anchor_kind', e.anchor_kind, 'anchor_date', e.anchor_date,
                     'emails', e.emails, 'version', e.version, 'consented_at', e.consented_at) order by e.species), '[]'::jsonb)
                   from public.checkin_enrolments e where e.user_id = uid),
    'answers', (select coalesce(jsonb_agg(to_jsonb(a) - 'id' - 'user_id' order by a.species, a.wave), '[]'::jsonb)
                from public.checkin_answers a where a.user_id = uid));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Counts for reports (never rows)
-- ---------------------------------------------------------------------------------------------------
-- One group's counts: a wave, a species (null: both) and optionally one partner's sharing group. With fewer than
-- checkin_min_group() answers, only { wave, species, suppressed: true } comes back.
create or replace function public.checkin_group(p_wave integer, p_species text, p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m integer := public.checkin_min_group();
  out jsonb;
  n integer;
begin
  with a as (
    select x.* from public.checkin_answers x
    where x.wave = p_wave and (p_species is null or x.species = p_species)
      and (p_org is null or exists (select 1 from public.cohort_memberships c where c.org_id = p_org and c.user_id = x.user_id and c.sharing))
  ), ok as (select * from a where not a.skipped),
  e as (
    select x.* from public.checkin_enrolments x
    where (p_species is null or x.species = p_species) and public.checkin_due(x.anchor_date, p_wave) <= current_date
      and (p_org is null or exists (select 1 from public.cohort_memberships c where c.org_id = p_org and c.user_id = x.user_id and c.sharing))
  )
  select (select count(*) from ok), jsonb_build_object(
    'wave', p_wave, 'species', coalesce(p_species, 'all'), 'suppressed', false,
    'due', (select count(*) from e), 'answered', (select count(*) from ok), 'skipped', (select count(*) from a where a.skipped),
    'still_have', jsonb_build_object('yes', (select count(*) from ok where still_have = 'yes'), 'no', (select count(*) from ok where still_have = 'no'),
                                     'no_answer', (select count(*) from ok where still_have is null)),
    'not_kept', (select jsonb_object_agg(r, (select count(*) from ok where not_kept_reason = r)) from unnest(array['rehomed', 'returned', 'died', 'other']) r),
    'vet_registered', (select jsonb_object_agg(r, (select count(*) from ok where vet_registered = r)) from unnest(array['yes', 'not_yet', 'no']) r),
    'insured', (select jsonb_object_agg(r, (select count(*) from ok where insured = r)) from unnest(array['yes', 'no', 'unsure']) r),
    'microchip_ok', (select jsonb_object_agg(r, (select count(*) from ok where microchip_ok = r)) from unnest(array['yes', 'no', 'unsure']) r),
    'behaviour_answered', (select count(*) from ok where behaviour is not null),
    'behaviour', (select coalesce(jsonb_object_agg(b, c), '{}'::jsonb) from (select b, count(*) c from ok, unnest(ok.behaviour) b group by b) z),
    'confidence', (select jsonb_build_object('n', count(confidence), 'median', percentile_cont(0.5) within group (order by confidence),
                     'mean', round(avg(confidence), 1)) from ok))
  into n, out;
  if n < m then return jsonb_build_object('wave', p_wave, 'species', coalesce(p_species, 'all'), 'suppressed', true); end if;
  return out;
end;
$$;

-- Every wave, for both species together, then each species when that is safe: a species is shown only if no group
-- is between 1 and the minimum (otherwise "both minus dogs" would give the small group away).
create or replace function public.checkin_outcomes_for(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  w integer;
  waves jsonb := '[]'::jsonb;
  d integer; c integer;
  m integer := public.checkin_min_group();
  enrolled integer;
begin
  foreach w in array array[1, 6, 12] loop
    waves := waves || jsonb_build_array(public.checkin_group(w, null, p_org));
    if p_org is null then
      select count(*) filter (where x.species = 'dog'), count(*) filter (where x.species = 'cat') into d, c
        from public.checkin_answers x where x.wave = w and not x.skipped;
      if (d = 0 or d >= m) and (c = 0 or c >= m) then
        if d > 0 then waves := waves || jsonb_build_array(public.checkin_group(w, 'dog', null)); end if;
        if c > 0 then waves := waves || jsonb_build_array(public.checkin_group(w, 'cat', null)); end if;
      else
        waves := waves || jsonb_build_array(jsonb_build_object('wave', w, 'species', 'dog', 'suppressed', true),
                                            jsonb_build_object('wave', w, 'species', 'cat', 'suppressed', true));
      end if;
    end if;
  end loop;
  select count(*) into enrolled from public.checkin_enrolments x
    where p_org is null or exists (select 1 from public.cohort_memberships c2 where c2.org_id = p_org and c2.user_id = x.user_id and c2.sharing);
  return jsonb_build_object('min_group', m, 'generated_at', now(), 'enrolled', case when enrolled >= m then enrolled end, 'waves', waves);
end;
$$;

-- The admin console's Outcomes section (Insights tab): admins only, counts only. Errors: not_signed_in, not_admin.
create or replace function public.admin_checkin_outcomes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return public.checkin_outcomes_for(null);
end;
$$;

-- Records a CSV download of those counts in the audit log. Errors: not_admin, invalid_input.
create or replace function public.admin_checkin_export(p_rows integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  if p_rows is null or p_rows < 0 or p_rows > 100000 then raise exception 'invalid_input'; end if;
  perform public.admin_log('export_outcomes_csv', 'export', 'outcomes_csv', 'Outcome check-in counts (aggregates only)',
    jsonb_build_object('rows', p_rows));
end;
$$;

-- A partner's own group: only people sharing their progress with that partner, counts only, both species together.
-- Errors: not_signed_in, not_partner_member.
create or replace function public.partner_checkin_outcomes(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_org is null or not public.is_partner_member(p_org) then raise exception 'not_partner_member'; end if;
  return public.checkin_outcomes_for(p_org);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Emails: the check-in email (template checkin_due, category checkins). Must match CATEGORY in worker/email/src/render.ts.
-- ---------------------------------------------------------------------------------------------------
alter function public.email_category(text) rename to email_category_before_checkins;
create or replace function public.email_category(tpl text)
returns text language sql immutable set search_path = '' as $$
  select case when tpl = 'checkin_due' then 'checkins' else public.email_category_before_checkins(tpl) end
$$;
-- The old function is only called through the new one: not by the public key (security_check.sql lists what it may run).
revoke execute on function public.email_category_before_checkins(text) from public, anon;
grant execute on function public.email_category_before_checkins(text) to authenticated;
grant execute on function public.email_category(text) to anon, authenticated;   -- used by a table check, as before
-- scheduled_sends' check still names the old function's oid after the rename: point it at the new one.
alter table public.scheduled_sends drop constraint if exists scheduled_sends_template_check;
alter table public.scheduled_sends add constraint scheduled_sends_template_check check (public.email_category(template) is not null);

-- The email Worker's one-click unsubscribe from check-in emails (c=checkins): turns them off for that account.
create or replace function public.checkin_emails_off(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  sp text;
begin
  for sp in update public.checkin_enrolments x set emails = false where x.user_id = p_user and x.emails returning x.species loop
    insert into public.checkin_consents (user_id, species, granted, emails, wording, version)
      select p_user, sp, true, false, 'Check-in emails turned off from the unsubscribe link in an email.', x.version
      from public.checkin_enrolments x where x.user_id = p_user and x.species = sp;
    perform public.checkin_requeue(p_user, sp);
  end loop;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download my data, and the admin export: a "checkins" section
-- ---------------------------------------------------------------------------------------------------
create or replace function public.checkin_export_for(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enrolments', (select coalesce(jsonb_agg(to_jsonb(e) - 'user_id' order by e.species), '[]'::jsonb) from public.checkin_enrolments e where e.user_id = p_uid),
    'consents', (select coalesce(jsonb_agg(to_jsonb(c) - 'user_id' - 'id' order by c.created_at), '[]'::jsonb) from public.checkin_consents c where c.user_id = p_uid),
    'answers', (select coalesce(jsonb_agg(to_jsonb(a) - 'user_id' - 'id' order by a.species, a.wave), '[]'::jsonb) from public.checkin_answers a where a.user_id = p_uid))
$$;

alter function public.user_data_export(uuid) rename to user_data_export_before_checkins;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_checkins(p_uid) || jsonb_build_object('checkins', coalesce(public.checkin_export_for(p_uid), '{}'::jsonb));
end;
$$;
-- Deleting an account: every check-in row goes with it (on delete cascade), and any waiting check-in email with the
-- outbox row (0006). Nothing to add to delete_user_data.


-- ---------------------------------------------------------------------------------------------------
-- Retention: one more item, OFF until a period is set (D10)
-- ---------------------------------------------------------------------------------------------------
insert into public.retention_settings (item, what) values
  ('checkin_answers', 'Outcome check-in answers (and skips), counted from when they were given. The enrolment and the consent record stay while the account exists.');

alter function public.retention_targets() rename to retention_targets_before_checkins;
create or replace function public.retention_targets()
returns table (item text, tbl text, pred text)
language sql
immutable
set search_path = ''
as $$
  select * from public.retention_targets_before_checkins()
  union all
  values ('checkin_answers', 'public.checkin_answers', 't.answered_at < $1');
$$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.checkin_enrolments, public.checkin_consents, public.checkin_answers from anon, authenticated;
revoke all on sequence public.checkin_consents_id_seq from anon, authenticated;
grant select on public.checkin_enrolments, public.checkin_consents, public.checkin_answers to authenticated;
-- Direct inserts name their columns (never id or answered_at); the policy above limits them to your own enrolment.
grant insert (user_id, species, wave, skipped, still_have, not_kept_reason, vet_registered, insured, microchip_ok, behaviour, confidence)
  on public.checkin_answers to authenticated;

revoke execute on function public.checkin_behaviours(text), public.checkin_min_group(), public.checkin_due(date, integer),
  public.checkin_requeue(uuid, text), public.checkin_enrol(text, text, date, boolean, text, text, text),
  public.checkin_set_emails(text, boolean), public.checkin_submit(text, integer, jsonb), public.checkin_withdraw(text, text),
  public.checkin_mine(), public.checkin_group(integer, text, uuid), public.checkin_outcomes_for(uuid),
  public.admin_checkin_outcomes(), public.admin_checkin_export(integer), public.partner_checkin_outcomes(uuid),
  public.checkin_emails_off(uuid), public.checkin_export_for(uuid), public.user_data_export_before_checkins(uuid),
  public.user_data_export(uuid), public.retention_targets_before_checkins(), public.retention_targets()
  from public, anon, authenticated;
grant execute on function public.checkin_behaviours(text) to authenticated;   -- the answers table's check uses it
grant execute on function public.checkin_enrol(text, text, date, boolean, text, text, text), public.checkin_set_emails(text, boolean),
  public.checkin_submit(text, integer, jsonb), public.checkin_withdraw(text, text), public.checkin_mine(),
  public.admin_checkin_outcomes(), public.admin_checkin_export(integer), public.partner_checkin_outcomes(uuid)
  to authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.checkin_emails_off(uuid), public.email_category_before_checkins(text) to service_role;
  end if;
end $$;
