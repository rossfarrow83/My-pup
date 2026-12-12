-- Trial Run: referrals and gifting (the referrals flag; docs/referrals.md). Run after 0001 to 0029 (it uses random_code(),
-- normalise_code(), has_contact_details(), word_filter_blocks(), the entitlements, the partner organisations, the admin
-- roles and audit log, the backer code hash and redeem flow (0019), certificates, test attempts (0017) and the privacy
-- function it wraps: user_data_export (0021 and later)).
--
-- Nothing here is used until accounts are switched on (www/config.js) AND the referrals flag is on. With the flag off
-- the app never calls these functions; backer codes redeem exactly as before (backer_redeem is wrapped, and a code that
-- is not a gift or partner code goes straight to the 0019 function).
--
-- What this creates
--   gifts                a pass bought on the website as a gift: who bought it, which pass, an optional message and send
--                        date, the Stripe references once paid, and a HASH of its single-use code (never the code). The
--                        code is made when the buyer first asks for it (gift_reveal) and shown that once; a lost code is
--                        replaced (gift_new_code, at most 3 times) and the old one stops working. The recipient redeems it
--                        through the existing redeem flow (#redeem=CODE, backer_redeem). A refund before it is redeemed
--                        revokes the code (gift_refunded, from the payments Worker's Stripe webhook).
--   referral_rules       the reward rule, as data. ONE row ships, labelled as a PLACEHOLDER for the owner to decide: a
--                        thank-you badge (no money, nothing unlocked), given when the friend finishes the course (gets a
--                        certificate), at most 3 a month and 20 in all per person, for accounts at most 30 days old.
--                        admin_referral_rule_set changes it (admins only, with a reason).
--   referral_links       one personal link code per account (random, 10 characters; the link carries nothing else).
--   referral_devices     hashes (SHA-256) of the random install id each app sends, to refuse self-referral from the same
--                        device. Never the id itself.
--   referrals            who referred whom (one referral per referred account, ever), its state, and why it was blocked.
--   referral_rewards     rewards given: at most one per referral, so at most one per referred account; and at most one
--                        per household (a second member of a rewarded household is blocked).
--   referral_attempts    tries of a referral code, for the rate limit (kept 30 days).
--   partner_codes        codes an admin issues to a partner (a rescue, breeder, club, council or vet practice) for free
--                        passes: per-code limit, expiry, revoke. Hash only, like every other code. Redeemed through the
--                        same redeem flow, once per account.
--   partner_code_uses    one row per account that used a partner code. Partners only ever see counts.
--   referral_audit       an append-only log of what happened (accepted, blocked and why, rewarded, capped, gift paid,
--                        refunded, revoked...). No names, emails, messages or codes.
--
-- Abuse limits (all enforced here, never only in the app)
--   - Rate limits: referral codes 5 failed tries in 15 minutes or 20 a day per account, and a pause for everyone after
--     300 failed tries in 10 minutes. Gift and partner codes share the backer codes' limits (backer_attempts: 5 in 15
--     minutes, 20 a day, 300 for everyone in 10 minutes). Gifts: at most 10 started a day and 20 waiting for payment.
--   - No self-referral: not your own link, not from a device that has shown the referrer's link, not from a device that
--     already accepted a referral, and not someone in the referrer's household.
--   - Only new accounts (rule: max_account_age_days) and only steps done after accepting count.
--   - Reward only after the qualifying step (the rule's qualifying_step), never for signing up.
--   - One reward per referred account and per household; caps per referrer per calendar month and in all.
--   - Admins can revoke a link, a referral (and its reward), a gift code or a partner code. Every admin action needs a
--     reason and goes to admin_audit as well as referral_audit.
--
-- Retention (docs/referrals.md; LEGAL P83)
--   - Gift messages: deleted 30 days after the gift is redeemed, when it is refunded or revoked, when the buyer deletes
--     their account before it is redeemed, and in any case 13 months after purchase. purge_referral_data() does this,
--     and deletes referral code tries after 30 days and device hashes after 12 months (pg_cron line commented out below).
--   - referral_audit: 24 months, then purge_referral_data() deletes it (the only delete its guard allows). Unpaid gifts
--     go after 7 days.
--   - Deleting an account: their link, devices, tries and rewards go with it; referrals, gifts and partner code uses stay
--     without the account (counts and the record of a sale).


-- ---------------------------------------------------------------------------------------------------
-- Passes from gifts are a new source of entitlements
-- ---------------------------------------------------------------------------------------------------
alter table public.entitlements drop constraint if exists entitlements_source_check;
alter table public.entitlements add constraint entitlements_source_check
  check (source in ('stripe', 'app_store', 'play_store', 'partner', 'admin', 'backer', 'gift'));


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.referral_rules (
  id                   text primary key check (id ~ '^[a-z0-9-]{1,30}$'),
  active               boolean not null default true,
  placeholder          boolean not null default true,     -- true until the owner has decided (admin_referral_rule_set clears it)
  reward_kind          text not null check (reward_kind in ('badge', 'lesson_pack', 'discount')),
  reward_detail        jsonb not null default '{}'::jsonb check (jsonb_typeof(reward_detail) = 'object' and octet_length(reward_detail::text) <= 500),
  qualifying_step      text not null check (qualifying_step in ('certificate_issued', 'theory_passed', 'pass_held')),
  monthly_cap          integer not null check (monthly_cap between 0 and 50),
  total_cap            integer not null check (total_cap between 0 and 500),
  max_account_age_days integer not null check (max_account_age_days between 1 and 365),
  store_ok             boolean not null default false,    -- may the iOS and Android apps show it (docs/store-review.md, item 10)
  note                 text check (char_length(note) <= 500),
  updated_at           timestamptz not null default now()
);
create unique index referral_rules_one_active on public.referral_rules (active) where active;
insert into public.referral_rules (id, active, placeholder, reward_kind, reward_detail, qualifying_step, monthly_cap, total_cap,
                                   max_account_age_days, store_ok, note) values
  ('default', true, true, 'badge', '{}', 'certificate_issued', 3, 20, 30, true,
   'PLACEHOLDER for the owner to decide (docs/referrals.md): a thank-you badge, no money and nothing unlocked, once the friend finishes the course.');

create table public.gifts (
  id                   uuid primary key default gen_random_uuid(),
  buyer                uuid references auth.users (id) on delete set null,
  pass                 text not null check (pass in ('learner', 'household')),
  message              text check (message is null or (char_length(btrim(message)) between 1 and 200 and not public.has_contact_details(message))),
  send_on              date,                                    -- the code works from this date (null: straight away)
  status               text not null default 'pending' check (status in ('pending', 'paid', 'cancelled', 'refunded')),
  market               text check (char_length(market) <= 20),
  checkout_ref         text unique check (char_length(checkout_ref) <= 200),   -- the Stripe Checkout session id
  payment_ref          text check (char_length(payment_ref) <= 200),           -- the Stripe PaymentIntent id
  sandbox              boolean not null default false,
  paid_at              timestamptz,
  code_hash            text unique check (code_hash ~ '^[0-9a-f]{64}$'),
  code_hint            text check (code_hint ~ '^[A-Z0-9]{4}$'),
  revealed_at          timestamptz,
  reissues             integer not null default 0 check (reissues between 0 and 3),
  redeemed_by          uuid references auth.users (id) on delete set null,
  redeemed_at          timestamptz,
  entitlement_id       uuid references public.entitlements (id) on delete set null,
  revoked_at           timestamptz,
  revoke_reason        text check (revoke_reason in ('refund', 'chargeback', 'admin')),
  refund_after_redeem  timestamptz,                             -- refunded after it was redeemed: the pass stays; an admin decides (P82)
  message_purged_at    timestamptz,
  created_at           timestamptz not null default now(),
  check ((code_hash is null) = (code_hint is null)),
  check (status = 'paid' or code_hash is null or revoked_at is not null)
);
create index gifts_buyer_idx on public.gifts (buyer, created_at desc) where buyer is not null;
create index gifts_payment_idx on public.gifts (payment_ref) where payment_ref is not null;
create index gifts_redeemed_by_idx on public.gifts (redeemed_by) where redeemed_by is not null;

create table public.referral_links (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  code       text not null unique check (code ~ '^[A-Z0-9]{10}$'),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table public.referral_devices (
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        text not null check (role in ('referrer', 'referred')),
  seen_at     timestamptz not null default now(),
  primary key (device_hash, user_id, role)
);
create index referral_devices_user_idx on public.referral_devices (user_id);

create table public.referrals (
  id           uuid primary key default gen_random_uuid(),
  referrer     uuid references auth.users (id) on delete set null,
  referred     uuid unique references auth.users (id) on delete set null,   -- one referral per account, ever
  device_hash  text check (device_hash ~ '^[0-9a-f]{64}$'),
  status       text not null default 'pending' check (status in ('pending', 'rewarded', 'capped', 'blocked', 'revoked')),
  block_reason text check (block_reason in ('same_household', 'household_already_rewarded', 'reward_off')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  check ((status = 'blocked') = (block_reason is not null))
);
create index referrals_referrer_idx on public.referrals (referrer, created_at desc);
create unique index referrals_device_idx on public.referrals (device_hash) where device_hash is not null;

create table public.referral_rewards (
  id          uuid primary key default gen_random_uuid(),
  referral_id uuid not null unique references public.referrals (id) on delete cascade,
  referrer    uuid not null references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('badge', 'lesson_pack', 'discount')),
  detail      jsonb not null default '{}'::jsonb,
  rule_id     text not null,
  month       date not null,                                   -- the first day of the month it was given in (UTC)
  granted_at  timestamptz not null default now(),
  revoked_at  timestamptz
);
create index referral_rewards_referrer_idx on public.referral_rewards (referrer, month);

create table public.referral_attempts (
  id      bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete cascade,
  ok      boolean not null,
  at      timestamptz not null default now()
);
create index referral_attempts_user_idx on public.referral_attempts (user_id, at desc);
create index referral_attempts_failed_idx on public.referral_attempts (at desc) where not ok;

create table public.partner_codes (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid references public.partner_orgs (id) on delete set null,   -- a partner in the portal, if they are one
  partner_label text not null check (char_length(btrim(partner_label)) between 2 and 80 and not public.has_contact_details(partner_label)),
  partner_kind  text not null check (partner_kind in ('rescue', 'breeder', 'club', 'council', 'vet', 'other')),
  pass          text not null check (pass in ('learner', 'household')),
  code_hash     text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  code_hint     text not null check (code_hint ~ '^[A-Z0-9]{4}$'),
  max_uses      integer not null check (max_uses between 1 and 10000),
  uses          integer not null default 0 check (uses >= 0),
  expires_at    timestamptz not null,
  revoked_at    timestamptz,
  created_by    uuid,                                          -- the admin; no foreign key on purpose (like admin_audit)
  created_at    timestamptz not null default now(),
  check (uses <= max_uses)
);
create index partner_codes_org_idx on public.partner_codes (org_id) where org_id is not null;

create table public.partner_code_uses (
  id             uuid primary key default gen_random_uuid(),
  code_id        uuid not null references public.partner_codes (id) on delete cascade,
  user_id        uuid references auth.users (id) on delete set null,
  entitlement_id uuid references public.entitlements (id) on delete set null,
  used_at        timestamptz not null default now(),
  unique (code_id, user_id)
);

create table public.referral_audit (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  actor        uuid,                                           -- no foreign key on purpose: the record outlives the account
  action       text not null check (action ~ '^[a-z_]{3,40}$'),
  subject_type text not null check (subject_type in ('referral', 'link', 'gift', 'partner_code', 'rule')),
  subject_id   text check (char_length(subject_id) <= 100),
  detail       jsonb not null default '{}'::jsonb check (octet_length(detail::text) <= 1000)
);
create index referral_audit_at_idx on public.referral_audit (at desc);
-- Append-only: no change or delete, except the retention clean-up (purge_referral_data, after 24 months).
create or replace function public.referral_audit_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('trialrun.referral_purge', true) = 'on' and old.at < now() - interval '24 months' then return old; end if;
  raise exception 'audit_append_only';
end;
$$;
create trigger referral_audit_no_update before update or delete on public.referral_audit
  for each row execute function public.referral_audit_guard();
create trigger referral_audit_no_truncate before truncate on public.referral_audit
  for each statement execute function public.admin_audit_append_only();

-- A gift's message goes when its buyer deletes their account before it is redeemed.
create or replace function public.gifts_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.buyer is not null and new.buyer is null and new.redeemed_at is null and new.message is not null then
    new.message := null; new.message_purged_at := now();
  end if;
  return new;
end;
$$;
create trigger gifts_before_update before update on public.gifts
  for each row execute function public.gifts_before_update();

alter table public.referral_rules     enable row level security;
alter table public.gifts              enable row level security;
alter table public.referral_links     enable row level security;
alter table public.referral_devices   enable row level security;
alter table public.referrals          enable row level security;
alter table public.referral_rewards   enable row level security;
alter table public.referral_attempts  enable row level security;
alter table public.partner_codes      enable row level security;
alter table public.partner_code_uses  enable row level security;
alter table public.referral_audit     enable row level security;
-- No policies: nobody reads or writes these tables through the API. The functions below are the only way in.
revoke all on public.referral_rules, public.gifts, public.referral_links, public.referral_devices, public.referrals,
  public.referral_rewards, public.referral_attempts, public.partner_codes, public.partner_code_uses, public.referral_audit
  from public, anon, authenticated;
revoke all on sequence public.referral_attempts_id_seq, public.referral_audit_id_seq from public, anon, authenticated;


-- ---------------------------------------------------------------------------------------------------
-- Helpers (nobody calls these through the API)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.referral_log(p_action text, p_type text, p_id text, p_detail jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.referral_audit (actor, action, subject_type, subject_id, detail)
  values (auth.uid(), p_action, p_type, left(p_id, 100), coalesce(p_detail, '{}'::jsonb));
$$;

-- The install id the app sends, as a hash. Ids are random (crypto.randomUUID in the app); anything else is refused.
create or replace function public.referral_device_hash(p_device text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_device ~ '^[A-Za-z0-9-]{16,64}$' then encode(extensions.digest('trialrun-device:' || p_device, 'sha256'), 'hex') end;
$$;

create or replace function public.referral_rule()
returns public.referral_rules
language sql
stable
security definer
set search_path = ''
as $$
  select r.* from public.referral_rules r where r.active limit 1;
$$;

-- The rule as the app sees it: what the reward is, what counts, and whether the apps may show it.
create or replace function public.referral_rule_json(r public.referral_rules)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when r.id is null then null else jsonb_build_object('reward', r.reward_kind, 'step', r.qualifying_step, 'monthly_cap', r.monthly_cap,
    'total_cap', r.total_cap, 'store_ok', r.store_ok, 'placeholder', r.placeholder) end;
$$;

-- Do two accounts share a household?
create or replace function public.referral_same_household(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.household_members x join public.household_members y on y.household_id = x.household_id
                 where x.user_id = a and y.user_id = b);
$$;

-- Has p_user done the qualifying step since p_since?
create or replace function public.referral_step_done(p_user uuid, p_step text, p_since timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_step
    when 'certificate_issued' then exists (select 1 from public.certificates c where c.user_id = p_user and not c.revoked and c.issued_at >= p_since)
    when 'theory_passed' then exists (select 1 from public.test_attempts t where t.user_id = p_user and t.passed and t.closed_at >= p_since)
    when 'pass_held' then exists (select 1 from public.entitlements e where e.user_id = p_user and e.revoked_at is null and not e.sandbox and e.granted_at >= p_since)
    else false end;
$$;

-- Looks at a pending referral of p_referred and, once the qualifying step is done, rewards the referrer (or records why
-- not). Never raises: it runs inside triggers on passes, certificates and test attempts, which must not fail because of it.
create or replace function public.referral_evaluate(p_referred uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.referrals%rowtype;
  r public.referral_rules%rowtype;
  this_month date := date_trunc('month', now() at time zone 'utc')::date;
  outcome text;
begin
  if p_referred is null then return 'none'; end if;
  select * into f from public.referrals x where x.referred = p_referred and x.status = 'pending' for update;
  if f.id is null then return 'none'; end if;
  r := public.referral_rule();
  if r.id is null or not public.referral_step_done(p_referred, r.qualifying_step, f.created_at) then return 'waiting'; end if;
  begin
    if f.referrer is null then
      outcome := 'reward_off';
    elsif public.referral_same_household(f.referrer, p_referred) then
      outcome := 'same_household';
    elsif exists (select 1 from public.referrals o join public.household_members m on m.user_id = o.referred
                  join public.household_members me on me.household_id = m.household_id and me.user_id = p_referred
                  where o.id <> f.id and o.status = 'rewarded') then
      outcome := 'household_already_rewarded';
    elsif (select count(*) from public.referral_rewards w where w.referrer = f.referrer and w.month = this_month and w.revoked_at is null) >= r.monthly_cap
       or (select count(*) from public.referral_rewards w where w.referrer = f.referrer and w.revoked_at is null) >= r.total_cap then
      outcome := 'capped';
    else
      outcome := 'rewarded';
    end if;
    if outcome = 'rewarded' then
      insert into public.referral_rewards (referral_id, referrer, kind, detail, rule_id, month)
        values (f.id, f.referrer, r.reward_kind, r.reward_detail, r.id, this_month);
      update public.referrals x set status = 'rewarded', decided_at = now() where x.id = f.id;
    elsif outcome = 'capped' then
      update public.referrals x set status = 'capped', decided_at = now() where x.id = f.id;
    else
      update public.referrals x set status = 'blocked', block_reason = outcome, decided_at = now() where x.id = f.id;
    end if;
    perform public.referral_log('referral_' || case when outcome in ('rewarded', 'capped') then outcome else 'blocked' end, 'referral', f.id::text,
      jsonb_build_object('step', r.qualifying_step, 'rule', r.id, 'reason', case when outcome not in ('rewarded', 'capped') then outcome end, 'reward', case when outcome = 'rewarded' then r.reward_kind end));
    return outcome;
  exception when others then
    perform public.referral_log('evaluate_failed', 'referral', f.id::text, jsonb_build_object('state', sqlstate));
    return 'error';
  end;
end;
$$;

-- Triggers: a pass, a certificate or a passed theory test may be the qualifying step. Cheap when nobody was referred.
create or replace function public.referral_step_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is not null and exists (select 1 from public.referrals x where x.referred = new.user_id and x.status = 'pending') then
    perform public.referral_evaluate(new.user_id);
  end if;
  return null;
end;
$$;
create trigger entitlements_referral_step after insert or update of user_id on public.entitlements
  for each row execute function public.referral_step_trigger();
create trigger certificates_referral_step after insert on public.certificates
  for each row execute function public.referral_step_trigger();
create trigger test_attempts_referral_step after update of passed on public.test_attempts
  for each row when (new.passed) execute function public.referral_step_trigger();

-- The shared rate limit of the redeem box (backer, gift and partner codes): 0019's numbers.
create or replace function public.redeem_rate_limited(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.backer_attempts a where a.user_id = p_uid and not a.ok and a.at > now() - interval '15 minutes') >= 5
      or (select count(*) from public.backer_attempts a where a.user_id = p_uid and not a.ok and a.at > now() - interval '1 day') >= 20
      or (select count(*) from public.backer_attempts a where not a.ok and a.at > now() - interval '10 minutes') >= 300;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Referrals (signed in)
-- ---------------------------------------------------------------------------------------------------

-- The caller's link code, made the first time, and counts only (never who): { code, revoked, rule, joined, rewarded,
-- waiting, capped, month_rewards }. p_device: this install's random id (recorded as a hash, to refuse self-referral).
create or replace function public.referral_my_link(p_device text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  l public.referral_links%rowtype;
  h text := public.referral_device_hash(p_device);
  r public.referral_rules%rowtype := public.referral_rule();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into l from public.referral_links x where x.user_id = uid;
  if l.user_id is null then
    for i in 1 .. 5 loop
      begin
        insert into public.referral_links (user_id, code) values (uid, public.random_code(10)) returning * into l;
        exit;
      exception when unique_violation then
        if exists (select 1 from public.referral_links x where x.user_id = uid) then select * into l from public.referral_links x where x.user_id = uid; exit; end if;
      end;
    end loop;
  end if;
  if h is not null then
    insert into public.referral_devices (device_hash, user_id, role) values (h, uid, 'referrer')
      on conflict (device_hash, user_id, role) do update set seen_at = now();
  end if;
  return jsonb_build_object(
    'code', case when l.revoked_at is null then l.code end,
    'revoked', l.revoked_at is not null,
    'rule', public.referral_rule_json(r),
    'joined', (select count(*) from public.referrals x where x.referrer = uid),
    'waiting', (select count(*) from public.referrals x where x.referrer = uid and x.status = 'pending'),
    'rewarded', (select count(*) from public.referral_rewards w where w.referrer = uid and w.revoked_at is null),
    'month_rewards', (select count(*) from public.referral_rewards w where w.referrer = uid and w.revoked_at is null
                       and w.month = date_trunc('month', now() at time zone 'utc')::date),
    'capped', (select count(*) from public.referrals x where x.referrer = uid and x.status = 'capped'));
end;
$$;

-- Accept a friend's referral link, signed in. Failures are returned (not raised) so the try is recorded:
--   { ok: true, status }   or   { ok: false, error: 'code_invalid' | 'self_referral' | 'same_device' | 'device_used' |
--   'already_referred' | 'not_new' | 'same_household' | 'too_many_attempts' }
-- Raises not_signed_in.
create or replace function public.referral_accept(p_code text, p_device text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c text := public.normalise_code(p_code);
  h text := public.referral_device_hash(p_device);
  l public.referral_links%rowtype;
  r public.referral_rules%rowtype := public.referral_rule();
  f public.referrals%rowtype;
  why text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if (select count(*) from public.referral_attempts a where a.user_id = uid and not a.ok and a.at > now() - interval '15 minutes') >= 5
     or (select count(*) from public.referral_attempts a where a.user_id = uid and not a.ok and a.at > now() - interval '1 day') >= 20
     or (select count(*) from public.referral_attempts a where not a.ok and a.at > now() - interval '10 minutes') >= 300 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;
  if char_length(c) = 10 then select * into l from public.referral_links x where x.code = c and x.revoked_at is null; end if;
  if l.user_id is null or r.id is null then
    insert into public.referral_attempts (user_id, ok) values (uid, false);
    return jsonb_build_object('ok', false, 'error', 'code_invalid');
  end if;
  select * into f from public.referrals x where x.referred = uid;
  if f.id is not null then
    insert into public.referral_attempts (user_id, ok) values (uid, true);
    if f.referrer = l.user_id then return jsonb_build_object('ok', true, 'already', true, 'status', f.status); end if;
    return jsonb_build_object('ok', false, 'error', 'already_referred');
  end if;
  why := case
    when l.user_id = uid then 'self_referral'
    when h is null then 'device_required'
    when exists (select 1 from public.referral_devices d where d.device_hash = h and d.user_id = l.user_id) then 'same_device'
    when exists (select 1 from public.referrals x where x.device_hash = h) then 'device_used'
    when (select u.created_at from auth.users u where u.id = uid) < now() - make_interval(days => r.max_account_age_days) then 'not_new'
    when public.referral_same_household(l.user_id, uid) then 'same_household'
  end;
  insert into public.referral_attempts (user_id, ok) values (uid, why is null);
  if why is not null then
    perform public.referral_log('accept_refused', 'link', l.user_id::text, jsonb_build_object('reason', why));
    return jsonb_build_object('ok', false, 'error', why);
  end if;
  insert into public.referrals (referrer, referred, device_hash) values (l.user_id, uid, h) returning * into f;
  insert into public.referral_devices (device_hash, user_id, role) values (h, uid, 'referred') on conflict do nothing;
  perform public.referral_log('referral_accepted', 'referral', f.id::text, jsonb_build_object('rule', r.id));
  return jsonb_build_object('ok', true, 'status', 'pending', 'rule', public.referral_rule_json(r));
end;
$$;

-- For the referred person: was I referred, and has it been decided? Also checks the step again (after a rule change).
-- { referred: bool, status, rule }. Never says who referred them... they know; it is not repeated here.
create or replace function public.referral_mine()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  f public.referrals%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform public.referral_evaluate(uid);
  select * into f from public.referrals x where x.referred = uid;
  return jsonb_build_object('referred', f.id is not null, 'status', f.status, 'rule', public.referral_rule_json(public.referral_rule()));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Gifts (signed in; the payments Worker for the payment)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.gift_json(g public.gifts)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', g.id, 'pass', g.pass, 'message', g.message, 'send_on', g.send_on,
    'status', case when g.revoked_at is not null then 'revoked' when g.redeemed_at is not null then 'redeemed' else g.status end,
    'revealed', g.revealed_at is not null, 'hint', g.code_hint, 'reissues_left', 3 - g.reissues,
    'redeemed_at', g.redeemed_at, 'created_at', g.created_at, 'paid_at', g.paid_at);
$$;

-- Start a gift: { id }. The app then asks the payments Worker for a Checkout page for it. Errors: not_signed_in,
-- invalid_input, contact_details, message_not_allowed, too_many_gifts.
create or replace function public.gift_create(p_pass text, p_message text default null, p_send_on date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  m text := nullif(btrim(regexp_replace(coalesce(p_message, ''), '\s+', ' ', 'g')), '');
  g public.gifts%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_pass is null or p_pass not in ('learner', 'household') then raise exception 'invalid_input'; end if;
  if m is not null and char_length(m) > 200 then raise exception 'invalid_input'; end if;
  if p_send_on is not null and (p_send_on < current_date or p_send_on > current_date + 365) then raise exception 'invalid_input'; end if;
  if public.has_contact_details(m) then raise exception 'contact_details'; end if;
  if m is not null and public.word_filter_blocks(m) then raise exception 'message_not_allowed'; end if;
  if (select count(*) from public.gifts x where x.buyer = uid and x.created_at > now() - interval '1 day') >= 10
     or (select count(*) from public.gifts x where x.buyer = uid and x.status = 'pending') >= 20 then
    raise exception 'too_many_gifts';
  end if;
  insert into public.gifts (buyer, pass, message, send_on) values (uid, p_pass, m, p_send_on) returning * into g;
  return jsonb_build_object('id', g.id);
end;
$$;

-- The caller's gifts, newest first (paid, waiting or cancelled; never who redeemed them).
create or replace function public.gift_mine()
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
  return coalesce((select jsonb_agg(public.gift_json(g) order by g.created_at desc) from public.gifts g
                   where g.buyer = uid and g.status <> 'cancelled' and (g.status <> 'pending' or g.created_at > now() - interval '2 days')), '[]'::jsonb);
end;
$$;

-- The code of a paid gift, made now and shown this once: { code, gift }. A later call: already_revealed (use
-- gift_new_code). Errors: not_signed_in, not_found (not yours, not paid, redeemed or revoked), already_revealed.
create or replace function public.gift_reveal(p_gift uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  g public.gifts%rowtype;
  code text := public.backer_new_code();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into g from public.gifts x where x.id = p_gift and x.buyer = uid and x.status = 'paid' and x.redeemed_at is null and x.revoked_at is null for update;
  if g.id is null then raise exception 'not_found'; end if;
  if g.code_hash is not null then raise exception 'already_revealed'; end if;
  update public.gifts x set code_hash = public.backer_code_hash(code), code_hint = right(public.normalise_code(code), 4), revealed_at = now()
    where x.id = g.id returning * into g;
  perform public.referral_log('gift_code_made', 'gift', g.id::text);
  return jsonb_build_object('code', code, 'gift', public.gift_json(g));
end;
$$;

-- A new code for a paid, unredeemed gift whose code was lost: the old one stops working. At most 3 times.
-- Errors: not_signed_in, not_found, too_many_codes.
create or replace function public.gift_new_code(p_gift uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  g public.gifts%rowtype;
  code text := public.backer_new_code();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into g from public.gifts x where x.id = p_gift and x.buyer = uid and x.status = 'paid' and x.redeemed_at is null and x.revoked_at is null for update;
  if g.id is null then raise exception 'not_found'; end if;
  if g.code_hash is not null and g.reissues >= 3 then raise exception 'too_many_codes'; end if;
  update public.gifts x set code_hash = public.backer_code_hash(code), code_hint = right(public.normalise_code(code), 4), revealed_at = now(),
    reissues = x.reissues + case when g.code_hash is null then 0 else 1 end
    where x.id = g.id returning * into g;
  perform public.referral_log('gift_code_replaced', 'gift', g.id::text, jsonb_build_object('reissues', g.reissues));
  return jsonb_build_object('code', code, 'gift', public.gift_json(g));
end;
$$;

-- Cancel a gift that was never paid for. Errors: not_signed_in, not_found.
create or replace function public.gift_cancel(p_gift uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update public.gifts x set status = 'cancelled', message = null, message_purged_at = now()
    where x.id = p_gift and x.buyer = auth.uid() and x.status = 'pending';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found'; end if;
end;
$$;

-- For the payments Worker only (service role): may this person pay for this gift? { pass } or null.
create or replace function public.gift_checkout_info(p_gift uuid, p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('pass', g.pass) from public.gifts g where g.id = p_gift and g.buyer = p_user and g.status = 'pending';
$$;

-- For the payments Worker only (Stripe webhook): the gift is paid. Safe to repeat. Returns 'paid', 'already' or 'not_found'.
create or replace function public.gift_mark_paid(p_gift uuid, p_session text, p_payment text, p_market text, p_sandbox boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.gifts%rowtype;
begin
  select * into g from public.gifts x where x.id = p_gift for update;
  if g.id is null then return 'not_found'; end if;
  if g.status <> 'pending' then return 'already'; end if;
  update public.gifts x set status = 'paid', checkout_ref = left(p_session, 200), payment_ref = left(p_payment, 200), market = left(p_market, 20),
    sandbox = coalesce(p_sandbox, false), paid_at = now() where x.id = g.id;
  perform public.referral_log('gift_paid', 'gift', g.id::text, jsonb_build_object('pass', g.pass, 'market', left(p_market, 20), 'sandbox', coalesce(p_sandbox, false)));
  return 'paid';
end;
$$;

-- For the payments Worker only (Stripe refund or chargeback): an unredeemed gift's code stops working. A gift already
-- redeemed keeps its pass and is flagged for an admin (LEGAL P82). Returns 'revoked', 'redeemed' or 'none'.
create or replace function public.gift_refunded(p_payment text, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.gifts%rowtype;
begin
  if p_payment is null or p_reason not in ('refund', 'chargeback') then return 'none'; end if;
  select * into g from public.gifts x where x.payment_ref = p_payment for update;
  if g.id is null or g.revoked_at is not null then return 'none'; end if;
  if g.redeemed_at is not null then
    if g.refund_after_redeem is null then
      update public.gifts x set refund_after_redeem = now() where x.id = g.id;
      perform public.referral_log('gift_refund_after_redeem', 'gift', g.id::text, jsonb_build_object('reason', p_reason));
    end if;
    return 'redeemed';
  end if;
  update public.gifts x set status = 'refunded', revoked_at = now(), revoke_reason = p_reason, message = null, message_purged_at = now() where x.id = g.id;
  perform public.referral_log('gift_refunded', 'gift', g.id::text, jsonb_build_object('reason', p_reason));
  return 'revoked';
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The redeem box: gift and partner codes go through backer_redeem (0019), the existing #redeem= flow
-- ---------------------------------------------------------------------------------------------------
alter function public.backer_redeem(text, uuid) rename to backer_redeem_before_referrals;
revoke execute on function public.backer_redeem_before_referrals(text, uuid) from public, anon, authenticated;

create or replace function public.gift_redeem_row(g public.gifts, uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  eid uuid;
begin
  if g.revoked_at is not null or g.status <> 'paid' then
    insert into public.backer_attempts (user_id, ok) values (uid, false);
    return jsonb_build_object('ok', false, 'error', 'code_invalid');
  end if;
  if g.redeemed_at is not null then
    insert into public.backer_attempts (user_id, ok) values (uid, coalesce(g.redeemed_by = uid, false));
    if g.redeemed_by = uid then return jsonb_build_object('ok', true, 'already', true, 'kind', 'gift', 'pass', g.pass, 'message', g.message); end if;
    return jsonb_build_object('ok', false, 'error', 'code_used');
  end if;
  insert into public.backer_attempts (user_id, ok) values (uid, true);
  if g.buyer = uid then return jsonb_build_object('ok', false, 'error', 'own_gift'); end if;
  if g.send_on is not null and g.send_on > current_date then return jsonb_build_object('ok', false, 'error', 'gift_not_yet', 'opens_on', g.send_on); end if;
  insert into public.entitlements (user_id, pass, source, source_ref, market, sandbox) values (uid, g.pass, 'gift', 'gift:' || g.id::text, g.market, g.sandbox)
    returning id into eid;
  update public.gifts x set redeemed_by = uid, redeemed_at = now(), entitlement_id = eid where x.id = g.id;
  perform public.referral_log('gift_redeemed', 'gift', g.id::text, jsonb_build_object('pass', g.pass));
  return jsonb_build_object('ok', true, 'kind', 'gift', 'pass', g.pass, 'message', g.message);
end;
$$;

create or replace function public.partner_code_redeem_row(pc public.partner_codes, uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  eid uuid;
begin
  if exists (select 1 from public.partner_code_uses u where u.code_id = pc.id and u.user_id = uid) then
    insert into public.backer_attempts (user_id, ok) values (uid, true);
    return jsonb_build_object('ok', true, 'already', true, 'kind', 'partner', 'pass', pc.pass);
  end if;
  if pc.revoked_at is not null or pc.expires_at <= now() then
    insert into public.backer_attempts (user_id, ok) values (uid, false);
    return jsonb_build_object('ok', false, 'error', 'code_expired');
  end if;
  insert into public.backer_attempts (user_id, ok) values (uid, true);
  if pc.uses >= pc.max_uses then return jsonb_build_object('ok', false, 'error', 'code_used_up'); end if;
  insert into public.entitlements (user_id, pass, source, source_ref) values (uid, pc.pass, 'partner', 'pcode:' || pc.id::text || ':' || uid::text)
    on conflict (source, source_ref) do nothing returning id into eid;
  insert into public.partner_code_uses (code_id, user_id, entitlement_id) values (pc.id, uid, eid);
  update public.partner_codes x set uses = x.uses + 1 where x.id = pc.id;
  perform public.referral_log('partner_code_used', 'partner_code', pc.id::text, jsonb_build_object('pass', pc.pass));
  return jsonb_build_object('ok', true, 'kind', 'partner', 'pass', pc.pass);
end;
$$;

-- Same signature and answers as 0019's, plus: { ok: true, kind: 'gift' | 'partner', pass, message? } and the errors
-- own_gift, gift_not_yet (with opens_on), code_expired, code_used_up. A code that is neither goes to 0019's function.
create or replace function public.backer_redeem(p_code text, p_org uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c text := public.normalise_code(p_code);
  h text;
  g public.gifts%rowtype;
  pc public.partner_codes%rowtype;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if char_length(c) = 16 then
    if public.redeem_rate_limited(uid) then return jsonb_build_object('ok', false, 'error', 'too_many_attempts'); end if;
    h := public.backer_code_hash(c);
    select * into g from public.gifts x where x.code_hash = h for update;
    if g.id is not null then return public.gift_redeem_row(g, uid); end if;
    select * into pc from public.partner_codes x where x.code_hash = h for update;
    if pc.id is not null then return public.partner_code_redeem_row(pc, uid); end if;
  end if;
  return public.backer_redeem_before_referrals(p_code, p_org);
end;
$$;

-- For the payments Worker only (its PartnerCodes provider: the paywall's code box on the website).
-- partner_code_lookup: { id, pass, expires_at } for a code that works and has uses left, else null.
create or replace function public.partner_code_lookup(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', pc.id, 'pass', pc.pass, 'expires_at', pc.expires_at) from public.partner_codes pc
  where char_length(public.normalise_code(p_code)) = 16 and pc.code_hash = public.backer_code_hash(p_code)
    and pc.revoked_at is null and pc.expires_at > now() and pc.uses < pc.max_uses;
$$;
-- partner_code_redeem_for: uses the code for p_user (the same rules and the same pass as the redeem box). Returns its answer.
create or replace function public.partner_code_redeem_for(p_code text, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  pc public.partner_codes%rowtype;
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  if public.redeem_rate_limited(p_user) then return jsonb_build_object('ok', false, 'error', 'too_many_attempts'); end if;
  if char_length(public.normalise_code(p_code)) = 16 then
    select * into pc from public.partner_codes x where x.code_hash = public.backer_code_hash(p_code) for update;
  end if;
  if pc.id is null then
    insert into public.backer_attempts (user_id, ok) values (p_user, false);
    return jsonb_build_object('ok', false, 'error', 'code_invalid');
  end if;
  return public.partner_code_redeem_row(pc, p_user);
end;
$$;

-- For partner staff (the partner portal): their organisation's codes, as counts only. Never who used them.
-- [{ id, label, hint, pass, max_uses, uses, expires_at, active }]. Errors: not_signed_in, not_allowed.
create or replace function public.partner_code_counts(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.partner_members m where m.org_id = p_org and m.user_id = auth.uid()) then raise exception 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', pc.id, 'label', pc.partner_label, 'hint', pc.code_hint, 'pass', pc.pass, 'max_uses', pc.max_uses,
      'uses', pc.uses, 'expires_at', pc.expires_at, 'active', pc.revoked_at is null and pc.expires_at > now()) order by pc.created_at desc)
    from public.partner_codes pc where pc.org_id = p_org), '[]'::jsonb);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Admin functions (admins only; every call needs a reason and is recorded in admin_audit and referral_audit)
-- ---------------------------------------------------------------------------------------------------
-- Overview: counts, the rule, and the latest log lines. { rule, referrals: {status: n}, blocked: {reason: n},
-- rewards_month, gifts: {status: n}, refund_after_redeem, partner_codes: [...], audit: [...] }
create or replace function public.admin_referrals_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.referral_rules%rowtype := public.referral_rule();
begin
  perform public.require_admin('admin');
  return jsonb_build_object(
    'rule', to_jsonb(r),
    'referrals', coalesce((select jsonb_object_agg(s, n) from (select x.status as s, count(*) as n from public.referrals x group by x.status) q), '{}'::jsonb),
    'blocked', coalesce((select jsonb_object_agg(s, n) from (select x.block_reason as s, count(*) as n from public.referrals x where x.block_reason is not null group by x.block_reason) q), '{}'::jsonb),
    'refused', coalesce((select jsonb_object_agg(s, n) from (select a.detail ->> 'reason' as s, count(*) as n from public.referral_audit a
                         where a.action = 'accept_refused' and a.at > now() - interval '30 days' group by 1) q), '{}'::jsonb),
    'rewards_month', (select count(*) from public.referral_rewards w where w.revoked_at is null and w.month = date_trunc('month', now() at time zone 'utc')::date),
    'gifts', coalesce((select jsonb_object_agg(s, n) from (select case when g.revoked_at is not null then 'revoked' when g.redeemed_at is not null then 'redeemed' else g.status end as s,
                        count(*) as n from public.gifts g group by 1) q), '{}'::jsonb),
    'refund_after_redeem', (select count(*) from public.gifts g where g.refund_after_redeem is not null and g.revoked_at is null),
    'partner_codes', coalesce((select jsonb_agg(jsonb_build_object('id', pc.id, 'label', pc.partner_label, 'kind', pc.partner_kind, 'org', pc.org_id,
                        'org_name', (select o.name from public.partner_orgs o where o.id = pc.org_id), 'hint', pc.code_hint, 'pass', pc.pass,
                        'max_uses', pc.max_uses, 'uses', pc.uses, 'expires_at', pc.expires_at, 'revoked_at', pc.revoked_at, 'created_at', pc.created_at)
                        order by pc.created_at desc) from public.partner_codes pc), '[]'::jsonb),
    'audit', coalesce((select jsonb_agg(to_jsonb(a) order by a.id desc) from (select x.id, x.at, x.action, x.subject_type, x.subject_id, x.detail
                        from public.referral_audit x order by x.id desc limit 100) a), '[]'::jsonb));
end;
$$;

-- Referrals, newest first, optionally of one state: [{ id, status, block_reason, created_at, decided_at, referrer, referred,
-- reward }]. Account ids only (look a person up in People and data if needed).
create or replace function public.admin_referrals_list(p_status text default null, p_limit integer default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return coalesce((select jsonb_agg(q order by q.created_at desc) from (
    select x.id, x.status, x.block_reason, x.created_at, x.decided_at, x.referrer, x.referred,
           (select jsonb_build_object('kind', w.kind, 'revoked', w.revoked_at is not null) from public.referral_rewards w where w.referral_id = x.id) as reward
    from public.referrals x where p_status is null or x.status = p_status
    order by x.created_at desc limit greatest(1, least(coalesce(p_limit, 200), 1000))) q), '[]'::jsonb);
end;
$$;

-- Gifts found by the last 4 characters of their code, or by id: [{ id, pass, status, hint, send_on, created_at, paid_at,
-- redeemed_at, refund_after_redeem, sandbox }]. Never the message.
create or replace function public.admin_gifts_find(p_hint text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  hnt text := public.normalise_code(p_hint);
begin
  perform public.require_admin('admin', p_reason);
  if char_length(hnt) <> 4 then raise exception 'invalid_input'; end if;
  perform public.admin_log('gift_lookup', 'gift', hnt, p_reason);
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'pass', g.pass,
      'status', case when g.revoked_at is not null then 'revoked' when g.redeemed_at is not null then 'redeemed' else g.status end,
      'hint', g.code_hint, 'send_on', g.send_on, 'created_at', g.created_at, 'paid_at', g.paid_at, 'redeemed_at', g.redeemed_at,
      'refund_after_redeem', g.refund_after_redeem, 'sandbox', g.sandbox) order by g.created_at desc)
    from public.gifts g where g.code_hint = hnt), '[]'::jsonb);
end;
$$;

-- Revoke a gift code (typed REVOKE). A redeemed gift's pass is revoked too. Errors: confirm_required, not_found.
create or replace function public.admin_gift_revoke(p_gift uuid, p_reason text, p_confirm text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.gifts%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if coalesce(p_confirm, '') <> 'REVOKE' then raise exception 'confirm_required'; end if;
  update public.gifts x set revoked_at = now(), revoke_reason = 'admin', message = null, message_purged_at = coalesce(x.message_purged_at, now())
    where x.id = p_gift and x.revoked_at is null and x.status = 'paid' returning * into g;
  if g.id is null then raise exception 'not_found'; end if;
  if g.entitlement_id is not null then
    update public.entitlements e set revoked_at = now(), revoke_reason = 'admin' where e.id = g.entitlement_id and e.revoked_at is null;
  end if;
  perform public.admin_log('gift_revoked', 'gift', g.id::text, p_reason, jsonb_build_object('redeemed', g.redeemed_at is not null));
  perform public.referral_log('gift_revoked', 'gift', g.id::text, jsonb_build_object('redeemed', g.redeemed_at is not null));
end;
$$;

-- Revoke a referral, and its reward if it had one. Errors: confirm_required, not_found.
create or replace function public.admin_referral_revoke(p_referral uuid, p_reason text, p_confirm text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.referrals%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if coalesce(p_confirm, '') <> 'REVOKE' then raise exception 'confirm_required'; end if;
  update public.referrals x set status = 'revoked', block_reason = null, decided_at = now() where x.id = p_referral and x.status <> 'revoked' returning * into f;
  if f.id is null then raise exception 'not_found'; end if;
  update public.referral_rewards w set revoked_at = now() where w.referral_id = f.id and w.revoked_at is null;
  perform public.admin_log('referral_revoked', 'referral', f.id::text, p_reason);
  perform public.referral_log('referral_revoked', 'referral', f.id::text);
end;
$$;

-- Revoke someone's referral link: it stops working, and they cannot make another. Errors: not_found.
create or replace function public.admin_referral_link_revoke(p_user uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform public.require_admin('admin', p_reason);
  update public.referral_links l set revoked_at = now() where l.user_id = p_user and l.revoked_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found'; end if;
  perform public.admin_log('referral_link_revoked', 'user', p_user::text, p_reason);
  perform public.referral_log('link_revoked', 'link', p_user::text);
end;
$$;

-- Issue a partner code: { id, code } (the code is shown this once; the database keeps its hash).
-- Errors: invalid_input, contact_details, not_found (no such organisation).
create or replace function public.admin_partner_code_issue(p_label text, p_kind text, p_pass text, p_max_uses integer, p_expires date,
                                                           p_reason text, p_org uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  code text := public.backer_new_code();
  lbl text := nullif(btrim(regexp_replace(coalesce(p_label, ''), '\s+', ' ', 'g')), '');
  pc public.partner_codes%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if lbl is null or char_length(lbl) not between 2 and 80 or p_kind not in ('rescue', 'breeder', 'club', 'council', 'vet', 'other')
     or p_pass not in ('learner', 'household') or p_max_uses is null or p_max_uses not between 1 and 10000
     or p_expires is null or p_expires <= current_date or p_expires > current_date + 730 then
    raise exception 'invalid_input';
  end if;
  if public.has_contact_details(lbl) then raise exception 'contact_details'; end if;
  if p_org is not null and not exists (select 1 from public.partner_orgs o where o.id = p_org) then raise exception 'not_found'; end if;
  insert into public.partner_codes (org_id, partner_label, partner_kind, pass, code_hash, code_hint, max_uses, expires_at, created_by)
    values (p_org, lbl, p_kind, p_pass, public.backer_code_hash(code), right(public.normalise_code(code), 4), p_max_uses,
            (p_expires + 1)::timestamptz, auth.uid())
    returning * into pc;
  perform public.admin_log('partner_code_issued', 'partner_code', pc.id::text, p_reason,
    jsonb_build_object('label', lbl, 'kind', p_kind, 'pass', p_pass, 'max_uses', p_max_uses, 'expires', p_expires, 'org', p_org));
  perform public.referral_log('partner_code_issued', 'partner_code', pc.id::text, jsonb_build_object('max_uses', p_max_uses, 'pass', p_pass));
  return jsonb_build_object('id', pc.id, 'code', code);
end;
$$;

-- Revoke a partner code: it stops working. Passes already given stay. Errors: not_found.
create or replace function public.admin_partner_code_revoke(p_code uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform public.require_admin('admin', p_reason);
  update public.partner_codes x set revoked_at = now() where x.id = p_code and x.revoked_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found'; end if;
  perform public.admin_log('partner_code_revoked', 'partner_code', p_code::text, p_reason);
  perform public.referral_log('partner_code_revoked', 'partner_code', p_code::text);
end;
$$;

-- The owner's decision on the reward rule (clears "placeholder"). Errors: invalid_input.
create or replace function public.admin_referral_rule_set(p_reward text, p_step text, p_monthly_cap integer, p_total_cap integer,
                                                          p_max_age_days integer, p_store_ok boolean, p_note text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.referral_rules%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if p_reward not in ('badge', 'lesson_pack', 'discount') or p_step not in ('certificate_issued', 'theory_passed', 'pass_held')
     or p_monthly_cap not between 0 and 50 or p_total_cap not between 0 and 500 or p_max_age_days not between 1 and 365
     or char_length(coalesce(p_note, '')) > 500 then
    raise exception 'invalid_input';
  end if;
  update public.referral_rules x set reward_kind = p_reward, qualifying_step = p_step, monthly_cap = p_monthly_cap, total_cap = p_total_cap,
    max_account_age_days = p_max_age_days, store_ok = coalesce(p_store_ok, false), note = nullif(btrim(coalesce(p_note, '')), ''),
    placeholder = false, updated_at = now()
    where x.active returning * into r;
  if r.id is null then raise exception 'not_found'; end if;
  perform public.admin_log('referral_rule_set', 'rule', r.id, p_reason, to_jsonb(r) - 'note' - 'updated_at');
  perform public.referral_log('rule_set', 'rule', r.id, jsonb_build_object('reward', p_reward, 'step', p_step, 'monthly_cap', p_monthly_cap, 'total_cap', p_total_cap));
  return to_jsonb(r);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Retention
-- ---------------------------------------------------------------------------------------------------
create or replace function public.purge_referral_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m integer;
  a integer;
  d integer;
  p integer;
  l integer;
begin
  update public.gifts g set message = null, message_purged_at = now()
    where g.message is not null and ((g.redeemed_at is not null and g.redeemed_at < now() - interval '30 days')
                                     or g.revoked_at is not null or g.created_at < now() - interval '13 months'
                                     or (g.status = 'cancelled'));
  get diagnostics m = row_count;
  delete from public.referral_attempts x where x.at < now() - interval '30 days';
  get diagnostics a = row_count;
  delete from public.referral_devices x where x.seen_at < now() - interval '12 months';
  get diagnostics d = row_count;
  delete from public.gifts g where g.status = 'pending' and g.created_at < now() - interval '7 days';
  get diagnostics p = row_count;
  perform set_config('trialrun.referral_purge', 'on', true);
  delete from public.referral_audit x where x.at < now() - interval '24 months';
  get diagnostics l = row_count;
  perform set_config('trialrun.referral_purge', 'off', true);
  return jsonb_build_object('messages', m, 'attempts', a, 'devices', d, 'unpaid', p, 'log', l);
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- Download my data and the admin export: a "referrals" section
-- ---------------------------------------------------------------------------------------------------
create or replace function public.referral_export_for(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'link', (select jsonb_build_object('code', l.code, 'created_at', l.created_at, 'revoked_at', l.revoked_at) from public.referral_links l where l.user_id = p_uid),
    'people_you_referred', jsonb_build_object(
       'joined', (select count(*) from public.referrals x where x.referrer = p_uid),
       'rewarded', (select count(*) from public.referrals x where x.referrer = p_uid and x.status = 'rewarded')),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('kind', w.kind, 'granted_at', w.granted_at, 'revoked_at', w.revoked_at) order by w.granted_at)
                         from public.referral_rewards w where w.referrer = p_uid), '[]'::jsonb),
    'referred_by_a_friend', (select jsonb_build_object('status', x.status, 'created_at', x.created_at, 'decided_at', x.decided_at) from public.referrals x where x.referred = p_uid),
    'devices_recorded', (select count(*) from public.referral_devices d where d.user_id = p_uid),
    'referral_code_tries', (select count(*) from public.referral_attempts a where a.user_id = p_uid),
    'gifts_bought', coalesce((select jsonb_agg(jsonb_build_object('pass', g.pass, 'message', g.message, 'send_on', g.send_on, 'status', g.status, 'market', g.market,
                         'created_at', g.created_at, 'paid_at', g.paid_at, 'redeemed', g.redeemed_at is not null, 'revoked_at', g.revoked_at) order by g.created_at)
                         from public.gifts g where g.buyer = p_uid), '[]'::jsonb),
    'gifts_received', coalesce((select jsonb_agg(jsonb_build_object('pass', g.pass, 'message', g.message, 'redeemed_at', g.redeemed_at) order by g.redeemed_at)
                         from public.gifts g where g.redeemed_by = p_uid), '[]'::jsonb),
    'partner_codes_used', coalesce((select jsonb_agg(jsonb_build_object('partner', pc.partner_label, 'pass', pc.pass, 'used_at', u.used_at) order by u.used_at)
                         from public.partner_code_uses u join public.partner_codes pc on pc.id = u.code_id where u.user_id = p_uid), '[]'::jsonb));
$$;

alter function public.user_data_export(uuid) rename to user_data_export_before_referrals;
revoke execute on function public.user_data_export_before_referrals(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_referrals(p_uid) || jsonb_build_object('referrals', public.referral_export_for(p_uid));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Who can run what
-- ---------------------------------------------------------------------------------------------------
revoke execute on function public.gifts_before_update(), public.referral_log(text, text, text, jsonb), public.referral_device_hash(text),
  public.referral_rule(), public.referral_rule_json(public.referral_rules), public.referral_same_household(uuid, uuid),
  public.referral_step_done(uuid, text, timestamptz), public.referral_evaluate(uuid), public.referral_step_trigger(), public.redeem_rate_limited(uuid),
  public.referral_my_link(text), public.referral_accept(text, text), public.referral_mine(),
  public.gift_json(public.gifts), public.gift_create(text, text, date), public.gift_mine(), public.gift_reveal(uuid), public.gift_new_code(uuid),
  public.gift_cancel(uuid), public.gift_checkout_info(uuid, uuid), public.gift_mark_paid(uuid, text, text, text, boolean), public.gift_refunded(text, text),
  public.gift_redeem_row(public.gifts, uuid), public.partner_code_redeem_row(public.partner_codes, uuid), public.backer_redeem(text, uuid),
  public.partner_code_lookup(text), public.partner_code_redeem_for(text, uuid), public.partner_code_counts(uuid),
  public.admin_referrals_overview(), public.admin_referrals_list(text, integer), public.admin_gifts_find(text, text),
  public.admin_gift_revoke(uuid, text, text), public.admin_referral_revoke(uuid, text, text), public.admin_referral_link_revoke(uuid, text),
  public.admin_partner_code_issue(text, text, text, integer, date, text, uuid), public.admin_partner_code_revoke(uuid, text),
  public.admin_referral_rule_set(text, text, integer, integer, integer, boolean, text, text), public.purge_referral_data(),
  public.referral_export_for(uuid), public.user_data_export(uuid), public.referral_audit_guard()
  from public, anon, authenticated;

-- Signed-in people (each function checks auth.uid() itself).
grant execute on function public.backer_redeem(text, uuid), public.referral_my_link(text), public.referral_accept(text, text), public.referral_mine(),
  public.gift_create(text, text, date), public.gift_mine(), public.gift_reveal(uuid), public.gift_new_code(uuid), public.gift_cancel(uuid),
  public.partner_code_counts(uuid)
  to authenticated;
-- Every admin_* function checks admin_users itself, so these grants only let an admin's own session in.
grant execute on function public.admin_referrals_overview(), public.admin_referrals_list(text, integer), public.admin_gifts_find(text, text),
  public.admin_gift_revoke(uuid, text, text), public.admin_referral_revoke(uuid, text, text), public.admin_referral_link_revoke(uuid, text),
  public.admin_partner_code_issue(text, text, text, integer, date, text, uuid), public.admin_partner_code_revoke(uuid, text),
  public.admin_referral_rule_set(text, text, integer, integer, integer, boolean, text, text)
  to authenticated;
-- The payments Worker (service role): gift checkout and webhooks, and the website's partner code box. The retention job.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.gift_checkout_info(uuid, uuid), public.gift_mark_paid(uuid, text, text, text, boolean), public.gift_refunded(text, text),
      public.partner_code_lookup(text), public.partner_code_redeem_for(text, uuid), public.purge_referral_data() to service_role;
  end if;
end $$;
-- The rest (helpers, triggers, the exports): nobody through the API. They run inside the functions above.

-- Optional: daily retention job (needs pg_cron). Left commented out, like the other migrations' jobs.
-- select cron.schedule('trialrun-referrals', '47 3 * * *', $$ select public.purge_referral_data(); $$);
-- To stop it later: select cron.unschedule('trialrun-referrals');
