-- Trial Run: lifecycle emails (behind the `emails` flag). Run after 0001 to 0005 (it uses email_hash() from 0005).
--
-- What this creates
--   email_preferences   one row per email address (kept as a SHA-256 hash, never the address itself): reminders on or
--                       off, marketing on or off, and the exact marketing consent wording with where and when it was given
--   email_suppression   addresses (hashes) we must never email again: hard bounces, spam complaints, "do not contact"
--                       from people who were invited but are not users, and manual blocks
--   scheduled_sends     the outbox: one row per email to send, with a unique dedupe key so the same email is never
--                       queued twice. The email Worker (worker/email) claims due rows every minute and sends them
--   email_events        what happened to each email (queued, sent, skipped, bounced, complained, unsubscribed,
--                       preferences changed, waitlist confirmed). Holds the address hash only
-- and adds to waitlist: confirmed_at, plus a single-use confirmation token (stored as a hash) for double opt-in.
--
-- Security model (same approach as 0001 to 0005)
--   RLS is on for every new table. Nothing here is readable or writable with the public key, except:
--   - a signed-in person can read their own email_preferences row (user_id = auth.uid());
--   - confirm_waitlist(token) (anyone with the link from the confirmation email);
--   - queue_email(...) (signed in): asks for one of four service emails about the caller's own account, certificate,
--     household invite or partner invite. It checks ownership, consent and rate limits itself.
--   Everything else is done by the email Worker with the service role key (a Worker secret), through the
--   email_* functions below, which are closed to anon and authenticated.
--
-- Categories (email_category): service (waitlist confirmation, welcome, pass receipt, certificate), reminders (the
-- three "carry on where you left off" emails), marketing ("your puppy misses you"; only with marketing consent) and
-- invite (an email to someone who is not a user, sent because a household owner or a partner organisation asked).
-- See docs/emails.md for what each one says and the PECR and GDPR notes.

create extension if not exists pgcrypto with schema extensions;


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------

-- The address as we keep it: public.email_hash(text) from 0005_admin.sql, SHA-256 of the trimmed, lower-cased
-- address in hex (null for an empty one). The Worker computes the same. Reused here, not redefined.

create or replace function public.email_category(tpl text)
returns text language sql immutable set search_path = '' as $$
  select case
    when tpl in ('waitlist_confirm', 'welcome', 'pass_receipt', 'certificate') then 'service'
    when tpl in ('stalled_1', 'stalled_2', 'stalled_3') then 'reminders'
    when tpl in ('reengage') then 'marketing'
    when tpl in ('household_invite', 'partner_invite') then 'invite'
  end
$$;

-- A first name that is safe to put in an email to someone else: the first word only, letters, hyphens and
-- apostrophes, at most 20 characters. Anything else (links, numbers, "visit ...") is dropped.
create or replace function public.email_safe_name(raw text)
returns text language sql immutable set search_path = '' as $$
  select nullif(left(regexp_replace(split_part(btrim(coalesce(raw, '')), ' ', 1), '[^[:alpha:]''-]', '', 'g'), 20), '')
$$;


-- ---------------------------------------------------------------------------------------------------
-- waitlist: double opt-in
-- ---------------------------------------------------------------------------------------------------
alter table public.waitlist
  add column confirmed_at       timestamptz,
  add column confirm_token_hash text check (confirm_token_hash ~ '^[0-9a-f]{64}$'),
  add column confirm_expires_at timestamptz;
create index waitlist_confirm_idx on public.waitlist (confirm_token_hash) where confirm_token_hash is not null;
-- The public insert grant in 0001 lists its columns, so nobody can set these three from the form.


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.email_preferences (
  id                uuid primary key default gen_random_uuid(),   -- the id inside unsubscribe and preference links
  email_hash        text not null unique check (email_hash ~ '^[0-9a-f]{64}$'),
  user_id           uuid unique references auth.users (id) on delete cascade,
  reminders         boolean not null default true,     -- up to three "carry on" emails if someone stops part-way
  marketing         boolean not null default false,    -- only ever true with recorded consent (wording, source, time)
  marketing_wording text check (char_length(marketing_wording) <= 2000),
  marketing_source  text check (marketing_source in ('waitlist', 'app', 'preferences', 'admin')),
  marketing_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (not marketing or (marketing_wording is not null and marketing_source is not null and marketing_at is not null))
);
create trigger email_preferences_updated_at before insert or update on public.email_preferences
  for each row execute function public.set_updated_at();

create table public.email_suppression (
  email_hash text primary key check (email_hash ~ '^[0-9a-f]{64}$'),
  reason     text not null check (reason in ('hard_bounce', 'complaint', 'do_not_contact', 'manual')),
  note       text check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);

create table public.scheduled_sends (
  id          uuid primary key default gen_random_uuid(),
  template    text not null check (public.email_category(template) is not null),
  user_id     uuid references auth.users (id) on delete cascade,          -- the account it is about (and sent to)
  waitlist_id uuid references public.waitlist (id) on delete cascade,     -- waitlist confirmation
  ref         text check (char_length(ref) <= 64),                        -- certificate or invite code
  to_email    text check (to_email is null or (char_length(to_email) <= 254 and to_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
                                                                          -- household invites only; cleared once handled
  locale      text not null default 'en' check (locale ~ '^[a-z]{2}(-[a-z]{2})?$'),
  vars        jsonb not null default '{}'::jsonb check (octet_length(vars::text) <= 2000),
  dedupe_key  text not null unique check (char_length(dedupe_key) <= 200),
  due_at      timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  status      text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'skipped', 'failed', 'expired', 'cancelled')),
  attempts    smallint not null default 0,
  claimed_at  timestamptz,
  sent_at     timestamptz,
  provider_id text check (char_length(provider_id) <= 200),
  last_error  text check (char_length(last_error) <= 200),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (user_id is not null or waitlist_id is not null or to_email is not null or ref is not null)
);
create index scheduled_sends_due_idx on public.scheduled_sends (due_at) where status = 'pending';
create index scheduled_sends_user_idx on public.scheduled_sends (user_id, template);
create index scheduled_sends_creator_idx on public.scheduled_sends (created_by, template, created_at);

create table public.email_events (
  id                bigserial primary key,
  send_id           uuid references public.scheduled_sends (id) on delete set null,
  email_hash        text check (email_hash ~ '^[0-9a-f]{64}$'),
  template          text,
  category          text,
  event             text not null check (event in ('queued', 'sent', 'skipped', 'failed', 'delivered', 'delayed', 'bounced',
                                                   'complained', 'unsubscribed', 'preferences', 'confirmed')),
  provider          text check (provider in ('resend', 'postmark', 'log')),
  provider_event_id text check (char_length(provider_event_id) <= 200),
  detail            jsonb not null default '{}'::jsonb check (octet_length(detail::text) <= 2000),   -- never an address or a name
  created_at        timestamptz not null default now(),
  unique (provider, provider_event_id)                                -- a repeated webhook is recorded once
);
create index email_events_hash_idx on public.email_events (email_hash, created_at);

alter table public.email_preferences enable row level security;
alter table public.email_suppression enable row level security;
alter table public.scheduled_sends   enable row level security;
alter table public.email_events      enable row level security;
create policy "email_preferences: read own" on public.email_preferences for select to authenticated using (user_id = (select auth.uid()));
-- No other policies: the rest is read and written only by the email Worker (service role) and the functions below.


-- ---------------------------------------------------------------------------------------------------
-- Queuing
-- ---------------------------------------------------------------------------------------------------

-- Every waitlist sign-up asks for a confirmation email (double opt-in). At most one a day per address, so a form
-- filled in again and again with someone else's address cannot flood them.
create or replace function public.waitlist_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.scheduled_sends (template, waitlist_id, dedupe_key, expires_at)
    values ('waitlist_confirm', new.id,
            'waitlist_confirm:' || public.email_hash(new.email) || ':' || to_char(now() at time zone 'utc', 'YYYY-MM-DD'),
            now() + interval '2 days')
    on conflict (dedupe_key) do nothing;
  return new;
end;
$$;
create trigger waitlist_queue_confirm after insert on public.waitlist
  for each row execute function public.waitlist_after_insert();

-- The app asks for a service email about the signed-in person (js/cloud.js, only when the emails flag is on).
--   welcome           once per account
--   certificate       p_ref = the caller's certificate code; once per certificate
--   household_invite  p_ref = an unused invite code of a household the caller owns, p_to = the address to send it to;
--                     once per invite and address, at most 10 a day per person
--   partner_invite    p_ref = an invite of a verified partner organisation the caller is staff of, which has an email
--                     the person agreed to give (email_consent_at is set); once per invite
-- Returns true when queued (or already queued). Errors: not_signed_in, invalid_input, invalid_email, invite_invalid,
-- invite_used, invite_expired, invite_revoked, not_household_owner, not_partner_member, email_consent, org_pending,
-- too_many_invites.
create or replace function public.queue_email(p_template text, p_ref text default null, p_to text default null, p_locale text default 'en')
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  loc text := case when coalesce(p_locale, '') ~ '^[a-z]{2}(-[a-z]{2})?$' then p_locale else 'en' end;
  v_code text := public.normalise_code(p_ref);
  inv record;
  sender text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;

  if p_template = 'welcome' then
    -- Only for new accounts: people who signed up before emails were switched on are not welcomed months later.
    if (select u.created_at from auth.users u where u.id = uid) < now() - interval '2 days' then return false; end if;
    insert into public.scheduled_sends (template, user_id, locale, dedupe_key, created_by)
      values ('welcome', uid, loc, 'welcome:' || uid, uid) on conflict (dedupe_key) do nothing;
    return true;
  end if;

  if p_template = 'certificate' then
    if not exists (select 1 from public.certificates c where c.code = v_code and c.user_id = uid and not c.revoked) then
      raise exception 'invalid_input';
    end if;
    insert into public.scheduled_sends (template, user_id, ref, locale, dedupe_key, created_by)
      values ('certificate', uid, v_code, loc, 'certificate:' || v_code, uid) on conflict (dedupe_key) do nothing;
    return true;
  end if;

  if p_template = 'household_invite' then
    if p_to is null or char_length(btrim(p_to)) > 254 or btrim(p_to) !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      raise exception 'invalid_email';
    end if;
    select i.* into inv from public.household_invites i where i.code = v_code;
    if not found then raise exception 'invite_invalid'; end if;
    if not public.is_household_owner(inv.household_id) then raise exception 'not_household_owner'; end if;
    if inv.used_at is not null then raise exception 'invite_used'; end if;
    if inv.expires_at < now() then raise exception 'invite_expired'; end if;
    if (select count(*) from public.scheduled_sends s where s.created_by = uid and s.template = 'household_invite'
          and s.created_at > now() - interval '1 day') >= 10 then
      raise exception 'too_many_invites';
    end if;
    select public.email_safe_name(coalesce(m.display_name, p.first_name)) into sender
      from public.household_members m left join public.profiles p on p.id = m.user_id
      where m.household_id = inv.household_id and m.user_id = uid;
    insert into public.scheduled_sends (template, ref, to_email, locale, vars, dedupe_key, expires_at, created_by)
      values ('household_invite', v_code, lower(btrim(p_to)), loc, jsonb_build_object('inviter', sender),
              'household_invite:' || v_code || ':' || public.email_hash(p_to), least(inv.expires_at, now() + interval '7 days'), uid)
      on conflict (dedupe_key) do nothing;
    return true;
  end if;

  if p_template = 'partner_invite' then
    if to_regclass('public.partner_invites') is null then raise exception 'invalid_input'; end if;
    select i.code, i.org_id, i.email, i.email_consent_at, i.expires_at, i.revoked_at, i.accepted_at, o.verification
      into inv from public.partner_invites i join public.partner_orgs o on o.id = i.org_id where i.code = v_code;
    if not found then raise exception 'invite_invalid'; end if;
    if not public.is_partner_member(inv.org_id) then raise exception 'not_partner_member'; end if;
    if inv.email is null or inv.email_consent_at is null then raise exception 'email_consent'; end if;
    if inv.verification <> 'verified' then raise exception 'org_pending'; end if;
    if inv.revoked_at is not null then raise exception 'invite_revoked'; end if;
    if inv.accepted_at is not null then raise exception 'invite_used'; end if;
    if inv.expires_at < now() then raise exception 'invite_expired'; end if;
    insert into public.scheduled_sends (template, ref, locale, dedupe_key, expires_at, created_by)
      values ('partner_invite', v_code, loc, 'partner_invite:' || v_code, least(inv.expires_at, now() + interval '7 days'), uid)
      on conflict (dedupe_key) do nothing;
    return true;
  end if;

  raise exception 'invalid_input';
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Double opt-in: the link in the confirmation email opens join.html?confirm=TOKEN, which calls this
-- ---------------------------------------------------------------------------------------------------
-- Returns true when the token is right and not expired (again true if it was already used: confirming twice is
-- fine). Marketing consent given on the form only counts from this moment, with the wording the form showed.
create or replace function public.confirm_waitlist(p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.waitlist%rowtype;
  h text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,64}$' then return false; end if;
  h := encode(extensions.digest(p_token, 'sha256'), 'hex');
  select * into w from public.waitlist where confirm_token_hash = h and confirm_expires_at > now() for update;
  if not found then return false; end if;
  if w.confirmed_at is not null then return true; end if;
  update public.waitlist set confirmed_at = now() where id = w.id;
  if w.marketing_consent and not exists (select 1 from public.email_suppression s where s.email_hash = public.email_hash(w.email)) then
    insert into public.email_preferences (email_hash, marketing, marketing_wording, marketing_source, marketing_at)
      values (public.email_hash(w.email), true, w.consent_wording, 'waitlist', now())
      on conflict (email_hash) do update set marketing = true, marketing_wording = excluded.marketing_wording,
        marketing_source = 'waitlist', marketing_at = now();
  end if;
  insert into public.email_events (email_hash, template, category, event, detail)
    values (public.email_hash(w.email), 'waitlist_confirm', 'service', 'confirmed', jsonb_build_object('marketing', w.marketing_consent));
  return true;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Consent given in the app (consents table, 0001) keeps email_preferences in step
-- ---------------------------------------------------------------------------------------------------
create or replace function public.consents_after_insert_email()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  addr text;
begin
  if new.kind <> 'marketing' then return new; end if;
  select u.email into addr from auth.users u where u.id = new.user_id;
  if addr is null then return new; end if;
  insert into public.email_preferences (email_hash, user_id, marketing, marketing_wording, marketing_source, marketing_at)
    values (public.email_hash(addr), new.user_id, new.granted, case when new.granted then new.wording end,
            case when new.granted then 'app' end, case when new.granted then now() end)
    on conflict (email_hash) do update set user_id = coalesce(public.email_preferences.user_id, excluded.user_id),
      marketing = excluded.marketing,
      marketing_wording = case when excluded.marketing then excluded.marketing_wording else public.email_preferences.marketing_wording end,
      marketing_source = case when excluded.marketing then 'app' else public.email_preferences.marketing_source end,
      marketing_at = case when excluded.marketing then now() else public.email_preferences.marketing_at end;
  insert into public.email_events (email_hash, category, event, detail)
    values (public.email_hash(addr), 'marketing', 'preferences', jsonb_build_object('marketing', new.granted, 'source', 'app'));
  return new;
end;
$$;
create trigger consents_email_preferences after insert on public.consents
  for each row execute function public.consents_after_insert_email();


-- ---------------------------------------------------------------------------------------------------
-- For the email Worker only (service role)
-- ---------------------------------------------------------------------------------------------------

-- The preferences row for an address, created on first use. Returns its id.
create or replace function public.email_prefs_id(p_email text, p_user uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  pid uuid;
begin
  insert into public.email_preferences (email_hash, user_id) values (public.email_hash(p_email), p_user)
    on conflict (email_hash) do update set user_id = coalesce(public.email_preferences.user_id, excluded.user_id)
    returning id into pid;
  return pid;
end;
$$;

-- Claims up to p_limit due emails and returns everything needed to decide and send each one. Safe to run from
-- several Workers at once (rows are locked and skipped), and safe after a crash: a row left "sending" for 15
-- minutes goes back to pending (or to failed after 5 tries). Pending rows past expires_at become expired.
-- For waitlist confirmations it makes a new single-use token (valid 7 days) and returns it once; only its hash
-- is stored.
create or replace function public.email_claim_due(p_limit integer default 25)
returns table (id uuid, template text, category text, locale text, attempts smallint, email text, email_hash text,
               pref_id uuid, reminders boolean, marketing boolean, suppressed boolean, passed boolean, confirmed boolean,
               first_name text, vars jsonb, ref text, confirm_token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.scheduled_sends%rowtype;
  addr text; fname text; v jsonb; tok text; pid uuid; prefs record; done boolean; conf boolean;
begin
  update public.scheduled_sends x set status = case when x.attempts >= 5 then 'failed' else 'pending' end,
    last_error = 'stuck_sending' where x.status = 'sending' and x.claimed_at < now() - interval '15 minutes';
  update public.scheduled_sends x set status = 'expired' where x.status = 'pending' and x.expires_at < now();

  for s in
    with due as (
      select x.id from public.scheduled_sends x where x.status = 'pending' and x.due_at <= now()
      order by x.due_at limit greatest(1, least(coalesce(p_limit, 25), 200)) for update skip locked
    )
    update public.scheduled_sends x set status = 'sending', attempts = x.attempts + 1, claimed_at = now()
      from due where x.id = due.id returning x.*
  loop
    addr := null; fname := null; v := s.vars; tok := null; done := false; conf := false;

    if s.user_id is not null then
      select u.email into addr from auth.users u where u.id = s.user_id;
      select public.email_safe_name(p.first_name) into fname from public.profiles p where p.id = s.user_id;
      select exists (select 1 from public.certificates c where c.user_id = s.user_id and not c.revoked)
          or coalesce((select nullif(pr.state->>'code', '') is not null from public.progress pr where pr.user_id = s.user_id), false)
        into done;
      select v || jsonb_strip_nulls(jsonb_build_object('puppy', left(nullif(btrim(pr.state->'pup'->>'name'), ''), 20)))
        into v from public.progress pr where pr.user_id = s.user_id;
      v := coalesce(v, s.vars);
    elsif s.waitlist_id is not null then
      select w.email, public.email_safe_name(w.first_name), w.confirmed_at is not null into addr, fname, conf
        from public.waitlist w where w.id = s.waitlist_id;
      if addr is not null and not conf then
        tok := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
        update public.waitlist w set confirm_token_hash = encode(extensions.digest(tok, 'sha256'), 'hex'),
          confirm_expires_at = now() + interval '7 days' where w.id = s.waitlist_id;
      end if;
    elsif s.template = 'household_invite' then
      addr := s.to_email;
    elsif s.template = 'partner_invite' and to_regclass('public.partner_invites') is not null then
      execute 'select i.email, o.name from public.partner_invites i join public.partner_orgs o on o.id = i.org_id
               where i.code = $1 and i.revoked_at is null and i.accepted_at is null and o.verification = ''verified'''
        into addr, fname using s.ref;
      v := v || jsonb_build_object('org', fname); fname := null;
    end if;

    if s.template = 'certificate' then
      select (not c.revoked) into conf from public.certificates c where c.code = s.ref and c.user_id = s.user_id;
      if conf is not true then addr := null; end if;   -- revoked or gone: nothing to send
      conf := false;
    end if;

    pid := null;
    if addr is not null then pid := public.email_prefs_id(addr, s.user_id); end if;
    select p.reminders, p.marketing into prefs from public.email_preferences p where p.id = pid;

    id := s.id; template := s.template; category := public.email_category(s.template); locale := s.locale;
    attempts := s.attempts; email := addr; email_hash := case when addr is null then null else public.email_hash(addr) end;
    pref_id := pid; reminders := coalesce(prefs.reminders, true); marketing := coalesce(prefs.marketing, false);
    suppressed := addr is not null and exists (select 1 from public.email_suppression x where x.email_hash = public.email_hash(addr));
    passed := done; confirmed := conf; first_name := fname; vars := coalesce(v, '{}'::jsonb); ref := s.ref; confirm_token := tok;
    return next;
  end loop;
end;
$$;

-- Records the outcome of one claimed email. p_status: sent, skipped (with p_reason), retry (a temporary failure:
-- tried again later, up to 5 times in all) or failed (permanent). The household invite address is wiped once the
-- email is handled either way.
create or replace function public.email_mark(p_id uuid, p_status text, p_provider text default null, p_provider_id text default null,
                                             p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.scheduled_sends%rowtype;
  h text;
begin
  select * into s from public.scheduled_sends x where x.id = p_id for update;
  if not found then return; end if;
  if s.status <> 'sending' then return; end if;   -- already handled: a repeat changes nothing
  h := case
    when s.to_email is not null then public.email_hash(s.to_email)
    when s.user_id is not null then (select public.email_hash(u.email) from auth.users u where u.id = s.user_id)
    when s.waitlist_id is not null then (select public.email_hash(w.email) from public.waitlist w where w.id = s.waitlist_id)
  end;
  if p_status = 'retry' and s.attempts < 5 then
    update public.scheduled_sends x set status = 'pending', due_at = now() + make_interval(mins => 5 * s.attempts * s.attempts),
      last_error = left(p_reason, 200) where x.id = p_id;
    return;
  end if;
  update public.scheduled_sends x set
    status = case p_status when 'sent' then 'sent' when 'skipped' then 'skipped' else 'failed' end,
    sent_at = case when p_status = 'sent' then now() end,
    provider_id = left(p_provider_id, 200),
    last_error = case when p_status = 'sent' then null else left(p_reason, 200) end,
    to_email = null
    where x.id = p_id;
  insert into public.email_events (send_id, email_hash, template, category, event, provider, detail)
    values (p_id, h, s.template, public.email_category(s.template),
            case p_status when 'sent' then 'sent' when 'skipped' then 'skipped' else 'failed' end,
            case when p_provider in ('resend', 'postmark', 'log') then p_provider end,
            jsonb_strip_nulls(jsonb_build_object('reason', left(p_reason, 80), 'provider_id', left(p_provider_id, 200))));
end;
$$;

-- People who started but have not been active for at least 2 days (and at most a year), with what the daily planner
-- needs to decide on reminder and re-engagement emails (worker/email/src/plan.ts). "Active" means their progress
-- was last saved; "passed" means they have a certificate or the app recorded a pass.
create or replace function public.email_reminder_candidates()
returns table (user_id uuid, last_active timestamptz, passed boolean, reminders boolean, marketing boolean,
               suppressed boolean, sent text[], last_reengage timestamptz, locale text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, p.updated_at,
         exists (select 1 from public.certificates c where c.user_id = p.user_id and not c.revoked) or nullif(p.state->>'code', '') is not null,
         coalesce(ep.reminders, true), coalesce(ep.marketing, false),
         exists (select 1 from public.email_suppression x where x.email_hash = public.email_hash(u.email)),
         coalesce((select array_agg(distinct s.template order by s.template) from public.scheduled_sends s
                   where s.user_id = p.user_id and s.status in ('pending', 'sending', 'sent')), '{}'),
         (select max(s.created_at) from public.scheduled_sends s where s.user_id = p.user_id and s.template = 'reengage' and s.status in ('pending', 'sending', 'sent')),
         case when coalesce(p.state->>'locale', '') ~ '^[a-z]{2}(-[a-z]{2})?$' then p.state->>'locale' else 'en' end
  from public.progress p
  join auth.users u on u.id = p.user_id
  left join public.email_preferences ep on ep.email_hash = public.email_hash(u.email)
  where p.updated_at <= now() - interval '2 days' and p.updated_at > now() - interval '365 days' and u.email is not null;
$$;

-- Removes old outbox rows and events, and expired confirmation tokens. For the optional nightly job below.
create or replace function public.purge_old_email_data()
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.scheduled_sends s where s.status not in ('pending', 'sending') and s.created_at < now() - interval '90 days';
  delete from public.email_events e where e.created_at < now() - interval '24 months';
  update public.waitlist w set confirm_token_hash = null, confirm_expires_at = null
    where w.confirm_expires_at < now() - interval '1 day';
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Right to erasure: deleting an account (delete_my_account in 0001, or the dashboard) removes its email
-- preferences and events too. Suppression rows stay (they hold only a hash, and keep a bounced or complaining
-- address from being emailed again); outbox rows go with the account (on delete cascade).
-- ---------------------------------------------------------------------------------------------------
create or replace function public.auth_user_before_delete_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.email is not null then
    delete from public.email_preferences p where p.email_hash = public.email_hash(old.email);
    delete from public.email_events e where e.email_hash = public.email_hash(old.email);
  end if;
  return old;
end;
$$;
create trigger auth_users_email_erasure before delete on auth.users
  for each row execute function public.auth_user_before_delete_email();

-- Subject access: the email data held about one account, for a data export. Not callable from the app; the admin
-- console's admin_export_user() (0005) can add it as an "emails" key. Addresses are only ever stored hashed, so
-- this matches on the account and on the hash of its address.
create or replace function public.email_export_for(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with u as (select x.id, public.email_hash(x.email) as h from auth.users x where x.id = p_uid)
  select jsonb_build_object(
    'preferences', (select jsonb_build_object('reminders', p.reminders, 'marketing', p.marketing, 'marketing_wording', p.marketing_wording,
                      'marketing_source', p.marketing_source, 'marketing_at', p.marketing_at, 'updated_at', p.updated_at)
                    from public.email_preferences p, u where p.user_id = u.id or p.email_hash = u.h limit 1),
    'suppressed', (select jsonb_build_object('reason', s.reason, 'since', s.created_at) from public.email_suppression s, u where s.email_hash = u.h),
    'emails', (select coalesce(jsonb_agg(jsonb_build_object('email', s.template, 'status', s.status, 'due_at', s.due_at, 'sent_at', s.sent_at)
                 order by s.created_at), '[]'::jsonb) from public.scheduled_sends s, u where s.user_id = u.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('event', e.event, 'email', e.template, 'at', e.created_at) order by e.created_at), '[]'::jsonb)
               from public.email_events e, u where e.email_hash = u.h))
  from u;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.email_preferences, public.email_suppression, public.scheduled_sends, public.email_events from anon, authenticated;
revoke all on sequence public.email_events_id_seq from anon, authenticated;
grant select (id, reminders, marketing, marketing_source, marketing_at, updated_at) on public.email_preferences to authenticated;

revoke execute on function public.email_hash(text), public.email_category(text), public.email_safe_name(text),
  public.waitlist_after_insert(), public.queue_email(text, text, text, text), public.confirm_waitlist(text),
  public.consents_after_insert_email(), public.email_prefs_id(text, uuid), public.email_claim_due(integer),
  public.email_mark(uuid, text, text, text, text), public.email_reminder_candidates(), public.purge_old_email_data(),
  public.auth_user_before_delete_email(), public.email_export_for(uuid)
  from public, anon, authenticated;
grant execute on function public.email_category(text)                    to anon, authenticated;  -- used by a table check
grant execute on function public.queue_email(text, text, text, text)     to authenticated;
grant execute on function public.confirm_waitlist(text)                  to anon, authenticated;

-- The service role used by the email Worker (exists on every Supabase project; the local test shim creates it).
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update on public.email_preferences to service_role;
    grant select, insert, update, delete on public.email_suppression to service_role;
    grant select, insert, update on public.scheduled_sends to service_role;
    grant select, insert on public.email_events to service_role;
    grant usage on sequence public.email_events_id_seq to service_role;
    grant execute on function public.email_hash(text), public.email_category(text), public.email_prefs_id(text, uuid),
      public.email_claim_due(integer), public.email_mark(uuid, text, text, text, text), public.email_reminder_candidates(),
      public.purge_old_email_data()
      to service_role;
  end if;
end $$;


-- ---------------------------------------------------------------------------------------------------
-- Optional: nightly retention job (needs pg_cron). Left commented out, like the others.
-- ---------------------------------------------------------------------------------------------------
-- select cron.schedule('trialrun-email-retention', '41 3 * * *', $$ select public.purge_old_email_data(); $$);
-- To stop it later: select cron.unschedule('trialrun-email-retention');
