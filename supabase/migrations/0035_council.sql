-- Trial Run: council and examiner portal (the councilPortal flag; docs/council-portal.md). Run after 0001 to 0034.
--
-- Nothing here is used until accounts are switched on AND the councilPortal flag is on (the portal also needs
-- partnerPortal). It builds on 0004_partners.sql (organisations, staff, the audit log), 0005 (admins), 0017 (server
-- marking: the certificate's scores), 0021 (download my data) and 0034 (approved logos, partner2_logo_data). With nobody
-- using it, every existing function behaves exactly as before.
--
-- What this adds
--   partner_orgs.type      a new type, 'examiner' (a registered examiner organisation for a statutory knowledge test).
--                          Examiner organisations are created by admins only; no owner can change a type to or from it.
--   council_orgs           organisations an admin opened in the council portal: kind 'council' or 'examiner'. From then on
--                          the organisation is aggregate-only: it can never make 0004 per-person invites (and so never
--                          sees anyone's own progress), and its type cannot change.
--   council_codes          a council's branded invite links (#council=CODE in the app), with a label for the council
--   council_links          a person who chose to link their progress to a council: when they linked and when they first
--                          finished the 10 stops, passed the test and got a certificate. Never readable by the council:
--                          only council_dashboard() and council_export() read it, as counts by month with every count
--                          under 5 (zero too) returned as null ("fewer than 5"). Stopping deletes the row at once.
--   council_consents       every link, unlink, hand-off and withdrawal, with the exact wording, the version and (hand-offs)
--                          the fields chosen. Append-only. The person reads their own; nobody else through the API.
--   examiner_listings      which examiner organisations an admin lists for which place (empty by default)
--   examiner_handoffs      a learner's consented hand-off to one examiner organisation: only the fields they ticked
--                          (first name, email, course completion date, practice scores), taken from their own
--                          certificate and account, never typed in. The examiner sees only hand-offs addressed to it,
--                          marks them booked, attended or withdrawn, and they expire and are deleted after
--                          council_handoff_retention() (a PLACEHOLDER, legal review P126). The learner can withdraw at
--                          any time, which deletes the shared copy.
--
-- Places with an examiner hand-off: council_examiner_places(), the places whose rules in content/*/places.json mention an
-- official knowledge test (Lower Saxony, Bremen, North Rhine-Westphalia for some dogs, Berlin's voluntary test). Must
-- match content/en/examiners.json (tests/council.js checks). No legal fact is added here; see docs/council-portal.md.
--
-- Rate limits: 3 councils linked per person; 3 hand-offs at a time per person (one per examiner); 20 council invite
-- links a day per organisation.


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------

-- The version of the council consent wording (link my progress, hand off to an examiner). Bump it here and in
-- www/js/app/features/council/index.js (COUNCIL_VERSION) when that wording in strings-council.json changes.
create or replace function public.council_version()
returns text language sql immutable set search_path = '' as $$ select '2026-12-c1'::text $$;

-- The places (content/*/places.json ids) where the course offers an examiner hand-off.
create or replace function public.council_examiner_places()
returns text[] language sql immutable set search_path = '' as $$ select array['de-ni', 'de-hb', 'de-nw', 'de-be']::text[] $$;

-- The fields a learner can choose to share with an examiner.
create or replace function public.council_handoff_fields()
returns text[] language sql immutable set search_path = '' as $$ select array['first_name', 'email', 'completed_on', 'scores']::text[] $$;

-- PLACEHOLDER: how long a hand-off is kept before it expires and is deleted. 90 days is an assumption for the pilot, not a
-- decision; the owner sets the real period after the legal review (P126 in docs/legal-review-list.md).
create or replace function public.council_handoff_retention()
returns interval language sql immutable set search_path = '' as $$ select interval '90 days' $$;

-- Small numbers: every count under 5 (zero too) becomes null, shown as "fewer than 5".
create or replace function public.council_small(n bigint)
returns integer language sql immutable set search_path = '' as $$ select case when coalesce(n, 0) < 5 then null else n::integer end $$;


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
alter table public.partner_orgs drop constraint partner_orgs_type_check;
alter table public.partner_orgs add constraint partner_orgs_type_check check (type in ('rescue', 'breeder', 'club', 'council', 'examiner'));

create table public.council_orgs (
  org_id     uuid primary key references public.partner_orgs (id) on delete cascade,
  kind       text not null check (kind in ('council', 'examiner')),
  enabled_at timestamptz not null default now()
);

create table public.council_codes (
  code       text primary key default public.random_code(10),
  org_id     uuid not null references public.council_orgs (org_id) on delete cascade,
  label      text not null check (char_length(btrim(label)) between 1 and 40 and not public.has_contact_details(label)),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '365 days',
  revoked_at timestamptz
);
create index council_codes_org_idx on public.council_codes (org_id, created_at desc);

create table public.council_links (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.council_orgs (org_id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade,
  code           text references public.council_codes (code) on delete set null,
  linked_at      timestamptz not null default now(),
  finished_at    timestamptz,   -- first time all 10 road stops were done, while linked
  passed_at      timestamptz,   -- first time all three test parts were passed, while linked
  certificate_at timestamptz,   -- first time a valid certificate of their own was seen, while linked
  unique (org_id, user_id)
);
create index council_links_user_idx on public.council_links (user_id);
create index council_links_code_idx on public.council_links (code);

create table public.council_consents (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  org_id          uuid references public.partner_orgs (id) on delete set null,
  org_name        text not null check (char_length(org_name) between 1 and 80),   -- as it was when they chose
  scope           text not null check (scope in ('link', 'handoff')),
  granted         boolean not null,
  fields          text[] check (fields <@ array['first_name', 'email', 'completed_on', 'scores']::text[]),
  wording         text not null check (char_length(wording) between 1 and 2000),   -- the exact words shown
  wording_version text not null check (char_length(wording_version) between 1 and 20),
  created_at      timestamptz not null default now()
);
create index council_consents_user_idx on public.council_consents (user_id, created_at desc);

create table public.examiner_listings (
  org_id    uuid not null references public.council_orgs (org_id) on delete cascade,
  place     text not null check (place in ('de-ni', 'de-hb', 'de-nw', 'de-be')),
  listed_at timestamptz not null default now(),
  primary key (org_id, place)
);

create table public.examiner_handoffs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  org_id       uuid not null references public.council_orgs (org_id) on delete cascade,
  place        text not null check (place in ('de-ni', 'de-hb', 'de-nw', 'de-be')),
  fields       text[] not null check (cardinality(fields) between 1 and 4 and fields <@ array['first_name', 'email', 'completed_on', 'scores']::text[]),
  first_name   text check (char_length(first_name) between 1 and 40),
  email        text check (char_length(email) <= 254),
  completed_on date,
  scores       jsonb check (scores is null or (jsonb_typeof(scores) = 'object' and octet_length(scores::text) <= 300)),
  status       text not null default 'sent' check (status in ('sent', 'booked', 'attended', 'withdrawn')),
  status_at    timestamptz,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  unique (user_id, org_id),
  -- Only what was chosen is ever stored.
  check ((first_name is not null) = ('first_name' = any (fields))),
  check ((email is not null) = ('email' = any (fields))),
  check ((completed_on is not null) = ('completed_on' = any (fields))),
  check ((scores is not null) = ('scores' = any (fields)))
);
create index examiner_handoffs_org_idx on public.examiner_handoffs (org_id, created_at desc);
create index examiner_handoffs_expiry_idx on public.examiner_handoffs (expires_at);


-- ---------------------------------------------------------------------------------------------------
-- Rules that hold however a row is changed
-- ---------------------------------------------------------------------------------------------------

-- An organisation in the council portal never makes per-person invites (0004 or 0034 bulk), so it can never see anyone's
-- own progress.
create or replace function public.council_invites_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.council_orgs c where c.org_id = new.org_id) then raise exception 'council_aggregate_only'; end if;
  return new;
end;
$$;
create trigger council_invites_before_insert before insert on public.partner_invites
  for each row execute function public.council_invites_before_insert();

-- No owner changes a type to or from 'examiner', or the type of an organisation in the council portal.
create or replace function public.council_orgs_type_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.type is distinct from old.type
     and (old.type = 'examiner' or new.type = 'examiner' or exists (select 1 from public.council_orgs c where c.org_id = old.id)) then
    raise exception 'not_allowed';
  end if;
  return new;
end;
$$;
create trigger council_orgs_type_guard before update of type on public.partner_orgs
  for each row execute function public.council_orgs_type_guard();


-- ---------------------------------------------------------------------------------------------------
-- Checks used by the functions below
-- ---------------------------------------------------------------------------------------------------

-- The caller is staff of an organisation of this kind in the council portal. p_live: also verified. Errors:
-- not_signed_in, not_partner_member, council_not_enabled, org_rejected, org_pending.
create or replace function public.council_require(p_org uuid, p_kind text, p_live boolean default true)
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
  if not exists (select 1 from public.council_orgs c where c.org_id = p_org and c.kind = p_kind) then raise exception 'council_not_enabled'; end if;
  select * into o from public.partner_orgs x where x.id = p_org;
  if o.verification = 'rejected' then raise exception 'org_rejected'; end if;
  if p_live and o.verification <> 'verified' then raise exception 'org_pending'; end if;
  return o;
end;
$$;

-- The caller's newest valid certificate (the course passed), or null.
create or replace function public.council_my_certificate()
returns public.certificates
language sql
stable
security definer
set search_path = ''
as $$
  select c.* from public.certificates c where c.user_id = (select auth.uid()) and not c.revoked order by c.issued_at desc limit 1;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The council link, for anyone (the public key): what an invite link shows before signing in
-- ---------------------------------------------------------------------------------------------------
-- The council's name, area, colour and approved logo. Never anything about who used the link. reason is null when the
-- link works, otherwise invite_invalid, invite_expired or invite_revoked.
create or replace function public.council_code_info(p_code text)
returns table (valid boolean, reason text, org_name text, area text, colour text, logo text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  k public.council_codes%rowtype;
  o public.partner_orgs%rowtype;
begin
  select * into k from public.council_codes x where x.code = public.normalise_code(p_code);
  if not found then return query select false, 'invite_invalid'::text, null::text, null::text, null::text, null::text; return; end if;
  select * into o from public.partner_orgs x where x.id = k.org_id;
  if o.verification <> 'verified' or not exists (select 1 from public.council_orgs c where c.org_id = o.id and c.kind = 'council') then
    return query select false, 'invite_invalid'::text, null::text, null::text, null::text, null::text; return;
  end if;
  if k.revoked_at is not null then return query select false, 'invite_revoked'::text, null::text, null::text, null::text, null::text; return; end if;
  if k.expires_at < now() then return query select false, 'invite_expired'::text, null::text, null::text, null::text, null::text; return; end if;
  return query select true, null::text, o.name, o.area, o.colour, public.partner2_logo_data(o.id);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Functions for people: linking to a council
-- ---------------------------------------------------------------------------------------------------

-- Link the caller's progress to the council behind a code, recording the exact wording shown. Linking again does
-- nothing new. Errors: not_signed_in, consent_required, invite_invalid, invite_expired, invite_revoked,
-- too_many_councils.
create or replace function public.council_link(p_code text, p_wording text, p_version text)
returns table (org_id uuid, org_name text, area text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid();
  k public.council_codes%rowtype;
  o public.partner_orgs%rowtype;
  cert public.certificates%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if char_length(btrim(coalesce(p_wording, ''))) = 0 or char_length(p_wording) > 2000 or p_version is distinct from public.council_version() then
    raise exception 'consent_required';
  end if;
  select * into k from public.council_codes x where x.code = public.normalise_code(p_code);
  if not found then raise exception 'invite_invalid'; end if;
  select * into o from public.partner_orgs x where x.id = k.org_id;
  if o.verification <> 'verified' or not exists (select 1 from public.council_orgs c where c.org_id = o.id and c.kind = 'council') then
    raise exception 'invite_invalid';
  end if;
  if not exists (select 1 from public.council_links l where l.org_id = o.id and l.user_id = uid) then
    if k.revoked_at is not null then raise exception 'invite_revoked'; end if;
    if k.expires_at < now() then raise exception 'invite_expired'; end if;
    if (select count(*) from public.council_links l where l.user_id = uid) >= 3 then raise exception 'too_many_councils'; end if;
    cert := public.council_my_certificate();
    insert into public.council_links (org_id, user_id, code, certificate_at) values (o.id, uid, k.code, case when cert.code is not null then now() end);
    insert into public.council_consents (user_id, org_id, org_name, scope, granted, wording, wording_version)
      values (uid, o.id, left(o.name, 80), 'link', true, p_wording, p_version);
    perform public.partner_log(o.id, 'council_linked', '{}'::jsonb, false);
  end if;
  return query select o.id, o.name, o.area;
end;
$$;

-- Stop linking: the link is deleted at once (it no longer counts anywhere). Recorded with the wording shown.
create or replace function public.council_unlink(p_org uuid, p_wording text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.council_links l where l.org_id = p_org and l.user_id = uid) then return; end if;
  insert into public.council_consents (user_id, org_id, org_name, scope, granted, wording, wording_version)
    select uid, o.id, left(o.name, 80), 'link', false, coalesce(nullif(left(btrim(coalesce(p_wording, '')), 2000), ''), 'Stopped linking'), public.council_version()
    from public.partner_orgs o where o.id = p_org;
  delete from public.council_links l where l.org_id = p_org and l.user_id = uid;
  perform public.partner_log(p_org, 'council_unlinked', '{}'::jsonb, false);
end;
$$;

-- The councils the caller links to.
create or replace function public.council_my_links()
returns table (org_id uuid, org_name text, area text, linked_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name, o.area, l.linked_at from public.council_links l join public.partner_orgs o on o.id = l.org_id
  where l.user_id = (select auth.uid()) order by l.linked_at;
$$;

-- Progress, for every council the caller links to: the first time all 10 stops were done and all three test parts were
-- passed (as the app reports), and the first time a valid certificate of their own exists (checked here). Errors:
-- invalid_input.
create or replace function public.council_progress(p_stops integer, p_parts text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  has_cert boolean;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_stops is null or p_stops not between 0 and 10 or not (coalesce(p_parts, array[]::text[]) <@ array['theory', 'hazards', 'reading']::text[]) then
    raise exception 'invalid_input';
  end if;
  has_cert := exists (select 1 from public.certificates c where c.user_id = uid and not c.revoked);
  update public.council_links l set
      finished_at = coalesce(l.finished_at, case when p_stops >= 10 then now() end),
      passed_at = coalesce(l.passed_at, case when coalesce(p_parts, array[]::text[]) @> array['theory', 'hazards', 'reading']::text[] then now() end),
      certificate_at = coalesce(l.certificate_at, case when has_cert then now() end)
    where l.user_id = uid;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Functions for people: the examiner hand-off
-- ---------------------------------------------------------------------------------------------------

-- The examiner organisations listed for a place (verified, in the council portal). Empty until an admin lists one.
create or replace function public.examiner_list(p_place text)
returns table (org_id uuid, name text, area text, website text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  return query
    select o.id, o.name, o.area, o.website from public.examiner_listings x
    join public.council_orgs c on c.org_id = x.org_id and c.kind = 'examiner'
    join public.partner_orgs o on o.id = x.org_id and o.verification = 'verified'
    where x.place = p_place
    order by o.name;
end;
$$;

-- Exactly what each field would share, from the caller's own certificate and account (nothing is typed in), and how many
-- days a hand-off is kept (for the consent wording's deletion date). Errors: not_signed_in, certificate_needed.
create or replace function public.handoff_preview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cert public.certificates%rowtype;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  cert := public.council_my_certificate();
  if cert.code is null then raise exception 'certificate_needed'; end if;
  return jsonb_build_object(
    'first_name', cert.first_name,
    'email', (select u.email from auth.users u where u.id = auth.uid()),
    'completed_on', (cert.issued_at at time zone 'Europe/London')::date,
    'scores', public.council_scores(cert.parts),
    'retention_days', extract(day from public.council_handoff_retention())::int);
end;
$$;

-- The practice scores kept on a certificate (0001 and 0017: theory mc of mc_total, hazards found, reading), as numbers only.
create or replace function public.council_scores(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'theory', case when jsonb_typeof(p -> 'mc') = 'number' then (p ->> 'mc')::numeric end,
    'theory_total', case when jsonb_typeof(p -> 'mc_total') = 'number' then (p ->> 'mc_total')::numeric end,
    'hazards', case when jsonb_typeof(p -> 'hz') = 'number' then (p ->> 'hz')::numeric end,
    'reading', case when jsonb_typeof(p -> 'rd') = 'number' then (p ->> 'rd')::numeric end));
$$;

-- Hand off to one examiner organisation: only the fields chosen, recorded with the wording shown. Errors: not_signed_in,
-- consent_required, invalid_input, examiner_not_listed, certificate_needed, no_email, already_sent, too_many_handoffs.
create or replace function public.handoff_create(p_org uuid, p_place text, p_fields text[], p_wording text, p_version text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cert public.certificates%rowtype;
  f text[];
  em text;
  hid uuid;
  oname text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if char_length(btrim(coalesce(p_wording, ''))) = 0 or char_length(p_wording) > 2000 or p_version is distinct from public.council_version() then
    raise exception 'consent_required';
  end if;
  select coalesce(array_agg(distinct x order by x), array[]::text[]) into f from unnest(coalesce(p_fields, array[]::text[])) x;
  if cardinality(f) = 0 or not (f <@ public.council_handoff_fields()) or cardinality(f) <> cardinality(p_fields) then raise exception 'invalid_input'; end if;
  if p_place is null or not (p_place = any (public.council_examiner_places())) then raise exception 'invalid_input'; end if;
  select o.name into oname from public.examiner_listings x
    join public.council_orgs c on c.org_id = x.org_id and c.kind = 'examiner'
    join public.partner_orgs o on o.id = x.org_id and o.verification = 'verified'
    where x.org_id = p_org and x.place = p_place;
  if oname is null then raise exception 'examiner_not_listed'; end if;
  cert := public.council_my_certificate();
  if cert.code is null then raise exception 'certificate_needed'; end if;
  if 'email' = any (f) then
    select u.email into em from auth.users u where u.id = uid;
    if em is null then raise exception 'no_email'; end if;
  end if;
  delete from public.examiner_handoffs h where h.user_id = uid and h.org_id = p_org and h.expires_at <= now();   -- expired, waiting for the purge
  if exists (select 1 from public.examiner_handoffs h where h.user_id = uid and h.org_id = p_org) then raise exception 'already_sent'; end if;
  if (select count(*) from public.examiner_handoffs h where h.user_id = uid and h.expires_at > now()) >= 3 then raise exception 'too_many_handoffs'; end if;
  insert into public.examiner_handoffs (user_id, org_id, place, fields, first_name, email, completed_on, scores, expires_at)
    values (uid, p_org, p_place, f,
            case when 'first_name' = any (f) then cert.first_name end,
            em,
            case when 'completed_on' = any (f) then (cert.issued_at at time zone 'Europe/London')::date end,
            case when 'scores' = any (f) then public.council_scores(cert.parts) end,
            now() + public.council_handoff_retention())
    returning id into hid;
  insert into public.council_consents (user_id, org_id, org_name, scope, granted, fields, wording, wording_version)
    values (uid, p_org, left(oname, 80), 'handoff', true, f, p_wording, p_version);
  perform public.partner_log(p_org, 'handoff_received', jsonb_build_object('place', p_place, 'fields', to_jsonb(f)));
  return hid;
end;
$$;

-- The caller's hand-offs (expired ones are deleted by the retention job; until then they show as expired).
create or replace function public.handoff_mine()
returns table (id uuid, org_id uuid, org_name text, place text, fields text[], status text, created_at timestamptz, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select h.id, h.org_id, o.name, h.place, h.fields, h.status, h.created_at, h.expires_at
  from public.examiner_handoffs h join public.partner_orgs o on o.id = h.org_id
  where h.user_id = (select auth.uid()) order by h.created_at desc;
$$;

-- Withdraw a hand-off at any time: the examiner's copy is deleted at once. Recorded with the wording shown.
create or replace function public.handoff_withdraw(p_id uuid, p_wording text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h public.examiner_handoffs%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into h from public.examiner_handoffs x where x.id = p_id and x.user_id = uid;
  if not found then return; end if;
  insert into public.council_consents (user_id, org_id, org_name, scope, granted, fields, wording, wording_version)
    select uid, o.id, left(o.name, 80), 'handoff', false, h.fields,
           coalesce(nullif(left(btrim(coalesce(p_wording, '')), 2000), ''), 'Withdrew the hand-off'), public.council_version()
    from public.partner_orgs o where o.id = h.org_id;
  delete from public.examiner_handoffs x where x.id = h.id;
  perform public.partner_log(h.org_id, 'handoff_withdrawn', '{}'::jsonb);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Functions for council staff (aggregates only)
-- ---------------------------------------------------------------------------------------------------

-- What the portal needs to choose the council or examiner tabs and their state.
create or replace function public.council_overview(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  o public.partner_orgs%rowtype;
  c public.council_orgs%rowtype;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.is_partner_member(p_org) then raise exception 'not_partner_member'; end if;
  select * into o from public.partner_orgs x where x.id = p_org;
  select * into c from public.council_orgs x where x.org_id = p_org;
  return jsonb_build_object('version', public.council_version(), 'kind', c.kind, 'enabled', c.org_id is not null,
    'live', c.org_id is not null and o.verification = 'verified', 'verification', o.verification,
    'places', (select coalesce(jsonb_agg(x.place order by x.place), '[]'::jsonb) from public.examiner_listings x where x.org_id = p_org),
    'retention_days', extract(day from public.council_handoff_retention())::integer);
end;
$$;

-- The area dashboard: counts of people who chose to link to this council, in total and by month (the last 12 calendar
-- months, UK time, oldest first): linked (started), finished the 10 stops, passed the test, certificates. Every count under
-- 5, zero too, is null ("fewer than 5"). Never a name, an email address or a row about one person.
create or replace function public.council_dashboard(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  first_month date := (date_trunc('month', now() at time zone 'Europe/London') - interval '11 months')::date;
  months jsonb;
  m text := 'Europe/London';
begin
  perform public.council_require(p_org, 'council', true);
  select jsonb_agg(jsonb_build_object('month', to_char(g.d, 'YYYY-MM'),
           'started', public.council_small((select count(*) from public.council_links l where l.org_id = p_org and date_trunc('month', l.linked_at at time zone m)::date = g.d)),
           'finished', public.council_small((select count(*) from public.council_links l where l.org_id = p_org and date_trunc('month', l.finished_at at time zone m)::date = g.d)),
           'passed', public.council_small((select count(*) from public.council_links l where l.org_id = p_org and date_trunc('month', l.passed_at at time zone m)::date = g.d)),
           'certificates', public.council_small((select count(*) from public.council_links l where l.org_id = p_org and date_trunc('month', l.certificate_at at time zone m)::date = g.d)))
         order by g.d)
    into months from (select generate_series(first_month::timestamp, (first_month + interval '11 months')::timestamp, interval '1 month')::date as d) g;
  return jsonb_build_object(
    'totals', jsonb_build_object(
      'started', public.council_small((select count(*) from public.council_links l where l.org_id = p_org)),
      'finished', public.council_small((select count(*) from public.council_links l where l.org_id = p_org and l.finished_at is not null)),
      'passed', public.council_small((select count(*) from public.council_links l where l.org_id = p_org and l.passed_at is not null)),
      'certificates', public.council_small((select count(*) from public.council_links l where l.org_id = p_org and l.certificate_at is not null))),
    'months', coalesce(months, '[]'::jsonb));
end;
$$;

-- The same counts as rows, for the CSV (aggregates only), recorded in the audit log. The last row is the total.
create or replace function public.council_export(p_org uuid)
returns table (period text, started integer, finished integer, passed integer, certificates integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  d jsonb;
begin
  d := public.council_dashboard(p_org);
  perform public.partner_log(p_org, 'council_csv_exported', '{}'::jsonb);
  return query
    select x ->> 'month', (x ->> 'started')::integer, (x ->> 'finished')::integer, (x ->> 'passed')::integer, (x ->> 'certificates')::integer
      from jsonb_array_elements(d -> 'months') x
    union all
    select 'total', (d #>> '{totals,started}')::integer, (d #>> '{totals,finished}')::integer, (d #>> '{totals,passed}')::integer, (d #>> '{totals,certificates}')::integer;
end;
$$;

-- A council-branded invite link. Errors as council_require, invalid_input, contact_details, too_many_codes.
create or replace function public.council_create_code(p_org uuid, p_label text)
returns table (code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  c text;
begin
  perform public.council_require(p_org, 'council', true);
  if char_length(btrim(coalesce(p_label, ''))) not between 1 and 40 then raise exception 'invalid_input'; end if;
  if public.has_contact_details(p_label) then raise exception 'contact_details'; end if;
  if (select count(*) from public.council_codes k where k.org_id = p_org and k.created_at > now() - interval '1 day') >= 20 then raise exception 'too_many_codes'; end if;
  insert into public.council_codes (org_id, label) values (p_org, btrim(p_label)) returning council_codes.code into c;
  perform public.partner_log(p_org, 'council_code_created', jsonb_build_object('code', c));
  return query select k.code, k.expires_at from public.council_codes k where k.code = c;
end;
$$;

-- The council's invite links, each with how many people linked through it ("fewer than 5" under 5).
create or replace function public.council_codes(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.council_require(p_org, 'council', false);
  return (select coalesce(jsonb_agg(jsonb_build_object('code', k.code, 'label', k.label, 'created_at', k.created_at, 'expires_at', k.expires_at,
            'revoked_at', k.revoked_at, 'linked', public.council_small((select count(*) from public.council_links l where l.code = k.code)))
          order by k.created_at desc), '[]'::jsonb)
    from public.council_codes k where k.org_id = p_org);
end;
$$;

-- Stop an invite link working. People who already linked stay linked.
create or replace function public.council_revoke_code(p_org uuid, p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.council_require(p_org, 'council', false);
  update public.council_codes k set revoked_at = coalesce(k.revoked_at, now()) where k.org_id = p_org and k.code = public.normalise_code(p_code);
  if not found then raise exception 'not_found'; end if;
  perform public.partner_log(p_org, 'council_code_revoked', jsonb_build_object('code', public.normalise_code(p_code)));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Functions for examiner staff
-- ---------------------------------------------------------------------------------------------------

-- The hand-offs addressed to this examiner organisation, until they expire: only the fields each person chose.
create or replace function public.examiner_handoffs(p_org uuid)
returns table (id uuid, place text, fields text[], first_name text, email text, completed_on date, scores jsonb, status text,
               status_at timestamptz, created_at timestamptz, expires_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform public.council_require(p_org, 'examiner', true);
  return query
    select h.id, h.place, h.fields, h.first_name, h.email, h.completed_on, h.scores, h.status, h.status_at, h.created_at, h.expires_at
    from public.examiner_handoffs h where h.org_id = p_org and h.expires_at > now()
    order by h.created_at desc;
end;
$$;

-- Mark a hand-off booked, attended or withdrawn (for example the person cancelled). Errors as council_require,
-- invalid_input, not_found.
create or replace function public.examiner_set_status(p_org uuid, p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.council_require(p_org, 'examiner', true);
  if p_status is null or p_status not in ('booked', 'attended', 'withdrawn') then raise exception 'invalid_input'; end if;
  update public.examiner_handoffs h set status = p_status, status_at = now() where h.id = p_id and h.org_id = p_org and h.expires_at > now();
  if not found then raise exception 'not_found'; end if;
  perform public.partner_log(p_org, 'handoff_status', jsonb_build_object('status', p_status));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Admin functions (admins only, every action with a reason in admin_audit)
-- ---------------------------------------------------------------------------------------------------

-- Every council and examiner organisation, the examiner list per place, and the audit log for them.
create or replace function public.admin_council_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return jsonb_build_object(
    'places', to_jsonb(public.council_examiner_places()),
    'retention_days', extract(day from public.council_handoff_retention())::integer,
    'orgs', (select coalesce(jsonb_agg(jsonb_build_object('org_id', o.id, 'name', o.name, 'type', o.type, 'area', o.area, 'website', o.website,
                     'reg_number', o.reg_number, 'verification', o.verification, 'verification_note', o.verification_note, 'created_at', o.created_at,
                     'enabled', c.org_id is not null, 'staff', (select count(*) from public.partner_members m where m.org_id = o.id),
                     'invites', (select count(*) from public.partner_invites i where i.org_id = o.id),
                     'places', (select coalesce(jsonb_agg(x.place order by x.place), '[]'::jsonb) from public.examiner_listings x where x.org_id = o.id),
                     'links', public.council_small((select count(*) from public.council_links l where l.org_id = o.id)),
                     'handoffs', public.council_small((select count(*) from public.examiner_handoffs h where h.org_id = o.id)))
                   order by o.type, o.name), '[]'::jsonb)
             from public.partner_orgs o left join public.council_orgs c on c.org_id = o.id where o.type in ('council', 'examiner')),
    'audit', (select coalesce(jsonb_agg(z order by z ->> 'at' desc), '[]'::jsonb) from (
               (select jsonb_build_object('at', a.created_at, 'who', a.actor_email, 'action', a.action, 'org_id', a.target_id, 'reason', a.reason,
                                          'detail', a.detail, 'source', 'admin') as z
                from public.admin_audit a where a.target_type = 'council_org' order by a.created_at desc limit 100)
               union all
               (select jsonb_build_object('at', p.created_at, 'who', null, 'action', p.action, 'org_id', p.org_id, 'reason', null, 'detail', p.detail,
                                          'source', 'organisation')
                from public.partner_audit p join public.partner_orgs o on o.id = p.org_id
                where o.type in ('council', 'examiner') order by p.created_at desc limit 100)) q));
end;
$$;

-- Create a council or examiner organisation (pending until verified) and a single-use owner link (7 days) for its first
-- member, at the portal (#join=CODE). Errors: not_admin, reason_required, invalid_input, contact_details.
create or replace function public.admin_council_create_org(p_kind text, p_name text, p_area text, p_website text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  oid uuid;
  link text;
  web text := nullif(btrim(coalesce(p_website, '')), '');
begin
  perform public.require_admin('admin', p_reason);
  if p_kind is null or p_kind not in ('council', 'examiner') or char_length(btrim(coalesce(p_name, ''))) not between 2 and 80
     or char_length(btrim(coalesce(p_area, ''))) not between 2 and 60 then
    raise exception 'invalid_input';
  end if;
  if web is not null and (char_length(web) > 200 or web !~ '^https://[^[:space:]"<>'']+$') then raise exception 'invalid_input'; end if;
  if public.has_contact_details(p_name) or public.has_contact_details(p_area) then raise exception 'contact_details'; end if;
  insert into public.partner_orgs (name, type, area, website, created_by) values (btrim(p_name), p_kind, btrim(p_area), web, null) returning id into oid;
  insert into public.council_orgs (org_id, kind) values (oid, p_kind);
  insert into public.partner_staff_invites (org_id, role, created_by) values (oid, 'owner', auth.uid()) returning code into link;
  perform public.partner_log(oid, 'council_org_created', jsonb_build_object('kind', p_kind));
  perform public.admin_log('council_org_created', 'council_org', oid::text, p_reason, jsonb_build_object('kind', p_kind));
  return jsonb_build_object('org_id', oid, 'owner_code', link);
end;
$$;

-- A new single-use owner link (7 days) for an organisation in the portal, for example when the first one expired.
create or replace function public.admin_council_owner_link(p_org uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  link text;
begin
  perform public.require_admin('admin', p_reason);
  if not exists (select 1 from public.partner_orgs o where o.id = p_org and o.type in ('council', 'examiner')) then raise exception 'not_found'; end if;
  insert into public.partner_staff_invites (org_id, role, created_by) values (p_org, 'owner', auth.uid()) returning code into link;
  perform public.admin_log('council_owner_link', 'council_org', p_org::text, p_reason, '{}'::jsonb);
  return link;
end;
$$;

-- Verify (and open in the council portal), reject or set back to pending a council or examiner organisation. A council
-- that already made per-person invites (0004) cannot be opened here: it would keep seeing those people. Errors: not_admin,
-- reason_required, note_required, invalid_input, not_found, has_individual_invites.
create or replace function public.admin_council_verify(p_org uuid, p_decision text, p_reason text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.partner_orgs%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if p_decision is null or p_decision not in ('verified', 'rejected', 'pending') or char_length(coalesce(p_note, '')) > 500 then raise exception 'invalid_input'; end if;
  if p_decision = 'rejected' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'note_required'; end if;
  select * into o from public.partner_orgs x where x.id = p_org and x.type in ('council', 'examiner') for update;
  if not found then raise exception 'not_found'; end if;
  if p_decision = 'verified' then
    if exists (select 1 from public.partner_invites i where i.org_id = p_org) then raise exception 'has_individual_invites'; end if;
    insert into public.council_orgs (org_id, kind) values (p_org, o.type) on conflict (org_id) do nothing;
  end if;
  update public.partner_orgs x set verification = p_decision,
    verification_note = case when p_decision = 'verified' then null else nullif(btrim(coalesce(p_note, '')), '') end
    where x.id = p_org;
  perform public.admin_log('council_' || p_decision, 'council_org', p_org::text, p_reason, jsonb_build_object('note', p_note, 'type', o.type));
end;
$$;

-- List or unlist an examiner organisation for a place. Errors: not_admin, reason_required, invalid_input, not_found.
create or replace function public.admin_examiner_listing(p_org uuid, p_place text, p_listed boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  if p_listed is null or p_place is null or not (p_place = any (public.council_examiner_places())) then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.council_orgs c where c.org_id = p_org and c.kind = 'examiner') then raise exception 'not_found'; end if;
  if p_listed then
    insert into public.examiner_listings (org_id, place) values (p_org, p_place) on conflict do nothing;
  else
    delete from public.examiner_listings x where x.org_id = p_org and x.place = p_place;
  end if;
  perform public.partner_log(p_org, case when p_listed then 'examiner_listed' else 'examiner_unlisted' end, jsonb_build_object('place', p_place));
  perform public.admin_log(case when p_listed then 'examiner_listed' else 'examiner_unlisted' end, 'council_org', p_org::text, p_reason,
                           jsonb_build_object('place', p_place));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Retention (run by the optional nightly job below, never by the app)
-- ---------------------------------------------------------------------------------------------------
-- Hand-offs past their expiry (council_handoff_retention(), a placeholder); council invite links revoked or expired more
-- than 12 months ago (links made through them stay, without the code).
create or replace function public.purge_council()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  m integer;
begin
  delete from public.examiner_handoffs h where h.expires_at <= now();
  get diagnostics n = row_count;
  delete from public.council_codes k where least(k.expires_at, coalesce(k.revoked_at, k.expires_at)) < now() - interval '12 months';
  get diagnostics m = row_count;
  return n + m;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download my data (0021): what this holds about the person
-- ---------------------------------------------------------------------------------------------------
create or replace function public.council_export_for(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'council_links', (select coalesce(jsonb_agg(jsonb_build_object('council', o.name, 'area', o.area, 'linked_at', l.linked_at,
                        'finished_at', l.finished_at, 'passed_at', l.passed_at, 'certificate_at', l.certificate_at) order by l.linked_at), '[]'::jsonb)
                      from public.council_links l join public.partner_orgs o on o.id = l.org_id where l.user_id = p_uid),
    'council_consents', (select coalesce(jsonb_agg(jsonb_build_object('organisation', c.org_name, 'scope', c.scope, 'granted', c.granted, 'fields', c.fields,
                        'wording', c.wording, 'version', c.wording_version, 'at', c.created_at) order by c.created_at), '[]'::jsonb)
                      from public.council_consents c where c.user_id = p_uid),
    'examiner_handoffs', (select coalesce(jsonb_agg(jsonb_build_object('examiner', o.name, 'place', h.place, 'fields', h.fields, 'first_name', h.first_name,
                        'email', h.email, 'completed_on', h.completed_on, 'scores', h.scores, 'status', h.status, 'created_at', h.created_at,
                        'expires_at', h.expires_at) order by h.created_at), '[]'::jsonb)
                      from public.examiner_handoffs h join public.partner_orgs o on o.id = h.org_id where h.user_id = p_uid));
$$;

alter function public.user_data_export(uuid) rename to user_data_export_before_council;
revoke execute on function public.user_data_export_before_council(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_council(p_uid) || public.council_export_for(p_uid);
end;
$$;
-- Deleting an account: council_links, council_consents and examiner_handoffs go with it (on delete cascade).


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.council_orgs      enable row level security;
alter table public.council_codes     enable row level security;
alter table public.council_links     enable row level security;
alter table public.council_consents  enable row level security;
alter table public.examiner_listings enable row level security;
alter table public.examiner_handoffs enable row level security;
-- No policies: nobody reads or writes these tables through the API, the public key included. The functions above are
-- the only way in.
revoke all on public.council_orgs, public.council_codes, public.council_links, public.council_consents, public.examiner_listings,
  public.examiner_handoffs from public, anon, authenticated;

revoke execute on function public.council_version(), public.council_examiner_places(), public.council_handoff_fields(),
  public.council_handoff_retention(), public.council_small(bigint), public.council_invites_before_insert(), public.council_orgs_type_guard(),
  public.council_require(uuid, text, boolean), public.council_my_certificate(), public.council_code_info(text),
  public.council_link(text, text, text), public.council_unlink(uuid, text), public.council_my_links(), public.council_progress(integer, text[]),
  public.examiner_list(text), public.handoff_preview(), public.council_scores(jsonb), public.handoff_create(uuid, text, text[], text, text),
  public.handoff_mine(), public.handoff_withdraw(uuid, text), public.council_overview(uuid), public.council_dashboard(uuid),
  public.council_export(uuid), public.council_create_code(uuid, text), public.council_codes(uuid), public.council_revoke_code(uuid, text),
  public.examiner_handoffs(uuid), public.examiner_set_status(uuid, uuid, text), public.admin_council_overview(),
  public.admin_council_create_org(text, text, text, text, text), public.admin_council_owner_link(uuid, text),
  public.admin_council_verify(uuid, text, text, text), public.admin_examiner_listing(uuid, text, boolean, text), public.purge_council(),
  public.council_export_for(uuid), public.user_data_export(uuid)
  from public, anon, authenticated;

-- The council invite link before signing in (as 0004's partner_invite_info): name, area, colour and approved logo only.
grant execute on function public.council_code_info(text) to anon, authenticated;
-- People (each checks the caller itself).
grant execute on function public.council_link(text, text, text), public.council_unlink(uuid, text), public.council_my_links(),
  public.council_progress(integer, text[]), public.examiner_list(text), public.handoff_preview(), public.handoff_create(uuid, text, text[], text, text),
  public.handoff_mine(), public.handoff_withdraw(uuid, text) to authenticated;
-- Council and examiner staff (each checks membership, the kind and verification itself).
grant execute on function public.council_overview(uuid), public.council_dashboard(uuid), public.council_export(uuid),
  public.council_create_code(uuid, text), public.council_codes(uuid), public.council_revoke_code(uuid, text),
  public.examiner_handoffs(uuid), public.examiner_set_status(uuid, uuid, text) to authenticated;
-- Admins (each admin_* function checks admin_users itself).
grant execute on function public.admin_council_overview(), public.admin_council_create_org(text, text, text, text, text),
  public.admin_council_owner_link(uuid, text), public.admin_council_verify(uuid, text, text, text),
  public.admin_examiner_listing(uuid, text, boolean, text) to authenticated;
-- The trigger functions, the helpers, the export pieces and the purge: nobody through the API.


-- ---------------------------------------------------------------------------------------------------
-- Optional: nightly retention job (needs pg_cron). Left commented out, like 0004's and 0034's.
-- ---------------------------------------------------------------------------------------------------
-- select cron.schedule('trialrun-council', '59 3 * * *', $$ select public.purge_council(); $$);
-- To stop it later: select cron.unschedule('trialrun-council');
