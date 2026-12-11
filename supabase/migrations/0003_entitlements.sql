-- Trial Run: passes (entitlements) for the paid course. Run after 0001_init.sql (0002 is not needed).
--
-- One row per pass bought or granted: a Learner pass (one person) or a Household pass (the holder and up to three
-- more people in their household). The app reads them through www/js/cloud.js (listEntitlements, householdPass).
--
-- Who can do what:
--   - People can read their OWN rows and nothing else (row-level security below).
--   - Nobody can insert, change or delete rows with the public (anon) key or a signed-in session. Only the payments
--     Worker (worker/payments) writes them, with the service role key that lives in the Worker's secrets: after a
--     Stripe Checkout payment, a RevenueCat (App Store / Google Play) purchase, a refund, or a partner code.
--   - payment_events keeps the id of every webhook event already handled, so a retried webhook changes nothing.
--
-- No personal data: no names, emails or card details. source_ref is the Stripe Checkout session id or the store
-- transaction id; payment_ref is the Stripe payment intent (used to find the row again when a refund comes in).

create table public.entitlements (
  id            uuid primary key default gen_random_uuid(),
  -- null until the buyer signs in and the purchase is claimed (anonymous web or store purchases), and again if
  -- they delete their account: the row stays as a record of the sale, with nothing that identifies them.
  user_id       uuid references auth.users (id) on delete set null,
  pass          text not null check (pass in ('learner', 'household')),
  source        text not null check (source in ('stripe', 'app_store', 'play_store', 'partner', 'admin')),
  source_ref    text not null check (char_length(source_ref) between 1 and 200),
  payment_ref   text check (char_length(payment_ref) <= 200),
  -- an id the buyer's own device holds before they have an account (the Checkout session id, or RevenueCat's
  -- anonymous app user id). The Worker uses it once to attach the pass to their account when they sign in.
  claim_ref     text check (char_length(claim_ref) <= 200),
  market        text check (char_length(market) <= 20),
  price_variant text check (char_length(price_variant) <= 20),
  sandbox       boolean not null default false,
  granted_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  revoke_reason text check (revoke_reason in ('refund', 'chargeback', 'store_refund', 'admin')),
  unique (source, source_ref)
);
create index entitlements_user_idx on public.entitlements (user_id) where revoked_at is null;
create index entitlements_payment_idx on public.entitlements (payment_ref);
create index entitlements_claim_idx on public.entitlements (claim_ref) where user_id is null;

create table public.payment_events (
  id          text primary key check (char_length(id) between 1 and 200),
  source      text not null check (source in ('stripe', 'revenuecat')),
  type        text not null check (char_length(type) <= 80),
  received_at timestamptz not null default now()
);

alter table public.entitlements   enable row level security;
alter table public.payment_events enable row level security;

-- Read your own passes. There are deliberately no insert, update or delete policies: only the service role
-- (which bypasses row-level security) writes these tables.
create policy "entitlements: read own" on public.entitlements for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.entitlements   from anon, authenticated;
revoke all on public.payment_events from anon, authenticated;
grant select on public.entitlements to authenticated;

-- Household pass: does someone in one of my households hold a household pass that covers me? A household pass
-- covers its holder and the first three other people to join that household (four people in all). Only says
-- yes or no: it never shows whose pass it is or anything about it.
create or replace function public.household_pass_for_me()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select m.household_id from public.household_members m where m.user_id = (select auth.uid())
  ), covered as (
    -- in each of my households: the holder of an active household pass, plus the first three others by join date
    select h.household_id, e.user_id as holder, (
      select array_agg(x.user_id) from (
        select m2.user_id from public.household_members m2
        where m2.household_id = h.household_id and m2.user_id <> e.user_id
        order by m2.joined_at, m2.user_id limit 3
      ) x
    ) as others
    from mine h
    join public.household_members hm on hm.household_id = h.household_id
    join public.entitlements e on e.user_id = hm.user_id and e.pass = 'household' and e.revoked_at is null
  )
  select (select auth.uid()) is not null and exists (
    select 1 from covered c where c.holder = (select auth.uid()) or (select auth.uid()) = any (coalesce(c.others, '{}'))
  );
$$;

revoke all on function public.household_pass_for_me() from public, anon;
grant execute on function public.household_pass_for_me() to authenticated;

-- The service role used by the Worker (exists on every Supabase project; the local test shim creates it).
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update on public.entitlements to service_role;
    grant select, insert on public.payment_events to service_role;
  end if;
end $$;
