-- Trial Run: Kickstarter operations (the backers flag; docs/kickstarter-operations.md). Run after 0006 (emails),
-- 0019 (backer rewards) and 0020 (the waitlist's source). Nothing here does anything until an admin uses the console's
-- Campaign tab, and nothing is emailed unless the email Worker is set up and switched on (docs/emails.md).
--
-- What this adds
--   backers (0019)      four more things per backer: the pledge amount and currency from the backer report (for the
--                       campaign dashboard's totals), where the row came from (the import, a late pledge or a manual
--                       add), when their code was last emailed, and a contact flag (bounced or failed, set by an admin or
--                       by the email Worker's outcome). A backer can now be imported WITHOUT a code (code_hash null) and
--                       be given one later, either for a mail-merge CSV or by email, so the stages are:
--                         imported -> code issued -> (queued) -> emailed -> redeemed     (or revoked, at any point)
--   backer_sends        which outbox email (scheduled_sends) carried which backer's code. Nothing else.
--   kickops_campaign    one row: the funded total and backer count (typed in by an admin, or taken from the import:
--                       nothing is ever read from Kickstarter) and the fulfilment checklist's ticks.
--   two emails          backer_code (service: "your reward code", to a backer) and campaign_live (marketing: "we are
--                       live on Kickstarter", to people who asked on back.html to be told). Must match CATEGORY in
--                       worker/email/src/render.ts.
--
-- Codes in emails. Codes are still stored only as a hash. When an admin emails codes, a NEW code is made for each
-- backer at that moment (any earlier code for that backer stops working) and put on the outbox row so the Worker can
-- send it. The moment that row is handled (sent, skipped, failed, expired or cancelled) the code is wiped from it
-- (scheduled_sends_kickops_before_update), so the plain code sits in the database only while the email waits, which
-- is minutes. At the moment of sending, the Worker gets the address only if that code is still the backer's live
-- code and the backer has not redeemed or been revoked (email_claim_due, below).
--
-- Consent for the launch email. Only rows of the waitlist with source 'kickstarter' (back.html's "Tell me when it
-- launches"), whose address was confirmed through the double opt-in link, that are not suppressed and have no
-- unsubscribe recorded. Checked when the admin queues it and again at the moment of sending. One per address, ever
-- (the dedupe key). It is category marketing, so it carries the one-click unsubscribe link and header.
--
-- Rate limits. Code emails: at most 500 backers per action and 2,000 in any 24 hours, queued 10 a minute. Launch
-- email: queued 20 a minute. The Worker sends at most 25 a minute in all, so other emails are never held up for long.
--
-- Security model (as 0019): RLS on, no policies, nothing readable or writable through the API. Every admin_* function
-- needs the admin role and a reason, and writes to admin_audit. Actions that email people need a typed confirmation
-- with the number of people ("SEND 42").


-- ---------------------------------------------------------------------------------------------------
-- backers: imported without a code, pledges, where the row came from, the email and contact flag
-- ---------------------------------------------------------------------------------------------------
alter table public.backers alter column code_hash drop not null;
alter table public.backers alter column code_hint drop not null;
alter table public.backers
  add column pledge_amount   numeric(10, 2) check (pledge_amount is null or pledge_amount between 0 and 100000),
  add column pledge_currency text check (pledge_currency is null or pledge_currency ~ '^[A-Z]{3}$'),
  add column source          text not null default 'import' check (source in ('import', 'late', 'manual')),
  add column emailed_at      timestamptz,                  -- the live code was emailed (cleared when the code changes)
  add column contact_flag    text check (contact_flag in ('bounced', 'failed')),
  add column contact_flag_at timestamptz;
alter table public.backers add constraint backers_code_pair check ((code_hash is null) = (code_hint is null));

-- A new code makes the last email out of date.
create or replace function public.backers_kickops_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.code_hash is distinct from old.code_hash then new.emailed_at := null; end if;
  return new;
end;
$$;
create trigger backers_kickops_before_update before update on public.backers
  for each row execute function public.backers_kickops_before_update();

create table public.backer_sends (
  id         uuid primary key default gen_random_uuid(),
  backer_id  uuid not null references public.backers (id) on delete cascade,
  send_id    uuid unique references public.scheduled_sends (id) on delete set null,
  locale     text not null check (locale in ('en', 'de', 'cy')),
  created_at timestamptz not null default now()
);
create index backer_sends_backer_idx on public.backer_sends (backer_id, created_at desc);
create index backer_sends_created_idx on public.backer_sends (created_at);

create table public.kickops_campaign (
  id             smallint primary key default 1 check (id = 1),
  funded_gbp     numeric(12, 2) check (funded_gbp is null or funded_gbp between 0 and 10000000),
  funded_backers integer check (funded_backers is null or funded_backers between 0 and 1000000),
  funded_source  text check (funded_source in ('manual', 'import')),
  funded_at      timestamptz,
  checklist      jsonb not null default '{}'::jsonb check (jsonb_typeof(checklist) = 'object' and octet_length(checklist::text) <= 8000),
  updated_at     timestamptz not null default now()
);
insert into public.kickops_campaign (id) values (1);

alter table public.backer_sends     enable row level security;
alter table public.kickops_campaign enable row level security;
-- No policies: nobody reads or writes these tables through the API. The functions below are the only way in.
revoke all on public.backer_sends, public.kickops_campaign from public, anon, authenticated;


-- ---------------------------------------------------------------------------------------------------
-- Emails: two more templates (wrapping the categories of 0006, 0010 and 0024, and whatever came after)
-- ---------------------------------------------------------------------------------------------------
alter function public.email_category(text) rename to email_category_before_kickops;
create or replace function public.email_category(tpl text)
returns text language sql immutable set search_path = '' as $$
  select case tpl when 'backer_code' then 'service' when 'campaign_live' then 'marketing'
    else public.email_category_before_kickops(tpl) end
$$;
revoke execute on function public.email_category_before_kickops(text) from public, anon;
grant execute on function public.email_category_before_kickops(text) to authenticated;
grant execute on function public.email_category(text) to anon, authenticated;   -- used by a table check, as before
alter table public.scheduled_sends drop constraint if exists scheduled_sends_template_check;
alter table public.scheduled_sends add constraint scheduled_sends_template_check check (public.email_category(template) is not null);

-- The code leaves the outbox row as soon as the row is handled; the backer's row learns how it went.
create or replace function public.scheduled_sends_kickops_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  bid uuid;
  live boolean;
begin
  if new.template <> 'backer_code' or new.status in ('pending', 'sending') or old.status not in ('pending', 'sending') then
    return new;
  end if;
  select k.backer_id into bid from public.backer_sends k where k.send_id = new.id;
  select b.code_hash = public.backer_code_hash(old.ref) into live from public.backers b where b.id = bid;
  if bid is not null and live is true then
    if new.status = 'sent' then
      update public.backers b set emailed_at = now(),
        contact_flag = null, contact_flag_at = null where b.id = bid;
    elsif new.status = 'failed' or (new.status = 'skipped' and new.last_error = 'suppressed') then
      update public.backers b set contact_flag = case when new.status = 'failed' then 'failed' else 'bounced' end,
        contact_flag_at = now() where b.id = bid;
    end if;
  end if;
  new.ref := 'handled';   -- never the code again (the row must keep a ref or an address: 0006's check)
  return new;
end;
$$;
create trigger scheduled_sends_kickops_before_update before update on public.scheduled_sends
  for each row execute function public.scheduled_sends_kickops_before_update();

-- The Worker's claim (0006), with what these two emails need at the moment of sending:
--   backer_code    the address from the outbox row, only while its code is the backer's live code and the backer has
--                  neither redeemed nor been revoked. Otherwise no address (the Worker skips it: no_address).
--   campaign_live  "marketing" is true only for a confirmed back.html sign-up with no unsubscribe recorded since.
alter function public.email_claim_due(integer) rename to email_claim_due_before_kickops;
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
  ok boolean;
begin
  for r in select * from public.email_claim_due_before_kickops(p_limit) loop
    id := r.id; template := r.template; category := r.category; locale := r.locale; attempts := r.attempts;
    email := r.email; email_hash := r.email_hash; pref_id := r.pref_id; reminders := r.reminders; marketing := r.marketing;
    suppressed := r.suppressed; passed := r.passed; confirmed := r.confirmed; first_name := r.first_name; vars := r.vars;
    ref := r.ref; confirm_token := r.confirm_token;
    if r.template = 'backer_code' then
      select s.to_email into addr
        from public.scheduled_sends s
        join public.backer_sends k on k.send_id = s.id
        join public.backers b on b.id = k.backer_id
        where s.id = r.id and r.ref is not null and b.code_hash = public.backer_code_hash(r.ref)
          and b.redeemed_at is null and b.revoked_at is null;
      email := addr; email_hash := public.email_hash(addr); first_name := null; vars := '{}'::jsonb;
      if addr is null then ref := null; pref_id := null; suppressed := false;
      else
        pref_id := public.email_prefs_id(addr, null);
        suppressed := exists (select 1 from public.email_suppression x where x.email_hash = public.email_hash(addr));
      end if;
      addr := null;
    elsif r.template = 'campaign_live' then
      select (w.source = 'kickstarter' and w.confirmed_at is not null
              and not exists (select 1 from public.email_events e where e.email_hash = r.email_hash and e.event = 'unsubscribed'
                                and e.created_at >= w.created_at))
        into ok
        from public.scheduled_sends s join public.waitlist w on w.id = s.waitlist_id where s.id = r.id;
      marketing := r.email is not null and ok is true;
      vars := jsonb_strip_nulls(jsonb_build_object('campaignUrl', r.vars ->> 'campaignUrl'));
    end if;
    return next;
  end loop;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------
-- Where a backer is: revoked, redeemed, emailed, queued (an email waiting), issued (a code, not emailed) or imported.
create or replace function public.kickops_stage(b public.backers)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when b.revoked_at is not null then 'revoked'
    when b.redeemed_at is not null then 'redeemed'
    when b.emailed_at is not null then 'emailed'
    when exists (select 1 from public.backer_sends k join public.scheduled_sends s on s.id = k.send_id
                 where k.backer_id = b.id and s.status in ('pending', 'sending')) then 'queued'
    when b.code_hash is not null then 'issued'
    else 'imported' end;
$$;

-- The back.html sign-ups who may get the launch email now: one row per address (the newest sign-up), confirmed, not
-- suppressed, no unsubscribe since signing up.
create or replace function public.kickops_launch_people()
returns table (waitlist_id uuid, email text, first_name text, created_at timestamptz, confirmed_at timestamptz,
               marketing_consent boolean, eligible boolean, why_not text, queued text)
language sql
stable
security definer
set search_path = ''
as $$
  with latest as (
    select distinct on (lower(btrim(w.email))) w.* from public.waitlist w
    where w.source = 'kickstarter' order by lower(btrim(w.email)), w.created_at desc
  ), facts as (
    select l.*, public.email_hash(l.email) as h from latest l
  ), why as (
    select f.*, case
      when f.confirmed_at is null then 'not_confirmed'
      when exists (select 1 from public.email_suppression x where x.email_hash = f.h) then 'suppressed'
      when exists (select 1 from public.email_events e where e.email_hash = f.h and e.event = 'unsubscribed' and e.created_at >= f.created_at) then 'unsubscribed'
    end as why_not,
    (select s.status from public.scheduled_sends s where s.dedupe_key = 'campaign_live:' || f.h) as queued
    from facts f
  )
  select w.id, w.email, w.first_name, w.created_at, w.confirmed_at, w.marketing_consent, w.why_not is null, w.why_not, w.queued
  from why w order by w.created_at;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Admin functions
-- ---------------------------------------------------------------------------------------------------

-- Import (or re-import) rows from the console's mapping step. p_rows: [{ ref, tier, email, name, rescue, pledge,
-- currency, source }] (at most 5000 a call; source: import, late or manual). p_codes: make codes now and return them
-- ONCE (for a mail-merge CSV); otherwise import only, and issue or email codes later.
-- Idempotent on the backer number or UID (ref): a backer already imported is never imported twice and never gets a
-- second code from here. Re-importing a later export fills in what is new: the pledge, a corrected email (only before
-- redeeming, and never once emails were deleted), and the survey's credit name or rescue if none was given yet. A
-- different tier is reported as a conflict, not changed (revoke and add again by hand, after checking).
-- Returns { created: [{ id, ref, tier, email, code? }], updated: [{ ref, fields }], unchanged: [ref], conflicts:
-- [{ ref, problem }], invalid: [{ row, ref, problem }] }.
create or replace function public.admin_kickops_import(p_batch text, p_rows jsonb, p_reason text, p_codes boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  i integer := 0;
  ref text; tier text; em text; nm text; rs text; code text; cur text; src text; pl numeric; pls text;
  bid uuid;
  b public.backers%rowtype;
  t public.backer_tiers%rowtype;
  fields text[];
  created jsonb := '[]'::jsonb; updated jsonb := '[]'::jsonb; unchanged jsonb := '[]'::jsonb;
  conflicts jsonb := '[]'::jsonb; invalid jsonb := '[]'::jsonb;
begin
  perform public.require_admin('admin', p_reason);
  if char_length(btrim(coalesce(p_batch, ''))) not between 1 and 60 or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'invalid_input';
  end if;
  for r in select x from jsonb_array_elements(p_rows) x loop
    i := i + 1;
    if jsonb_typeof(r) <> 'object' then invalid := invalid || jsonb_build_object('row', i, 'problem', 'not_a_row'); continue; end if;
    ref := nullif(btrim(r ->> 'ref'), '');
    tier := r ->> 'tier';
    em := nullif(lower(btrim(coalesce(r ->> 'email', ''))), '');
    nm := nullif(btrim(regexp_replace(coalesce(r ->> 'name', ''), '\s+', ' ', 'g')), '');
    rs := nullif(btrim(regexp_replace(coalesce(r ->> 'rescue', ''), '\s+', ' ', 'g')), '');
    cur := nullif(upper(btrim(coalesce(r ->> 'currency', ''))), '');
    src := coalesce(nullif(r ->> 'source', ''), 'import');
    pls := nullif(btrim(coalesce(r ->> 'pledge', '')), '');
    select * into t from public.backer_tiers x where x.id = tier;
    if ref is null or char_length(ref) > 80 or t.id is null then
      invalid := invalid || jsonb_build_object('row', i, 'ref', left(ref, 80), 'problem', case when ref is null then 'no_backer_number' when t.id is null then 'no_tier' else 'backer_number_too_long' end);
      continue;
    end if;
    if em is not null and (char_length(em) > 254 or em !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
      invalid := invalid || jsonb_build_object('row', i, 'ref', ref, 'problem', 'bad_email'); continue;
    end if;
    if pls is not null and (pls !~ '^\d{1,6}(\.\d{1,2})?$' or pls::numeric > 100000) then
      invalid := invalid || jsonb_build_object('row', i, 'ref', ref, 'problem', 'bad_pledge'); continue;
    end if;
    pl := pls::numeric;
    if cur is not null and cur !~ '^[A-Z]{3}$' then
      invalid := invalid || jsonb_build_object('row', i, 'ref', ref, 'problem', 'bad_currency'); continue;
    end if;
    if src not in ('import', 'late', 'manual') then
      invalid := invalid || jsonb_build_object('row', i, 'ref', ref, 'problem', 'bad_source'); continue;
    end if;
    if t.supporter_group is null or char_length(nm) > 60 or public.has_contact_details(nm) then nm := null; end if;
    if not t.takes_rescue or char_length(rs) not between 2 and 80 or public.has_contact_details(rs) then rs := null; end if;

    select * into b from public.backers x where x.backer_ref = ref for update;
    if b.id is not null then
      if b.tier <> t.id then conflicts := conflicts || jsonb_build_object('ref', ref, 'problem', 'tier_differs', 'tier', b.tier, 'new_tier', t.id); continue; end if;
      fields := '{}';
      if pl is not null and b.pledge_amount is distinct from pl then fields := fields || 'pledge'::text; end if;
      if cur is not null and b.pledge_currency is distinct from cur then fields := fields || 'currency'::text; end if;
      if em is not null and b.email is distinct from em and b.redeemed_at is null and b.revoked_at is null and b.email_purged_at is null then
        fields := fields || 'email'::text;
      end if;
      if nm is not null and b.credit_status = 'none' and b.revoked_at is null then fields := fields || 'name'::text; end if;
      if rs is not null and b.rescue_name is null and b.revoked_at is null then fields := fields || 'rescue'::text; end if;
      if cardinality(fields) = 0 then unchanged := unchanged || to_jsonb(ref); continue; end if;
      update public.backers x set
        pledge_amount = case when 'pledge' = any (fields) then pl else x.pledge_amount end,
        pledge_currency = case when 'currency' = any (fields) then cur else x.pledge_currency end,
        email = case when 'email' = any (fields) then em else x.email end,
        emailed_at = case when 'email' = any (fields) then null else x.emailed_at end,
        contact_flag = case when 'email' = any (fields) then null else x.contact_flag end,
        credit_name = case when 'name' = any (fields) then nm else x.credit_name end,
        credit_status = case when 'name' = any (fields) then 'pending' else x.credit_status end,
        credit_at = case when 'name' = any (fields) then now() else x.credit_at end,
        rescue_name = case when 'rescue' = any (fields) then rs else x.rescue_name end
        where x.id = b.id;
      updated := updated || jsonb_build_object('ref', ref, 'fields', to_jsonb(fields));
      continue;
    end if;

    code := case when coalesce(p_codes, false) then public.backer_new_code() end;
    insert into public.backers (batch, backer_ref, tier, email, code_hash, code_hint, credit_name, credit_status, credit_at, rescue_name,
                                pledge_amount, pledge_currency, source)
      values (btrim(p_batch), ref, t.id, em, case when code is not null then public.backer_code_hash(code) end,
              case when code is not null then right(public.normalise_code(code), 4) end, nm,
              case when nm is null then 'none' else 'pending' end, case when nm is null then null else now() end, rs, pl, cur, src)
      returning id into bid;
    created := created || jsonb_strip_nulls(jsonb_build_object('id', bid, 'ref', ref, 'tier', t.id, 'email', em, 'code', code));
  end loop;
  perform public.admin_log('kickops_imported', 'backers', left(btrim(p_batch), 100), p_reason,
    jsonb_build_object('created', jsonb_array_length(created), 'codes', coalesce(p_codes, false), 'updated', jsonb_array_length(updated),
                       'unchanged', jsonb_array_length(unchanged), 'conflicts', jsonb_array_length(conflicts), 'invalid', jsonb_array_length(invalid)));
  return jsonb_build_object('created', created, 'updated', updated, 'unchanged', unchanged, 'conflicts', conflicts, 'invalid', invalid,
                            'skipped', unchanged);
end;
$$;

-- Backers with their stage, for the Campaign tab. p_stage: all, imported, issued, queued, emailed, redeemed, revoked or
-- flagged (a contact flag, or an address on the suppression list). p_search: backer number, email or code hint.
create or replace function public.admin_kickops_backers(p_stage text default 'all', p_search text default null, p_limit integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  q text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  st text := coalesce(nullif(p_stage, ''), 'all');
begin
  perform public.require_admin('admin');
  if st not in ('all', 'imported', 'issued', 'queued', 'emailed', 'redeemed', 'revoked', 'flagged') then raise exception 'invalid_input'; end if;
  perform public.admin_log('kickops_backers_viewed', 'backers', null, 'Viewed in the admin console', jsonb_build_object('stage', st, 'search', q is not null));
  return (select coalesce(jsonb_agg(x order by x ->> 'ref'), '[]'::jsonb) from (
    select jsonb_build_object('id', b.id, 'ref', b.backer_ref, 'tier', b.tier, 'email', b.email, 'batch', b.batch, 'source', b.source,
      'pledge', b.pledge_amount, 'currency', b.pledge_currency, 'stage', s.stage, 'code_hint', b.code_hint, 'issued_at', b.issued_at,
      'emailed_at', b.emailed_at, 'redeemed_at', b.redeemed_at, 'revoked_at', b.revoked_at, 'flag', b.contact_flag, 'flag_at', b.contact_flag_at,
      'suppressed', s.suppressed, 'sends', (select count(*) from public.backer_sends k where k.backer_id = b.id),
      'last_send', (select ss.status from public.backer_sends k join public.scheduled_sends ss on ss.id = k.send_id where k.backer_id = b.id order by k.created_at desc limit 1)) as x
    from public.backers b,
      lateral (select public.kickops_stage(b) as stage,
                      b.email is not null and exists (select 1 from public.email_suppression e where e.email_hash = public.email_hash(b.email)) as suppressed) s
    where (st = 'all' or s.stage = st or (st = 'flagged' and (b.contact_flag is not null or s.suppressed)))
      and (q is null or lower(b.backer_ref) = q or lower(coalesce(b.email, '')) = q or lower(coalesce(b.code_hint, '')) = right(public.normalise_code(q), 4)
           or lower(b.backer_ref) like '%' || replace(replace(q, '%', ''), '_', '') || '%')
    order by b.backer_ref limit greatest(1, least(coalesce(p_limit, 500), 5000))) y);
end;
$$;

-- New codes for a mail-merge CSV. For each backer listed who has not redeemed and is not revoked: a new code (an
-- earlier one stops working). Returns [{ id, ref, tier, email, code }] ONCE; the database keeps only the hash.
create or replace function public.admin_kickops_issue(p_backers uuid[], p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.backers%rowtype;
  code text;
  out jsonb := '[]'::jsonb;
  replaced integer := 0;
begin
  perform public.require_admin('admin', p_reason);
  if p_backers is null or cardinality(p_backers) not between 1 and 5000 then raise exception 'invalid_input'; end if;
  for b in select * from public.backers x where x.id = any (p_backers) and x.redeemed_at is null and x.revoked_at is null order by x.backer_ref for update loop
    code := public.backer_new_code();
    if b.code_hash is not null then replaced := replaced + 1; end if;
    update public.backers x set code_hash = public.backer_code_hash(code), code_hint = right(public.normalise_code(code), 4), issued_at = now(),
      reissues = x.reissues + case when b.code_hash is null then 0 else 1 end
      where x.id = b.id;
    out := out || jsonb_build_object('id', b.id, 'ref', b.backer_ref, 'tier', b.tier, 'email', b.email, 'code', code);
  end loop;
  perform public.admin_log('kickops_codes_issued', 'backers', null, p_reason,
    jsonb_build_object('codes', jsonb_array_length(out), 'replaced', replaced, 'asked', cardinality(p_backers)));
  return out;
end;
$$;

-- Email each listed backer a new code (backer_code, through the email Worker). p_confirm must be 'SEND <number of
-- backers listed>'. Skips (with the reason) anyone revoked, redeemed, with no email, on the suppression list, or with
-- an email already waiting. At most 500 a call and 2,000 in 24 hours; queued 10 a minute. Returns { queued, skipped:
-- [{ ref, why }] }. Resending to one backer is the same call with one id.
create or replace function public.admin_kickops_email_codes(p_backers uuid[], p_locale text, p_reason text, p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.backers%rowtype;
  code text;
  sid uuid;
  n integer := 0;
  skipped jsonb := '[]'::jsonb;
  why text;
begin
  perform public.require_admin('admin', p_reason);
  if p_backers is null or cardinality(p_backers) not between 1 and 500 or coalesce(p_locale, '') not in ('en', 'de', 'cy') then raise exception 'invalid_input'; end if;
  if coalesce(p_confirm, '') <> 'SEND ' || cardinality(p_backers) then raise exception 'confirm_required'; end if;
  if (select count(*) from public.backer_sends k where k.created_at > now() - interval '24 hours') + cardinality(p_backers) > 2000 then
    raise exception 'rate_limited';
  end if;
  for b in select * from public.backers x where x.id = any (p_backers) order by x.backer_ref for update loop
    why := case
      when b.revoked_at is not null then 'revoked'
      when b.redeemed_at is not null then 'redeemed'
      when b.email is null then 'no_email'
      when exists (select 1 from public.email_suppression e where e.email_hash = public.email_hash(b.email)) then 'suppressed'
      when exists (select 1 from public.backer_sends k join public.scheduled_sends s on s.id = k.send_id
                   where k.backer_id = b.id and s.status in ('pending', 'sending')) then 'already_queued'
    end;
    if why is not null then skipped := skipped || jsonb_build_object('ref', b.backer_ref, 'why', why); continue; end if;
    code := public.backer_new_code();
    update public.backers x set code_hash = public.backer_code_hash(code), code_hint = right(public.normalise_code(code), 4), issued_at = now(),
      reissues = x.reissues + case when b.code_hash is null then 0 else 1 end, contact_flag = null, contact_flag_at = null
      where x.id = b.id;
    insert into public.scheduled_sends (template, ref, to_email, locale, dedupe_key, due_at, expires_at, created_by)
      values ('backer_code', code, b.email, p_locale, 'backer_code:' || b.id || ':' || gen_random_uuid(),
              now() + make_interval(secs => 6 * n), now() + interval '3 days', auth.uid())
      returning id into sid;
    insert into public.backer_sends (backer_id, send_id, locale) values (b.id, sid, p_locale);
    n := n + 1;
  end loop;
  perform public.admin_log('kickops_codes_emailed', 'backers', null, p_reason,
    jsonb_build_object('queued', n, 'skipped', jsonb_array_length(skipped), 'asked', cardinality(p_backers), 'locale', p_locale));
  return jsonb_build_object('queued', n, 'skipped', skipped);
end;
$$;

-- Set or clear a contact flag by hand (a bounce seen in the provider's dashboard, a backer who says nothing arrived).
create or replace function public.admin_kickops_flag(p_backer uuid, p_flag text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f text := nullif(p_flag, '');
  b public.backers%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if f is not null and f not in ('bounced', 'failed') then raise exception 'invalid_input'; end if;
  update public.backers x set contact_flag = f, contact_flag_at = case when f is null then null else now() end
    where x.id = p_backer returning * into b;
  if b.id is null then raise exception 'not_found'; end if;
  perform public.admin_log('kickops_flag', 'backer', b.id::text, p_reason, jsonb_build_object('ref', b.backer_ref, 'flag', f));
end;
$$;

-- The campaign dashboard: counts only (no names or emails).
create or replace function public.admin_kickops_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return (with st as (select b.*, public.kickops_stage(b) as stage from public.backers b)
  select jsonb_build_object(
    'campaign', (select jsonb_build_object('funded_gbp', c.funded_gbp, 'funded_backers', c.funded_backers, 'funded_source', c.funded_source,
                   'funded_at', c.funded_at, 'checklist', c.checklist) from public.kickops_campaign c where c.id = 1),
    'imported', jsonb_build_object(
      'backers', (select count(*) from st where st.revoked_at is null),
      'pledged_gbp', (select coalesce(sum(st.pledge_amount), 0) from st where st.revoked_at is null and coalesce(st.pledge_currency, 'GBP') = 'GBP'),
      'other_currency', (select count(*) from st where st.revoked_at is null and st.pledge_currency is not null and st.pledge_currency <> 'GBP'),
      'no_pledge', (select count(*) from st where st.revoked_at is null and st.pledge_amount is null),
      'late', (select count(*) from st where st.revoked_at is null and st.source <> 'import')),
    'tiers', (select coalesce(jsonb_agg(jsonb_build_object('tier', t.id, 'pledge_gbp', t.pledge_gbp,
                'backers', (select count(*) from st where st.tier = t.id and st.revoked_at is null),
                'imported', (select count(*) from st where st.tier = t.id and st.stage = 'imported'),
                'issued', (select count(*) from st where st.tier = t.id and st.stage = 'issued'),
                'queued', (select count(*) from st where st.tier = t.id and st.stage = 'queued'),
                'emailed', (select count(*) from st where st.tier = t.id and st.stage = 'emailed'),
                'redeemed', (select count(*) from st where st.tier = t.id and st.stage = 'redeemed'),
                'revoked', (select count(*) from st where st.tier = t.id and st.stage = 'revoked')) order by t.pledge_gbp), '[]'::jsonb)
              from public.backer_tiers t),
    'flags', jsonb_build_object(
      'bounced', (select count(*) from st where st.contact_flag = 'bounced' and st.revoked_at is null),
      'failed', (select count(*) from st where st.contact_flag = 'failed' and st.revoked_at is null),
      'suppressed', (select count(*) from st where st.revoked_at is null and st.redeemed_at is null and st.email is not null
                       and exists (select 1 from public.email_suppression e where e.email_hash = public.email_hash(st.email)))),
    'outstanding', jsonb_build_object(
      'no_code', (select count(*) from st where st.stage = 'imported'),
      'not_emailed', (select count(*) from st where st.stage = 'issued'),
      'queued', (select count(*) from st where st.stage = 'queued'),
      'unredeemed', (select count(*) from st where st.stage in ('imported', 'issued', 'queued', 'emailed')),
      'no_email', (select count(*) from st where st.stage in ('imported', 'issued') and st.email is null),
      'credits_pending', (select count(*) from st where st.credit_status = 'pending' and st.revoked_at is null),
      'licences_to_give', (select count(*) from st where st.tier = 'sponsor-rescue' and st.licence_at is null and st.revoked_at is null),
      'emails_held', (select count(*) from st where st.email is not null)),
    'sends', jsonb_build_object(
      'last_24h', (select count(*) from public.backer_sends k where k.created_at > now() - interval '24 hours'),
      'waiting', (select count(*) from public.backer_sends k join public.scheduled_sends s on s.id = k.send_id where s.status in ('pending', 'sending')),
      'sent', (select count(*) from public.backer_sends k join public.scheduled_sends s on s.id = k.send_id where s.status = 'sent'),
      'failed', (select count(*) from public.backer_sends k join public.scheduled_sends s on s.id = k.send_id where s.status in ('failed', 'skipped', 'expired'))),
    'launch', (select jsonb_build_object('people', count(*), 'confirmed', count(*) filter (where l.confirmed_at is not null),
                 'eligible', count(*) filter (where l.eligible and l.queued is null),
                 'queued', count(*) filter (where l.queued in ('pending', 'sending')), 'sent', count(*) filter (where l.queued = 'sent'))
               from public.kickops_launch_people() l)));
end;
$$;

-- The funded total and backer count, typed in from Kickstarter's dashboard (p_source 'manual') or taken from the
-- import (p_source 'import'). Nothing is read from Kickstarter.
create or replace function public.admin_kickops_set_funded(p_gbp numeric, p_backers integer, p_source text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  if p_gbp is null or p_gbp < 0 or p_gbp > 10000000 or (p_backers is not null and p_backers not between 0 and 1000000)
     or coalesce(p_source, '') not in ('manual', 'import') then
    raise exception 'invalid_input';
  end if;
  update public.kickops_campaign c set funded_gbp = round(p_gbp, 2), funded_backers = p_backers, funded_source = p_source,
    funded_at = now(), updated_at = now() where c.id = 1;
  perform public.admin_log('kickops_funded_set', 'campaign', null, p_reason, jsonb_build_object('gbp', round(p_gbp, 2), 'backers', p_backers, 'source', p_source));
end;
$$;

-- Tick or untick an item of the fulfilment checklist (the items are in the console, js/admin/kickops-lib.js).
create or replace function public.admin_kickops_checklist(p_item text, p_done boolean, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  perform public.require_admin('admin', p_reason);
  if coalesce(p_item, '') !~ '^[a-z0-9-]{2,40}$' or p_done is null then raise exception 'invalid_input'; end if;
  update public.kickops_campaign c set
    checklist = case when p_done then c.checklist || jsonb_build_object(p_item, jsonb_build_object('at', now(),
                  'by', (select u.email from auth.users u where u.id = auth.uid()))) else c.checklist - p_item end,
    updated_at = now()
    where c.id = 1 returning c.checklist into out;
  perform public.admin_log('kickops_checklist', 'campaign', p_item, p_reason, jsonb_build_object('done', p_done));
  return out;
end;
$$;

-- The "Tell me when it launches" list (back.html), one row per address, with whether each may get the launch email.
-- Viewing it is recorded.
create or replace function public.admin_kickops_launch_list()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  perform public.admin_log('kickops_launch_list_viewed', 'waitlist', null, 'Viewed in the admin console', '{}'::jsonb);
  return (select coalesce(jsonb_agg(jsonb_build_object('email', l.email, 'first_name', l.first_name, 'created_at', l.created_at,
      'confirmed_at', l.confirmed_at, 'marketing_consent', l.marketing_consent, 'eligible', l.eligible, 'why_not', l.why_not, 'queued', l.queued)
      order by l.created_at), '[]'::jsonb) from public.kickops_launch_people() l);
end;
$$;

-- The one-off "we are live" email to everyone on that list who may get it and has not been sent it. p_url: the
-- campaign's https address. p_confirm must be 'SEND <that number>'. One per address, ever. Returns { queued }.
create or replace function public.admin_kickops_launch_email(p_url text, p_locale text, p_reason text, p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  q integer := 0;
  l record;
begin
  perform public.require_admin('admin', p_reason);
  if coalesce(p_url, '') !~ '^https://[^[:space:]"<>]{4,}$' or char_length(p_url) > 300 or coalesce(p_locale, '') not in ('en', 'de', 'cy') then raise exception 'invalid_input'; end if;
  select count(*) into n from public.kickops_launch_people() x where x.eligible and x.queued is null;
  if n = 0 then raise exception 'nothing_to_send'; end if;
  if coalesce(p_confirm, '') <> 'SEND ' || n then raise exception 'confirm_required'; end if;
  for l in select * from public.kickops_launch_people() x where x.eligible and x.queued is null order by x.created_at loop
    insert into public.scheduled_sends (template, waitlist_id, locale, vars, dedupe_key, due_at, expires_at, created_by)
      values ('campaign_live', l.waitlist_id, p_locale, jsonb_build_object('campaignUrl', p_url),
              'campaign_live:' || public.email_hash(l.email), now() + make_interval(secs => 3 * q), now() + interval '2 days', auth.uid())
      on conflict (dedupe_key) do nothing;
    if found then q := q + 1; end if;
  end loop;
  perform public.admin_log('kickops_launch_email', 'waitlist', null, p_reason, jsonb_build_object('queued', q, 'locale', p_locale));
  return jsonb_build_object('queued', q);
end;
$$;

-- Records a download made in the console (the files are made in the browser).
create or replace function public.admin_kickops_exported(p_kind text, p_rows integer, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  if coalesce(p_kind, '') not in ('backer_codes_csv', 'fulfilment_csv', 'launch_list_csv') then raise exception 'invalid_input'; end if;
  perform public.admin_log('export_kickops_' || p_kind, 'export', p_kind, p_reason, jsonb_build_object('rows', p_rows));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Who can run what
-- ---------------------------------------------------------------------------------------------------
revoke execute on function public.backers_kickops_before_update(), public.scheduled_sends_kickops_before_update(),
  public.email_claim_due(integer), public.email_claim_due_before_kickops(integer), public.kickops_stage(public.backers),
  public.kickops_launch_people(),
  public.admin_kickops_import(text, jsonb, text, boolean), public.admin_kickops_backers(text, text, integer),
  public.admin_kickops_issue(uuid[], text), public.admin_kickops_email_codes(uuid[], text, text, text),
  public.admin_kickops_flag(uuid, text, text), public.admin_kickops_dashboard(), public.admin_kickops_set_funded(numeric, integer, text, text),
  public.admin_kickops_checklist(text, boolean, text), public.admin_kickops_launch_list(), public.admin_kickops_launch_email(text, text, text, text),
  public.admin_kickops_exported(text, integer, text)
  from public, anon, authenticated;
-- Every admin_* function checks admin_users itself, so these grants only let an admin's own session in.
grant execute on function public.admin_kickops_import(text, jsonb, text, boolean), public.admin_kickops_backers(text, text, integer),
  public.admin_kickops_issue(uuid[], text), public.admin_kickops_email_codes(uuid[], text, text, text),
  public.admin_kickops_flag(uuid, text, text), public.admin_kickops_dashboard(), public.admin_kickops_set_funded(numeric, integer, text, text),
  public.admin_kickops_checklist(text, boolean, text), public.admin_kickops_launch_list(), public.admin_kickops_launch_email(text, text, text, text),
  public.admin_kickops_exported(text, integer, text)
  to authenticated;
-- The email Worker's claim and the category check it inserts through (service role), as in 0006.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.email_claim_due(integer), public.email_category_before_kickops(text) to service_role;
  end if;
end $$;
-- kickops_stage, kickops_launch_people, the trigger functions and the old claim: nobody through the API.
