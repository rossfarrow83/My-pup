-- 0021: live households for the kitten course (cats flag). A household can share the kitten's live trial as it
-- shares the puppy's (0011; docs/live-households.md, "The kitten course"; www/js/app/features/cats/share.js).
-- - The kitten routine's moments have kinds of their own: litter checks, play, the game and supper before bed, and
--   the first vet visit. The night of zoomies is a 'night' moment, like the puppy's night trip. Moment ids keep
--   0011's shape (YYYY-MM-DD-key), so the push Worker labels them from the moment's key
--   (worker/push/src/messages.ts: content/en/cat-live-schedule.json for the kitten's keys).
-- - live_start() keeps the species in the trial's settings ('dog' or 'cat', 'dog' when not given), so a phone with
--   the other species can say whose trial it is instead of offering to join it. Nothing else changes: the log,
--   live_act(), the rota, swaps, snapshots, reminders, privacy and retention are 0011's.
-- Needs 0011. Safe to run again.

alter table public.live_moments drop constraint if exists live_moments_kind_check;
alter table public.live_moments add constraint live_moments_kind_check
  check (kind in ('meal', 'toilet', 'train', 'walk', 'night', 'litter', 'play', 'bedtime', 'vet'));

-- live_start() as in 0011, with the kitten's kinds of moment and the species kept in the settings. Its grants
-- (0011: authenticated only) are kept by "create or replace".
-- p_config:  { days: 3 | 7, quiet: { from, to }, breed, lid, species: 'dog' | 'cat' (0021; 'dog' when missing) }
-- p_moments: [{ id, kind, g, at (milliseconds since 1970), win (minutes) }, ...] as the app built them
-- p_cover:   { morning: uuid, day: uuid, evening: uuid, night: uuid } (anyone not in the trial becomes the caller)
-- Every current household member (at most 6, longest-standing first) takes part. Returns the trial id.
-- Errors: not_signed_in, not_household_member, trial_running, invalid_input, too_many_trials.
create or replace function public.live_start(p_household uuid, p_config jsonb, p_moments jsonb, p_cover jsonb,
  p_client_id text, p_client_action_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  mem uuid[];
  tid uuid;
  t public.live_trials;
  days int;
  q_from int;
  q_to int;
  m jsonb;
  g text;
  cov jsonb := '{}'::jsonb;
  first_at timestamptz;
  last_at timestamptz;
  cfg jsonb;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform public.live_check_ids(p_client_id, p_client_action_id);
  if p_household is null or not public.is_household_member(p_household) then raise exception 'not_household_member'; end if;

  -- One running trial per household. One that has passed its end is closed first.
  update public.live_trials lt set status = 'ended', ended_at = now()
    where lt.household_id = p_household and lt.status = 'running' and lt.ends_at < now();
  if exists (select 1 from public.live_trials lt where lt.household_id = p_household and lt.status = 'running') then
    raise exception 'trial_running';
  end if;
  if (select count(*) from public.live_trials lt where lt.household_id = p_household and lt.created_at > now() - interval '1 day') >= 10 then
    raise exception 'too_many_trials';
  end if;

  -- Settings
  if coalesce(jsonb_typeof(p_config), '') <> 'object' or coalesce(jsonb_typeof(p_config -> 'days'), '') <> 'number'
     or coalesce(jsonb_typeof(p_config -> 'quiet'), '') <> 'object' then raise exception 'invalid_input'; end if;
  days := (p_config ->> 'days')::numeric::int;
  q_from := (p_config -> 'quiet' ->> 'from')::numeric::int;
  q_to := (p_config -> 'quiet' ->> 'to')::numeric::int;
  if days not in (3, 7) or q_from is null or q_from not in (21, 22, 23, 0) or q_to is null or q_to not in (6, 7, 8) then
    raise exception 'invalid_input';
  end if;
  cfg := jsonb_build_object('days', days, 'quiet', jsonb_build_object('from', q_from, 'to', q_to),
    'breed', left(coalesce(p_config ->> 'breed', ''), 40), 'lid', left(coalesce(p_config ->> 'lid', ''), 20),
    'species', case when p_config ->> 'species' = 'cat' then 'cat' else 'dog' end);

  -- Moments
  if coalesce(jsonb_typeof(p_moments), '') <> 'array' or jsonb_array_length(p_moments) not between 1 and 200 then raise exception 'invalid_input'; end if;
  for m in select * from jsonb_array_elements(p_moments) loop
    if coalesce(jsonb_typeof(m), '') <> 'object' or coalesce(jsonb_typeof(m -> 'at'), '') <> 'number' or coalesce(jsonb_typeof(m -> 'win'), '') <> 'number'
       or coalesce(m ->> 'id', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9]{1,20}$'
       or coalesce(m ->> 'kind', '') not in ('meal', 'toilet', 'train', 'walk', 'night', 'litter', 'play', 'bedtime', 'vet')
       or coalesce(m ->> 'g', '') not in ('morning', 'day', 'evening', 'night')
       or (m ->> 'win')::numeric not between 5 and 60 then
      raise exception 'invalid_input';
    end if;
    if to_timestamp((m ->> 'at')::numeric / 1000) not between now() - interval '2 hours' and now() + interval '9 days' then
      raise exception 'invalid_input';
    end if;
  end loop;
  select min(to_timestamp((x ->> 'at')::numeric / 1000)), max(to_timestamp((x ->> 'at')::numeric / 1000))
    into first_at, last_at from jsonb_array_elements(p_moments) x;

  -- Who takes part: every household member, longest-standing first.
  select array_agg(hm.user_id order by hm.joined_at, hm.user_id) into mem
    from (select * from public.household_members h where h.household_id = p_household order by h.joined_at, h.user_id limit 6) hm;
  if not (uid = any (mem)) then mem := (mem[1:5]) || uid; end if;

  -- The rota: each part of the day goes to a member, or to the caller.
  foreach g in array array['morning', 'day', 'evening', 'night'] loop
    cov := cov || jsonb_build_object(g, case when public.live_uuid(p_cover ->> g) = any (mem) then public.live_uuid(p_cover ->> g) else uid end);
  end loop;

  insert into public.live_trials (household_id, started_by, config, members, cover, starts_at, ends_at)
    values (p_household, uid, cfg, mem, cov, least(now(), first_at), greatest(last_at + interval '1 hour', now() + interval '1 hour'))
    returning * into t;
  tid := t.id;
  insert into public.live_moments (trial_id, moment_id, kind, grp, at, win_min)
    select tid, x ->> 'id', x ->> 'kind', x ->> 'g', to_timestamp((x ->> 'at')::numeric / 1000), (x ->> 'win')::numeric::smallint
    from jsonb_array_elements(p_moments) x
    on conflict do nothing;
  perform public.live_append(t, 'start', null, jsonb_build_object('days', days), p_client_id, p_client_action_id, now());
  return tid;
end;
$$;
