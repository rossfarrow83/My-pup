-- 0056: the EU withdrawal function (docs/withdrawal.md; legal-review list P173 to P175). Run after 0055 (or 0054).
--
-- Needs 0003 (entitlements), 0006 (the email outbox), 0045 (the retention inventory) and 0052 (the monthly plan).
-- Self-contained: one new table, two functions for the payments Worker, and the acknowledgement email added to 0006's
-- outbox the way 0028 and 0034 added theirs (rename, then a new function of the same name that adds to the old one).
--
-- What it is for: since 19 June 2026 (Directive (EU) 2023/2673, new Article 11a of the Consumer Rights Directive) a
-- trader who sells to consumers through a website or app must offer a "withdraw from contract here" function for the
-- whole withdrawal period, a confirmation step, and an acknowledgement of receipt on a durable medium (an email) with
-- the date and time. The app's two-step flow (features/withdrawal, withdrawalButton flag, off) sends the statement to
-- the payments Worker's POST /withdraw, which records it here FIRST (so a later failure never loses it), then ends the
-- subscription in Stripe when it can tell which one it is, then settles the row.
--
--   withdrawal_requests          one row per withdrawal statement: when it was received (the database's clock), what
--                                the person gave (name, email, which plan), how it was matched (a subscription bought on
--                                that device, or the signed-in account's), what happened (cancelled, cancelled at the
--                                end of the period, already ended, not found, failed) and any refund (only as the
--                                Worker's WITHDRAWAL_REFUND setting says; off as shipped). Nobody reads or writes it
--                                through the API with the public key or a person's sign-in: RLS on, no policies.
--   withdrawal_record(...)       the Worker (service role) records a statement and queues the acknowledgement email;
--                                the same request id twice gives the same row (a double tap, a retry).
--   withdrawal_settle(...)       the Worker records what it did. Once only.
--   email_category, email_claim_due   wrapped: 'withdrawal_ack' is a service email. Its address, name and details are
--                                read from the row at the moment of sending, and its vars say what happened by then.
--
-- No foreign key to accounts on purpose: a statement can come from someone who is not signed in, the record is kept as
-- evidence of the withdrawal even if the account is deleted later, and the subscription is found through Stripe. How
-- long it is kept is not set yet (the retention inventory says so; P175).

create table public.withdrawal_requests (
  id               uuid primary key default gen_random_uuid(),
  request_id       text not null unique check (request_id ~ '^[A-Za-z0-9-]{8,64}$'),       -- the app's idempotency key
  received_at      timestamptz not null default now(),
  name             text not null check (char_length(btrim(name)) between 1 and 80 and name !~ '[<>{}/\\:@0-9[:cntrl:]]'),
  email            text not null check (char_length(email) <= 254 and email ~* '^[^@[:space:]<>"]+@[^@[:space:]<>"]+\.[^@[:space:]<>"]+$'),
  pass             text not null check (pass in ('learner', 'household')),                 -- which plan the person chose
  locale           text not null default 'en' check (locale ~ '^[a-z]{2}(-[a-z]{2})?$'),
  channel          text not null default 'web' check (channel in ('web')),
  signed_in        boolean not null default false,                                         -- sent while signed in
  from_device      boolean not null default false,                                         -- a subscription bought on that device was named
  checkout_session text check (checkout_session is null or checkout_session ~ '^cs_(test|live)_[A-Za-z0-9]{10,250}$'),
  subscription     text check (subscription is null or subscription ~ '^sub_[A-Za-z0-9]{6,250}$'),
  outcome          text not null default 'received'
                   check (outcome in ('received', 'cancelled', 'cancel_at_period_end', 'already_ended', 'not_found', 'cancel_failed')),
  within_period    boolean,                                                                -- received within 14 days of the subscription starting (null: not known)
  waiver_recorded  boolean,                                                                -- the checkout recorded the consent to start at once and the loss of the right
  consent_version  text check (char_length(consent_version) <= 80),
  refund           text not null default 'none' check (refund in ('none', 'review', 'refunded', 'refund_failed')),
  refund_ref       text check (refund_ref is null or refund_ref ~ '^re_[A-Za-z0-9]{6,250}$'),
  sandbox          boolean,
  settled_at       timestamptz,
  handled_at       timestamptz,                                                            -- staff: when a person finished it (Table Editor)
  handled_note     text check (char_length(handled_note) <= 500)
);
create index withdrawal_requests_open_idx on public.withdrawal_requests (received_at) where handled_at is null;

comment on table public.withdrawal_requests is
  'EU withdrawal statements from the withdrawal function (0056, docs/withdrawal.md). Written only by the payments Worker through withdrawal_record and withdrawal_settle. Staff finish the ones the Worker could not (outcome not_found or cancel_failed, refund review) and set handled_at.';


-- ---------------------------------------------------------------------------------------------------
-- The Worker's two calls (service role only)
-- ---------------------------------------------------------------------------------------------------
-- Records a statement and queues its acknowledgement (due a minute later, so withdrawal_settle has normally run and
-- the email can say what happened; the outbox's own retries cover the rest). Returns { id, received_at, duplicate,
-- outcome, refund }. The same request id again returns the first row and queues nothing.
create or replace function public.withdrawal_record(p_request_id text, p_name text, p_email text, p_pass text, p_locale text default 'en',
  p_signed_in boolean default false, p_session text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.withdrawal_requests%rowtype;
  dup boolean := false;
begin
  select * into w from public.withdrawal_requests x where x.request_id = p_request_id;
  if found then dup := true;
  else
    insert into public.withdrawal_requests (request_id, name, email, pass, locale, signed_in, from_device, checkout_session)
      values (p_request_id, btrim(p_name), lower(btrim(p_email)), p_pass,
              case when coalesce(p_locale, '') ~ '^[a-z]{2}(-[a-z]{2})?$' then p_locale else 'en' end,
              coalesce(p_signed_in, false), p_session is not null, p_session)
      on conflict (request_id) do nothing
      returning * into w;
    if w.id is null then
      select * into w from public.withdrawal_requests x where x.request_id = p_request_id; dup := true;
    else
      insert into public.scheduled_sends (template, ref, locale, dedupe_key, due_at, expires_at)
        values ('withdrawal_ack', w.id::text, w.locale, 'withdrawal_ack:' || w.id, now() + interval '1 minute', now() + interval '7 days');
    end if;
  end if;
  return jsonb_build_object('id', w.id, 'received_at', w.received_at, 'duplicate', dup, 'outcome', w.outcome, 'refund', w.refund);
end;
$$;

-- Records what the Worker did. Only once per row (a retry of the same request finds it settled and changes nothing).
-- Returns true when this call settled it.
create or replace function public.withdrawal_settle(p_id uuid, p_outcome text, p_subscription text default null, p_within boolean default null,
  p_waiver boolean default null, p_consent text default null, p_refund text default 'none', p_refund_ref text default null, p_sandbox boolean default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.withdrawal_requests x set outcome = p_outcome, subscription = p_subscription, within_period = p_within,
    waiver_recorded = p_waiver, consent_version = left(p_consent, 80), refund = coalesce(p_refund, 'none'), refund_ref = p_refund_ref,
    sandbox = p_sandbox, settled_at = now()
    where x.id = p_id and x.settled_at is null;
  return found;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The acknowledgement email (a service email; wrapping 0006, 0010, 0024, 0028, 0031, 0034 and whatever came after)
-- ---------------------------------------------------------------------------------------------------
alter function public.email_category(text) rename to email_category_before_withdrawal;
create or replace function public.email_category(tpl text)
returns text language sql immutable set search_path = '' as $$
  select case tpl when 'withdrawal_ack' then 'service' else public.email_category_before_withdrawal(tpl) end
$$;
alter table public.scheduled_sends drop constraint if exists scheduled_sends_template_check;
alter table public.scheduled_sends add constraint scheduled_sends_template_check check (public.email_category(template) is not null);

-- The Worker's claim, with the acknowledgement's address and details read from the statement at the moment of sending.
-- vars: the time it was received (ISO, UTC), the plan, a short reference, what happened and the refund state. Nothing
-- else from the row. The address is not taken from (or added to) email_preferences: no preference row is made.
alter function public.email_claim_due(integer) rename to email_claim_due_before_withdrawal;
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
  w public.withdrawal_requests%rowtype;
begin
  for r in select * from public.email_claim_due_before_withdrawal(p_limit) loop
    id := r.id; template := r.template; category := r.category; locale := r.locale; attempts := r.attempts;
    email := r.email; email_hash := r.email_hash; pref_id := r.pref_id; reminders := r.reminders; marketing := r.marketing;
    suppressed := r.suppressed; passed := r.passed; confirmed := r.confirmed; first_name := r.first_name; vars := r.vars;
    ref := r.ref; confirm_token := r.confirm_token;
    if r.template = 'withdrawal_ack' then
      w := null;
      if r.ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        select * into w from public.withdrawal_requests x where x.id = r.ref::uuid;
      end if;
      if w.id is null then
        email := null; email_hash := null; ref := null; pref_id := null; suppressed := false; first_name := null; vars := '{}'::jsonb;
      else
        email := w.email; email_hash := public.email_hash(w.email); pref_id := null;
        suppressed := exists (select 1 from public.email_suppression x where x.email_hash = public.email_hash(w.email));
        first_name := public.email_safe_name(w.name);
        vars := jsonb_build_object('fullName', left(regexp_replace(btrim(w.name), '[^[:alpha:][:space:]''.,-]', '', 'g'), 80),
          'receivedAt', to_char(w.received_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'plan', w.pass,
          'reference', 'W-' || upper(left(replace(w.id::text, '-', ''), 8)), 'outcome', w.outcome, 'refund', w.refund);
      end if;
    end if;
    return next;
  end loop;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Retention (0045): kept, no period set yet (P175)
-- ---------------------------------------------------------------------------------------------------
insert into public.retention_inventory (tbl, rule, items, via, note) values
  ('public.withdrawal_requests', 'unset', '{}', null,
   'EU withdrawal statements (name, email, plan, what happened). Kept as evidence of the withdrawal, also after an account is deleted; no period set yet (P175).');


-- ---------------------------------------------------------------------------------------------------
-- Row-level security and permissions
-- ---------------------------------------------------------------------------------------------------
alter table public.withdrawal_requests enable row level security;
-- No policies: nobody reads or changes statements through the API with the public key or a sign-in.
revoke all on public.withdrawal_requests from public, anon, authenticated;
revoke execute on function public.withdrawal_record(text, text, text, text, text, boolean, text),
  public.withdrawal_settle(uuid, text, text, boolean, boolean, text, text, text, boolean),
  public.email_claim_due(integer), public.email_claim_due_before_withdrawal(integer)
  from public, anon, authenticated;
-- The category check keeps the access it had (0024, 0028): the outbox's table check calls it for whoever inserts.
revoke execute on function public.email_category_before_withdrawal(text) from public, anon;
grant execute on function public.email_category(text) to anon, authenticated;   -- used by a table check, as before
grant execute on function public.email_category_before_withdrawal(text) to authenticated;
-- The payments Worker (service role): the two calls, and reading rows back; staff may mark a row handled. No insert,
-- delete or other update: statements are written only through withdrawal_record and withdrawal_settle.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.withdrawal_requests from service_role;
    grant select on public.withdrawal_requests to service_role;
    grant update (handled_at, handled_note) on public.withdrawal_requests to service_role;
    grant execute on function public.withdrawal_record(text, text, text, text, text, boolean, text),
      public.withdrawal_settle(uuid, text, text, boolean, boolean, text, text, text, boolean),
      public.email_claim_due(integer), public.email_category_before_withdrawal(text) to service_role;
  end if;
end $$;
