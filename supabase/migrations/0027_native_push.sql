-- Native notifications (C1, the nativePush flag; docs/notifications.md).
-- The iPhone and Android apps register for remote push with the same push_subscriptions table 0011 made for web push
-- (platform 'apns' or 'fcm', the device token as the endpoint). What this adds is the person's choice of WHICH kinds of
-- reminder the server may send, so the categories they switch off in Me stay off on every device:
--   push_prefs.categories   moments (a shared live trial's moments), nights (night wakings), handovers (when the person
--                           on duty has not answered); the default keeps 0011's behaviour, which sent all three
--   push_set_categories()   the app sets them; signed-in people only, their own row only
--   live_push_due()         now also returns each person's categories, so the push Worker can leave out the ones they
--                           turned off (worker/push/src/plan.ts)
-- No new table: device tokens and choices already go when the account is deleted (on delete cascade from auth.users),
-- are listed in download my data (live_export_for), and the app removes this phone's token when someone signs out.
-- Checked by supabase/tests/native_push_check.sql.

alter table public.push_prefs
  add column categories text[] not null default '{moments,nights,handovers}'
    check (categories <@ array['moments', 'nights', 'handovers']::text[] and cardinality(categories) <= 3);

comment on column public.push_prefs.categories is
  'Which kinds of remote reminder the person allows: moments, nights, handovers (docs/notifications.md).';

-- The kinds of reminder the server may send to this person's devices. An empty list stops them all, like
-- push_set_prefs(false, ...) does; unknown kinds are refused rather than dropped, so a typo is never a silent "off".
create or replace function public.push_set_categories(p_categories text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cats text[];
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_categories is null or cardinality(p_categories) > 10
     or not (p_categories <@ array['moments', 'nights', 'handovers']::text[]) then
    raise exception 'invalid_input';
  end if;
  select coalesce(array_agg(distinct c order by c), '{}') into cats from unnest(p_categories) c;
  insert into public.push_prefs (user_id, categories, updated_at)
    values (uid, cats, now())
    on conflict (user_id) do update set categories = excluded.categories, updated_at = now();
  return cats;
end;
$$;

-- As 0011, plus each person's categories (all three for someone who never chose). A changed return type needs a
-- drop first; the grants go with it, so they are given again below.
drop function public.live_push_due(timestamptz);
create function public.live_push_due(p_now timestamptz default now())
returns table (trial_id uuid, moment_id text, kind text, grp text, at timestamptz, win_min smallint, user_id uuid,
  first_name text, on_duty boolean, local_hour smallint, reminders boolean, quiet_from smallint, quiet_to smallint,
  pinged text, subs jsonb, categories text[])
language sql
stable
security definer
set search_path = ''
as $$
  select m.trial_id, m.moment_id, m.kind, m.grp, m.at, m.win_min, u.uid,
         public.live_first_name(hm.display_name),
         coalesce(t.cover ->> m.grp = u.uid::text, false),
         extract(hour from p_now at time zone coalesce(pp.tz, 'Europe/London'))::smallint,
         coalesce(pp.live_reminders, true), pp.quiet_from, pp.quiet_to, pg.stage,
         coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'platform', s.platform, 'endpoint', s.endpoint,
                     'p256dh', s.p256dh, 'auth', s.auth) order by s.created_at)
                   from public.push_subscriptions s where s.user_id = u.uid and s.failures < 10), '[]'::jsonb),
         coalesce(pp.categories, '{moments,nights,handovers}'::text[])
  from public.live_moments m
  join public.live_trials t on t.id = m.trial_id and t.status = 'running'
  cross join lateral unnest(t.members) as u(uid)
  join public.household_members hm on hm.household_id = t.household_id and hm.user_id = u.uid
  left join public.push_prefs pp on pp.user_id = u.uid
  left join public.live_pings pg on pg.trial_id = m.trial_id and pg.moment_id = m.moment_id and pg.user_id = u.uid
  where m.status = 'due' and m.at <= p_now and m.at + make_interval(mins => m.win_min) > p_now
  order by m.at, m.trial_id, m.moment_id, u.uid
  limit 3000;
$$;

revoke execute on function public.push_set_categories(text[]), public.live_push_due(timestamptz) from public, anon, authenticated;
grant execute on function public.push_set_categories(text[]) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.live_push_due(timestamptz) to service_role;
  end if;
end $$;
