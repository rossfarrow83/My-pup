-- Trial Run: offline-first households (the offlineHouseholds flag, with liveHouseholds). Runs after 0011 and 0022.
-- See docs/offline-households.md.
--
-- Each phone keeps working offline in a shared live trial and replays its queue when it is back. live_replay() takes
-- one queued action, as live_act() (0011) does, and settles conflicts by rules that do not depend on the order phones
-- reconnect in (the same rules as www/js/app/features/offline/merge.js, which has the property tests):
--   * Time: the phone sends its clock with the action (p_sent_at); the action's time is moved onto the server's clock
--     (a phone more than 5 seconds out is corrected by the difference) and kept to the millisecond. Ties are broken
--     by the client action id.
--   * Moments: every answer is recorded. The earliest counts, once. A later answer is logged as 'moment_also' and
--     changes nothing; an earlier one arriving late is logged as 'moment' and takes the moment over (live_moments is
--     updated; phones apply the row as they already do: the credit moves to its person).
--   * The rota: every change is recorded. Changes are replayed in time order from the rota the trial started with; a
--     change stands if its person was allowed at that point (the household owner, whoever started the trial, or the
--     person holding that part just before it); the last that stands decides. A change that stands and moves the rota
--     is logged as 'cover' with `to` = who holds the part now (so phones that apply rows in order end right) and
--     `asked` = who the change named; one that does not is logged as 'cover_superseded', and the phone is told who
--     holds the part, who decided it and when.
--   * Idempotent: an action id already in the log answers 'duplicate' with that row's kind (and the part's holder),
--     changing nothing, so a queue sent twice after a lost answer is safe.
--   * Swap requests, answers, cancels and ending the trial go through live_act() unchanged (with the corrected time).
-- Phones without the flag keep using live_act(); they skip the two new kinds of row.
-- Nothing new is stored about people: the two new kinds of row are actions they took, like the others, and go with
-- the trial (0011's retention, export and deletion cover them).
-- Safe to run again.

-- ---------------------------------------------------------------------------------------------------
-- The two new kinds of log row, and where the rota started
-- ---------------------------------------------------------------------------------------------------
alter table public.live_actions drop constraint if exists live_actions_kind_check;
alter table public.live_actions add constraint live_actions_kind_check
  check (kind in ('start', 'moment', 'cover', 'swap_request', 'swap_answer', 'swap_cancel', 'end', 'moment_also', 'cover_superseded'));

-- cover_start: the rota as the trial started (or as it stood when this migration ran, for a trial already running);
-- fold_from_seq: rows up to this seq are already in cover_start.
alter table public.live_trials add column if not exists cover_start jsonb check (cover_start is null or octet_length(cover_start::text) <= 1000);
alter table public.live_trials add column if not exists fold_from_seq bigint not null default 0;
update public.live_trials set cover_start = cover, fold_from_seq = seq where cover_start is null;

create or replace function public.live_trials_cover_start()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.cover_start := coalesce(new.cover_start, new.cover);
  return new;
end;
$$;
drop trigger if exists live_trials_cover_start on public.live_trials;
create trigger live_trials_cover_start before insert on public.live_trials
  for each row execute function public.live_trials_cover_start();


-- ---------------------------------------------------------------------------------------------------
-- The rota, replayed (merge.js foldCover)
-- ---------------------------------------------------------------------------------------------------
-- The household owner or whoever started the trial (as live_act's `owner`, for any member, not only the caller).
create or replace function public.live_is_owner(t public.live_trials, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and (p_user = t.started_by or exists (select 1 from public.household_members m
    where m.household_id = t.household_id and m.user_id = p_user and m.role = 'owner'));
$$;

-- Who holds part p_grp after every recorded change to it (and p_extra, a change not yet logged: { actor, target, at,
-- cid }). Returns { holder, stands (of p_extra), by, at (the change that decided it) }.
create or replace function public.live_cover_fold(t public.live_trials, p_grp text, p_extra jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  holder uuid := public.live_uuid(coalesce(t.cover_start, t.cover) ->> p_grp);
  r record;
  ok boolean;
  inc boolean;
  win_by uuid;
  win_at timestamptz;
begin
  for r in
    select x.kind, x.actor, x.target, x.at, x.cid from (
      select a.kind, a.actor, public.live_uuid(coalesce(a.payload ->> 'asked', a.payload ->> 'to')) as target,
             a.occurred_at as at, a.client_action_id as cid
        from public.live_actions a
       where a.trial_id = t.id and a.seq > t.fold_from_seq and a.payload ->> 'grp' = p_grp
         and (a.kind in ('cover', 'cover_superseded') or (a.kind = 'swap_answer' and a.payload ->> 'accept' = 'true'))
      union all
      select 'incoming', public.live_uuid(p_extra ->> 'actor'), public.live_uuid(p_extra ->> 'target'),
             (p_extra ->> 'at')::timestamptz, p_extra ->> 'cid'
       where p_extra is not null
    ) x
    order by x.at, x.cid collate "C"
  loop
    if r.kind = 'swap_answer' then
      holder := r.actor; win_by := r.actor; win_at := r.at;
      continue;
    end if;
    ok := r.target is not null and (public.live_is_owner(t, r.actor) or holder is not distinct from r.actor);
    if ok then holder := r.target; win_by := r.actor; win_at := r.at; end if;
    if r.kind = 'incoming' then inc := ok; end if;
  end loop;
  return jsonb_build_object('holder', holder, 'stands', inc, 'by', win_by, 'at', win_at);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- live_replay(): one action from a phone's queue
-- ---------------------------------------------------------------------------------------------------
-- As live_act() (0011), plus p_sent_at: the phone's clock when it sent this. p_occurred_at is required.
-- Returns { status, seq, ... }:
--   applied       logged and applied; for a moment answered earlier than the one that counted: took_over_from
--   already_done  someone else answered that moment first: { done_by, done_at, name, seq } of the one that counts,
--                 and recorded (the seq of this answer's 'moment_also' row)
--   superseded    a rota change that does not stand: { holder, by, at, name } and seq of its 'cover_superseded' row
--   duplicate     this client action id is already in the log: { seq, kind, holder (rota rows) }
-- Errors: as live_act().
create or replace function public.live_replay(p_trial uuid, p_kind text, p_moment text, p_payload jsonb,
  p_client_id text, p_client_action_id text, p_occurred_at timestamptz, p_sent_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t public.live_trials;
  mo public.live_moments;
  prev public.live_actions;
  cur public.live_actions;
  pay jsonb := coalesce(p_payload, '{}'::jsonb);
  skew interval;
  v_at timestamptz;
  g text;
  target uuid;
  f jsonb;
  fin uuid;
  n bigint;
  r bigint;
  opt int;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform public.live_check_ids(p_client_id, p_client_action_id);
  if p_occurred_at is null or p_sent_at is null then raise exception 'invalid_input'; end if;
  if coalesce(jsonb_typeof(pay), '') <> 'object' or octet_length(pay::text) > 1000 then raise exception 'invalid_input'; end if;

  -- The trial row lock puts simultaneous actions in a line (as live_act).
  select * into t from public.live_trials lt where lt.id = p_trial for update;
  if not found then raise exception 'trial_not_found'; end if;
  if not public.is_household_member(t.household_id) then raise exception 'not_household_member'; end if;

  -- Sent twice: the first one stands, and the phone is told what became of it.
  select * into prev from public.live_actions a where a.trial_id = t.id and a.client_action_id = p_client_action_id;
  if found then
    return jsonb_build_object('status', 'duplicate', 'seq', prev.seq, 'kind', prev.kind,
      'holder', case when prev.kind in ('cover', 'cover_superseded') then t.cover ->> (prev.payload ->> 'grp') end);
  end if;

  -- The phone's time, on the server's clock.
  skew := now() - p_sent_at;
  v_at := p_occurred_at + case when abs(extract(epoch from skew)) > 5 then skew else interval '0' end;
  v_at := date_trunc('milliseconds', least(v_at, now()));

  if p_kind not in ('moment', 'cover') then
    return public.live_act(p_trial, p_kind, p_moment, pay, p_client_id, p_client_action_id, v_at);
  end if;

  -- The same checks as live_act().
  if t.status <> 'running' then raise exception 'trial_ended'; end if;
  if v_at < now() - interval '12 hours' then raise exception 'bad_time'; end if;
  if (select count(*) from public.live_actions a where a.trial_id = t.id and a.actor = uid and a.created_at > now() - interval '1 minute') >= 30
     or t.seq >= 5000 then
    raise exception 'too_many_requests';
  end if;
  if not (uid = any (t.members)) then
    if cardinality(t.members) >= 6 then raise exception 'not_allowed'; end if;
    update public.live_trials lt set members = lt.members || uid where lt.id = t.id returning * into t;
  end if;

  if p_kind = 'moment' then
    if pay ? 'opt' and (jsonb_typeof(pay -> 'opt') <> 'number' or (pay ->> 'opt')::numeric not in (0, 1, 2, 3, 4, 5)) then
      raise exception 'invalid_input';
    end if;
    opt := coalesce((pay ->> 'opt')::numeric::int, 0);
    select * into mo from public.live_moments m where m.trial_id = t.id and m.moment_id = p_moment for update;
    if not found then raise exception 'moment_not_found'; end if;
    if v_at < mo.at - interval '2 minutes' or v_at > mo.at + make_interval(mins => mo.win_min) + interval '2 minutes' then
      raise exception 'window_closed';
    end if;
    if mo.status = 'done' then
      select * into cur from public.live_actions a where a.trial_id = t.id and a.seq = mo.action_seq;
    end if;
    -- Not done yet, or this answer is earlier than the one that counted: this one counts.
    if mo.status <> 'done' or (cur.occurred_at, cur.client_action_id collate "C") > (v_at, p_client_action_id collate "C") then
      n := public.live_append(t, 'moment', mo.moment_id, jsonb_build_object('opt', opt), p_client_id, p_client_action_id, v_at);
      update public.live_moments m set status = 'done', done_by = uid, done_at = v_at, action_seq = n
        where m.trial_id = t.id and m.moment_id = mo.moment_id;
      return jsonb_build_object('status', 'applied', 'seq', n,
        'took_over_from', case when mo.status = 'done' then mo.done_by end);
    end if;
    -- Someone else was first: recorded, and counted once, for them.
    r := public.live_append(t, 'moment_also', mo.moment_id, jsonb_build_object('opt', opt, 'counted', mo.done_by),
      p_client_id, p_client_action_id, v_at);
    return jsonb_build_object('status', 'already_done', 'done_by', mo.done_by, 'done_at', mo.done_at, 'seq', mo.action_seq, 'recorded', r,
      'name', (select public.live_first_name(hm.display_name) from public.household_members hm
               where hm.household_id = t.household_id and hm.user_id = mo.done_by));
  end if;

  -- p_kind = 'cover'
  g := pay ->> 'grp';
  if g is null or g not in ('morning', 'day', 'evening', 'night') then raise exception 'invalid_input'; end if;
  if coalesce(pay ->> 'to', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'invalid_input'; end if;
  target := (pay ->> 'to')::uuid;
  if not (target = any (t.members)) then raise exception 'invalid_input'; end if;
  f := public.live_cover_fold(t, g, jsonb_build_object('actor', uid, 'target', target, 'at', v_at, 'cid', p_client_action_id));
  fin := public.live_uuid(f ->> 'holder');
  if coalesce((f ->> 'stands')::boolean, false) and (fin is distinct from public.live_uuid(t.cover ->> g) or fin = target) then
    n := public.live_append(t, 'cover', null, jsonb_build_object('grp', g, 'to', fin, 'asked', target), p_client_id, p_client_action_id, v_at);
    if fin is distinct from public.live_uuid(t.cover ->> g) then
      update public.live_trials lt set cover = lt.cover || jsonb_build_object(g, fin) where lt.id = t.id;
      update public.live_swaps s set status = 'cancelled', answered_at = now() where s.trial_id = t.id and s.grp = g and s.status = 'open';
    end if;
    return jsonb_build_object('status', 'applied', 'seq', n, 'holder', fin);
  end if;
  n := public.live_append(t, 'cover_superseded', null, jsonb_build_object('grp', g, 'asked', target, 'holder', fin), p_client_id, p_client_action_id, v_at);
  return jsonb_build_object('status', 'superseded', 'seq', n, 'holder', fin, 'by', f -> 'by', 'at', f -> 'at',
    'name', (select public.live_first_name(hm.display_name) from public.household_members hm
             where hm.household_id = t.household_id and hm.user_id = public.live_uuid(f ->> 'by')));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions: only live_replay is callable, by signed-in people (its own checks do the rest)
-- ---------------------------------------------------------------------------------------------------
revoke execute on function public.live_trials_cover_start(), public.live_is_owner(public.live_trials, uuid),
  public.live_cover_fold(public.live_trials, text, jsonb),
  public.live_replay(uuid, text, text, jsonb, text, text, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.live_replay(uuid, text, text, jsonb, text, text, timestamptz, timestamptz) to authenticated;
