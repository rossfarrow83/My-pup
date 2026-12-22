-- 0045: retention on a schedule, with one switch (docs/retention.md; decision D10; legal-review list P151 to P153).
--
-- Needs 0001 to 0043 (0044 is not needed). Self-contained: it adds its own tables and functions, wraps retention_targets()
-- the way 0024, 0030 and 0036 did (rename, then a new function of the same name that adds to the old one), and replaces
-- 0021's run_retention() and retention_apply() with versions that keep their names and arguments.
--
-- Why: the clean-ups of 0021 had one daily run, but each item was off until its period was set, and the older purges
-- (meet-ups, partner invites, emails, test attempts, backers, referrals, partner tools, councils, pilot surveys) were
-- only run by pg_cron lines left commented out, by a Worker's cron, or when new data arrived. Now:
--
-- 1. One inventory
--    retention_settings       every kind of personal data that is deleted (or cleared) after a period has a row here,
--                             with the period, where the period comes from (source) and whether it is an assumption.
--                             Rows added for what the older purges did, with the same periods and conditions, so one run
--                             covers them all. Where the privacy notice states a period, the row has that period; where
--                             it says "to be confirmed", the period stays empty (nothing is deleted for that row).
--    retention_targets()      wrapped: the rows deleted for each new item.
--    retention_clears()       new: fields cleared (not rows deleted) for an item, such as a backer's email address.
--    retention_inventory      every table in the database (and auth.users) with its rule: deleted after a period (which
--                             items), kept while the account exists and deleted with it, kept with no period set yet, or
--                             no personal data. supabase/tests/retention_schedule_check.sql fails when a table is missing.
--
-- 2. One function, one switch
--    retention_control        one row: retention_enabled, OFF (false) until the owner agrees the periods (D10).
--    run_retention(dry)       counts (dry run) or deletes (real run) what is past its period, for every item with a
--                             period. dry = null (the default, and what the schedule calls) means "a real run if the switch
--                             is on, otherwise a dry run". A real run while the switch is off is refused
--                             (retention_disabled). Every run, dry or real, is recorded in retention_runs with the counts
--                             per item and per table. Two runs never overlap (an advisory lock), and a second run finds
--                             nothing more. Service role and the database owner only.
--    retention_switch(on, why)   the owner's one line in the SQL editor; recorded in the audit log.
--    admin_retention_status(), admin_retention_dry_run(why), admin_retention_switch(on, why, confirm)
--                             the admin console's Retention tab (admins only; turning it on needs the typed word ENABLE
--                             and a reason, both in the audit log).
--
-- 3. The schedule: pg_cron, if it is installed, runs `select public.run_retention(null);` every night at 03:23 UTC
--    (the job 0021 created, same name, new command). While the switch is off that is a dry run: it deletes nothing and
--    records what it would delete, for the admin console. Without pg_cron, a Worker's daily cron can call
--    POST /rest/v1/rpc/run_retention with the service role (same effect).
--
-- Not changed: the older purge functions keep running where they already ran (the email, insurer and push Workers'
-- crons; analytics_purge on ingest; pilot_purge when feedback is sent; pilot_survey_purge when answers are sent), with
-- the periods the privacy notice states. See docs/retention.md, "What the switch does not stop".


-- ---------------------------------------------------------------------------------------------------
-- 1. Settings: where each period comes from, and the rows for the older purges
-- ---------------------------------------------------------------------------------------------------
alter table public.retention_settings
  add column source     text check (char_length(source) <= 400),     -- the privacy notice, a doc, a legal-review item
  add column assumption boolean not null default true,              -- true: not stated in the privacy notice, or a placeholder
  -- the referral log's own guard (0033) refuses to delete lines younger than 24 months
  add constraint retention_settings_referral_audit check (item <> 'referral_audit' or period is null or period >= interval '24 months');

-- What the privacy notice (www/privacy.html section 7) says for the items 0021 to 0036 added. Periods stay empty where it
-- says "to be confirmed".
update public.retention_settings s set source = v.source, assumption = v.assumption
from (values
  ('waitlist_unconfirmed', 'privacy.html 7: "after a period that is to be confirmed" (D10, P36)', true),
  ('household_invites', 'privacy.html 7: "Old codes are deleted after a period that is to be confirmed" (D10, P36)', true),
  ('partner_staff_invites', 'privacy.html 7: "Old codes are deleted after a period that is to be confirmed" (D10, P36)', true),
  ('pilot_codes', 'privacy.html 7: "Old codes are deleted after a period that is to be confirmed" (D10, P36)', true),
  ('ai_answer_reports', 'privacy.html 7: "after a period that is to be confirmed, counted from when the report is closed" (D10, P36)', true),
  ('consent_history', 'privacy.html 7: "kept for a period that is to be confirmed" (D10, P36)', true),
  ('account_deletions', 'privacy.html 7: "to be confirmed, at least as long as we keep backups" (D10, P38)', true),
  ('moderation_reports', 'privacy.html 7: "after a period that is to be confirmed, counted from when the report is closed" (D10, P36)', true),
  ('moderation_reports_escalated', 'privacy.html 7: "may be kept longer" (D10, P36)', true),
  ('checkin_answers', 'docs/outcomes.md; legal-review list OC08 (not in privacy.html 7)', true),
  ('expert_qa', 'docs/expert-qa.md; legal-review list P101 (not in privacy.html 7)', true)
) as v(item, source, assumption)
where s.item = v.item;

-- Two items whose period the privacy notice states.
update public.retention_settings set period = interval '12 months', assumption = false,
  source = 'privacy.html 7 "Pilot feedback: 12 months"; 0018 pilot_purge()'
  where item = 'pilot_feedback';
update public.retention_settings set period = interval '90 days', assumption = false,
  source = 'privacy.html 7 "Meet-ups and who joined them: 90 days after the meet-up started"; 0002 and 0030 purge_old_meetups()'
  where item = 'meetups_past';

-- The older purges, one row each, with the periods and conditions their functions use.
insert into public.retention_settings (item, period, what, source, assumption) values
  ('analytics_events', interval '13 months', 'Usage statistics events (never linked to an account), counted from their day. Also deleted at once when someone turns usage statistics off (analytics_forget).',
    'privacy.html 7 "Usage statistics in our own database: 13 months"; 0014 analytics_purge()', false),
  ('backer_attempts', interval '30 days', 'Attempts to redeem a backer code (account and time).',
    'privacy.html 7 "Attempts to redeem a backer code: 30 days"; 0019 purge_backer_data()', false),
  ('backer_emails_redeemed', interval '30 days', 'Kickstarter backers'' email addresses, cleared 30 days after the code was redeemed, and at once when the reward was revoked. The reward record stays.',
    'privacy.html 7 "Deleted 30 days after the code is redeemed"; 0019 purge_backer_data()', false),
  ('backer_emails_unredeemed', interval '18 months', 'Kickstarter backers'' email addresses, cleared 18 months after the code was issued, if nobody redeemed it. The reward record stays.',
    'privacy.html 7 "for codes nobody redeems, 18 months after we import them"; 0019 purge_backer_data()', false),
  ('council_codes', interval '12 months', 'Council invite links stopped or expired, counted from then (links people made through them stay, without the code).',
    'docs/council-portal.md; 0035 purge_council(); legal-review list P123 to P128 (not in privacy.html 7)', true),
  ('council_handoffs', interval '1 day', 'Examiner hand-offs, deleted once they expire. Their expiry is set when they are made, from council_handoff_retention() (90 days, a PLACEHOLDER); the period here only switches the row on.',
    'docs/council-portal.md; 0035 council_handoff_retention() and purge_council(); legal-review list P126 (a placeholder)', true),
  ('email_events', interval '24 months', 'Email delivery events (delivered, bounced, complained...), address hashed.',
    'privacy.html 7 "Email history: 24 months"; 0006 purge_old_email_data()', false),
  ('email_outbox', interval '90 days', 'Email outbox rows that were sent, skipped or failed, counted from when they were queued (see the mismatch list in docs/retention.md).',
    'privacy.html 7 "Email queue: 90 days after the email is sent or dropped"; 0006 purge_old_email_data() counts from when it was queued', false),
  ('gift_messages_used', interval '30 days', 'Gift messages, cleared 30 days after the gift was redeemed, and at once when it was cancelled or revoked. The gift record stays.',
    'privacy.html 3 "we delete it 30 days after the code is used, when the gift is cancelled"; 0033 purge_referral_data()', false),
  ('gift_messages_unused', interval '13 months', 'Gift messages never redeemed, cleared 13 months after the gift was made. The gift record stays.',
    'privacy.html 3 "and in any case after 13 months"; 0033 purge_referral_data()', false),
  ('gifts_unpaid', interval '7 days', 'Gifts started but never paid for, counted from when they were started.',
    'docs/referrals.md; 0033 purge_referral_data() (not in privacy.html)', true),
  ('insurer_leads_sent', interval '30 days', 'Details passed to an insurer, counted from when the insurer received them. The consent record and the referral stay.',
    'privacy.html 7 "Deleted 30 days after the insurer receives them"; 0007 purge_old_insurer_leads()', false),
  ('insurer_leads_unsent', interval '7 days', 'Details for an insurer that were never delivered (waiting or failed), counted from when they were given.',
    'privacy.html 7 "7 days if they could not be delivered"; 0007 purge_old_insurer_leads()', false),
  ('live_trials', interval '30 days', 'Shared live trials (settings, moments, actions, swaps, reminders sent, the copy of the simulation), counted from when they ended; one nobody ended counts as ended when it was due to finish.',
    'privacy.html 7 "Shared live trial: 30 days after the trial ends"; 0011 purge_old_live_data()', false),
  ('partner_invites_unused', interval '12 months', 'Partner invitations nobody accepted, counted from when they ran out or were cancelled.',
    'privacy.html 7 "Partner invitations nobody used: 12 months after they ran out or were cancelled"; 0004 purge_old_partner_invites()', false),
  ('partner2_deliveries', interval '30 days', 'Partner webhook delivery log entries that were delivered, failed or cancelled, counted from when they were made.',
    'docs/partners2.md (a proposal); 0034 purge_partners2(); legal-review list P89 (not in privacy.html)', true),
  ('partner2_logos', interval '90 days', 'Partner logos rejected, replaced or withdrawn, counted from the decision.',
    'docs/partners2.md (a proposal); 0034 purge_partners2(); legal-review list P89 (not in privacy.html)', true),
  ('pilot_code_tries', interval '2 days', 'Wrong pilot codes typed (account and time, not the code).',
    'privacy.html 7 "Wrong pilot codes typed: 2 days"; 0018 pilot_purge()', false),
  ('pilot_feedback_images', interval '90 days', 'The picture sent with pilot feedback, cleared 90 days after it was sent. The feedback stays until pilot_feedback.',
    'privacy.html 7 "a picture 90 days"; 0018 pilot_purge()', false),
  ('pilot_surveys', interval '12 months', 'Pilot entry and exit survey answers, counted from when they were sent.',
    'privacy.html 4 "We keep survey answers for 12 months"; 0043 pilot_survey_purge(); legal-review list P140 (an ASSUMPTION)', true),
  ('push_subscriptions', interval '6 months', 'Devices for reminders that nothing has reached for 6 months, and those that failed 10 times in a row (at once).',
    'privacy.html 7 "10 failed attempts in a row, 6 months with nothing delivered"; 0011 purge_old_live_data()', false),
  ('referral_attempts', interval '30 days', 'Attempts to link an invite (account and time).',
    'privacy.html 3 "Attempts to link invites are kept for 30 days"; 0033 purge_referral_data()', false),
  ('referral_audit', interval '24 months', 'The log of gift, invite and partner code actions (account numbers, no names, emails or messages). At least 24 months: its guard refuses younger lines.',
    'privacy.html 3 "is kept for 24 months"; 0033 purge_referral_data()', false),
  ('referral_devices', interval '12 months', 'Hashes of the random number made for each device that uses an invite, counted from when it was last seen.',
    'privacy.html 3 "for 12 months"; 0033 purge_referral_data()', false),
  ('test_attempts', interval '24 months', 'Theory question tries marked online, counted from the start; not a try a certificate was issued on.',
    'privacy.html 7 "Theory question tries marked online: 24 months"; 0017 purge_old_test_attempts()', false),
  ('waitlist_confirm_tokens', interval '1 day', 'The hashed code of a waitlist confirmation link, cleared a day after the link ran out. The sign-up stays.',
    'privacy.html 7 "Unused confirmation codes are deleted a day after they run out"; 0006 purge_old_email_data()', false);


-- ---------------------------------------------------------------------------------------------------
-- What each new item deletes (wrapping retention_targets) or clears (retention_clears). $1 is the cut-off time (now()
-- minus the item's period). Fixed text only: nothing here comes from a caller.
-- ---------------------------------------------------------------------------------------------------
alter function public.retention_targets() rename to retention_targets_before_schedule;
revoke execute on function public.retention_targets_before_schedule() from public, anon, authenticated;
create or replace function public.retention_targets()
returns table (item text, tbl text, pred text)
language sql
immutable
set search_path = ''
as $$
  select * from public.retention_targets_before_schedule()
  union all values
    ('analytics_events', 'public.analytics_events', 't.day < ($1 at time zone ''utc'')::date'),
    ('backer_attempts', 'public.backer_attempts', 't.at < $1'),
    ('council_codes', 'public.council_codes', 'least(t.expires_at, coalesce(t.revoked_at, t.expires_at)) < $1'),
    ('council_handoffs', 'public.examiner_handoffs', 't.expires_at <= now() and $1 is not null'),
    ('email_events', 'public.email_events', 't.created_at < $1'),
    ('email_outbox', 'public.scheduled_sends', 't.status not in (''pending'', ''sending'') and t.created_at < $1'),
    ('gifts_unpaid', 'public.gifts', 't.status = ''pending'' and t.created_at < $1'),
    ('insurer_leads_sent', 'public.insurer_leads', 't.status = ''forwarded'' and t.forwarded_at < $1'),
    ('insurer_leads_unsent', 'public.insurer_leads', 't.status <> ''forwarded'' and t.created_at < $1'),
    ('live_trials', 'public.live_trials', 'coalesce(t.ended_at, t.ends_at) < $1'),
    ('partner_invites_unused', 'public.partner_invites', 't.accepted_at is null and least(t.expires_at, coalesce(t.revoked_at, t.expires_at)) < $1'),
    ('partner2_deliveries', 'public.partner2_deliveries', 't.status in (''delivered'', ''failed'', ''cancelled'') and t.created_at < $1'),
    ('partner2_logos', 'public.partner2_logos', 't.status in (''rejected'', ''replaced'', ''withdrawn'') and coalesce(t.decided_at, t.created_at) < $1'),
    ('pilot_code_tries', 'public.pilot_code_tries', 't.at < $1'),
    ('pilot_surveys', 'public.pilot_survey_responses', 't.created_at < $1'),
    ('push_subscriptions', 'public.push_subscriptions', 't.failures >= 10 or coalesce(t.last_ok_at, t.created_at) < $1'),
    ('referral_attempts', 'public.referral_attempts', 't.at < $1'),
    ('referral_audit', 'public.referral_audit', 't.at < $1'),
    ('referral_devices', 'public.referral_devices', 't.seen_at < $1'),
    ('test_attempts', 'public.test_attempts', 't.started_at < $1 and not exists (select 1 from public.certificates c where c.attempt_id = t.id)');
$$;

-- Fields cleared rather than rows deleted: (item, table, what to set, which rows). Each condition stops matching once
-- the field is cleared, so a second run changes nothing.
create or replace function public.retention_clears()
returns table (item text, tbl text, setx text, pred text)
language sql
immutable
set search_path = ''
as $$
  values
    ('backer_emails_redeemed', 'public.backers', 'email = null, email_purged_at = now()',
       't.email is not null and (t.redeemed_at < $1 or t.revoked_at is not null)'),
    ('backer_emails_unredeemed', 'public.backers', 'email = null, email_purged_at = now()',
       't.email is not null and t.issued_at < $1'),
    ('gift_messages_used', 'public.gifts', 'message = null, message_purged_at = now()',
       't.message is not null and (t.redeemed_at < $1 or t.revoked_at is not null or t.status = ''cancelled'')'),
    ('gift_messages_unused', 'public.gifts', 'message = null, message_purged_at = now()',
       't.message is not null and t.created_at < $1'),
    ('pilot_feedback_images', 'public.pilot_feedback', 'image = null',
       't.image is not null and t.created_at < $1'),
    ('waitlist_confirm_tokens', 'public.waitlist', 'confirm_token_hash = null, confirm_expires_at = null',
       't.confirm_expires_at < $1');
$$;

-- One item, table by table: rows deleted or cleared (with p_dry_run, only counted). Nothing for an empty period.
create or replace function public.retention_apply_detail(p_item text, p_period interval, p_dry_run boolean)
returns table (tbl text, action text, n bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  tg record;
  c bigint;
  cutoff timestamptz;
begin
  if p_period is null then return; end if;
  if p_period < interval '1 day' then raise exception 'invalid_input'; end if;
  cutoff := now() - p_period;
  for tg in
    select r.tbl as t, 'delete'::text as a, r.pred as p, null::text as s from public.retention_targets() r where r.item = p_item
    union all
    select x.tbl, 'clear', x.pred, x.setx from public.retention_clears() x where x.item = p_item
  loop
    if p_dry_run then
      execute format('select count(*) from %s t where %s', tg.t, tg.p) into c using cutoff;
    elsif tg.a = 'delete' then
      execute format('with d as (delete from %s t where %s returning 1) select count(*) from d', tg.t, tg.p) into c using cutoff;
    else
      execute format('with d as (update %s t set %s where %s returning 1) select count(*) from d', tg.t, tg.s, tg.p) into c using cutoff;
    end if;
    tbl := tg.t; action := tg.a; n := c;
    return next;
  end loop;
end;
$$;

-- 0021's function, same name and arguments, now covering cleared fields too (purge_old_meetups and retention_preview
-- call it).
create or replace function public.retention_apply(p_item text, p_period interval, p_dry_run boolean)
returns bigint
language sql
security definer
set search_path = ''
as $$
  select coalesce(sum(d.n), 0)::bigint from public.retention_apply_detail(p_item, p_period, p_dry_run) d;
$$;


-- ---------------------------------------------------------------------------------------------------
-- 2. The switch and the run
-- ---------------------------------------------------------------------------------------------------
create table public.retention_control (
  id                boolean primary key default true check (id),
  retention_enabled boolean not null default false,          -- OFF until the owner agrees the periods (D10)
  changed_at        timestamptz,
  changed_by        text check (char_length(changed_by) <= 254),   -- the admin's email, or "database owner"
  reason            text check (char_length(reason) <= 1000)
);
insert into public.retention_control (id) values (true);

alter table public.retention_runs
  add column dry_run boolean not null default false,
  add column enabled boolean,                                 -- the switch at the time
  add column via     text check (via in ('database', 'service', 'admin')),   -- pg_cron or the SQL editor; a Worker; the console
  add column detail  jsonb;                                    -- [{ item, table, action, rows }]
comment on column public.retention_runs.deleted is 'Per item: rows deleted or cleared (in a dry run, rows that would be), or "off" when the item has no period.';

-- The run itself. p_dry_run null: real if the switch is on, otherwise dry. Returns
--   { run_id, dry_run, enabled, items: { item: rows or "off" }, tables: { table: rows }, rows: [{ item, table, action, rows }] }
create or replace function public.retention_run_core(p_dry_run boolean, p_via text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  on_ boolean;
  dry boolean;
  s record;
  d record;
  total bigint;
  items jsonb := '{}'::jsonb;
  tables jsonb := '{}'::jsonb;
  rows jsonb := '[]'::jsonb;
  rid bigint;
begin
  perform pg_advisory_xact_lock(hashtext('trialrun.run_retention'));   -- two runs never overlap
  select c.retention_enabled into on_ from public.retention_control c where c.id;
  on_ := coalesce(on_, false);
  dry := coalesce(p_dry_run, not on_);
  if not dry and not on_ then raise exception 'retention_disabled'; end if;
  if not dry then perform set_config('trialrun.referral_purge', 'on', true); end if;   -- the referral log's guard (0033)
  for s in select x.item, x.period from public.retention_settings x order by x.item loop
    if s.period is null then
      items := items || jsonb_build_object(s.item, 'off');
      continue;
    end if;
    total := 0;
    for d in select * from public.retention_apply_detail(s.item, s.period, dry) loop
      total := total + d.n;
      tables := tables || jsonb_build_object(d.tbl, coalesce((tables ->> d.tbl)::bigint, 0) + d.n);
      rows := rows || jsonb_build_array(jsonb_build_object('item', s.item, 'table', d.tbl, 'action', d.action, 'rows', d.n));
    end loop;
    items := items || jsonb_build_object(s.item, total);
  end loop;
  if not dry then perform set_config('trialrun.referral_purge', 'off', true); end if;
  insert into public.retention_runs (deleted, dry_run, enabled, via, detail) values (items, dry, on_, p_via, rows) returning id into rid;
  delete from public.retention_runs r where r.ran_at < now() - interval '2 years';
  return jsonb_build_object('run_id', rid, 'dry_run', dry, 'enabled', on_, 'items', items, 'tables', tables, 'rows', rows);
end;
$$;

-- 0021's function, same name and argument. For the schedule (pg_cron), the SQL editor and the service role (a Worker's
-- daily cron): null or no argument follows the switch; true is always a dry run; false is refused while the switch is off.
create or replace function public.run_retention(p_dry_run boolean default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  claims text := nullif(current_setting('request.jwt.claims', true), '');
  role_ text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), case when claims is not null then claims::jsonb ->> 'role' end);
begin
  return public.retention_run_core(p_dry_run, case when role_ = 'service_role' then 'service' else 'database' end);
end;
$$;

-- The switch, for the owner in the SQL editor (one line, docs/retention.md):
--   select public.retention_switch(true, 'D10 agreed on <date>: the periods in docs/retention.md');
-- Recorded in the audit log, with the periods in force at that moment.
create or replace function public.retention_switch(p_on boolean, p_reason text, p_by text default 'database owner')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  periods jsonb;
begin
  if p_on is null then raise exception 'invalid_input'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  update public.retention_control c set retention_enabled = p_on, changed_at = now(), changed_by = left(coalesce(p_by, 'database owner'), 254),
    reason = left(btrim(p_reason), 1000) where c.id;
  select coalesce(jsonb_object_agg(r.item, r.period::text order by r.item), '{}'::jsonb) into periods
    from public.retention_settings r where r.period is not null;
  perform public.admin_log(case when p_on then 'retention_enabled' else 'retention_disabled' end, 'retention', 'retention_enabled', p_reason,
    jsonb_build_object('enabled', p_on, 'by', coalesce(p_by, 'database owner'), 'periods', periods));
  return jsonb_build_object('enabled', p_on);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The admin console (js/admin/retention.js): admins only
-- ---------------------------------------------------------------------------------------------------
-- A run's summary for the console.
create or replace function public.retention_run_json(r public.retention_runs)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when r.id is null then null else jsonb_build_object('id', r.id, 'ran_at', r.ran_at, 'dry_run', r.dry_run, 'enabled', r.enabled,
    'via', r.via, 'items', r.deleted, 'rows', coalesce(r.detail, '[]'::jsonb),
    'total', (select coalesce(sum((e.value #>> '{}')::bigint), 0) from jsonb_each(r.deleted) e where jsonb_typeof(e.value) = 'number')) end;
$$;

-- Counts and settings only: no personal data, so opening it is not recorded.
create or replace function public.admin_retention_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c public.retention_control%rowtype;
  sched boolean;
  last_any public.retention_runs%rowtype;
  last_dry public.retention_runs%rowtype;
  last_real public.retention_runs%rowtype;
begin
  perform public.require_admin('admin');
  select * into c from public.retention_control x where x.id;
  if to_regclass('cron.job') is not null then
    execute 'select exists (select 1 from cron.job j where j.jobname = ''trialrun-retention'' and coalesce(j.active, true))' into sched;
  end if;
  select * into last_any from public.retention_runs r order by r.id desc limit 1;
  select * into last_dry from public.retention_runs r where r.dry_run order by r.id desc limit 1;
  select * into last_real from public.retention_runs r where not r.dry_run order by r.id desc limit 1;
  return jsonb_build_object(
    'enabled', coalesce(c.retention_enabled, false), 'changed_at', c.changed_at, 'changed_by', c.changed_by, 'reason', c.reason,
    'pg_cron', to_regclass('cron.job') is not null, 'scheduled', sched,
    'last_run', public.retention_run_json(last_any), 'last_dry_run', public.retention_run_json(last_dry), 'last_real_run', public.retention_run_json(last_real),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('item', s.item, 'what', s.what, 'source', s.source, 'assumption', s.assumption,
                'months', case when s.period is null then null else (extract(year from s.period) * 12 + extract(month from s.period))::int end,
                'days', case when s.period is null then null else extract(day from s.period)::int end,
                'tables', (select coalesce(jsonb_agg(distinct x.tbl), '[]'::jsonb) from (
                   select t.tbl from public.retention_targets() t where t.item = s.item
                   union all select k.tbl from public.retention_clears() k where k.item = s.item) x))
              order by s.period is null, s.item), '[]'::jsonb) from public.retention_settings s),
    'runs', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'ran_at', r.ran_at, 'dry_run', r.dry_run, 'via', r.via,
               'total', public.retention_run_json(r) -> 'total') order by r.id desc), '[]'::jsonb)
             from public.retention_runs r where r.id in (select x.id from public.retention_runs x order by x.id desc limit 10)));
end;
$$;

-- A dry run now, from the console: counts only, deletes nothing. Recorded in the audit log and in retention_runs.
create or replace function public.admin_retention_dry_run(p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  perform public.require_admin('admin', p_reason);
  out := public.retention_run_core(true, 'admin');
  perform public.admin_log('retention_dry_run', 'retention', out ->> 'run_id', p_reason,
    jsonb_build_object('total', (select coalesce(sum((e.value #>> '{}')::bigint), 0) from jsonb_each(out -> 'items') e where jsonb_typeof(e.value) = 'number')));
  return out;
end;
$$;

-- Turn the scheduled clean-up on (p_confirm must be ENABLE) or off (a reason is enough). Admins only; recorded.
create or replace function public.admin_retention_switch(p_on boolean, p_reason text, p_confirm text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  if p_on is null then raise exception 'invalid_input'; end if;
  if p_on and coalesce(btrim(p_confirm), '') <> 'ENABLE' then raise exception 'confirm_required'; end if;
  return public.retention_switch(p_on, p_reason, (select u.email from auth.users u where u.id = auth.uid()));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- 1 (continued). The inventory: every table, and what happens to it
-- ---------------------------------------------------------------------------------------------------
--   period   rows are deleted (or fields cleared) after a period: items names the retention_settings rows (an empty
--            period there means "to be confirmed": nothing is deleted yet); via names the table whose rows take these
--            with them (on delete cascade).
--   account  kept while the account exists, deleted with it (delete_user_data, or on delete cascade).
--   unset    kept with no period set yet: records kept after the account is deleted (without the link), or kept until
--            staff remove them. Each is in the legal-review list's "Retention gaps".
--   none     no personal data (settings, reference lists, counts).
create table public.retention_inventory (
  tbl   text primary key,                                                 -- schema.table
  rule  text not null check (rule in ('period', 'account', 'unset', 'none')),
  items text[] not null default '{}',
  via   text,
  note  text not null check (char_length(note) between 1 and 400),
  check (rule <> 'period' or cardinality(items) > 0 or via is not null)
);

insert into public.retention_inventory (tbl, rule, items, via, note) values
  ('auth.users', 'account', '{}', null, 'The account. Until the person deletes it; no deletion after inactivity is built (privacy.html 7 "Not set yet").'),
  ('public.account_deletions', 'period', '{account_deletions}', null, 'Account id and when, to delete again after restoring a backup. Period to be confirmed (at least as long as backups).'),
  ('public.admin_audit', 'unset', '{}', null, 'What staff did. Append-only; no period set (legal-review list: 6 years proposed).'),
  ('public.admin_users', 'account', '{}', null, 'Staff roles. Until removed with SQL, or the account is deleted.'),
  ('public.ai_answer_reports', 'period', '{ai_answer_reports}', null, 'Closed reports about AI answers. Period to be confirmed; kept without the account after deletion until then.'),
  ('public.analytics_catalogue', 'none', '{}', null, 'The list of allowed usage statistics events.'),
  ('public.analytics_events', 'period', '{analytics_events}', null, 'Usage statistics, never linked to an account. 13 months, or at once when turned off.'),
  ('public.analytics_hourly', 'none', '{}', null, 'Counts per hour for the rate limit (analytics_purge deletes them after 2 days).'),
  ('public.backer_attempts', 'period', '{backer_attempts}', null, 'Attempts to redeem a backer code. 30 days.'),
  ('public.backer_poll_options', 'none', '{}', null, 'Poll answers to choose from.'),
  ('public.backer_polls', 'none', '{}', null, 'Backer poll questions.'),
  ('public.backer_sends', 'unset', '{}', null, 'Which outbox email carried which backer''s code. Goes with the backer record; no period set (P60).'),
  ('public.backer_tiers', 'none', '{}', null, 'Kickstarter reward tiers.'),
  ('public.backer_votes', 'unset', '{}', null, 'Founding backers'' votes: kept counted, without the account, after deletion; no period set (P34).'),
  ('public.backers', 'period', '{backer_emails_redeemed,backer_emails_unredeemed}', null, 'Email addresses cleared on their timetable; the reward record itself has no period set (P34).'),
  ('public.blocks', 'account', '{}', null, 'People someone blocked. Deleted with either account.'),
  ('public.certificates', 'account', '{}', null, 'Pass certificates. Until the account is deleted.'),
  ('public.checkin_answers', 'period', '{checkin_answers}', null, 'Outcome check-in answers. Period to be confirmed (OC08); deleted with the account or on stopping.'),
  ('public.checkin_consents', 'account', '{}', null, 'Check-in consent wording and changes. Until the account is deleted (OC08).'),
  ('public.checkin_enrolments', 'account', '{}', null, 'Who takes part in check-ins. Until stopped or the account is deleted.'),
  ('public.cohort_memberships', 'account', '{}', null, 'Partner group membership and shared progress. Sharing ends at once when stopped; the rest with the account.'),
  ('public.community_sanctions', 'unset', '{}', null, 'Warnings, suspensions and bans, with the ban email hash. Kept without the account; no period set (P14).'),
  ('public.companion_entries', 'account', '{}', 'public.companion_pets', 'Companion entries. Go with their record (on delete cascade).'),
  ('public.companion_pets', 'account', '{}', null, 'Companion records. Until the owner deletes them or the account (P41).'),
  ('public.concern_reports', 'period', '{moderation_reports,moderation_reports_escalated}', null, 'Concerns from the support page. Closed ones after a period to be confirmed.'),
  ('public.consents', 'period', '{consent_history}', null, 'Consent answers. Replaced answers after a period to be confirmed; the latest while the account exists.'),
  ('public.council_codes', 'period', '{council_codes}', null, 'Council invite links. 12 months after they stopped or expired.'),
  ('public.council_consents', 'account', '{}', null, 'Council sharing consents. Kept when a link goes; deleted with the account.'),
  ('public.council_links', 'account', '{}', null, 'A person''s consented link to a council. Until stopped or the account is deleted.'),
  ('public.council_orgs', 'none', '{}', null, 'Which partner organisations are councils.'),
  ('public.directory_applications', 'unset', '{}', null, 'Provider directory applications, with contact details. No period set (P52).'),
  ('public.directory_bodies', 'none', '{}', null, 'Accepted membership bodies.'),
  ('public.directory_history', 'unset', '{}', 'public.directory_applications', 'Status changes of an application, with staff ids and reasons. Go with the application; no period set (P52).'),
  ('public.directory_notes', 'unset', '{}', 'public.directory_applications', 'Staff notes on an application. Go with the application; no period set (P52).'),
  ('public.email_events', 'period', '{email_events}', null, 'Email delivery events, address hashed. 24 months.'),
  ('public.email_preferences', 'account', '{}', null, 'Email choices. Until the account is deleted; for people with no account, no period set.'),
  ('public.email_suppression', 'unset', '{}', null, 'Hashed addresses never to email. Kept after deletion; no period set.'),
  ('public.entitlements', 'unset', '{}', null, 'Pass purchase records. Kept for tax without the account; no period set (the delete page says up to 6 years).'),
  ('public.examiner_handoffs', 'period', '{council_handoffs}', null, 'Hand-offs to an examiner. Deleted at expiry (90 days, a placeholder: P126).'),
  ('public.examiner_listings', 'none', '{}', null, 'Places an examiner organisation is listed for.'),
  ('public.filter_reviews', 'period', '{}', 'public.meetups', 'Meet-ups that hit a word filter review term. Go with the meet-up.'),
  ('public.gifts', 'period', '{gift_messages_used,gift_messages_unused,gifts_unpaid}', null, 'Gift messages cleared on their timetable; unpaid gifts after 7 days; the gift record itself has no period set.'),
  ('public.household_invites', 'period', '{household_invites}', null, 'Household invite codes. Old codes after a period to be confirmed.'),
  ('public.household_members', 'account', '{}', null, 'Who is in a household. Until they leave or delete the account.'),
  ('public.households', 'account', '{}', null, 'Households. Until nobody is left in them.'),
  ('public.insurer_consents', 'unset', '{}', null, 'Insurer consent and withdrawal records. Kept as evidence without the account; no period set.'),
  ('public.insurer_leads', 'period', '{insurer_leads_sent,insurer_leads_unsent}', null, 'Details for an insurer. 30 days after delivery, 7 days if undelivered, at once on withdrawal.'),
  ('public.insurer_referrals', 'none', '{}', null, 'One row per lead sent, for fees. No personal data.'),
  ('public.kickops_campaign', 'none', '{}', null, 'Campaign totals and checklist.'),
  ('public.launch_settings', 'none', '{}', null, 'Launch kit settings.'),
  ('public.lifecycle_settings', 'account', '{}', null, 'Lifecycle message choices. Until the account is deleted.'),
  ('public.live_actions', 'period', '{}', 'public.live_trials', 'Actions in a shared trial. Go with the trial.'),
  ('public.live_moments', 'period', '{}', 'public.live_trials', 'Moments of a shared trial. Go with the trial.'),
  ('public.live_pings', 'period', '{}', 'public.live_trials', 'Reminders sent in a shared trial. Go with the trial.'),
  ('public.live_swaps', 'period', '{}', 'public.live_trials', 'Swaps in a shared trial. Go with the trial.'),
  ('public.live_trials', 'period', '{live_trials}', null, 'Shared live trials. 30 days after they end.'),
  ('public.marking_settings', 'none', '{}', null, 'Whether server marking is required.'),
  ('public.meetup_attendees', 'period', '{}', 'public.meetups', 'Who joined a meet-up. Go with the meet-up.'),
  ('public.meetup_checkins', 'period', '{}', 'public.meetups', 'After-meet-up check-ins. Go with the meet-up.'),
  ('public.meetup_notices', 'period', '{}', 'public.meetups', 'Meet-up notices. Go with the meet-up.'),
  ('public.meetup_organisers', 'account', '{}', null, 'Organiser verification. Until the account is deleted.'),
  ('public.meetup_settings', 'none', '{}', null, 'Meet-up rules.'),
  ('public.meetup_waitlist', 'period', '{}', 'public.meetups', 'Meet-up waiting lists. Go with the meet-up.'),
  ('public.meetups', 'period', '{meetups_past}', null, 'Meet-ups. 90 days after they ended; not while a report is open.'),
  ('public.moderation_actions', 'unset', '{}', null, 'Moderation actions. No period set.'),
  ('public.moderation_notes', 'period', '{}', 'public.reports', 'Notes on reports and concerns. Go with the report or concern.'),
  ('public.partner2_batch_invites', 'period', '{}', 'public.partner_invites', 'Bulk invite codes (hashes). Go with the invitation.'),
  ('public.partner2_batches', 'unset', '{}', null, 'Bulk invite batches made by partner staff. No period set.'),
  ('public.partner2_deliveries', 'period', '{partner2_deliveries}', null, 'Partner webhook delivery log. 30 days (a proposal: P89).'),
  ('public.partner2_invite_packs', 'period', '{}', 'public.partner_invites', 'Which hand-over pack goes with an invitation. Go with the invitation.'),
  ('public.partner2_logos', 'period', '{partner2_logos}', null, 'Partner logos. Rejected, replaced or withdrawn ones after 90 days (a proposal: P89).'),
  ('public.partner2_members', 'account', '{}', 'public.cohort_memberships', 'What a member shares with a partner. Goes with the membership.'),
  ('public.partner2_milestones', 'account', '{}', 'public.cohort_memberships', 'Milestones a member reached. Go with the membership.'),
  ('public.partner2_packs', 'unset', '{}', null, 'Partner hand-over packs, with the staff account that made them. No period set.'),
  ('public.partner2_settings', 'none', '{}', null, 'Partner organisation settings.'),
  ('public.partner2_webhooks', 'none', '{}', null, 'Partner webhook addresses and secrets.'),
  ('public.partner_audit', 'unset', '{}', null, 'Partner organisation activity log. No period set.'),
  ('public.partner_code_uses', 'unset', '{}', null, 'Which account used which partner code. Kept without the account; no period set.'),
  ('public.partner_codes', 'none', '{}', null, 'Partner codes (hashes).'),
  ('public.partner_consents', 'account', '{}', null, 'Partner sharing choices. Deleted with the account.'),
  ('public.partner_invites', 'period', '{partner_invites_unused}', null, 'Partner invitations. Unused ones 12 months after they ran out or were cancelled.'),
  ('public.partner_members', 'account', '{}', null, 'Partner staff. Until removed or the account is deleted.'),
  ('public.partner_orgs', 'unset', '{}', null, 'Partner organisations. No period set.'),
  ('public.partner_plans', 'none', '{}', null, 'Partner price list.'),
  ('public.partner_staff_invites', 'period', '{partner_staff_invites}', null, 'Partner colleague links. Old links after a period to be confirmed.'),
  ('public.partners_insurers', 'none', '{}', null, 'Insurers with an agreement (business details).'),
  ('public.payment_events', 'unset', '{}', null, 'Ids of payment webhook events already handled. No period set.'),
  ('public.pilot_code_tries', 'period', '{pilot_code_tries}', null, 'Wrong pilot codes typed. 2 days.'),
  ('public.pilot_codes', 'period', '{pilot_codes}', null, 'Pilot invite codes. Old codes after a period to be confirmed.'),
  ('public.pilot_cohorts', 'none', '{}', null, 'Pilot group labels.'),
  ('public.pilot_feedback', 'period', '{pilot_feedback,pilot_feedback_images}', null, 'Pilot feedback. 12 months, the picture 90 days.'),
  ('public.pilot_members', 'account', '{}', null, 'Pilot group membership. Until they leave or delete the account.'),
  ('public.pilot_survey_responses', 'period', '{pilot_surveys}', null, 'Pilot survey answers. 12 months (an assumption: P140).'),
  ('public.profiles', 'account', '{}', null, 'Profile. Until the account is deleted.'),
  ('public.progress', 'account', '{}', null, 'Progress saved online. Until the account is deleted.'),
  ('public.push_prefs', 'account', '{}', null, 'Reminder choices. Until the account is deleted.'),
  ('public.push_subscriptions', 'period', '{push_subscriptions}', null, 'Devices for reminders. 6 months unused or 10 failures.'),
  ('public.qa_answers', 'period', '{}', 'public.qa_questions', 'Expert answers. Go with the question.'),
  ('public.qa_experts', 'account', '{}', null, 'Verified experts. Until revoked or the account is deleted.'),
  ('public.qa_questions', 'period', '{expert_qa}', null, 'Expert Q&A questions. Period to be confirmed (P101).'),
  ('public.qa_settings', 'none', '{}', null, 'Q&A limits.'),
  ('public.qa_votes', 'period', '{}', 'public.qa_answers', 'Helpful votes. Go with the answer.'),
  ('public.referral_attempts', 'period', '{referral_attempts}', null, 'Attempts to link an invite. 30 days.'),
  ('public.referral_audit', 'period', '{referral_audit}', null, 'Gift, invite and partner code log. 24 months.'),
  ('public.referral_devices', 'period', '{referral_devices}', null, 'Device hashes for invites. 12 months.'),
  ('public.referral_links', 'account', '{}', null, 'A person''s invite link. Until the account is deleted.'),
  ('public.referral_rewards', 'account', '{}', null, 'Thank-yous earned. Deleted with the referrer''s account.'),
  ('public.referral_rules', 'none', '{}', null, 'Referral rules.'),
  ('public.referrals', 'unset', '{}', null, 'Who invited whom. Kept without the accounts after deletion; no period set.'),
  ('public.reports', 'period', '{moderation_reports,moderation_reports_escalated}', null, 'Reports about meet-ups and people. Closed ones after a period to be confirmed.'),
  ('public.research_consents', 'account', '{}', null, 'Research consent wording and changes. Until the account is deleted.'),
  ('public.research_enrolments', 'account', '{}', null, 'Who agreed to research use. Until stopped or the account is deleted.'),
  ('public.research_exports', 'unset', '{}', null, 'Research export manifests, with the admin''s email. No period set.'),
  ('public.research_inclusions', 'account', '{}', null, 'Which exports an account was in (not which row). Until the account is deleted.'),
  ('public.research_settings', 'none', '{}', null, 'Research de-identification settings.'),
  ('public.retention_control', 'none', '{}', null, 'The retention switch.'),
  ('public.retention_inventory', 'none', '{}', null, 'This list.'),
  ('public.retention_runs', 'none', '{}', null, 'Counts of each retention run. 2 years.'),
  ('public.retention_settings', 'none', '{}', null, 'Retention periods.'),
  ('public.scheduled_sends', 'period', '{email_outbox}', null, 'The email outbox. 90 days.'),
  ('public.support_items', 'unset', '{}', null, 'Support inbox items. Go with their feedback or concern; otherwise no period set (P44).'),
  ('public.support_notes', 'unset', '{}', 'public.support_items', 'Staff notes on support items. Go with the item; no period set (P44).'),
  ('public.test_answer_key', 'none', '{}', null, 'The answer key.'),
  ('public.test_attempts', 'period', '{test_attempts}', null, 'Theory tries marked online. 24 months, except a try with a certificate.'),
  ('public.video_audit', 'unset', '{}', null, 'Video hub log. No period set (P107).'),
  ('public.video_clips', 'unset', '{}', null, 'Video clips with release references. No period set (P107).'),
  ('public.video_reviews', 'unset', '{}', 'public.video_clips', 'Reviews of a clip, with staff initials. Go with the clip; no period set (P107).'),
  ('public.video_staff', 'account', '{}', null, 'Video editors and reviewers. Until removed or the account is deleted.'),
  ('public.waitlist', 'period', '{waitlist_unconfirmed,waitlist_confirm_tokens}', null, 'Waitlist sign-ups. Unconfirmed ones after a period to be confirmed; confirmed ones: no period set.'),
  ('public.waitlist_queue', 'period', '{}', 'public.waitlist', 'Launch queue places and campaign tags. Go with the sign-up.'),
  ('public.word_filter_terms', 'none', '{}', null, 'Word filter terms.');


-- ---------------------------------------------------------------------------------------------------
-- 3. The schedule
-- ---------------------------------------------------------------------------------------------------
-- Every night at 03:23 UTC (the time and the job name 0021 used): `select public.run_retention(null);`. pg_cron's
-- cron.schedule with an existing name replaces that job's command, so 0021's job (which ran run_retention() with
-- 0021's meaning) becomes this one. Returns what it did. Safe to run again.
-- If pg_cron is switched on later (Database, Extensions, pg_cron): select public.retention_schedule();
-- To stop the schedule: select cron.unschedule('trialrun-retention');
create or replace function public.retention_schedule()
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null then return 'pg_cron is not installed: nothing scheduled'; end if;
  execute 'select cron.schedule($1, $2, $3)' using 'trialrun-retention', '23 3 * * *', 'select public.run_retention(null);';
  return 'scheduled: trialrun-retention, 23 3 * * *';
end;
$$;
do $$ begin perform public.retention_schedule(); end $$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.retention_control   enable row level security;
alter table public.retention_inventory enable row level security;
-- No policies: nobody reads or changes these through the API. The console reads them through admin_retention_status().
revoke all on public.retention_control, public.retention_inventory from anon, authenticated;

revoke execute on function public.retention_targets(), public.retention_clears(), public.retention_apply_detail(text, interval, boolean),
  public.retention_apply(text, interval, boolean), public.retention_run_core(boolean, text), public.run_retention(boolean),
  public.retention_switch(boolean, text, text), public.retention_run_json(public.retention_runs), public.retention_schedule(),
  public.admin_retention_status(), public.admin_retention_dry_run(text), public.admin_retention_switch(boolean, text, text)
  from public, anon, authenticated;
-- The console's three: each checks the admin role itself.
grant execute on function public.admin_retention_status(), public.admin_retention_dry_run(text), public.admin_retention_switch(boolean, text, text)
  to authenticated;
-- The service role (a Worker's daily cron, instead of pg_cron) may run the clean-up, as since 0021; never the switch.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    -- what deletes without the switch, or changes it: never the service role (it holds Supabase's default grant)
    revoke execute on function public.retention_switch(boolean, text, text), public.retention_run_core(boolean, text),
      public.retention_apply_detail(text, interval, boolean), public.retention_apply(text, interval, boolean),
      public.retention_clears(), public.retention_schedule() from service_role;
    grant execute on function public.run_retention(boolean) to service_role;
  end if;
end $$;
