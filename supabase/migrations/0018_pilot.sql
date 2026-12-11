-- Trial Run: the pilot kit (flags.pilot) for the closed pilot: invite codes that put an account in a cohort, "Send
-- feedback" from the app, and the admin console's weekly Pilot report. Runs after 0001 to 0016 (it reads progress and
-- certificates from 0001, uses 0005's admin roles and audit log, 0008's admin_export_user_core, and 0014's
-- analytics_events and analytics_catalogue). It does not depend on 0017.
--
-- What this creates
--   pilot_cohorts         a named group for the pilot, such as "Edinburgh rescue cohort"
--   pilot_codes           invite codes for a cohort: random 10-character codes (50 bits), optional maximum uses and
--                         expiry. Nobody but admins can read them, and only through the admin functions below.
--   pilot_members         which cohort an account is in (at most one). People read only their own row.
--   pilot_code_tries      wrong codes typed, per account, for the rate limit (kept 2 days)
--   pilot_feedback        what people send with "Send feedback": what happened (free text), how it felt (1 to 5),
--                         the screen and device details they saw before sending, and an optional picture
--   pilot_join() / pilot_me() / pilot_leave() / pilot_send_feedback()     for the app (signed in)
--   admin_pilot_*()       for the admin console's Pilot tab (admins only, not moderators)
--
-- Privacy
--   Feedback is free text, so it never goes into usage statistics (analytics_events): the app sends only
--   pilot_feedback_sent with the rating and whether a picture was added. Feedback rows belong to the account and go
--   with it ("Delete my account" deletes them; the person can also delete one themselves). Pictures are re-drawn on the
--   phone before sending, which drops the photo's hidden details (such as where it was taken). Pictures are deleted
--   after 90 days and feedback after 12 months (pilot_purge). Only admins read feedback, and each time they open the
--   list it is recorded in the audit log.
--   The cohort report is counts only. It is worked out from the progress that a signed-in account already saves
--   (public.progress), never from usage statistics, which are deliberately not linked to accounts.
--
-- Codes are not enumerable: there is no way to list or test codes except pilot_join(), which needs an account, says
-- only "that code did not work" for a code that is unknown, cancelled, expired or used up, and allows 10 wrong codes
-- an hour per account and 300 an hour in all.


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.pilot_cohorts (
  id         uuid primary key default gen_random_uuid(),
  label      text not null check (char_length(btrim(label)) between 2 and 80),   -- shown to the people who join it
  created_by uuid,                                                                 -- no foreign key: outlives the admin's account
  created_at timestamptz not null default now()
);
create unique index pilot_cohorts_label_idx on public.pilot_cohorts (lower(btrim(label)));

create table public.pilot_codes (
  code       text primary key check (code ~ '^[A-Z0-9]{10}$'),
  cohort_id  uuid not null references public.pilot_cohorts (id) on delete cascade,
  max_uses   integer check (max_uses between 1 and 1000),   -- null: no limit
  uses       integer not null default 0 check (uses >= 0),
  expires_at timestamptz,                                    -- null: never
  revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index pilot_codes_cohort_idx on public.pilot_codes (cohort_id);

create table public.pilot_members (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  cohort_id uuid not null references public.pilot_cohorts (id) on delete cascade,
  code      text references public.pilot_codes (code) on delete set null,
  joined_at timestamptz not null default now()
);
create index pilot_members_cohort_idx on public.pilot_members (cohort_id, joined_at);

create table public.pilot_code_tries (
  user_id uuid not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now()
);
create index pilot_code_tries_user_idx on public.pilot_code_tries (user_id, at);
create index pilot_code_tries_at_idx on public.pilot_code_tries (at);

create table public.pilot_feedback (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  client_id  uuid not null,                                            -- made on the phone, so a retried send is saved once
  cohort_id  uuid references public.pilot_cohorts (id) on delete set null,
  what       text check (char_length(what) between 1 and 4000),
  rating     smallint check (rating between 1 and 5),
  context    jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object' and octet_length(context::text) <= 2000),
  image      text check (char_length(image) <= 400000),                -- a data: URL (JPEG, PNG or WebP), at most about 300 KB
  created_at timestamptz not null default now(),
  check (what is not null or rating is not null),
  unique (user_id, client_id)
);
create index pilot_feedback_created_idx on public.pilot_feedback (created_at desc);
create index pilot_feedback_cohort_idx on public.pilot_feedback (cohort_id, created_at desc);

-- The pilot's usage statistics events (www/js/app/features/analytics/catalogue.js and docs/analytics.md). Never the
-- feedback text, the code or the cohort's name.
insert into public.analytics_catalogue (event, props) values
  ('pilot_feedback_opened', '{"from":"id"}'),
  ('pilot_feedback_sent', '{"rating":"int","picture":"bool","queued":"bool"}'),
  ('pilot_joined', '{"via":"id"}'),
  ('pilot_left', '{}')
;


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------
-- Deletes wrong-code records older than 2 days, pictures older than 90 days and feedback older than 12 months.
-- Returns the number of feedback rows deleted. pilot_send_feedback() runs it; pg_cron can too (see the end).
create or replace function public.pilot_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.pilot_code_tries t where t.at < now() - interval '2 days';
  update public.pilot_feedback f set image = null where f.image is not null and f.created_at < now() - interval '90 days';
  delete from public.pilot_feedback f where f.created_at < now() - interval '12 months';
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The screen and device details sent with feedback, keeping only the known keys, each short. Anything else is dropped.
create or replace function public.pilot_clean_context(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e
  where (e.key in ('screen', 'app_version', 'platform', 'device', 'browser', 'viewport', 'locale', 'cohort')
         and jsonb_typeof(e.value) = 'string' and char_length(e.value #>> '{}') <= 80)
     or (e.key = 'installed' and jsonb_typeof(e.value) = 'boolean')
     or (e.key = 'flags' and jsonb_typeof(e.value) = 'array' and jsonb_array_length(e.value) <= 40
         and not exists (select 1 from jsonb_array_elements(e.value) f
                         where jsonb_typeof(f) <> 'string' or (f #>> '{}') !~ '^[A-Za-z0-9_:-]{1,40}$'));
$$;


-- ---------------------------------------------------------------------------------------------------
-- For the app (signed in)
-- ---------------------------------------------------------------------------------------------------
-- Joins the cohort of a pilot code. Returns { ok: true, cohort, joined_at, already } or { ok: false, error } where
-- error is pilot_code_invalid (unknown, cancelled, expired or used up: one answer for all, so codes cannot be
-- probed) or pilot_already_joined (the account is in another cohort: leave it first). A wrong code is recorded for
-- the rate limit, which is why this returns the error rather than raising it.
-- Raises: not_signed_in, pilot_too_many_tries (10 wrong codes in an hour), too_many_requests (300 an hour in all).
create or replace function public.pilot_join(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c text := public.normalise_code(p_code);
  pc public.pilot_codes%rowtype;
  m public.pilot_members%rowtype;
  lbl text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  -- One join at a time per account, so two quick tries cannot both slip under the limit.
  perform pg_advisory_xact_lock(hashtext('trialrun.pilot:' || uid::text));
  if (select count(*) from public.pilot_code_tries t where t.user_id = uid and t.at > now() - interval '1 hour') >= 10 then
    raise exception 'pilot_too_many_tries';
  end if;
  if (select count(*) from public.pilot_code_tries t where t.at > now() - interval '1 hour') >= 300 then
    raise exception 'too_many_requests';
  end if;
  select * into pc from public.pilot_codes x where x.code = c for update;
  if not found or pc.revoked_at is not null or (pc.expires_at is not null and pc.expires_at <= now())
     or (pc.max_uses is not null and pc.uses >= pc.max_uses) then
    -- Already in this code's cohort (for example the link opened twice): fine, nothing changes.
    if found and exists (select 1 from public.pilot_members x where x.user_id = uid and x.cohort_id = pc.cohort_id) then
      select * into m from public.pilot_members x where x.user_id = uid;
      select k.label into lbl from public.pilot_cohorts k where k.id = m.cohort_id;
      return jsonb_build_object('ok', true, 'cohort', lbl, 'joined_at', m.joined_at, 'already', true);
    end if;
    insert into public.pilot_code_tries (user_id) values (uid);
    return jsonb_build_object('ok', false, 'error', 'pilot_code_invalid');
  end if;
  select * into m from public.pilot_members x where x.user_id = uid;
  if found then
    if m.cohort_id <> pc.cohort_id then return jsonb_build_object('ok', false, 'error', 'pilot_already_joined'); end if;
    select k.label into lbl from public.pilot_cohorts k where k.id = m.cohort_id;
    return jsonb_build_object('ok', true, 'cohort', lbl, 'joined_at', m.joined_at, 'already', true);
  end if;
  insert into public.pilot_members (user_id, cohort_id, code) values (uid, pc.cohort_id, pc.code) returning * into m;
  update public.pilot_codes x set uses = x.uses + 1 where x.code = pc.code;
  select k.label into lbl from public.pilot_cohorts k where k.id = m.cohort_id;
  return jsonb_build_object('ok', true, 'cohort', lbl, 'joined_at', m.joined_at, 'already', false);
end;
$$;

-- The caller's cohort: { cohort, joined_at }, or null when they are not in the pilot.
create or replace function public.pilot_me()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('cohort', k.label, 'joined_at', m.joined_at)
  from public.pilot_members m join public.pilot_cohorts k on k.id = m.cohort_id
  where m.user_id = (select auth.uid());
$$;

-- Leaves the pilot. Feedback already sent stays (the person can delete it, or delete their account). Returns whether
-- the caller was in a cohort.
create or replace function public.pilot_leave()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  delete from public.pilot_members m where m.user_id = auth.uid();
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Saves one piece of feedback, exactly as the person saw it before pressing Send. p_client_id is made on the phone,
-- so sending the same item again (after a time-out, or from the queue) saves it once. Returns the row id.
-- p_what: 1 to 4,000 characters, or null with a rating. p_rating: 1 to 5 or null. p_context: the screen and device
-- details (only known keys are kept, see pilot_clean_context). p_image: null, or a data: URL of a JPEG, PNG or WebP
-- picture of at most 400,000 characters.
-- Errors: not_signed_in, invalid_input, too_many_requests (20 a day per account, 2,000 an hour in all).
create or replace function public.pilot_send_feedback(p_client_id uuid, p_what text, p_rating integer, p_context jsonb, p_image text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  w text := nullif(btrim(coalesce(p_what, '')), '');
  fid uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_client_id is null or (w is null and p_rating is null) or char_length(coalesce(w, '')) > 4000
     or (p_rating is not null and p_rating not between 1 and 5)
     or (p_image is not null and (char_length(p_image) > 400000 or p_image !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$')) then
    raise exception 'invalid_input';
  end if;
  select f.id into fid from public.pilot_feedback f where f.user_id = uid and f.client_id = p_client_id;
  if fid is not null then return fid; end if;
  perform pg_advisory_xact_lock(hashtext('trialrun.pilotfb:' || uid::text));
  if (select count(*) from public.pilot_feedback f where f.user_id = uid and f.created_at > now() - interval '1 day') >= 20
     or (select count(*) from public.pilot_feedback f where f.created_at > now() - interval '1 hour') >= 2000 then
    raise exception 'too_many_requests';
  end if;
  perform public.pilot_purge();
  insert into public.pilot_feedback (user_id, client_id, cohort_id, what, rating, context, image)
    values (uid, p_client_id, (select m.cohort_id from public.pilot_members m where m.user_id = uid), w, p_rating,
            public.pilot_clean_context(p_context), p_image)
    on conflict (user_id, client_id) do nothing
    returning id into fid;
  if fid is null then select f.id into fid from public.pilot_feedback f where f.user_id = uid and f.client_id = p_client_id; end if;
  return fid;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The admin console's Pilot tab (admins only)
-- ---------------------------------------------------------------------------------------------------
-- Makes p_count new codes (1 to 200) for a cohort: p_cohort, or a cohort named p_label (made if it does not exist).
-- p_max_uses: how many accounts each code can add (null: no limit). p_expires: the last day it works (UTC; null:
-- never). Recorded in the audit log (the number of codes, never the codes). Returns { cohort_id, label, codes }.
create or replace function public.admin_pilot_create_codes(p_cohort uuid, p_label text, p_count integer, p_max_uses integer,
  p_expires date, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid := p_cohort;
  lbl text := btrim(coalesce(p_label, ''));
  made text[] := '{}';
  c text;
begin
  perform public.require_admin('admin', p_reason);
  if p_count is null or p_count not between 1 and 200 or (p_max_uses is not null and p_max_uses not between 1 and 1000)
     or (p_expires is not null and p_expires < (now() at time zone 'utc')::date) then
    raise exception 'invalid_input';
  end if;
  if cid is null then
    if char_length(lbl) not between 2 and 80 then raise exception 'invalid_input'; end if;
    select k.id into cid from public.pilot_cohorts k where lower(btrim(k.label)) = lower(lbl);
    if cid is null then
      insert into public.pilot_cohorts (label, created_by) values (lbl, auth.uid()) returning id into cid;
      perform public.admin_log('pilot_cohort_created', 'pilot_cohort', cid::text, p_reason, jsonb_build_object('label', lbl));
    end if;
  elsif not exists (select 1 from public.pilot_cohorts k where k.id = cid) then
    raise exception 'not_found';
  end if;
  select k.label into lbl from public.pilot_cohorts k where k.id = cid;
  for i in 1 .. p_count loop
    loop
      c := public.random_code(10);
      exit when not exists (select 1 from public.pilot_codes x where x.code = c);
    end loop;
    insert into public.pilot_codes (code, cohort_id, max_uses, expires_at, created_by)
      values (c, cid, p_max_uses, case when p_expires is null then null else ((p_expires + 1)::timestamp at time zone 'utc') end, auth.uid());
    made := made || c;
  end loop;
  perform public.admin_log('pilot_codes_created', 'pilot_cohort', cid::text, p_reason,
    jsonb_build_object('count', p_count, 'max_uses', p_max_uses, 'expires', p_expires));
  return jsonb_build_object('cohort_id', cid, 'label', lbl, 'codes', to_jsonb(made));
end;
$$;

-- The codes of one cohort (or every cohort), newest first, with how often each was used.
create or replace function public.admin_pilot_codes(p_cohort uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return (select coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'cohort_id', x.cohort_id, 'cohort', k.label, 'max_uses', x.max_uses,
      'uses', x.uses, 'expires_at', x.expires_at, 'revoked_at', x.revoked_at, 'created_at', x.created_at) order by x.created_at desc, x.code), '[]'::jsonb)
    from public.pilot_codes x join public.pilot_cohorts k on k.id = x.cohort_id
    where p_cohort is null or x.cohort_id = p_cohort);
end;
$$;

-- Cancels a code: nobody new can join with it. People who already joined stay in the cohort.
create or replace function public.admin_pilot_revoke_code(p_code text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := public.normalise_code(p_code);
begin
  perform public.require_admin('admin', p_reason);
  update public.pilot_codes x set revoked_at = now() where x.code = c and x.revoked_at is null;
  if not found then raise exception 'not_found'; end if;
  perform public.admin_log('pilot_code_revoked', 'pilot_code', c, p_reason, '{}'::jsonb);
end;
$$;

-- The weekly report: per cohort, counts only, from the members' saved progress (public.progress), their online
-- certificates and their feedback. "Last stop" is the highest Road stop the person finished (0: none yet).
-- Also a few pilot-wide usage statistics from analytics_events (people who agreed; not linked to accounts or cohorts).
create or replace function public.admin_pilot_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  perform public.require_admin('admin');
  with mem as (
    select m.cohort_id, m.user_id, m.joined_at, p.state,
           p.user_id is not null as synced,
           coalesce(p.state #>> '{trial,status}' in ('running', 'done'), false)
             or coalesce(p.state #>> '{road,trialDone}' = 'true', false)
             or coalesce(p.state #>> '{sim,phase}' not in ('idle'), false) as trial_started,
           coalesce(p.state #>> '{road,trialDone}' = 'true', false) or coalesce(p.state #>> '{trial,status}' = 'done', false) as trial_done,
           (select count(*) from jsonb_each(case when jsonb_typeof(p.state #> '{learn,done}') = 'object' then p.state #> '{learn,done}' else '{}'::jsonb end) d
             where d.value not in ('false'::jsonb, 'null'::jsonb, '0'::jsonb)) as lessons,
           coalesce(p.state #>> '{test,mc,passed}' = 'true' and p.state #>> '{test,hz,passed}' = 'true' and p.state #>> '{test,rd,passed}' = 'true', false) as test_passed,
           exists (select 1 from public.certificates c where c.user_id = m.user_id and not c.revoked) as certificate,
           coalesce((select max((substring(d.key from '(\d+)$'))::integer) from jsonb_each(
               case when jsonb_typeof(p.state #> '{road,done}') = 'object' then p.state #> '{road,done}' else '{}'::jsonb end) d
             where d.key ~ '\d+$' and d.value not in ('false'::jsonb, 'null'::jsonb, '0'::jsonb)), 0) as last_stop
    from public.pilot_members m left join public.progress p on p.user_id = m.user_id),
  fb as (
    select f.cohort_id, count(*)::integer as n, round(avg(f.rating)::numeric, 2) as avg_rating,
           count(*) filter (where f.rating is not null)::integer as rated,
           count(*) filter (where f.created_at > now() - interval '7 days')::integer as last_7_days
    from public.pilot_feedback f group by f.cohort_id),
  per as (
    select k.id, k.label, k.created_at,
      (select count(*) from mem where mem.cohort_id = k.id)::integer as joined,
      (select count(*) from mem where mem.cohort_id = k.id and mem.joined_at > now() - interval '7 days')::integer as joined_7_days,
      (select count(*) from mem where mem.cohort_id = k.id and mem.synced)::integer as with_progress,
      (select count(*) from mem where mem.cohort_id = k.id and mem.trial_started)::integer as trial_started,
      (select count(*) from mem where mem.cohort_id = k.id and mem.trial_done)::integer as trial_finished,
      (select count(*) from mem where mem.cohort_id = k.id and mem.lessons > 0)::integer as lesson_any,
      (select count(*) from mem where mem.cohort_id = k.id and mem.lessons >= 12)::integer as lessons_all,
      (select count(*) from mem where mem.cohort_id = k.id and mem.test_passed)::integer as test_passed,
      (select count(*) from mem where mem.cohort_id = k.id and mem.certificate)::integer as certificate,
      (select jsonb_agg((select count(*) from mem where mem.cohort_id = k.id and mem.last_stop = s)::integer order by s) from generate_series(0, 10) s) as last_stop,
      coalesce((select fb.n from fb where fb.cohort_id = k.id), 0) as feedback,
      (select fb.avg_rating from fb where fb.cohort_id = k.id) as avg_rating,
      coalesce((select fb.rated from fb where fb.cohort_id = k.id), 0) as rated,
      coalesce((select fb.last_7_days from fb where fb.cohort_id = k.id), 0) as feedback_7_days,
      (select count(*) from public.pilot_codes x where x.cohort_id = k.id)::integer as codes,
      (select count(*) from public.pilot_codes x where x.cohort_id = k.id and x.revoked_at is null
         and (x.expires_at is null or x.expires_at > now()) and (x.max_uses is null or x.uses < x.max_uses))::integer as codes_open,
      (select coalesce(jsonb_agg(jsonb_build_object('week', w.week, 'joined', w.joined, 'feedback', w.feedback, 'avg_rating', w.avg_rating) order by w.week), '[]'::jsonb) from (
         select wk.week,
           (select count(*) from public.pilot_members m where m.cohort_id = k.id and date_trunc('week', m.joined_at) = wk.week)::integer as joined,
           (select count(*) from public.pilot_feedback f where f.cohort_id = k.id and date_trunc('week', f.created_at) = wk.week)::integer as feedback,
           (select round(avg(f.rating)::numeric, 2) from public.pilot_feedback f where f.cohort_id = k.id and date_trunc('week', f.created_at) = wk.week) as avg_rating
         from (select generate_series(date_trunc('week', now()) - interval '7 weeks', date_trunc('week', now()), interval '1 week') as week) wk) w) as weeks
    from public.pilot_cohorts k)
  select jsonb_build_object(
    'generated_at', now(),
    'cohorts', coalesce((select jsonb_agg(to_jsonb(per) order by per.created_at, per.label) from per), '[]'::jsonb),
    'no_cohort_feedback', jsonb_build_object(
      'feedback', coalesce((select fb.n from fb where fb.cohort_id is null), 0),
      'avg_rating', (select fb.avg_rating from fb where fb.cohort_id is null),
      'feedback_7_days', coalesce((select fb.last_7_days from fb where fb.cohort_id is null), 0)),
    'usage_7_days', jsonb_build_object(
      'installs', (select count(distinct e.install_id) from public.analytics_events e where e.day > (now() at time zone 'utc')::date - 7),
      'joined', (select count(distinct e.install_id) from public.analytics_events e where e.day > (now() at time zone 'utc')::date - 7 and e.event = 'pilot_joined'),
      'feedback_opened', (select count(*) from public.analytics_events e where e.day > (now() at time zone 'utc')::date - 7 and e.event = 'pilot_feedback_opened'),
      'feedback_sent', (select count(*) from public.analytics_events e where e.day > (now() at time zone 'utc')::date - 7 and e.event = 'pilot_feedback_sent')))
  into out;
  return out;
end;
$$;

-- The latest feedback (newest first; at most p_limit, up to 200), for one cohort or all. The text, rating, details and
-- whether there is a picture; never who sent it. Each call is recorded in the audit log.
create or replace function public.admin_pilot_feedback(p_cohort uuid default null, p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  perform public.admin_log('pilot_feedback_viewed', 'pilot_cohort', p_cohort::text, 'Viewed in the admin console', '{}'::jsonb);
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) from (
    select f.id, f.created_at, f.cohort_id, k.label as cohort, f.what, f.rating, f.context, f.image is not null as has_picture
    from public.pilot_feedback f left join public.pilot_cohorts k on k.id = f.cohort_id
    where p_cohort is null or f.cohort_id = p_cohort
    order by f.created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200))) x);
end;
$$;

-- One feedback picture (a data: URL), when an admin asks to see it.
create or replace function public.admin_pilot_feedback_picture(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  img text;
begin
  perform public.require_admin('admin');
  select f.image into img from public.pilot_feedback f where f.id = p_id;
  if img is null then raise exception 'not_found'; end if;
  return img;
end;
$$;

-- Records a CSV download of the Pilot report in the audit log (the file is made in the browser: counts only).
create or replace function public.admin_pilot_export(p_rows integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  if p_rows is null or p_rows < 0 or p_rows > 100000 then raise exception 'invalid_input'; end if;
  perform public.admin_log('export_pilot_csv', 'export', 'pilot_csv', 'Pilot report counts (aggregates only)', jsonb_build_object('rows', p_rows));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Subject access: the admin export includes the pilot. Whatever admin_export_user is now (0012, or a later migration
-- such as 0017) keeps working: it is renamed and wrapped, as 0008 did.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.pilot_export_for(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'cohort', (select jsonb_build_object('cohort', k.label, 'joined_at', m.joined_at) from public.pilot_members m
               join public.pilot_cohorts k on k.id = m.cohort_id where m.user_id = p_user),
    'feedback', (select coalesce(jsonb_agg(jsonb_build_object('created_at', f.created_at, 'what', f.what, 'rating', f.rating,
                   'context', f.context, 'picture', f.image) order by f.created_at), '[]'::jsonb)
                 from public.pilot_feedback f where f.user_id = p_user));
$$;

alter function public.admin_export_user(uuid, text) rename to admin_export_user_before_pilot;
revoke execute on function public.admin_export_user_before_pilot(uuid, text) from public, anon, authenticated;
create or replace function public.admin_export_user(p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  out := public.admin_export_user_before_pilot(p_user, p_reason);   -- checks admin, requires a reason, writes the audit log
  return out || jsonb_build_object('pilot', coalesce(public.pilot_export_for(p_user), '{}'::jsonb));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Row-level security and permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.pilot_cohorts    enable row level security;
alter table public.pilot_codes      enable row level security;
alter table public.pilot_members    enable row level security;
alter table public.pilot_code_tries enable row level security;
alter table public.pilot_feedback   enable row level security;

revoke all on public.pilot_cohorts, public.pilot_codes, public.pilot_members, public.pilot_code_tries, public.pilot_feedback
  from public, anon, authenticated;
-- Codes, cohorts and wrong-code records: no policies and no grants. Nobody reads them through the API; the functions
-- above (which run as their owner) are the only way in.
-- Membership: people read their own row only.
grant select on public.pilot_members to authenticated;
create policy "pilot members: read own" on public.pilot_members for select to authenticated
  using (user_id = (select auth.uid()));
-- Feedback: people read and delete their own; admins (not moderators) read all. Nobody writes directly.
grant select, delete on public.pilot_feedback to authenticated;
create policy "pilot feedback: own or admin" on public.pilot_feedback for select to authenticated
  using (user_id = (select auth.uid()) or (select public.my_admin_role()) = 'admin');
create policy "pilot feedback: delete own" on public.pilot_feedback for delete to authenticated
  using (user_id = (select auth.uid()));

revoke execute on function public.pilot_purge(), public.pilot_clean_context(jsonb), public.pilot_join(text), public.pilot_me(),
  public.pilot_leave(), public.pilot_send_feedback(uuid, text, integer, jsonb, text),
  public.admin_pilot_create_codes(uuid, text, integer, integer, date, text), public.admin_pilot_codes(uuid),
  public.admin_pilot_revoke_code(text, text), public.admin_pilot_report(), public.admin_pilot_feedback(uuid, integer),
  public.admin_pilot_feedback_picture(uuid), public.admin_pilot_export(integer), public.pilot_export_for(uuid),
  public.admin_export_user(uuid, text)
  from public, anon, authenticated;
grant execute on function public.pilot_join(text), public.pilot_me(), public.pilot_leave(),
  public.pilot_send_feedback(uuid, text, integer, jsonb, text) to authenticated;
-- Each admin_* function checks admin_users itself (admin role only), so these grants only let an admin's session in.
grant execute on function public.admin_pilot_create_codes(uuid, text, integer, integer, date, text), public.admin_pilot_codes(uuid),
  public.admin_pilot_revoke_code(text, text), public.admin_pilot_report(), public.admin_pilot_feedback(uuid, integer),
  public.admin_pilot_feedback_picture(uuid), public.admin_pilot_export(integer), public.admin_export_user(uuid, text) to authenticated;
-- pilot_purge, pilot_clean_context and pilot_export_for run inside the functions above.

-- Optional: a nightly purge as well (needs pg_cron; sending feedback already runs it). Left commented out, like the others:
-- select cron.schedule('trialrun-pilot-purge', '23 4 * * *', $$ select public.pilot_purge(); $$);
-- To stop it later: select cron.unschedule('trialrun-pilot-purge');
