-- Trial Run: admin and moderation (the admin console in www/admin/). Run after 0001, 0002, 0003 and 0004.
--
-- Then run supabase/word-filter.sql (generated from supabase/word-filter.json by scripts/word-filter.mjs), which fills
-- the word filter. Run it again whenever the word list changes.
--
-- What this creates
--   admin_users          who may use the admin console, and their role: 'moderator' (reports, concerns, the word filter
--                        queue, the dashboard) or 'admin' (all of that, plus partners, people and data requests, the
--                        waitlist and the audit log). Rows are added ONLY with SQL in the Supabase dashboard; nothing
--                        in the app or the API can add, change or remove them. See supabase/README.md.
--   admin_audit          every admin action: who (account id, email and role at the time), what, on what, why and when.
--                        Append-only: nobody can change or delete a row, not even an admin through the API.
--   moderation_notes     a moderator's notes on a report or a concern
--   moderation_actions   the moderation record: hide, warn, suspend, ban, lift, dismiss, escalate, filter decisions
--   community_sanctions  warnings, suspensions (N days) and bans from meet-ups. Suspensions and bans are enforced in the
--                        meet-up functions (list, create, join) and in the organiser's row-level security. A ban also
--                        keeps a hash of the email address, so deleting the account and signing up again with the same
--                        address does not lift it.
--   concern_reports      the "Report a concern" form on www/support.html (anyone, signed in or not; rate limited)
--   word_filter_terms    the word filter: block, review and allow terms. Filled from supabase/word-filter.json.
--   filter_reviews       meet-ups whose text hit a "review" term, waiting for a moderator
--   admin_stats_*        views with aggregate counts only (no names, emails or ids), read through admin_dashboard()
--
-- Changes to earlier migrations (same function names and arguments, so the app's calls do not change)
--   reports              new columns: kind ('meetup' or 'person'), resolved_at, resolved_by, resolution
--   certificates         new columns: revoked_at, revoke_reason (admin_revoke_certificate)
--   partner_orgs         new column: seats_override (an admin can give an organisation more or fewer staff seats)
--   community_first_name refuses suspended or banned people (meetups_suspended) and first names the word filter blocks
--                        (name_not_allowed); list_meetups, create_meetup and join_meetup all go through it
--   report_meetup, report_user   record the report's kind
--   meetups              new triggers: the word filter on title, venue and area (objectionable), and the review queue
--   "meetups: organiser edits own"  also requires that the organiser is not suspended or banned
--   partner_limits       applies seats_override
--   delete_my_account    now calls delete_user_data(uid), the one deletion path that admin_delete_user also uses
--
-- Security model (same approach as 0001 to 0004)
--   RLS is on for every new table. The admin console signs in with the same magic link as the app and calls the
--   admin_* functions below with the person's own session. Every admin_* function is "security definer" and first
--   checks admin_users for the caller (not_admin otherwise), then records the action in admin_audit with the reason the
--   admin typed (reason_required when it is empty). Destructive actions also need a typed confirmation, checked here as
--   well as in the console: the certificate code, the person's email address, "BAN" or "REVOKE".
--   The public key (anon) can only call submit_concern(). Nothing here exposes personal data to anyone but admins.


-- ---------------------------------------------------------------------------------------------------
-- Admins and the audit log
-- ---------------------------------------------------------------------------------------------------
create table public.admin_users (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  role     text not null check (role in ('moderator', 'admin')),
  note     text check (char_length(note) <= 200),   -- e.g. "Named moderator", "Back-up moderator", "Founder"
  added_at timestamptz not null default now()
);

create table public.admin_audit (
  id          bigint generated always as identity primary key,
  actor_id    uuid,                      -- no foreign key on purpose: the record outlives the account
  actor_email text,                      -- as it was at the time
  actor_role  text,
  action      text not null check (char_length(action) between 1 and 60),
  target_type text check (char_length(target_type) <= 40),   -- report, concern, meetup, user, certificate, pass, partner_org, waitlist...
  target_id   text check (char_length(target_id) <= 100),
  reason      text check (char_length(reason) <= 1000),
  detail      jsonb not null default '{}'::jsonb check (octet_length(detail::text) <= 4000),
  created_at  timestamptz not null default now()
);
create index admin_audit_created_idx on public.admin_audit (created_at desc);
create index admin_audit_target_idx on public.admin_audit (target_type, target_id, created_at desc);

-- The audit log is append-only, for everyone (the dashboard's SQL editor can still disable the trigger, which is itself
-- visible in Postgres's logs).
create or replace function public.admin_audit_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_append_only';
end;
$$;
create trigger admin_audit_no_update before update or delete on public.admin_audit
  for each row execute function public.admin_audit_append_only();
create trigger admin_audit_no_truncate before truncate on public.admin_audit
  for each statement execute function public.admin_audit_append_only();

-- The caller's admin role ('moderator' or 'admin'), or null. The console uses it to decide what to show; every admin
-- function checks again on the server.
create or replace function public.my_admin_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.role from public.admin_users a where a.user_id = (select auth.uid());
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()));
$$;

-- Checks the caller has at least p_min ('moderator' or 'admin') and that a reason was given when one is needed.
-- Returns the caller's role. Errors: not_signed_in, not_admin, reason_required.
create or replace function public.require_admin(p_min text, p_reason text default 'n/a')
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r text;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select a.role into r from public.admin_users a where a.user_id = auth.uid();
  if r is null or (p_min = 'admin' and r <> 'admin') then raise exception 'not_admin'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  return r;
end;
$$;

-- Adds a line to the audit log, as the caller.
create or replace function public.admin_log(p_action text, p_target_type text, p_target_id text, p_reason text, p_detail jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.admin_audit (actor_id, actor_email, actor_role, action, target_type, target_id, reason, detail)
    values (auth.uid(), (select u.email from auth.users u where u.id = auth.uid()),
            (select a.role from public.admin_users a where a.user_id = auth.uid()),
            p_action, p_target_type, left(p_target_id, 100), left(btrim(p_reason), 1000), coalesce(p_detail, '{}'::jsonb));
end;
$$;

-- An email address as a hash, so a ban can outlive the account without keeping the address itself.
create or replace function public.email_hash(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when nullif(btrim(coalesce(p_email, '')), '') is null then null
              else encode(extensions.digest(lower(btrim(p_email)), 'sha256'), 'hex') end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Moderation tables
-- ---------------------------------------------------------------------------------------------------
alter table public.reports
  add column kind        text check (kind in ('meetup', 'person')),
  add column resolved_at timestamptz,
  add column resolved_by uuid,
  add column resolution  text check (resolution in ('dismissed', 'hidden', 'warned', 'suspended', 'banned'));

alter table public.certificates
  add column revoked_at    timestamptz,
  add column revoke_reason text check (char_length(revoke_reason) <= 500);

alter table public.partner_orgs
  add column seats_override integer check (seats_override between 1 and 1000);

create table public.concern_reports (
  id            uuid primary key default gen_random_uuid(),
  reference     text not null unique default public.random_code(8),   -- shown to the person, to quote in emails
  reporter_id   uuid default auth.uid() references auth.users (id) on delete set null,
  category      text not null check (category in ('meetup', 'person', 'safeguarding', 'animal_welfare', 'account', 'privacy', 'content', 'other')),
  about         text check (char_length(about) <= 200),
  details       text not null check (char_length(btrim(details)) between 10 and 2000),
  contact_email text check (contact_email is null or (char_length(contact_email) <= 254 and contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  status        text not null default 'open' check (status in ('open', 'reviewed', 'actioned')),
  resolved_at   timestamptz,
  resolved_by   uuid,
  created_at    timestamptz not null default now()
);
create index concern_reports_status_idx on public.concern_reports (status, created_at);
create index concern_reports_email_idx on public.concern_reports (lower(contact_email), created_at);
create index concern_reports_reporter_idx on public.concern_reports (reporter_id, created_at);

create table public.moderation_notes (
  id         uuid primary key default gen_random_uuid(),
  report_id  uuid references public.reports (id) on delete cascade,
  concern_id uuid references public.concern_reports (id) on delete cascade,
  author_id  uuid,
  kind       text not null default 'note' check (kind in ('note', 'escalation')),
  note       text not null check (char_length(btrim(note)) between 1 and 2000),
  created_at timestamptz not null default now(),
  check ((report_id is null) <> (concern_id is null))
);
create index moderation_notes_report_idx on public.moderation_notes (report_id, created_at);
create index moderation_notes_concern_idx on public.moderation_notes (concern_id, created_at);

create table public.community_sanctions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users (id) on delete set null,   -- kept (without the id) after the account is deleted
  email_hash  text,                                                  -- bans only: see email_hash()
  kind        text not null check (kind in ('warning', 'suspension', 'ban')),
  reason      text not null check (char_length(btrim(reason)) between 3 and 1000),
  report_id   uuid references public.reports (id) on delete set null,
  starts_at   timestamptz not null default now(),
  ends_at     timestamptz,                                           -- suspensions only
  created_by  uuid,
  created_at  timestamptz not null default now(),
  lifted_at   timestamptz,
  lifted_by   uuid,
  lift_reason text check (char_length(lift_reason) <= 1000),
  check ((kind = 'suspension') = (ends_at is not null))
);
create index community_sanctions_user_idx on public.community_sanctions (user_id);
create index community_sanctions_hash_idx on public.community_sanctions (email_hash) where email_hash is not null;

create table public.moderation_actions (
  id             uuid primary key default gen_random_uuid(),
  action         text not null check (action in ('hide_meetup', 'unhide_meetup', 'warn', 'suspend', 'ban', 'lift', 'dismiss',
                                                  'concern_reviewed', 'concern_actioned', 'filter_approved', 'filter_hidden')),
  report_id      uuid references public.reports (id) on delete set null,
  concern_id     uuid references public.concern_reports (id) on delete set null,
  meetup_id      uuid references public.meetups (id) on delete set null,
  target_user_id uuid references auth.users (id) on delete set null,
  sanction_id    uuid references public.community_sanctions (id) on delete set null,
  reason         text not null check (char_length(btrim(reason)) between 3 and 1000),
  actor_id       uuid,
  created_at     timestamptz not null default now()
);
create index moderation_actions_target_idx on public.moderation_actions (target_user_id, created_at desc);


-- ---------------------------------------------------------------------------------------------------
-- The word filter
-- ---------------------------------------------------------------------------------------------------
-- Terms come from supabase/word-filter.json (source 'file', written by supabase/word-filter.sql). Terms an admin adds by
-- hand in the SQL editor should use source 'manual', so the next sync from the file keeps them.
--   block   the text is refused (error 'objectionable')
--   review  the text is allowed, and the meet-up goes into the moderators' review queue
--   allow   masked out before matching, so "cocker spaniel" is not caught by a "cock*" rule
-- A term ending in * matches any word starting with it; otherwise whole words or phrases only.
create table public.word_filter_terms (
  term       text primary key check (char_length(term) between 2 and 60 and term ~ '^[^*]+\*?$' and term = lower(term)),
  action     text not null check (action in ('block', 'review', 'allow')),
  category   text check (char_length(category) <= 40),
  source     text not null default 'manual' check (source in ('file', 'manual')),
  updated_at timestamptz not null default now()
);

-- Text as the filter compares it: lower case; common look-alike digits and symbols as letters (0 o, 1 i, 3 e, 4 a, 5 s,
-- 7 t, 8 b, @ a, $ s, ! i); anything else that is not a letter or digit becomes a space; three or more of the same letter
-- in a row become one ("fuuuck"); single spaces; and a space at each end, so whole words can be matched with " word ".
create or replace function public.wf_normalise(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select ' ' || btrim(regexp_replace(
           regexp_replace(
             regexp_replace(translate(lower(coalesce(t, '')), '0134578@$!', 'oieastbasi'), '[^a-z0-9äöüßéèêàâîôûçñ]+', ' ', 'g'),
             '([a-zäöüßéèêàâîôûçñ])\1\1+', '\1', 'g'),
           '\s+', ' ', 'g')) || ' ';
$$;

-- The block and review terms found in some text: { "block": [...], "review": [...] }.
create or replace function public.word_filter_hits(t text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s text := public.wf_normalise(t);
  r record;
  n text;
  pre boolean;
  blocks text[] := '{}';
  reviews text[] := '{}';
begin
  if btrim(s) = '' then return jsonb_build_object('block', '[]'::jsonb, 'review', '[]'::jsonb); end if;
  for r in select w.term from public.word_filter_terms w where w.action = 'allow' order by char_length(w.term) desc loop
    pre := right(r.term, 1) = '*';
    n := btrim(public.wf_normalise(rtrim(r.term, '*')));
    if n <> '' then s := regexp_replace(s, ' ' || n || case when pre then '[^ ]*' else '' end || '(?= )', ' ', 'g'); end if;
  end loop;
  for r in select w.term, w.action from public.word_filter_terms w where w.action in ('block', 'review') order by w.term loop
    pre := right(r.term, 1) = '*';
    n := btrim(public.wf_normalise(rtrim(r.term, '*')));
    if n <> '' and ((pre and position(' ' || n in s) > 0) or position(' ' || n || ' ' in s) > 0) then
      if r.action = 'block' then blocks := blocks || r.term; else reviews := reviews || r.term; end if;
    end if;
  end loop;
  return jsonb_build_object('block', to_jsonb(blocks), 'review', to_jsonb(reviews));
end;
$$;

create or replace function public.word_filter_blocks(t text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_array_length(public.word_filter_hits(t) -> 'block') > 0;
$$;

create table public.filter_reviews (
  id          uuid primary key default gen_random_uuid(),
  meetup_id   uuid not null references public.meetups (id) on delete cascade,
  terms       text[] not null,
  title       text not null,   -- the text as it was when it was flagged
  venue       text not null,
  status      text not null default 'open' check (status in ('open', 'approved', 'hidden')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);
create index filter_reviews_status_idx on public.filter_reviews (status, created_at);

-- Before a meet-up is saved: refuse text the filter blocks (title, venue and area, each on its own).
create or replace function public.meetups_word_filter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.word_filter_blocks(new.title) or public.word_filter_blocks(new.venue) or public.word_filter_blocks(new.area) then
    raise exception 'objectionable';
  end if;
  return new;
end;
$$;
create trigger meetups_word_filter before insert or update of title, venue, area on public.meetups
  for each row execute function public.meetups_word_filter();

-- After a meet-up is saved: put it in the review queue when its text hits a "review" term (it stays listed meanwhile).
create or replace function public.meetups_word_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hits text[];
begin
  if tg_op = 'UPDATE' and new.title is not distinct from old.title and new.venue is not distinct from old.venue then return null; end if;
  select array(select distinct x from (
      select jsonb_array_elements_text(public.word_filter_hits(new.title) -> 'review') as x
      union all select jsonb_array_elements_text(public.word_filter_hits(new.venue) -> 'review')) y order by x)
    into hits;
  if coalesce(array_length(hits, 1), 0) > 0 and not exists (
       select 1 from public.filter_reviews f where f.meetup_id = new.id and f.status = 'open' and f.title = new.title and f.venue = new.venue) then
    insert into public.filter_reviews (meetup_id, terms, title, venue) values (new.id, hits, new.title, new.venue);
  end if;
  return null;
end;
$$;
create trigger meetups_word_review after insert or update of title, venue on public.meetups
  for each row execute function public.meetups_word_review();


-- ---------------------------------------------------------------------------------------------------
-- Suspensions and bans, enforced in the meet-up functions and row-level security
-- ---------------------------------------------------------------------------------------------------
create or replace function public.community_sanctioned(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_uid is not null and exists (
    select 1 from public.community_sanctions s
    where s.lifted_at is null and s.kind in ('suspension', 'ban') and s.starts_at <= now()
      and (s.ends_at is null or s.ends_at > now())
      and (s.user_id = p_uid
           or (s.kind = 'ban' and s.email_hash is not null
               and s.email_hash = public.email_hash((select u.email from auth.users u where u.id = p_uid)))));
$$;

-- For policies: is the caller suspended or banned from meet-ups? (Takes no id, so nobody can ask about someone else.)
create or replace function public.i_am_sanctioned()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.community_sanctioned((select auth.uid()));
$$;

-- Replaces 0002's version: also refuses people who are suspended or banned, and first names the word filter blocks.
-- list_meetups, create_meetup and join_meetup all start with this.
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
  fname text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select first_name, adult_confirmed into p from public.profiles where id = uid;
  if not found or p.adult_confirmed is not true then raise exception 'adult_required'; end if;
  if nullif(btrim(p.first_name), '') is null then raise exception 'name_required'; end if;
  if public.community_sanctioned(uid) then raise exception 'meetups_suspended'; end if;
  fname := left(split_part(btrim(p.first_name), ' ', 1), 40);
  if public.word_filter_blocks(fname) then raise exception 'name_not_allowed'; end if;
  return fname;
end;
$$;

-- Organisers may edit their own meet-ups only while they are not suspended or banned.
drop policy "meetups: organiser edits own" on public.meetups;
create policy "meetups: organiser edits own" on public.meetups for update to authenticated
  using (organiser_id = (select auth.uid()) and not public.i_am_sanctioned())
  with check (organiser_id = (select auth.uid()) and not public.i_am_sanctioned());

-- Replaces 0002's versions: the same, and they record whether the report is about the meet-up or a person.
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
  insert into public.reports (reporter_id, meetup_id, reported_user_id, reason, note, kind)
    values (uid, p_meetup, org, p_reason, left(nullif(btrim(p_note), ''), 500), 'meetup');
end;
$$;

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
  insert into public.reports (reporter_id, meetup_id, reported_user_id, reason, note, kind)
    values (uid, p_meetup, target, p_reason, left(nullif(btrim(p_note), ''), 500), 'person');
end;
$$;

-- Replaces 0004's version: an admin may give an organisation more (or fewer) staff seats than its plan.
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
  if o.seats_override is not null then p.seats := o.seats_override; end if;
  return p;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- One deletion path for "Delete my account" (in the app and on www/delete-account.html) and for admins
-- ---------------------------------------------------------------------------------------------------
-- The body of 0001's delete_my_account(), for any account. Everything in 0002 to 0005 that belongs to the person goes
-- with auth.users through "on delete cascade"; records kept for safety (reports about them, sanctions, the audit log)
-- lose the link to the account (on delete set null, or no foreign key).
create or replace function public.delete_user_data(p_uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owned record;
  successor uuid;
begin
  if p_uid is null then raise exception 'not_signed_in'; end if;
  for owned in select m.household_id from public.household_members m where m.user_id = p_uid and m.role = 'owner' loop
    select m.user_id into successor from public.household_members m
      where m.household_id = owned.household_id and m.user_id <> p_uid
      order by m.joined_at limit 1;
    if successor is null then
      delete from public.households h where h.id = owned.household_id;
    else
      update public.household_members m set role = 'owner'
        where m.household_id = owned.household_id and m.user_id = successor;
    end if;
    successor := null;
  end loop;

  delete from public.waitlist w where lower(w.email) = (select lower(u.email) from auth.users u where u.id = p_uid);
  delete from public.household_invites i where i.created_by = p_uid;
  delete from public.household_members m where m.user_id = p_uid;
  delete from public.certificates c where c.user_id = p_uid;
  delete from public.progress p where p.user_id = p_uid;
  delete from public.consents c where c.user_id = p_uid;
  delete from public.profiles p where p.id = p_uid;
  delete from auth.users u where u.id = p_uid;
end;
$$;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  perform public.delete_user_data(auth.uid());
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- "Report a concern" (www/support.html): anyone, signed in or not
-- ---------------------------------------------------------------------------------------------------
-- Returns the reference to show the person. Rate limits: 5 a day per signed-in person, 3 an hour per contact email,
-- 60 an hour from people who are not signed in (all together). Errors: invalid_input, invalid_email,
-- too_many_reports, too_many_requests.
-- Cloudflare Turnstile: the page shows the widget when config.js has turnstileSiteKey AND concernUrl (a small Worker or
-- Edge Function that checks the token with Cloudflare, then calls this function with the service role). Without
-- concernUrl the page calls this function directly, and these rate limits are the only protection.
create or replace function public.submit_concern(p_category text, p_about text, p_details text, p_email text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  em text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  ref text;
begin
  if p_category is null or p_category not in ('meetup', 'person', 'safeguarding', 'animal_welfare', 'account', 'privacy', 'content', 'other')
     or char_length(btrim(coalesce(p_details, ''))) not between 10 and 2000 or char_length(coalesce(p_about, '')) > 200 then
    raise exception 'invalid_input';
  end if;
  if em is not null and (char_length(em) > 254 or em !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then raise exception 'invalid_email'; end if;
  if uid is not null and (select count(*) from public.concern_reports c where c.reporter_id = uid and c.created_at > now() - interval '1 day') >= 5 then
    raise exception 'too_many_reports';
  end if;
  if em is not null and (select count(*) from public.concern_reports c where lower(c.contact_email) = em and c.created_at > now() - interval '1 hour') >= 3 then
    raise exception 'too_many_reports';
  end if;
  if uid is null and (select count(*) from public.concern_reports c where c.reporter_id is null and c.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too_many_requests';
  end if;
  insert into public.concern_reports (reporter_id, category, about, details, contact_email)
    values (uid, p_category, nullif(btrim(coalesce(p_about, '')), ''), btrim(p_details), em)
    returning reference into ref;
  return ref;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Aggregate views for the dashboard. Counts only: no names, emails, ids or free text.
-- ---------------------------------------------------------------------------------------------------
create view public.admin_stats_signups_weekly as
  select date_trunc('week', u.created_at)::date as week, count(*)::integer as signups
  from auth.users u where u.created_at > now() - interval '26 weeks'
  group by 1 order by 1;

create view public.admin_stats_learning as
  select count(*)::integer as accounts_with_progress,
         count(*) filter (where p.state #>> '{onboard,done}' = 'true')::integer as starts,
         count(*) filter (where p.state #>> '{test,mc,passed}' = 'true' and p.state #>> '{test,hz,passed}' = 'true'
                                and p.state #>> '{test,rd,passed}' = 'true')::integer as completions
  from public.progress p;

create view public.admin_stats_certificates as
  select count(*)::integer as issued,
         count(*) filter (where not c.revoked)::integer as valid,
         count(*) filter (where c.revoked)::integer as revoked,
         count(*) filter (where c.issued_at > now() - interval '7 days')::integer as last_7_days
  from public.certificates c;

create view public.admin_stats_passes as
  select e.pass, e.source as channel,
         count(*) filter (where e.revoked_at is null)::integer as active,
         count(*) filter (where e.revoked_at is not null)::integer as revoked
  from public.entitlements e where not e.sandbox
  group by 1, 2 order by 1, 2;

create view public.admin_stats_partners as
  select o.verification as status, count(*)::integer as orgs from public.partner_orgs o group by 1 order by 1;

create view public.admin_stats_moderation as
  select (select count(*) from public.reports r where r.status = 'open')::integer as open_reports,
         (select min(r.created_at) from public.reports r where r.status = 'open') as oldest_open_report,
         (select count(*) from public.concern_reports c where c.status = 'open')::integer as open_concerns,
         (select min(c.created_at) from public.concern_reports c where c.status = 'open') as oldest_open_concern,
         (select count(*) from public.filter_reviews f where f.status = 'open')::integer as open_filter_reviews,
         (select count(*) from public.community_sanctions s where s.lifted_at is null and s.kind in ('suspension', 'ban')
            and (s.ends_at is null or s.ends_at > now()))::integer as active_sanctions,
         (select count(*) from public.meetups m where m.starts_at > now() and m.status = 'open' and not m.hidden)::integer as upcoming_meetups;


-- ---------------------------------------------------------------------------------------------------
-- Admin functions: the dashboard, the moderation queue and actions (moderator or admin)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator');
  return jsonb_build_object(
    'signups_weekly', (select coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb) from public.admin_stats_signups_weekly v),
    'learning', (select to_jsonb(v) from public.admin_stats_learning v),
    'certificates', (select to_jsonb(v) from public.admin_stats_certificates v),
    'passes', (select coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb) from public.admin_stats_passes v),
    'partners', (select coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb) from public.admin_stats_partners v),
    'moderation', (select to_jsonb(v) from public.admin_stats_moderation v));
end;
$$;

-- The first word of someone's first name, for moderators (never the full name or email).
create or replace function public.admin_first_name(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(split_part(btrim(coalesce(p.first_name, '')), ' ', 1), '') from public.profiles p where p.id = p_uid;
$$;

-- Context about a person for the moderation queue: first name, recent meet-ups, reports about them, sanctions.
create or replace function public.admin_person_context(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_uid is null then null else jsonb_build_object(
    'id', p_uid,
    'first_name', public.admin_first_name(p_uid),
    'deleted', not exists (select 1 from auth.users u where u.id = p_uid),
    'recent_meetups', (select coalesce(jsonb_agg(x order by x.starts_at desc), '[]'::jsonb) from (
        select m.id, m.title, m.area, m.starts_at, m.status, m.hidden, (m.organiser_id = p_uid) as organiser
        from public.meetups m
        where m.organiser_id = p_uid or exists (select 1 from public.meetup_attendees a where a.meetup_id = m.id and a.user_id = p_uid)
        order by m.starts_at desc limit 5) x),
    'reports_about', (select count(*) from public.reports r where r.reported_user_id = p_uid),
    'open_reports_about', (select count(*) from public.reports r where r.reported_user_id = p_uid and r.status = 'open'),
    'sanctions', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'reason', s.reason, 'starts_at', s.starts_at,
                    'ends_at', s.ends_at, 'lifted_at', s.lifted_at) order by s.created_at desc), '[]'::jsonb)
                  from public.community_sanctions s where s.user_id = p_uid),
    'suspended', public.community_sanctioned(p_uid)) end;
$$;

-- The moderation queue: reports with their context, oldest first. p_status: 'open' (default), 'closed' or 'all'.
create or replace function public.admin_report_queue(p_status text default 'open', p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator');
  return (select coalesce(jsonb_agg(q.j order by q.created_at), '[]'::jsonb) from (
    select r.created_at, jsonb_build_object(
      'id', r.id, 'kind', coalesce(r.kind, case when r.meetup_id is null then 'person' else 'meetup' end),
      'reason', r.reason, 'note', r.note, 'status', r.status, 'resolution', r.resolution, 'created_at', r.created_at,
      'resolved_at', r.resolved_at,
      'note_filter', case when r.note is null then null else public.word_filter_hits(r.note) end,
      'reporter', jsonb_build_object('first_name', public.admin_first_name(r.reporter_id),
                                     'reports_sent_30_days', (select count(*) from public.reports x where x.reporter_id = r.reporter_id and x.created_at > now() - interval '30 days')),
      'meetup', (select jsonb_build_object('id', m.id, 'title', m.title, 'format', m.format, 'starts_at', m.starts_at,
                   'duration_minutes', m.duration_minutes, 'venue', m.venue, 'area', m.area, 'status', m.status, 'hidden', m.hidden,
                   'max_people', m.max_people, 'going', (select count(*) from public.meetup_attendees a where a.meetup_id = m.id),
                   'organiser_first_name', public.admin_first_name(m.organiser_id))
                 from public.meetups m where m.id = r.meetup_id),
      'reported', public.admin_person_context(r.reported_user_id),
      'other_open_reports_same_meetup', (select count(*) from public.reports x where x.meetup_id = r.meetup_id and x.id <> r.id and x.status = 'open'),
      'notes', (select coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'note', n.note, 'created_at', n.created_at,
                  'author', (select u.email from auth.users u where u.id = n.author_id)) order by n.created_at), '[]'::jsonb)
                from public.moderation_notes n where n.report_id = r.id)) as j
    from public.reports r
    where (coalesce(p_status, 'open') = 'all' or (p_status = 'open' and r.status = 'open') or (p_status = 'closed' and r.status <> 'open'))
    order by r.created_at
    limit greatest(1, least(coalesce(p_limit, 100), 500))) q);
end;
$$;

-- Warn, suspend (p_days, 1 to 365) or ban someone from meet-ups. A suspension or ban also cancels their upcoming
-- meet-ups (attendees then see them as cancelled) and takes them out of upcoming meet-ups they joined.
-- A ban needs p_confirm = 'BAN'. Returns the sanction id. Errors: not_admin, reason_required, invalid_input,
-- confirm_required, user_not_found.
create or replace function public.admin_sanction_user(p_user uuid, p_kind text, p_reason text, p_days integer default null,
                                                     p_confirm text default null, p_report uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  sid uuid;
begin
  perform public.require_admin('moderator', p_reason);
  if p_kind is null or p_kind not in ('warning', 'suspension', 'ban') then raise exception 'invalid_input'; end if;
  if p_kind = 'suspension' and (p_days is null or p_days not between 1 and 365) then raise exception 'invalid_input'; end if;
  if p_kind = 'ban' and coalesce(p_confirm, '') <> 'BAN' then raise exception 'confirm_required'; end if;
  if not exists (select 1 from auth.users u where u.id = p_user) then raise exception 'user_not_found'; end if;
  if p_user = auth.uid() then raise exception 'not_allowed'; end if;
  insert into public.community_sanctions (user_id, email_hash, kind, reason, report_id, ends_at, created_by)
    values (p_user, case when p_kind = 'ban' then public.email_hash((select u.email from auth.users u where u.id = p_user)) end,
            p_kind, btrim(p_reason), p_report, case when p_kind = 'suspension' then now() + make_interval(days => p_days) end, auth.uid())
    returning id into sid;
  if p_kind in ('suspension', 'ban') then
    update public.meetups m set status = 'cancelled' where m.organiser_id = p_user and m.status = 'open' and m.starts_at > now();
    delete from public.meetup_attendees a using public.meetups m
      where a.meetup_id = m.id and a.user_id = p_user and m.starts_at > now() and m.organiser_id <> p_user;
  end if;
  insert into public.moderation_actions (action, report_id, target_user_id, sanction_id, reason, actor_id)
    values (case p_kind when 'warning' then 'warn' when 'suspension' then 'suspend' else 'ban' end, p_report, p_user, sid, btrim(p_reason), auth.uid());
  perform public.admin_log('sanction_' || p_kind, 'user', p_user::text, p_reason,
                           jsonb_build_object('days', p_days, 'report', p_report, 'sanction', sid));
  return sid;
end;
$$;

-- Lift a suspension or ban early, for example after an appeal.
create or replace function public.admin_lift_sanction(p_sanction uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.community_sanctions%rowtype;
begin
  perform public.require_admin('moderator', p_reason);
  select * into s from public.community_sanctions x where x.id = p_sanction for update;
  if not found or s.lifted_at is not null then raise exception 'not_found'; end if;
  update public.community_sanctions x set lifted_at = now(), lifted_by = auth.uid(), lift_reason = btrim(p_reason) where x.id = p_sanction;
  insert into public.moderation_actions (action, target_user_id, sanction_id, reason, actor_id) values ('lift', s.user_id, p_sanction, btrim(p_reason), auth.uid());
  perform public.admin_log('sanction_lifted', 'user', s.user_id::text, p_reason, jsonb_build_object('sanction', p_sanction, 'kind', s.kind));
end;
$$;

-- Hide (or show again) a meet-up. Hidden meet-ups disappear from every list except the organiser's, and nobody new can join.
create or replace function public.admin_hide_meetup(p_meetup uuid, p_hidden boolean, p_reason text, p_report uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator', p_reason);
  if p_hidden is null then raise exception 'invalid_input'; end if;
  update public.meetups m set hidden = p_hidden where m.id = p_meetup;
  if not found then raise exception 'meetup_not_found'; end if;
  insert into public.moderation_actions (action, report_id, meetup_id, target_user_id, reason, actor_id)
    values (case when p_hidden then 'hide_meetup' else 'unhide_meetup' end, p_report, p_meetup,
            (select m.organiser_id from public.meetups m where m.id = p_meetup), btrim(p_reason), auth.uid());
  perform public.admin_log(case when p_hidden then 'meetup_hidden' else 'meetup_unhidden' end, 'meetup', p_meetup::text, p_reason,
                           jsonb_build_object('report', p_report));
end;
$$;

-- Act on a report: 'hide_meetup', 'warn', 'suspend' (p_days), 'ban' (p_confirm 'BAN') or 'dismiss'. Closes the report
-- (dismissed reports become 'reviewed', the others 'actioned'). Errors as above, plus not_found and already_closed.
create or replace function public.admin_report_action(p_report uuid, p_action text, p_reason text, p_days integer default null, p_confirm text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reports%rowtype;
  res text;
begin
  perform public.require_admin('moderator', p_reason);
  select * into r from public.reports x where x.id = p_report for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'open' then raise exception 'already_closed'; end if;
  if p_action = 'hide_meetup' then
    if r.meetup_id is null then raise exception 'meetup_not_found'; end if;
    perform public.admin_hide_meetup(r.meetup_id, true, p_reason, p_report);
    res := 'hidden';
  elsif p_action in ('warn', 'suspend', 'ban') then
    if r.reported_user_id is null then raise exception 'user_not_found'; end if;
    perform public.admin_sanction_user(r.reported_user_id, case p_action when 'warn' then 'warning' when 'suspend' then 'suspension' else 'ban' end,
                                       p_reason, p_days, p_confirm, p_report);
    res := case p_action when 'warn' then 'warned' when 'suspend' then 'suspended' else 'banned' end;
  elsif p_action = 'dismiss' then
    insert into public.moderation_actions (action, report_id, meetup_id, target_user_id, reason, actor_id)
      values ('dismiss', p_report, r.meetup_id, r.reported_user_id, btrim(p_reason), auth.uid());
    res := 'dismissed';
  else
    raise exception 'invalid_input';
  end if;
  update public.reports x set status = case when res = 'dismissed' then 'reviewed' else 'actioned' end,
    resolution = res, resolved_at = now(), resolved_by = auth.uid() where x.id = p_report;
  perform public.admin_log('report_' || res, 'report', p_report::text, p_reason, jsonb_build_object('action', p_action, 'days', p_days));
end;
$$;

-- A moderator's note on a report or a concern (p_kind 'report' or 'concern'); 'escalation' notes record a referral
-- (police, RSPCA, safeguarding...).
create or replace function public.admin_add_note(p_kind text, p_id uuid, p_note text, p_note_kind text default 'note')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator', p_note);
  if coalesce(p_note_kind, 'note') not in ('note', 'escalation') or char_length(btrim(p_note)) > 2000 then raise exception 'invalid_input'; end if;
  if p_kind = 'report' then
    if not exists (select 1 from public.reports r where r.id = p_id) then raise exception 'not_found'; end if;
    insert into public.moderation_notes (report_id, author_id, kind, note) values (p_id, auth.uid(), coalesce(p_note_kind, 'note'), btrim(p_note));
  elsif p_kind = 'concern' then
    if not exists (select 1 from public.concern_reports c where c.id = p_id) then raise exception 'not_found'; end if;
    insert into public.moderation_notes (concern_id, author_id, kind, note) values (p_id, auth.uid(), coalesce(p_note_kind, 'note'), btrim(p_note));
  else
    raise exception 'invalid_input';
  end if;
  perform public.admin_log(case when p_note_kind = 'escalation' then 'escalation_recorded' else 'note_added' end, p_kind, p_id::text, p_note, '{}'::jsonb);
end;
$$;

-- A person's email address, so a moderator can write to them (a warning, the outcome of an appeal). Recorded.
create or replace function public.admin_contact_email(p_user uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  em text;
begin
  perform public.require_admin('moderator', p_reason);
  select u.email into em from auth.users u where u.id = p_user;
  if em is null then raise exception 'user_not_found'; end if;
  perform public.admin_log('contact_email_viewed', 'user', p_user::text, p_reason, '{}'::jsonb);
  return em;
end;
$$;

-- Concerns from www/support.html, oldest first.
create or replace function public.admin_concerns(p_status text default 'open')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'reference', c.reference, 'category', c.category, 'about', c.about,
      'details', c.details, 'contact_email', c.contact_email, 'signed_in', c.reporter_id is not null, 'status', c.status,
      'created_at', c.created_at, 'resolved_at', c.resolved_at,
      'notes', (select coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'note', n.note, 'created_at', n.created_at,
                  'author', (select u.email from auth.users u where u.id = n.author_id)) order by n.created_at), '[]'::jsonb)
                from public.moderation_notes n where n.concern_id = c.id)) order by c.created_at), '[]'::jsonb)
    from public.concern_reports c
    where coalesce(p_status, 'open') = 'all' or (p_status = 'open' and c.status = 'open') or (p_status = 'closed' and c.status <> 'open'));
end;
$$;

-- Close a concern: 'actioned' (something was done) or 'reviewed' (nothing to do).
create or replace function public.admin_concern_action(p_concern uuid, p_status text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator', p_reason);
  if p_status is null or p_status not in ('actioned', 'reviewed') then raise exception 'invalid_input'; end if;
  update public.concern_reports c set status = p_status, resolved_at = now(), resolved_by = auth.uid() where c.id = p_concern and c.status = 'open';
  if not found then raise exception 'not_found'; end if;
  insert into public.moderation_actions (action, concern_id, reason, actor_id) values ('concern_' || p_status, p_concern, btrim(p_reason), auth.uid());
  perform public.admin_log('concern_' || p_status, 'concern', p_concern::text, p_reason, '{}'::jsonb);
end;
$$;

-- Meet-ups waiting for a moderator because their text hit a "review" term.
create or replace function public.admin_filter_queue(p_status text default 'open')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'meetup_id', f.meetup_id, 'terms', to_jsonb(f.terms), 'title', f.title,
      'venue', f.venue, 'status', f.status, 'created_at', f.created_at,
      'meetup', (select jsonb_build_object('area', m.area, 'starts_at', m.starts_at, 'format', m.format, 'hidden', m.hidden, 'status', m.status,
                   'organiser', public.admin_person_context(m.organiser_id)) from public.meetups m where m.id = f.meetup_id))
      order by f.created_at), '[]'::jsonb)
    from public.filter_reviews f
    where coalesce(p_status, 'open') = 'all' or f.status = coalesce(p_status, 'open'));
end;
$$;

-- 'approve' (fine, leave it listed) or 'hide' (hide the meet-up).
create or replace function public.admin_filter_decision(p_review uuid, p_decision text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.filter_reviews%rowtype;
begin
  perform public.require_admin('moderator', p_reason);
  if p_decision is null or p_decision not in ('approve', 'hide') then raise exception 'invalid_input'; end if;
  select * into f from public.filter_reviews x where x.id = p_review and x.status = 'open' for update;
  if not found then raise exception 'not_found'; end if;
  if p_decision = 'hide' then update public.meetups m set hidden = true where m.id = f.meetup_id; end if;
  update public.filter_reviews x set status = case when p_decision = 'hide' then 'hidden' else 'approved' end,
    resolved_at = now(), resolved_by = auth.uid() where x.id = p_review;
  insert into public.moderation_actions (action, meetup_id, target_user_id, reason, actor_id)
    values (case when p_decision = 'hide' then 'filter_hidden' else 'filter_approved' end, f.meetup_id,
            (select m.organiser_id from public.meetups m where m.id = f.meetup_id), btrim(p_reason), auth.uid());
  perform public.admin_log('filter_' || p_decision, 'meetup', f.meetup_id::text, p_reason, jsonb_build_object('terms', to_jsonb(f.terms)));
end;
$$;

-- Try the filter on some text, and list the terms (moderators).
create or replace function public.admin_word_filter_test(p_text text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator');
  return public.word_filter_hits(left(p_text, 2000)) || jsonb_build_object('normalised', btrim(public.wf_normalise(left(p_text, 2000))));
end;
$$;

create or replace function public.admin_word_filter_terms()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('moderator');
  return (select coalesce(jsonb_agg(jsonb_build_object('term', w.term, 'action', w.action, 'category', w.category, 'source', w.source)
                                    order by w.action, w.category, w.term), '[]'::jsonb) from public.word_filter_terms w);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Admin functions: partners (admin only)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_partner_orgs(p_status text default 'pending')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'type', o.type, 'area', o.area, 'website', o.website,
      'reg_number', o.reg_number, 'verification', o.verification, 'verification_note', o.verification_note, 'verified_at', o.verified_at,
      'plan', o.plan, 'plan_until', o.plan_until, 'seats_override', o.seats_override, 'created_at', o.created_at,
      'staff', (select count(*) from public.partner_members m where m.org_id = o.id),
      'invites', (select count(*) from public.partner_invites i where i.org_id = o.id),
      'owner_first_name', (select public.admin_first_name(m.user_id) from public.partner_members m where m.org_id = o.id and m.role = 'owner'
                           order by m.joined_at limit 1),
      'owner_email', (select u.email from public.partner_members m join auth.users u on u.id = m.user_id
                      where m.org_id = o.id and m.role = 'owner' order by m.joined_at limit 1))
      order by o.created_at), '[]'::jsonb)
    from public.partner_orgs o
    where coalesce(p_status, 'pending') = 'all' or o.verification = coalesce(p_status, 'pending'));
end;
$$;

-- Verify or reject (or set back to pending). p_note is shown to the organisation (needed when rejecting); p_reason is for
-- the audit log. Recorded in partner_audit by 0004's trigger, and in admin_audit.
create or replace function public.admin_partner_verify(p_org uuid, p_status text, p_reason text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  if p_status is null or p_status not in ('pending', 'verified', 'rejected') or char_length(coalesce(p_note, '')) > 500 then raise exception 'invalid_input'; end if;
  if p_status = 'rejected' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'note_required'; end if;
  update public.partner_orgs o set verification = p_status,
    verification_note = case when p_status = 'verified' then null else nullif(btrim(coalesce(p_note, '')), '') end
    where o.id = p_org;
  if not found then raise exception 'not_found'; end if;
  perform public.admin_log('partner_' || p_status, 'partner_org', p_org::text, p_reason, jsonb_build_object('note', p_note));
end;
$$;

-- Change an organisation's plan, end date and (optionally) its staff seats. p_seats null means "the plan's seats".
create or replace function public.admin_partner_plan(p_org uuid, p_plan text, p_until date, p_seats integer, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  if not exists (select 1 from public.partner_plans p where p.id = p_plan) or (p_seats is not null and p_seats not between 1 and 1000) then
    raise exception 'invalid_input';
  end if;
  update public.partner_orgs o set plan = p_plan, plan_until = p_until, seats_override = p_seats where o.id = p_org;
  if not found then raise exception 'not_found'; end if;
  perform public.admin_log('partner_plan_changed', 'partner_org', p_org::text, p_reason,
                           jsonb_build_object('plan', p_plan, 'until', p_until, 'seats', p_seats));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Admin functions: people and data requests (admin only)
-- ---------------------------------------------------------------------------------------------------
-- Look someone up by email. Recorded, with the reason (for example a support ticket or a data request reference).
create or replace function public.admin_find_user(p_email text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  perform public.require_admin('admin', p_reason);
  select x.id, x.email, x.created_at, x.last_sign_in_at into u from auth.users x where lower(x.email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  perform public.admin_log('user_lookup', 'user', coalesce(u.id::text, 'not_found'), p_reason, jsonb_build_object('found', u.id is not null));
  if u.id is null then return null; end if;
  return jsonb_build_object(
    'id', u.id, 'email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at,
    'is_admin', exists (select 1 from public.admin_users a where a.user_id = u.id),
    'profile', (select jsonb_build_object('first_name', p.first_name, 'nation', p.nation, 'plans_when', p.plans_when, 'adult_confirmed', p.adult_confirmed)
                from public.profiles p where p.id = u.id),
    'progress_updated_at', (select p.updated_at from public.progress p where p.user_id = u.id),
    'entitlements', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'pass', e.pass, 'source', e.source, 'source_ref', e.source_ref,
                       'market', e.market, 'granted_at', e.granted_at, 'revoked_at', e.revoked_at, 'revoke_reason', e.revoke_reason, 'sandbox', e.sandbox)
                       order by e.granted_at), '[]'::jsonb) from public.entitlements e where e.user_id = u.id),
    'certificates', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'issued_at', c.issued_at, 'revoked', c.revoked,
                       'revoked_at', c.revoked_at, 'revoke_reason', c.revoke_reason) order by c.issued_at), '[]'::jsonb)
                     from public.certificates c where c.user_id = u.id),
    'partner_staff', (select coalesce(jsonb_agg(jsonb_build_object('org', o.name, 'org_id', o.id, 'role', m.role, 'verification', o.verification)), '[]'::jsonb)
                      from public.partner_members m join public.partner_orgs o on o.id = m.org_id where m.user_id = u.id),
    'partner_groups', (select coalesce(jsonb_agg(jsonb_build_object('org', o.name, 'org_id', o.id, 'sharing', c.sharing, 'joined_at', c.joined_at)), '[]'::jsonb)
                       from public.cohort_memberships c join public.partner_orgs o on o.id = c.org_id where c.user_id = u.id),
    'households', (select count(*) from public.household_members m where m.user_id = u.id),
    'meetups', jsonb_build_object(
      'organised', (select count(*) from public.meetups m where m.organiser_id = u.id),
      'joined', (select count(*) from public.meetup_attendees a join public.meetups m on m.id = a.meetup_id where a.user_id = u.id and m.organiser_id <> u.id),
      'reports_made', (select count(*) from public.reports r where r.reporter_id = u.id),
      'reports_about', (select count(*) from public.reports r where r.reported_user_id = u.id),
      'blocks_made', (select count(*) from public.blocks b where b.blocker_id = u.id),
      'blocked_by', (select count(*) from public.blocks b where b.blocked_id = u.id)),
    'sanctions', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'reason', s.reason, 'starts_at', s.starts_at,
                    'ends_at', s.ends_at, 'lifted_at', s.lifted_at) order by s.created_at desc), '[]'::jsonb)
                  from public.community_sanctions s where s.user_id = u.id),
    'suspended', public.community_sanctioned(u.id));
end;
$$;

-- Revoke a certificate (it then shows as not valid when checked). p_confirm must be the certificate code.
create or replace function public.admin_revoke_certificate(p_code text, p_reason text, p_confirm text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := public.normalise_code(p_code);
begin
  perform public.require_admin('admin', p_reason);
  if public.normalise_code(p_confirm) is distinct from c or c = '' then raise exception 'confirm_required'; end if;
  update public.certificates x set revoked = true, revoked_at = now(), revoke_reason = left(btrim(p_reason), 500) where x.code = c and not x.revoked;
  if not found then raise exception 'not_found'; end if;
  perform public.admin_log('certificate_revoked', 'certificate', c, p_reason, '{}'::jsonb);
end;
$$;

-- Grant a pass by hand (support: a goodwill pass, or fixing a purchase that did not arrive). Recorded as source 'admin'.
create or replace function public.admin_grant_pass(p_user uuid, p_pass text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  eid uuid;
begin
  perform public.require_admin('admin', p_reason);
  if p_pass is null or p_pass not in ('learner', 'household') then raise exception 'invalid_input'; end if;
  if not exists (select 1 from auth.users u where u.id = p_user) then raise exception 'user_not_found'; end if;
  insert into public.entitlements (user_id, pass, source, source_ref) values (p_user, p_pass, 'admin', 'admin:' || gen_random_uuid()::text)
    returning id into eid;
  perform public.admin_log('pass_granted', 'user', p_user::text, p_reason, jsonb_build_object('pass', p_pass, 'entitlement', eid));
  return eid;
end;
$$;

-- Revoke a pass (support refunds; Stripe and store refunds are revoked automatically by the payments Worker).
-- p_confirm must be 'REVOKE'. A refund itself is made in Stripe; this only removes access.
create or replace function public.admin_revoke_pass(p_entitlement uuid, p_reason text, p_confirm text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.entitlements%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if coalesce(p_confirm, '') <> 'REVOKE' then raise exception 'confirm_required'; end if;
  update public.entitlements x set revoked_at = now(), revoke_reason = 'admin' where x.id = p_entitlement and x.revoked_at is null
    returning * into e;
  if not found then raise exception 'not_found'; end if;
  perform public.admin_log('pass_revoked', 'user', coalesce(e.user_id::text, ''), p_reason,
                           jsonb_build_object('pass', e.pass, 'source', e.source, 'entitlement', e.id));
end;
$$;

-- Everything stored about a person, for a subject access request (UK GDPR article 15). Recorded.
-- Reports about them are included with the reason and date only: never who made them or the reporter's note (third-party
-- data; see docs/moderation-policy.md).
create or replace function public.admin_export_user(p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
  out jsonb;
begin
  perform public.require_admin('admin', p_reason);
  select x.id, x.email, x.created_at, x.last_sign_in_at into u from auth.users x where x.id = p_user;
  if u.id is null then raise exception 'user_not_found'; end if;
  out := jsonb_build_object(
    'export', jsonb_build_object('format', 'trial-run-subject-access-v1', 'created_at', now(), 'account_id', u.id),
    'account', jsonb_build_object('email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at),
    'profile', (select to_jsonb(p) - 'id' from public.profiles p where p.id = u.id),
    'consents', (select coalesce(jsonb_agg(to_jsonb(c) - 'user_id' order by c.created_at), '[]'::jsonb) from public.consents c where c.user_id = u.id),
    'progress', (select jsonb_build_object('updated_at', p.updated_at, 'client_version', p.client_version, 'state', p.state) from public.progress p where p.user_id = u.id),
    'households', (select coalesce(jsonb_agg(jsonb_build_object('household', h.name, 'role', m.role, 'display_name', m.display_name, 'joined_at', m.joined_at)), '[]'::jsonb)
                   from public.household_members m join public.households h on h.id = m.household_id where m.user_id = u.id),
    'household_invites_created', (select count(*) from public.household_invites i where i.created_by = u.id),
    'certificates', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'first_name', c.first_name, 'nation', c.nation, 'parts', c.parts,
                       'issued_at', c.issued_at, 'revoked', c.revoked, 'revoked_at', c.revoked_at)), '[]'::jsonb) from public.certificates c where c.user_id = u.id),
    'waitlist', (select coalesce(jsonb_agg(to_jsonb(w) - 'id' order by w.created_at), '[]'::jsonb) from public.waitlist w where lower(w.email) = lower(u.email)),
    'meetups_organised', (select coalesce(jsonb_agg(jsonb_build_object('title', m.title, 'format', m.format, 'starts_at', m.starts_at, 'duration_minutes', m.duration_minutes,
                            'venue', m.venue, 'area', m.area, 'max_people', m.max_people, 'status', m.status, 'hidden', m.hidden, 'created_at', m.created_at)), '[]'::jsonb)
                          from public.meetups m where m.organiser_id = u.id),
    'meetups_joined', (select coalesce(jsonb_agg(jsonb_build_object('title', m.title, 'starts_at', m.starts_at, 'area', m.area, 'first_name_shown', a.first_name,
                         'joined_at', a.joined_at)), '[]'::jsonb)
                       from public.meetup_attendees a join public.meetups m on m.id = a.meetup_id where a.user_id = u.id and m.organiser_id <> u.id),
    'reports_made', (select coalesce(jsonb_agg(jsonb_build_object('reason', r.reason, 'note', r.note, 'kind', r.kind, 'status', r.status, 'created_at', r.created_at)), '[]'::jsonb)
                     from public.reports r where r.reporter_id = u.id),
    'reports_about_them', (select coalesce(jsonb_agg(jsonb_build_object('reason', r.reason, 'status', r.status, 'resolution', r.resolution, 'created_at', r.created_at)), '[]'::jsonb)
                           from public.reports r where r.reported_user_id = u.id),
    'blocks_made', (select count(*) from public.blocks b where b.blocker_id = u.id),
    'concerns_submitted', (select coalesce(jsonb_agg(jsonb_build_object('reference', c.reference, 'category', c.category, 'about', c.about, 'details', c.details,
                             'status', c.status, 'created_at', c.created_at)), '[]'::jsonb) from public.concern_reports c where c.reporter_id = u.id),
    'sanctions', (select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'reason', s.reason, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'lifted_at', s.lifted_at)), '[]'::jsonb)
                  from public.community_sanctions s where s.user_id = u.id),
    'entitlements', (select coalesce(jsonb_agg(jsonb_build_object('pass', e.pass, 'source', e.source, 'market', e.market, 'granted_at', e.granted_at, 'revoked_at', e.revoked_at)), '[]'::jsonb)
                     from public.entitlements e where e.user_id = u.id),
    'partner_staff', (select coalesce(jsonb_agg(jsonb_build_object('org', o.name, 'role', m.role, 'display_name', m.display_name, 'joined_at', m.joined_at)), '[]'::jsonb)
                      from public.partner_members m join public.partner_orgs o on o.id = m.org_id where m.user_id = u.id),
    'partner_groups', (select coalesce(jsonb_agg(jsonb_build_object('org', o.name, 'joined_at', c.joined_at, 'sharing', c.sharing, 'stops_done', c.stops_done,
                         'test_parts', c.test_parts, 'certificate_code', c.certificate_code)), '[]'::jsonb)
                       from public.cohort_memberships c join public.partner_orgs o on o.id = c.org_id where c.user_id = u.id),
    'partner_consents', (select coalesce(jsonb_agg(jsonb_build_object('org', c.org_name, 'granted', c.granted, 'wording', c.wording, 'version', c.wording_version,
                           'created_at', c.created_at) order by c.created_at), '[]'::jsonb) from public.partner_consents c where c.user_id = u.id));
  perform public.admin_log('data_exported', 'user', p_user::text, p_reason, '{}'::jsonb);
  return out;
end;
$$;

-- Delete someone's account through the same path as "Delete my account". p_confirm_email must be their email address.
-- Admins cannot be deleted here (remove them from admin_users first), and nobody can delete themselves here.
create or replace function public.admin_delete_user(p_user uuid, p_reason text, p_confirm_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  em text;
begin
  perform public.require_admin('admin', p_reason);
  select u.email into em from auth.users u where u.id = p_user;
  if em is null then raise exception 'user_not_found'; end if;
  if lower(btrim(coalesce(p_confirm_email, ''))) <> lower(em) then raise exception 'confirm_required'; end if;
  if p_user = auth.uid() or exists (select 1 from public.admin_users a where a.user_id = p_user) then raise exception 'not_allowed'; end if;
  perform public.admin_log('account_deleted', 'user', p_user::text, p_reason, '{}'::jsonb);
  perform public.delete_user_data(p_user);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Admin functions: waitlist, exports and the audit log (admin only)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_waitlist(p_consented_only boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  perform public.admin_log('waitlist_viewed', 'waitlist', null, 'Viewed in the admin console', jsonb_build_object('consented_only', coalesce(p_consented_only, false)));
  return (select coalesce(jsonb_agg(jsonb_build_object('email', w.email, 'first_name', w.first_name, 'nation', w.nation, 'plans_when', w.plans_when,
      'marketing_consent', w.marketing_consent, 'created_at', w.created_at) order by w.created_at desc), '[]'::jsonb)
    from public.waitlist w where not coalesce(p_consented_only, false) or w.marketing_consent);
end;
$$;

-- Records a download made in the console (the CSV itself is made in the browser).
create or replace function public.admin_log_export(p_kind text, p_rows integer, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  if p_kind is null or p_kind not in ('waitlist_csv', 'audit_csv', 'subject_access_json') then raise exception 'invalid_input'; end if;
  perform public.admin_log('export_' || p_kind, 'export', p_kind, p_reason, jsonb_build_object('rows', p_rows));
end;
$$;

create or replace function public.admin_audit_log(p_limit integer default 200, p_target text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc), '[]'::jsonb) from (
    select a.id, a.actor_email, a.actor_role, a.action, a.target_type, a.target_id, a.reason, a.detail, a.created_at
    from public.admin_audit a where p_target is null or a.target_id = p_target
    order by a.id desc limit greatest(1, least(coalesce(p_limit, 200), 1000))) x);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------------------------------
alter table public.admin_users         enable row level security;
alter table public.admin_audit         enable row level security;
alter table public.concern_reports     enable row level security;
alter table public.moderation_notes    enable row level security;
alter table public.community_sanctions enable row level security;
alter table public.moderation_actions  enable row level security;
alter table public.word_filter_terms   enable row level security;
alter table public.filter_reviews      enable row level security;

-- admin_users: no policies. Nobody reads or writes it through the API; my_admin_role() answers for the caller only.
-- Admins (either role) may read the moderation record directly; everything else goes through the functions above.
create policy "audit: admins read"          on public.admin_audit         for select to authenticated using (public.is_admin());
create policy "concerns: admins read"       on public.concern_reports     for select to authenticated using (public.is_admin());
create policy "notes: admins read"          on public.moderation_notes    for select to authenticated using (public.is_admin());
create policy "actions: admins read"        on public.moderation_actions  for select to authenticated using (public.is_admin());
create policy "filter reviews: admins read" on public.filter_reviews      for select to authenticated using (public.is_admin());
create policy "word filter: admins read"    on public.word_filter_terms   for select to authenticated using (public.is_admin());
-- People can see their own warnings, suspensions and bans (so the app can say why, and until when); admins see all.
create policy "sanctions: own or admin"     on public.community_sanctions for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());


-- ---------------------------------------------------------------------------------------------------
-- Table and function permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.admin_users, public.admin_audit, public.concern_reports, public.moderation_notes, public.community_sanctions,
              public.moderation_actions, public.word_filter_terms, public.filter_reviews
  from anon, authenticated;
revoke all on public.admin_stats_signups_weekly, public.admin_stats_learning, public.admin_stats_certificates, public.admin_stats_passes,
              public.admin_stats_partners, public.admin_stats_moderation
  from public, anon, authenticated;

grant select on public.admin_audit, public.concern_reports, public.moderation_notes, public.moderation_actions,
                public.word_filter_terms, public.filter_reviews to authenticated;   -- admins only, by policy
-- Not email_hash: nobody reads that through the API.
grant select (id, user_id, kind, reason, starts_at, ends_at, created_at, lifted_at) on public.community_sanctions to authenticated;

revoke execute on function public.admin_audit_append_only(), public.my_admin_role(), public.is_admin(), public.require_admin(text, text),
  public.admin_log(text, text, text, text, jsonb), public.email_hash(text), public.wf_normalise(text), public.word_filter_hits(text),
  public.word_filter_blocks(text), public.meetups_word_filter(), public.meetups_word_review(), public.community_sanctioned(uuid),
  public.i_am_sanctioned(), public.delete_user_data(uuid), public.submit_concern(text, text, text, text),
  public.admin_dashboard(), public.admin_first_name(uuid), public.admin_person_context(uuid), public.admin_report_queue(text, integer),
  public.admin_sanction_user(uuid, text, text, integer, text, uuid), public.admin_lift_sanction(uuid, text),
  public.admin_hide_meetup(uuid, boolean, text, uuid), public.admin_report_action(uuid, text, text, integer, text),
  public.admin_add_note(text, uuid, text, text), public.admin_contact_email(uuid, text), public.admin_concerns(text),
  public.admin_concern_action(uuid, text, text), public.admin_filter_queue(text), public.admin_filter_decision(uuid, text, text),
  public.admin_word_filter_test(text), public.admin_word_filter_terms(), public.admin_partner_orgs(text),
  public.admin_partner_verify(uuid, text, text, text), public.admin_partner_plan(uuid, text, date, integer, text),
  public.admin_find_user(text, text), public.admin_revoke_certificate(text, text, text), public.admin_grant_pass(uuid, text, text),
  public.admin_revoke_pass(uuid, text, text), public.admin_export_user(uuid, text), public.admin_delete_user(uuid, text, text),
  public.admin_waitlist(boolean), public.admin_log_export(text, integer, text), public.admin_audit_log(integer, text)
  from public, anon, authenticated;
-- The replaced functions keep the grants 0001 to 0004 gave them (create or replace keeps privileges).

grant execute on function public.my_admin_role()                    to authenticated;
grant execute on function public.is_admin()                         to authenticated;   -- used by policies
grant execute on function public.i_am_sanctioned()                  to authenticated;   -- used by policies
grant execute on function public.submit_concern(text, text, text, text) to anon, authenticated;
-- Every admin_* function checks admin_users itself, so these grants only let an admin's own session in.
grant execute on function public.admin_dashboard(), public.admin_report_queue(text, integer),
  public.admin_sanction_user(uuid, text, text, integer, text, uuid), public.admin_lift_sanction(uuid, text),
  public.admin_hide_meetup(uuid, boolean, text, uuid), public.admin_report_action(uuid, text, text, integer, text),
  public.admin_add_note(text, uuid, text, text), public.admin_contact_email(uuid, text), public.admin_concerns(text),
  public.admin_concern_action(uuid, text, text), public.admin_filter_queue(text), public.admin_filter_decision(uuid, text, text),
  public.admin_word_filter_test(text), public.admin_word_filter_terms(), public.admin_partner_orgs(text),
  public.admin_partner_verify(uuid, text, text, text), public.admin_partner_plan(uuid, text, date, integer, text),
  public.admin_find_user(text, text), public.admin_revoke_certificate(text, text, text), public.admin_grant_pass(uuid, text, text),
  public.admin_revoke_pass(uuid, text, text), public.admin_export_user(uuid, text), public.admin_delete_user(uuid, text, text),
  public.admin_waitlist(boolean), public.admin_log_export(text, integer, text), public.admin_audit_log(integer, text)
  to authenticated;
-- wf_normalise, word_filter_hits, word_filter_blocks, community_sanctioned, delete_user_data, admin_log, require_admin and
-- the trigger functions: nobody through the API. They run inside the functions and triggers above.
