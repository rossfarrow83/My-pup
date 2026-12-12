-- 0031: lifecycle messages (E3; the `lifecycle` flag, off by default; docs/lifecycle.md).
--
-- Needs 0001 to 0028 (auth.users, progress and certificates of 0001, the email outbox of 0006 and the wrappers of 0024
-- and 0028, require_admin of 0005, user_data_export of 0021 and its wrappers). It wraps three functions the way 0024
-- and 0028 did (rename, then a new function of the same name that calls the old one), so a later migration can wrap
-- them again: email_category (five more emails), email_claim_due (what the Worker needs to decide on them at the moment
-- of sending) and user_data_export (a "lifecycle" section).
--
-- What it is
--   The app shows short message cards on the Road and in Me (welcome, a nudge when stop 1 is not finished, "your test is
--   ready", "you passed", a countdown to the day the puppy comes home, and a hand-off to the companion after that). The
--   plan is data: www/content/<locale>/lifecycle.json. Everything about the cards stays on the phone.
--   Signed-in people can also ask for the same messages by email (an opt-in with its own wording, recorded here). Only
--   then does the server hold anything: this table, one row per account.
--
-- Table
--   lifecycle_settings  one row per account, ONLY while the person has lifecycle emails on: which steps they turned off,
--                       the puppy's expected arrival date if (and only if) they chose to keep it with their account, the
--                       consent wording and when, and the dates the app reported the milestones the plan stops on
--                       (stop 1 done, test ready, certificate, puppy home, companion started). Turning the emails off
--                       (in the app, or with the one-click unsubscribe link) deletes the row.
--
-- Emails (category lifecycle; must match CATEGORY in worker/email/src/render.ts and the plan's "emails")
--   lifecycle_first_stop  service    nudge      3 to 32 days after signing up, stop 1 not finished
--   lifecycle_test_ready  service    nudge      3 to 32 days after the app reported the test ready, not passed
--   lifecycle_week        service    countdown  7 (or 6) days before the synced arrival date
--   lifecycle_tomorrow    service    countdown  the day before the synced arrival date
--   lifecycle_arrival     marketing  nudge      2 to 13 days after the arrival date, companion not started; ALSO needs
--                                               recorded marketing consent (email_preferences.marketing)
--   Each at most once per person (per arrival date for the countdown). Rules (lifecycle_email_plan() 'rules', the same
--   numbers as the plan file): at most 2 lifecycle emails in any 7 days; at most one nudge in any 7 days, counting the
--   "carry on" reminders of 0006 (stalled_1 to stalled_3) as nudges too; no more nudges once 3 nudges were sent with
--   nothing saved in the app since ("ignored"). All of it is checked when an email is queued (lifecycle_queue_due) AND
--   again at the moment of sending (email_claim_due, below), so turning a step off, finishing the thing, a changed date
--   or a withdrawn consent stops what is waiting. The Worker still checks the suppression list and needs its SENDING
--   switch: nothing here sends anything.
--
-- Scheduling: lifecycle_queue_due() puts what is due in the outbox. Run it once a day: the commented pg_cron job at the
-- end, or the email Worker's daily cron with LIFECYCLE_EMAILS = "on" (worker/email/wrangler.toml).
--
-- Who can read and write (row-level security on)
--   The person: reads their own row; changes it only through lifecycle_set / lifecycle_note / lifecycle_mine.
--   Admins: counts only (admin_lifecycle_stats), never rows.
--   The email Worker (service role): lifecycle_emails_off (the unsubscribe link) and lifecycle_queue_due.
--
-- Privacy: export_my_data() and the admin export get a "lifecycle" section; deleting the account deletes the row (on
-- delete cascade) and the outbox rows (0006). Nothing new to retain: the row exists only while the emails are on.
--
-- Checks: supabase/tests/lifecycle_check.sql (and privacy_check.sql).


-- The usage statistics event (www/js/app/features/analytics/catalogue.js and docs/analytics.md list it too): a card shown,
-- opened or dismissed, by step id only.
insert into public.analytics_catalogue (event, props) values
  ('lifecycle_message', '{"step":"id","action":"id"}')
on conflict (event) do update set props = excluded.props;

-- ---------------------------------------------------------------------------------------------------
-- The plan's server half
-- ---------------------------------------------------------------------------------------------------
-- The steps of www/content/en/lifecycle.json (lifecycle_check.sql compares them with the file).
create or replace function public.lifecycle_steps()
returns text[] language sql immutable set search_path = '' as $$
  select array['welcome', 'first_stop', 'test_ready', 'certificate', 'countdown', 'arrived']
$$;

-- The milestones the app reports (lifecycle_note).
create or replace function public.lifecycle_milestones()
returns text[] language sql immutable set search_path = '' as $$
  select array['first_stop', 'test_ready', 'certificate', 'arrived', 'companion']
$$;

-- The emails of the plan and its rules: the same numbers as the "rules" and each step's "emails" in
-- www/content/en/lifecycle.json (lifecycle_check.sql reads the file and fails if they differ).
--   from       signed_up (the account's creation), test_ready (when the app reported it) or arrival_date (synced)
--   delayDays  days after "from" (negative: before) when the email becomes due; windowDays: how many days it stays due
--   kind       nudge (the nudge rules apply) or countdown
--   type       service, or marketing (needs recorded marketing consent as well)
create or replace function public.lifecycle_email_plan()
returns jsonb language sql immutable set search_path = '' as $$
  select '{
    "rules": { "nudgeGapDays": 7, "stopAfterIgnored": 3, "maxEmailsPerWeek": 2, "otherNudges": "stalled_1 stalled_2 stalled_3" },
    "emails": [
      { "step": "first_stop", "template": "lifecycle_first_stop", "type": "service", "kind": "nudge", "from": "signed_up", "delayDays": 3, "windowDays": 30 },
      { "step": "test_ready", "template": "lifecycle_test_ready", "type": "service", "kind": "nudge", "from": "test_ready", "delayDays": 3, "windowDays": 30 },
      { "step": "countdown", "template": "lifecycle_week", "type": "service", "kind": "countdown", "from": "arrival_date", "delayDays": -7, "windowDays": 2 },
      { "step": "countdown", "template": "lifecycle_tomorrow", "type": "service", "kind": "countdown", "from": "arrival_date", "delayDays": -1, "windowDays": 1 },
      { "step": "arrived", "template": "lifecycle_arrival", "type": "marketing", "kind": "nudge", "from": "arrival_date", "delayDays": 2, "windowDays": 12 }
    ]
  }'::jsonb
$$;

create or replace function public.lifecycle_templates()
returns text[] language sql immutable set search_path = '' as $$
  select array(select e ->> 'template' from jsonb_array_elements(public.lifecycle_email_plan() -> 'emails') e)
$$;

-- Every email that counts as a nudge for the nudge rules: the plan's nudges and the "carry on" reminders.
create or replace function public.lifecycle_nudge_templates()
returns text[] language sql immutable set search_path = '' as $$
  select array(select e ->> 'template' from jsonb_array_elements(public.lifecycle_email_plan() -> 'emails') e where e ->> 'kind' = 'nudge')
    || string_to_array(public.lifecycle_email_plan() -> 'rules' ->> 'otherNudges', ' ')
$$;


-- ---------------------------------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------------------------------
create table public.lifecycle_settings (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  emails         boolean not null default true,               -- the row exists only while they are on
  steps_off      text[] not null default '{}'
                   check (cardinality(steps_off) <= 6 and steps_off <@ array['welcome', 'first_stop', 'test_ready', 'certificate', 'countdown', 'arrived']),
  arrival_date   date,                                         -- only when the person chose to keep it with their account
  locale         text not null default 'en' check (locale ~ '^[a-z]{2}(-[a-z]{2})?$'),
  wording        text not null check (char_length(wording) between 20 and 2000),   -- the exact consent wording shown
  version        text not null check (version ~ '^[a-z0-9.-]{1,20}$'),
  consented_at   timestamptz not null default now(),
  first_stop_at  timestamptz,                                  -- milestones, as the app reported them (lifecycle_note)
  test_ready_at  timestamptz,
  certificate_at timestamptz,
  arrived_at     timestamptz,
  companion_at   timestamptz,
  updated_at     timestamptz not null default now()
);
create trigger lifecycle_settings_updated_at before update on public.lifecycle_settings
  for each row execute function public.set_updated_at();

alter table public.lifecycle_settings enable row level security;
create policy "lifecycle_settings: read own" on public.lifecycle_settings for select to authenticated using (user_id = (select auth.uid()));
-- No insert, update or delete policies: changes go through the functions below.


-- ---------------------------------------------------------------------------------------------------
-- The rules, in one place: may this email go to this person now?
-- ---------------------------------------------------------------------------------------------------
-- Returns null when it may, or why not: unknown, off (no lifecycle emails), step_off, no_address, done (the thing was
-- done: the plan's stop condition), not_due (outside its window, or no date to count from), changed (a countdown email
-- for an arrival date that is no longer the one kept), no_consent (marketing type without marketing consent), cap,
-- gap (another nudge in the last 7 days) or ignored. p_exclude: the outbox row being decided (not counted against the
-- caps). p_date: the arrival date that row was queued for.
create or replace function public.lifecycle_allowed(p_user uuid, p_tpl text, p_exclude uuid default null, p_date date default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  plan jsonb := public.lifecycle_email_plan();
  r jsonb := plan -> 'rules';
  def jsonb;
  s public.lifecycle_settings%rowtype;
  addr text;
  joined timestamptz;
  certified boolean;
  base date;
  d0 date;
  mk boolean;
  ign integer;
begin
  select e into def from jsonb_array_elements(plan -> 'emails') e where e ->> 'template' = p_tpl;
  if def is null then return 'unknown'; end if;
  select * into s from public.lifecycle_settings x where x.user_id = p_user;
  if not found or not s.emails then return 'off'; end if;
  if (def ->> 'step') = any (s.steps_off) then return 'step_off'; end if;
  select u.email, u.created_at into addr, joined from auth.users u where u.id = p_user;
  if addr is null then return 'no_address'; end if;

  -- The plan's stop conditions: the thing was done.
  certified := s.certificate_at is not null
    or exists (select 1 from public.certificates c where c.user_id = p_user and not c.revoked)
    or coalesce((select nullif(pr.state ->> 'code', '') is not null from public.progress pr where pr.user_id = p_user), false);
  if (def ->> 'step' = 'first_stop' and (s.first_stop_at is not null or certified))
     or (def ->> 'step' = 'test_ready' and certified)
     or (def ->> 'step' = 'countdown' and s.arrived_at is not null)
     or (def ->> 'step' = 'arrived' and s.companion_at is not null) then
    return 'done';
  end if;

  -- The window, in whole days (UTC).
  if def ->> 'from' = 'arrival_date' then
    if p_date is not null and p_date is distinct from s.arrival_date then return 'changed'; end if;
    base := s.arrival_date;
  elsif def ->> 'from' = 'test_ready' then base := (s.test_ready_at at time zone 'UTC')::date;
  else base := (joined at time zone 'UTC')::date;
  end if;
  if base is null then return 'not_due'; end if;
  d0 := base + (def ->> 'delayDays')::integer;
  if current_date < d0 or current_date >= d0 + (def ->> 'windowDays')::integer then return 'not_due'; end if;

  if def ->> 'type' = 'marketing' then
    select p.marketing into mk from public.email_preferences p where p.email_hash = public.email_hash(addr);
    if mk is not true then return 'no_consent'; end if;
  end if;

  -- At most maxEmailsPerWeek lifecycle emails in any 7 days.
  if (select count(*) from public.scheduled_sends x
      where x.user_id = p_user and x.template = any (public.lifecycle_templates()) and x.status in ('pending', 'sending', 'sent')
        and x.id is distinct from p_exclude and coalesce(x.sent_at, x.created_at) > now() - interval '7 days') >= (r ->> 'maxEmailsPerWeek')::integer then
    return 'cap';
  end if;

  if def ->> 'kind' = 'nudge' then
    -- At most one nudge (the "carry on" reminders included) in nudgeGapDays.
    if exists (select 1 from public.scheduled_sends x
               where x.user_id = p_user and x.template = any (public.lifecycle_nudge_templates()) and x.status in ('pending', 'sending', 'sent')
                 and x.id is distinct from p_exclude
                 and coalesce(x.sent_at, x.created_at) > now() - make_interval(days => (r ->> 'nudgeGapDays')::integer)) then
      return 'gap';
    end if;
    -- Ignored: nudges sent with nothing saved in the app since. After stopAfterIgnored of them, no more nudges.
    select count(*) into ign from public.scheduled_sends x
      where x.user_id = p_user and x.template = any (public.lifecycle_nudge_templates()) and x.status = 'sent' and x.sent_at is not null
        and coalesce((select pr.updated_at from public.progress pr where pr.user_id = p_user), '-infinity'::timestamptz) < x.sent_at;
    if ign >= (r ->> 'stopAfterIgnored')::integer then return 'ignored'; end if;
  end if;
  return null;
end;
$$;

-- Cancels the waiting lifecycle emails of one person that may no longer go (turned off, done, date changed...).
create or replace function public.lifecycle_tidy(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x record;
  why text;
begin
  for x in select s.id, s.template, s.vars from public.scheduled_sends s
           where s.user_id = p_user and s.status = 'pending' and s.template = any (public.lifecycle_templates()) for update loop
    why := public.lifecycle_allowed(p_user, x.template, x.id,
             case when coalesce(x.vars ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (x.vars ->> 'date')::date end);
    -- "not_due" is left alone: a row waits in the outbox for its due time, and the claim decides again.
    if why is not null and why <> 'not_due' then
      update public.scheduled_sends s set status = 'cancelled', last_error = 'lifecycle_' || why where s.id = x.id;
    end if;
  end loop;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The app (signed in)
-- ---------------------------------------------------------------------------------------------------
-- Turn lifecycle emails on (or change which steps and the synced date), or off. On needs the exact consent wording shown
-- and its version, kept as the record of consent (consented_at is when they were last turned on). p_steps_off: steps
-- the person turned off. p_arrival: the expected arrival date, only when the person chose to keep it with their
-- account (null otherwise): from yesterday up to a year ahead. Off deletes the row (nothing is kept), cancels what is
-- waiting and is recorded as an email event (the address hash only). Returns lifecycle_mine().
-- Errors: not_signed_in, invalid_input.
create or replace function public.lifecycle_set(p_emails boolean, p_steps_off text[] default '{}', p_arrival date default null,
                                                p_wording text default null, p_version text default null, p_locale text default 'en')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  loc text := case when coalesce(p_locale, '') ~ '^[a-z]{2}(-[a-z]{2})?$' then p_locale else 'en' end;
  was boolean;
  h text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select h2 into h from (select public.email_hash(u.email) as h2 from auth.users u where u.id = uid) z;
  was := exists (select 1 from public.lifecycle_settings x where x.user_id = uid);
  if not coalesce(p_emails, false) then
    delete from public.lifecycle_settings x where x.user_id = uid;
    update public.scheduled_sends s set status = 'cancelled', last_error = 'lifecycle_off'
      where s.user_id = uid and s.status = 'pending' and s.template = any (public.lifecycle_templates());
    if was and h is not null then
      insert into public.email_events (email_hash, category, event, detail) values (h, 'lifecycle', 'preferences', jsonb_build_object('lifecycle', false, 'source', 'app'));
    end if;
    return null;
  end if;
  if p_steps_off is null or cardinality(p_steps_off) > 6 or not (p_steps_off <@ public.lifecycle_steps())
     or (p_arrival is not null and (p_arrival < current_date - 1 or p_arrival > current_date + 366))
     or char_length(btrim(coalesce(p_wording, ''))) < 20 or char_length(p_wording) > 2000
     or coalesce(p_version, '') !~ '^[a-z0-9.-]{1,20}$' then
    raise exception 'invalid_input';
  end if;
  insert into public.lifecycle_settings (user_id, emails, steps_off, arrival_date, locale, wording, version, consented_at)
    values (uid, true, (select coalesce(array_agg(distinct x order by x), '{}') from unnest(p_steps_off) x), p_arrival, loc, btrim(p_wording), p_version, now())
    on conflict (user_id) do update set steps_off = excluded.steps_off, arrival_date = excluded.arrival_date, locale = excluded.locale,
      wording = excluded.wording, version = excluded.version,
      -- a new date means a new countdown: the old "puppy is home" no longer counts
      arrived_at = case when excluded.arrival_date is distinct from public.lifecycle_settings.arrival_date and excluded.arrival_date >= current_date
                        then null else public.lifecycle_settings.arrived_at end;
  if not was and h is not null then
    insert into public.email_events (email_hash, category, event, detail) values (h, 'lifecycle', 'preferences', jsonb_build_object('lifecycle', true, 'source', 'app'));
  end if;
  perform public.lifecycle_tidy(uid);
  return public.lifecycle_mine();
end;
$$;

-- The app reports milestones the plan stops on, as codes (lifecycle_milestones()); each keeps the first time it was
-- reported. Only while lifecycle emails are on: otherwise nothing is kept and the answer is false (so a phone that still
-- thinks they are on learns they were turned off, for example from an email's unsubscribe link).
-- Errors: not_signed_in, invalid_input.
create or replace function public.lifecycle_note(p_milestones text[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  m text[] := coalesce(p_milestones, '{}');
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if cardinality(m) > 5 or not (m <@ public.lifecycle_milestones()) then raise exception 'invalid_input'; end if;
  update public.lifecycle_settings x set
    first_stop_at = case when 'first_stop' = any (m) then coalesce(x.first_stop_at, now()) else x.first_stop_at end,
    test_ready_at = case when 'test_ready' = any (m) then coalesce(x.test_ready_at, now()) else x.test_ready_at end,
    certificate_at = case when 'certificate' = any (m) then coalesce(x.certificate_at, now()) else x.certificate_at end,
    arrived_at = case when 'arrived' = any (m) then coalesce(x.arrived_at, now()) else x.arrived_at end,
    companion_at = case when 'companion' = any (m) then coalesce(x.companion_at, now()) else x.companion_at end
    where x.user_id = uid;
  if not found then return false; end if;
  perform public.lifecycle_tidy(uid);
  return true;
end;
$$;

-- What the server holds for the signed-in person, or null when lifecycle emails are off.
create or replace function public.lifecycle_mine()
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
  return (select jsonb_build_object('emails', x.emails, 'steps_off', to_jsonb(x.steps_off), 'arrival_date', x.arrival_date,
                                    'consented_at', x.consented_at, 'version', x.version)
          from public.lifecycle_settings x where x.user_id = uid);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The email Worker (service role)
-- ---------------------------------------------------------------------------------------------------
-- The one-click unsubscribe from lifecycle emails (c=lifecycle, and "all" and "never"): the same as turning them off.
create or replace function public.lifecycle_emails_off(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.lifecycle_settings x where x.user_id = p_user;
  update public.scheduled_sends s set status = 'cancelled', last_error = 'lifecycle_unsubscribed'
    where s.user_id = p_user and s.status = 'pending' and s.template = any (public.lifecycle_templates());
end;
$$;

-- Puts the lifecycle emails that are due today in the outbox: for everyone with lifecycle emails on and an address that
-- is not suppressed, the first email of the plan that lifecycle_allowed() lets through (countdown emails first), at most
-- one new email per person per run. Safe to run again (unique dedupe keys: once per person, per arrival date for the
-- countdown). Queued rows expire after 2 days, so a Worker that is switched off sends nothing late. Returns how many were
-- queued. Run daily (the pg_cron job at the end, or the email Worker's daily cron with LIFECYCLE_EMAILS = "on").
create or replace function public.lifecycle_queue_due()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  e jsonb;
  n integer := 0;
  arrival boolean;
begin
  for r in select s.user_id, s.locale, s.arrival_date from public.lifecycle_settings s join auth.users u on u.id = s.user_id
           where s.emails and u.email is not null
             and not exists (select 1 from public.email_suppression x where x.email_hash = public.email_hash(u.email)) loop
    for e in select x from jsonb_array_elements(public.lifecycle_email_plan() -> 'emails') x order by (x ->> 'kind') = 'countdown' desc loop
      continue when public.lifecycle_allowed(r.user_id, e ->> 'template') is not null;
      arrival := e ->> 'from' = 'arrival_date';
      insert into public.scheduled_sends (template, user_id, locale, vars, dedupe_key, due_at, expires_at)
        values (e ->> 'template', r.user_id, r.locale,
                case when arrival then jsonb_build_object('date', r.arrival_date::text) else '{}'::jsonb end,
                (e ->> 'template') || ':' || r.user_id || case when arrival then ':' || r.arrival_date::text else '' end,
                now(), now() + interval '2 days')
        on conflict (dedupe_key) do nothing;
      if found then n := n + 1; exit; end if;
    end loop;
  end loop;
  return n;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Emails: five more templates, in their own category (wrapping 0006, 0010, 0024, 0028 and whatever came after)
-- ---------------------------------------------------------------------------------------------------
alter function public.email_category(text) rename to email_category_before_lifecycle;
create or replace function public.email_category(tpl text)
returns text language sql immutable set search_path = '' as $$
  select case when tpl in ('lifecycle_first_stop', 'lifecycle_test_ready', 'lifecycle_week', 'lifecycle_tomorrow', 'lifecycle_arrival')
    then 'lifecycle' else public.email_category_before_lifecycle(tpl) end
$$;
revoke execute on function public.email_category_before_lifecycle(text) from public, anon;
grant execute on function public.email_category_before_lifecycle(text) to authenticated;
grant execute on function public.email_category(text) to anon, authenticated;   -- used by a table check, as before
alter table public.scheduled_sends drop constraint if exists scheduled_sends_template_check;
alter table public.scheduled_sends add constraint scheduled_sends_template_check check (public.email_category(template) is not null);

-- The Worker's claim, with what a lifecycle email needs at the moment of sending. The rules are checked again
-- (lifecycle_allowed, this row not counted against the caps):
--   passed     true when the thing was done (the Worker skips it: "completed")
--   reminders  true only when the email may go now
--   vars       only what the email may say: the puppy's name and, for the countdown, how many days; plus "skip", the
--              reason it may not go (the Worker records it, "lifecycle_<reason>"). marketing stays the recorded consent.
alter function public.email_claim_due(integer) rename to email_claim_due_before_lifecycle;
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
  uid uuid;
  why text;
begin
  for r in select * from public.email_claim_due_before_lifecycle(p_limit) loop
    id := r.id; template := r.template; category := r.category; locale := r.locale; attempts := r.attempts;
    email := r.email; email_hash := r.email_hash; pref_id := r.pref_id; reminders := r.reminders; marketing := r.marketing;
    suppressed := r.suppressed; passed := r.passed; confirmed := r.confirmed; first_name := r.first_name; vars := r.vars;
    ref := r.ref; confirm_token := r.confirm_token;
    if r.template = any (public.lifecycle_templates()) then
      select s.user_id into uid from public.scheduled_sends s where s.id = r.id;
      why := case when uid is null then 'off'
        else public.lifecycle_allowed(uid, r.template, r.id,
               case when coalesce(r.vars ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (r.vars ->> 'date')::date end) end;
      passed := coalesce(why = 'done', false);
      reminders := why is null;
      vars := jsonb_strip_nulls(jsonb_build_object('puppy', r.vars ->> 'puppy', 'skip', why,
                'days', case r.template when 'lifecycle_week' then '7' when 'lifecycle_tomorrow' then '1' end));
    end if;
    return next;
  end loop;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Admin console: counts only (the Lifecycle section under Insights)
-- ---------------------------------------------------------------------------------------------------
-- { generated_at, people: { emails_on, arrival_synced, steps_off: { step: n } },
--   emails: [{ template, step, type, kind, pending, sent, skipped, failed, expired, cancelled, reasons: { why: n } }],
--   opt_outs: { in_app, email_link, all_emails } }   (outbox rows are kept 90 days, events 24 months: 0006)
-- Errors: not_signed_in, not_admin.
create or replace function public.admin_lifecycle_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return jsonb_build_object(
    'generated_at', now(),
    'people', jsonb_build_object(
      'emails_on', (select count(*) from public.lifecycle_settings x where x.emails),
      'arrival_synced', (select count(*) from public.lifecycle_settings x where x.arrival_date is not null),
      'steps_off', (select jsonb_object_agg(st, (select count(*) from public.lifecycle_settings x where st = any (x.steps_off)))
                    from unnest(public.lifecycle_steps()) st)),
    'emails', (select jsonb_agg(jsonb_build_object(
        'template', e ->> 'template', 'step', e ->> 'step', 'type', e ->> 'type', 'kind', e ->> 'kind',
        'pending', (select count(*) from public.scheduled_sends s where s.template = e ->> 'template' and s.status in ('pending', 'sending')),
        'sent', (select count(*) from public.scheduled_sends s where s.template = e ->> 'template' and s.status = 'sent'),
        'skipped', (select count(*) from public.scheduled_sends s where s.template = e ->> 'template' and s.status = 'skipped'),
        'failed', (select count(*) from public.scheduled_sends s where s.template = e ->> 'template' and s.status = 'failed'),
        'expired', (select count(*) from public.scheduled_sends s where s.template = e ->> 'template' and s.status = 'expired'),
        'cancelled', (select count(*) from public.scheduled_sends s where s.template = e ->> 'template' and s.status = 'cancelled'),
        'reasons', (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
                      select left(coalesce(s.last_error, 'none'), 40) k, count(*) c from public.scheduled_sends s
                      where s.template = e ->> 'template' and s.status in ('skipped', 'cancelled') group by 1) z))
      order by o) from jsonb_array_elements(public.lifecycle_email_plan() -> 'emails') with ordinality as t(e, o)),
    'opt_outs', jsonb_build_object(
      'in_app', (select count(*) from public.email_events v where v.category = 'lifecycle' and v.event = 'preferences' and v.detail ->> 'lifecycle' = 'false'),
      'email_link', (select count(*) from public.email_events v where v.event = 'unsubscribed' and v.detail ->> 'choice' = 'lifecycle'),
      'all_emails', (select count(*) from public.email_events v where v.event = 'unsubscribed' and v.detail ->> 'choice' in ('all', 'never'))));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download my data, and the admin export: a "lifecycle" section
-- ---------------------------------------------------------------------------------------------------
create or replace function public.lifecycle_export_for(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select to_jsonb(x) - 'user_id' from public.lifecycle_settings x where x.user_id = p_uid), '{}'::jsonb)
$$;

alter function public.user_data_export(uuid) rename to user_data_export_before_lifecycle;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_lifecycle(p_uid) || jsonb_build_object('lifecycle', public.lifecycle_export_for(p_uid));
end;
$$;
-- Deleting an account: the row goes with it (on delete cascade), and any waiting lifecycle email with the outbox row
-- (0006). Nothing to add to delete_user_data.


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.lifecycle_settings from anon, authenticated;
grant select on public.lifecycle_settings to authenticated;

revoke execute on function public.lifecycle_steps(), public.lifecycle_milestones(), public.lifecycle_email_plan(), public.lifecycle_templates(),
  public.lifecycle_nudge_templates(), public.lifecycle_allowed(uuid, text, uuid, date), public.lifecycle_tidy(uuid),
  public.lifecycle_set(boolean, text[], date, text, text, text), public.lifecycle_note(text[]), public.lifecycle_mine(),
  public.lifecycle_emails_off(uuid), public.lifecycle_queue_due(), public.email_claim_due(integer), public.email_claim_due_before_lifecycle(integer),
  public.admin_lifecycle_stats(), public.lifecycle_export_for(uuid), public.user_data_export_before_lifecycle(uuid), public.user_data_export(uuid)
  from public, anon, authenticated;
grant execute on function public.lifecycle_set(boolean, text[], date, text, text, text), public.lifecycle_note(text[]), public.lifecycle_mine(),
  public.admin_lifecycle_stats()
  to authenticated;

-- The email Worker (service role): its claim, the unsubscribe link, the daily queue, and the category check it inserts
-- through, as in 0006, 0024 and 0028.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.email_claim_due(integer), public.email_category_before_lifecycle(text), public.lifecycle_emails_off(uuid),
      public.lifecycle_queue_due()
      to service_role;
  end if;
end $$;


-- ---------------------------------------------------------------------------------------------------
-- Optional: the daily queue (needs pg_cron). Left commented out, like the others. Or set LIFECYCLE_EMAILS = "on" in
-- worker/email/wrangler.toml and the Worker's daily cron runs it. Either way nothing is sent unless the Worker's
-- SENDING switch is on; what is queued while it is off expires after 2 days.
-- ---------------------------------------------------------------------------------------------------
-- select cron.schedule('trialrun-lifecycle', '23 8 * * *', $$ select public.lifecycle_queue_due(); $$);
-- To stop it later: select cron.unschedule('trialrun-lifecycle');
