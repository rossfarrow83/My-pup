-- 0038: research data (E9; the `research` flag, off by default; docs/research-data.md).
--
-- Needs 0001 to 0024 (auth.users, profiles, progress, certificates, the admin helpers of 0005, the privacy functions
-- of 0021 and the check-in answers of 0024). It wraps user_data_export the way 0023, 0024, 0026 and 0033 did (rename,
-- then a new function of the same name that calls the old one), so a later migration can wrap it again.
--
-- What it is
--   Machinery for sharing an anonymised outcomes dataset with a university research partner. THERE IS NO PARTNER YET:
--   nothing here names one, and nothing is shared until the owner has a signed data-sharing agreement (the export
--   refuses to run without its reference). People who agree (a consent of its own, separate from usage statistics,
--   check-ins and marketing; versioned wording; 18 or over by self-declaration) are included in exports made after
--   they agree, and left out of every export made after they withdraw. Exports already handed over cannot be recalled:
--   the wording says so.
--
-- Tables
--   research_settings     one row: k (the smallest group anyone can fall into, 10 by default, never lower) and the
--                         largest share of people an export may leave out rather than generalise further
--   research_enrolments   one row per account while the person agrees: the wording version and the optional age band
--   research_consents     every yes and every withdrawal, with the exact wording shown (append-only): proof of consent
--   research_exports      one row per export: when, by whom (email as text, no account link), the data-sharing
--                         agreement reference, k, what was generalised and suppressed, consent version counts, hashes
--   research_inclusions   which accounts were in which export (never which row: the study ids are not kept), so
--                         Download my data can say "your data was in 2 exports" and withdrawal can say so too
--
-- Views (nobody can read them through the API; only the functions below use them)
--   research_source       consenting, non-staff accounts with the coarse fields, still keyed by account (internal)
--   research_dataset      the same rows with no account id: a pseudonymous study id that exists only during one export
--                         (an HMAC of the account id with a random key made for that export and never stored), and
--                         dates no finer than the month. Empty outside an export.
--
-- De-identification (admin_research_export): the quasi-identifiers (course, place, age band, start month) are
-- generalised along fixed ladders, choosing the least generalisation that leaves at most max_suppress_pct of people in
-- a group smaller than k; those people are then left out (suppressed). The report of what was generalised and how many
-- were left out goes in the manifest and the data dictionary. Aggregate counts can optionally get small random noise;
-- row-level data never does.
--
-- Who can do what
--   The person (signed in): research_consent, research_withdraw, research_mine; reads their own consent rows.
--   Admins (not moderators): admin_research_summary, admin_research_settings_set, admin_research_export. Every export
--   and every settings change is written to the audit log.
--   Nobody: reads the views or the export table directly.
--
-- Privacy: export_my_data() and the admin export get a "research" section; deleting the account deletes every row
-- (on delete cascade). Withdrawing deletes the enrolment and keeps the consent record and the inclusion record.
--
-- Checks: supabase/tests/research_check.sql (and privacy_check.sql).


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.research_settings (
  id               boolean primary key default true check (id),                          -- exactly one row
  k                integer not null default 10 check (k between 10 and 100),             -- never below 10 (docs/research-data.md)
  max_suppress_pct numeric(4, 1) not null default 5 check (max_suppress_pct between 0 and 20),
  updated_at       timestamptz not null default now()
);
insert into public.research_settings default values;

create table public.research_enrolments (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  version      text not null check (version ~ '^[a-z0-9.-]{1,20}$'),                  -- the consent wording's version
  age_band     text check (age_band in ('18-24', '25-34', '35-44', '45-54', '55-64', '65+')),
  consented_at timestamptz not null default now()
);

create table public.research_consents (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  granted    boolean not null,
  adult      boolean not null default false,                                            -- ticked "I am 18 or over"
  age_band   text check (age_band in ('18-24', '25-34', '35-44', '45-54', '55-64', '65+')),
  wording    text not null check (char_length(wording) between 1 and 4000),
  version    text not null check (version ~ '^[a-z0-9.-]{1,20}$'),
  created_at timestamptz not null default now(),
  check (not granted or adult)
);
create index research_consents_user_idx on public.research_consents (user_id, created_at);

create table public.research_exports (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  actor_email       text,                                                               -- as text: no link to an account
  agreement_ref     text not null check (char_length(agreement_ref) between 3 and 200),
  k                 integer not null,
  max_suppress_pct  numeric(4, 1) not null,
  people            integer not null,                                                   -- consenting people before suppression
  rows_out          integer not null,
  suppressed        integer not null,
  generalisation    jsonb not null,
  consent_versions  jsonb not null,
  aggregate_noise   boolean not null default false,
  csv_sha256        text not null,
  aggregates_sha256 text not null,
  dictionary_sha256 text not null,
  manifest_sha256   text
);

create table public.research_inclusions (
  export_id uuid not null references public.research_exports (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  primary key (export_id, user_id)
);
create index research_inclusions_user_idx on public.research_inclusions (user_id);

alter table public.research_settings   enable row level security;
alter table public.research_enrolments enable row level security;
alter table public.research_consents   enable row level security;
alter table public.research_exports    enable row level security;
alter table public.research_inclusions enable row level security;
create policy "research_enrolments: read own" on public.research_enrolments for select to authenticated using (user_id = (select auth.uid()));
create policy "research_consents: read own" on public.research_consents for select to authenticated using (user_id = (select auth.uid()));
create policy "research_inclusions: read own" on public.research_inclusions for select to authenticated using (user_id = (select auth.uid()));
-- No insert, update or delete policies anywhere: every change goes through the functions below.
-- research_settings and research_exports have no policies at all: only the admin functions read them.


-- ---------------------------------------------------------------------------------------------------
-- Generalisation ladders (pure). Level 0 is the finest value ever exported; the top level is '*'.
-- ---------------------------------------------------------------------------------------------------
-- Course: puppy, kitten, rescue -> dog, cat -> *
create or replace function public.research_g_course(p text, lvl integer)
returns text language sql immutable set search_path = '' as $$
  select case when lvl <= 0 then coalesce(p, 'puppy')
              when lvl = 1 then case when p = 'kitten' then 'cat' else 'dog' end
              else '*' end
$$;
-- Place: the app's place (eng, sco, de-be...) -> nation (German states and Swiss cantons become de and ch) -> uk,
-- europe, elsewhere -> *
create or replace function public.research_g_place(p text, lvl integer)
returns text language sql immutable set search_path = '' as $$
  with n as (select case when p like 'de-%' then 'de' when p like 'ch-%' then 'ch'
                         when p in ('eng', 'sco', 'wal', 'ni', 'ie', 'fr', 'nl', 'es', 'at', 'us', 'nz') then p else 'other' end as v)
  select case when lvl <= 0 then n.v
              when lvl = 1 then case when n.v in ('eng', 'sco', 'wal', 'ni') then 'uk'
                                     when n.v in ('ie', 'fr', 'nl', 'es', 'at', 'de', 'ch') then 'europe' else 'elsewhere' end
              else '*' end from n
$$;
-- Age band (self-declared, optional): 10-year bands -> 18-34, 35-54, 55+ -> *
create or replace function public.research_g_age(p text, lvl integer)
returns text language sql immutable set search_path = '' as $$
  select case when lvl >= 2 then '*'
              when p is null or p = 'not_given' then 'not_given'
              when lvl = 0 then p
              when p in ('18-24', '25-34') then '18-34' when p in ('35-44', '45-54') then '35-54' else '55+' end
$$;
-- Start month ("YYYY-MM") -> quarter ("YYYY-Q1") -> year -> *
create or replace function public.research_g_month(p text, lvl integer)
returns text language sql immutable set search_path = '' as $$
  select case when lvl >= 3 then '*'
              when p is null or p !~ '^\d{4}-\d{2}$' then 'unknown'
              when lvl = 0 then p
              when lvl = 1 then left(p, 4) || '-Q' || ((substr(p, 6, 2)::integer + 2) / 3)
              else left(p, 4) end
$$;
create or replace function public.research_level_names()
returns jsonb language sql immutable set search_path = '' as $$
  select '{"course": ["course (puppy, kitten, rescue)", "species (dog, cat)", "removed"],
           "place": ["nation (German states and Swiss cantons as their country)", "region (uk, europe, elsewhere)", "removed"],
           "age_band": ["10-year band", "wider band (18-34, 35-54, 55+)", "removed"],
           "start_month": ["month", "quarter", "year", "removed"]}'::jsonb
$$;


-- ---------------------------------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------------------------------
-- A whole number from a JSON value, or null.
create or replace function public.research_int(j jsonb)
returns integer language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'number' and (j #>> '{}') ~ '^-?\d{1,9}(\.\d+)?$' then floor((j #>> '{}')::numeric)::integer end
$$;
-- A day from milliseconds since 1970 (the app's clock), only if plausible: 2024 onwards and not in the future.
create or replace function public.research_ms_date(j jsonb)
returns date language sql stable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'number' and (j #>> '{}') ~ '^\d{13}(\.\d+)?$'
               and (j #>> '{}')::numeric between 1704067200000 and extract(epoch from now() + interval '1 day') * 1000
              then (to_timestamp((j #>> '{}')::numeric / 1000) at time zone 'UTC')::date end
$$;
-- How many entries of an object are true (the Road's stops, the lessons done).
create or replace function public.research_true_count(j jsonb)
returns integer language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'object' then (select count(*)::integer from jsonb_each(j) x where x.value = 'true'::jsonb) else 0 end
$$;
-- A score out of a total as a band of 10 percentage points ("70-79"; the top band is "90-100"), or null.
create or replace function public.research_pct_band(sc integer, tot integer)
returns text language sql immutable set search_path = '' as $$
  select case when sc is null or tot is null or tot <= 0 or sc < 0 then null
              else (select b || '-' || case when b = 90 then 100 else b + 9 end
                    from (select least(90, (floor(100.0 * least(sc, tot) / tot / 10) * 10)::integer) as b) z) end
$$;
create or replace function public.research_yn(b boolean)
returns text language sql immutable set search_path = '' as $$ select case when b then 'yes' when not b then 'no' end $$;
-- One CSV cell: always quoted. Values are codes and numbers from this migration, never free text.
create or replace function public.research_cell(v text)
returns text language sql immutable set search_path = '' as $$ select '"' || replace(coalesce(v, ''), '"', '""') || '"' $$;
-- The pseudonymous study id: an HMAC of the account id with the key of the export being made (research.salt, set
-- only inside admin_research_export and never stored). Without that key it is null.
create or replace function public.research_study_id(p_uid uuid)
returns text language sql stable set search_path = '' as $$
  select case when nullif(current_setting('research.salt', true), '') is not null
              then left(encode(extensions.hmac(p_uid::text, current_setting('research.salt', true), 'sha256'), 'hex'), 16) end
$$;


-- ---------------------------------------------------------------------------------------------------
-- The views
-- ---------------------------------------------------------------------------------------------------
-- Consenting people (an enrolment row exists only while they agree), staff left out, with what the dataset is made
-- from. Internal: still keyed by account. One row per person: the course in their latest synced progress.
create view public.research_source with (security_barrier = true) as
with base as (
  select e.user_id, e.version, e.age_band, u.created_at as account_created, p.state as st, pr.nation as profile_nation
  from public.research_enrolments e
  join auth.users u on u.id = e.user_id
  left join public.progress p on p.user_id = e.user_id
  left join public.profiles pr on pr.id = e.user_id
  where not exists (select 1 from public.admin_users a where a.user_id = e.user_id)
), b2 as (
  select b.*,
    case when b.st ->> 'species' = 'cat' then 'kitten' when b.st ->> 'track' = 'rescue' then 'rescue' else 'puppy' end as course,
    coalesce(public.research_ms_date(b.st -> 'onboard' -> 't0'), (b.account_created at time zone 'UTC')::date) as started_on,
    (select min(c.issued_at) from public.certificates c where c.user_id = b.user_id and not c.revoked) as cert_at
  from base b
)
select b.user_id, b.version, b.age_band, b.course,
  coalesce(nullif(b.st ->> 'nation', ''), nullif(b.profile_nation, ''), 'other') as place,
  b.started_on, b.cert_at,
  coalesce(b.st #>> '{test,mc,passed}' = 'true' and b.st #>> '{test,hz,passed}' = 'true' and b.st #>> '{test,rd,passed}' = 'true', false) as test_passed,
  b.st -> 'test' as test, b.st -> 'road' as road, b.st -> 'learn' as learn, public.research_int(b.st -> 'xp') as xp,
  (select to_jsonb(a) from public.checkin_answers a where a.user_id = b.user_id and a.wave = 1 and a.species = case when b.course = 'kitten' then 'cat' else 'dog' end) as w1,
  (select to_jsonb(a) from public.checkin_answers a where a.user_id = b.user_id and a.wave = 6 and a.species = case when b.course = 'kitten' then 'cat' else 'dog' end) as w6,
  (select to_jsonb(a) from public.checkin_answers a where a.user_id = b.user_id and a.wave = 12 and a.species = case when b.course = 'kitten' then 'cat' else 'dog' end) as w12
from b2 b;

-- One wave's answers as the dataset's columns.
create or replace function public.research_wave(a jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when a is null then jsonb_build_object('status', 'not_answered')
              when (a ->> 'skipped')::boolean then jsonb_build_object('status', 'skipped')
              else jsonb_build_object('status', 'answered', 'still_have', a ->> 'still_have', 'not_kept_reason', a ->> 'not_kept_reason',
                'vet_registered', a ->> 'vet_registered', 'insured', a ->> 'insured', 'microchip_ok', a ->> 'microchip_ok',
                'behaviour', (select string_agg(x, ';' order by x) from jsonb_array_elements_text(case when jsonb_typeof(a -> 'behaviour') = 'array' then a -> 'behaviour' else '[]'::jsonb end) x),
                'confidence', a ->> 'confidence') end
$$;

-- The research view: no account id, a study id that exists only during an export, nothing finer than a month.
create view public.research_dataset with (security_barrier = true) as
select public.research_study_id(s.user_id) as study_id,
  s.version as consent_version,
  s.course,
  public.research_g_place(s.place, 0) as place,
  coalesce(s.age_band, 'not_given') as age_band,
  to_char(s.started_on, 'YYYY-MM') as start_month,
  public.research_yn(s.test_passed) as test_passed,
  public.research_yn(s.cert_at is not null) as certificate,
  case when s.cert_at is null then null
       else (select case when w < 0 then null when w <= 1 then '0-1' when w <= 4 then '2-4' when w <= 8 then '5-8' when w <= 12 then '9-12'
                         when w <= 26 then '13-26' when w <= 52 then '27-52' else '53+' end
             from (select floor(((s.cert_at at time zone 'UTC')::date - s.started_on) / 7.0)::integer as w) z) end as weeks_to_certificate,
  public.research_true_count(s.road -> 'done') as stops_done,
  public.research_true_count(s.learn -> 'done') as lessons_done,
  public.research_pct_band(public.research_int(s.test #> '{mc,score}'), public.research_int(s.test #> '{mc,total}')) as theory_score_band,
  public.research_yn(coalesce(s.test #>> '{mc,passed}' = 'true', false)) as theory_passed,
  public.research_yn(coalesce(s.test #>> '{hz,passed}' = 'true', false)) as hazards_passed,
  public.research_yn(coalesce(s.test #>> '{rd,passed}' = 'true', false)) as reading_passed,
  public.research_yn(coalesce(s.road ->> 'trialDone' = 'true', false)) as practice_trial_done,
  case when s.xp is null or s.xp < 250 then '0-249' when s.xp < 1000 then '250-999' when s.xp < 2500 then '1000-2499' else '2500+' end as xp_band,
  public.research_wave(s.w1) as w1, public.research_wave(s.w6) as w6, public.research_wave(s.w12) as w12
from public.research_source s
where nullif(current_setting('research.salt', true), '') is not null;

-- The exported columns, in order, with what each means and its possible values (the data dictionary is made from this).
create or replace function public.research_fields()
returns table (pos integer, name text, about text, vals text)
language sql immutable set search_path = '' as $$
  with base (pos, name, about, vals) as (values
    (1, 'study_id', 'Pseudonymous study id. Random for each export: the same person has a different id in every export, and it cannot be traced back to an account.', '16 hexadecimal characters'),
    (2, 'course', 'Which course the person was doing (quasi-identifier; may be generalised, see the manifest).', 'puppy, kitten, rescue; or dog, cat; or *'),
    (3, 'place', 'Where the person said they live, at nation level (quasi-identifier; may be generalised).', 'eng, sco, wal, ni, ie, fr, nl, es, at, de, ch, us, nz, other; or uk, europe, elsewhere; or *'),
    (4, 'age_band', 'Self-declared age band, optional (quasi-identifier; may be generalised). Everyone included confirmed they are 18 or over.', '18-24, 25-34, 35-44, 45-54, 55-64, 65+, not_given; or 18-34, 35-54, 55+, not_given; or *'),
    (5, 'start_month', 'Month the person started the course (quasi-identifier; may be generalised).', 'YYYY-MM; or YYYY-Qn; or YYYY; or *; unknown'),
    (6, 'test_passed', 'Passed all three parts of the test (theory, hazards, reading the dog or cat).', 'yes, no'),
    (7, 'certificate', 'Holds a certificate that has not been revoked.', 'yes, no'),
    (8, 'weeks_to_certificate', 'Whole weeks from starting the course to the first certificate, banded. Empty without a certificate.', '0-1, 2-4, 5-8, 9-12, 13-26, 27-52, 53+, empty'),
    (9, 'stops_done', 'Road stops marked done in the app.', 'whole number'),
    (10, 'lessons_done', 'Lessons marked done in the app.', 'whole number'),
    (11, 'theory_score_band', 'Latest theory test score as a percentage, in bands of 10. Empty if not taken.', '0-9, 10-19, 20-29 ... 80-89, 90-100, empty'),
    (12, 'theory_passed', 'Passed the theory test.', 'yes, no'),
    (13, 'hazards_passed', 'Passed the hazard test.', 'yes, no'),
    (14, 'reading_passed', 'Passed the reading the dog or cat test.', 'yes, no'),
    (15, 'practice_trial_done', 'Finished a practice trial (the simulated days with the puppy or kitten).', 'yes, no'),
    (16, 'xp_band', 'Points earned in the app, banded.', '0-249, 250-999, 1000-2499, 2500+')
  ), wave (o, k, about, vals) as (values
    (1, 'status', 'Whether the check-in was answered.', 'answered, skipped, not_answered'),
    (2, 'still_have', 'Do they still have the animal? Empty if not answered.', 'yes, no, empty'),
    (3, 'not_kept_reason', 'If not, what happened.', 'rehomed, returned, died, other, empty'),
    (4, 'vet_registered', 'Registered with a vet.', 'yes, not_yet, no, empty'),
    (5, 'insured', 'Insured.', 'yes, no, unsure, empty'),
    (6, 'microchip_ok', 'Microchip details up to date.', 'yes, no, unsure, empty'),
    (7, 'behaviour', 'Behaviour problems ticked, separated by semicolons (the owner''s own judgement, not a diagnosis).',
        'dogs: toileting, chewing, alone, lead, jumping, mouthing, barking, reactive, guarding, fear, recall, other; cats: litter, scratching, biting, fear, night, aggression, spraying, alone, other; or none; empty'),
    (8, 'confidence', 'How confident they feel looking after the animal.', '0 to 10, empty')
  ), ws (wi, w) as (values (0, 1), (1, 6), (2, 12))
  select pos, name, about, vals from base
  union all
  select 16 + ws.wi * 8 + wave.o, 'w' || ws.w || '_' || wave.k,
    'Check-in ' || ws.w || case when ws.w = 1 then ' month' else ' months' end || ' after the animal came home (or after the certificate): ' || wave.about, wave.vals
  from ws, wave
  order by 1
$$;

-- One wave's 8 CSV cells, in the order of research_fields().
create or replace function public.research_wave_cells(w jsonb)
returns text language sql immutable set search_path = '' as $$
  select concat_ws(',', public.research_cell(w ->> 'status'), public.research_cell(w ->> 'still_have'), public.research_cell(w ->> 'not_kept_reason'),
    public.research_cell(w ->> 'vet_registered'), public.research_cell(w ->> 'insured'), public.research_cell(w ->> 'microchip_ok'),
    public.research_cell(w ->> 'behaviour'), public.research_cell(w ->> 'confidence'))
$$;


-- ---------------------------------------------------------------------------------------------------
-- The app (signed in)
-- ---------------------------------------------------------------------------------------------------
-- Agree to research use, or agree again to new wording. p_wording is the exact text shown, kept with p_version.
-- p_adult: the person ticked "I am 18 or over" (required). p_age_band: optional.
-- Returns { version, age_band, consented_at }. Errors: not_signed_in, adult_required, invalid_input.
create or replace function public.research_consent(p_version text, p_wording text, p_adult boolean, p_age_band text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  band text := nullif(btrim(coalesce(p_age_band, '')), '');
  e public.research_enrolments%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_adult is not true then raise exception 'adult_required'; end if;
  if coalesce(p_version, '') !~ '^[a-z0-9.-]{1,20}$' or char_length(btrim(coalesce(p_wording, ''))) < 20 or char_length(p_wording) > 4000
     or (band is not null and band not in ('18-24', '25-34', '35-44', '45-54', '55-64', '65+')) then
    raise exception 'invalid_input';
  end if;
  insert into public.research_enrolments (user_id, version, age_band, consented_at) values (uid, p_version, band, now())
    on conflict (user_id) do update set version = excluded.version, age_band = excluded.age_band, consented_at = now()
    returning * into e;
  insert into public.research_consents (user_id, granted, adult, age_band, wording, version)
    values (uid, true, true, band, btrim(p_wording), p_version);
  return jsonb_build_object('version', e.version, 'age_band', e.age_band, 'consented_at', e.consented_at);
end;
$$;

-- Stop research use: the person is left out of every export made from now on. Exports already made cannot be
-- recalled. Records the withdrawal with the wording shown. Returns { withdrawn, past_exports }. Errors: not_signed_in.
create or replace function public.research_withdraw(p_wording text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select e.version into v from public.research_enrolments e where e.user_id = uid;
  if found then
    insert into public.research_consents (user_id, granted, adult, wording, version)
      values (uid, false, false, coalesce(nullif(btrim(left(p_wording, 4000)), ''), 'Research use stopped in the app.'), v);
    delete from public.research_enrolments e where e.user_id = uid;
  end if;
  return jsonb_build_object('withdrawn', true, 'past_exports', (select count(*) from public.research_inclusions i where i.user_id = uid));
end;
$$;

-- What the server holds for the signed-in person: { enrolment: { version, age_band, consented_at } or null, past_exports }.
create or replace function public.research_mine()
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
    'enrolment', (select jsonb_build_object('version', e.version, 'age_band', e.age_band, 'consented_at', e.consented_at)
                  from public.research_enrolments e where e.user_id = uid),
    'past_exports', (select count(*) from public.research_inclusions i where i.user_id = uid));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Admins
-- ---------------------------------------------------------------------------------------------------
-- The Research data tab: settings, how many people agree (only from k up), consent versions, past exports.
create or replace function public.admin_research_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.research_settings%rowtype;
  n integer;
begin
  perform public.require_admin('admin');
  select * into s from public.research_settings where id;
  select count(*) into n from public.research_source;
  return jsonb_build_object(
    'k', s.k, 'max_suppress_pct', s.max_suppress_pct, 'updated_at', s.updated_at,
    'consenting', case when n >= s.k then n end,
    'versions', (select coalesce(jsonb_agg(jsonb_build_object('version', v.version, 'people', case when v.c >= s.k then v.c end) order by v.version), '[]'::jsonb)
                 from (select x.version, count(*)::integer c from public.research_source x group by x.version) v),
    'exports', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'created_at', x.created_at, 'actor_email', x.actor_email,
                   'agreement_ref', x.agreement_ref, 'k', x.k, 'rows_out', x.rows_out, 'suppressed', x.suppressed, 'aggregate_noise', x.aggregate_noise,
                   'csv_sha256', x.csv_sha256, 'manifest_sha256', x.manifest_sha256) order by x.created_at desc), '[]'::jsonb)
                from (select * from public.research_exports order by created_at desc limit 50) x));
end;
$$;

-- Change k (10 to 100) and the largest share of people an export may leave out (0 to 20 per cent).
-- Errors: not_admin, reason_required, invalid_input.
create or replace function public.admin_research_settings_set(p_k integer, p_max_suppress_pct numeric, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  if p_k is null or p_k < 10 or p_k > 100 or p_max_suppress_pct is null or p_max_suppress_pct < 0 or p_max_suppress_pct > 20 then
    raise exception 'invalid_input';
  end if;
  update public.research_settings set k = p_k, max_suppress_pct = round(p_max_suppress_pct, 1), updated_at = now() where id;
  perform public.admin_log('research_settings', 'research', 'settings', p_reason,
    jsonb_build_object('k', p_k, 'max_suppress_pct', round(p_max_suppress_pct, 1)));
  return jsonb_build_object('k', p_k, 'max_suppress_pct', round(p_max_suppress_pct, 1));
end;
$$;

-- Makes one export for the research partner named in a data-sharing agreement: the dataset (CSV), aggregate counts
-- (CSV, with optional noise), a data dictionary (markdown) and a manifest (JSON) with the consent version counts, k,
-- the generation date and the SHA-256 of each file. Records it in research_exports, research_inclusions and the audit
-- log (the agreement reference is the reason). p_agreement_ref: the reference of the signed data-sharing agreement
-- (free text, required). Returns { export_id, files: { name: text }, report }.
-- Errors: not_signed_in, not_admin, reason_required (no agreement reference), invalid_input, too_few_people.
create or replace function public.admin_research_export(p_agreement_ref text, p_aggregate_noise boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
set client_min_messages = 'warning'
as $$
declare
  ref text := btrim(coalesce(p_agreement_ref, ''));
  s public.research_settings%rowtype;
  n integer; allowed integer; sup integer; best_sup integer; best_h integer;
  lc integer; lp integer; la integer; lm integer;
  bc integer; bp integer; ba integer; bm integer;
  kept integer; classes integer; smallest integer;
  eid uuid := gen_random_uuid();
  csv text; agg text; dict text; manifest jsonb; manifest_text text; versions jsonb; gen jsonb; noise boolean := coalesce(p_aggregate_noise, false);
  head text;
begin
  perform public.require_admin('admin', ref);
  if char_length(ref) > 200 or ref ~ '[[:cntrl:]]' then raise exception 'invalid_input'; end if;
  select * into s from public.research_settings where id;

  -- The rows, with a study id made with a key for this export only.
  perform set_config('research.salt', encode(extensions.gen_random_bytes(32), 'hex'), true);
  drop table if exists pg_temp.research_rows;
  create temporary table research_rows on commit drop as select d.* from public.research_dataset d;
  select count(*) into n from pg_temp.research_rows;
  allowed := floor(n * s.max_suppress_pct / 100.0);

  -- The least generalisation (fewest steps up the ladders; then fewest people left out) that leaves at most
  -- `allowed` people in groups smaller than k. With n >= k the top of every ladder always qualifies.
  best_h := null;
  for lc in 0 .. 2 loop for lp in 0 .. 2 loop for la in 0 .. 2 loop for lm in 0 .. 3 loop
    select coalesce(sum(g.c), 0) into sup from (
      select count(*) c from pg_temp.research_rows r
      group by public.research_g_course(r.course, lc), public.research_g_place(r.place, lp), public.research_g_age(r.age_band, la), public.research_g_month(r.start_month, lm)
    ) g where g.c < s.k;
    if sup <= allowed and (best_h is null or lc + lp + la + lm < best_h or (lc + lp + la + lm = best_h and sup < best_sup)) then
      best_h := lc + lp + la + lm; best_sup := sup; bc := lc; bp := lp; ba := la; bm := lm;
    end if;
  end loop; end loop; end loop; end loop;
  if best_h is null then bc := 2; bp := 2; ba := 2; bm := 3; end if;

  alter table pg_temp.research_rows add column g_course text, add column g_place text, add column g_age text, add column g_month text, add column keep boolean;
  update pg_temp.research_rows set g_course = public.research_g_course(course, bc), g_place = public.research_g_place(place, bp),
    g_age = public.research_g_age(age_band, ba), g_month = public.research_g_month(start_month, bm);
  update pg_temp.research_rows r set keep = g.c >= s.k
    from (select x.g_course, x.g_place, x.g_age, x.g_month, count(*) c from pg_temp.research_rows x group by 1, 2, 3, 4) g
    where g.g_course = r.g_course and g.g_place = r.g_place and g.g_age = r.g_age and g.g_month = r.g_month;
  select count(*) filter (where keep) into kept from pg_temp.research_rows;
  if kept = 0 then
    perform set_config('research.salt', '', true);
    raise exception 'too_few_people';
  end if;
  select count(*), min(c) into classes, smallest from (select count(*) c from pg_temp.research_rows where keep group by g_course, g_place, g_age, g_month) z;
  select coalesce(jsonb_object_agg(v, c), '{}'::jsonb) into versions from (select consent_version v, count(*) c from pg_temp.research_rows where keep group by 1) z;
  gen := jsonb_build_object('course', public.research_level_names() -> 'course' ->> bc, 'place', public.research_level_names() -> 'place' ->> bp,
                            'age_band', public.research_level_names() -> 'age_band' ->> ba, 'start_month', public.research_level_names() -> 'start_month' ->> bm);

  -- research-data.csv: kept rows only, in study id order (random).
  select string_agg(public.research_cell(f.name), ',' order by f.pos) into head from public.research_fields() f;
  select head || E'\r\n' || coalesce(string_agg(line, E'\r\n' order by sid), '') || E'\r\n' into csv from (
    select r.study_id sid, concat_ws(',', public.research_cell(r.study_id), public.research_cell(r.g_course), public.research_cell(r.g_place),
      public.research_cell(r.g_age), public.research_cell(r.g_month), public.research_cell(r.test_passed), public.research_cell(r.certificate),
      public.research_cell(r.weeks_to_certificate), public.research_cell(r.stops_done::text), public.research_cell(r.lessons_done::text),
      public.research_cell(r.theory_score_band), public.research_cell(r.theory_passed), public.research_cell(r.hazards_passed),
      public.research_cell(r.reading_passed), public.research_cell(r.practice_trial_done), public.research_cell(r.xp_band),
      public.research_wave_cells(r.w1), public.research_wave_cells(r.w6), public.research_wave_cells(r.w12)) as line
    from pg_temp.research_rows r where r.keep) z;

  -- aggregates.csv: counts per course group from the kept rows. A count from 1 to k-1 is not shown; when that leaves
  -- one hidden cell in a measure, the next smallest is hidden too (so it cannot be worked out from the total).
  -- With noise, every count shown gets a random whole number from -2 to +2 added (never below 0); the manifest says so.
  create temporary table research_agg on commit drop as
  with long as (
    select r.g_course grp, m.measure, m.val from pg_temp.research_rows r,
      lateral (values ('people', 'all'), ('test_passed', r.test_passed), ('certificate', r.certificate),
                      ('weeks_to_certificate', coalesce(r.weeks_to_certificate, 'no_certificate')),
                      ('w1_status', r.w1 ->> 'status'), ('w1_still_have', coalesce(r.w1 ->> 'still_have', 'not_answered')),
                      ('w1_vet_registered', coalesce(r.w1 ->> 'vet_registered', 'not_answered')), ('w1_insured', coalesce(r.w1 ->> 'insured', 'not_answered')),
                      ('w6_status', r.w6 ->> 'status'), ('w6_still_have', coalesce(r.w6 ->> 'still_have', 'not_answered')),
                      ('w6_vet_registered', coalesce(r.w6 ->> 'vet_registered', 'not_answered')), ('w6_insured', coalesce(r.w6 ->> 'insured', 'not_answered')),
                      ('w12_status', r.w12 ->> 'status'), ('w12_still_have', coalesce(r.w12 ->> 'still_have', 'not_answered')),
                      ('w12_vet_registered', coalesce(r.w12 ->> 'vet_registered', 'not_answered')), ('w12_insured', coalesce(r.w12 ->> 'insured', 'not_answered'))) m(measure, val)
    where r.keep
  )
  select grp, measure, val, count(*)::integer as cnt, count(*) between 1 and s.k - 1 as hidden from long group by grp, measure, val;
  update pg_temp.research_agg a set hidden = true
    from (select distinct on (x.grp, x.measure) x.grp, x.measure, x.val from pg_temp.research_agg x
          where not x.hidden and x.measure <> 'people'
            and (select count(*) from pg_temp.research_agg y where y.grp = x.grp and y.measure = x.measure and y.hidden) = 1
          order by x.grp, x.measure, x.cnt, x.val) z
    where a.grp = z.grp and a.measure = z.measure and a.val = z.val;
  select concat_ws(',', public.research_cell('course_group'), public.research_cell('measure'), public.research_cell('value'), public.research_cell('count'), public.research_cell('note'))
      || E'\r\n' || coalesce(string_agg(concat_ws(',', public.research_cell(grp), public.research_cell(measure), public.research_cell(val),
           public.research_cell(case when hidden then '' when noise then greatest(0, cnt + floor(random() * 5)::integer - 2)::text else cnt::text end),
           public.research_cell(case when hidden then 'fewer than ' || s.k || ' (or hidden so a small count cannot be worked out)' when noise then 'noise added' else '' end)),
         E'\r\n' order by grp, measure, val), '') || E'\r\n'
    into agg from pg_temp.research_agg;

  -- data-dictionary.md
  select concat_ws(E'\n',
    '# Trial Run research dataset: data dictionary', '',
    'Export ' || eid || ', generated ' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD') || ' (UTC). Data-sharing agreement: ' || ref || '.', '',
    '## Who is in it', '',
    'Only people who gave the separate research consent in the app, confirmed they are 18 or over, were signed in, and had not withdrawn when this export was made. Staff accounts are left out. One row per person. Everything is self-reported or recorded by the app; nothing has been checked against vet, insurance or microchip records.', '',
    '## De-identification', '',
    '- No names, email addresses, account ids, free text, postcodes, or dates finer than a month.',
    '- study_id is random for this export only. It is not the account id and cannot be linked to it or to any other export.',
    '- k-anonymity with k = ' || s.k || ' on the quasi-identifiers course, place, age_band and start_month: every combination of their values in the file is shared by at least ' || s.k || ' people.',
    '- Generalisation used in this export: course as ' || (gen ->> 'course') || '; place as ' || (gen ->> 'place') || '; age_band as ' || (gen ->> 'age_band') || '; start_month as ' || (gen ->> 'start_month') || '.',
    '- People left out (suppressed) because they were in a group smaller than k: ' || (n - kept) || ' of ' || n || '.',
    '- Row-level data has no random noise added. ' || case when noise then 'aggregates.csv has small random noise (a whole number from -2 to +2) on every count shown.' else 'aggregates.csv has no noise.' end,
    '- aggregates.csv hides counts from 1 to ' || (s.k - 1) || ', and one more count in a measure when only one would otherwise be hidden.', '',
    '## Columns of research-data.csv', '',
    '| Column | Meaning | Values |', '|---|---|---|',
    (select string_agg('| ' || f.name || ' | ' || replace(f.about, '|', '/') || ' | ' || replace(f.vals, '|', '/') || ' |', E'\n' order by f.pos) from public.research_fields() f), '',
    '## Columns of aggregates.csv', '',
    '| Column | Meaning |', '|---|---|',
    '| course_group | The course column as generalised in this export. |',
    '| measure | people (everyone in the group), test_passed, certificate, weeks_to_certificate, and per check-in wave the status, still_have, vet_registered and insured answers. |',
    '| value | The answer counted. not_answered means the question was left blank or the check-in not answered. |',
    '| count | How many people. Empty when hidden. |',
    '| note | Why a count is hidden, or that noise was added. |', '',
    '## Reading the data', '',
    '- People who agree to research use, sign in and answer check-ins are likely to differ from those who do not. Report response rates alongside any figure.',
    '- There is no comparison group. These data cannot show that the course caused any outcome.',
    '- Later check-in waves are answered by fewer, different people: do not read differences between waves as change in the same people unless the analysis is limited to people who answered both.')
    into dict;

  insert into public.research_exports (id, actor_email, agreement_ref, k, max_suppress_pct, people, rows_out, suppressed, generalisation,
                                       consent_versions, aggregate_noise, csv_sha256, aggregates_sha256, dictionary_sha256)
    values (eid, (select u.email from auth.users u where u.id = auth.uid()), ref, s.k, s.max_suppress_pct, n, kept, n - kept, gen, versions, noise,
            encode(extensions.digest(convert_to(csv, 'UTF8'), 'sha256'), 'hex'), encode(extensions.digest(convert_to(agg, 'UTF8'), 'sha256'), 'hex'),
            encode(extensions.digest(convert_to(dict, 'UTF8'), 'sha256'), 'hex'));
  insert into public.research_inclusions (export_id, user_id)
    select eid, x.user_id from public.research_source x
    where public.research_study_id(x.user_id) in (select r.study_id from pg_temp.research_rows r where r.keep);
  perform set_config('research.salt', '', true);   -- the key is gone: the study ids can no longer be made again

  manifest := jsonb_build_object(
    'format', 'trial-run-research-v1', 'export_id', eid, 'generated_on', to_char(now() at time zone 'UTC', 'YYYY-MM-DD'),
    'data_sharing_agreement', ref, 'k', s.k, 'max_suppression_pct', s.max_suppress_pct,
    'people_consenting', n, 'rows', kept, 'suppressed', n - kept, 'equivalence_classes', classes, 'smallest_class', smallest,
    'quasi_identifiers', jsonb_build_array('course', 'place', 'age_band', 'start_month'), 'generalisation', gen,
    'consent_versions', versions,
    'aggregate_noise', jsonb_build_object('applied', noise, 'method', case when noise then 'uniform whole number from -2 to +2 added to each count shown in aggregates.csv, never below 0' else 'none' end,
                                          'row_level', 'never'),
    'files', jsonb_build_object(
      'research-data.csv', encode(extensions.digest(convert_to(csv, 'UTF8'), 'sha256'), 'hex'),
      'aggregates.csv', encode(extensions.digest(convert_to(agg, 'UTF8'), 'sha256'), 'hex'),
      'data-dictionary.md', encode(extensions.digest(convert_to(dict, 'UTF8'), 'sha256'), 'hex')),
    'hash_algorithm', 'SHA-256 of the UTF-8 bytes of each file',
    'notes', jsonb_build_array(
      'Withdrawals after this date remove people from later exports only. This file cannot be recalled; the recipient must not try to re-identify anyone (see the data-sharing agreement).',
      'Self-reported answers from people who chose to take part: no causal claims.'));
  manifest_text := jsonb_pretty(manifest) || E'\n';
  update public.research_exports set manifest_sha256 = encode(extensions.digest(convert_to(manifest_text, 'UTF8'), 'sha256'), 'hex') where id = eid;
  perform public.admin_log('research_export', 'research_export', eid::text, ref,
    jsonb_build_object('rows', kept, 'suppressed', n - kept, 'k', s.k, 'aggregate_noise', noise,
                       'manifest_sha256', encode(extensions.digest(convert_to(manifest_text, 'UTF8'), 'sha256'), 'hex')));
  drop table if exists pg_temp.research_rows;
  drop table if exists pg_temp.research_agg;
  return jsonb_build_object('export_id', eid,
    'report', jsonb_build_object('people', n, 'rows', kept, 'suppressed', n - kept, 'k', s.k, 'generalisation', gen,
                                 'equivalence_classes', classes, 'smallest_class', smallest, 'consent_versions', versions, 'aggregate_noise', noise),
    'files', jsonb_build_object('research-data.csv', csv, 'aggregates.csv', agg, 'data-dictionary.md', dict, 'manifest.json', manifest_text));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download my data, and the admin export: a "research" section
-- ---------------------------------------------------------------------------------------------------
create or replace function public.research_export_for(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enrolment', (select to_jsonb(e) - 'user_id' from public.research_enrolments e where e.user_id = p_uid),
    'consents', (select coalesce(jsonb_agg(to_jsonb(c) - 'user_id' - 'id' order by c.created_at), '[]'::jsonb) from public.research_consents c where c.user_id = p_uid),
    'exports_included_in', (select coalesce(jsonb_agg(jsonb_build_object('generated_at', x.created_at, 'data_sharing_agreement', x.agreement_ref) order by x.created_at), '[]'::jsonb)
                            from public.research_inclusions i join public.research_exports x on x.id = i.export_id where i.user_id = p_uid))
$$;

alter function public.user_data_export(uuid) rename to user_data_export_before_research;
revoke execute on function public.user_data_export_before_research(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_research(p_uid) || jsonb_build_object('research', public.research_export_for(p_uid));
end;
$$;
-- Deleting an account: the enrolment, consent records and inclusion records go with it (on delete cascade). The
-- export records themselves hold no account id. Nothing to add to delete_user_data.


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.research_settings, public.research_enrolments, public.research_consents, public.research_exports,
  public.research_inclusions, public.research_source, public.research_dataset from public, anon, authenticated;
revoke all on sequence public.research_consents_id_seq from public, anon, authenticated;
grant select on public.research_enrolments, public.research_consents, public.research_inclusions to authenticated;

revoke execute on function public.research_g_course(text, integer), public.research_g_place(text, integer), public.research_g_age(text, integer),
  public.research_g_month(text, integer), public.research_level_names(), public.research_int(jsonb), public.research_ms_date(jsonb),
  public.research_true_count(jsonb), public.research_pct_band(integer, integer), public.research_yn(boolean), public.research_cell(text), public.research_study_id(uuid),
  public.research_wave(jsonb), public.research_wave_cells(jsonb), public.research_fields(), public.research_consent(text, text, boolean, text), public.research_withdraw(text),
  public.research_mine(), public.admin_research_summary(), public.admin_research_settings_set(integer, numeric, text),
  public.admin_research_export(text, boolean), public.research_export_for(uuid), public.user_data_export(uuid)
  from public, anon, authenticated;
grant execute on function public.research_consent(text, text, boolean, text), public.research_withdraw(text), public.research_mine(),
  public.admin_research_summary(), public.admin_research_settings_set(integer, numeric, text), public.admin_research_export(text, boolean)
  to authenticated;
