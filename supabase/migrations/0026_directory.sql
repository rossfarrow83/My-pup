-- Trial Run: the verified provider directory (directory flag, off; docs/directory.md).
-- Runs after 0001 to 0025. It uses 0005's require_admin() and admin_log(), 0001's random_code() and set_updated_at(),
-- reads concern_reports (0005) for the open reports about a listing, and wraps user_data_export (0021, 0023, 0024)
-- and delete_user_data (0021, 0023) the way earlier migrations did. With the flag off nothing calls anything here.
--
-- What this creates
--   directory_bodies        the membership bodies staff accept for trainers and behaviourists. Seeded EMPTY on
--                           purpose: which bodies to accept is for the owner and a lawyer to decide (docs/directory.md,
--                           legal-review-list.md). Admins add and switch them off in the console (audited).
--   directory_applications  one row per business that applied: public details (shown once approved), private contact
--                           details (staff only), the evidence they gave, their declarations and the consent wording
--                           they saw, staff checks, labels (paid, referral) and the verification and re-verification dates.
--   directory_history       every status change, with who made it and why.
--   directory_notes         internal staff notes (never shown to the business or the public).
--
--   directory_apply()       the public application page (www/provider-apply.html): anyone may call it, signed in or
--                           not. Checks every field, refuses breeders and puppy or kitten sellers, rate limits, and saves
--                           the application as "pending". It never approves anything.
--   directory_listings()    the app's Near you screen: approved listings whose re-verification date has not passed,
--                           public fields only, optionally for one postcode AREA (the letters, such as "EH"). The app
--                           never sends the district or town someone typed; it filters on the phone (docs/directory.md).
--                           Ordered by name: payment never changes the order or whether a business is listed.
--   directory_expire()      approved listings past their re-verification date become "lapsed" (nightly with pg_cron
--                           if installed, and each time staff open the queue).
--   admin_directory_*()     the admin console's Directory tab. Moderators review: the queue, the evidence checklist,
--                           notes, moving an application to "in review" or back to "pending". Admins also approve,
--                           reject, suspend, reinstate, set the paid and referral labels, export a business's record,
--                           remove a listing for good (typed confirmation: the reference) and edit the accepted bodies.
--                           Every call checks admin_users and writes to admin_audit with the reason.
--
-- Security model: RLS is on and there are no policies and no grants on the tables. Only the security definer functions
-- below read or write them. The public (anon) key can run directory_apply() and directory_listings() only.
--
-- Privacy: businesses do not need an account. The contact name, email and phone are for staff only. Download my data
-- (export_my_data, admin_export_user) includes applications whose contact email is the account's email; deleting that
-- account deletes those applications that are not, or were never, listed (pending, in review, rejected). A listing that
-- was approved stays as a business record until the business asks staff to remove it (docs/directory.md; legal review
-- P48 to P55).


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.directory_bodies (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 2 and 160),
  types        text[] not null default array['trainer', 'behaviourist']
               check (cardinality(types) between 1 and 2 and types <@ array['trainer', 'behaviourist']::text[]),
  register_url text check (register_url is null or (char_length(register_url) <= 400 and register_url ~ '^https://[^[:space:]"<>'']+$')),
  note         text check (char_length(note) <= 500),
  active       boolean not null default true,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index directory_bodies_name_idx on public.directory_bodies (lower(btrim(name)));
create trigger directory_bodies_updated_at before update on public.directory_bodies
  for each row execute function public.set_updated_at();

create table public.directory_applications (
  id              uuid primary key default gen_random_uuid(),
  reference       text not null unique default ('D' || public.random_code(7)),   -- quoted by the business and in reports
  type            text not null check (type in ('vet', 'trainer', 'behaviourist', 'groomer', 'walker', 'boarding', 'rescue')),
  status          text not null default 'pending' check (status in ('pending', 'in_review', 'approved', 'rejected', 'suspended', 'lapsed')),
  -- Public once approved
  business_name   text not null check (char_length(btrim(business_name)) between 2 and 120),
  description     text check (char_length(description) <= 300),
  website         text check (website is null or (char_length(website) <= 300 and website ~ '^https://[^[:space:]"<>'']+$')),
  public_phone    text check (public_phone is null or public_phone ~ '^\+?[0-9][0-9 ()-]{5,24}$'),
  public_email    text check (public_email is null or (char_length(public_email) <= 254 and public_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  town            text not null check (char_length(btrim(town)) between 2 and 60),
  nation          text not null check (nation in ('eng', 'sco', 'wal', 'ni')),
  -- Postcode districts served, such as EH6 (never full postcodes)
  areas           text[] not null check (cardinality(areas) between 1 and 40
                    and array_to_string(areas, ',') ~ '^[A-Z]{1,2}[0-9][A-Z0-9]?(,[A-Z]{1,2}[0-9][A-Z0-9]?)*$'),
  -- Staff only
  contact_name    text not null check (char_length(btrim(contact_name)) between 2 and 80),
  contact_email   text not null check (char_length(contact_email) <= 254 and contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  contact_phone   text check (contact_phone is null or contact_phone ~ '^\+?[0-9][0-9 ()-]{5,24}$'),
  evidence        jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence) = 'object' and octet_length(evidence::text) <= 3000),
  declarations    jsonb not null default '{}'::jsonb check (jsonb_typeof(declarations) = 'object' and octet_length(declarations::text) <= 1000),
  consent_wording text not null check (char_length(consent_wording) between 20 and 3000),
  terms_version   text not null check (char_length(terms_version) between 1 and 40),
  -- Staff checks: { check: { "state": "done" | "not_needed", "note": text, "by": uuid, "at": timestamptz } }
  checks          jsonb not null default '{}'::jsonb check (jsonb_typeof(checks) = 'object' and octet_length(checks::text) <= 6000),
  paid            boolean not null default false,
  referral        boolean not null default false,
  verified_at     timestamptz,
  verified_by     uuid,                                     -- an admin; no foreign key (the record outlives the account)
  reverify_by     date,
  submitted_at    timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (status <> 'approved' or (verified_at is not null and reverify_by is not null))
);
create index directory_applications_status_idx on public.directory_applications (status, submitted_at);
create index directory_applications_email_idx on public.directory_applications (lower(contact_email));
create index directory_applications_areas_idx on public.directory_applications using gin (areas);
create trigger directory_applications_updated_at before update on public.directory_applications
  for each row execute function public.set_updated_at();

create table public.directory_history (
  id             bigint generated always as identity primary key,
  application_id uuid not null references public.directory_applications (id) on delete cascade,
  from_status    text,
  to_status      text not null,
  actor_id       uuid,                                    -- null: the business itself, or the nightly expiry
  actor_role     text,
  reason         text check (char_length(reason) <= 1000),
  created_at     timestamptz not null default now()
);
create index directory_history_app_idx on public.directory_history (application_id, created_at);

create table public.directory_notes (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.directory_applications (id) on delete cascade,
  author_id      uuid,
  note           text not null check (char_length(btrim(note)) between 1 and 2000),
  created_at     timestamptz not null default now()
);
create index directory_notes_app_idx on public.directory_notes (application_id, created_at);

alter table public.directory_bodies       enable row level security;
alter table public.directory_applications enable row level security;
alter table public.directory_history      enable row level security;
alter table public.directory_notes        enable row level security;
revoke all on public.directory_bodies, public.directory_applications, public.directory_history, public.directory_notes
  from public, anon, authenticated;
revoke all on sequence public.directory_history_id_seq from public, anon, authenticated;
-- No policies and no grants: the functions below are the only way in.


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------
-- What staff must check for each type before an admin can approve (docs/directory.md, "Verification standard").
--   rcvs           the practice or vet is on the RCVS register, with the number given
--   body_accepted  the membership body is on the accepted list (directory_bodies)
--   membership     the membership is confirmed (the body's public register, or with the body)
--   insurance      an insurance certificate was seen and is in date
--   licence        the council licence was seen on the council's public register (groomers and walkers: or staff
--                  recorded that their services need none, state "not_needed"; needs legal check)
--   charity        the charity (or company) number matches the business on the regulator's register
--   identity       the application came from the business (its published email, phone or website)
--   not_breeder    not a breeder, and does not sell puppies or kittens (its website and adverts were looked at)
--   methods        signed the reward-based methods promise (a declaration, not verified)
create or replace function public.directory_required_checks(p_type text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'vet' then array['rcvs', 'identity', 'not_breeder']
    when 'trainer' then array['body_accepted', 'membership', 'insurance', 'identity', 'not_breeder', 'methods']
    when 'behaviourist' then array['body_accepted', 'membership', 'insurance', 'identity', 'not_breeder', 'methods']
    when 'groomer' then array['licence', 'insurance', 'identity', 'not_breeder']
    when 'walker' then array['licence', 'insurance', 'identity', 'not_breeder', 'methods']
    when 'boarding' then array['licence', 'insurance', 'identity', 'not_breeder', 'methods']
    when 'rescue' then array['charity', 'identity', 'not_breeder']
    else '{}'::text[] end;
$$;

-- Breeders and puppy or kitten sellers are never listed, whatever the type.
create or replace function public.directory_is_breeder(p_text text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_text, '') ~* '(\mbreed(er|ers|ing)\M|\mpupp(y|ies) for sale\M|\mkittens? for sale\M|\m(puppy|kitten) sales?\M|\mstud (dog|dogs|cat|cats)\M|\msell(s|ing)? (puppies|kittens|dogs|cats)\M|\mlitters? (available|due)\M)';
$$;

-- "eh6 " -> "EH6"; null when it is not a postcode district (never a full postcode).
create or replace function public.directory_district(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when upper(btrim(coalesce(p, ''))) ~ '^[A-Z]{1,2}[0-9][A-Z0-9]?$' then upper(btrim(p)) else null end;
$$;

-- The public fields of a listing, the same shape for directory_listings() and the admin preview.
create or replace function public.directory_public_json(a public.directory_applications)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'ref', a.reference, 'type', a.type, 'name', a.business_name, 'description', a.description, 'website', a.website,
    'phone', a.public_phone, 'email', a.public_email, 'town', a.town, 'nation', a.nation, 'areas', to_jsonb(a.areas),
    'body', case when a.type in ('trainer', 'behaviourist') then a.evidence ->> 'body_name' end,
    'checked', (select coalesce(jsonb_agg(c order by o), '[]'::jsonb)
                from unnest(public.directory_required_checks(a.type)) with ordinality as r(c, o)
                where a.checks -> c ->> 'state' = 'done'),
    'verified_on', to_char(a.verified_at at time zone 'Europe/London', 'YYYY-MM-DD'),
    'paid', a.paid, 'referral', a.referral);
$$;

-- Approved listings past their re-verification date stop showing and become "lapsed". Returns how many.
create or replace function public.directory_expire()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  with gone as (
    update public.directory_applications a set status = 'lapsed'
      where a.status = 'approved' and a.reverify_by < (now() at time zone 'Europe/London')::date
      returning a.id)
  insert into public.directory_history (application_id, from_status, to_status, reason)
    select g.id, 'approved', 'lapsed', 'Re-verification date passed' from gone g;
  get diagnostics n = row_count;
  return n;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The public application page (www/provider-apply.html)
-- ---------------------------------------------------------------------------------------------------
-- p is one JSON object:
--   { type, business_name, description, website, public_phone, public_email, town, nation, areas: ["EH6", ...],
--     contact_name, contact_email, contact_phone, evidence: {...}, declarations: {...}, consent_wording, terms_version }
-- evidence per type:
--   vet           rcvs_kind ("practice" or "vet"), rcvs_number
--   trainer, behaviourist   body_name, membership_number, insurer
--   groomer, walker         licence_needed (boolean), licence_council and licence_number when it is true, insurer
--   boarding                licence_council, licence_number, licence_expiry (YYYY-MM-DD, not past), insurer
--   rescue                  charity_number, regulator (optional: "ccew", "oscr", "ccni", "other")
-- declarations: accurate, not_breeder, terms, notice (all true); methods (true) for trainers, behaviourists, walkers
-- and boarding; insurance (true: they hold public liability insurance and will show the certificate) for every type but
-- vets and rescues.
-- Returns the reference. Errors: invalid_input, invalid_email, no_breeders, already_applied, too_many_requests.
-- Rate limits: 3 a day for one contact email, 40 an hour in all. Cloudflare Turnstile: with config.js
-- directoryApplyUrl and turnstileSiteKey the page posts to the email Worker's /forms/directory, which checks the token
-- before calling this function with the public key (worker/email/src/store.ts).
create or replace function public.directory_apply(p jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text := p ->> 'type';
  ev jsonb := coalesce(p -> 'evidence', '{}'::jsonb);
  dc jsonb := coalesce(p -> 'declarations', '{}'::jsonb);
  em text := lower(btrim(coalesce(p ->> 'contact_email', '')));
  pe text := nullif(lower(btrim(coalesce(p ->> 'public_email', ''))), '');
  nm text := regexp_replace(btrim(coalesce(p ->> 'business_name', '')), '\s+', ' ', 'g');
  ds text := nullif(btrim(coalesce(p ->> 'description', '')), '');
  ar text[];
  areas_ok boolean;
  e jsonb;
  ref text;
  new_id uuid;
  expiry date;
  txt text := '^[^<>]*$';
  num text := '^[A-Za-z0-9][A-Za-z0-9 /.-]{0,39}$';
begin
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(ev) <> 'object' or jsonb_typeof(dc) <> 'object'
     or jsonb_typeof(p -> 'areas') is distinct from 'array' or octet_length(p::text) > 8000 then
    raise exception 'invalid_input';
  end if;
  if t is null or t not in ('vet', 'trainer', 'behaviourist', 'groomer', 'walker', 'boarding', 'rescue') then raise exception 'invalid_input'; end if;
  if char_length(em) > 254 or em !~* '^[^@[:space:]<>]+@[^@[:space:]<>]+\.[^@[:space:]<>]+$' then raise exception 'invalid_email'; end if;
  if pe is not null and (char_length(pe) > 254 or pe !~* '^[^@[:space:]<>]+@[^@[:space:]<>]+\.[^@[:space:]<>]+$') then raise exception 'invalid_email'; end if;
  if char_length(nm) not between 2 and 120 or nm !~ txt or char_length(coalesce(ds, '')) > 300 or coalesce(ds, '') !~ txt
     or char_length(btrim(coalesce(p ->> 'town', ''))) not between 2 and 60 or (p ->> 'town') !~ txt
     or char_length(btrim(coalesce(p ->> 'contact_name', ''))) not between 2 and 80 or (p ->> 'contact_name') !~ txt
     or coalesce(p ->> 'nation', '') not in ('eng', 'sco', 'wal', 'ni')
     or (nullif(btrim(coalesce(p ->> 'website', '')), '') is not null and (char_length(btrim(p ->> 'website')) > 300 or btrim(p ->> 'website') !~ '^https://[^[:space:]"<>'']+$'))
     or (nullif(btrim(coalesce(p ->> 'public_phone', '')), '') is not null and btrim(p ->> 'public_phone') !~ '^\+?[0-9][0-9 ()-]{5,24}$')
     or (nullif(btrim(coalesce(p ->> 'contact_phone', '')), '') is not null and btrim(p ->> 'contact_phone') !~ '^\+?[0-9][0-9 ()-]{5,24}$') then
    raise exception 'invalid_input';
  end if;
  -- Postcode districts only: every entry must be one, at most 40, no repeats.
  select array_agg(distinct public.directory_district(x)), bool_and(public.directory_district(x) is not null)
    into ar, areas_ok from jsonb_array_elements_text(p -> 'areas') x;
  if ar is null or areas_ok is not true or cardinality(ar) not between 1 and 40 then
    raise exception 'invalid_input';
  end if;
  -- Declarations: always the same four; the reward-based methods promise for the types that handle animals' training.
  if (dc ->> 'accurate') is distinct from 'true' or (dc ->> 'not_breeder') is distinct from 'true' or (dc ->> 'terms') is distinct from 'true'
     or (dc ->> 'notice') is distinct from 'true'
     or (t in ('trainer', 'behaviourist', 'walker', 'boarding') and (dc ->> 'methods') is distinct from 'true')
     or (t in ('trainer', 'behaviourist', 'groomer', 'walker', 'boarding') and (dc ->> 'insurance') is distinct from 'true') then
    raise exception 'invalid_input';
  end if;
  -- Evidence for the verification standard of the type. Only the fields of the type are kept.
  if t = 'vet' then
    if coalesce(ev ->> 'rcvs_kind', '') not in ('practice', 'vet') or coalesce(ev ->> 'rcvs_number', '') !~ num then raise exception 'invalid_input'; end if;
    e := jsonb_build_object('rcvs_kind', ev ->> 'rcvs_kind', 'rcvs_number', btrim(ev ->> 'rcvs_number'));
  elsif t in ('trainer', 'behaviourist') then
    if char_length(btrim(coalesce(ev ->> 'body_name', ''))) not between 2 and 160 or (ev ->> 'body_name') !~ txt
       or coalesce(ev ->> 'membership_number', '') !~ num or char_length(btrim(coalesce(ev ->> 'insurer', ''))) not between 2 and 80 or (ev ->> 'insurer') !~ txt then
      raise exception 'invalid_input';
    end if;
    e := jsonb_build_object('body_name', regexp_replace(btrim(ev ->> 'body_name'), '\s+', ' ', 'g'), 'membership_number', btrim(ev ->> 'membership_number'),
      'insurer', btrim(ev ->> 'insurer'));
  elsif t in ('groomer', 'walker', 'boarding') then
    if char_length(btrim(coalesce(ev ->> 'insurer', ''))) not between 2 and 80 or (ev ->> 'insurer') !~ txt then raise exception 'invalid_input'; end if;
    if t = 'boarding' or (ev ->> 'licence_needed') = 'true' then
      if char_length(btrim(coalesce(ev ->> 'licence_council', ''))) not between 2 and 80 or (ev ->> 'licence_council') !~ txt
         or coalesce(ev ->> 'licence_number', '') !~ num then
        raise exception 'invalid_input';
      end if;
      if t = 'boarding' then
        begin
          expiry := case when coalesce(ev ->> 'licence_expiry', '') ~ '^\d{4}-\d{2}-\d{2}$' then (ev ->> 'licence_expiry')::date end;
        exception when others then
          expiry := null;
        end;
        if expiry is null or expiry < (now() at time zone 'Europe/London')::date then raise exception 'invalid_input'; end if;
      end if;
      e := jsonb_build_object('licence_needed', true, 'licence_council', btrim(ev ->> 'licence_council'), 'licence_number', btrim(ev ->> 'licence_number'),
        'licence_expiry', to_char(expiry, 'YYYY-MM-DD'), 'insurer', btrim(ev ->> 'insurer'));
    elsif (ev ->> 'licence_needed') = 'false' then
      e := jsonb_build_object('licence_needed', false, 'insurer', btrim(ev ->> 'insurer'));
    else
      raise exception 'invalid_input';
    end if;
  else  -- rescue
    if coalesce(ev ->> 'charity_number', '') !~ num or coalesce(ev ->> 'regulator', 'other') not in ('ccew', 'oscr', 'ccni', 'other') then raise exception 'invalid_input'; end if;
    e := jsonb_build_object('charity_number', btrim(ev ->> 'charity_number'), 'regulator', coalesce(ev ->> 'regulator', 'other'));
  end if;
  if public.directory_is_breeder(nm || ' ' || coalesce(ds, '') || ' ' || coalesce(p ->> 'website', '')) then raise exception 'no_breeders'; end if;
  if char_length(coalesce(p ->> 'consent_wording', '')) not between 20 and 3000 or char_length(coalesce(p ->> 'terms_version', '')) not between 1 and 40 then
    raise exception 'invalid_input';
  end if;

  -- Rate limits, then one open application per business and contact.
  if (select count(*) from public.directory_applications a where lower(a.contact_email) = em and a.submitted_at > now() - interval '1 day') >= 3
     or (select count(*) from public.directory_applications a where a.submitted_at > now() - interval '1 hour') >= 40 then
    raise exception 'too_many_requests';
  end if;
  if exists (select 1 from public.directory_applications a where lower(a.contact_email) = em and lower(a.business_name) = lower(nm)
             and a.type = t and a.status in ('pending', 'in_review', 'approved')) then
    raise exception 'already_applied';
  end if;

  begin
    insert into public.directory_applications (type, business_name, description, website, public_phone, public_email, town, nation, areas,
        contact_name, contact_email, contact_phone, evidence, declarations, consent_wording, terms_version)
      values (t, nm, ds, nullif(btrim(coalesce(p ->> 'website', '')), ''), nullif(btrim(coalesce(p ->> 'public_phone', '')), ''), pe,
        btrim(p ->> 'town'), p ->> 'nation', ar, btrim(p ->> 'contact_name'), em, nullif(btrim(coalesce(p ->> 'contact_phone', '')), ''),
        e, jsonb_build_object('accurate', true, 'not_breeder', true, 'terms', true, 'notice', true,
          'methods', case when t in ('trainer', 'behaviourist', 'walker', 'boarding') then true end,
          'insurance', case when t in ('trainer', 'behaviourist', 'groomer', 'walker', 'boarding') then true end, 'at', now()),
        p ->> 'consent_wording', p ->> 'terms_version')
      returning directory_applications.id, directory_applications.reference into new_id, ref;
  exception when check_violation or string_data_right_truncation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'invalid_input';
  end;
  insert into public.directory_history (application_id, from_status, to_status, reason) values (new_id, null, 'pending', 'Applied');
  return ref;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The app: approved, unexpired listings, public fields only
-- ---------------------------------------------------------------------------------------------------
-- p_area: a postcode AREA (one or two letters, such as "EH"), or null for every listing. The district or town someone
-- typed never reaches the server: the app sends the letters at most and matches the district on the phone.
create or replace function public.directory_listings(p_area text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a text := upper(btrim(coalesce(p_area, '')));
begin
  if a <> '' and a !~ '^[A-Z]{1,2}$' then raise exception 'invalid_input'; end if;
  return (select coalesce(jsonb_agg(public.directory_public_json(x) order by lower(x.business_name), x.reference), '[]'::jsonb)
          from (select * from public.directory_applications d
                where d.status = 'approved' and d.reverify_by >= (now() at time zone 'Europe/London')::date
                  and (a = '' or exists (select 1 from unnest(d.areas) z where z ~ ('^' || a || '[0-9]')))
                order by lower(d.business_name), d.reference limit 500) x);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The admin console's Directory tab
-- ---------------------------------------------------------------------------------------------------
-- One application as the console shows it: everything, with the checks it needs, notes, history and the number of open
-- support-page concerns that quote its reference.
create or replace function public.directory_admin_json(a public.directory_applications)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(a) - 'checks' || jsonb_build_object(
    'required', to_jsonb(public.directory_required_checks(a.type)),
    'checks', (select coalesce(jsonb_object_agg(k, v || jsonb_build_object('by_email', (select u.email from auth.users u where u.id::text = v ->> 'by'))), '{}'::jsonb)
               from jsonb_each(a.checks) as c(k, v)),
    'body_accepted', case when a.type in ('trainer', 'behaviourist') then exists (
        select 1 from public.directory_bodies b where b.active and lower(btrim(b.name)) = lower(btrim(a.evidence ->> 'body_name')) and a.type = any (b.types)) end,
    'body_register', case when a.type in ('trainer', 'behaviourist') then (
        select b.register_url from public.directory_bodies b where b.active and lower(btrim(b.name)) = lower(btrim(a.evidence ->> 'body_name')) limit 1) end,
    'verified_by_email', (select u.email from auth.users u where u.id = a.verified_by),
    'public', public.directory_public_json(a),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('note', n.note, 'author', (select u.email from auth.users u where u.id = n.author_id),
                'created_at', n.created_at) order by n.created_at), '[]'::jsonb) from public.directory_notes n where n.application_id = a.id),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('from', h.from_status, 'to', h.to_status, 'reason', h.reason, 'role', h.actor_role,
                'actor', (select u.email from auth.users u where u.id = h.actor_id), 'created_at', h.created_at) order by h.created_at, h.id), '[]'::jsonb)
                from public.directory_history h where h.application_id = a.id),
    'open_concerns', (select count(*) from public.concern_reports c where c.status = 'open'
                        and (position(a.reference in upper(coalesce(c.about, ''))) > 0 or position(a.reference in upper(c.details)) > 0)));
$$;

-- p_status: open (pending and in review), due (approved and due for re-verification within 30 days, or lapsed),
-- approved, rejected, suspended, lapsed or all. Oldest first. Recorded in the audit log.
create or replace function public.admin_directory_queue(p_status text default 'open')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  st text := coalesce(p_status, 'open');
begin
  perform public.require_admin('moderator');
  if st not in ('open', 'due', 'approved', 'rejected', 'suspended', 'lapsed', 'all') then raise exception 'invalid_input'; end if;
  perform public.directory_expire();
  perform public.admin_log('directory_queue_viewed', 'directory', st, 'Viewed in the admin console', '{}'::jsonb);
  return (select coalesce(jsonb_agg(public.directory_admin_json(a) order by
            case when st = 'due' then coalesce(a.reverify_by, current_date) end, a.submitted_at), '[]'::jsonb)
          from public.directory_applications a
          where case st when 'open' then a.status in ('pending', 'in_review')
                        when 'due' then a.status = 'lapsed' or (a.status = 'approved' and a.reverify_by <= current_date + 30)
                        when 'all' then true
                        else a.status = st end);
end;
$$;

-- Ticks (or unticks) one item of the evidence checklist. Moderators and admins. p_state: done, not_needed (only the
-- licence of a groomer or walker) or open. A reason is required: say what you checked and where.
create or replace function public.admin_directory_check(p_id uuid, p_check text, p_state text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.directory_applications%rowtype;
  r text := public.require_admin('moderator', p_reason);
begin
  select * into a from public.directory_applications x where x.id = p_id for update;
  if a.id is null then raise exception 'not_found'; end if;
  if p_check is null or not (p_check = any (public.directory_required_checks(a.type))) or p_state not in ('done', 'not_needed', 'open')
     or (p_state = 'not_needed' and not (p_check = 'licence' and a.type in ('groomer', 'walker'))) then
    raise exception 'invalid_input';
  end if;
  if p_check = 'body_accepted' and p_state = 'done' and not exists (
       select 1 from public.directory_bodies b where b.active and lower(btrim(b.name)) = lower(btrim(a.evidence ->> 'body_name')) and a.type = any (b.types)) then
    raise exception 'body_not_accepted';
  end if;
  update public.directory_applications x set checks = case when p_state = 'open' then x.checks - p_check
      else x.checks || jsonb_build_object(p_check, jsonb_build_object('state', p_state, 'note', left(btrim(p_reason), 300), 'by', auth.uid(), 'at', now())) end
    where x.id = a.id;
  perform public.admin_log('directory_check', 'directory', a.reference, p_reason, jsonb_build_object('check', p_check, 'state', p_state));
  return (select public.directory_admin_json(x) from public.directory_applications x where x.id = a.id);
end;
$$;

create or replace function public.admin_directory_note(p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ref text;
begin
  perform public.require_admin('moderator', p_note);
  select a.reference into ref from public.directory_applications a where a.id = p_id;
  if ref is null then raise exception 'not_found'; end if;
  insert into public.directory_notes (application_id, author_id, note) values (p_id, auth.uid(), left(btrim(p_note), 2000));
  perform public.admin_log('directory_note', 'directory', ref, 'Internal note added', '{}'::jsonb);
end;
$$;

-- Status changes. Moderators: in_review and pending (back to the queue). Admins also: approved (every required check
-- ticked, and for trainers and behaviourists a body on the accepted list), rejected, suspended. Approving sets the
-- verification date to now and the re-verification date to p_reverify, or 12 months from today when empty (at most 24
-- months). Approving again (a lapsed or suspended listing, or one due) is how re-verification is recorded.
create or replace function public.admin_directory_decide(p_id uuid, p_status text, p_reason text, p_reverify date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.directory_applications%rowtype;
  r text := public.require_admin('moderator', p_reason);
  today date := (now() at time zone 'Europe/London')::date;
  due date;
begin
  select * into a from public.directory_applications x where x.id = p_id for update;
  if a.id is null then raise exception 'not_found'; end if;
  if p_status is null or p_status not in ('pending', 'in_review', 'approved', 'rejected', 'suspended') then raise exception 'invalid_input'; end if;
  if p_status in ('approved', 'rejected', 'suspended') and r <> 'admin' then raise exception 'not_admin'; end if;
  -- Which moves are allowed from where.
  if not (
       (p_status = 'in_review' and a.status = 'pending')
    or (p_status = 'pending' and a.status in ('in_review', 'rejected'))
    or (p_status = 'approved' and a.status in ('pending', 'in_review', 'approved', 'suspended', 'lapsed'))
    or (p_status = 'rejected' and a.status in ('pending', 'in_review'))
    or (p_status = 'suspended' and a.status in ('approved', 'lapsed'))) then
    raise exception 'not_allowed';
  end if;
  if p_status = 'approved' then
    if exists (select 1 from unnest(public.directory_required_checks(a.type)) c
               where coalesce(a.checks -> c ->> 'state', '') not in ('done', 'not_needed')) then
      raise exception 'checks_incomplete';
    end if;
    if a.type in ('trainer', 'behaviourist') and not exists (select 1 from public.directory_bodies b where b.active
         and lower(btrim(b.name)) = lower(btrim(a.evidence ->> 'body_name')) and a.type = any (b.types)) then
      raise exception 'body_not_accepted';
    end if;
    if a.type = 'boarding' and coalesce(a.evidence ->> 'licence_expiry', '') ~ '^\d{4}-\d{2}-\d{2}$' and (a.evidence ->> 'licence_expiry')::date < today then
      raise exception 'licence_expired';
    end if;
    due := coalesce(p_reverify, (today + interval '12 months')::date);
    if due <= today or due > (today + interval '24 months')::date then raise exception 'invalid_input'; end if;
    update public.directory_applications x set status = 'approved', verified_at = now(), verified_by = auth.uid(), reverify_by = due where x.id = a.id;
  else
    update public.directory_applications x set status = p_status where x.id = a.id;
  end if;
  insert into public.directory_history (application_id, from_status, to_status, actor_id, actor_role, reason)
    values (a.id, a.status, p_status, auth.uid(), r, left(btrim(p_reason), 1000));
  perform public.admin_log('directory_status', 'directory', a.reference, p_reason,
    jsonb_build_object('from', a.status, 'to', p_status, 'reverify_by', case when p_status = 'approved' then due end));
  return (select public.directory_admin_json(x) from public.directory_applications x where x.id = a.id);
end;
$$;

-- The paid partnership and referral labels (admins). Shown on the listing exactly like partners in Near you; they never
-- change the order or whether a business is listed.
create or replace function public.admin_directory_labels(p_id uuid, p_paid boolean, p_referral boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ref text;
begin
  perform public.require_admin('admin', p_reason);
  update public.directory_applications a set paid = coalesce(p_paid, false), referral = coalesce(p_referral, false)
    where a.id = p_id returning a.reference into ref;
  if ref is null then raise exception 'not_found'; end if;
  perform public.admin_log('directory_labels', 'directory', ref, p_reason, jsonb_build_object('paid', coalesce(p_paid, false), 'referral', coalesce(p_referral, false)));
end;
$$;

-- Removes an application or listing for good, with its notes and history (for example when the business asks, or
-- after a serious report). Admins, with the reference typed to confirm. The audit log keeps the reference, the type and
-- the status it had, and nothing else about the business.
create or replace function public.admin_directory_remove(p_id uuid, p_reason text, p_confirm text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.directory_applications%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  select * into a from public.directory_applications x where x.id = p_id;
  if a.id is null then raise exception 'not_found'; end if;
  if upper(btrim(coalesce(p_confirm, ''))) <> a.reference then raise exception 'confirm_required'; end if;
  delete from public.directory_applications x where x.id = a.id;
  perform public.admin_log('directory_removed', 'directory', a.reference, p_reason, jsonb_build_object('type', a.type, 'status', a.status));
end;
$$;

-- A business's own record (an access request from the business), admins only, recorded.
create or replace function public.admin_directory_export(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.directory_applications%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  select * into a from public.directory_applications x where x.id = p_id;
  if a.id is null then raise exception 'not_found'; end if;
  perform public.admin_log('directory_exported', 'directory', a.reference, p_reason, '{}'::jsonb);
  return jsonb_build_object('format', 'trial-run-directory-record-v1', 'created_at', now(), 'record', to_jsonb(a) - 'verified_by' - 'checks',
    'checks', (select coalesce(jsonb_object_agg(k, v - 'by'), '{}'::jsonb) from jsonb_each(a.checks) as c(k, v)),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('from', h.from_status, 'to', h.to_status, 'reason', h.reason, 'at', h.created_at)
                order by h.created_at, h.id), '[]'::jsonb) from public.directory_history h where h.application_id = a.id),
    'staff_notes', (select coalesce(jsonb_agg(jsonb_build_object('note', n.note, 'at', n.created_at) order by n.created_at), '[]'::jsonb)
                    from public.directory_notes n where n.application_id = a.id));
end;
$$;

-- The accepted membership bodies: everyone in the console can read them; admins add, change and switch them off.
create or replace function public.admin_directory_bodies()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'types', to_jsonb(b.types), 'register_url', b.register_url,
            'note', b.note, 'active', b.active, 'updated_at', b.updated_at) order by b.active desc, lower(b.name)), '[]'::jsonb)
          from public.directory_bodies b);
end;
$$;

-- p_id null adds a body; otherwise changes it (switching it off with p_active false; bodies are never deleted, so the
-- audit log keeps making sense).
create or replace function public.admin_directory_body_save(p_id uuid, p_name text, p_types text[], p_register_url text, p_note text, p_active boolean, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  out uuid;
begin
  perform public.require_admin('admin', p_reason);
  begin
    if p_id is null then
      insert into public.directory_bodies (name, types, register_url, note, active, created_by)
        values (regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), coalesce(p_types, array['trainer', 'behaviourist']),
                nullif(btrim(coalesce(p_register_url, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), coalesce(p_active, true), auth.uid())
        returning id into out;
    else
      update public.directory_bodies b set name = regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), types = coalesce(p_types, b.types),
          register_url = nullif(btrim(coalesce(p_register_url, '')), ''), note = nullif(btrim(coalesce(p_note, '')), ''), active = coalesce(p_active, b.active)
        where b.id = p_id returning id into out;
      if out is null then raise exception 'not_found'; end if;
    end if;
  exception when check_violation or unique_violation or not_null_violation then
    raise exception 'invalid_input';
  end;
  perform public.admin_log(case when p_id is null then 'directory_body_added' else 'directory_body_changed' end, 'directory_body', out::text, p_reason,
    jsonb_build_object('name', p_name, 'active', coalesce(p_active, true)));
  return out;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download my data and delete my data
-- ---------------------------------------------------------------------------------------------------
-- Applications whose contact email is the account's email: what the business sent and where it stands. Staff notes
-- are left out here (the admin export of the business's record has them, admin_directory_export).
create or replace function public.directory_export_for(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('reference', a.reference, 'type', a.type, 'status', a.status, 'business_name', a.business_name,
           'description', a.description, 'website', a.website, 'public_phone', a.public_phone, 'public_email', a.public_email, 'town', a.town,
           'nation', a.nation, 'areas', to_jsonb(a.areas), 'contact_name', a.contact_name, 'contact_email', a.contact_email,
           'contact_phone', a.contact_phone, 'evidence', a.evidence, 'declarations', a.declarations, 'consent_wording', a.consent_wording,
           'terms_version', a.terms_version, 'paid', a.paid, 'referral', a.referral, 'submitted_at', a.submitted_at,
           'verified_at', a.verified_at, 'reverify_by', a.reverify_by,
           'history', (select coalesce(jsonb_agg(jsonb_build_object('to', h.to_status, 'at', h.created_at) order by h.created_at, h.id), '[]'::jsonb)
                       from public.directory_history h where h.application_id = a.id)) order by a.submitted_at), '[]'::jsonb)
  from public.directory_applications a
  where lower(a.contact_email) = (select lower(u.email) from auth.users u where u.id = p_uid);
$$;

alter function public.user_data_export(uuid) rename to user_data_export_before_directory;
revoke execute on function public.user_data_export_before_directory(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_directory(p_uid) || jsonb_build_object('directory_applications', public.directory_export_for(p_uid));
end;
$$;

-- Applications that never became a listing (pending, in review, rejected) go with the account whose email they gave.
-- A listing that was approved (approved, suspended, lapsed) is the business's record and stays until the business asks
-- staff to remove it (admin_directory_remove; docs/directory.md, P52).
alter function public.delete_user_data(uuid) rename to delete_user_data_before_directory;
revoke execute on function public.delete_user_data_before_directory(uuid) from public, anon, authenticated;
create or replace function public.delete_user_data(p_uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  em text;
begin
  if p_uid is null then raise exception 'not_signed_in'; end if;
  select lower(u.email) into em from auth.users u where u.id = p_uid;
  if em is not null then
    delete from public.directory_applications a where lower(a.contact_email) = em and a.status in ('pending', 'in_review', 'rejected');
  end if;
  perform public.delete_user_data_before_directory(p_uid);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke execute on function public.directory_required_checks(text), public.directory_is_breeder(text), public.directory_district(text),
  public.directory_public_json(public.directory_applications), public.directory_expire(), public.directory_apply(jsonb),
  public.directory_listings(text), public.directory_admin_json(public.directory_applications), public.admin_directory_queue(text),
  public.admin_directory_check(uuid, text, text, text), public.admin_directory_note(uuid, text), public.admin_directory_decide(uuid, text, text, date),
  public.admin_directory_labels(uuid, boolean, boolean, text), public.admin_directory_remove(uuid, text, text), public.admin_directory_export(uuid, text),
  public.admin_directory_bodies(), public.admin_directory_body_save(uuid, text, text[], text, text, boolean, text), public.directory_export_for(uuid),
  public.user_data_export(uuid), public.delete_user_data(uuid)
  from public, anon, authenticated;
-- The two public calls: the application page and the app's listings.
grant execute on function public.directory_apply(jsonb), public.directory_listings(text) to anon, authenticated;
-- Each admin_* function checks admin_users itself, so these grants only let a moderator's or admin's session in.
grant execute on function public.admin_directory_queue(text), public.admin_directory_check(uuid, text, text, text), public.admin_directory_note(uuid, text),
  public.admin_directory_decide(uuid, text, text, date), public.admin_directory_labels(uuid, boolean, boolean, text),
  public.admin_directory_remove(uuid, text, text), public.admin_directory_export(uuid, text), public.admin_directory_bodies(),
  public.admin_directory_body_save(uuid, text, text[], text, text, boolean, text) to authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.directory_expire() to service_role;
  end if;
end $$;

-- Nightly at 03:41 UTC, if pg_cron is installed (otherwise opening the Directory tab runs it, and the public listing
-- never shows a listing past its date anyway). To stop it: select cron.unschedule('trialrun-directory-expire');
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('trialrun-directory-expire', '41 3 * * *', 'select public.directory_expire();');
  end if;
end $$;
