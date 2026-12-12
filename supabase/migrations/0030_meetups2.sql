-- Trial Run: meet-ups, second version (meetups flag, off; docs/meetups.md). Ready for a moderated pilot.
-- Runs after 0001 to 0029. It extends 0002 (meet-ups), 0005 (moderation), 0010 (moderator alerts) and 0021 (privacy)
-- and wraps user_data_export, delete_user_data and retention_targets the way 0023, 0024 and 0026 did. With the flag off
-- the app calls nothing here.
--
-- What this adds
--   meetup_settings       one row: the rules the owner can change with SQL (no redeploy). Verification before a first
--                         meet-up (account age, Road stops done, code of conduct), the first meet-up of a new organiser
--                         held for a moderator, daylight hours (winter and summer, in the UK's time zone), the longest
--                         meet-up, rate limits, the waitlist size and how long the "Did everything go OK?" check-in
--                         stays open. Every limit can be switched off (null or false).
--   meetups               new columns: venue_type (cafe, community_hall, park_entrance, library), town (for the map
--                         search link), approval (pending, approved, rejected; reviewed_at/by) and why it was cancelled
--                         (cancelled_at, cancelled_by organiser/moderator, an optional cancel_note). No coordinates.
--   meetup_waitlist       people waiting for a place. When someone leaves (or is removed), the first person who can
--                         still go gets the place and a notice.
--   meetup_organisers     the organiser verification step: when, which code of conduct, how many Road stops the app
--                         said were done, and when a moderator first approved one of their meet-ups. No ID documents.
--   meetup_checkins       after a meet-up: "Did everything go OK?" (ok / not_ok). not_ok files a report at once.
--   meetup_notices        in-app notices: cancelled (by the organiser or a moderator), a waitlist place, approved,
--                         rejected, taken down. No email: there is no email Worker path for meet-ups (docs/meetups.md).
--
--   meetup_rules(), organiser_status(), organiser_verify()      the rules and the verification step for the app
--   create_meetup()       replaced: venue type, town, address-pattern block, daylight hours, duration cap, verification,
--                         rate limits, new organisers' first meet-up held for approval (and a moderator alert)
--   join_meetup(), leave_meetup(), block_user(), cancel_meetup(p_meetup, p_note)   replaced (same calls still work)
--   join_meetup_waitlist()  joins, or waits when it is full
--   list_meetups()        replaced: the same columns plus venue type, town, approval, waitlist, check-in; pending
--                         meet-ups only for their organiser; first names of people you have blocked are left out
--   my_meetups(), meetup_checkin(), my_meetup_notices(), meetup_notices_seen()
--   admin_meetup_queue(), admin_meetup_decision()   the admin console's Meet-ups tab (moderators): pending approvals,
--                         reported meet-ups, recently cancelled; approve, reject, cancel, hide, unhide, with a reason and
--                         the audit log. Warn and suspend use 0005's admin_sanction_user.
--   retention item meetups_past (off until the owner sets a period: legal-review list), purge_old_meetups() now uses it
--   user_data_export / delete_user_data wrapped: section "meetup_activity"
--
-- Security model: RLS on, no policies and no grants on the new tables; only the security definer functions below touch
-- them. Nothing here is open to the public (anon) key.


-- ---------------------------------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------------------------------
create table public.meetup_settings (
  id                        boolean primary key default true check (id),
  require_verification      boolean not null default true,     -- organisers verify before their first meet-up
  min_account_days          integer not null default 14 check (min_account_days between 0 and 365),
  min_road_stops            integer not null default 2 check (min_road_stops between 0 and 10),
  new_organiser_approval    boolean not null default true,     -- hold meet-ups until a moderator has approved one
  require_venue_type        boolean not null default true,     -- a venue type from the list and a town are needed
  time_zone                 text not null default 'Europe/London',
  winter_from               time default '09:00',              -- October to March; null: no limit
  winter_to                 time default '16:00',
  summer_from               time default '08:00',              -- April to September
  summer_to                 time default '20:00',
  max_duration_minutes      integer not null default 120 check (max_duration_minutes between 15 and 120),
  max_upcoming_organised    integer check (max_upcoming_organised between 1 and 20),      -- null: no limit
  max_cancellations_30_days integer check (max_cancellations_30_days between 1 and 50),   -- null: no limit
  waitlist_max              integer not null default 12 check (waitlist_max between 0 and 50),
  checkin_days              integer not null default 7 check (checkin_days between 1 and 30),
  note                      text check (char_length(note) <= 500),   -- who changed what and when
  updated_at                timestamptz not null default now(),
  check ((winter_from is null) = (winter_to is null) and (winter_from is null or winter_from < winter_to)),
  check ((summer_from is null) = (summer_to is null) and (summer_from is null or summer_from < summer_to))
);
insert into public.meetup_settings (max_upcoming_organised, max_cancellations_30_days) values (3, 3);
create trigger meetup_settings_updated_at before update on public.meetup_settings
  for each row execute function public.set_updated_at();


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
-- True when a venue name looks like a home or street address. has_contact_details (0002) already catches phone
-- numbers, email addresses, links, "12 Ferry Road", "Flat 3", full postcodes and "my house"; this adds what a venue
-- name should never need: a house number ("12 Acacia", "No. 12", "Number 4"), and someone's home ("our flat",
-- "Sam's house", "back garden").
create or replace function public.venue_looks_like_address(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(t, '') <> '' and (
       t ~ '^[[:space:]]*[0-9]'                                                                      -- starts with a number
    or t ~* '\m[0-9]{1,4}[a-z]?,?[[:space:]]+[[:alpha:]]{2,}'                                         -- a house number and a name
    or t ~* '\m(no\.?|number|nr\.?|nummer|rhif)[[:space:]]*[0-9]'                                     -- "No. 12"
    or t ~* '\m(my|our|his|her|their|your|unser[a-z]*|mein[a-z]*|fy|ein)[[:space:]]+(house|home|flat|place|garden|address|drive|driveway|haus|wohnung|garten|tŷ|ty|cartref|fflat|gardd)\M'
    or t ~* '[[:alpha:]][''’]s[[:space:]]+(house|home|flat|place|garden|driveway)\M'                  -- "Sam's house"
    or t ~* '\m(back|front)[[:space:]]+garden\M'
  );
$$;

alter table public.meetups
  add column venue_type   text check (venue_type in ('cafe', 'community_hall', 'park_entrance', 'library')),
  add column town         text check (char_length(btrim(town)) between 2 and 40 and not public.has_contact_details(town)),
  add column approval     text not null default 'approved' check (approval in ('pending', 'approved', 'rejected')),
  add column reviewed_at  timestamptz,
  add column reviewed_by  uuid,                                  -- a staff id; no foreign key (staff accounts come and go)
  add column cancelled_at timestamptz,
  add column cancelled_by text check (cancelled_by in ('organiser', 'moderator')),
  add column cancel_note  text check (char_length(btrim(cancel_note)) between 1 and 200 and not public.has_contact_details(cancel_note));
create index meetups_approval_idx on public.meetups (approval, created_at) where approval = 'pending';
create index meetups_cancelled_idx on public.meetups (cancelled_at) where cancelled_at is not null;

create table public.meetup_waitlist (
  id         uuid primary key default gen_random_uuid(),
  meetup_id  uuid not null references public.meetups (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (meetup_id, user_id)
);
create index meetup_waitlist_user_idx on public.meetup_waitlist (user_id);

create table public.meetup_organisers (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  conduct_version   text not null check (char_length(conduct_version) between 1 and 20),
  road_stops        integer not null check (road_stops between 0 and 20),   -- as the app counted them (not checked)
  verified_at       timestamptz not null default now(),
  first_approved_at timestamptz                                         -- a moderator approved one of their meet-ups
);

create table public.meetup_checkins (
  id         uuid primary key default gen_random_uuid(),
  meetup_id  uuid not null references public.meetups (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  answer     text not null check (answer in ('ok', 'not_ok')),
  report_id  uuid references public.reports (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (meetup_id, user_id)
);
create index meetup_checkins_user_idx on public.meetup_checkins (user_id);

create table public.meetup_notices (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  meetup_id  uuid not null references public.meetups (id) on delete cascade,
  kind       text not null check (kind in ('cancelled', 'promoted', 'approved', 'rejected', 'hidden')),
  by_whom    text check (by_whom in ('organiser', 'moderator')),
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index meetup_notices_user_idx on public.meetup_notices (user_id, created_at desc);

-- moderation_actions (0005): three more actions.
alter table public.moderation_actions drop constraint moderation_actions_action_check;
alter table public.moderation_actions add constraint moderation_actions_action_check check (action in (
  'hide_meetup', 'unhide_meetup', 'warn', 'suspend', 'ban', 'lift', 'dismiss', 'concern_reviewed', 'concern_actioned',
  'filter_approved', 'filter_hidden', 'approve_meetup', 'reject_meetup', 'cancel_meetup'));


-- ---------------------------------------------------------------------------------------------------
-- Rules that hold however a meet-up is changed
-- ---------------------------------------------------------------------------------------------------
-- Cancelling records when and by whom (the organiser, or a moderator: a sanction, the console). A changed venue or
-- town is checked for addresses the way create_meetup checks them.
create or replace function public.meetups_v2_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    new.cancelled_at := now();
    new.cancelled_by := coalesce(new.cancelled_by, case when auth.uid() = old.organiser_id then 'organiser' else 'moderator' end);
  end if;
  if new.venue is distinct from old.venue and not public.has_contact_details(new.venue) and public.venue_looks_like_address(new.venue) then
    raise exception 'venue_address';
  end if;
  if new.town is distinct from old.town and public.venue_looks_like_address(new.town) then raise exception 'venue_address'; end if;
  return new;
end;
$$;
create trigger meetups_v2_before_update before update on public.meetups
  for each row execute function public.meetups_v2_before_update();

-- The word filter (0005) for the new free text: the town and the cancellation note.
create or replace function public.meetups_v2_word_filter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.word_filter_blocks(new.town) or public.word_filter_blocks(new.cancel_note) then raise exception 'objectionable'; end if;
  return new;
end;
$$;
create trigger meetups_v2_word_filter before insert or update of town, cancel_note on public.meetups
  for each row execute function public.meetups_v2_word_filter();

-- In-app notices when a meet-up is cancelled, taken down, approved or rejected.
create or replace function public.meetups_v2_after_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.approval = 'rejected' and old.approval <> 'rejected' then
    insert into public.meetup_notices (user_id, meetup_id, kind, by_whom) values (new.organiser_id, new.id, 'rejected', 'moderator');
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    insert into public.meetup_notices (user_id, meetup_id, kind, by_whom)
      select a.user_id, new.id, 'cancelled', new.cancelled_by from public.meetup_attendees a
      where a.meetup_id = new.id and (a.user_id <> new.organiser_id or new.cancelled_by = 'moderator')
      union
      select w.user_id, new.id, 'cancelled', new.cancelled_by from public.meetup_waitlist w where w.meetup_id = new.id;
    delete from public.meetup_waitlist w where w.meetup_id = new.id;
  elsif new.approval = 'approved' and old.approval = 'pending' then
    insert into public.meetup_notices (user_id, meetup_id, kind, by_whom) values (new.organiser_id, new.id, 'approved', 'moderator');
  end if;
  if new.hidden and not old.hidden and new.status = 'open' then
    insert into public.meetup_notices (user_id, meetup_id, kind, by_whom)
      select a.user_id, new.id, 'hidden', 'moderator' from public.meetup_attendees a
      where a.meetup_id = new.id and a.user_id <> new.organiser_id;
  end if;
  return null;
end;
$$;
create trigger meetups_v2_after_update after update of status, approval, hidden on public.meetups
  for each row execute function public.meetups_v2_after_update();

-- Give free places to the waitlist, first come first served, skipping anyone who cannot go now (a block with someone
-- going, a suspension, no longer 18+ or no first name). Runs after anyone leaves or is removed.
create or replace function public.meetup_promote(p_meetup uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetups%rowtype;
  w record;
  fname text;
  n integer := 0;
begin
  select * into m from public.meetups x where x.id = p_meetup;
  if not found or m.status <> 'open' or m.hidden or m.approval <> 'approved' or m.starts_at <= now() then return 0; end if;
  for w in select x.* from public.meetup_waitlist x where x.meetup_id = p_meetup order by x.created_at, x.id loop
    exit when (select count(*) from public.meetup_attendees a where a.meetup_id = p_meetup) >= m.max_people;
    if public.community_sanctioned(w.user_id) then
      delete from public.meetup_waitlist x where x.id = w.id;
      continue;
    end if;
    continue when exists (select 1 from public.meetup_attendees a where a.meetup_id = p_meetup and public.blocked_between(w.user_id, a.user_id));
    select left(split_part(btrim(p.first_name), ' ', 1), 40) into fname from public.profiles p
      where p.id = w.user_id and p.adult_confirmed and nullif(btrim(p.first_name), '') is not null;
    continue when fname is null or public.word_filter_blocks(fname);
    insert into public.meetup_attendees (meetup_id, user_id, first_name) values (p_meetup, w.user_id, fname) on conflict do nothing;
    delete from public.meetup_waitlist x where x.id = w.id;
    insert into public.meetup_notices (user_id, meetup_id, kind) values (w.user_id, p_meetup, 'promoted');
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.meetup_attendees_after_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.meetup_promote(old.meetup_id);
  return null;
end;
$$;
create trigger meetup_attendees_after_delete after delete on public.meetup_attendees
  for each row execute function public.meetup_attendees_after_delete();


-- ---------------------------------------------------------------------------------------------------
-- Rules and verification, for the app
-- ---------------------------------------------------------------------------------------------------
create or replace function public.meetup_rules()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'conduct_version', public.conduct_version(),
    'venue_types', jsonb_build_array('cafe', 'community_hall', 'park_entrance', 'library'),
    'require_verification', s.require_verification, 'min_account_days', s.min_account_days, 'min_road_stops', s.min_road_stops,
    'new_organiser_approval', s.new_organiser_approval, 'require_venue_type', s.require_venue_type, 'time_zone', s.time_zone,
    'winter', case when s.winter_from is null then null else jsonb_build_object('from', to_char(s.winter_from, 'HH24:MI'), 'to', to_char(s.winter_to, 'HH24:MI')) end,
    'summer', case when s.summer_from is null then null else jsonb_build_object('from', to_char(s.summer_from, 'HH24:MI'), 'to', to_char(s.summer_to, 'HH24:MI')) end,
    'max_duration_minutes', s.max_duration_minutes, 'max_upcoming_organised', s.max_upcoming_organised,
    'max_cancellations_30_days', s.max_cancellations_30_days, 'waitlist_max', s.waitlist_max, 'checkin_days', s.checkin_days)
  from public.meetup_settings s;
$$;

-- Where the caller stands as an organiser. "verified" needs the current code of conduct.
create or replace function public.organiser_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  s public.meetup_settings%rowtype;
  o public.meetup_organisers%rowtype;
  days integer;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into s from public.meetup_settings;
  select * into o from public.meetup_organisers x where x.user_id = uid;
  select floor(extract(epoch from now() - u.created_at) / 86400)::integer into days from auth.users u where u.id = uid;
  return jsonb_build_object(
    'required', s.require_verification,
    'verified', o.user_id is not null and o.conduct_version = public.conduct_version(),
    'verified_at', o.verified_at,
    'account_days', coalesce(days, 0), 'min_account_days', s.min_account_days,
    'account_ok', coalesce(days, 0) >= s.min_account_days,
    'road_stops', o.road_stops, 'min_road_stops', s.min_road_stops,
    'needs_approval', s.new_organiser_approval and o.first_approved_at is null,
    'upcoming', (select count(*) from public.meetups m where m.organiser_id = uid and m.status = 'open' and m.starts_at > now()),
    'max_upcoming', s.max_upcoming_organised,
    'cancellations_30_days', (select count(*) from public.meetups m where m.organiser_id = uid and m.cancelled_by = 'organiser'
                              and m.cancelled_at > now() - interval '30 days'),
    'max_cancellations_30_days', s.max_cancellations_30_days);
end;
$$;

-- The verification step before a first meet-up: account old enough, the first Road stops done (as the app counts them)
-- and the organiser code of conduct accepted. No ID documents. Returns organiser_status().
-- Errors: not_signed_in, adult_required, name_required, meetups_suspended, conduct_required, account_too_new,
-- road_stops_required.
create or replace function public.organiser_verify(p_conduct_version text, p_road_stops integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fname text := public.community_first_name();
  s public.meetup_settings%rowtype;
begin
  select * into s from public.meetup_settings;
  if p_conduct_version is distinct from public.conduct_version() then raise exception 'conduct_required'; end if;
  if (select u.created_at from auth.users u where u.id = uid) > now() - make_interval(days => s.min_account_days) then
    raise exception 'account_too_new';
  end if;
  if coalesce(p_road_stops, 0) < s.min_road_stops then raise exception 'road_stops_required'; end if;
  insert into public.meetup_organisers (user_id, conduct_version, road_stops, verified_at)
    values (uid, p_conduct_version, least(greatest(p_road_stops, 0), 20), now())
    on conflict (user_id) do update set conduct_version = excluded.conduct_version, road_stops = excluded.road_stops, verified_at = now();
  return public.organiser_status();
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Creating, joining, leaving and cancelling
-- ---------------------------------------------------------------------------------------------------
drop function public.create_meetup(text, text, timestamptz, text, text, integer, text, integer);

-- Create a meet-up. The organiser joins it at once. Returns its id. A new organiser's meet-up (no meet-up approved by
-- a moderator yet) is "pending": only the organiser sees it until a moderator approves it, and the moderator gets an alert.
-- Errors, in the order they are checked: not_signed_in, adult_required, name_required, meetups_suspended,
-- name_not_allowed, conduct_required, contact_details, venue_address, venue_type_required, town_required,
-- invalid_input, too_long, bad_time, outside_daylight, organiser_not_verified, too_many_meetups, too_many_upcoming,
-- too_many_cancellations, objectionable.
create or replace function public.create_meetup(
  p_title text, p_format text, p_starts_at timestamptz, p_venue text, p_area text, p_max_people integer,
  p_conduct_version text, p_duration_minutes integer default 60, p_venue_type text default null, p_town text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fname text := public.community_first_name();
  s public.meetup_settings%rowtype;
  o public.meetup_organisers%rowtype;
  dur integer := coalesce(p_duration_minutes, 60);
  town text := nullif(btrim(coalesce(p_town, '')), '');
  loc_start timestamp;
  loc_end timestamp;
  win_from time;
  win_to time;
  mid uuid;
  held boolean;
begin
  select * into s from public.meetup_settings;
  select * into o from public.meetup_organisers x where x.user_id = uid;
  if p_conduct_version is distinct from public.conduct_version() then raise exception 'conduct_required'; end if;
  if public.has_contact_details(p_title) or public.has_contact_details(p_venue) or public.has_contact_details(public.area_key(p_area))
     or public.has_contact_details(town) then
    raise exception 'contact_details';
  end if;
  if public.venue_looks_like_address(p_venue) or public.venue_looks_like_address(town) then raise exception 'venue_address'; end if;
  if p_venue_type is null and s.require_venue_type then raise exception 'venue_type_required'; end if;
  if town is null and s.require_venue_type then raise exception 'town_required'; end if;
  if p_format not in ('before', 'walk') or p_max_people is null or p_max_people not between 2 and 12
     or char_length(public.area_key(p_area)) < 2
     or (p_venue_type is not null and p_venue_type not in ('cafe', 'community_hall', 'park_entrance', 'library'))
     or (town is not null and char_length(town) not between 2 and 40) or dur < 15 then
    raise exception 'invalid_input';
  end if;
  if dur > s.max_duration_minutes then raise exception 'too_long'; end if;
  if p_starts_at is null or p_starts_at < now() + interval '1 hour' or p_starts_at > now() + interval '60 days' then
    raise exception 'bad_time';
  end if;
  loc_start := p_starts_at at time zone s.time_zone;
  loc_end := (p_starts_at + make_interval(mins => dur)) at time zone s.time_zone;
  if extract(month from loc_start) between 4 and 9 then win_from := s.summer_from; win_to := s.summer_to;
  else win_from := s.winter_from; win_to := s.winter_to; end if;
  if win_from is not null and (loc_start::time < win_from or loc_end::time > win_to or loc_end::date <> loc_start::date) then
    raise exception 'outside_daylight';
  end if;
  if s.require_verification and (o.user_id is null or o.conduct_version <> public.conduct_version()) then
    raise exception 'organiser_not_verified';
  end if;
  if (select count(*) from public.meetups m where m.organiser_id = uid and m.created_at > now() - interval '7 days') >= 3 then
    raise exception 'too_many_meetups';
  end if;
  if s.max_upcoming_organised is not null and (select count(*) from public.meetups m
      where m.organiser_id = uid and m.status = 'open' and m.starts_at > now()) >= s.max_upcoming_organised then
    raise exception 'too_many_upcoming';
  end if;
  if s.max_cancellations_30_days is not null and (select count(*) from public.meetups m
      where m.organiser_id = uid and m.cancelled_by = 'organiser' and m.cancelled_at > now() - interval '30 days') >= s.max_cancellations_30_days then
    raise exception 'too_many_cancellations';
  end if;
  held := s.new_organiser_approval and o.first_approved_at is null;
  insert into public.meetups (organiser_id, title, format, starts_at, duration_minutes, venue, area, max_people, conduct_version,
                              venue_type, town, approval)
    values (uid, btrim(p_title), p_format, p_starts_at, dur, btrim(p_venue), public.area_key(p_area), p_max_people, p_conduct_version,
            p_venue_type, town, case when held then 'pending' else 'approved' end)
    returning id into mid;
  insert into public.meetup_attendees (meetup_id, user_id, first_name) values (mid, uid, fname);
  if held then
    begin
      perform public.queue_moderator_alert('meetup', mid::text);
    exception when others then
      null;   -- an alert must never stop a meet-up from being saved
    end;
  end if;
  return mid;
end;
$$;

-- Join a meet-up (as 0002, and: not while it waits for approval; joining takes you off its waitlist; the limit of 10
-- upcoming meet-ups counts waitlists too).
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
  if not found or m.hidden or m.approval <> 'approved' then raise exception 'meetup_not_found'; end if;
  if exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and a.user_id = uid) then return; end if;
  if m.status <> 'open' or m.starts_at < now() then raise exception 'meetup_closed'; end if;
  if exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and public.blocked_between(uid, a.user_id)) then
    raise exception 'not_allowed';
  end if;
  if (select count(*) from public.meetup_attendees a where a.meetup_id = m.id) >= m.max_people then
    raise exception 'meetup_full';
  end if;
  if (select count(*) from public.meetup_attendees a join public.meetups x on x.id = a.meetup_id
      where a.user_id = uid and x.starts_at > now() and x.status = 'open')
     + (select count(*) from public.meetup_waitlist w where w.user_id = uid and w.meetup_id <> m.id) >= 10 then
    raise exception 'too_many_joins';
  end if;
  delete from public.meetup_waitlist w where w.meetup_id = m.id and w.user_id = uid;
  insert into public.meetup_attendees (meetup_id, user_id, first_name) values (m.id, uid, fname);
end;
$$;

-- Join, or wait for a place when it is full. Returns 'going' or 'waitlist'. Errors: those of join_meetup (except
-- meetup_full), waitlist_full.
create or replace function public.join_meetup_waitlist(p_meetup uuid)
returns text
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
  if not found or m.hidden or m.approval <> 'approved' then raise exception 'meetup_not_found'; end if;
  if exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and a.user_id = uid) then return 'going'; end if;
  if exists (select 1 from public.meetup_waitlist w where w.meetup_id = m.id and w.user_id = uid) then return 'waitlist'; end if;
  if (select count(*) from public.meetup_attendees a where a.meetup_id = m.id) < m.max_people then
    perform public.join_meetup(p_meetup);
    return 'going';
  end if;
  if m.status <> 'open' or m.starts_at < now() then raise exception 'meetup_closed'; end if;
  if exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and public.blocked_between(uid, a.user_id)) then
    raise exception 'not_allowed';
  end if;
  if (select count(*) from public.meetup_waitlist w where w.meetup_id = m.id) >= (select s.waitlist_max from public.meetup_settings s) then
    raise exception 'waitlist_full';
  end if;
  if (select count(*) from public.meetup_attendees a join public.meetups x on x.id = a.meetup_id
      where a.user_id = uid and x.starts_at > now() and x.status = 'open')
     + (select count(*) from public.meetup_waitlist w where w.user_id = uid) >= 10 then
    raise exception 'too_many_joins';
  end if;
  insert into public.meetup_waitlist (meetup_id, user_id) values (m.id, uid);
  return 'waitlist';
end;
$$;

-- Leave a meet-up or its waitlist. The organiser cancels instead.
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
  delete from public.meetup_waitlist w where w.meetup_id = p_meetup and w.user_id = uid;
  delete from public.meetup_attendees a where a.meetup_id = p_meetup and a.user_id = uid;
end;
$$;

-- Cancel your own meet-up, with an optional short note for the people going (no contact details). Everyone going and
-- waiting gets an in-app notice. Errors: not_signed_in, not_allowed, contact_details, objectionable.
drop function public.cancel_meetup(uuid);
create or replace function public.cancel_meetup(p_meetup uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200);
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if public.has_contact_details(note) then raise exception 'contact_details'; end if;
  update public.meetups m set status = 'cancelled', cancelled_by = case when m.status = 'open' then 'organiser' else m.cancelled_by end,
                              cancel_note = case when m.status = 'open' then note else m.cancel_note end
    where m.id = p_meetup and m.organiser_id = uid;
  if not found then raise exception 'not_allowed'; end if;
end;
$$;

-- Block (as 0002), and also leave the waitlists of the blocked person's meet-ups.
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
  delete from public.meetup_waitlist w using public.meetups m
    where w.meetup_id = m.id and m.organiser_id = target and w.user_id = uid;
  delete from public.meetup_attendees a
    using public.meetups m
    where a.meetup_id = m.id and m.organiser_id = target and a.user_id = uid;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Lists
-- ---------------------------------------------------------------------------------------------------
-- One row of list_meetups() and my_meetups(): 0002's columns first, then the new ones.
create type public.meetup_listing as (
  id uuid, title text, format text, starts_at timestamptz, duration_minutes integer, venue text, area text,
  max_people integer, going integer, joined boolean, mine boolean, status text, attendees jsonb,
  venue_type text, town text, approval text, waitlist integer, on_waitlist boolean, waitlist_position integer,
  cancelled_by text, cancel_note text, checkin text, checkin_open boolean, ended boolean
);

-- The rows for one person: p_area_key set, the meet-ups in that area (from 3 hours ago); null, their own (organised,
-- joined or waiting) from checkin_days ago. Attendee first names only for people who are going themselves; a person
-- either of you has blocked shows without a name.
create or replace function public.meetup_rows(p_uid uuid, p_area_key text)
returns setof public.meetup_listing
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cdays integer := (select s.checkin_days from public.meetup_settings s);
begin
  return query
    select m.id, m.title, m.format, m.starts_at, m.duration_minutes, m.venue, m.area, m.max_people,
      (select count(*)::integer from public.meetup_attendees a where a.meetup_id = m.id),
      j.joined,
      m.organiser_id = p_uid,
      m.status,
      case when j.joined
        then (select coalesce(jsonb_agg(jsonb_build_object('id', a.id,
                                                            'first_name', case when a.user_id = p_uid or not public.blocked_between(p_uid, a.user_id) then a.first_name end,
                                                            'organiser', a.user_id = m.organiser_id,
                                                            'me', a.user_id = p_uid) order by a.joined_at), '[]'::jsonb)
              from public.meetup_attendees a where a.meetup_id = m.id)
        else null end,
      m.venue_type, m.town, m.approval,
      (select count(*)::integer from public.meetup_waitlist w where w.meetup_id = m.id),
      wp.pos is not null,
      wp.pos::integer,
      m.cancelled_by, case when j.joined or wp.pos is not null then m.cancel_note end,
      (select c.answer from public.meetup_checkins c where c.meetup_id = m.id and c.user_id = p_uid),
      j.joined and m.status = 'open' and m.starts_at + make_interval(mins => m.duration_minutes) < now()
        and m.starts_at + make_interval(mins => m.duration_minutes) > now() - make_interval(days => cdays),
      m.starts_at + make_interval(mins => m.duration_minutes) < now()
    from public.meetups m
    cross join lateral (select exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and a.user_id = p_uid) as joined) j
    left join lateral (select x.pos from (select w.user_id, row_number() over (order by w.created_at, w.id) as pos
                                           from public.meetup_waitlist w where w.meetup_id = m.id) x where x.user_id = p_uid) wp on true
    where (not m.hidden or m.organiser_id = p_uid)
      and (m.approval = 'approved' or m.organiser_id = p_uid)
      and not public.blocked_between(p_uid, m.organiser_id)
      and case when p_area_key is not null
            then m.area_key = p_area_key and m.starts_at > now() - interval '3 hours' and (m.status = 'open' or j.joined)
            else (j.joined or wp.pos is not null) and m.starts_at > now() - make_interval(days => cdays + 1)
          end
    order by m.starts_at
    limit 50;
end;
$$;

drop function public.list_meetups(text);
-- Meet-ups in an area (postcode district or town), soonest first. As 0002, plus venue type, town, waitlist and check-in.
create or replace function public.list_meetups(p_area text)
returns setof public.meetup_listing
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  k text := public.area_key(p_area);
begin
  perform public.community_first_name();
  if char_length(k) < 2 then raise exception 'area_required'; end if;
  return query select * from public.meetup_rows(auth.uid(), k);
end;
$$;

-- My meet-ups: the ones I organise, am going to or am waiting for, from a week ago (for the check-in) onwards.
create or replace function public.my_meetups()
returns setof public.meetup_listing
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.community_first_name();
  return query select * from public.meetup_rows(auth.uid(), null);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- After the meet-up, and notices
-- ---------------------------------------------------------------------------------------------------
-- "Did everything go OK?" for someone who went. not_ok files a report for the moderator (about the meet-up and its
-- organiser, or with no person when the organiser answers). Errors: not_signed_in, meetup_not_found, checkin_too_early,
-- checkin_closed, already_checked_in, invalid_input, too_many_reports.
create or replace function public.meetup_checkin(p_meetup uuid, p_answer text, p_reason text default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  m public.meetups%rowtype;
  rid uuid;
  ends timestamptz;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into m from public.meetups x where x.id = p_meetup;
  if not found or not exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and a.user_id = uid) then
    raise exception 'meetup_not_found';
  end if;
  ends := m.starts_at + make_interval(mins => m.duration_minutes);
  if m.status <> 'open' or ends < now() - make_interval(days => (select s.checkin_days from public.meetup_settings s)) then
    raise exception 'checkin_closed';
  end if;
  if ends > now() then raise exception 'checkin_too_early'; end if;
  if exists (select 1 from public.meetup_checkins c where c.meetup_id = m.id and c.user_id = uid) then raise exception 'already_checked_in'; end if;
  if p_answer is null or p_answer not in ('ok', 'not_ok')
     or (p_answer = 'not_ok' and coalesce(p_reason, 'unsafe') not in ('unsafe', 'home_address', 'contact_details', 'under_18', 'harassment', 'dog_welfare', 'spam', 'other')) then
    raise exception 'invalid_input';
  end if;
  if p_answer = 'not_ok' then
    insert into public.reports (reporter_id, meetup_id, reported_user_id, reason, note, kind)
      values (uid, m.id, case when m.organiser_id <> uid then m.organiser_id end, coalesce(p_reason, 'unsafe'),
              left(nullif(btrim(coalesce(p_note, '')), ''), 500), 'meetup')
      returning id into rid;
  end if;
  insert into public.meetup_checkins (meetup_id, user_id, answer, report_id) values (m.id, uid, p_answer, rid);
end;
$$;

-- My notices from the last 30 days, newest first.
create or replace function public.my_meetup_notices()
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
  return (select coalesce(jsonb_agg(x.j order by x.created_at desc), '[]'::jsonb) from (
    select n.created_at, jsonb_build_object('id', n.id, 'kind', n.kind, 'by', n.by_whom, 'created_at', n.created_at, 'read', n.read_at is not null,
      'meetup', jsonb_build_object('id', m.id, 'title', m.title, 'starts_at', m.starts_at, 'venue', m.venue, 'town', m.town, 'area', m.area,
                                   'cancel_note', case when n.kind = 'cancelled' then m.cancel_note end)) as j
    from public.meetup_notices n join public.meetups m on m.id = n.meetup_id
    where n.user_id = uid and n.created_at > now() - interval '30 days'
    order by n.created_at desc limit 30) x);
end;
$$;

create or replace function public.meetup_notices_seen()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update public.meetup_notices n set read_at = now() where n.user_id = auth.uid() and n.read_at is null;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The admin console: Meet-ups tab (moderators)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_meetup_json(m public.meetups)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id, 'title', m.title, 'format', m.format, 'starts_at', m.starts_at, 'duration_minutes', m.duration_minutes,
    'venue_type', m.venue_type, 'venue', m.venue, 'town', m.town, 'area', m.area, 'max_people', m.max_people,
    'going', (select count(*) from public.meetup_attendees a where a.meetup_id = m.id),
    'waitlist', (select count(*) from public.meetup_waitlist w where w.meetup_id = m.id),
    'status', m.status, 'approval', m.approval, 'hidden', m.hidden, 'created_at', m.created_at,
    'reviewed_at', m.reviewed_at, 'cancelled_at', m.cancelled_at, 'cancelled_by', m.cancelled_by, 'cancel_note', m.cancel_note,
    'open_reports', (select count(*) from public.reports r where r.meetup_id = m.id and r.status = 'open'),
    'oldest_open_report_at', (select min(r.created_at) from public.reports r where r.meetup_id = m.id and r.status = 'open'),
    'report_reasons', (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from public.reports r where r.meetup_id = m.id and r.status = 'open'),
    'checkins_not_ok', (select count(*) from public.meetup_checkins c where c.meetup_id = m.id and c.answer = 'not_ok'),
    'checkins_ok', (select count(*) from public.meetup_checkins c where c.meetup_id = m.id and c.answer = 'ok'),
    'filter', jsonb_build_object('title', public.word_filter_hits(m.title), 'venue', public.word_filter_hits(m.venue)),
    'organiser', public.admin_person_context(m.organiser_id) || jsonb_build_object(
      'account_days', (select floor(extract(epoch from now() - u.created_at) / 86400)::integer from auth.users u where u.id = m.organiser_id),
      'verified_at', (select o.verified_at from public.meetup_organisers o where o.user_id = m.organiser_id),
      'road_stops', (select o.road_stops from public.meetup_organisers o where o.user_id = m.organiser_id),
      'first_approved_at', (select o.first_approved_at from public.meetup_organisers o where o.user_id = m.organiser_id),
      'meetups_organised', (select count(*) from public.meetups x where x.organiser_id = m.organiser_id),
      'cancelled_30_days', (select count(*) from public.meetups x where x.organiser_id = m.organiser_id and x.cancelled_by = 'organiser'
                            and x.cancelled_at > now() - interval '30 days')));
$$;

-- p_view: 'pending' (waiting for approval, oldest first), 'reported' (open reports, oldest report first),
-- 'cancelled' (the last 30 days, newest first) or 'upcoming' (approved and open). Never attendees' names.
create or replace function public.admin_meetup_queue(p_view text default 'pending')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator');
  if p_view is null or p_view not in ('pending', 'reported', 'cancelled', 'upcoming') then raise exception 'invalid_input'; end if;
  return (select coalesce(jsonb_agg(public.admin_meetup_json(m) order by
      case p_view when 'pending' then extract(epoch from m.created_at)
                  when 'reported' then extract(epoch from (select min(r.created_at) from public.reports r where r.meetup_id = m.id and r.status = 'open'))
                  when 'cancelled' then -extract(epoch from m.cancelled_at)
                  else extract(epoch from m.starts_at) end), '[]'::jsonb)
    from public.meetups m
    where case p_view
      when 'pending' then m.approval = 'pending' and m.status = 'open'
      when 'reported' then exists (select 1 from public.reports r where r.meetup_id = m.id and r.status = 'open')
      when 'cancelled' then m.cancelled_at > now() - interval '30 days'
      else m.approval = 'approved' and m.status = 'open' and m.starts_at > now() end);
end;
$$;

-- p_decision: 'approve' or 'reject' (a pending meet-up), 'cancel' (an open one: everyone going gets a notice), 'hide' or
-- 'unhide' (0005's admin_hide_meetup). Every decision needs a reason and goes in moderation_actions and the audit log.
-- Errors: not_signed_in, not_admin, reason_required, invalid_input, meetup_not_found, already_closed.
create or replace function public.admin_meetup_decision(p_meetup uuid, p_decision text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetups%rowtype;
begin
  perform public.require_admin('moderator', p_reason);
  if p_decision is null or p_decision not in ('approve', 'reject', 'cancel', 'hide', 'unhide') then raise exception 'invalid_input'; end if;
  select * into m from public.meetups x where x.id = p_meetup for update;
  if not found then raise exception 'meetup_not_found'; end if;
  if p_decision in ('hide', 'unhide') then
    perform public.admin_hide_meetup(p_meetup, p_decision = 'hide', p_reason);
    return;
  end if;
  if (p_decision in ('approve', 'reject') and m.approval <> 'pending') or m.status <> 'open' then raise exception 'already_closed'; end if;
  if p_decision = 'approve' then
    update public.meetups x set approval = 'approved', reviewed_at = now(), reviewed_by = auth.uid() where x.id = p_meetup;
    update public.meetup_organisers o set first_approved_at = coalesce(o.first_approved_at, now()) where o.user_id = m.organiser_id;
  elsif p_decision = 'reject' then
    update public.meetups x set approval = 'rejected', reviewed_at = now(), reviewed_by = auth.uid(),
                                status = 'cancelled', cancelled_by = 'moderator' where x.id = p_meetup;
  else
    update public.meetups x set status = 'cancelled', cancelled_by = 'moderator' where x.id = p_meetup;
  end if;
  insert into public.moderation_actions (action, meetup_id, target_user_id, reason, actor_id)
    values (p_decision || '_meetup', p_meetup, m.organiser_id, btrim(p_reason), auth.uid());
  perform public.admin_log('meetup_' || case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'cancelled' end,
                           'meetup', p_meetup::text, p_reason, jsonb_build_object('title', m.title, 'starts_at', m.starts_at));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Retention (decision D10: off until the owner sets a period; 90 days after the meet-up is the suggestion)
-- ---------------------------------------------------------------------------------------------------
insert into public.retention_settings (item, what) values
  ('meetups_past', 'Meet-ups (with their attendee lists, waitlists, check-ins and notices), counted from when they ended. Not those with an open report. Suggested: 90 days (an owner and lawyer decision, legal-review list).');

alter function public.retention_targets() rename to retention_targets_before_meetups2;
revoke execute on function public.retention_targets_before_meetups2() from public, anon, authenticated;
create or replace function public.retention_targets()
returns table (item text, tbl text, pred text)
language sql
immutable
set search_path = ''
as $$
  select * from public.retention_targets_before_meetups2()
  union all values ('meetups_past', 'public.meetups',
    't.starts_at + make_interval(mins => t.duration_minutes) < $1 and not exists (select 1 from public.reports r where r.meetup_id = t.id and r.status = ''open'')');
$$;

-- 0002's purge, now with the meetups_past period (90 days while it is off) and keeping meet-ups with an open report.
create or replace function public.purge_old_meetups()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.retention_apply('meetups_past',
    coalesce((select r.period from public.retention_settings r where r.item = 'meetups_past'), interval '90 days'), false)::integer;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download and delete my data
-- ---------------------------------------------------------------------------------------------------
create or replace function public.meetups2_export_for(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'organiser_verification', (select jsonb_build_object('verified_at', o.verified_at, 'conduct_version', o.conduct_version,
                                 'road_stops', o.road_stops, 'first_approved_at', o.first_approved_at)
                               from public.meetup_organisers o where o.user_id = p_uid),
    'organised_details', (select coalesce(jsonb_agg(jsonb_build_object('title', m.title, 'starts_at', m.starts_at, 'venue_type', m.venue_type,
                            'town', m.town, 'approval', m.approval, 'cancelled_at', m.cancelled_at, 'cancelled_by', m.cancelled_by,
                            'cancel_note', m.cancel_note) order by m.created_at), '[]'::jsonb)
                          from public.meetups m where m.organiser_id = p_uid),
    'waitlists', (select coalesce(jsonb_agg(jsonb_build_object('title', m.title, 'starts_at', m.starts_at, 'area', m.area,
                    'joined_waitlist_at', w.created_at) order by w.created_at), '[]'::jsonb)
                  from public.meetup_waitlist w join public.meetups m on m.id = w.meetup_id where w.user_id = p_uid),
    'checkins', (select coalesce(jsonb_agg(jsonb_build_object('title', m.title, 'starts_at', m.starts_at, 'answer', c.answer,
                   'answered_at', c.created_at) order by c.created_at), '[]'::jsonb)
                 from public.meetup_checkins c join public.meetups m on m.id = c.meetup_id where c.user_id = p_uid),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'by', n.by_whom, 'title', m.title, 'created_at', n.created_at,
                  'read_at', n.read_at) order by n.created_at), '[]'::jsonb)
                from public.meetup_notices n join public.meetups m on m.id = n.meetup_id where n.user_id = p_uid));
$$;

alter function public.user_data_export(uuid) rename to user_data_export_before_meetups2;
revoke execute on function public.user_data_export_before_meetups2(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_meetups2(p_uid) || jsonb_build_object('meetup_activity', public.meetups2_export_for(p_uid));
end;
$$;

-- Waitlist places and notices go first, so nobody's leaving (as the account's attendee rows are deleted) hands a
-- place to the account being deleted.
alter function public.delete_user_data(uuid) rename to delete_user_data_before_meetups2;
revoke execute on function public.delete_user_data_before_meetups2(uuid) from public, anon, authenticated;
create or replace function public.delete_user_data(p_uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_uid is null then raise exception 'not_signed_in'; end if;
  delete from public.meetup_waitlist w where w.user_id = p_uid;
  delete from public.meetup_notices n where n.user_id = p_uid;
  delete from public.meetup_checkins c where c.user_id = p_uid;
  delete from public.meetup_organisers o where o.user_id = p_uid;
  perform public.delete_user_data_before_meetups2(p_uid);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.meetup_settings   enable row level security;
alter table public.meetup_waitlist   enable row level security;
alter table public.meetup_organisers enable row level security;
alter table public.meetup_checkins   enable row level security;
alter table public.meetup_notices    enable row level security;
-- No policies: only the functions above read or write these. The owner changes meetup_settings with SQL.
revoke all on public.meetup_settings, public.meetup_waitlist, public.meetup_organisers, public.meetup_checkins, public.meetup_notices
  from anon, authenticated;

revoke execute on function public.venue_looks_like_address(text), public.meetups_v2_before_update(), public.meetups_v2_word_filter(),
  public.meetups_v2_after_update(), public.meetup_promote(uuid), public.meetup_attendees_after_delete(), public.meetup_rules(),
  public.organiser_status(), public.organiser_verify(text, integer),
  public.create_meetup(text, text, timestamptz, text, text, integer, text, integer, text, text), public.join_meetup(uuid),
  public.join_meetup_waitlist(uuid), public.leave_meetup(uuid), public.cancel_meetup(uuid, text), public.block_user(uuid, uuid),
  public.meetup_rows(uuid, text), public.list_meetups(text), public.my_meetups(), public.meetup_checkin(uuid, text, text, text),
  public.my_meetup_notices(), public.meetup_notices_seen(), public.admin_meetup_json(public.meetups), public.admin_meetup_queue(text),
  public.admin_meetup_decision(uuid, text, text), public.retention_targets(), public.purge_old_meetups(),
  public.meetups2_export_for(uuid), public.user_data_export(uuid), public.delete_user_data(uuid)
  from public, anon, authenticated;

grant execute on function public.venue_looks_like_address(text) to authenticated;   -- used by the update trigger, as has_contact_details
grant execute on function public.meetup_rules()                  to authenticated;
grant execute on function public.organiser_status()              to authenticated;
grant execute on function public.organiser_verify(text, integer) to authenticated;
grant execute on function public.create_meetup(text, text, timestamptz, text, text, integer, text, integer, text, text) to authenticated;
grant execute on function public.join_meetup(uuid)               to authenticated;
grant execute on function public.join_meetup_waitlist(uuid)      to authenticated;
grant execute on function public.leave_meetup(uuid)              to authenticated;
grant execute on function public.cancel_meetup(uuid, text)       to authenticated;
grant execute on function public.block_user(uuid, uuid)          to authenticated;
grant execute on function public.list_meetups(text)              to authenticated;
grant execute on function public.my_meetups()                    to authenticated;
grant execute on function public.meetup_checkin(uuid, text, text, text) to authenticated;
grant execute on function public.my_meetup_notices()             to authenticated;
grant execute on function public.meetup_notices_seen()           to authenticated;
grant execute on function public.admin_meetup_queue(text)        to authenticated;   -- checks the moderator role itself
grant execute on function public.admin_meetup_decision(uuid, text, text) to authenticated;   -- likewise
-- purge_old_meetups(), retention: nobody through the API (the nightly job runs as the database owner).
