-- Trial Run: partner portal, second version (the partners2 flag; docs/partners2.md). Run after 0001 to 0030.
--
-- Nothing here is used until accounts are switched on AND the partners2 flag is on (with partnerPortal). It builds on
-- 0004_partners.sql (organisations, invites, groups, sharing), 0005 (admins), 0006 (the email outbox) and 0021 (download
-- my data). With nobody using it, every existing function behaves exactly as before.
--
-- What this adds
--   partner_consents.scope   'progress' (0004's sharing, the default), 'name' or 'certificate': each choice recorded with
--                            the exact wording shown, as before
--   partner2_settings        per organisation: certificates show the organisation (owner's choice), and for breeders the
--                            admin's check of their licence (no partners2 feature works for an unchecked breeder)
--   partner2_logos           logos uploaded by owners as PNG (at most 100 KB, 32 to 1024 px, checked here byte by byte),
--                            shown nowhere until an admin approves them
--   partner2_members         per group member: an opaque member id (for the partner's own systems), the name they chose
--                            to share (only with progress sharing on), and whether their certificate shows the organisation
--   partner2_milestones      when a sharing member first started, reached stop 5 and stop 10, passed the test and got the
--                            certificate. Deleted the moment they stop sharing. Feeds the counts and the weekly trend.
--   partner2_packs           hand-over packs: a checklist and notes picked from a fixed list of fields (no free text that
--                            could hold health records), shown to the person in the companion once the dog is home
--   partner2_batches, partner2_batch_invites
--                            bulk invites: N single-use codes (only their SHA-256 hash is kept; the codes are returned
--                            once) or a list of email addresses (each an ordinary 0004 invite, emailed once through the
--                            0006 outbox as a service email)
--   partner2_invite_packs    which hand-over pack an invite (or bulk code) carries; otherwise the organisation's default
--   partner2_webhooks        one signed outbound webhook per organisation: an https address, the events, a secret
--                            (shown once; HMAC-SHA256), the previous secret for 24 hours after a rotation
--   partner2_deliveries      the webhook outbox and delivery log: retries with backoff, kept 30 days. Sent by a sender
--                            the owner runs (docs/partners2.md, "Webhook sender"); the signature is made here.
--
-- Privacy rules (enforced here, whatever the portal or app sends)
--   - Counts cover only people who joined through the organisation's invites AND share their progress. Any count from
--     1 to 4 is returned as null ("fewer than 5"), the weekly trend too.
--   - A name is shown only for someone who shares progress and separately chose to share that name with that
--     organisation. Stopping progress sharing clears the name at once.
--   - Webhooks carry only an event and the opaque member id, and fire only for people sharing progress (plus a
--     "sharing stopped" event so the partner knows to delete what it holds).
--   - Bulk invites, like single ones, look the same whether or not anyone opened them.
--   - The public certificate check shows "issued with <organisation>" only when the certificate's owner chose it, the
--     organisation switched it on, is verified (and, for a breeder, licence-checked), and is still the person's group.
--
-- Rate limits: 5 code batches a day and 1,000 codes a day per organisation (200 a batch); 100 addresses an upload and
-- 300 a day; 5 logo uploads a day; 10 webhook test events an hour and 10 secret rotations a day. Invites of every kind
-- also count towards the plan's invites a year (0004).


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------

-- The version of the partners2 consent wording (share my name, show the organisation on my certificate). Bump it here
-- and in www/js/app/features/partners2/index.js (P2_VERSION) when that wording in strings-partners2.json changes.
create or replace function public.partner2_version()
returns text language sql immutable set search_path = '' as $$ select '2026-12-p2'::text $$;

-- The fixed fields of a hand-over pack and their allowed values. Must match the partners2.pack.* wording in www/content/en/strings-partners2.json
-- (tests/partners2.js checks). "checklist" is a list of ticks; every other field takes one value.
create or replace function public.partner2_pack_fields()
returns jsonb language sql immutable set search_path = '' as $$
  select '{
    "meals":    ["two", "three", "four"],
    "food":     ["same_food", "changing_slowly"],
    "toilet":   ["not_started", "started", "mostly", "reliable"],
    "alone":    ["not_yet", "short", "few_hours"],
    "crate":    ["used", "not_used"],
    "lead":     ["not_yet", "learning", "walks_well"],
    "animals":  ["dogs", "cats", "dogs_and_cats", "none_known"],
    "children": ["yes", "some", "not_known"],
    "checklist": ["vet_register", "microchip_details", "id_tag", "insurance", "quiet_days", "same_routine", "first_week_plan", "contact_us_first"]
  }'::jsonb
$$;

-- True when p is a valid pack: { "values": { field: value }, "checklist": [ids] }, only known fields and values,
-- at least one of either, nothing else.
create or replace function public.partner2_pack_ok(p jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  f jsonb := public.partner2_pack_fields();
  k text;
  v jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' or octet_length(p::text) > 2000 then return false; end if;
  if exists (select 1 from jsonb_object_keys(p) x where x not in ('values', 'checklist')) then return false; end if;
  if p ? 'values' then
    if jsonb_typeof(p -> 'values') <> 'object' then return false; end if;
    for k, v in select * from jsonb_each(p -> 'values') loop
      if k = 'checklist' or not (f ? k) or jsonb_typeof(v) <> 'string' or not ((f -> k) ? (v #>> '{}')) then return false; end if;
    end loop;
  end if;
  if p ? 'checklist' then
    if jsonb_typeof(p -> 'checklist') <> 'array' then return false; end if;
    if exists (select 1 from jsonb_array_elements(p -> 'checklist') e where jsonb_typeof(e) <> 'string' or not ((f -> 'checklist') ? (e #>> '{}'))) then
      return false;
    end if;
    if (select count(*) <> count(distinct e #>> '{}') from jsonb_array_elements(p -> 'checklist') e) then return false; end if;
  end if;
  return coalesce((select count(*) from jsonb_object_keys(coalesce(p -> 'values', '{}'::jsonb))), 0)
       + coalesce(jsonb_array_length(coalesce(p -> 'checklist', '[]'::jsonb)), 0) > 0;
end;
$$;

-- A webhook address the sender may call: https, a host name with a top-level domain (never an IP address, so no
-- private or link-local address can be named), no user name or password, no port, nothing local. The sender checks the
-- resolved address again (docs/partners2.md).
create or replace function public.partner2_url_ok(u text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(u, '') ~ '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(/[^[:space:]"<>\\]*)?$'
     and char_length(u) <= 300
     and substring(u from '^https://([^/]+)') !~ '(^|\.)(localhost|local|internal|lan|home\.arpa|intranet|corp)$';
$$;

-- A first name (or name) someone chose to share: letters, spaces, hyphens, apostrophes and full stops, 1 to 40.
create or replace function public.partner2_name_ok(n text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(n, '') ~ '^[[:alpha:]][[:alpha:] ''.-]{0,39}$' and not public.has_contact_details(n)
$$;

-- The hash kept for a bulk invite code (the code itself is never stored).
create or replace function public.partner2_code_hash(c text)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(public.normalise_code(c), 'sha256'), 'hex')
$$;

-- "fewer than 5": counts from 1 to 4 become null.
create or replace function public.partner2_small(n bigint)
returns integer language sql immutable set search_path = '' as $$
  select case when n between 1 and 4 then null else n::integer end
$$;


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
alter table public.partner_consents
  add column scope text not null default 'progress' check (scope in ('progress', 'name', 'certificate'));

create table public.partner2_settings (
  org_id             uuid primary key references public.partner_orgs (id) on delete cascade,
  brand_certificates boolean not null default false,   -- certificates of people who choose it show the organisation
  licence_checked_at timestamptz,                       -- breeders: an admin checked the licence (null: not checked)
  licence_note       text check (char_length(licence_note) <= 200),   -- e.g. the licence number and council, from the admin
  updated_at         timestamptz not null default now()
);

create table public.partner2_logos (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.partner_orgs (id) on delete cascade,
  png         bytea not null check (octet_length(png) between 67 and 102400),
  width       integer not null check (width between 32 and 1024),
  height      integer not null check (height between 32 and 1024),
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'replaced', 'withdrawn')),
  note        text check (char_length(note) <= 300),   -- the admin's reason for a rejection, shown to the organisation
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid references auth.users (id) on delete set null
);
create unique index partner2_logos_one_pending on public.partner2_logos (org_id) where status = 'pending';
create unique index partner2_logos_one_approved on public.partner2_logos (org_id) where status = 'approved';

create table public.partner2_members (
  membership_id    uuid primary key references public.cohort_memberships (id) on delete cascade,
  org_id           uuid not null references public.partner_orgs (id) on delete cascade,
  ref              text not null unique default ('m_' || lower(public.random_code(16))),   -- opaque, per organisation
  share_name       boolean not null default false,
  display_name     text check (display_name is null or public.partner2_name_ok(display_name)),
  name_since       timestamptz,
  cert_brand       boolean not null default false,
  cert_brand_since timestamptz,
  check (share_name = (display_name is not null) and share_name = (name_since is not null)),
  check (cert_brand = (cert_brand_since is not null))
);
create index partner2_members_org_idx on public.partner2_members (org_id);

create table public.partner2_milestones (
  membership_id uuid not null references public.cohort_memberships (id) on delete cascade,
  org_id        uuid not null references public.partner_orgs (id) on delete cascade,
  milestone     text not null check (milestone in ('started', 'halfway', 'all_stops', 'test_passed', 'certificate')),
  at            timestamptz not null default now(),
  primary key (membership_id, milestone)
);
create index partner2_milestones_org_idx on public.partner2_milestones (org_id, milestone, at);

create table public.partner2_packs (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.partner_orgs (id) on delete cascade,
  label      text not null check (char_length(btrim(label)) between 1 and 40 and not public.has_contact_details(label)),   -- staff only
  fields     jsonb not null check (public.partner2_pack_ok(fields)),
  is_default boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index partner2_packs_one_default on public.partner2_packs (org_id) where is_default;
create index partner2_packs_org_idx on public.partner2_packs (org_id);

create table public.partner2_batches (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.partner_orgs (id) on delete cascade,
  kind       text not null check (kind in ('codes', 'emails')),
  label      text not null check (char_length(btrim(label)) between 1 and 40 and not public.has_contact_details(label)),
  size       integer not null check (size between 1 and 200),
  pack_id    uuid references public.partner2_packs (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index partner2_batches_org_idx on public.partner2_batches (org_id, created_at desc);

create table public.partner2_batch_invites (
  invite_code text primary key references public.partner_invites (code) on delete cascade,
  batch_id    uuid not null references public.partner2_batches (id) on delete cascade,
  n           integer not null check (n between 1 and 200),
  code_hash   text unique check (code_hash ~ '^[0-9a-f]{64}$'),   -- codes only; emailed invites use their own code
  unique (batch_id, n)
);

create table public.partner2_invite_packs (
  invite_code text primary key references public.partner_invites (code) on delete cascade,
  pack_id     uuid not null references public.partner2_packs (id) on delete cascade
);

create table public.partner2_webhooks (
  org_id          uuid primary key references public.partner_orgs (id) on delete cascade,
  url             text not null check (public.partner2_url_ok(url)),
  events          text[] not null check (cardinality(events) between 1 and 4
                    and events <@ array['member.started', 'member.test_passed', 'member.certificate_issued', 'member.sharing_stopped']::text[]),
  secret          text not null check (secret ~ '^[0-9a-f]{64}$'),
  secret_prev     text check (secret_prev ~ '^[0-9a-f]{64}$'),
  prev_until      timestamptz,
  active          boolean not null default true,
  failures        integer not null default 0 check (failures >= 0),
  disabled_reason text check (disabled_reason in ('too_many_failures', 'by_owner', 'by_admin')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  rotated_at      timestamptz
);

create table public.partner2_deliveries (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.partner_orgs (id) on delete cascade,
  event        text not null check (event in ('member.started', 'member.test_passed', 'member.certificate_issued', 'member.sharing_stopped', 'ping')),
  member_ref   text check (member_ref ~ '^m_[a-z0-9]{16}$'),
  body         text not null check (octet_length(body) <= 1000),   -- the exact JSON that is signed and sent
  status       text not null default 'pending' check (status in ('pending', 'sending', 'delivered', 'failed', 'cancelled')),
  attempts     smallint not null default 0,
  next_at      timestamptz not null default now(),
  claimed_at   timestamptz,
  delivered_at timestamptz,
  last_code    integer check (last_code between 0 and 999),
  last_error   text check (char_length(last_error) <= 200),
  created_at   timestamptz not null default now()
);
create index partner2_deliveries_due_idx on public.partner2_deliveries (next_at) where status = 'pending';
create index partner2_deliveries_org_idx on public.partner2_deliveries (org_id, created_at desc);

-- Every existing group member gets an opaque id now; new ones get it when they join (trigger below).
insert into public.partner2_members (membership_id, org_id) select cm.id, cm.org_id from public.cohort_memberships cm;


-- ---------------------------------------------------------------------------------------------------
-- Checks used by every function below
-- ---------------------------------------------------------------------------------------------------

-- True when no partners2 rule holds the organisation back: it exists, and a breeder's licence has been checked.
create or replace function public.partner2_licence_ok(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.partner_orgs o left join public.partner2_settings s on s.org_id = o.id
                 where o.id = p_org and (o.type <> 'breeder' or s.licence_checked_at is not null));
$$;

-- The caller may use partners2 for this organisation. p_owner: owners only. p_live: also verified (anything that reaches
-- people or the partner's systems). Errors: not_signed_in, not_partner_member, not_partner_owner, org_rejected,
-- licence_needed, org_pending.
create or replace function public.partner2_require(p_org uuid, p_owner boolean default false, p_live boolean default false)
returns public.partner_orgs
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  o public.partner_orgs%rowtype;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.is_partner_member(p_org) then raise exception 'not_partner_member'; end if;
  if p_owner and not public.is_partner_owner(p_org) then raise exception 'not_partner_owner'; end if;
  select * into o from public.partner_orgs x where x.id = p_org;
  if o.verification = 'rejected' then raise exception 'org_rejected'; end if;
  if not public.partner2_licence_ok(p_org) then raise exception 'licence_needed'; end if;
  if p_live and o.verification <> 'verified' then raise exception 'org_pending'; end if;
  return o;
end;
$$;

-- The approved logo as a data: address (nothing is fetched from anywhere else), or null.
create or replace function public.partner2_logo_data(p_org uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select 'data:image/png;base64,' || translate(encode(l.png, 'base64'), E'\n', '')
  from public.partner2_logos l where l.org_id = p_org and l.status = 'approved';
$$;


-- ---------------------------------------------------------------------------------------------------
-- Webhook outbox: queuing
-- ---------------------------------------------------------------------------------------------------
-- Queues one event for the organisation's webhook, if it has an active one that wants this event. The body is the
-- exact JSON that is signed and sent: { id, type, created, member }. Nothing else, ever.
create or replace function public.partner2_queue(p_org uuid, p_event text, p_ref text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.partner2_webhooks%rowtype;
  did uuid := gen_random_uuid();
begin
  if not exists (select 1 from public.partner_orgs o where o.id = p_org and o.verification = 'verified') then return; end if;   -- also: the organisation is being deleted
  if not public.partner2_licence_ok(p_org) then return; end if;
  select * into w from public.partner2_webhooks x where x.org_id = p_org;
  if not found or not w.active or (p_event <> 'ping' and not (p_event = any (w.events))) then return; end if;
  insert into public.partner2_deliveries (id, org_id, event, member_ref, body)
    values (did, p_org, p_event, p_ref,
            jsonb_build_object('id', did, 'type', p_event, 'created', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                               'member', p_ref)::text);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Rules that hold however a row is changed
-- ---------------------------------------------------------------------------------------------------

-- A new group member gets an opaque id.
create or replace function public.partner2_cohort_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.partner2_members (membership_id, org_id) values (new.id, new.org_id) on conflict (membership_id) do nothing;
  return null;
end;
$$;
create trigger partner2_cohort_after_insert after insert on public.cohort_memberships
  for each row execute function public.partner2_cohort_after_insert();

-- Progress shared (0004's share_partner_progress) becomes milestones; stopping sharing deletes them and the shared name
-- at once, and tells the partner's system (sharing_stopped) so it can delete what it holds.
create or replace function public.partner2_cohort_after_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text;
  added text[] := array[]::text[];
  m text;
begin
  select pm.ref into r from public.partner2_members pm where pm.membership_id = new.id;
  if not new.sharing then
    delete from public.partner2_milestones x where x.membership_id = new.id;
    update public.partner2_members pm set share_name = false, display_name = null, name_since = null
      where pm.membership_id = new.id and pm.share_name;
    if old.sharing then perform public.partner2_queue(new.org_id, 'member.sharing_stopped', r); end if;
    return null;
  end if;
  for m in select x from unnest(array[
      'started',
      case when new.stops_done >= 5 then 'halfway' end,
      case when new.stops_done >= 10 then 'all_stops' end,
      case when coalesce(new.test_parts, array[]::text[]) @> array['theory', 'hazards', 'reading']::text[] then 'test_passed' end,
      case when new.certificate_code is not null then 'certificate' end]) x where x is not null loop
    insert into public.partner2_milestones (membership_id, org_id, milestone, at)
      values (new.id, new.org_id, m, case when m = 'started' then coalesce(new.sharing_since, now()) else now() end)
      on conflict do nothing;
    if found then added := added || m; end if;
  end loop;
  if 'started' = any (added) then perform public.partner2_queue(new.org_id, 'member.started', r); end if;
  if 'test_passed' = any (added) then perform public.partner2_queue(new.org_id, 'member.test_passed', r); end if;
  if 'certificate' = any (added) then perform public.partner2_queue(new.org_id, 'member.certificate_issued', r); end if;
  return null;
end;
$$;
create trigger partner2_cohort_after_update after update of sharing, stops_done, test_parts, certificate_code on public.cohort_memberships
  for each row execute function public.partner2_cohort_after_update();

-- Leaving a group (or deleting the account) while sharing also tells the partner's system. Before the delete, while the
-- opaque id still exists.
create or replace function public.partner2_cohort_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.sharing then
    perform public.partner2_queue(old.org_id, 'member.sharing_stopped', (select pm.ref from public.partner2_members pm where pm.membership_id = old.id));
  end if;
  return old;
end;
$$;
create trigger partner2_cohort_before_delete before delete on public.cohort_memberships
  for each row execute function public.partner2_cohort_before_delete();

-- Packs and webhooks keep their own updated_at.
create trigger partner2_packs_updated_at before update on public.partner2_packs for each row execute function public.set_updated_at();
create trigger partner2_webhooks_updated_at before update on public.partner2_webhooks for each row execute function public.set_updated_at();
create trigger partner2_settings_updated_at before update on public.partner2_settings for each row execute function public.set_updated_at();


-- ---------------------------------------------------------------------------------------------------
-- Bulk codes keep working only through their own code (0004's functions, wrapped)
-- ---------------------------------------------------------------------------------------------------
-- A bulk code is a 0004 invite whose own code is never handed out: people get a separate code, of which only the hash
-- is kept. These wrappers turn that code into the invite's, and refuse the invite's own code, so the links the old
-- dashboard shows for those rows do not work. Every other code behaves exactly as before.
alter function public.partner_invite_info(text) rename to partner_invite_info_before_partners2;
create or replace function public.partner_invite_info(p_code text)
returns table (valid boolean, reason text, org_name text, org_type text, logo_url text, colour text, welcome text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c text := public.normalise_code(p_code);
  ic text;
begin
  if exists (select 1 from public.partner2_batch_invites b where b.invite_code = c and b.code_hash is not null) then
    return query select false, 'invite_invalid'::text, null::text, null::text, null::text, null::text, null::text; return;
  end if;
  if c <> '' and not exists (select 1 from public.partner_invites i where i.code = c) then
    select b.invite_code into ic from public.partner2_batch_invites b where b.code_hash = public.partner2_code_hash(c);
    if ic is not null then
      if not public.partner2_licence_ok((select i.org_id from public.partner_invites i where i.code = ic)) then
        return query select false, 'org_pending'::text, null::text, null::text, null::text, null::text, null::text; return;
      end if;
      return query select * from public.partner_invite_info_before_partners2(ic); return;
    end if;
  end if;
  return query select * from public.partner_invite_info_before_partners2(p_code);
end;
$$;

alter function public.accept_partner_invite(text) rename to accept_partner_invite_before_partners2;
create or replace function public.accept_partner_invite(p_code text)
returns table (org_id uuid, org_name text, org_type text, logo_url text, colour text, welcome text, sharing boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := public.normalise_code(p_code);
  ic text;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from public.partner2_batch_invites b where b.invite_code = c and b.code_hash is not null) then
    raise exception 'invite_invalid';
  end if;
  if c <> '' and not exists (select 1 from public.partner_invites i where i.code = c) then
    select b.invite_code into ic from public.partner2_batch_invites b where b.code_hash = public.partner2_code_hash(c);
    if ic is not null and not public.partner2_licence_ok((select i.org_id from public.partner_invites i where i.code = ic)) then
      raise exception 'org_pending';
    end if;
  end if;
  return query select * from public.accept_partner_invite_before_partners2(coalesce(ic, p_code));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Functions for partner staff
-- ---------------------------------------------------------------------------------------------------

-- Everything the portal's partners2 tabs need that is small: settings, logo, packs, batches, the webhook (never its
-- secret), and the codes of rows in the old dashboard that are bulk codes (their own links do not work).
create or replace function public.partners2_overview(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  o public.partner_orgs%rowtype;
  s public.partner2_settings%rowtype;
  w public.partner2_webhooks%rowtype;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.is_partner_member(p_org) then raise exception 'not_partner_member'; end if;
  select * into o from public.partner_orgs x where x.id = p_org;
  select * into s from public.partner2_settings x where x.org_id = p_org;
  select * into w from public.partner2_webhooks x where x.org_id = p_org;
  return jsonb_build_object(
    'version', public.partner2_version(),
    'fields', public.partner2_pack_fields(),
    'licence_needed', not public.partner2_licence_ok(p_org),
    'licence_checked_at', s.licence_checked_at,
    'live', o.verification = 'verified' and public.partner2_licence_ok(p_org),
    'brand_certificates', coalesce(s.brand_certificates, false),
    'logo', (select jsonb_build_object('status', l.status, 'width', l.width, 'height', l.height, 'created_at', l.created_at, 'note', l.note,
                                       'data', 'data:image/png;base64,' || translate(encode(l.png, 'base64'), E'\n', ''))
             from public.partner2_logos l where l.org_id = p_org and l.status in ('pending', 'approved', 'rejected')
             order by case l.status when 'pending' then 0 when 'approved' then 1 else 2 end, l.created_at desc limit 1),
    'logo_approved', public.partner2_logo_data(p_org) is not null,
    'packs', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'label', k.label, 'fields', k.fields, 'is_default', k.is_default,
                       'updated_at', k.updated_at) order by k.is_default desc, k.label), '[]'::jsonb) from public.partner2_packs k where k.org_id = p_org),
    'batches', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'label', b.label, 'size', b.size, 'pack_id', b.pack_id,
                         'created_at', b.created_at,
                         'expires_at', (select max(i.expires_at) from public.partner2_batch_invites bi join public.partner_invites i on i.code = bi.invite_code where bi.batch_id = b.id),
                         'cancelled', not exists (select 1 from public.partner2_batch_invites bi join public.partner_invites i on i.code = bi.invite_code
                                                  where bi.batch_id = b.id and i.revoked_at is null)) order by b.created_at desc), '[]'::jsonb)
                from (select * from public.partner2_batches x where x.org_id = p_org order by x.created_at desc limit 50) b),
    'bulk_codes', (select coalesce(jsonb_agg(bi.invite_code), '[]'::jsonb) from public.partner2_batch_invites bi
                   join public.partner2_batches b on b.id = bi.batch_id where b.org_id = p_org and bi.code_hash is not null),
    'webhook', case when w.org_id is null then null else jsonb_build_object('url', w.url, 'events', to_jsonb(w.events), 'active', w.active,
                 'failures', w.failures, 'disabled_reason', w.disabled_reason, 'created_at', w.created_at, 'rotated_at', w.rotated_at,
                 'secret_hint', right(w.secret, 4), 'prev_until', case when w.prev_until > now() then w.prev_until end) end);
end;
$$;

-- Counts for the cohort dashboard: only people who joined through this organisation's invites and share their
-- progress. Every count from 1 to 4 is null ("fewer than 5"). weeks: the last 12 weeks (Monday to Sunday, UK time),
-- oldest first, each with the milestones first reached that week. named: people who also chose to share their name.
create or replace function public.partners2_cohort(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  monday date := date_trunc('week', (now() at time zone 'Europe/London'))::date;
  weeks jsonb;
begin
  perform public.partner2_require(p_org, false, true);
  select jsonb_agg(jsonb_build_object('week', to_char(w, 'IYYY-"W"IW'), 'from', w,
           'started', public.partner2_small((select count(*) from public.partner2_milestones x where x.org_id = p_org and x.milestone = 'started'
                                              and (x.at at time zone 'Europe/London')::date between w and w + 6)),
           'test_passed', public.partner2_small((select count(*) from public.partner2_milestones x where x.org_id = p_org and x.milestone = 'test_passed'
                                              and (x.at at time zone 'Europe/London')::date between w and w + 6)),
           'certificate', public.partner2_small((select count(*) from public.partner2_milestones x where x.org_id = p_org and x.milestone = 'certificate'
                                              and (x.at at time zone 'Europe/London')::date between w and w + 6))) order by w)
    into weeks from generate_series(monday - 77, monday, interval '7 days') g(t), lateral (select g.t::date as w) d;
  return jsonb_build_object(
    'sharing',     public.partner2_small((select count(*) from public.cohort_memberships cm where cm.org_id = p_org and cm.sharing)),
    'started',     public.partner2_small((select count(*) from public.partner2_milestones x where x.org_id = p_org and x.milestone = 'started')),
    'halfway',     public.partner2_small((select count(*) from public.partner2_milestones x where x.org_id = p_org and x.milestone = 'halfway')),
    'all_stops',   public.partner2_small((select count(*) from public.partner2_milestones x where x.org_id = p_org and x.milestone = 'all_stops')),
    'test_passed', public.partner2_small((select count(*) from public.partner2_milestones x where x.org_id = p_org and x.milestone = 'test_passed')),
    'certificate', public.partner2_small((select count(*) from public.partner2_milestones x where x.org_id = p_org and x.milestone = 'certificate')),
    'weeks', coalesce(weeks, '[]'::jsonb),
    'named', (select coalesce(jsonb_agg(jsonb_build_object('name', pm.display_name, 'stops_done', cm.stops_done,
                       'test_passed', coalesce(cm.test_parts, array[]::text[]) @> array['theory', 'hazards', 'reading']::text[],
                       'certificate', cm.certificate_code is not null) order by pm.display_name), '[]'::jsonb)
              from public.partner2_members pm join public.cohort_memberships cm on cm.id = pm.membership_id
              where pm.org_id = p_org and pm.share_name and cm.sharing));
end;
$$;

-- The CSV for the partner's own systems: one row per person sharing, by opaque member id; a name only where agreed.
-- Recorded in the audit log.
create or replace function public.partners2_export(p_org uuid)
returns table (member text, name text, sharing_since date, stops_done smallint, test_passed boolean, certificate_issued boolean, updated date)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  n integer;
begin
  perform public.partner2_require(p_org, false, true);
  select count(*) into n from public.cohort_memberships cm where cm.org_id = p_org and cm.sharing;
  perform public.partner_log(p_org, 'p2_csv_exported', jsonb_build_object('rows', n));
  return query
    select pm.ref, case when pm.share_name then pm.display_name end, (cm.sharing_since at time zone 'Europe/London')::date, cm.stops_done,
           coalesce(cm.test_parts, array[]::text[]) @> array['theory', 'hazards', 'reading']::text[], cm.certificate_code is not null,
           (cm.progress_at at time zone 'Europe/London')::date
    from public.cohort_memberships cm join public.partner2_members pm on pm.membership_id = cm.id
    where cm.org_id = p_org and cm.sharing
    order by cm.sharing_since, pm.ref;
end;
$$;

-- Owners: show the organisation on the certificates of people who choose it. Errors as partner2_require.
create or replace function public.partners2_set_branding(p_org uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.partner2_require(p_org, true, coalesce(p_on, false));
  insert into public.partner2_settings (org_id, brand_certificates) values (p_org, coalesce(p_on, false))
    on conflict (org_id) do update set brand_certificates = excluded.brand_certificates;
  perform public.partner_log(p_org, case when p_on then 'p2_branding_on' else 'p2_branding_off' end);
end;
$$;

-- Owners: upload a logo (PNG, base64), which waits for an admin. Replaces a logo still waiting. Errors: logo_invalid,
-- too_many_uploads, and as partner2_require.
create or replace function public.partners2_upload_logo(p_org uuid, p_png_base64 text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b bytea;
  w integer;
  h integer;
begin
  perform public.partner2_require(p_org, true, false);
  if (select count(*) from public.partner_audit a where a.org_id = p_org and a.action = 'p2_logo_uploaded' and a.created_at > now() - interval '1 day') >= 5 then
    raise exception 'too_many_uploads';
  end if;
  if p_png_base64 is null or char_length(p_png_base64) > 140000 or p_png_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'logo_invalid'; end if;
  begin
    b := decode(p_png_base64, 'base64');
  exception when others then
    raise exception 'logo_invalid';
  end;
  if octet_length(b) not between 67 and 102400 or substring(b from 1 for 8) <> '\x89504e470d0a1a0a'::bytea
     or substring(b from 13 for 4) <> '\x49484452'::bytea then
    raise exception 'logo_invalid';
  end if;
  w := (get_byte(b, 16) << 24) | (get_byte(b, 17) << 16) | (get_byte(b, 18) << 8) | get_byte(b, 19);
  h := (get_byte(b, 20) << 24) | (get_byte(b, 21) << 16) | (get_byte(b, 22) << 8) | get_byte(b, 23);
  if w not between 32 and 1024 or h not between 32 and 1024 then raise exception 'logo_invalid'; end if;
  delete from public.partner2_logos l where l.org_id = p_org and l.status = 'pending';
  insert into public.partner2_logos (org_id, png, width, height, sha256, uploaded_by)
    values (p_org, b, w, h, encode(extensions.digest(b, 'sha256'), 'hex'), auth.uid());
  perform public.partner_log(p_org, 'p2_logo_uploaded', jsonb_build_object('bytes', octet_length(b)));
end;
$$;

-- Owners: take the logo down (approved or waiting). Certificates go back to the name alone.
create or replace function public.partners2_withdraw_logo(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.partner2_require(p_org, true, false);
  update public.partner2_logos l set status = 'withdrawn' where l.org_id = p_org and l.status in ('pending', 'approved');
  perform public.partner_log(p_org, 'p2_logo_withdrawn');
end;
$$;

-- Staff: save a hand-over pack (p_id null: a new one). p_default: the pack people get unless their invite names
-- another. At most 10 packs. Errors: invalid_input, too_many_packs, contact_details, and as partner2_require.
create or replace function public.partners2_save_pack(p_org uuid, p_id uuid, p_label text, p_fields jsonb, p_default boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  pid uuid := p_id;
begin
  perform public.partner2_require(p_org, false, false);
  if char_length(btrim(coalesce(p_label, ''))) not between 1 and 40 or not public.partner2_pack_ok(p_fields) then raise exception 'invalid_input'; end if;
  if public.has_contact_details(p_label) then raise exception 'contact_details'; end if;
  if coalesce(p_default, false) then update public.partner2_packs k set is_default = false where k.org_id = p_org and k.is_default and k.id is distinct from pid; end if;
  if pid is null then
    if (select count(*) from public.partner2_packs k where k.org_id = p_org) >= 10 then raise exception 'too_many_packs'; end if;
    insert into public.partner2_packs (org_id, label, fields, is_default, created_by)
      values (p_org, btrim(p_label), p_fields, coalesce(p_default, false), auth.uid()) returning id into pid;
  else
    update public.partner2_packs k set label = btrim(p_label), fields = p_fields, is_default = coalesce(p_default, false)
      where k.id = pid and k.org_id = p_org;
    if not found then raise exception 'not_found'; end if;
  end if;
  perform public.partner_log(p_org, 'p2_pack_saved');
  return pid;
end;
$$;

create or replace function public.partners2_delete_pack(p_org uuid, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.partner2_require(p_org, false, false);
  delete from public.partner2_packs k where k.id = p_id and k.org_id = p_org;
  perform public.partner_log(p_org, 'p2_pack_deleted');
end;
$$;

-- The plan's yearly allowance still left (0004's rule), and the plan itself lapsing.
create or replace function public.partner2_allowance(p_org uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim public.partner_plans%rowtype;
begin
  lim := public.partner_limits(p_org);
  return lim.invites_per_year - (select count(*) from public.partner_invites i where i.org_id = p_org and i.created_at > now() - interval '365 days');
end;
$$;

-- Staff: make p_count (1 to 200) single-use invite codes. Each is an ordinary invite that only its code opens; the
-- codes are returned now and never again (only their hash is kept). Errors: invalid_input, contact_details,
-- too_many_batches, plan_limit, plan_lapsed, and as partner2_require.
create or replace function public.partners2_create_codes(p_org uuid, p_count integer, p_label text, p_pack uuid default null)
returns table (n integer, code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  bid uuid;
  ic text;
  c text;
  i integer;
  codes text[] := array[]::text[];
  exps timestamptz[] := array[]::timestamptz[];
begin
  perform public.partner2_require(p_org, false, true);
  if p_count is null or p_count not between 1 and 200 or char_length(btrim(coalesce(p_label, ''))) not between 1 and 40 then raise exception 'invalid_input'; end if;
  if public.has_contact_details(p_label) then raise exception 'contact_details'; end if;
  if p_pack is not null and not exists (select 1 from public.partner2_packs k where k.id = p_pack and k.org_id = p_org) then raise exception 'invalid_input'; end if;
  if (select count(*) from public.partner2_batches b where b.org_id = p_org and b.kind = 'codes' and b.created_at > now() - interval '1 day') >= 5
     or (select coalesce(sum(b.size), 0) from public.partner2_batches b where b.org_id = p_org and b.kind = 'codes' and b.created_at > now() - interval '1 day') + p_count > 1000 then
    raise exception 'too_many_batches';
  end if;
  if public.partner2_allowance(p_org) < p_count then raise exception 'plan_limit'; end if;
  insert into public.partner2_batches (org_id, kind, label, size, pack_id, created_by) values (p_org, 'codes', btrim(p_label), p_count, p_pack, auth.uid())
    returning id into bid;
  for i in 1 .. p_count loop
    c := public.random_code(12);
    insert into public.partner_invites (org_id, reference, created_by) values (p_org, left(btrim(p_label), 52) || ' #' || i, auth.uid())
      returning partner_invites.code into ic;
    insert into public.partner2_batch_invites (invite_code, batch_id, n, code_hash) values (ic, bid, i, public.partner2_code_hash(c));
    if p_pack is not null then insert into public.partner2_invite_packs (invite_code, pack_id) values (ic, p_pack); end if;
    codes := codes || c;
    exps := exps || (select x.expires_at from public.partner_invites x where x.code = ic);
  end loop;
  perform public.partner_log(p_org, 'p2_codes_created', jsonb_build_object('count', p_count, 'batch', bid));
  return query select g, codes[g], exps[g] from generate_series(1, p_count) g order by g;
end;
$$;

-- Staff: invite a list of people by email (1 to 100 rows of { email, reference }), each of whom agreed to get one
-- email about the course (p_consent must be true: the portal asks for it). Each becomes an ordinary invite with that
-- email, and one service email is queued through 0006's outbox. Addresses that are not valid, repeated, or on the
-- "never email" list are skipped and counted. Returns { batch, created, invalid, duplicate, suppressed }.
-- Errors: email_consent, invalid_input, contact_details, too_many_emails, plan_limit, plan_lapsed, and as partner2_require.
create or replace function public.partners2_email_invites(p_org uuid, p_rows jsonb, p_consent boolean, p_label text,
                                                          p_pack uuid default null, p_locale text default 'en')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  loc text := case when coalesce(p_locale, '') ~ '^[a-z]{2}(-[a-z]{2})?$' then p_locale else 'en' end;
  r jsonb;
  em text;
  ref text;
  seen text[] := array[]::text[];
  good jsonb := '[]'::jsonb;
  bad_n integer := 0; dup_n integer := 0; sup_n integer := 0; i integer := 0;
  bid uuid;
  ic text;
begin
  perform public.partner2_require(p_org, false, true);
  if p_consent is not true then raise exception 'email_consent'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 100
     or char_length(btrim(coalesce(p_label, ''))) not between 1 and 40 then
    raise exception 'invalid_input';
  end if;
  if public.has_contact_details(p_label) then raise exception 'contact_details'; end if;
  if p_pack is not null and not exists (select 1 from public.partner2_packs k where k.id = p_pack and k.org_id = p_org) then raise exception 'invalid_input'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    em := lower(btrim(coalesce(r ->> 'email', '')));
    ref := nullif(btrim(coalesce(r ->> 'reference', '')), '');
    if em = '' or char_length(em) > 254 or em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       or (ref is not null and (char_length(ref) > 60 or public.has_contact_details(ref))) then
      bad_n := bad_n + 1;
    elsif em = any (seen) then dup_n := dup_n + 1;
    elsif exists (select 1 from public.email_suppression s where s.email_hash = public.email_hash(em)) then sup_n := sup_n + 1; seen := seen || em;
    else seen := seen || em; good := good || jsonb_build_object('email', em, 'reference', ref);
    end if;
  end loop;
  if jsonb_array_length(good) = 0 then
    return jsonb_build_object('batch', null, 'created', 0, 'invalid', bad_n, 'duplicate', dup_n, 'suppressed', sup_n);
  end if;
  if (select coalesce(sum(b.size), 0) from public.partner2_batches b where b.org_id = p_org and b.kind = 'emails' and b.created_at > now() - interval '1 day')
       + jsonb_array_length(good) > 300 then
    raise exception 'too_many_emails';
  end if;
  if public.partner2_allowance(p_org) < jsonb_array_length(good) then raise exception 'plan_limit'; end if;
  insert into public.partner2_batches (org_id, kind, label, size, pack_id, created_by)
    values (p_org, 'emails', btrim(p_label), jsonb_array_length(good), p_pack, auth.uid()) returning id into bid;
  for r in select * from jsonb_array_elements(good) loop
    i := i + 1;
    insert into public.partner_invites (org_id, reference, email, email_consent_at, created_by)
      values (p_org, coalesce(r ->> 'reference', left(btrim(p_label), 52) || ' #' || i), r ->> 'email', now(), auth.uid())
      returning partner_invites.code into ic;
    insert into public.partner2_batch_invites (invite_code, batch_id, n) values (ic, bid, i);
    if p_pack is not null then insert into public.partner2_invite_packs (invite_code, pack_id) values (ic, p_pack); end if;
    insert into public.scheduled_sends (template, ref, locale, dedupe_key, expires_at, created_by)
      values ('partner_bulk_invite', ic, loc, 'partner_bulk_invite:' || ic, now() + interval '7 days', auth.uid())
      on conflict (dedupe_key) do nothing;
  end loop;
  perform public.partner_log(p_org, 'p2_emails_queued', jsonb_build_object('count', i, 'batch', bid));
  return jsonb_build_object('batch', bid, 'created', i, 'invalid', bad_n, 'duplicate', dup_n, 'suppressed', sup_n);
end;
$$;

-- Staff: cancel every invite of a batch that is not cancelled yet. People who already joined stay in the group (0004).
create or replace function public.partners2_cancel_batch(p_org uuid, p_batch uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform public.partner2_require(p_org, false, false);
  if not exists (select 1 from public.partner2_batches b where b.id = p_batch and b.org_id = p_org) then raise exception 'not_found'; end if;
  update public.partner_invites i set revoked_at = now()
    from public.partner2_batch_invites bi where bi.batch_id = p_batch and i.code = bi.invite_code and i.revoked_at is null;
  get diagnostics n = row_count;
  update public.scheduled_sends s set status = 'cancelled'
    from public.partner2_batch_invites bi where bi.batch_id = p_batch and s.ref = bi.invite_code and s.template = 'partner_bulk_invite' and s.status = 'pending';
  perform public.partner_log(p_org, 'p2_batch_cancelled', jsonb_build_object('batch', p_batch, 'count', n));
  return n;
end;
$$;

-- Owners: set up or change the webhook. Returns the new secret when the webhook is created (shown once), otherwise
-- null. Errors: invalid_url, invalid_input, and as partner2_require.
create or replace function public.partners2_set_webhook(p_org uuid, p_url text, p_events text[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  sec text;
  ev text[] := (select coalesce(array_agg(distinct e order by e), array[]::text[]) from unnest(coalesce(p_events, array[]::text[])) e);
begin
  perform public.partner2_require(p_org, true, true);
  if not public.partner2_url_ok(btrim(coalesce(p_url, ''))) then raise exception 'invalid_url'; end if;
  if cardinality(ev) = 0 or not (ev <@ array['member.started', 'member.test_passed', 'member.certificate_issued', 'member.sharing_stopped']::text[]) then
    raise exception 'invalid_input';
  end if;
  if exists (select 1 from public.partner2_webhooks w where w.org_id = p_org) then
    update public.partner2_webhooks w set url = btrim(p_url), events = ev where w.org_id = p_org;
    perform public.partner_log(p_org, 'p2_webhook_changed');
    return null;
  end if;
  sec := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.partner2_webhooks (org_id, url, events, secret) values (p_org, btrim(p_url), ev, sec);
  perform public.partner_log(p_org, 'p2_webhook_created');
  return sec;
end;
$$;

-- Owners: a new secret (returned once). The old one still signs deliveries for 24 hours, beside the new one.
create or replace function public.partners2_rotate_secret(p_org uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  sec text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  perform public.partner2_require(p_org, true, true);
  if not exists (select 1 from public.partner2_webhooks w where w.org_id = p_org) then raise exception 'not_found'; end if;
  if (select count(*) from public.partner_audit a where a.org_id = p_org and a.action = 'p2_secret_rotated' and a.created_at > now() - interval '1 day') >= 10 then
    raise exception 'too_many_requests';
  end if;
  update public.partner2_webhooks w set secret_prev = w.secret, prev_until = now() + interval '24 hours', secret = sec, rotated_at = now()
    where w.org_id = p_org;
  perform public.partner_log(p_org, 'p2_secret_rotated');
  return sec;
end;
$$;

-- Owners: switch the webhook on or off (on again after too many failures), or delete it with its delivery log.
create or replace function public.partners2_webhook_active(p_org uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.partner2_require(p_org, true, coalesce(p_on, false));
  update public.partner2_webhooks w set active = coalesce(p_on, false), failures = case when p_on then 0 else w.failures end,
    disabled_reason = case when p_on then null else 'by_owner' end where w.org_id = p_org;
  if not found then raise exception 'not_found'; end if;
  if not coalesce(p_on, false) then
    update public.partner2_deliveries d set status = 'cancelled' where d.org_id = p_org and d.status = 'pending';
  end if;
  perform public.partner_log(p_org, case when p_on then 'p2_webhook_on' else 'p2_webhook_off' end);
end;
$$;

create or replace function public.partners2_delete_webhook(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.partner2_require(p_org, true, false);
  delete from public.partner2_webhooks w where w.org_id = p_org;
  delete from public.partner2_deliveries d where d.org_id = p_org;
  perform public.partner_log(p_org, 'p2_webhook_deleted');
end;
$$;

-- Owners: queue a "ping" event (no member) to test the connection. At most 10 an hour.
create or replace function public.partners2_test_webhook(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.partner2_require(p_org, true, true);
  if not exists (select 1 from public.partner2_webhooks w where w.org_id = p_org and w.active) then raise exception 'not_found'; end if;
  if (select count(*) from public.partner2_deliveries d where d.org_id = p_org and d.event = 'ping' and d.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too_many_requests';
  end if;
  perform public.partner2_queue(p_org, 'ping', null);
end;
$$;

-- Owners: the delivery log, newest first (the last 100 of the 30 days kept).
create or replace function public.partners2_deliveries(p_org uuid)
returns table (id uuid, event text, member_ref text, status text, attempts smallint, last_code integer, last_error text,
               created_at timestamptz, next_at timestamptz, delivered_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform public.partner2_require(p_org, true, false);
  return query select d.id, d.event, d.member_ref, d.status, d.attempts, d.last_code, d.last_error, d.created_at,
                      case when d.status = 'pending' then d.next_at end, d.delivered_at
    from public.partner2_deliveries d where d.org_id = p_org order by d.created_at desc limit 100;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Functions for people in a partner's group
-- ---------------------------------------------------------------------------------------------------

-- The caller's groups, with their partners2 choices, whether the organisation shows itself on certificates, its
-- approved logo, and the hand-over pack for them (their invite's, else the organisation's default; only from a
-- verified organisation that passes the breeder rule).
create or replace function public.partners2_my()
returns table (org_id uuid, org_name text, org_type text, sharing boolean, share_name boolean, display_name text,
               cert_brand boolean, can_brand boolean, logo text, pack jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name, o.type, cm.sharing, coalesce(pm.share_name, false), pm.display_name, coalesce(pm.cert_brand, false),
         o.verification = 'verified' and public.partner2_licence_ok(o.id) and coalesce(s.brand_certificates, false),
         case when o.verification = 'verified' and public.partner2_licence_ok(o.id) then public.partner2_logo_data(o.id) end,
         case when o.verification = 'verified' and public.partner2_licence_ok(o.id) then
           coalesce((select k.fields from public.partner2_invite_packs ip join public.partner2_packs k on k.id = ip.pack_id where ip.invite_code = cm.invite_code),
                    (select k.fields from public.partner2_packs k where k.org_id = o.id and k.is_default)) end
  from public.cohort_memberships cm
  join public.partner_orgs o on o.id = cm.org_id
  left join public.partner2_members pm on pm.membership_id = cm.id
  left join public.partner2_settings s on s.org_id = o.id
  where cm.user_id = (select auth.uid())
  order by cm.joined_at;
$$;

-- Share (or stop sharing) a name with one organisation, recording the exact wording shown. Needs progress sharing on.
-- Errors: not_allowed, consent_required, invalid_name, sharing_needed.
create or replace function public.partners2_share_name(p_org uuid, p_granted boolean, p_name text, p_wording text, p_version text)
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
  if not found or p_granted is null then raise exception 'not_allowed'; end if;
  if char_length(btrim(coalesce(p_wording, ''))) = 0 or char_length(p_wording) > 2000 then raise exception 'consent_required'; end if;
  if p_granted and p_version is distinct from public.partner2_version() then raise exception 'consent_required'; end if;
  if p_granted and not cm.sharing then raise exception 'sharing_needed'; end if;
  if p_granted and not public.partner2_name_ok(btrim(coalesce(p_name, ''))) then raise exception 'invalid_name'; end if;
  insert into public.partner_consents (user_id, org_id, org_name, granted, wording, wording_version, scope)
    select uid, o.id, left(o.name, 80), p_granted, p_wording, left(coalesce(p_version, public.partner2_version()), 20), 'name'
    from public.partner_orgs o where o.id = p_org;
  insert into public.partner2_members (membership_id, org_id) values (cm.id, cm.org_id) on conflict (membership_id) do nothing;
  update public.partner2_members pm set share_name = p_granted,
    display_name = case when p_granted then btrim(p_name) end, name_since = case when p_granted then coalesce(pm.name_since, now()) end
    where pm.membership_id = cm.id;
  perform public.partner_log(p_org, case when p_granted then 'p2_name_on' else 'p2_name_off' end, '{}'::jsonb, false);
end;
$$;

-- Show (or stop showing) one organisation on the caller's certificate. One organisation at most: choosing one turns
-- the others off. Errors: not_allowed, consent_required, branding_off.
create or replace function public.partners2_cert_brand(p_org uuid, p_on boolean, p_wording text, p_version text)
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
  if not found or p_on is null then raise exception 'not_allowed'; end if;
  if char_length(btrim(coalesce(p_wording, ''))) = 0 or char_length(p_wording) > 2000 then raise exception 'consent_required'; end if;
  if p_on and p_version is distinct from public.partner2_version() then raise exception 'consent_required'; end if;
  if p_on and not exists (select 1 from public.partner_orgs o join public.partner2_settings s on s.org_id = o.id
                          where o.id = p_org and o.verification = 'verified' and s.brand_certificates and public.partner2_licence_ok(o.id)) then
    raise exception 'branding_off';
  end if;
  insert into public.partner_consents (user_id, org_id, org_name, granted, wording, wording_version, scope)
    select uid, o.id, left(o.name, 80), p_on, p_wording, left(coalesce(p_version, public.partner2_version()), 20), 'certificate'
    from public.partner_orgs o where o.id = p_org;
  insert into public.partner2_members (membership_id, org_id) values (cm.id, cm.org_id) on conflict (membership_id) do nothing;
  if p_on then
    update public.partner2_members pm set cert_brand = false, cert_brand_since = null
      from public.cohort_memberships x where x.id = pm.membership_id and x.user_id = uid and x.id <> cm.id and pm.cert_brand;
  end if;
  update public.partner2_members pm set cert_brand = p_on, cert_brand_since = case when p_on then coalesce(pm.cert_brand_since, now()) end
    where pm.membership_id = cm.id;
  perform public.partner_log(p_org, case when p_on then 'p2_cert_brand_on' else 'p2_cert_brand_off' end, '{}'::jsonb, false);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The public certificate check: "issued with <organisation>" (works with the public key)
-- ---------------------------------------------------------------------------------------------------
-- No row unless the certificate is valid, its owner chose this organisation, and the organisation shows itself on
-- certificates, is verified and passes the breeder rule. Never says anything about the person.
create or replace function public.partners2_certificate_brand(p_code text)
returns table (org_name text, org_type text, logo text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, o.type, public.partner2_logo_data(o.id)
  from public.certificates c
  join public.cohort_memberships cm on cm.user_id = c.user_id
  join public.partner2_members pm on pm.membership_id = cm.id and pm.cert_brand
  join public.partner_orgs o on o.id = cm.org_id and o.verification = 'verified'
  join public.partner2_settings s on s.org_id = o.id and s.brand_certificates
  where c.code = public.normalise_code(p_code) and not c.revoked and public.partner2_licence_ok(o.id)
  limit 1;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The webhook sender (service role only; docs/partners2.md "Webhook sender")
-- ---------------------------------------------------------------------------------------------------
-- Claims up to p_limit due deliveries and returns, for each, the address, the exact body and the headers to send,
-- including the signature: X-TrialRun-Signature: t=<unix time>,v1=<hex HMAC-SHA256 of "<t>.<body>" with the secret>
-- (and a second v1 with the previous secret during the 24 hours after a rotation). The secret never leaves the
-- database. Safe to run from several senders at once; a delivery left "sending" for 10 minutes is retried.
create or replace function public.partner2_webhook_claim(p_limit integer default 25)
returns table (id uuid, url text, body text, headers jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
  t text := floor(extract(epoch from now()))::bigint::text;
  sig text;
begin
  update public.partner2_deliveries x set status = case when x.attempts >= 8 then 'failed' else 'pending' end, last_error = 'stuck_sending'
    where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes';
  update public.partner2_deliveries x set status = 'cancelled'
    where x.status = 'pending' and not exists (select 1 from public.partner2_webhooks w where w.org_id = x.org_id and w.active);
  for d in
    with due as (
      select x.id from public.partner2_deliveries x where x.status = 'pending' and x.next_at <= now()
      order by x.next_at limit greatest(1, least(coalesce(p_limit, 25), 100)) for update skip locked
    )
    update public.partner2_deliveries x set status = 'sending', attempts = x.attempts + 1, claimed_at = now()
      from due where x.id = due.id returning x.id, x.org_id, x.event, x.body
  loop
    select 'v1=' || encode(extensions.hmac(t || '.' || d.body, w.secret, 'sha256'), 'hex')
           || case when w.secret_prev is not null and w.prev_until > now() then ',v1=' || encode(extensions.hmac(t || '.' || d.body, w.secret_prev, 'sha256'), 'hex') else '' end,
           w.url
      into sig, url from public.partner2_webhooks w where w.org_id = d.org_id;
    id := d.id; body := d.body;
    headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'TrialRun-Webhooks/1', 'X-TrialRun-Event', d.event,
                                  'X-TrialRun-Delivery', d.id::text, 'X-TrialRun-Signature', 't=' || t || ',' || sig);
    return next;
  end loop;
end;
$$;

-- Records one attempt. p_code: the HTTP status (0 when no answer, with p_error). 2xx: delivered. Otherwise tried again
-- after 1, 4, 16 and 64 minutes, then about 4 hours, then every 12 hours, 8 attempts in all; a 410 (Gone) stops at once.
-- After 10 deliveries in a row fail for good, the webhook switches itself off (the owner sees why and can switch it on).
create or replace function public.partner2_webhook_mark(p_id uuid, p_code integer, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.partner2_deliveries%rowtype;
  n integer;
begin
  select * into d from public.partner2_deliveries x where x.id = p_id for update;
  if not found or d.status <> 'sending' then return; end if;
  if p_code between 200 and 299 then
    update public.partner2_deliveries x set status = 'delivered', delivered_at = now(), last_code = p_code, last_error = null where x.id = p_id;
    update public.partner2_webhooks w set failures = 0 where w.org_id = d.org_id;
    return;
  end if;
  if d.attempts < 8 and coalesce(p_code, 0) <> 410 then
    update public.partner2_deliveries x set status = 'pending', last_code = greatest(0, least(coalesce(p_code, 0), 999)), last_error = left(p_error, 200),
      next_at = now() + least(interval '1 minute' * power(4, d.attempts - 1), interval '12 hours') where x.id = p_id;
    return;
  end if;
  update public.partner2_deliveries x set status = 'failed', last_code = greatest(0, least(coalesce(p_code, 0), 999)), last_error = left(p_error, 200)
    where x.id = p_id;
  update public.partner2_webhooks w set failures = w.failures + 1 where w.org_id = d.org_id returning w.failures into n;
  if n >= 10 then
    update public.partner2_webhooks w set active = false, disabled_reason = 'too_many_failures' where w.org_id = d.org_id and w.active;
    if found then perform public.partner_log(d.org_id, 'p2_webhook_disabled', jsonb_build_object('reason', 'too_many_failures')); end if;
  end if;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Admin functions (admins only, every action with a reason in admin_audit)
-- ---------------------------------------------------------------------------------------------------
-- Logos waiting (with the image), every breeder organisation with its licence check, and webhook health per organisation.
create or replace function public.admin_partners2_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return jsonb_build_object(
    'logos', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'org_id', o.id, 'org', o.name, 'type', o.type, 'verification', o.verification,
                       'website', o.website, 'width', l.width, 'height', l.height, 'bytes', octet_length(l.png), 'created_at', l.created_at,
                       'data', 'data:image/png;base64,' || translate(encode(l.png, 'base64'), E'\n', '')) order by l.created_at), '[]'::jsonb)
              from public.partner2_logos l join public.partner_orgs o on o.id = l.org_id where l.status = 'pending'),
    'breeders', (select coalesce(jsonb_agg(jsonb_build_object('org_id', o.id, 'org', o.name, 'area', o.area, 'reg_number', o.reg_number,
                         'website', o.website, 'verification', o.verification, 'licence_checked_at', s.licence_checked_at, 'licence_note', s.licence_note)
                         order by s.licence_checked_at nulls first, o.name), '[]'::jsonb)
                 from public.partner_orgs o left join public.partner2_settings s on s.org_id = o.id where o.type = 'breeder'),
    'webhooks', (select coalesce(jsonb_agg(jsonb_build_object('org_id', o.id, 'org', o.name, 'host', substring(w.url from '^https://([^/]+)'),
                         'active', w.active, 'failures', w.failures, 'disabled_reason', w.disabled_reason,
                         'pending', (select count(*) from public.partner2_deliveries d where d.org_id = o.id and d.status in ('pending', 'sending')),
                         'failed_7d', (select count(*) from public.partner2_deliveries d where d.org_id = o.id and d.status = 'failed' and d.created_at > now() - interval '7 days'))
                         order by w.active, w.failures desc, o.name), '[]'::jsonb)
                 from public.partner2_webhooks w join public.partner_orgs o on o.id = w.org_id));
end;
$$;

-- Approve or reject a logo waiting. Approving replaces the organisation's approved logo. A rejection needs a note for
-- the organisation. Errors: not_admin, reason_required, note_required, invalid_input, not_found.
create or replace function public.admin_partners2_logo(p_logo uuid, p_decision text, p_reason text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.partner2_logos%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if p_decision is null or p_decision not in ('approve', 'reject') then raise exception 'invalid_input'; end if;
  if p_decision = 'reject' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'note_required'; end if;
  select * into l from public.partner2_logos x where x.id = p_logo and x.status = 'pending' for update;
  if not found then raise exception 'not_found'; end if;
  if p_decision = 'approve' then
    update public.partner2_logos x set status = 'replaced' where x.org_id = l.org_id and x.status = 'approved';
  end if;
  update public.partner2_logos x set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
    note = case when p_decision = 'reject' then left(btrim(p_note), 300) end, decided_at = now(), decided_by = auth.uid()
    where x.id = p_logo;
  perform public.partner_log(l.org_id, case when p_decision = 'approve' then 'p2_logo_approved' else 'p2_logo_rejected' end);
  perform public.admin_log('partner_logo_' || p_decision || 'd', 'partner_org', l.org_id::text, p_reason, jsonb_build_object('logo', p_logo));
end;
$$;

-- Record (or clear) the check of a breeder's licence. Until it is recorded, no partners2 feature works for that breeder.
create or replace function public.admin_partners2_licence(p_org uuid, p_checked boolean, p_reason text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  if not exists (select 1 from public.partner_orgs o where o.id = p_org and o.type = 'breeder') then raise exception 'not_found'; end if;
  if p_checked is null then raise exception 'invalid_input'; end if;
  insert into public.partner2_settings (org_id, licence_checked_at, licence_note)
    values (p_org, case when p_checked then now() end, left(nullif(btrim(coalesce(p_note, '')), ''), 200))
    on conflict (org_id) do update set licence_checked_at = excluded.licence_checked_at, licence_note = excluded.licence_note;
  if not p_checked then
    update public.partner2_settings s set brand_certificates = false where s.org_id = p_org;
    update public.partner2_webhooks w set active = false, disabled_reason = 'by_admin' where w.org_id = p_org;
  end if;
  perform public.partner_log(p_org, case when p_checked then 'p2_licence_checked' else 'p2_licence_cleared' end);
  perform public.admin_log(case when p_checked then 'partner_licence_checked' else 'partner_licence_cleared' end, 'partner_org', p_org::text, p_reason,
                           jsonb_build_object('note', p_note));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Emails: the bulk invite (a service email; wrapping 0006, 0010, 0024, 0028 and whatever came after)
-- ---------------------------------------------------------------------------------------------------
alter function public.email_category(text) rename to email_category_before_partners2;
create or replace function public.email_category(tpl text)
returns text language sql immutable set search_path = '' as $$
  select case tpl when 'partner_bulk_invite' then 'service' else public.email_category_before_partners2(tpl) end
$$;
alter table public.scheduled_sends drop constraint if exists scheduled_sends_template_check;
alter table public.scheduled_sends add constraint scheduled_sends_template_check check (public.email_category(template) is not null);

-- The Worker's claim, with the address for a bulk invite read at the moment of sending: only while the invite is
-- neither cancelled nor accepted and the organisation is verified (and passes the breeder rule). vars: { org } only.
alter function public.email_claim_due(integer) rename to email_claim_due_before_partners2;
create or replace function public.email_claim_due(p_limit integer default 25)
returns table (id uuid, template text, category text, locale text, attempts smallint, email text, email_hash text,
               pref_id uuid, reminders boolean, marketing boolean, suppressed boolean, passed boolean, confirmed boolean,
               first_name text, vars jsonb, ref text, confirm_token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  addr text;
  oname text;
begin
  for r in select * from public.email_claim_due_before_partners2(p_limit) loop
    id := r.id; template := r.template; category := r.category; locale := r.locale; attempts := r.attempts;
    email := r.email; email_hash := r.email_hash; pref_id := r.pref_id; reminders := r.reminders; marketing := r.marketing;
    suppressed := r.suppressed; passed := r.passed; confirmed := r.confirmed; first_name := r.first_name; vars := r.vars;
    ref := r.ref; confirm_token := r.confirm_token;
    if r.template = 'partner_bulk_invite' then
      addr := null; oname := null;
      select i.email, o.name into addr, oname from public.partner_invites i join public.partner_orgs o on o.id = i.org_id
        where i.code = r.ref and i.revoked_at is null and i.accepted_at is null and i.email_consent_at is not null
          and i.expires_at > now() and o.verification = 'verified' and public.partner2_licence_ok(o.id);
      email := addr; email_hash := public.email_hash(addr); first_name := null; vars := jsonb_strip_nulls(jsonb_build_object('org', oname));
      if addr is null then ref := null; pref_id := null; suppressed := false;
      else
        pref_id := public.email_prefs_id(addr, null);
        suppressed := exists (select 1 from public.email_suppression x where x.email_hash = public.email_hash(addr));
      end if;
    end if;
    return next;
  end loop;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Retention (run by the optional nightly job below, never by the app)
-- ---------------------------------------------------------------------------------------------------
-- Delivery log entries after 30 days; logos rejected, replaced or withdrawn after 90 days.
create or replace function public.purge_partners2()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  m integer;
begin
  delete from public.partner2_deliveries d where d.created_at < now() - interval '30 days' and d.status in ('delivered', 'failed', 'cancelled');
  get diagnostics n = row_count;
  delete from public.partner2_logos l where l.status in ('rejected', 'replaced', 'withdrawn') and coalesce(l.decided_at, l.created_at) < now() - interval '90 days';
  get diagnostics m = row_count;
  return n + m;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download my data (0021): what partners2 holds about the person
-- ---------------------------------------------------------------------------------------------------
create or replace function public.partners2_export_for(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('org', o.name, 'member_id', pm.ref, 'share_name', pm.share_name, 'name_shared', pm.display_name,
           'name_since', pm.name_since, 'certificate_shows_org', pm.cert_brand, 'certificate_since', pm.cert_brand_since,
           'milestones', (select coalesce(jsonb_object_agg(x.milestone, x.at), '{}'::jsonb) from public.partner2_milestones x where x.membership_id = cm.id))
         order by cm.joined_at), '[]'::jsonb)
  from public.cohort_memberships cm join public.partner_orgs o on o.id = cm.org_id
  left join public.partner2_members pm on pm.membership_id = cm.id
  where cm.user_id = p_uid;
$$;

alter function public.user_data_export(uuid) rename to user_data_export_before_partners2;
revoke execute on function public.user_data_export_before_partners2(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_partners2(p_uid) || jsonb_build_object('partner_sharing_choices', public.partners2_export_for(p_uid));
end;
$$;
-- Deleting an account: cohort_memberships go with it (0004, on delete cascade), and with them every partner2_members
-- and partner2_milestones row; a person who was sharing produces one "sharing stopped" event (opaque id only).


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.partner2_settings      enable row level security;
alter table public.partner2_logos         enable row level security;
alter table public.partner2_members       enable row level security;
alter table public.partner2_milestones    enable row level security;
alter table public.partner2_packs         enable row level security;
alter table public.partner2_batches       enable row level security;
alter table public.partner2_batch_invites enable row level security;
alter table public.partner2_invite_packs  enable row level security;
alter table public.partner2_webhooks      enable row level security;
alter table public.partner2_deliveries    enable row level security;
-- No policies: nobody reads or writes these tables through the API. The functions above are the only way in.
revoke all on public.partner2_settings, public.partner2_logos, public.partner2_members, public.partner2_milestones, public.partner2_packs,
  public.partner2_batches, public.partner2_batch_invites, public.partner2_invite_packs, public.partner2_webhooks, public.partner2_deliveries
  from public, anon, authenticated;

revoke execute on function public.partner2_version(), public.partner2_pack_fields(), public.partner2_pack_ok(jsonb), public.partner2_url_ok(text),
  public.partner2_name_ok(text), public.partner2_code_hash(text), public.partner2_small(bigint), public.partner2_licence_ok(uuid),
  public.partner2_require(uuid, boolean, boolean), public.partner2_logo_data(uuid), public.partner2_queue(uuid, text, text),
  public.partner2_cohort_after_insert(), public.partner2_cohort_after_update(), public.partner2_cohort_before_delete(),
  public.partner_invite_info(text), public.partner_invite_info_before_partners2(text),
  public.accept_partner_invite(text), public.accept_partner_invite_before_partners2(text),
  public.partners2_overview(uuid), public.partners2_cohort(uuid), public.partners2_export(uuid), public.partners2_set_branding(uuid, boolean),
  public.partners2_upload_logo(uuid, text), public.partners2_withdraw_logo(uuid), public.partners2_save_pack(uuid, uuid, text, jsonb, boolean),
  public.partners2_delete_pack(uuid, uuid), public.partner2_allowance(uuid), public.partners2_create_codes(uuid, integer, text, uuid),
  public.partners2_email_invites(uuid, jsonb, boolean, text, uuid, text), public.partners2_cancel_batch(uuid, uuid),
  public.partners2_set_webhook(uuid, text, text[]), public.partners2_rotate_secret(uuid), public.partners2_webhook_active(uuid, boolean),
  public.partners2_delete_webhook(uuid), public.partners2_test_webhook(uuid), public.partners2_deliveries(uuid),
  public.partners2_my(), public.partners2_share_name(uuid, boolean, text, text, text), public.partners2_cert_brand(uuid, boolean, text, text),
  public.partners2_certificate_brand(text), public.partner2_webhook_claim(integer), public.partner2_webhook_mark(uuid, integer, text),
  public.admin_partners2_overview(), public.admin_partners2_logo(uuid, text, text, text), public.admin_partners2_licence(uuid, boolean, text, text),
  public.email_category(text), public.email_category_before_partners2(text), public.email_claim_due(integer), public.email_claim_due_before_partners2(integer),
  public.purge_partners2(), public.partners2_export_for(uuid), public.user_data_export(uuid)
  from public, anon, authenticated;

-- Used inside table checks and defaults, so whoever writes a row needs them (as 0004's partner_colour_ok).
grant execute on function public.partner2_version(), public.partner2_pack_ok(jsonb), public.partner2_pack_fields(), public.partner2_url_ok(text),
  public.partner2_name_ok(text) to authenticated;
grant execute on function public.email_category(text) to anon, authenticated;   -- used by a table check, as before
grant execute on function public.email_category_before_partners2(text) to authenticated;
-- The invite link (as in 0004: the public key may look an invite up; joining needs an account).
grant execute on function public.partner_invite_info(text)   to anon, authenticated;
grant execute on function public.accept_partner_invite(text) to authenticated;
-- Partner staff (each checks membership, ownership, verification and the breeder rule itself).
grant execute on function public.partners2_overview(uuid), public.partners2_cohort(uuid), public.partners2_export(uuid),
  public.partners2_set_branding(uuid, boolean), public.partners2_upload_logo(uuid, text), public.partners2_withdraw_logo(uuid),
  public.partners2_save_pack(uuid, uuid, text, jsonb, boolean), public.partners2_delete_pack(uuid, uuid),
  public.partners2_create_codes(uuid, integer, text, uuid), public.partners2_email_invites(uuid, jsonb, boolean, text, uuid, text),
  public.partners2_cancel_batch(uuid, uuid), public.partners2_set_webhook(uuid, text, text[]), public.partners2_rotate_secret(uuid),
  public.partners2_webhook_active(uuid, boolean), public.partners2_delete_webhook(uuid), public.partners2_test_webhook(uuid),
  public.partners2_deliveries(uuid)
  to authenticated;
-- People in a group.
grant execute on function public.partners2_my(), public.partners2_share_name(uuid, boolean, text, text, text),
  public.partners2_cert_brand(uuid, boolean, text, text) to authenticated;
-- The public certificate check page.
grant execute on function public.partners2_certificate_brand(text) to anon, authenticated;
-- Admins (each admin_* function checks admin_users itself).
grant execute on function public.admin_partners2_overview(), public.admin_partners2_logo(uuid, text, text, text),
  public.admin_partners2_licence(uuid, boolean, text, text) to authenticated;
-- The webhook sender and the email Worker (service role).
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.partner2_webhook_claim(integer), public.partner2_webhook_mark(uuid, integer, text),
      public.email_claim_due(integer), public.email_category(text), public.email_category_before_partners2(text) to service_role;
  end if;
end $$;
-- The trigger functions, the helpers, the old functions, the export pieces and the purge: nobody through the API.


-- ---------------------------------------------------------------------------------------------------
-- Optional: nightly retention job (needs pg_cron). Left commented out, like 0004's.
-- ---------------------------------------------------------------------------------------------------
-- select cron.schedule('trialrun-partners2', '57 3 * * *', $$ select public.purge_partners2(); $$);
-- To stop it later: select cron.unschedule('trialrun-partners2');
