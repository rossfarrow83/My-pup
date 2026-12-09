-- Trial Run: first database migration.
--
-- What this creates
--   profiles            one row per signed-in person (first name, nation, when they plan to get a dog)
--   consents            an append-only record of every consent given or withdrawn (marketing, terms, privacy)
--   progress            one saved copy ("snapshot") of the app's progress per person
--   households          a group of people sharing one puppy trial
--   household_members   who is in which household, and who owns it
--   household_invites   single-use invite codes that expire after 7 days
--   certificates        a code per pass certificate, which anyone can check
--   waitlist            sign-ups from the public waitlist form (no account needed)
--
-- Security model
--   Row-level security (RLS) is switched ON for every table. With RLS on, nobody can read or change a row
--   unless a policy below says so. The public "anon" key in www/config.js can therefore only do what these
--   policies allow: in practice, add a row to the waitlist and check a certificate code. Everything else
--   needs a signed-in person, and they only ever see their own rows (plus fellow household members).
--
--   A few actions go through "security definer" functions (they run with the database owner's rights,
--   but each one checks who is calling first). They are: create_household, accept_invite,
--   issue_certificate, verify_certificate and delete_my_account.
--
-- Run it once, in the Supabase SQL editor or with `supabase db push`. See supabase/README.md.

-- pgcrypto supplies strong random bytes for invite and certificate codes. Supabase installs it in the
-- "extensions" schema already; this line is a harmless no-op there.
create extension if not exists pgcrypto with schema extensions;


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------

-- A random code made from 32 easy-to-read characters (no I, O, 0 or 1, which look alike).
-- Each character carries 5 bits, so 10 characters = 50 bits and 12 characters = 60 bits of randomness.
create or replace function public.random_code(len integer)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := extensions.gen_random_bytes(len);
  result text := '';
begin
  for i in 0 .. len - 1 loop
    -- 256 is an exact multiple of 32, so "mod 32" gives every character the same chance.
    result := result || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return result;
end;
$$;

-- Tidies a code someone typed: capitals only, spaces and dashes removed.
create or replace function public.normalise_code(raw text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(left(coalesce(raw, ''), 64), '[^A-Za-z0-9]', '', 'g'));
$$;

-- Keeps updated_at honest: the server sets it, whatever the app sends.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------------------------------
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  first_name      text check (char_length(first_name) <= 40),
  nation          text check (char_length(nation) <= 20),        -- the app's "where you live" id, e.g. 'eng', 'sco'
  plans_when      text check (char_length(plans_when) <= 40),    -- e.g. 'within 3 months'
  adult_confirmed boolean not null,                              -- the person ticked "I am 18 or over"
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create trigger profiles_updated_at before insert or update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
create policy "profiles: read own"   on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "profiles: insert own" on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));


-- ---------------------------------------------------------------------------------------------------
-- consents (append-only: people can add rows and read their own, never change or delete them)
-- ---------------------------------------------------------------------------------------------------
create table public.consents (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('marketing', 'terms', 'privacy')),
  granted    boolean not null,
  wording    text not null check (char_length(wording) between 1 and 2000),  -- the exact words they agreed to
  created_at timestamptz not null default now()
);
create index consents_user_idx on public.consents (user_id, kind, created_at desc);

alter table public.consents enable row level security;
create policy "consents: read own" on public.consents for select to authenticated using (user_id = (select auth.uid()));
create policy "consents: add own"  on public.consents for insert to authenticated with check (user_id = (select auth.uid()));
-- No update or delete policy on purpose. Withdrawing consent = adding a new row with granted = false.


-- ---------------------------------------------------------------------------------------------------
-- progress (one snapshot of the app's saved state per person)
-- ---------------------------------------------------------------------------------------------------
create table public.progress (
  user_id        uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  state          jsonb not null check (octet_length(state::text) <= 500000),  -- about 0.5 MB, far above real use
  client_version integer,                                                    -- the app's save format (S.v)
  updated_at     timestamptz not null default now()                          -- set by the server, used to pick the newer copy
);
create trigger progress_updated_at before insert or update on public.progress
  for each row execute function public.set_updated_at();

alter table public.progress enable row level security;
create policy "progress: read own"   on public.progress for select to authenticated using (user_id = (select auth.uid()));
create policy "progress: insert own" on public.progress for insert to authenticated with check (user_id = (select auth.uid()));
create policy "progress: update own" on public.progress for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "progress: delete own" on public.progress for delete to authenticated using (user_id = (select auth.uid()));


-- ---------------------------------------------------------------------------------------------------
-- households, members and invites
-- ---------------------------------------------------------------------------------------------------
create table public.households (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 60),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null default 'member' check (role in ('owner', 'member')),
  display_name text check (char_length(display_name) <= 40),
  joined_at    timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index household_members_user_idx on public.household_members (user_id);

create table public.household_invites (
  code         text primary key default public.random_code(10),
  household_id uuid not null references public.households (id) on delete cascade,
  created_by   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '7 days',
  used_by      uuid references auth.users (id) on delete set null,
  used_at      timestamptz
);
create index household_invites_household_idx on public.household_invites (household_id);

-- Membership checks used inside the policies. They are security definer so that a policy on
-- household_members can look at household_members without going round in circles.
create or replace function public.is_household_member(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.household_members m
                 where m.household_id = hid and m.user_id = (select auth.uid()));
$$;

create or replace function public.is_household_owner(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.household_members m
                 where m.household_id = hid and m.user_id = (select auth.uid()) and m.role = 'owner');
$$;

alter table public.households        enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;

-- Households: members can see theirs; only the owner can rename or delete it. Creating one goes
-- through create_household() so the creator becomes its owner in the same step.
create policy "households: members read"   on public.households for select to authenticated using (public.is_household_member(id));
create policy "households: owner renames"  on public.households for update to authenticated
  using (public.is_household_owner(id)) with check (public.is_household_owner(id));
create policy "households: owner deletes"  on public.households for delete to authenticated using (public.is_household_owner(id));

-- Members: you can see everyone in your households. You can change your own display name (only that
-- column is granted below), and leave a household you do not own. The owner can remove other members.
-- Joining only happens through create_household() or accept_invite().
create policy "members: read fellow members" on public.household_members for select to authenticated
  using (public.is_household_member(household_id));
create policy "members: rename self" on public.household_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "members: leave or be removed" on public.household_members for delete to authenticated
  using ((user_id = (select auth.uid()) and role = 'member')
         or (public.is_household_owner(household_id) and user_id <> (select auth.uid())));

-- Invites: only the household owner can create, see or cancel them. Accepting is accept_invite().
create policy "invites: owner reads"   on public.household_invites for select to authenticated using (public.is_household_owner(household_id));
create policy "invites: owner creates" on public.household_invites for insert to authenticated
  with check (created_by = (select auth.uid()) and public.is_household_owner(household_id));
create policy "invites: owner cancels" on public.household_invites for delete to authenticated using (public.is_household_owner(household_id));

-- Create a household and make the caller its owner. Returns the new household id.
create or replace function public.create_household(p_name text, p_display_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  hid uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if (select count(*) from public.household_members m where m.user_id = uid) >= 5 then
    raise exception 'too_many_households';
  end if;
  insert into public.households (name, created_by)
    values (left(coalesce(nullif(btrim(p_name), ''), 'Our household'), 60), uid)
    returning id into hid;
  insert into public.household_members (household_id, user_id, role, display_name)
    values (hid, uid, 'owner', left(nullif(btrim(p_display_name), ''), 40));
  return hid;
end;
$$;

-- Accept an invite code: adds the caller to the household as a member and uses up the code.
-- Errors (shown to people as friendly messages by www/js/cloud.js): not_signed_in, invite_invalid,
-- invite_expired, invite_used, household_full.
create or replace function public.accept_invite(code text, p_display_name text default null)
returns table (household_id uuid, household_name text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid();
  inv public.household_invites%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;

  select * into inv from public.household_invites i
    where i.code = public.normalise_code(accept_invite.code)
    for update;
  if not found then raise exception 'invite_invalid'; end if;

  -- Already in this household: nothing to do, and the code stays usable for someone else.
  if exists (select 1 from public.household_members m where m.household_id = inv.household_id and m.user_id = uid) then
    return query select h.id, h.name from public.households h where h.id = inv.household_id;
    return;
  end if;

  if inv.used_at is not null then raise exception 'invite_used'; end if;
  if inv.expires_at < now() then raise exception 'invite_expired'; end if;
  if (select count(*) from public.household_members m where m.household_id = inv.household_id) >= 6 then
    raise exception 'household_full';
  end if;

  insert into public.household_members (household_id, user_id, role, display_name)
    values (inv.household_id, uid, 'member', left(nullif(btrim(p_display_name), ''), 40));
  update public.household_invites i set used_by = uid, used_at = now() where i.code = inv.code;

  return query select h.id, h.name from public.households h where h.id = inv.household_id;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- certificates
-- ---------------------------------------------------------------------------------------------------
create table public.certificates (
  code       text primary key default public.random_code(12),
  user_id    uuid not null references auth.users (id) on delete cascade,
  first_name text not null check (char_length(first_name) between 1 and 40),
  nation     text check (char_length(nation) <= 20),
  parts      jsonb not null default '{}'::jsonb check (octet_length(parts::text) <= 4000),  -- e.g. scores per test part
  issued_at  timestamptz not null default now(),
  revoked    boolean not null default false
);
create index certificates_user_idx on public.certificates (user_id);

alter table public.certificates enable row level security;
create policy "certificates: read own" on public.certificates for select to authenticated using (user_id = (select auth.uid()));
-- No insert/update/delete policies: issuing goes through issue_certificate(); revoking is done by an admin.

-- Issue a certificate for the caller. Returns the code to print on it.
create or replace function public.issue_certificate(p_first_name text, p_nation text, p_parts jsonb default '{}'::jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  new_code text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if nullif(btrim(p_first_name), '') is null then raise exception 'name_required'; end if;
  if (select count(*) from public.certificates c where c.user_id = uid) >= 50 then
    raise exception 'too_many_certificates';
  end if;
  insert into public.certificates (user_id, first_name, nation, parts)
    values (uid, left(btrim(p_first_name), 40), left(p_nation, 20), coalesce(p_parts, '{}'::jsonb))
    returning code into new_code;
  return new_code;
end;
$$;

-- Public check of a certificate code (works without signing in). It deliberately reveals only the first
-- initial, the nation and the date: never the full name or the account id.
-- Always returns exactly one row; valid = false when the code is unknown or the certificate was revoked.
create or replace function public.verify_certificate(code text)
returns table (first_initial text, nation text, issued_at timestamptz, valid boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with hit as (
    select upper(left(c.first_name, 1)) as first_initial, c.nation, c.issued_at, not c.revoked as valid
    from public.certificates c
    where c.code = public.normalise_code(verify_certificate.code)
  )
  select * from hit
  union all
  select null::text, null::text, null::timestamptz, false where not exists (select 1 from hit);
$$;


-- ---------------------------------------------------------------------------------------------------
-- waitlist (public form: anyone may add a row; nobody may read rows through the API)
-- ---------------------------------------------------------------------------------------------------
create table public.waitlist (
  id                uuid primary key default gen_random_uuid(),
  email             text not null check (char_length(email) <= 254
                                         and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  first_name        text check (char_length(first_name) <= 40),
  nation            text check (char_length(nation) <= 20),
  plans_when        text check (char_length(plans_when) <= 40),
  marketing_consent boolean not null,
  consent_wording   text not null check (char_length(consent_wording) between 1 and 2000),
  created_at        timestamptz not null default now()
);
-- Duplicate emails are allowed on purpose (a unique rule would let anyone test whether an email is on
-- the list). Remove duplicates when exporting.

alter table public.waitlist enable row level security;
create policy "waitlist: anyone can join" on public.waitlist for insert to anon, authenticated
  with check (created_at > now() - interval '1 minute');   -- stops back-dated rows; the table checks do the rest
-- No select policy: sign-ups are read in the Supabase dashboard (which bypasses RLS), never through the API.
-- Insert without asking for the row back (supabase-js: .insert(row) with no .select()).


-- ---------------------------------------------------------------------------------------------------
-- Right to erasure: delete everything about the caller
-- ---------------------------------------------------------------------------------------------------
-- Households the caller owns pass to the longest-standing other member, or are deleted if nobody is left.
-- Waitlist rows with the same email are removed too. Deleting the auth user then removes profiles,
-- consents, progress, memberships, invites and certificates (on delete cascade); the explicit deletes
-- below are belt and braces. Certificates stop verifying once deleted.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  owned record;
  successor uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;

  for owned in select m.household_id from public.household_members m where m.user_id = uid and m.role = 'owner' loop
    select m.user_id into successor from public.household_members m
      where m.household_id = owned.household_id and m.user_id <> uid
      order by m.joined_at limit 1;
    if successor is null then
      delete from public.households h where h.id = owned.household_id;
    else
      update public.household_members m set role = 'owner'
        where m.household_id = owned.household_id and m.user_id = successor;
    end if;
  end loop;

  delete from public.waitlist w where lower(w.email) = (select lower(u.email) from auth.users u where u.id = uid);
  delete from public.household_invites i where i.created_by = uid;
  delete from public.household_members m where m.user_id = uid;
  delete from public.certificates c where c.user_id = uid;
  delete from public.progress p where p.user_id = uid;
  delete from public.consents c where c.user_id = uid;
  delete from public.profiles p where p.id = uid;
  delete from auth.users u where u.id = uid;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Table and function permissions
-- ---------------------------------------------------------------------------------------------------
-- Supabase grants every new table to the anon and authenticated roles by default. Narrow that down so
-- each role only has the actions it needs; RLS policies then decide which rows.
revoke all on public.profiles, public.consents, public.progress, public.households, public.household_members,
              public.household_invites, public.certificates, public.waitlist
  from anon, authenticated;

grant select on public.profiles to authenticated;
grant insert (id, first_name, nation, plans_when, adult_confirmed) on public.profiles to authenticated;
grant update (id, first_name, nation, plans_when, adult_confirmed) on public.profiles to authenticated;

grant select on public.consents to authenticated;
grant insert (user_id, kind, granted, wording) on public.consents to authenticated;

grant select, delete on public.progress to authenticated;
grant insert (user_id, state, client_version) on public.progress to authenticated;
grant update (user_id, state, client_version) on public.progress to authenticated;

grant select, delete on public.households to authenticated;
grant update (name) on public.households to authenticated;

grant select, delete on public.household_members to authenticated;
grant update (display_name) on public.household_members to authenticated;   -- not role: no self-promotion

grant select, delete on public.household_invites to authenticated;
grant insert (household_id) on public.household_invites to authenticated;   -- code, expiry and creator are set by the server

grant select on public.certificates to authenticated;

grant insert (email, first_name, nation, plans_when, marketing_consent, consent_wording) on public.waitlist to anon, authenticated;

-- Functions are callable by everyone by default in Postgres. Close that, then open each one to whoever needs it.
revoke execute on function public.random_code(integer), public.normalise_code(text), public.set_updated_at(),
  public.is_household_member(uuid), public.is_household_owner(uuid), public.create_household(text, text),
  public.accept_invite(text, text), public.issue_certificate(text, text, jsonb), public.verify_certificate(text),
  public.delete_my_account()
  from public, anon, authenticated;

grant execute on function public.random_code(integer)                    to authenticated;  -- used by column defaults
grant execute on function public.normalise_code(text)                    to anon, authenticated;
grant execute on function public.is_household_member(uuid)               to authenticated;  -- used by policies
grant execute on function public.is_household_owner(uuid)                to authenticated;  -- used by policies
grant execute on function public.create_household(text, text)            to authenticated;
grant execute on function public.accept_invite(text, text)               to authenticated;
grant execute on function public.issue_certificate(text, text, jsonb)    to authenticated;
grant execute on function public.delete_my_account()                     to authenticated;
grant execute on function public.verify_certificate(text)                to anon, authenticated;
