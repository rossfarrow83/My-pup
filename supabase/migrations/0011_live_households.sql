-- Trial Run: live households and server reminders (the liveHouseholds flag). Runs after 0001 (households).
-- It does not need 0002 to 0010.
--
-- What this creates
--   live_trials        one shared live trial per household at a time: its settings, who takes part, the duty rota,
--                      a sequence counter and the latest snapshot of the simulation (for fast loading)
--   live_moments       the trial's routine moments (meals, toilet trips, training, walk, night trip), each answered once
--   live_actions       the append-only action log: who did what, when, from which device, in sequence
--   live_swaps         "can you take my night shift?" requests and their answers
--   push_subscriptions where to send reminders: a browser's Web Push subscription, or an iPhone (APNs) or Android
--                      (FCM) device token
--   push_prefs         each person's reminder choices: on or off, their own quiet hours and time zone
--   live_pings         which reminder went to whom for which moment, so nobody is pinged twice
--
-- The conflict-safe model
--   The browser never writes these tables directly. Every change goes through live_act(), which locks the trial row,
--   checks the action (is the caller a member, is the moment open, has it already been done, is the swap still open)
--   and only then applies it and appends it to the log with the next sequence number. Two people pressing "Give
--   breakfast" at the same moment are therefore applied one after the other: the first is counted, the second gets
--   "already_done" with the name of who did it, and nothing is counted twice. Every action carries a client action id
--   chosen by the device, unique per trial, so an action sent again after a lost connection (the offline queue)
--   is recognised and not applied a second time.
--
-- Privacy
--   Members see each other by first name only (the first word of their household display name). No location is
--   stored. The log, moments, swaps and snapshot are deleted 30 days after the trial ends (purge_old_live_data()).
--   Push subscriptions are deleted when the push service says they are gone, after repeated failures, or with the
--   account. See docs/live-households.md.
--
-- Realtime
--   Devices subscribe to new live_actions rows for their household (Supabase Realtime, postgres changes) and share
--   who is online on a private channel "live:<household id>" (broadcast and presence). live_enable_realtime() adds
--   the table to the supabase_realtime publication and the channel rules to realtime.messages, when those exist (on
--   Supabase they do; on a plain PostgreSQL they do not, and it does nothing). Run it again after switching Realtime
--   on later: select public.live_enable_realtime();


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.live_trials (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  started_by   uuid references auth.users (id) on delete set null,
  status       text not null default 'running' check (status in ('running', 'ended')),
  -- { days: 3 | 7, quiet: { from, to }, breed, lid } (lid: the app's own trial id). No names, no places.
  config       jsonb not null check (octet_length(config::text) <= 2000),
  members      uuid[] not null check (cardinality(members) between 1 and 6),   -- order = the app's people list
  cover        jsonb not null default '{}'::jsonb check (octet_length(cover::text) <= 1000),  -- { morning: uuid, ... }
  seq          bigint not null default 0,                                     -- the last action's sequence number
  snapshot     jsonb check (snapshot is null or octet_length(snapshot::text) <= 300000),
  snapshot_seq bigint not null default 0,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  ended_at     timestamptz,
  check (ends_at > starts_at)
);
create unique index live_trials_one_running on public.live_trials (household_id) where status = 'running';
create index live_trials_household_idx on public.live_trials (household_id, created_at desc);

create table public.live_moments (
  trial_id   uuid not null references public.live_trials (id) on delete cascade,
  moment_id  text not null check (moment_id ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9]{1,20}$'),
  kind       text not null check (kind in ('meal', 'toilet', 'train', 'walk', 'night')),
  grp        text not null check (grp in ('morning', 'day', 'evening', 'night')),
  at         timestamptz not null,
  win_min    smallint not null check (win_min between 5 and 60),
  status     text not null default 'due' check (status in ('due', 'done')),
  done_by    uuid references auth.users (id) on delete set null,
  done_at    timestamptz,
  action_seq bigint,
  primary key (trial_id, moment_id)
);
create index live_moments_due_idx on public.live_moments (at) where status = 'due';

create table public.live_actions (
  trial_id         uuid not null references public.live_trials (id) on delete cascade,
  seq              bigint not null,
  household_id     uuid not null,                                   -- a copy, so Realtime can filter by household
  actor            uuid references auth.users (id) on delete set null,
  client_id        text not null check (client_id ~ '^[A-Za-z0-9_-]{6,40}$'),          -- a random id per device
  client_action_id text not null check (client_action_id ~ '^[A-Za-z0-9_-]{6,60}$'),  -- unique per action
  kind             text not null check (kind in ('start', 'moment', 'cover', 'swap_request', 'swap_answer', 'swap_cancel', 'end')),
  moment_id        text check (moment_id is null or char_length(moment_id) <= 40),
  payload          jsonb not null default '{}'::jsonb check (octet_length(payload::text) <= 1000),
  occurred_at      timestamptz not null,                             -- when it happened on the phone (may be earlier, if queued offline)
  created_at       timestamptz not null default now(),               -- when the server applied it
  primary key (trial_id, seq),
  unique (trial_id, client_action_id)
);
create index live_actions_household_idx on public.live_actions (household_id, created_at desc);
create index live_actions_actor_idx on public.live_actions (actor);

-- Append-only: rows are never changed. The one exception is the account-deletion cascade, which blanks the actor.
create or replace function public.live_actions_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.actor is null and old.actor is not null
     and (new.trial_id, new.seq, new.household_id, new.client_id, new.client_action_id, new.kind, new.moment_id,
          new.payload, new.occurred_at, new.created_at)
         is not distinct from
         (old.trial_id, old.seq, old.household_id, old.client_id, old.client_action_id, old.kind, old.moment_id,
          old.payload, old.occurred_at, old.created_at) then
    return new;
  end if;
  raise exception 'append_only';
end;
$$;
create trigger live_actions_append_only before update on public.live_actions
  for each row execute function public.live_actions_append_only();

create table public.live_swaps (
  id           uuid primary key default gen_random_uuid(),
  trial_id     uuid not null references public.live_trials (id) on delete cascade,
  household_id uuid not null,
  grp          text not null check (grp in ('morning', 'day', 'evening', 'night')),
  from_user    uuid not null references auth.users (id) on delete cascade,
  to_user      uuid references auth.users (id) on delete cascade,    -- null: anyone in the trial may take it
  status       text not null default 'open' check (status in ('open', 'accepted', 'declined', 'cancelled')),
  created_at   timestamptz not null default now(),
  answered_at  timestamptz,
  answered_by  uuid references auth.users (id) on delete set null
);
create unique index live_swaps_one_open on public.live_swaps (trial_id, grp) where status = 'open';

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  platform    text not null check (platform in ('web', 'apns', 'fcm')),
  endpoint    text not null unique check (char_length(endpoint) between 8 and 1000),  -- web: push service URL; apns/fcm: device token
  p256dh      text check (p256dh is null or char_length(p256dh) between 40 and 200),  -- web only: the browser's public key
  auth        text check (auth is null or char_length(auth) between 8 and 100),       -- web only: the browser's auth secret
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz,
  failures    smallint not null default 0,
  check (platform <> 'web' or (endpoint ~ '^https://' and p256dh is not null and auth is not null))
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table public.push_prefs (
  user_id        uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  live_reminders boolean not null default true,
  quiet_from     smallint check (quiet_from between 0 and 23),   -- null: no quiet hours of your own
  quiet_to       smallint check (quiet_to between 0 and 23),
  tz             text not null default 'Europe/London' check (char_length(tz) <= 64),
  updated_at     timestamptz not null default now(),
  check ((quiet_from is null) = (quiet_to is null))
);

create table public.live_pings (
  trial_id  uuid not null references public.live_trials (id) on delete cascade,
  moment_id text not null,
  user_id   uuid not null references auth.users (id) on delete cascade,
  stage     text not null check (stage in ('duty', 'escalate')),
  sent_at   timestamptz not null default now(),
  primary key (trial_id, moment_id, user_id)
);


-- ---------------------------------------------------------------------------------------------------
-- Row-level security: members read their household's rows; nobody writes directly (functions below do)
-- ---------------------------------------------------------------------------------------------------
alter table public.live_trials        enable row level security;
alter table public.live_moments       enable row level security;
alter table public.live_actions       enable row level security;
alter table public.live_swaps         enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_prefs         enable row level security;
alter table public.live_pings         enable row level security;

create policy "live_trials: members read" on public.live_trials for select to authenticated
  using (public.is_household_member(household_id));
create policy "live_moments: members read" on public.live_moments for select to authenticated
  using (exists (select 1 from public.live_trials t where t.id = trial_id and public.is_household_member(t.household_id)));
create policy "live_actions: members read" on public.live_actions for select to authenticated
  using (public.is_household_member(household_id));
create policy "live_swaps: members read" on public.live_swaps for select to authenticated
  using (public.is_household_member(household_id));
create policy "push_subscriptions: read own" on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "push_subscriptions: delete own" on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));
create policy "push_prefs: read own" on public.push_prefs for select to authenticated
  using (user_id = (select auth.uid()));
-- live_pings: no policy, so nobody reads it through the API.


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------

-- The first word of a display name, at most 20 characters: what other members see.
create or replace function public.live_first_name(display_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(left(split_part(btrim(coalesce(display_name, '')), ' ', 1), 20), '');
$$;

-- A uuid from text, or null when it is not one.
create or replace function public.live_uuid(v text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when v ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v::uuid end;
$$;

-- Is this Realtime channel topic "live:<household id>" one of the caller's households? Used by the channel rules.
create or replace function public.live_topic_ok(topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if topic is null or topic !~ '^live:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return public.is_household_member(substr(topic, 6)::uuid);
end;
$$;

-- One action, as the app sees it. client_id stays on the server.
create or replace function public.live_action_json(a public.live_actions)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('seq', a.seq, 'actor', a.actor, 'kind', a.kind, 'moment_id', a.moment_id,
    'payload', a.payload, 'occurred_at', a.occurred_at, 'created_at', a.created_at, 'client_action_id', a.client_action_id);
$$;

-- Appends one action to the log with the next sequence number. The caller already holds the trial row lock.
create or replace function public.live_append(t public.live_trials, p_kind text, p_moment text, p_payload jsonb,
  p_client_id text, p_client_action_id text, p_occurred_at timestamptz)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  n bigint;
begin
  update public.live_trials lt set seq = lt.seq + 1, updated_at = now() where lt.id = t.id returning lt.seq into n;
  insert into public.live_actions (trial_id, seq, household_id, actor, client_id, client_action_id, kind, moment_id, payload, occurred_at)
    values (t.id, n, t.household_id, auth.uid(), p_client_id, p_client_action_id, p_kind, p_moment, coalesce(p_payload, '{}'::jsonb), p_occurred_at);
  return n;
end;
$$;

create or replace function public.live_check_ids(p_client_id text, p_client_action_id text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_client_id is null or p_client_id !~ '^[A-Za-z0-9_-]{6,40}$'
     or p_client_action_id is null or p_client_action_id !~ '^[A-Za-z0-9_-]{6,60}$' then
    raise exception 'invalid_input';
  end if;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Starting a shared live trial
-- ---------------------------------------------------------------------------------------------------
-- p_config:  { days: 3 | 7, quiet: { from, to }, breed, lid }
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
    'breed', left(coalesce(p_config ->> 'breed', ''), 40), 'lid', left(coalesce(p_config ->> 'lid', ''), 20));

  -- Moments
  if coalesce(jsonb_typeof(p_moments), '') <> 'array' or jsonb_array_length(p_moments) not between 1 and 200 then raise exception 'invalid_input'; end if;
  for m in select * from jsonb_array_elements(p_moments) loop
    if coalesce(jsonb_typeof(m), '') <> 'object' or coalesce(jsonb_typeof(m -> 'at'), '') <> 'number' or coalesce(jsonb_typeof(m -> 'win'), '') <> 'number'
       or coalesce(m ->> 'id', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9]{1,20}$'
       or coalesce(m ->> 'kind', '') not in ('meal', 'toilet', 'train', 'walk', 'night')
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


-- ---------------------------------------------------------------------------------------------------
-- Every change after the start: live_act()
-- ---------------------------------------------------------------------------------------------------
-- p_kind and p_payload:
--   moment        p_moment = the moment id, payload { opt } (the night choice, 0 to 5)
--   cover         payload { grp, to }       the household owner, whoever started the trial, or the current holder
--   swap_request  payload { grp, to }       the current holder asks someone (to = null: anyone) to take a part of the day
--   swap_answer   payload { swap, accept }  the person asked (or anyone, if nobody was named) says yes or no
--   swap_cancel   payload { swap }          the person who asked takes it back
--   end           {}                        the household owner or whoever started it ends it for everyone
-- p_occurred_at: when it happened on the phone (actions queued offline arrive later). Not more than 2 minutes ahead
-- of the server, nor more than 12 hours behind.
-- Returns { status, seq, ... }:
--   applied       it was applied and logged; seq is its place in the log
--   duplicate     this client action id was already applied (sent twice): nothing changed; seq is the original's
--   already_done  someone else answered that moment first: { done_by, done_at, seq } of the one that counted
-- Errors: not_signed_in, not_household_member, trial_not_found, trial_ended, invalid_input, moment_not_found,
-- window_closed, bad_time, not_allowed, swap_open, swap_not_found, too_many_requests.
create or replace function public.live_act(p_trial uuid, p_kind text, p_moment text, p_payload jsonb,
  p_client_id text, p_client_action_id text, p_occurred_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t public.live_trials;
  mo public.live_moments;
  sw public.live_swaps;
  prev public.live_actions;
  v_at timestamptz := coalesce(p_occurred_at, now());
  pay jsonb := coalesce(p_payload, '{}'::jsonb);
  g text;
  target uuid;
  n bigint;
  owner boolean;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform public.live_check_ids(p_client_id, p_client_action_id);
  if coalesce(jsonb_typeof(pay), '') <> 'object' or octet_length(pay::text) > 1000 then raise exception 'invalid_input'; end if;

  -- The trial row lock puts simultaneous actions in a line.
  select * into t from public.live_trials lt where lt.id = p_trial for update;
  if not found then raise exception 'trial_not_found'; end if;
  if not public.is_household_member(t.household_id) then raise exception 'not_household_member'; end if;

  -- Sent twice (for example from the offline queue after a lost answer): the first one stands.
  select * into prev from public.live_actions a where a.trial_id = t.id and a.client_action_id = p_client_action_id;
  if found then return jsonb_build_object('status', 'duplicate', 'seq', prev.seq); end if;

  if t.status <> 'running' then raise exception 'trial_ended'; end if;
  if v_at > now() + interval '2 minutes' or v_at < now() - interval '12 hours' then raise exception 'bad_time'; end if;
  if (select count(*) from public.live_actions a where a.trial_id = t.id and a.actor = uid and a.created_at > now() - interval '1 minute') >= 30
     or t.seq >= 5000 then
    raise exception 'too_many_requests';
  end if;
  if not (uid = any (t.members)) then
    if cardinality(t.members) >= 6 then raise exception 'not_allowed'; end if;
    update public.live_trials lt set members = lt.members || uid where lt.id = t.id returning * into t;
  end if;
  owner := public.is_household_owner(t.household_id) or coalesce(t.started_by = uid, false);

  if p_kind = 'moment' then
    if pay ? 'opt' and (jsonb_typeof(pay -> 'opt') <> 'number' or (pay ->> 'opt')::numeric not in (0, 1, 2, 3, 4, 5)) then
      raise exception 'invalid_input';
    end if;
    select * into mo from public.live_moments m where m.trial_id = t.id and m.moment_id = p_moment for update;
    if not found then raise exception 'moment_not_found'; end if;
    if mo.status = 'done' then
      return jsonb_build_object('status', 'already_done', 'done_by', mo.done_by, 'done_at', mo.done_at, 'seq', mo.action_seq,
        'name', (select public.live_first_name(hm.display_name) from public.household_members hm
                 where hm.household_id = t.household_id and hm.user_id = mo.done_by));
    end if;
    -- Inside the window, with two minutes either side for phone clocks that are slightly out.
    if v_at < mo.at - interval '2 minutes' or v_at > mo.at + make_interval(mins => mo.win_min) + interval '2 minutes' then
      raise exception 'window_closed';
    end if;
    n := public.live_append(t, 'moment', mo.moment_id, jsonb_build_object('opt', coalesce((pay ->> 'opt')::numeric::int, 0)),
      p_client_id, p_client_action_id, v_at);
    update public.live_moments m set status = 'done', done_by = uid, done_at = v_at, action_seq = n
      where m.trial_id = t.id and m.moment_id = mo.moment_id;
    return jsonb_build_object('status', 'applied', 'seq', n);
  end if;

  if p_kind in ('cover', 'swap_request') then
    g := pay ->> 'grp';
    if g is null or g not in ('morning', 'day', 'evening', 'night') then raise exception 'invalid_input'; end if;
    if pay ? 'to' and jsonb_typeof(pay -> 'to') <> 'null' then
      if (pay ->> 'to') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'invalid_input'; end if;
      target := (pay ->> 'to')::uuid;
      if not (target = any (t.members)) then raise exception 'invalid_input'; end if;
    end if;
    if p_kind = 'cover' then
      if target is null then raise exception 'invalid_input'; end if;
      if not owner and (t.cover ->> g) is distinct from uid::text then raise exception 'not_allowed'; end if;
      n := public.live_append(t, 'cover', null, jsonb_build_object('grp', g, 'to', target), p_client_id, p_client_action_id, v_at);
      update public.live_trials lt set cover = lt.cover || jsonb_build_object(g, target) where lt.id = t.id;
      update public.live_swaps s set status = 'cancelled', answered_at = now() where s.trial_id = t.id and s.grp = g and s.status = 'open';
      return jsonb_build_object('status', 'applied', 'seq', n);
    end if;
    -- swap_request
    if (t.cover ->> g) is distinct from uid::text then raise exception 'not_allowed'; end if;
    if target = uid then raise exception 'invalid_input'; end if;
    if exists (select 1 from public.live_swaps s where s.trial_id = t.id and s.grp = g and s.status = 'open') then raise exception 'swap_open'; end if;
    insert into public.live_swaps (trial_id, household_id, grp, from_user, to_user) values (t.id, t.household_id, g, uid, target) returning * into sw;
    n := public.live_append(t, 'swap_request', null, jsonb_build_object('swap', sw.id, 'grp', g, 'to', target), p_client_id, p_client_action_id, v_at);
    return jsonb_build_object('status', 'applied', 'seq', n, 'swap', sw.id);
  end if;

  if p_kind in ('swap_answer', 'swap_cancel') then
    if coalesce(pay ->> 'swap', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'invalid_input'; end if;
    select * into sw from public.live_swaps s where s.id = (pay ->> 'swap')::uuid and s.trial_id = t.id and s.status = 'open' for update;
    if not found then raise exception 'swap_not_found'; end if;
    if p_kind = 'swap_cancel' then
      if sw.from_user <> uid then raise exception 'not_allowed'; end if;
      update public.live_swaps s set status = 'cancelled', answered_at = now(), answered_by = uid where s.id = sw.id;
      n := public.live_append(t, 'swap_cancel', null, jsonb_build_object('swap', sw.id, 'grp', sw.grp), p_client_id, p_client_action_id, v_at);
      return jsonb_build_object('status', 'applied', 'seq', n);
    end if;
    if sw.from_user = uid or (sw.to_user is not null and sw.to_user <> uid) then raise exception 'not_allowed'; end if;
    if coalesce(jsonb_typeof(pay -> 'accept'), '') <> 'boolean' then raise exception 'invalid_input'; end if;
    if (pay ->> 'accept')::boolean and (t.cover ->> sw.grp) is distinct from sw.from_user::text then
      -- The rota changed since the request: it no longer stands.
      update public.live_swaps s set status = 'cancelled', answered_at = now() where s.id = sw.id;
      raise exception 'swap_not_found';
    end if;
    update public.live_swaps s set status = case when (pay ->> 'accept')::boolean then 'accepted' else 'declined' end,
      answered_at = now(), answered_by = uid where s.id = sw.id;
    if (pay ->> 'accept')::boolean then
      update public.live_trials lt set cover = lt.cover || jsonb_build_object(sw.grp, uid) where lt.id = t.id;
    end if;
    n := public.live_append(t, 'swap_answer', null, jsonb_build_object('swap', sw.id, 'grp', sw.grp, 'accept', (pay ->> 'accept')::boolean, 'from', sw.from_user),
      p_client_id, p_client_action_id, v_at);
    return jsonb_build_object('status', 'applied', 'seq', n);
  end if;

  if p_kind = 'end' then
    if not owner then raise exception 'not_allowed'; end if;
    n := public.live_append(t, 'end', null, '{}'::jsonb, p_client_id, p_client_action_id, v_at);
    update public.live_trials lt set status = 'ended', ended_at = now() where lt.id = t.id;
    update public.live_swaps s set status = 'cancelled', answered_at = now() where s.trial_id = t.id and s.status = 'open';
    return jsonb_build_object('status', 'applied', 'seq', n);
  end if;

  raise exception 'invalid_input';
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Loading, catching up and snapshots
-- ---------------------------------------------------------------------------------------------------
-- Everything a phone needs to join the household's running trial in one call: settings, members (first names
-- only), the rota, the latest snapshot, every moment's state, open swap requests and the actions after the snapshot.
-- A member who joined the household after the trial started is added to it here (up to 6).
-- Returns { me, trial: null } when nothing is running.
create or replace function public.live_load(p_household uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t public.live_trials;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_household is null or not public.is_household_member(p_household) then raise exception 'not_household_member'; end if;
  select * into t from public.live_trials lt where lt.household_id = p_household and lt.status = 'running' for update;
  if not found then return jsonb_build_object('me', uid, 'trial', null); end if;
  if not (uid = any (t.members)) and cardinality(t.members) < 6 then
    update public.live_trials lt set members = lt.members || uid where lt.id = t.id returning * into t;
  end if;
  return jsonb_build_object(
    'me', uid,
    'trial', jsonb_build_object('id', t.id, 'household_id', t.household_id, 'status', t.status, 'config', t.config,
      'cover', t.cover, 'seq', t.seq, 'snapshot', t.snapshot, 'snapshot_seq', t.snapshot_seq, 'started_by', t.started_by,
      'starts_at', t.starts_at, 'ends_at', t.ends_at),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', public.live_first_name(hm.display_name),
                  'is_me', u.id = uid, 'owner', hm.role = 'owner') order by u.n), '[]'::jsonb)
                from unnest(t.members) with ordinality as u(id, n)
                left join public.household_members hm on hm.household_id = t.household_id and hm.user_id = u.id),
    'moments', (select coalesce(jsonb_agg(jsonb_build_object('id', m.moment_id, 'status', m.status, 'done_by', m.done_by,
                  'done_at', m.done_at, 'seq', m.action_seq) order by m.at), '[]'::jsonb)
                from public.live_moments m where m.trial_id = t.id),
    'swaps', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'grp', s.grp, 'from', s.from_user, 'to', s.to_user,
                  'created_at', s.created_at) order by s.created_at), '[]'::jsonb)
              from public.live_swaps s where s.trial_id = t.id and s.status = 'open'),
    'actions', (select coalesce(jsonb_agg(public.live_action_json(a) order by a.seq), '[]'::jsonb)
                from (select * from public.live_actions a where a.trial_id = t.id and a.seq > t.snapshot_seq order by a.seq limit 1000) a));
end;
$$;

-- What happened after p_after (catching up after a lost connection, or polling when Realtime is unavailable).
create or replace function public.live_since(p_trial uuid, p_after bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.live_trials;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into t from public.live_trials lt where lt.id = p_trial;
  if not found then raise exception 'trial_not_found'; end if;
  if not public.is_household_member(t.household_id) then raise exception 'not_household_member'; end if;
  return jsonb_build_object('status', t.status, 'seq', t.seq, 'cover', t.cover,
    'swaps', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'grp', s.grp, 'from', s.from_user, 'to', s.to_user,
                'created_at', s.created_at) order by s.created_at), '[]'::jsonb)
              from public.live_swaps s where s.trial_id = t.id and s.status = 'open'),
    'actions', (select coalesce(jsonb_agg(public.live_action_json(a) order by a.seq), '[]'::jsonb)
                from (select * from public.live_actions a where a.trial_id = t.id and a.seq > coalesce(p_after, 0) order by a.seq limit 500) a));
end;
$$;

-- A phone saves the trial as it sees it after applying everything up to p_seq, so the next phone to load starts
-- there instead of replaying the whole log. Older snapshots never replace newer ones. Returns true when stored.
create or replace function public.live_save_snapshot(p_trial uuid, p_seq bigint, p_state jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.live_trials;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' or octet_length(p_state::text) > 300000 then raise exception 'invalid_input'; end if;
  select * into t from public.live_trials lt where lt.id = p_trial for update;
  if not found then raise exception 'trial_not_found'; end if;
  if not public.is_household_member(t.household_id) or not (auth.uid() = any (t.members)) then raise exception 'not_household_member'; end if;
  if t.status <> 'running' or p_seq is null or p_seq <= t.snapshot_seq or p_seq > t.seq then return false; end if;
  update public.live_trials lt set snapshot = p_state, snapshot_seq = p_seq, updated_at = now() where lt.id = t.id;
  return true;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Push subscriptions and reminder choices
-- ---------------------------------------------------------------------------------------------------
-- Saves where to send this device's reminders. An endpoint (or device token) belongs to one person: if someone else
-- signed in on this device before, their copy is removed. At most 10 devices per person (the oldest goes).
create or replace function public.push_subscribe(p_platform text, p_endpoint text, p_p256dh text default null, p_auth text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  sid uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_platform is null or p_platform not in ('web', 'apns', 'fcm') or p_endpoint is null or char_length(p_endpoint) not between 8 and 1000
     or (p_platform = 'web' and (p_endpoint !~ '^https://' or p_p256dh is null or p_auth is null))
     or (p_platform <> 'web' and p_endpoint !~ '^[A-Za-z0-9:_.-]+$') then
    raise exception 'invalid_input';
  end if;
  delete from public.push_subscriptions s where s.endpoint = p_endpoint and s.user_id <> uid;
  insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth)
    values (uid, p_platform, p_endpoint, case when p_platform = 'web' then p_p256dh end, case when p_platform = 'web' then p_auth end)
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, failures = 0
    returning id into sid;
  delete from public.push_subscriptions s where s.user_id = uid and s.id in
    (select x.id from public.push_subscriptions x where x.user_id = uid order by x.created_at desc offset 10);
  return sid;
end;
$$;

create or replace function public.push_unsubscribe(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions s where s.user_id = auth.uid() and s.endpoint = p_endpoint;
$$;

-- Reminder choices: on or off, and the person's own quiet hours (both null for none) in their time zone.
-- During your quiet hours you are only reminded about the parts of the day you are on duty for.
create or replace function public.push_set_prefs(p_live_reminders boolean, p_quiet_from smallint, p_quiet_to smallint, p_tz text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_live_reminders is null or (p_quiet_from is null) <> (p_quiet_to is null)
     or p_quiet_from not between 0 and 23 or p_quiet_to not between 0 and 23
     or p_tz is null or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz) then
    raise exception 'invalid_input';
  end if;
  insert into public.push_prefs (user_id, live_reminders, quiet_from, quiet_to, tz, updated_at)
    values (uid, p_live_reminders, p_quiet_from, p_quiet_to, p_tz, now())
    on conflict (user_id) do update set live_reminders = excluded.live_reminders, quiet_from = excluded.quiet_from,
      quiet_to = excluded.quiet_to, tz = excluded.tz, updated_at = now();
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- For the push Worker (service role only)
-- ---------------------------------------------------------------------------------------------------
-- Every member of every running trial, for every moment whose window is open now and that nobody has answered:
-- whether they are on duty for it, their reminder choices, the hour where they are, whether they were already
-- pinged, and their devices. The Worker decides who to ping (worker/push/src/plan.ts), then claims the pings.
create or replace function public.live_push_due(p_now timestamptz default now())
returns table (trial_id uuid, moment_id text, kind text, grp text, at timestamptz, win_min smallint, user_id uuid,
  first_name text, on_duty boolean, local_hour smallint, reminders boolean, quiet_from smallint, quiet_to smallint,
  pinged text, subs jsonb)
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
                   from public.push_subscriptions s where s.user_id = u.uid and s.failures < 10), '[]'::jsonb)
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

-- Claims pings before sending, so two overlapping cron runs never send the same one twice.
-- p_rows: [{ trial_id, moment_id, user_id, stage }]. Returns the ones this call claimed.
create or replace function public.live_push_claim(p_rows jsonb)
returns table (trial_id uuid, moment_id text, user_id uuid, stage text)
language sql
security definer
set search_path = ''
as $$
  insert into public.live_pings (trial_id, moment_id, user_id, stage)
    select (x ->> 'trial_id')::uuid, x ->> 'moment_id', (x ->> 'user_id')::uuid, x ->> 'stage'
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x
    where exists (select 1 from public.live_moments m where m.trial_id = (x ->> 'trial_id')::uuid and m.moment_id = x ->> 'moment_id' and m.status = 'due')
  on conflict do nothing
  returning live_pings.trial_id, live_pings.moment_id, live_pings.user_id, live_pings.stage;
$$;

-- After sending: which devices worked, which failed, and which the push service says are gone for good.
create or replace function public.push_report(p_ok uuid[], p_failed uuid[], p_gone uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.push_subscriptions s set last_ok_at = now(), failures = 0 where s.id = any (coalesce(p_ok, '{}'));
  update public.push_subscriptions s set failures = least(s.failures + 1, 100) where s.id = any (coalesce(p_failed, '{}'));
  delete from public.push_subscriptions s where s.id = any (coalesce(p_gone, '{}'));
end;
$$;

-- Retention (see docs/live-households.md): a trial's log, moments, swaps, pings and snapshot 30 days after it ends;
-- devices that keep failing, or that nothing has reached for 6 months.
create or replace function public.purge_old_live_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.live_trials t set status = 'ended', ended_at = coalesce(t.ended_at, t.ends_at)
    where t.status = 'running' and t.ends_at < now() - interval '1 day';
  delete from public.live_trials t where t.status = 'ended' and coalesce(t.ended_at, t.ends_at) < now() - interval '30 days';
  delete from public.push_subscriptions s where s.failures >= 10
    or (coalesce(s.last_ok_at, s.created_at) < now() - interval '6 months');
end;
$$;

-- Subject access: what these tables hold about one account (for the admin console's export, like email_export_for).
create or replace function public.live_export_for(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'live_actions', (select coalesce(jsonb_agg(jsonb_build_object('trial', a.trial_id, 'kind', a.kind, 'moment', a.moment_id,
                       'payload', a.payload, 'occurred_at', a.occurred_at, 'created_at', a.created_at) order by a.created_at), '[]'::jsonb)
                     from public.live_actions a where a.actor = p_user),
    'push_prefs', (select to_jsonb(p) - 'user_id' from public.push_prefs p where p.user_id = p_user),
    'push_devices', (select coalesce(jsonb_agg(jsonb_build_object('platform', s.platform, 'created_at', s.created_at,
                       'last_ok_at', s.last_ok_at)), '[]'::jsonb) from public.push_subscriptions s where s.user_id = p_user));
$$;


-- ---------------------------------------------------------------------------------------------------
-- Realtime (only where Supabase Realtime exists)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.live_enable_realtime()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  done text := '';
begin
  if exists (select 1 from pg_catalog.pg_publication p where p.pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_catalog.pg_publication_tables p where p.pubname = 'supabase_realtime'
                   and p.schemaname = 'public' and p.tablename = 'live_actions') then
      execute 'alter publication supabase_realtime add table public.live_actions';
    end if;
    done := done || 'publication ';
  end if;
  if to_regclass('realtime.messages') is not null and to_regproc('realtime.topic') is not null then
    execute 'drop policy if exists "live: members receive" on realtime.messages';
    execute 'drop policy if exists "live: members send" on realtime.messages';
    execute $p$create policy "live: members receive" on realtime.messages for select to authenticated
      using (realtime.messages.extension in ('broadcast', 'presence') and public.live_topic_ok(realtime.topic()))$p$;
    execute $p$create policy "live: members send" on realtime.messages for insert to authenticated
      with check (realtime.messages.extension in ('broadcast', 'presence') and public.live_topic_ok(realtime.topic()))$p$;
    done := done || 'channel';
  end if;
  return nullif(btrim(done), '');
end;
$$;
do $$ begin perform public.live_enable_realtime(); end $$;


-- ---------------------------------------------------------------------------------------------------
-- Table and function permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.live_trials, public.live_moments, public.live_actions, public.live_swaps, public.push_subscriptions,
              public.push_prefs, public.live_pings
  from anon, authenticated;
grant select on public.live_trials, public.live_moments, public.live_actions, public.live_swaps to authenticated;
grant select, delete on public.push_subscriptions to authenticated;
grant select on public.push_prefs to authenticated;

revoke execute on function public.live_first_name(text), public.live_uuid(text), public.live_topic_ok(text), public.live_action_json(public.live_actions),
  public.live_append(public.live_trials, text, text, jsonb, text, text, timestamptz), public.live_check_ids(text, text),
  public.live_actions_append_only(),
  public.live_start(uuid, jsonb, jsonb, jsonb, text, text), public.live_act(uuid, text, text, jsonb, text, text, timestamptz),
  public.live_load(uuid), public.live_since(uuid, bigint), public.live_save_snapshot(uuid, bigint, jsonb),
  public.push_subscribe(text, text, text, text), public.push_unsubscribe(text), public.push_set_prefs(boolean, smallint, smallint, text),
  public.live_push_due(timestamptz), public.live_push_claim(jsonb), public.push_report(uuid[], uuid[], uuid[]),
  public.purge_old_live_data(), public.live_export_for(uuid), public.live_enable_realtime()
  from public, anon, authenticated;

grant execute on function public.live_topic_ok(text)                                            to authenticated;  -- channel rules
grant execute on function public.live_start(uuid, jsonb, jsonb, jsonb, text, text)               to authenticated;
grant execute on function public.live_act(uuid, text, text, jsonb, text, text, timestamptz)      to authenticated;
grant execute on function public.live_load(uuid)                                                 to authenticated;
grant execute on function public.live_since(uuid, bigint)                                        to authenticated;
grant execute on function public.live_save_snapshot(uuid, bigint, jsonb)                         to authenticated;
grant execute on function public.push_subscribe(text, text, text, text)                          to authenticated;
grant execute on function public.push_unsubscribe(text)                                          to authenticated;
grant execute on function public.push_set_prefs(boolean, smallint, smallint, text)               to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.live_push_due(timestamptz), public.live_push_claim(jsonb),
      public.push_report(uuid[], uuid[], uuid[]), public.purge_old_live_data(), public.live_export_for(uuid)
      to service_role;
    -- Supabase grants the service role every table already; this keeps a plain PostgreSQL the same.
    grant select on public.live_trials, public.live_moments, public.live_actions, public.live_swaps, public.live_pings,
      public.push_prefs to service_role;
    grant select, delete on public.push_subscriptions to service_role;
  end if;
end $$;

-- Optional nightly clean-up, left commented out like the others (needs pg_cron; see supabase/README.md):
-- select cron.schedule('trialrun-live-retention', '41 3 * * *', $$ select public.purge_old_live_data(); $$);
