-- 0021: privacy hardening (docs/security-review.md "Privacy hardening", docs/legal-review-list.md P36 to P41).
--
-- Needs 0001 to 0020 (it reads tables from all of them). Self-contained: it adds its own tables and functions and wraps
-- two existing functions the way 0008 and 0018 did (rename, then a new function of the same name that calls the old one),
-- so a later migration can wrap them again.
--
-- 1. Download my data
--    user_data_export(uid)   everything stored about one account, as one JSON document. Closed to the app.
--    export_my_data()        the signed-in person's own copy (the app's "Download my data" in Me, js/cloud.js exportMyData).
--    admin_export_user()     the admin console's subject access export now also includes every section of
--                            user_data_export (test attempts, backer rewards and votes, partner invites they accepted,
--                            live swaps, staff role...). What it had before stays as it was, including "reports about them",
--                            which only the admin export has (third-party data; see docs/moderation-policy.md).
--
-- 2. Delete my data
--    delete_user_data(uid)   (used by delete_my_account, admin_delete_user and delete-account.html) now also
--                            - clears the email address from concerns the person sent and from partner invitations sent to
--                              them (the concern itself, and the partner's reference, stay);
--                            - renames a household that keeps other members back to "Our household" if its name contains
--                              the person's name;
--                            - records a tombstone in account_deletions (the account id and when; nothing else), so
--                              deletions can be applied again after restoring a backup.
--                            Then everything 0001 to 0020 did. Households the person owns: see supabase/README.md section 15.
--
-- 3. Retention clean-ups, ready to switch on (decision D10: retention periods, still open with the owner)
--    retention_settings      one row per kind of data, with its period. Every period starts empty (null), and an empty
--                            period means OFF: nothing is deleted until the owner sets a period with SQL.
--    run_retention(dry)      deletes what is older than each set period (dry run: only counts), and records each run in
--                            retention_runs. Scheduled nightly with pg_cron if it is installed (below), or call it from a
--                            Worker's daily cron with the service role.
--    retention_preview()     how many rows a period would delete today, without deleting anything.
--    Items: waitlist_unconfirmed, household_invites, partner_staff_invites, pilot_codes, pilot_feedback,
--    ai_answer_reports, consent_history, account_deletions, moderation_reports, moderation_reports_escalated.
--    The purges other migrations already run on fixed periods (email, insurer, live, analytics, pilot, backers, test
--    attempts, partner invites, meet-ups) are not changed here.
--
-- Checks: supabase/tests/retention_check.sql and supabase/tests/privacy_check.sql.


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.account_deletions (
  id         bigint generated always as identity primary key,
  account_id uuid not null,                                     -- the deleted account's id; no foreign key (it is gone)
  via        text not null check (via in ('self', 'admin', 'other')),
  deleted_at timestamptz not null default now()
);
create index account_deletions_at_idx on public.account_deletions (deleted_at);

create table public.retention_settings (
  item       text primary key,
  period     interval,                                          -- null: off, nothing is deleted
  what       text not null check (char_length(what) between 1 and 400),
  note       text check (char_length(note) <= 500),           -- who decided and when (D10)
  updated_at timestamptz not null default now(),
  check (period is null or (period >= interval '1 day' and period <= interval '20 years')),
  -- a waitlist confirmation link is valid for 7 days: never delete an address that could still confirm
  check (item <> 'waitlist_unconfirmed' or period is null or period >= interval '8 days')
);
create trigger retention_settings_updated_at before update on public.retention_settings
  for each row execute function public.set_updated_at();

create table public.retention_runs (
  id      bigint generated always as identity primary key,
  ran_at  timestamptz not null default now(),
  deleted jsonb not null                                         -- { item: rows deleted, or "off" }
);

insert into public.retention_settings (item, what) values
  ('waitlist_unconfirmed', 'Waitlist sign-ups whose address was never confirmed (double opt-in), counted from the sign-up. Switch on only once confirmation emails are sent (flags.emails and the email Worker), or every sign-up counts as unconfirmed.'),
  ('household_invites', 'Household invite codes, counted from when they were used or ran out.'),
  ('partner_staff_invites', 'Partner colleague invitation links, counted from when they were used or ran out.'),
  ('pilot_codes', 'Pilot invite codes, counted from when they were cancelled or ran out. People keep their pilot group.'),
  ('pilot_feedback', 'Pilot feedback, counted from when it was sent (pilot_purge already deletes it at 12 months, but only when new feedback arrives).'),
  ('ai_answer_reports', 'Reports about AI answers (they hold the question and the answer), counted from when they were closed. Open reports are never deleted.'),
  ('consent_history', 'Consent answers (marketing, terms, privacy, AI helper) that a later answer replaced, counted from the later answer. The latest answer of each kind is kept while the account exists.'),
  ('account_deletions', 'Tombstones of deleted accounts (the account id and when), used to delete again after restoring a backup. Keep at least as long as backups.'),
  ('moderation_reports', 'Closed reports about meet-ups and people, and closed concerns from the support page, with their moderation notes, counted from when they were closed. Not those with an escalation note.'),
  ('moderation_reports_escalated', 'Closed reports and concerns that were escalated (passed to the police, a council or a welfare body), counted from when they were closed.');


-- ---------------------------------------------------------------------------------------------------
-- Retention
-- ---------------------------------------------------------------------------------------------------
-- What each item deletes: the table and the condition, with $1 the cut-off time (now() minus the item's period).
-- Fixed text only: nothing here comes from a caller.
create or replace function public.retention_targets()
returns table (item text, tbl text, pred text)
language sql
immutable
set search_path = ''
as $$
  values
    ('waitlist_unconfirmed', 'public.waitlist',
       't.confirmed_at is null and t.created_at < $1'),
    ('household_invites', 'public.household_invites',
       'coalesce(t.used_at, t.expires_at) < $1'),
    ('partner_staff_invites', 'public.partner_staff_invites',
       'coalesce(t.used_at, t.expires_at) < $1'),
    ('pilot_codes', 'public.pilot_codes',
       'least(t.revoked_at, t.expires_at) < $1'),
    ('pilot_feedback', 'public.pilot_feedback',
       't.created_at < $1'),
    ('ai_answer_reports', 'public.ai_answer_reports',
       't.status <> ''open'' and coalesce(t.resolved_at, t.created_at) < $1'),
    ('consent_history', 'public.consents',
       'exists (select 1 from public.consents n where n.user_id = t.user_id and n.kind = t.kind and n.created_at > t.created_at and n.created_at < $1)'),
    ('account_deletions', 'public.account_deletions',
       't.deleted_at < $1'),
    ('moderation_reports', 'public.reports',
       't.status <> ''open'' and coalesce(t.resolved_at, t.created_at) < $1 and not exists (select 1 from public.moderation_notes n where n.report_id = t.id and n.kind = ''escalation'')'),
    ('moderation_reports', 'public.concern_reports',
       't.status <> ''open'' and coalesce(t.resolved_at, t.created_at) < $1 and not exists (select 1 from public.moderation_notes n where n.concern_id = t.id and n.kind = ''escalation'')'),
    ('moderation_reports_escalated', 'public.reports',
       't.status <> ''open'' and coalesce(t.resolved_at, t.created_at) < $1 and exists (select 1 from public.moderation_notes n where n.report_id = t.id and n.kind = ''escalation'')'),
    ('moderation_reports_escalated', 'public.concern_reports',
       't.status <> ''open'' and coalesce(t.resolved_at, t.created_at) < $1 and exists (select 1 from public.moderation_notes n where n.concern_id = t.id and n.kind = ''escalation'')');
$$;

-- Deletes (or, with p_dry_run, only counts) the rows of one item older than p_period. Returns the number of rows.
create or replace function public.retention_apply(p_item text, p_period interval, p_dry_run boolean)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  tg record;
  n bigint;
  total bigint := 0;
  cutoff timestamptz;
begin
  if p_period is null then return 0; end if;
  if p_period < interval '1 day' then raise exception 'invalid_input'; end if;
  cutoff := now() - p_period;
  for tg in select * from public.retention_targets() r where r.item = p_item loop
    if p_dry_run then
      execute format('select count(*) from %s t where %s', tg.tbl, tg.pred) into n using cutoff;
    else
      execute format('with d as (delete from %s t where %s returning 1) select count(*) from d', tg.tbl, tg.pred) into n using cutoff;
    end if;
    total := total + n;
  end loop;
  return total;
end;
$$;

-- The nightly clean-up. Items whose period is empty are skipped ("off"). Returns { item: rows deleted or "off" } and,
-- unless it is a dry run, records the same in retention_runs.
create or replace function public.run_retention(p_dry_run boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
  out jsonb := '{}'::jsonb;
begin
  for s in select r.item, r.period from public.retention_settings r order by r.item loop
    if s.period is null then
      out := out || jsonb_build_object(s.item, 'off');
    else
      out := out || jsonb_build_object(s.item, public.retention_apply(s.item, s.period, coalesce(p_dry_run, false)));
    end if;
  end loop;
  if not coalesce(p_dry_run, false) then
    insert into public.retention_runs (deleted) values (out);
    delete from public.retention_runs r where r.ran_at < now() - interval '2 years';
  end if;
  return out;
end;
$$;

-- How many rows of one item a period would delete today. Deletes nothing. For the owner, before setting a period:
--   select public.retention_preview('household_invites', interval '90 days');
create or replace function public.retention_preview(p_item text, p_period interval)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.retention_settings r where r.item = p_item) then raise exception 'invalid_input'; end if;
  return public.retention_apply(p_item, p_period, true);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------------------------------
-- Everything stored about one account. Every table that holds a person's data is listed in supabase/README.md
-- section 15; supabase/tests/privacy_check.sql fails if a table with a link to an account is not covered.
-- Never includes other people's names, emails or account ids, nor who reported the person.
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  u record;
begin
  select x.id, x.email, x.created_at, x.last_sign_in_at into u from auth.users x where x.id = p_uid;
  if u.id is null then raise exception 'user_not_found'; end if;
  return jsonb_build_object(
    'export', jsonb_build_object(
      'format', 'trial-run-my-data-v1', 'created_at', now(), 'account_id', u.id,
      'notes', jsonb_build_array(
        'Usage statistics are never linked to your account, so they are not here. Turning them off in Me deletes them.',
        'Progress saved only on your device is not on our servers. The app adds it to this download as "on_this_device".',
        'Reports other people made about you are not included here. Ask us for them: we may need to leave out who made them.',
        'Our providers (email, hosting, payments) keep their own records under their own rules; see the privacy notice.')),
    'account', jsonb_build_object('email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at),
    'profile', (select to_jsonb(p) - 'id' from public.profiles p where p.id = u.id),
    'consents', (select coalesce(jsonb_agg(to_jsonb(c) - 'user_id' - 'id' order by c.created_at), '[]'::jsonb) from public.consents c where c.user_id = u.id),
    'progress', (select jsonb_build_object('updated_at', p.updated_at, 'client_version', p.client_version, 'state', p.state)
                 from public.progress p where p.user_id = u.id),
    'households', (select coalesce(jsonb_agg(jsonb_build_object('household', h.name, 'role', m.role, 'display_name', m.display_name,
                     'joined_at', m.joined_at, 'members', (select count(*) from public.household_members o where o.household_id = h.id))
                     order by m.joined_at), '[]'::jsonb)
                   from public.household_members m join public.households h on h.id = m.household_id where m.user_id = u.id),
    'household_invites_created', (select coalesce(jsonb_agg(jsonb_build_object('created_at', i.created_at, 'expires_at', i.expires_at,
                                    'used', i.used_at is not null) order by i.created_at), '[]'::jsonb)
                                  from public.household_invites i where i.created_by = u.id),
    'certificates', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'first_name', c.first_name, 'nation', c.nation, 'parts', c.parts,
                       'issued_at', c.issued_at, 'revoked', c.revoked, 'revoked_at', c.revoked_at) order by c.issued_at), '[]'::jsonb)
                     from public.certificates c where c.user_id = u.id),
    'test_attempts', coalesce(public.marking_export_for(u.id), '[]'::jsonb),
    'waitlist', (select coalesce(jsonb_agg(jsonb_build_object('email', w.email, 'first_name', w.first_name, 'nation', w.nation, 'plans_when', w.plans_when,
                   'marketing_consent', w.marketing_consent, 'consent_wording', w.consent_wording, 'source', w.source,
                   'created_at', w.created_at, 'confirmed_at', w.confirmed_at) order by w.created_at), '[]'::jsonb)
                 from public.waitlist w where lower(w.email) = lower(u.email)),
    'meetups_organised', (select coalesce(jsonb_agg(jsonb_build_object('title', m.title, 'format', m.format, 'starts_at', m.starts_at,
                            'duration_minutes', m.duration_minutes, 'venue', m.venue, 'area', m.area, 'max_people', m.max_people,
                            'status', m.status, 'hidden', m.hidden, 'created_at', m.created_at) order by m.created_at), '[]'::jsonb)
                          from public.meetups m where m.organiser_id = u.id),
    'meetups_joined', (select coalesce(jsonb_agg(jsonb_build_object('title', m.title, 'starts_at', m.starts_at, 'area', m.area,
                         'first_name_shown', a.first_name, 'joined_at', a.joined_at) order by a.joined_at), '[]'::jsonb)
                       from public.meetup_attendees a join public.meetups m on m.id = a.meetup_id where a.user_id = u.id and m.organiser_id <> u.id),
    'reports_made', (select coalesce(jsonb_agg(jsonb_build_object('reason', r.reason, 'note', r.note, 'kind', r.kind, 'status', r.status,
                       'created_at', r.created_at) order by r.created_at), '[]'::jsonb)
                     from public.reports r where r.reporter_id = u.id),
    'blocks_made', (select count(*) from public.blocks b where b.blocker_id = u.id),
    'concerns_submitted', (select coalesce(jsonb_agg(jsonb_build_object('reference', c.reference, 'category', c.category, 'about', c.about,
                             'details', c.details, 'contact_email', c.contact_email, 'status', c.status, 'created_at', c.created_at)
                             order by c.created_at), '[]'::jsonb)
                           from public.concern_reports c where c.reporter_id = u.id),
    'sanctions', (select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'reason', s.reason, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
                    'lifted_at', s.lifted_at) order by s.starts_at), '[]'::jsonb)
                  from public.community_sanctions s where s.user_id = u.id),
    'ai_answer_reports', (select coalesce(jsonb_agg(jsonb_build_object('reference', r.reference, 'reason', r.reason, 'note', r.note,
                            'question', r.question, 'answer', r.answer, 'status', r.status, 'created_at', r.created_at) order by r.created_at), '[]'::jsonb)
                          from public.ai_answer_reports r where r.reporter_id = u.id),
    'entitlements', (select coalesce(jsonb_agg(jsonb_build_object('pass', e.pass, 'source', e.source, 'market', e.market,
                       'price_variant', e.price_variant, 'granted_at', e.granted_at, 'revoked_at', e.revoked_at) order by e.granted_at), '[]'::jsonb)
                     from public.entitlements e where e.user_id = u.id),
    'partner_staff', (select coalesce(jsonb_agg(jsonb_build_object('org', o.name, 'role', m.role, 'display_name', m.display_name,
                        'joined_at', m.joined_at) order by m.joined_at), '[]'::jsonb)
                      from public.partner_members m join public.partner_orgs o on o.id = m.org_id where m.user_id = u.id),
    'partner_colleague_links_created', (select count(*) from public.partner_staff_invites s where s.created_by = u.id),
    'partner_groups', (select coalesce(jsonb_agg(jsonb_build_object('org', o.name, 'joined_at', c.joined_at, 'sharing', c.sharing,
                         'stops_done', c.stops_done, 'test_parts', c.test_parts, 'certificate_code', c.certificate_code) order by c.joined_at), '[]'::jsonb)
                       from public.cohort_memberships c join public.partner_orgs o on o.id = c.org_id where c.user_id = u.id),
    'partner_consents', (select coalesce(jsonb_agg(jsonb_build_object('org', c.org_name, 'granted', c.granted, 'wording', c.wording,
                           'version', c.wording_version, 'created_at', c.created_at) order by c.created_at), '[]'::jsonb)
                         from public.partner_consents c where c.user_id = u.id),
    'partner_invites_received', (select coalesce(jsonb_agg(jsonb_build_object('org', o.name, 'reference', i.reference, 'email', i.email,
                                   'accepted_at', i.accepted_at) order by i.accepted_at), '[]'::jsonb)
                                 from public.partner_invites i join public.partner_orgs o on o.id = i.org_id where i.accepted_by = u.id),
    'emails', coalesce(public.email_export_for(u.id), '{}'::jsonb),
    'insurance', coalesce(public.insurer_export_for(u.id), '{}'::jsonb),
    'live_households', coalesce(public.live_export_for(u.id), '{}'::jsonb) || jsonb_build_object(
      'swaps', (select coalesce(jsonb_agg(jsonb_build_object('when', s.grp, 'status', s.status, 'asked_by_me', s.from_user = u.id,
                  'created_at', s.created_at, 'answered_at', s.answered_at) order by s.created_at), '[]'::jsonb)
                from public.live_swaps s where s.from_user = u.id or s.to_user = u.id),
      'reminders_sent', (select count(*) from public.live_pings p where p.user_id = u.id)),
    'pilot', coalesce(public.pilot_export_for(u.id), '{}'::jsonb) || jsonb_build_object(
      'wrong_codes_typed', (select count(*) from public.pilot_code_tries t where t.user_id = u.id)),
    'backers', jsonb_build_object(
      'rewards', (select coalesce(jsonb_agg(jsonb_build_object('backer', b.backer_ref, 'reward', b.tier, 'email', b.email,
                    'credit_name', b.credit_name, 'credit_status', b.credit_status, 'rescue', b.rescue_name,
                    'redeemed_at', b.redeemed_at) order by b.redeemed_at), '[]'::jsonb)
                  from public.backers b where b.redeemed_by = u.id),
      'votes', (select coalesce(jsonb_agg(jsonb_build_object('question', p.question, 'answer', o.label, 'voted_at', v.voted_at)
                  order by v.voted_at), '[]'::jsonb)
                from public.backer_votes v join public.backer_polls p on p.id = v.poll_id
                join public.backer_poll_options o on o.id = v.option_id where v.user_id = u.id),
      'redeem_attempts', (select count(*) from public.backer_attempts a where a.user_id = u.id)),
    'staff', jsonb_build_object('admin_role', (select a.role from public.admin_users a where a.user_id = u.id)));
end;
$$;

-- The signed-in person's own data (the app's "Download my data").
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  return public.user_data_export(auth.uid());
end;
$$;

-- The admin export: whatever it was (0018 or a later wrap) plus every section above it did not have yet. Its own
-- sections win where both have one, so nothing it returned before changes.
alter function public.admin_export_user(uuid, text) rename to admin_export_user_before_privacy;
revoke execute on function public.admin_export_user_before_privacy(uuid, text) from public, anon, authenticated;
create or replace function public.admin_export_user(p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  out := public.admin_export_user_before_privacy(p_user, p_reason);   -- checks admin, requires a reason, writes the audit log
  return (public.user_data_export(p_user) - 'export') || out;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Delete my data
-- ---------------------------------------------------------------------------------------------------
alter function public.delete_user_data(uuid) rename to delete_user_data_core;
revoke execute on function public.delete_user_data_core(uuid) from public, anon, authenticated;
create or replace function public.delete_user_data(p_uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  em text;
  names text[];
begin
  if p_uid is null then raise exception 'not_signed_in'; end if;
  select lower(u.email) into em from auth.users u where u.id = p_uid;

  -- A household that keeps other members stays theirs (ownership passes on in delete_user_data_core). If its name
  -- has a word of the person's name in it ("Zelda's household"), it goes back to the default name.
  select array_agg(distinct w) into names from (
    select p.first_name as x from public.profiles p where p.id = p_uid
    union all select m.display_name from public.household_members m where m.user_id = p_uid) n,
    regexp_split_to_table(lower(coalesce(n.x, '')), '[^[:alnum:]]+') w
  where char_length(w) >= 2;
  if names is not null then
    update public.households h set name = 'Our household'
      where h.id in (select m.household_id from public.household_members m where m.user_id = p_uid)
        and exists (select 1 from public.household_members o where o.household_id = h.id and o.user_id <> p_uid)
        and regexp_split_to_array(lower(h.name), '[^[:alnum:]]+') && names;
  end if;

  -- Records kept for safety or for partners lose the person's email address.
  update public.concern_reports c set contact_email = null
    where c.contact_email is not null and (c.reporter_id = p_uid or (em is not null and lower(c.contact_email) = em));
  update public.partner_invites i set email = null, email_consent_at = null
    where i.email is not null and (i.accepted_by = p_uid or (em is not null and lower(i.email) = em));

  insert into public.account_deletions (account_id, via)
    values (p_uid, case when auth.uid() = p_uid then 'self' when auth.uid() is not null then 'admin' else 'other' end);

  perform public.delete_user_data_core(p_uid);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.account_deletions  enable row level security;
alter table public.retention_settings enable row level security;
alter table public.retention_runs     enable row level security;
-- No policies: nobody reads or changes these through the API. The owner changes retention_settings with SQL.
revoke all on public.account_deletions, public.retention_settings, public.retention_runs from anon, authenticated;
revoke all on sequence public.account_deletions_id_seq, public.retention_runs_id_seq from anon, authenticated;

revoke execute on function public.retention_targets(), public.retention_apply(text, interval, boolean),
  public.run_retention(boolean), public.retention_preview(text, interval), public.user_data_export(uuid),
  public.export_my_data(), public.admin_export_user(uuid, text), public.delete_user_data(uuid)
  from public, anon, authenticated;
grant execute on function public.export_my_data() to authenticated;
grant execute on function public.admin_export_user(uuid, text) to authenticated;   -- checks the admin role itself

-- The service role (a Worker's daily cron, as an alternative to pg_cron) may run the clean-up.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.run_retention(boolean) to service_role;
  end if;
end $$;


-- ---------------------------------------------------------------------------------------------------
-- Schedule: every night at 03:23 UTC. With every period empty it deletes nothing, so it is safe to schedule now.
-- If pg_cron is not switched on yet, switch it on (Database -> Extensions -> pg_cron) and run the same line:
--   select cron.schedule('trialrun-retention', '23 3 * * *', $$ select public.run_retention(); $$);
-- To stop it: select cron.unschedule('trialrun-retention');
-- ---------------------------------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('trialrun-retention', '23 3 * * *', 'select public.run_retention();');
  end if;
end $$;
