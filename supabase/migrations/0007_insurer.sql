-- Trial Run: the insurer hand-off (behind the `insurer` flag, OFF). Run after 0001. Read docs/insurer-handoff.md
-- first: introducing people to an insurer may be a regulated activity, and nothing here should be switched on before
-- the legal review it lists.
--
-- What this creates
--   partners_insurers   insurers we have a signed agreement with. Ships EMPTY. Added by an admin in the dashboard,
--                       with the same id as in www/data/insurers.json. Only rows with active = true receive leads
--   insurer_consents    every "share my details with <insurer>" choice and every withdrawal, with the exact wording,
--                       its version, the fields named and the time. Append-only. Keeps the address only as a hash
--   insurer_leads       the details being passed on (first name, email, puppy's age, breed, postcode district), only
--                       ever with a matching consent. Deleted 30 days after the insurer has them, or at once when
--                       consent is withdrawn
--   insurer_referrals   one row per lead passed on, for reconciling referral fees with the insurer. No personal data,
--                       so it survives withdrawal and account deletion
--
-- Security model (same approach as 0001 to 0006)
--   RLS is on for every table. A signed-in person can read their own consents and leads. Nothing can be written with
--   the public key: the insurer Worker (worker/insurer) writes everything with the service role key, and refuses to
--   pass on anything without a consent row for that exact insurer and those fields.

create extension if not exists pgcrypto with schema extensions;

create table public.partners_insurers (
  id                     text primary key check (id ~ '^[a-z0-9-]{2,40}$'),     -- same id as www/data/insurers.json
  name                   text not null check (char_length(btrim(name)) between 2 and 80),
  fca_frn                text check (fca_frn ~ '^[0-9]{6,7}$'),                 -- the insurer's FCA register number
  active                 boolean not null default false,
  places                 text[] not null default '{eng,sco,wal,ni}',            -- app place ids the offer is shown for
  delivery               text not null default 'api' check (delivery in ('api', 'email')),
  endpoint               text check (endpoint is null or endpoint ~ '^https://[^[:space:]"<>]+$'),
  leads_email            text check (leads_email is null or leads_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  fee_terms              text check (char_length(fee_terms) <= 500),             -- e.g. "£X per lead that buys a policy"
  agreement_ref          text check (char_length(agreement_ref) <= 120),
  -- Only when the insurer has confirmed IN WRITING that holding a Trial Run certificate changes its prices. Until
  -- then the app never says or implies that the certificate affects premiums.
  certificate_confirmed_at date,
  certificate_wording    text check (char_length(certificate_wording) <= 300),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (delivery <> 'api' or endpoint is not null or not active),
  check (delivery <> 'email' or leads_email is not null or not active),
  check ((certificate_confirmed_at is null) = (certificate_wording is null))
);
create trigger partners_insurers_updated_at before insert or update on public.partners_insurers
  for each row execute function public.set_updated_at();

create table public.insurer_consents (
  id          uuid primary key default gen_random_uuid(),
  insurer_id  text not null references public.partners_insurers (id),
  user_id     uuid references auth.users (id) on delete set null,
  email_hash  text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  lead_id     uuid,                                                    -- the lead this consent (or withdrawal) is about
  granted     boolean not null,
  wording     text not null check (char_length(wording) between 1 and 2000),   -- exactly what the person saw
  version     text not null check (char_length(version) between 1 and 20),
  fields      text[] not null check (fields <@ array['first_name', 'email', 'puppy_age', 'breed', 'postcode_district']::text[]),
  locale      text not null default 'en' check (locale ~ '^[a-z]{2}(-[a-z]{2})?$'),
  created_at  timestamptz not null default now()
);
create index insurer_consents_lead_idx on public.insurer_consents (lead_id, created_at);
create index insurer_consents_user_idx on public.insurer_consents (user_id);

create table public.insurer_leads (
  id                  uuid primary key default gen_random_uuid(),
  insurer_id          text not null references public.partners_insurers (id),
  user_id             uuid references auth.users (id) on delete cascade,
  consent_id          uuid not null references public.insurer_consents (id),
  request_id          text not null unique check (request_id ~ '^[A-Za-z0-9-]{8,64}$'),   -- a double tap makes one lead
  first_name          text not null check (char_length(btrim(first_name)) between 1 and 40),
  email               text not null check (char_length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  puppy_age_weeks     smallint check (puppy_age_weeks between 0 and 520),   -- null: not home yet
  breed               text check (char_length(breed) <= 60),
  postcode_district   text check (postcode_district ~ '^[A-Z]{1,2}[0-9][A-Z0-9]?$'),   -- the district only, never a full postcode
  status              text not null default 'pending' check (status in ('pending', 'forwarded', 'failed')),
  attempts            smallint not null default 0,
  last_error          text check (char_length(last_error) <= 200),
  forwarded_at        timestamptz,
  withdraw_token_hash text not null check (withdraw_token_hash ~ '^[0-9a-f]{64}$'),
  created_at          timestamptz not null default now()
);
create index insurer_leads_user_idx on public.insurer_leads (user_id);
create index insurer_leads_retry_idx on public.insurer_leads (status, created_at) where status <> 'forwarded';

create table public.insurer_referrals (
  lead_id       uuid primary key,                       -- the lead's id (the lead itself is deleted later)
  insurer_id    text not null references public.partners_insurers (id),
  forwarded_at  timestamptz not null,
  insurer_ref   text check (char_length(insurer_ref) <= 120),   -- the insurer's own reference, if it gave one
  withdrawn_at  timestamptz,                             -- the person withdrew consent
  withdrawal_sent_at timestamptz,                         -- ...and the insurer was told (the Worker retries until it is)
  fee_status    text not null default 'unreconciled' check (fee_status in ('unreconciled', 'payable', 'paid', 'not_payable', 'disputed')),
  fee_pence     integer check (fee_pence >= 0),
  fee_note      text check (char_length(fee_note) <= 300),
  updated_at    timestamptz not null default now()
);
create trigger insurer_referrals_updated_at before insert or update on public.insurer_referrals
  for each row execute function public.set_updated_at();

-- Consents are a record: never changed or deleted by anyone but an admin. Withdrawal is a new row.
create or replace function public.insurer_consents_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'append_only';
end;
$$;
create trigger insurer_consents_no_change before update or delete on public.insurer_consents
  for each row when (current_user not in ('postgres', 'supabase_admin')) execute function public.insurer_consents_append_only();

alter table public.partners_insurers enable row level security;
alter table public.insurer_consents  enable row level security;
alter table public.insurer_leads     enable row level security;
alter table public.insurer_referrals enable row level security;
create policy "insurer_consents: read own" on public.insurer_consents for select to authenticated using (user_id = (select auth.uid()));
create policy "insurer_leads: read own"    on public.insurer_leads    for select to authenticated using (user_id = (select auth.uid()));
-- partners_insurers and insurer_referrals: no policies. Read and written in the dashboard or by the Worker.

-- Deletes the personal details of leads the insurer has had for 30 days. The consent record and the referral stay.
create or replace function public.purge_old_insurer_leads()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.insurer_leads l where (l.status = 'forwarded' and l.forwarded_at < now() - interval '30 days')
    or (l.status <> 'forwarded' and l.created_at < now() - interval '7 days');
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Subject access: the insurer data held about one account, for a data export. Not callable from the app; the admin
-- console's admin_export_user() (0005) can add it as an "insurer" key.
create or replace function public.insurer_export_for(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'consents', (select coalesce(jsonb_agg(jsonb_build_object('insurer', c.insurer_id, 'granted', c.granted, 'wording', c.wording, 'version', c.version,
                   'fields', c.fields, 'at', c.created_at) order by c.created_at), '[]'::jsonb) from public.insurer_consents c where c.user_id = p_uid),
    'details_shared', (select coalesce(jsonb_agg(jsonb_build_object('insurer', l.insurer_id, 'first_name', l.first_name, 'email', l.email,
                         'puppy_age_weeks', l.puppy_age_weeks, 'breed', l.breed, 'postcode_district', l.postcode_district, 'status', l.status,
                         'forwarded_at', l.forwarded_at, 'at', l.created_at) order by l.created_at), '[]'::jsonb)
                       from public.insurer_leads l where l.user_id = p_uid));
$$;

revoke all on public.partners_insurers, public.insurer_consents, public.insurer_leads, public.insurer_referrals from anon, authenticated;
grant select (id, insurer_id, granted, wording, version, fields, created_at, lead_id) on public.insurer_consents to authenticated;
grant select (id, insurer_id, status, forwarded_at, created_at) on public.insurer_leads to authenticated;
revoke execute on function public.purge_old_insurer_leads(), public.insurer_consents_append_only(), public.insurer_export_for(uuid)
  from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.partners_insurers to service_role;
    grant select, insert on public.insurer_consents to service_role;
    grant select, insert, update, delete on public.insurer_leads to service_role;
    grant select, insert, update on public.insurer_referrals to service_role;
    grant execute on function public.purge_old_insurer_leads() to service_role;
  end if;
end $$;

-- Optional nightly job (needs pg_cron), like the others. The insurer Worker's cron also runs the purge.
-- select cron.schedule('trialrun-insurer-leads', '29 4 * * *', $$ select public.purge_old_insurer_leads(); $$);
