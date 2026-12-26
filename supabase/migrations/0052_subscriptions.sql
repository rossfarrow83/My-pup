-- Trial Run: the monthly plan (December 2026). Run after 0051.
--
-- The consumer price changed from one-off passes to a monthly subscription: US$6.99 a month for the plan (one
-- person), and US$3 a month more for an add-on seat for a second person (www/content/en/prices.json). The pass ids
-- stay, so nothing else in the database changes: "learner" is the plan, "household" the plan with the add-on seat.
--
-- 1. A subscription that was cancelled and ran out, went unpaid, or was replaced by the other level ends its row:
--    revoke_reason 'ended' (written only by the payments Worker, from the Stripe and RevenueCat webhooks).
-- 2. The add-on is ONE more seat: a "household" row now covers its holder and the first ONE other person to join
--    their household (two people), not the first three (four people). household_pass_for_me() is replaced; it still
--    only says yes or no, never whose plan it is.
--
-- Nothing else: the table, its row-level security and its grants are unchanged (0003).

alter table public.entitlements drop constraint if exists entitlements_revoke_reason_check;
alter table public.entitlements add constraint entitlements_revoke_reason_check
  check (revoke_reason in ('refund', 'chargeback', 'store_refund', 'admin', 'ended'));

comment on column public.entitlements.pass is
  'learner: the monthly plan (one person). household: the plan with the add-on seat (the holder and one more person in their household). Since 0052.';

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
    -- in each of my households: the holder of an active plan with the add-on seat, plus the first other person by join date
    select h.household_id, e.user_id as holder, (
      select array_agg(x.user_id) from (
        select m2.user_id from public.household_members m2
        where m2.household_id = h.household_id and m2.user_id <> e.user_id
        order by m2.joined_at, m2.user_id limit 1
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
