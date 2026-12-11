-- Trial Run: partner portal (rescues, rehoming centres, breeders, breed clubs and, later, councils).
--
-- Nothing here is used until accounts are switched on (www/config.js) AND the partnerPortal flag is on.
-- Run it after 0001_init.sql and 0002_community.sql (it uses random_code(), normalise_code() and
-- has_contact_details() from them). It does not depend on 0003_entitlements.sql (payments).
--
-- What this creates
--   partner_plans          the plans (pilot, rescue, breeder, club, council): price, seats, invites a year.
--                          Must match www/data/partner-plans.json (tests/partners.js checks).
--   partner_orgs           an organisation: name, type, area, website, registration or charity number,
--                          verification (pending / verified / rejected, set only by an admin), plan, branding
--   partner_members        staff of an organisation (owner or staff)
--   partner_staff_invites  single-use links to add a colleague (7 days)
--   partner_invites        invites for people about to adopt or buy: a first name or reference, and an email
--                          only if the person agreed to give it. Share links and QR codes store no email.
--   cohort_memberships     a person who opened an invite and joined that organisation's group, and the
--                          progress they chose to share (nothing unless sharing is on)
--   partner_consents       every "share my progress" choice, with the exact wording and time. Append-only.
--   partner_audit          what happened, by whom (staff actions visible to the organisation's owners;
--                          people's consent changes visible only to Trial Run admins in the dashboard)
--
-- Security model (same approach as 0001 and 0002)
--   RLS is on for every table. Admins work in the Supabase dashboard (which bypasses RLS); the app has no
--   admin role. In particular:
--   - partner staff see only their own organisation, its members and its invites;
--   - they see a person's progress only while that person is sharing it with them, and only these fields:
--     road stops done, test parts passed, certificate code. Never answers, diary, household names or location
--     (those are in progress.state, which only its owner can read);
--   - without sharing, an invite looks the same whether or not it was opened ("invited");
--   - counts (invites, starts, completions) include everyone, but a count under 5 that includes people who are
--     not sharing is shown as "fewer than 5" (null), so a total cannot single anyone out;
--   - people see and withdraw their own consent; withdrawing deletes the shared progress at once;
--   - verification and plan are changed only by an admin; renaming a verified organisation (or changing its
--     type) sends it back to pending, so a verified name cannot be swapped for another;
--   - invite links open only for verified organisations;
--   - rate limits: 30 invites an hour per organisation, the plan's invites a year, 20 colleague links a day per
--     organisation, 3 organisations owned per person, 5 groups joined per person.
--   Deleting an account (delete_my_account in 0001) removes the person's memberships, consents and shared
--   progress through "on delete cascade". If the last owner of an organisation deletes their account, the
--   longest-standing colleague becomes owner; with no colleagues left, the organisation and its invites go.


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------

-- The version of the "share my progress" wording. Bump it here and in www/js/cloud.js
-- (PARTNER_SHARE_VERSION) when the wording in content/en/strings-partners.json changes.
create or replace function public.partner_share_version()
returns text language sql immutable set search_path = '' as $$ select '2026-12'::text $$;

-- True when white text on this colour (#RRGGBB) has a contrast ratio of at least 4.5:1 (WCAG AA), so the
-- partner's colour band in the app stays readable. Same rule as partnerColourOk() in www/js/cloud.js.
create or replace function public.partner_colour_ok(hex text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  ch double precision[];
  v double precision;
  lum double precision := 0;
  w double precision[] := array[0.2126, 0.7152, 0.0722];
begin
  if hex is null or hex !~ '^#[0-9A-Fa-f]{6}$' then return false; end if;
  for i in 0 .. 2 loop
    v := ('x' || lpad(substr(hex, 2 + i * 2, 2), 8, '0'))::bit(32)::integer / 255.0;
    v := case when v <= 0.04045 then v / 12.92 else power((v + 0.055) / 1.055, 2.4) end;
    lum := lum + w[i + 1] * v;
  end loop;
  return (1.05 / (lum + 0.05)) >= 4.5;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.partner_plans (
  id                 text primary key check (id in ('pilot', 'rescue', 'breeder', 'club', 'council')),
  price_gbp_per_year integer not null check (price_gbp_per_year >= 0),
  seats              integer not null check (seats between 1 and 1000),            -- staff accounts
  invites_per_year   integer not null check (invites_per_year between 1 and 100000)
);
-- Assumptions to test in the pilot (see docs/partner-guide.md). Keep in step with www/data/partner-plans.json.
insert into public.partner_plans (id, price_gbp_per_year, seats, invites_per_year) values
  ('pilot',      0,  3,   60),
  ('rescue',   480, 10,  600),
  ('breeder',  120,  2,   40),
  ('club',     120,  5,  150),
  ('council', 2500, 25, 5000);

create table public.partner_orgs (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (char_length(btrim(name)) between 2 and 80 and not public.has_contact_details(name)),
  type              text not null check (type in ('rescue', 'breeder', 'club', 'council')),
  area              text not null check (char_length(btrim(area)) between 2 and 60 and not public.has_contact_details(area)),
  website           text check (website is null or (char_length(website) <= 200 and website ~ '^https?://[^[:space:]"<>'']+$')),
  reg_number        text check (reg_number is null or (char_length(reg_number) <= 40 and reg_number ~ '^[A-Za-z0-9 /.-]+$')),
  verification      text not null default 'pending' check (verification in ('pending', 'verified', 'rejected')),
  verification_note text check (char_length(verification_note) <= 500),   -- from the admin, shown to the organisation
  verified_at       timestamptz,
  plan              text not null default 'pilot' references public.partner_plans (id),
  plan_until        date,                                                  -- null: no end date set yet
  logo_url          text check (logo_url is null or (char_length(logo_url) <= 300 and logo_url ~ '^https://[^[:space:]"<>'']+$')),
  colour            text check (colour is null or public.partner_colour_ok(colour)),
  welcome           text check (welcome is null or (char_length(btrim(welcome)) between 1 and 280 and not public.has_contact_details(welcome))),
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table public.partner_members (
  org_id       uuid not null references public.partner_orgs (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null default 'staff' check (role in ('owner', 'staff')),
  display_name text check (char_length(display_name) <= 40),
  joined_at    timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index partner_members_user_idx on public.partner_members (user_id);

create table public.partner_staff_invites (
  code       text primary key default public.random_code(10),
  org_id     uuid not null references public.partner_orgs (id) on delete cascade,
  role       text not null default 'staff' check (role in ('owner', 'staff')),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by    uuid references auth.users (id) on delete set null,
  used_at    timestamptz
);
create index partner_staff_invites_org_idx on public.partner_staff_invites (org_id, created_at);

create table public.partner_invites (
  code             text primary key default public.random_code(10),
  org_id           uuid not null references public.partner_orgs (id) on delete cascade,
  reference        text not null check (char_length(btrim(reference)) between 1 and 60 and not public.has_contact_details(reference)),
  email            text check (email is null or (char_length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  email_consent_at timestamptz,          -- when staff confirmed the person agreed to give their email
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null default now() + interval '90 days',
  revoked_at       timestamptz,
  accepted_by      uuid references auth.users (id) on delete set null,   -- never shown to partner staff
  accepted_at      timestamptz,                                          -- never shown to partner staff
  check ((email is null) = (email_consent_at is null))
);
create index partner_invites_org_idx on public.partner_invites (org_id, created_at);

create table public.cohort_memberships (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.partner_orgs (id) on delete cascade,
  user_id          uuid not null references auth.users (id) on delete cascade,
  invite_code      text references public.partner_invites (code) on delete set null,
  joined_at        timestamptz not null default now(),
  sharing          boolean not null default false,
  sharing_since    timestamptz,
  -- The only progress a partner can ever see, and only while sharing is on:
  stops_done       smallint check (stops_done between 0 and 10),
  test_parts       text[] check (test_parts <@ array['theory', 'hazards', 'reading']::text[]),
  certificate_code text check (char_length(certificate_code) <= 32),
  progress_at      timestamptz,
  unique (org_id, user_id),
  -- Nothing about progress is stored unless the person is sharing it.
  check (sharing or (stops_done is null and test_parts is null and certificate_code is null and progress_at is null and sharing_since is null))
);
create index cohort_memberships_user_idx on public.cohort_memberships (user_id);
create index cohort_memberships_invite_idx on public.cohort_memberships (invite_code);

create table public.partner_consents (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  org_id          uuid references public.partner_orgs (id) on delete set null,
  org_name        text not null check (char_length(org_name) between 1 and 80),   -- as it was when they chose
  granted         boolean not null,
  wording         text not null check (char_length(wording) between 1 and 2000),  -- the exact words shown
  wording_version text not null check (char_length(wording_version) between 1 and 20),
  created_at      timestamptz not null default now()
);
create index partner_consents_user_idx on public.partner_consents (user_id, created_at desc);

create table public.partner_audit (
  id          bigint generated always as identity primary key,
  org_id      uuid references public.partner_orgs (id) on delete set null,
  actor_id    uuid references auth.users (id) on delete set null,   -- null: an admin in the dashboard, or a deleted account
  action      text not null check (char_length(action) between 1 and 40),
  detail      jsonb not null default '{}'::jsonb check (octet_length(detail::text) <= 2000),   -- codes and field names, never people's names or emails
  org_visible boolean not null default true,   -- false: only Trial Run admins see it (people's consent choices)
  created_at  timestamptz not null default now()
);
create index partner_audit_org_idx on public.partner_audit (org_id, created_at desc);


-- ---------------------------------------------------------------------------------------------------
-- Membership checks and the audit helper
-- ---------------------------------------------------------------------------------------------------
create or replace function public.is_partner_member(oid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.partner_members m where m.org_id = oid and m.user_id = (select auth.uid()));
$$;

create or replace function public.is_partner_owner(oid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.partner_members m where m.org_id = oid and m.user_id = (select auth.uid()) and m.role = 'owner');
$$;

-- Adds a line to the audit log. The actor is the caller, unless their account is being deleted right now.
create or replace function public.partner_log(p_org uuid, p_action text, p_detail jsonb default '{}'::jsonb, p_visible boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is not null and not exists (select 1 from auth.users u where u.id = uid) then uid := null; end if;
  if p_org is not null and not exists (select 1 from public.partner_orgs o where o.id = p_org) then p_org := null; end if;
  insert into public.partner_audit (org_id, actor_id, action, detail, org_visible)
    values (p_org, uid, p_action, coalesce(p_detail, '{}'::jsonb), p_visible);
end;
$$;

-- The limits that apply to an organisation now. Raises plan_lapsed when the plan's end date has passed.
create or replace function public.partner_limits(p_org uuid)
returns public.partner_plans
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  o public.partner_orgs%rowtype;
  p public.partner_plans%rowtype;
begin
  select * into o from public.partner_orgs where id = p_org;
  if not found then raise exception 'not_partner_member'; end if;
  if o.plan_until is not null and o.plan_until < current_date then raise exception 'plan_lapsed'; end if;
  select * into p from public.partner_plans where id = o.plan;
  return p;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Rules that hold however a row is changed
-- ---------------------------------------------------------------------------------------------------
create or replace function public.partner_orgs_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.verification := 'pending'; new.verified_at := null; new.verification_note := null;
    new.plan := 'pilot'; new.plan_until := null; new.created_at := now();
    return new;
  end if;
  if new.created_at <> old.created_at then raise exception 'not_allowed'; end if;
  -- A new name or type needs checking again.
  if old.verification = 'verified' and new.verification = 'verified' and (new.name <> old.name or new.type <> old.type) then
    new.verification := 'pending'; new.verified_at := null;
  end if;
  if new.verification = 'verified' and old.verification <> 'verified' then new.verified_at := now(); end if;
  if new.verification <> 'verified' then new.verified_at := null; end if;
  return new;
end;
$$;
create trigger partner_orgs_before_write before insert or update on public.partner_orgs
  for each row execute function public.partner_orgs_before_write();

create or replace function public.partner_orgs_after_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed text[] := array[]::text[];
begin
  if new.verification is distinct from old.verification then
    perform public.partner_log(new.id, 'verification_changed', jsonb_build_object('from', old.verification, 'to', new.verification));
  end if;
  if new.plan is distinct from old.plan or new.plan_until is distinct from old.plan_until then
    perform public.partner_log(new.id, 'plan_changed', jsonb_build_object('from', old.plan, 'to', new.plan, 'until', new.plan_until));
  end if;
  if new.name is distinct from old.name then changed := array_append(changed, 'name'); end if;
  if new.type is distinct from old.type then changed := array_append(changed, 'type'); end if;
  if new.area is distinct from old.area then changed := array_append(changed, 'area'); end if;
  if new.website is distinct from old.website then changed := array_append(changed, 'website'); end if;
  if new.reg_number is distinct from old.reg_number then changed := array_append(changed, 'reg_number'); end if;
  if new.logo_url is distinct from old.logo_url then changed := array_append(changed, 'logo_url'); end if;
  if new.colour is distinct from old.colour then changed := array_append(changed, 'colour'); end if;
  if new.welcome is distinct from old.welcome then changed := array_append(changed, 'welcome'); end if;
  if array_length(changed, 1) > 0 then
    perform public.partner_log(new.id, 'org_updated', jsonb_build_object('fields', to_jsonb(changed)));
  end if;
  return null;
end;
$$;
create trigger partner_orgs_after_update after update on public.partner_orgs
  for each row execute function public.partner_orgs_after_update();

create or replace function public.partner_orgs_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.partner_log(old.id, 'org_deleted', jsonb_build_object('org', old.id), false);
  return old;
end;
$$;
create trigger partner_orgs_before_delete before delete on public.partner_orgs
  for each row execute function public.partner_orgs_before_delete();

-- When a member goes (removed, left, or deleted their account): keep an owner. The longest-standing colleague
-- becomes owner; with nobody left, the organisation is deleted with its invites.
create or replace function public.partner_members_after_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  successor uuid;
begin
  if not exists (select 1 from public.partner_orgs o where o.id = old.org_id) then return null; end if;   -- the organisation itself is going
  perform public.partner_log(old.org_id, 'member_left', jsonb_build_object('role', old.role));
  if exists (select 1 from public.partner_members m where m.org_id = old.org_id and m.role = 'owner') then return null; end if;
  select m.user_id into successor from public.partner_members m where m.org_id = old.org_id order by m.joined_at, m.user_id limit 1;
  if successor is null then
    delete from public.partner_orgs o where o.id = old.org_id;   -- logged by partner_orgs_before_delete
  else
    update public.partner_members m set role = 'owner' where m.org_id = old.org_id and m.user_id = successor;
    perform public.partner_log(old.org_id, 'owner_promoted', '{}'::jsonb);
  end if;
  return null;
end;
$$;
create trigger partner_members_after_delete after delete on public.partner_members
  for each row execute function public.partner_members_after_delete();


-- ---------------------------------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------------------------------
alter table public.partner_plans         enable row level security;
alter table public.partner_orgs          enable row level security;
alter table public.partner_members       enable row level security;
alter table public.partner_staff_invites enable row level security;
alter table public.partner_invites       enable row level security;
alter table public.cohort_memberships    enable row level security;
alter table public.partner_consents      enable row level security;
alter table public.partner_audit         enable row level security;

-- Plans and prices are public.
create policy "plans: anyone reads" on public.partner_plans for select to anon, authenticated using (true);

-- Organisations: members read theirs; owners edit the details and branding (not verification or plan: see the
-- column grants below) and may delete it. Creating goes through create_partner_org().
create policy "orgs: members read"    on public.partner_orgs for select to authenticated using (public.is_partner_member(id));
create policy "orgs: owners edit"     on public.partner_orgs for update to authenticated
  using (public.is_partner_owner(id)) with check (public.is_partner_owner(id));
create policy "orgs: owners delete"   on public.partner_orgs for delete to authenticated using (public.is_partner_owner(id));

-- Members: colleagues see each other; each changes their own display name. Joining, leaving and removing go
-- through the functions below.
create policy "partner members: colleagues read" on public.partner_members for select to authenticated
  using (public.is_partner_member(org_id));
create policy "partner members: rename self" on public.partner_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Colleague links: owners see and cancel them.
create policy "staff invites: owners read"   on public.partner_staff_invites for select to authenticated using (public.is_partner_owner(org_id));
create policy "staff invites: owners cancel" on public.partner_staff_invites for delete to authenticated using (public.is_partner_owner(org_id));

-- Invites for people: staff of the organisation read them (never who accepted: see the column grants).
create policy "invites: staff read" on public.partner_invites for select to authenticated using (public.is_partner_member(org_id));

-- Group memberships: a person reads their own; staff read a row only while that person is sharing with them.
create policy "cohort: own or shared with staff" on public.cohort_memberships for select to authenticated
  using (user_id = (select auth.uid()) or (sharing and public.is_partner_member(org_id)));

-- Consents: a person reads their own. Recorded only through set_partner_sharing() and leave_partner_cohort().
create policy "partner consents: read own" on public.partner_consents for select to authenticated using (user_id = (select auth.uid()));

-- Audit: owners read their organisation's staff actions.
create policy "audit: owners read" on public.partner_audit for select to authenticated
  using (org_visible and org_id is not null and public.is_partner_owner(org_id));


-- ---------------------------------------------------------------------------------------------------
-- Functions for partner staff
-- ---------------------------------------------------------------------------------------------------

-- Create an organisation; the caller becomes its owner. It starts as pending, on the pilot plan.
-- Errors: not_signed_in, invalid_input, contact_details, too_many_orgs.
create or replace function public.create_partner_org(
  p_name text, p_type text, p_area text, p_website text default null, p_reg_number text default null, p_display_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  oid uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if (select count(*) from public.partner_members m where m.user_id = uid and m.role = 'owner') >= 3 then
    raise exception 'too_many_orgs';
  end if;
  if p_type is null or p_type not in ('rescue', 'breeder', 'club', 'council') or char_length(btrim(coalesce(p_name, ''))) < 2
     or char_length(btrim(coalesce(p_area, ''))) < 2 then
    raise exception 'invalid_input';
  end if;
  if public.has_contact_details(p_name) or public.has_contact_details(p_area) then raise exception 'contact_details'; end if;
  insert into public.partner_orgs (name, type, area, website, reg_number, created_by)
    values (btrim(p_name), p_type, btrim(p_area), nullif(btrim(p_website), ''), nullif(btrim(p_reg_number), ''), uid)
    returning id into oid;
  insert into public.partner_members (org_id, user_id, role, display_name)
    values (oid, uid, 'owner', left(nullif(btrim(p_display_name), ''), 40));
  perform public.partner_log(oid, 'org_created', jsonb_build_object('type', p_type));
  return oid;
end;
$$;

-- Make a single-use link (7 days) for a colleague. Owners only. Errors: not_partner_owner, too_many_invites.
create or replace function public.create_partner_staff_invite(p_org uuid, p_role text default 'staff')
returns table (code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  c text;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.is_partner_owner(p_org) then raise exception 'not_partner_owner'; end if;
  if coalesce(p_role, '') not in ('owner', 'staff') then raise exception 'invalid_input'; end if;
  if (select count(*) from public.partner_staff_invites i where i.org_id = p_org and i.created_at > now() - interval '1 day') >= 20 then
    raise exception 'too_many_invites';
  end if;
  insert into public.partner_staff_invites (org_id, role, created_by) values (p_org, p_role, auth.uid()) returning partner_staff_invites.code into c;
  perform public.partner_log(p_org, 'colleague_link_created', jsonb_build_object('role', p_role));
  return query select i.code, i.expires_at from public.partner_staff_invites i where i.code = c;
end;
$$;

-- Join an organisation with a colleague link. Errors: invite_invalid, invite_expired, invite_used, seat_limit.
create or replace function public.accept_partner_staff_invite(p_code text, p_display_name text default null)
returns table (org_id uuid, org_name text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid();
  inv public.partner_staff_invites%rowtype;
  lim public.partner_plans%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into inv from public.partner_staff_invites i where i.code = public.normalise_code(p_code) for update;
  if not found then raise exception 'invite_invalid'; end if;
  if exists (select 1 from public.partner_members m where m.org_id = inv.org_id and m.user_id = uid) then
    return query select o.id, o.name from public.partner_orgs o where o.id = inv.org_id;
    return;
  end if;
  if inv.used_at is not null then raise exception 'invite_used'; end if;
  if inv.expires_at < now() then raise exception 'invite_expired'; end if;
  lim := public.partner_limits(inv.org_id);
  if (select count(*) from public.partner_members m where m.org_id = inv.org_id) >= lim.seats then raise exception 'seat_limit'; end if;
  insert into public.partner_members (org_id, user_id, role, display_name)
    values (inv.org_id, uid, inv.role, left(nullif(btrim(p_display_name), ''), 40));
  update public.partner_staff_invites i set used_by = uid, used_at = now() where i.code = inv.code;
  perform public.partner_log(inv.org_id, 'member_joined', jsonb_build_object('role', inv.role));
  return query select o.id, o.name from public.partner_orgs o where o.id = inv.org_id;
end;
$$;

-- Remove a colleague (owners), or leave (anyone). The last owner cannot leave or be removed while others
-- remain; they hand over first by inviting another owner. Errors: not_partner_owner, last_owner.
create or replace function public.remove_partner_member(p_org uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  target public.partner_members%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_user is distinct from uid and not public.is_partner_owner(p_org) then raise exception 'not_partner_owner'; end if;
  select * into target from public.partner_members m where m.org_id = p_org and m.user_id = p_user;
  if not found then raise exception 'not_partner_member'; end if;
  if target.role = 'owner' and (select count(*) from public.partner_members m where m.org_id = p_org and m.role = 'owner') = 1
     and (select count(*) from public.partner_members m where m.org_id = p_org) > 1 then
    raise exception 'last_owner';
  end if;
  delete from public.partner_members m where m.org_id = p_org and m.user_id = p_user;
end;
$$;

-- Create an invite for someone about to adopt or buy. reference: their first name or your own reference.
-- email: only if they agreed to give it (p_email_consent true); share links and QR codes need no email.
-- Errors: not_partner_member, org_rejected, invalid_input, contact_details, email_consent, invalid_email, too_many_invites,
-- plan_limit, plan_lapsed.
create or replace function public.create_partner_invite(p_org uuid, p_reference text, p_email text default null, p_email_consent boolean default false)
returns table (code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  o public.partner_orgs%rowtype;
  lim public.partner_plans%rowtype;
  em text := nullif(btrim(coalesce(p_email, '')), '');
  c text;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.is_partner_member(p_org) then raise exception 'not_partner_member'; end if;
  select * into o from public.partner_orgs where id = p_org;
  if o.verification = 'rejected' then raise exception 'org_rejected'; end if;
  if char_length(btrim(coalesce(p_reference, ''))) not between 1 and 60 then raise exception 'invalid_input'; end if;
  if public.has_contact_details(p_reference) then raise exception 'contact_details'; end if;
  if em is not null and p_email_consent is not true then raise exception 'email_consent'; end if;
  if em is not null and (char_length(em) > 254 or em !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then raise exception 'invalid_email'; end if;
  lim := public.partner_limits(p_org);
  if (select count(*) from public.partner_invites i where i.org_id = p_org and i.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too_many_invites';
  end if;
  if (select count(*) from public.partner_invites i where i.org_id = p_org and i.created_at > now() - interval '365 days') >= lim.invites_per_year then
    raise exception 'plan_limit';
  end if;
  insert into public.partner_invites (org_id, reference, email, email_consent_at, created_by)
    values (p_org, btrim(p_reference), em, case when em is null then null else now() end, auth.uid())
    returning partner_invites.code into c;
  perform public.partner_log(p_org, 'invite_created', jsonb_build_object('code', c, 'email', em is not null));
  return query select i.code, i.expires_at from public.partner_invites i where i.code = c;
end;
$$;

-- Stop an invite link working. People who already joined stay in the group.
create or replace function public.revoke_partner_invite(p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  oid uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select i.org_id into oid from public.partner_invites i where i.code = public.normalise_code(p_code);
  if oid is null or not public.is_partner_member(oid) then raise exception 'not_partner_member'; end if;
  update public.partner_invites i set revoked_at = coalesce(i.revoked_at, now()) where i.code = public.normalise_code(p_code);
  perform public.partner_log(oid, 'invite_revoked', jsonb_build_object('code', public.normalise_code(p_code)));
end;
$$;

-- The people an organisation invited. Progress fields are filled only for people sharing with it; for everyone
-- else the status is "invited", "expired" or "revoked", the same whether or not they opened the link.
create or replace function public.partner_dashboard(p_org uuid)
returns table (
  code text, reference text, email text, created_at timestamptz, expires_at timestamptz, status text,
  shared boolean, sharing_since timestamptz, stops_done smallint, test_parts text[], certificate_code text, progress_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.is_partner_member(p_org) then raise exception 'not_partner_member'; end if;
  return query
    select i.code, i.reference, i.email, i.created_at, i.expires_at,
      case when cm.sharing then 'shared' when i.revoked_at is not null then 'revoked' when i.expires_at < now() then 'expired' else 'invited' end,
      coalesce(cm.sharing, false),
      case when cm.sharing then cm.sharing_since end,
      case when cm.sharing then cm.stops_done end,
      case when cm.sharing then cm.test_parts end,
      case when cm.sharing then cm.certificate_code end,
      case when cm.sharing then cm.progress_at end
    from public.partner_invites i
    left join public.cohort_memberships cm on cm.invite_code = i.code and cm.org_id = i.org_id and cm.sharing
    where i.org_id = p_org
    order by i.created_at desc, i.code;
end;
$$;

-- Totals for an organisation: invites made, people who started (joined the group) and people who finished
-- (a valid certificate). Starts and completions include people who are not sharing, so each is null
-- ("fewer than 5") when it is under 5 and includes anyone who is not sharing.
create or replace function public.partner_counts(p_org uuid)
returns table (invites integer, starts integer, completions integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  n_inv integer; n_start integer; n_done integer; hidden_start boolean; hidden_done boolean;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.is_partner_member(p_org) then raise exception 'not_partner_member'; end if;
  select count(*) into n_inv from public.partner_invites i where i.org_id = p_org;
  select count(*), coalesce(bool_or(not cm.sharing), false) into n_start, hidden_start
    from public.cohort_memberships cm where cm.org_id = p_org;
  select count(*), coalesce(bool_or(not cm.sharing), false) into n_done, hidden_done
    from public.cohort_memberships cm
    where cm.org_id = p_org
      and exists (select 1 from public.certificates c where c.user_id = cm.user_id and not c.revoked);
  return query select n_inv,
    case when hidden_start and n_start < 5 then null else n_start end,
    case when hidden_done and n_done < 5 then null else n_done end;
end;
$$;

-- Records that someone downloaded the CSV (consented fields only), for accountability.
create or replace function public.log_partner_export(p_org uuid, p_rows integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.is_partner_member(p_org) then raise exception 'not_partner_member'; end if;
  perform public.partner_log(p_org, 'csv_exported', jsonb_build_object('rows', greatest(0, least(coalesce(p_rows, 0), 100000))));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Functions for people who were invited
-- ---------------------------------------------------------------------------------------------------

-- What an invite link shows before anyone signs in: the organisation's name, type and branding. Works with
-- the public key. Never shows the reference or email the organisation typed. reason is null when the link
-- works, otherwise invite_invalid, invite_expired, invite_revoked, invite_used or org_pending.
create or replace function public.partner_invite_info(p_code text)
returns table (valid boolean, reason text, org_name text, org_type text, logo_url text, colour text, welcome text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  inv public.partner_invites%rowtype;
  o public.partner_orgs%rowtype;
  uid uuid := auth.uid();
  why text;
begin
  select * into inv from public.partner_invites i where i.code = public.normalise_code(p_code);
  if not found then
    return query select false, 'invite_invalid'::text, null::text, null::text, null::text, null::text, null::text; return;
  end if;
  select * into o from public.partner_orgs where id = inv.org_id;
  if o.verification = 'rejected' then
    return query select false, 'invite_invalid'::text, null::text, null::text, null::text, null::text, null::text; return;
  end if;
  if o.verification <> 'verified' then why := 'org_pending';
  elsif inv.accepted_at is not null and inv.accepted_by is distinct from uid then why := 'invite_used';
  elsif inv.accepted_at is not null then why := null;          -- the caller already joined with it
  elsif inv.revoked_at is not null then why := 'invite_revoked';
  elsif inv.expires_at < now() then why := 'invite_expired';
  end if;
  if why = 'org_pending' then
    return query select false, why, null::text, null::text, null::text, null::text, null::text; return;
  end if;
  return query select why is null, why, o.name, o.type, o.logo_url, o.colour, o.welcome;
end;
$$;

-- Join an organisation's group with an invite. Sharing starts OFF: the person chooses on the next screen.
-- Joining again with the same organisation does nothing. Errors: invite_invalid, invite_expired,
-- invite_revoked, invite_used, org_pending, too_many_cohorts.
create or replace function public.accept_partner_invite(p_code text)
returns table (org_id uuid, org_name text, org_type text, logo_url text, colour text, welcome text, sharing boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid();
  inv public.partner_invites%rowtype;
  o public.partner_orgs%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into inv from public.partner_invites i where i.code = public.normalise_code(p_code) for update;
  if not found then raise exception 'invite_invalid'; end if;
  select * into o from public.partner_orgs x where x.id = inv.org_id;
  if o.verification = 'rejected' then raise exception 'invite_invalid'; end if;
  if o.verification <> 'verified' then raise exception 'org_pending'; end if;
  if not exists (select 1 from public.cohort_memberships cm where cm.org_id = inv.org_id and cm.user_id = uid) then
    if inv.accepted_at is not null and inv.accepted_by is distinct from uid then raise exception 'invite_used'; end if;
    if inv.revoked_at is not null then raise exception 'invite_revoked'; end if;
    if inv.expires_at < now() then raise exception 'invite_expired'; end if;
    if (select count(*) from public.cohort_memberships cm where cm.user_id = uid) >= 5 then raise exception 'too_many_cohorts'; end if;
    insert into public.cohort_memberships (org_id, user_id, invite_code) values (inv.org_id, uid, inv.code);
    update public.partner_invites i set accepted_by = uid, accepted_at = now() where i.code = inv.code;
    perform public.partner_log(inv.org_id, 'cohort_joined', jsonb_build_object('code', inv.code), false);
  end if;
  return query select o.id, o.name, o.type, o.logo_url, o.colour, o.welcome,
    (select cm.sharing from public.cohort_memberships cm where cm.org_id = o.id and cm.user_id = uid);
end;
$$;

-- Switch sharing on or off for one organisation, recording the exact wording shown. Turning it off deletes the
-- shared progress at once. Errors: not_allowed (not in that group), consent_required (wording missing or out of
-- date), org_pending.
create or replace function public.set_partner_sharing(p_org uuid, p_granted boolean, p_wording text, p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  o public.partner_orgs%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_granted is null then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.cohort_memberships cm where cm.org_id = p_org and cm.user_id = uid) then raise exception 'not_allowed'; end if;
  if char_length(btrim(coalesce(p_wording, ''))) = 0 or char_length(p_wording) > 2000 then raise exception 'consent_required'; end if;
  if p_granted and p_version is distinct from public.partner_share_version() then raise exception 'consent_required'; end if;
  select * into o from public.partner_orgs x where x.id = p_org;
  if p_granted and o.verification <> 'verified' then raise exception 'org_pending'; end if;
  insert into public.partner_consents (user_id, org_id, org_name, granted, wording, wording_version)
    values (uid, p_org, left(o.name, 80), p_granted, p_wording, left(coalesce(p_version, public.partner_share_version()), 20));
  if p_granted then
    update public.cohort_memberships cm set sharing = true, sharing_since = coalesce(cm.sharing_since, now())
      where cm.org_id = p_org and cm.user_id = uid;
  else
    update public.cohort_memberships cm
      set sharing = false, sharing_since = null, stops_done = null, test_parts = null, certificate_code = null, progress_at = null
      where cm.org_id = p_org and cm.user_id = uid;
  end if;
  perform public.partner_log(p_org, case when p_granted then 'sharing_on' else 'sharing_off' end, '{}'::jsonb, false);
end;
$$;

-- Send the shared progress (only while sharing is on). A certificate code is kept only if it is the caller's
-- own, valid certificate. Errors: consent_required, invalid_input.
create or replace function public.share_partner_progress(p_org uuid, p_stops integer, p_parts text[], p_certificate text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cert text := nullif(public.normalise_code(p_certificate), '');
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.cohort_memberships cm where cm.org_id = p_org and cm.user_id = uid and cm.sharing) then
    raise exception 'consent_required';
  end if;
  if p_stops is null or p_stops not between 0 and 10 or not (coalesce(p_parts, array[]::text[]) <@ array['theory', 'hazards', 'reading']::text[]) then
    raise exception 'invalid_input';
  end if;
  if cert is not null and not exists (select 1 from public.certificates c where c.code = cert and c.user_id = uid and not c.revoked) then
    cert := null;
  end if;
  update public.cohort_memberships cm
    set stops_done = p_stops, test_parts = (select coalesce(array_agg(distinct x order by x), array[]::text[]) from unnest(coalesce(p_parts, array[]::text[])) x),
        certificate_code = cert, progress_at = now()
    where cm.org_id = p_org and cm.user_id = uid;
end;
$$;

-- The groups the caller has joined, with each organisation's name and branding and whether sharing is on.
create or replace function public.my_partner_cohorts()
returns table (org_id uuid, org_name text, org_type text, logo_url text, colour text, welcome text, joined_at timestamptz, sharing boolean, sharing_since timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name, o.type, o.logo_url, o.colour, o.welcome, cm.joined_at, cm.sharing, cm.sharing_since
  from public.cohort_memberships cm join public.partner_orgs o on o.id = cm.org_id
  where cm.user_id = (select auth.uid())
  order by cm.joined_at;
$$;

-- Leave a group. If sharing was on, a "withdrawn" consent row is recorded first.
create or replace function public.leave_partner_cohort(p_org uuid, p_wording text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cm public.cohort_memberships%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into cm from public.cohort_memberships x where x.org_id = p_org and x.user_id = uid;
  if not found then return; end if;
  if cm.sharing then
    insert into public.partner_consents (user_id, org_id, org_name, granted, wording, wording_version)
      select uid, o.id, left(o.name, 80), false, coalesce(nullif(btrim(p_wording), ''), 'Left the group'), public.partner_share_version()
      from public.partner_orgs o where o.id = p_org;
  end if;
  delete from public.cohort_memberships x where x.id = cm.id;
  perform public.partner_log(p_org, 'cohort_left', '{}'::jsonb, false);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Retention: invites nobody used, more than 12 months after they expired or were revoked. Run by the optional
-- nightly job below, never by the app.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.purge_old_partner_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.partner_invites i
    where i.accepted_at is null
      and least(i.expires_at, coalesce(i.revoked_at, i.expires_at)) < now() - interval '12 months';
  get diagnostics n = row_count;
  return n;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Table and function permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.partner_plans, public.partner_orgs, public.partner_members, public.partner_staff_invites,
              public.partner_invites, public.cohort_memberships, public.partner_consents, public.partner_audit
  from anon, authenticated;

grant select on public.partner_plans to anon, authenticated;

grant select, delete on public.partner_orgs to authenticated;
grant update (name, type, area, website, reg_number, logo_url, colour, welcome) on public.partner_orgs to authenticated;  -- never verification or plan

grant select on public.partner_members to authenticated;
grant update (display_name) on public.partner_members to authenticated;   -- not role: no self-promotion

grant select, delete on public.partner_staff_invites to authenticated;

-- Not accepted_by or accepted_at: staff never learn from the invite list whether someone opened it.
grant select (code, org_id, reference, email, email_consent_at, created_by, created_at, expires_at, revoked_at)
  on public.partner_invites to authenticated;

-- Not user_id or invite_code: staff reading shared rows cannot tie them to an account.
grant select (id, org_id, joined_at, sharing, sharing_since, stops_done, test_parts, certificate_code, progress_at)
  on public.cohort_memberships to authenticated;

grant select on public.partner_consents to authenticated;
grant select (id, org_id, actor_id, action, detail, created_at) on public.partner_audit to authenticated;   -- owners only, by policy

revoke execute on function public.partner_share_version(), public.partner_colour_ok(text), public.is_partner_member(uuid),
  public.is_partner_owner(uuid), public.partner_log(uuid, text, jsonb, boolean), public.partner_limits(uuid),
  public.partner_orgs_before_write(), public.partner_orgs_after_update(), public.partner_orgs_before_delete(),
  public.partner_members_after_delete(),
  public.create_partner_org(text, text, text, text, text, text), public.create_partner_staff_invite(uuid, text),
  public.accept_partner_staff_invite(text, text), public.remove_partner_member(uuid, uuid),
  public.create_partner_invite(uuid, text, text, boolean), public.revoke_partner_invite(text), public.partner_dashboard(uuid),
  public.partner_counts(uuid), public.log_partner_export(uuid, integer), public.partner_invite_info(text),
  public.accept_partner_invite(text), public.set_partner_sharing(uuid, boolean, text, text),
  public.share_partner_progress(uuid, integer, text[], text), public.my_partner_cohorts(), public.leave_partner_cohort(uuid, text),
  public.purge_old_partner_invites()
  from public, anon, authenticated;

grant execute on function public.partner_share_version()                          to anon, authenticated;
grant execute on function public.partner_colour_ok(text)                          to anon, authenticated;  -- used by the table check
grant execute on function public.is_partner_member(uuid)                          to authenticated;        -- used by policies
grant execute on function public.is_partner_owner(uuid)                           to authenticated;        -- used by policies
grant execute on function public.create_partner_org(text, text, text, text, text, text) to authenticated;
grant execute on function public.create_partner_staff_invite(uuid, text)          to authenticated;
grant execute on function public.accept_partner_staff_invite(text, text)          to authenticated;
grant execute on function public.remove_partner_member(uuid, uuid)                to authenticated;
grant execute on function public.create_partner_invite(uuid, text, text, boolean) to authenticated;
grant execute on function public.revoke_partner_invite(text)                      to authenticated;
grant execute on function public.partner_dashboard(uuid)                          to authenticated;
grant execute on function public.partner_counts(uuid)                             to authenticated;
grant execute on function public.log_partner_export(uuid, integer)                to authenticated;
grant execute on function public.partner_invite_info(text)                        to anon, authenticated;
grant execute on function public.accept_partner_invite(text)                      to authenticated;
grant execute on function public.set_partner_sharing(uuid, boolean, text, text)   to authenticated;
grant execute on function public.share_partner_progress(uuid, integer, text[], text) to authenticated;
grant execute on function public.my_partner_cohorts()                             to authenticated;
grant execute on function public.leave_partner_cohort(uuid, text)                 to authenticated;
-- partner_log, partner_limits and purge_old_partner_invites: nobody through the API.


-- ---------------------------------------------------------------------------------------------------
-- Optional: nightly retention job (needs pg_cron). Left commented out, like 0001's and 0002's.
-- ---------------------------------------------------------------------------------------------------
-- select cron.schedule('trialrun-partner-invites', '53 3 * * *', $$ select public.purge_old_partner_invites(); $$);
-- To stop it later: select cron.unschedule('trialrun-partner-invites');
