-- Trial Run: second migration. Puppy prep circles (local meet-ups), reports and blocks.
--
-- Nothing here is used until accounts are switched on (www/config.js) AND the meet-up screens are switched
-- on. Before switching on, read "Before you switch meet-ups on" in supabase/README.md: a moderation process
-- and a named moderator are needed first.
--
-- What this creates
--   meetups            a meet-up: title, format, date and time, a named public venue, an area (postcode
--                      district or town, never an exact address), 2 to 12 people
--   meetup_attendees   who is going, with their first name only
--   reports            reports about a meet-up or a person, for the moderator (read in the dashboard)
--   blocks             people someone has blocked
--
-- Security model (same approach as 0001_init.sql)
--   RLS is on for every table. People never read other people's rows directly. Listing, creating, joining,
--   leaving, cancelling, reporting and blocking go through "security definer" functions that check who is
--   calling first, so that:
--   - only people who have ticked "I am 18 or over" (profiles.adult_confirmed) and given a first name can
--     see or use meet-ups;
--   - a list shows only meet-ups in the area asked for, never hidden ones, never ones run by someone you
--     have blocked or who has blocked you;
--   - attendees' first names are shown only to people who have joined that meet-up; account ids and
--     emails are never shown to anyone;
--   - only the organiser can cancel or edit a meet-up; nobody but an admin (in the dashboard) can set
--     the "hidden" flag;
--   - text fields cannot hold phone numbers, email addresses, web links, house-number addresses or full
--     postcodes (checked here and in the app);
--   - rate limits: at most 3 meet-ups created per person in any 7 days, at most 10 upcoming meet-ups
--     joined, at most 10 reports per person per day.
--   Deleting an account (delete_my_account in 0001) removes everything here too, through "on delete cascade".
--
-- Run it once, after 0001_init.sql, in the Supabase SQL editor or with `supabase db push`.


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------

-- The area a meet-up is in, as a matching key: capitals, single spaces, only letters, digits, spaces,
-- hyphens and apostrophes. A full UK postcode is cut down to its district ("EH6 4AB" -> "EH6"), so an exact
-- location is never stored.
create or replace function public.area_key(raw text)
returns text
language sql
immutable
set search_path = ''
as $$
  with t as (
    select btrim(regexp_replace(regexp_replace(upper(left(coalesce(raw, ''), 60)), '[^A-Z0-9ÄÖÜÉÈÊÀÂÎÔÛÇ'' -]', ' ', 'g'), '\s+', ' ', 'g')) as v
  )
  select left(case when v ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? ?[0-9][A-Z]{2}$'
                   then regexp_replace(v, '^([A-Z]{1,2}[0-9][A-Z0-9]?) ?[0-9][A-Z]{2}$', '\1')
                   else v end, 40)
  from t;
$$;

-- True when text looks like it holds contact details or an exact address. The app runs the same checks
-- before sending (so people get a clear message); this is the backstop.
create or replace function public.has_contact_details(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(t, '') <> '' and (
       t ~ '(\+|\m0)[0-9]([ ().-]?[0-9]){8,}'                                                   -- phone numbers: 07700 900123, +44 ...
    or t ~ '\m\(?[2-9][0-9]{2}\)?[ .-]?[0-9]{3}[ .-]?[0-9]{4}\M'                                 -- and 555-123-4567 style
    or t ~* '[^[:space:]@]+@[^[:space:]@]+\.[a-z]{2,}'                                             -- email addresses
    or t ~* '(https?://|www\.)'                                                                   -- web links
    or t ~* '\m[0-9]{1,4}[a-z]?,?[[:space:]]+([a-z''-]+[[:space:]]+){0,2}(street|st|road|rd|avenue|ave|lane|ln|close|drive|dr|crescent|court|terrace|gardens|grove|mews|square|strasse|straße|gasse|allee|rue)\M'
    or t ~* '(straße|strasse|gasse|allee|weg)[[:space:]]*[0-9]{1,4}\M'                             -- "Hauptstraße 12"
    or t ~* '\m(flat|apartment|apt|unit)[[:space:]]*[0-9]'                                         -- "Flat 3"
    or t ~* '\m[a-z]{1,2}[0-9][a-z0-9]?[[:space:]]*[0-9][abd-hjlnp-uw-z]{2}\M'                    -- full UK postcode (inward letters never C, I, K, M, O, V)
    or t ~* '\mmy[[:space:]]+(house|home|flat|place|garden|address)\M'                             -- "my house"
  );
$$;

-- The first word of the caller's first name, if they are signed in, have confirmed they are 18 or over
-- and have given a first name. Otherwise raises adult_required or name_required.
create or replace function public.community_first_name()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  p record;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select first_name, adult_confirmed into p from public.profiles where id = uid;
  if not found or p.adult_confirmed is not true then raise exception 'adult_required'; end if;
  if nullif(btrim(p.first_name), '') is null then raise exception 'name_required'; end if;
  return left(split_part(btrim(p.first_name), ' ', 1), 40);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.meetups (
  id               uuid primary key default gen_random_uuid(),
  organiser_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 3 and 80 and not public.has_contact_details(title)),
  format           text not null check (format in ('before', 'walk')),   -- 'before': no dogs; 'walk': puppy walk and play
  starts_at        timestamptz not null,
  duration_minutes integer not null default 60 check (duration_minutes between 15 and 120),
  venue            text not null check (char_length(btrim(venue)) between 3 and 80 and not public.has_contact_details(venue)),
  area             text not null check (char_length(btrim(area)) between 2 and 40 and not public.has_contact_details(area)),
  area_key         text generated always as (public.area_key(area)) stored,
  max_people       integer not null check (max_people between 2 and 12),
  status           text not null default 'open' check (status in ('open', 'cancelled')),
  conduct_version  text not null check (char_length(conduct_version) between 1 and 20),  -- the code of conduct the organiser accepted
  hidden           boolean not null default false,   -- set by an admin in the dashboard; hides it from everyone else
  created_at       timestamptz not null default now()
);
create index meetups_area_idx on public.meetups (area_key, starts_at);
create index meetups_organiser_idx on public.meetups (organiser_id, created_at);

create table public.meetup_attendees (
  id         uuid primary key default gen_random_uuid(),   -- the handle the app uses to report or block a person
  meetup_id  uuid not null references public.meetups (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  first_name text not null check (char_length(first_name) between 1 and 40),
  joined_at  timestamptz not null default now(),
  unique (meetup_id, user_id)
);
create index meetup_attendees_user_idx on public.meetup_attendees (user_id);

create table public.reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  meetup_id        uuid references public.meetups (id) on delete set null,
  reported_user_id uuid references auth.users (id) on delete set null,
  reason           text not null check (reason in ('unsafe', 'home_address', 'contact_details', 'under_18', 'harassment', 'dog_welfare', 'spam', 'other')),
  note             text check (char_length(note) <= 500),
  status           text not null default 'open' check (status in ('open', 'reviewed', 'actioned')),  -- for the moderator
  created_at       timestamptz not null default now()
);
create index reports_reporter_idx on public.reports (reporter_id, created_at);
create index reports_status_idx on public.reports (status, created_at);

create table public.blocks (
  blocker_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on public.blocks (blocked_id);


-- ---------------------------------------------------------------------------------------------------
-- Rate limits and rules that hold however a row is added
-- ---------------------------------------------------------------------------------------------------
create or replace function public.meetups_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.meetups m
      where m.organiser_id = new.organiser_id and m.created_at > now() - interval '7 days') >= 3 then
    raise exception 'too_many_meetups';
  end if;
  if new.starts_at < now() + interval '1 hour' or new.starts_at > now() + interval '60 days' then
    raise exception 'bad_time';
  end if;
  new.hidden := false;
  new.status := 'open';
  new.created_at := now();
  return new;
end;
$$;
create trigger meetups_before_insert before insert on public.meetups
  for each row execute function public.meetups_before_insert();

-- Organisers may cancel (never un-cancel) and fix the title or venue. Only an admin changes "hidden".
create or replace function public.meetups_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'cancelled' and new.status <> 'cancelled' then raise exception 'not_allowed'; end if;
  if new.organiser_id <> old.organiser_id or new.created_at <> old.created_at then raise exception 'not_allowed'; end if;
  return new;
end;
$$;
create trigger meetups_before_update before update on public.meetups
  for each row execute function public.meetups_before_update();

create or replace function public.reports_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.reports r
      where r.reporter_id = new.reporter_id and r.created_at > now() - interval '1 day') >= 10 then
    raise exception 'too_many_reports';
  end if;
  new.status := 'open';
  new.created_at := now();
  return new;
end;
$$;
create trigger reports_before_insert before insert on public.reports
  for each row execute function public.reports_before_insert();

-- Is there a block between two people, either way round?
create or replace function public.blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.blocks x
                 where (x.blocker_id = a and x.blocked_id = b) or (x.blocker_id = b and x.blocked_id = a));
$$;


-- ---------------------------------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------------------------------
alter table public.meetups          enable row level security;
alter table public.meetup_attendees enable row level security;
alter table public.reports          enable row level security;
alter table public.blocks           enable row level security;

-- Meet-ups: read directly only your own (as organiser). Everyone else sees them through list_meetups().
create policy "meetups: organiser reads own" on public.meetups for select to authenticated
  using (organiser_id = (select auth.uid()));
create policy "meetups: organiser edits own" on public.meetups for update to authenticated
  using (organiser_id = (select auth.uid())) with check (organiser_id = (select auth.uid()));
-- No insert or delete policy: creating goes through create_meetup() (which adds the organiser as the
-- first attendee); cancelling keeps the row so attendees can see it was cancelled.

-- Attendees: read only your own rows. Fellow attendees' first names come from list_meetups().
create policy "attendees: read own" on public.meetup_attendees for select to authenticated
  using (user_id = (select auth.uid()));

-- Blocks: see and remove (unblock) your own. Blocking goes through block_user().
create policy "blocks: read own"  on public.blocks for select to authenticated using (blocker_id = (select auth.uid()));
create policy "blocks: unblock"   on public.blocks for delete to authenticated using (blocker_id = (select auth.uid()));

-- Reports: no policies at all. They are added through report_meetup() / report_user() and read by the
-- moderator in the dashboard (which bypasses RLS).


-- ---------------------------------------------------------------------------------------------------
-- Functions the app calls
-- ---------------------------------------------------------------------------------------------------

-- Meet-ups in an area (postcode district or town), soonest first. Attendee first names are included only
-- for meet-ups the caller has joined. Each attendee has an id (the attendee row, not the account) that
-- report_user() and block_user() accept.
create or replace function public.list_meetups(p_area text)
returns table (
  id uuid, title text, format text, starts_at timestamptz, duration_minutes integer, venue text, area text,
  max_people integer, going integer, joined boolean, mine boolean, status text, attendees jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid();
  k text := public.area_key(p_area);
begin
  perform public.community_first_name();
  if char_length(k) < 2 then raise exception 'area_required'; end if;
  return query
    select m.id, m.title, m.format, m.starts_at, m.duration_minutes, m.venue, m.area, m.max_people,
      (select count(*)::integer from public.meetup_attendees a where a.meetup_id = m.id) as going,
      exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and a.user_id = uid) as joined,
      m.organiser_id = uid as mine,
      m.status,
      case when exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and a.user_id = uid)
        then (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'first_name', a.first_name,
                                                            'organiser', a.user_id = m.organiser_id,
                                                            'me', a.user_id = uid) order by a.joined_at), '[]'::jsonb)
              from public.meetup_attendees a where a.meetup_id = m.id)
        else null end as attendees
    from public.meetups m
    where m.area_key = k
      and (not m.hidden or m.organiser_id = uid)
      and m.starts_at > now() - interval '3 hours'
      and (m.status = 'open'
           or exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and a.user_id = uid))
      and not public.blocked_between(uid, m.organiser_id)
    order by m.starts_at
    limit 50;
end;
$$;

-- The current version of the organiser code of conduct (the wording is in the app). Bump it when the
-- wording changes, and in www/index.html (CONDUCT_VERSION).
create or replace function public.conduct_version()
returns text language sql immutable set search_path = '' as $$ select '2026-12'::text $$;

-- Create a meet-up. The organiser joins it at once. Returns its id.
-- Errors: not_signed_in, adult_required, name_required, conduct_required, contact_details, bad_time,
-- too_many_meetups, invalid_input.
create or replace function public.create_meetup(
  p_title text, p_format text, p_starts_at timestamptz, p_venue text, p_area text, p_max_people integer,
  p_conduct_version text, p_duration_minutes integer default 60
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fname text := public.community_first_name();
  mid uuid;
begin
  if p_conduct_version is distinct from public.conduct_version() then raise exception 'conduct_required'; end if;
  if public.has_contact_details(p_title) or public.has_contact_details(p_venue) or public.has_contact_details(public.area_key(p_area)) then
    raise exception 'contact_details';
  end if;
  if p_format not in ('before', 'walk') or p_max_people is null or p_max_people not between 2 and 12
     or char_length(public.area_key(p_area)) < 2 then
    raise exception 'invalid_input';
  end if;
  insert into public.meetups (organiser_id, title, format, starts_at, duration_minutes, venue, area, max_people, conduct_version)
    values (uid, btrim(p_title), p_format, p_starts_at, coalesce(p_duration_minutes, 60), btrim(p_venue),
            public.area_key(p_area), p_max_people, p_conduct_version)
    returning id into mid;
  insert into public.meetup_attendees (meetup_id, user_id, first_name) values (mid, uid, fname);
  return mid;
end;
$$;

-- Join a meet-up. Joining one you are already in does nothing.
-- Errors: adult_required, name_required, meetup_not_found, meetup_closed, meetup_full, not_allowed (a block),
-- too_many_joins.
create or replace function public.join_meetup(p_meetup uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fname text := public.community_first_name();
  m public.meetups%rowtype;
begin
  select * into m from public.meetups where id = p_meetup for update;
  if not found or m.hidden then raise exception 'meetup_not_found'; end if;
  if exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and a.user_id = uid) then return; end if;
  if m.status <> 'open' or m.starts_at < now() then raise exception 'meetup_closed'; end if;
  if exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and public.blocked_between(uid, a.user_id)) then
    raise exception 'not_allowed';
  end if;
  if (select count(*) from public.meetup_attendees a where a.meetup_id = m.id) >= m.max_people then
    raise exception 'meetup_full';
  end if;
  if (select count(*) from public.meetup_attendees a join public.meetups x on x.id = a.meetup_id
      where a.user_id = uid and x.starts_at > now() and x.status = 'open') >= 10 then
    raise exception 'too_many_joins';
  end if;
  insert into public.meetup_attendees (meetup_id, user_id, first_name) values (m.id, uid, fname);
end;
$$;

-- Leave a meet-up. The organiser cancels instead.
create or replace function public.leave_meetup(p_meetup uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from public.meetups m where m.id = p_meetup and m.organiser_id = uid) then
    raise exception 'organiser_cannot_leave';
  end if;
  delete from public.meetup_attendees a where a.meetup_id = p_meetup and a.user_id = uid;
end;
$$;

-- Cancel your own meet-up. Attendees still see it, marked cancelled, until it is purged.
create or replace function public.cancel_meetup(p_meetup uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  update public.meetups m set status = 'cancelled' where m.id = p_meetup and m.organiser_id = uid;
  if not found then raise exception 'not_allowed'; end if;
end;
$$;

-- Who a report or block is about: an attendee row (p_attendee) in a meet-up the caller has joined or runs,
-- or, with no attendee, the organiser of p_meetup.
create or replace function public.community_target(p_meetup uuid, p_attendee uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  target uuid;
begin
  if p_attendee is null then
    select m.organiser_id into target from public.meetups m where m.id = p_meetup;
  else
    select a.user_id into target from public.meetup_attendees a
      where a.id = p_attendee and a.meetup_id = p_meetup
        and exists (select 1 from public.meetup_attendees me where me.meetup_id = a.meetup_id and me.user_id = uid);
  end if;
  if target is null then raise exception 'meetup_not_found'; end if;
  if target = uid then raise exception 'not_allowed'; end if;
  return target;
end;
$$;

-- Report a meet-up (to the moderator). Errors: invalid_input, too_many_reports, meetup_not_found.
create or replace function public.report_meetup(p_meetup uuid, p_reason text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  org uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select m.organiser_id into org from public.meetups m where m.id = p_meetup;
  if not found then raise exception 'meetup_not_found'; end if;
  insert into public.reports (reporter_id, meetup_id, reported_user_id, reason, note)
    values (uid, p_meetup, org, p_reason, left(nullif(btrim(p_note), ''), 500));
end;
$$;

-- Report a person: an attendee (p_attendee) or, with no attendee, the organiser of p_meetup.
create or replace function public.report_user(p_meetup uuid, p_attendee uuid, p_reason text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  target uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  target := public.community_target(p_meetup, p_attendee);
  insert into public.reports (reporter_id, meetup_id, reported_user_id, reason, note)
    values (uid, p_meetup, target, p_reason, left(nullif(btrim(p_note), ''), 500));
end;
$$;

-- Block a person. You stop seeing each other's meet-ups and cannot join a meet-up the other is in.
-- If you are in a meet-up the blocked person organises, you leave it.
create or replace function public.block_user(p_meetup uuid, p_attendee uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  target uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  target := public.community_target(p_meetup, p_attendee);
  insert into public.blocks (blocker_id, blocked_id) values (uid, target) on conflict do nothing;
  delete from public.meetup_attendees a
    using public.meetups m
    where a.meetup_id = m.id and m.organiser_id = target and a.user_id = uid;
end;
$$;

-- Retention: removes meet-ups that started more than 90 days ago (their attendee lists go with them;
-- reports keep the report but lose the link). Run by the optional nightly job below, never by the app.
create or replace function public.purge_old_meetups()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.meetups m where m.starts_at < now() - interval '90 days';
  get diagnostics n = row_count;
  return n;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Table and function permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.meetups, public.meetup_attendees, public.reports, public.blocks from anon, authenticated;

grant select on public.meetups to authenticated;
grant update (title, venue, status) on public.meetups to authenticated;   -- never hidden, organiser or area
grant select on public.meetup_attendees to authenticated;
grant select, delete on public.blocks to authenticated;
-- reports: nothing. Added through the functions, read in the dashboard.

revoke execute on function public.area_key(text), public.has_contact_details(text), public.community_first_name(),
  public.meetups_before_insert(), public.meetups_before_update(), public.reports_before_insert(),
  public.blocked_between(uuid, uuid), public.list_meetups(text), public.conduct_version(),
  public.create_meetup(text, text, timestamptz, text, text, integer, text, integer), public.join_meetup(uuid),
  public.leave_meetup(uuid), public.cancel_meetup(uuid), public.community_target(uuid, uuid),
  public.report_meetup(uuid, text, text), public.report_user(uuid, uuid, text, text), public.block_user(uuid, uuid),
  public.purge_old_meetups()
  from public, anon, authenticated;

grant execute on function public.area_key(text)                 to authenticated;  -- used by the generated column and checks
grant execute on function public.has_contact_details(text)      to authenticated;  -- used by the table checks
grant execute on function public.list_meetups(text)             to authenticated;
grant execute on function public.conduct_version()              to authenticated;
grant execute on function public.create_meetup(text, text, timestamptz, text, text, integer, text, integer) to authenticated;
grant execute on function public.join_meetup(uuid)              to authenticated;
grant execute on function public.leave_meetup(uuid)             to authenticated;
grant execute on function public.cancel_meetup(uuid)            to authenticated;
grant execute on function public.report_meetup(uuid, text, text)       to authenticated;
grant execute on function public.report_user(uuid, uuid, text, text)   to authenticated;
grant execute on function public.block_user(uuid, uuid)                to authenticated;
-- purge_old_meetups(): nobody through the API; the nightly job runs as the database owner.


-- ---------------------------------------------------------------------------------------------------
-- Optional: nightly retention job (needs the pg_cron extension). Left commented out, like 0001's.
-- ---------------------------------------------------------------------------------------------------
-- create extension if not exists pg_cron;
--
-- select cron.schedule(
--   'trialrun-meetups-90-days',
--   '41 3 * * *',                      -- every night at 03:41 UTC
--   $$
--     select public.purge_old_meetups();   -- meet-ups that started more than 90 days ago
--     -- Reports: agree a period with whoever does safeguarding review before turning this on, e.g.
--     -- delete from public.reports r where r.status <> 'open' and r.created_at < now() - interval '12 months';
--   $$
-- );
--
-- To stop it later: select cron.unschedule('trialrun-meetups-90-days');
