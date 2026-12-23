-- Trial Run: the launch queue kept in order in a table, the public count kept beside it, and the usage statistics'
-- hourly counter spread over several rows. Run after 0001 to 0050. Found by the database load test (docs/loadtest.md,
-- "what is still expected to be the bottleneck"). Every answer stays exactly the same; no new flag, nothing in www/.
-- Checked by supabase/tests/launch_queue_check.sql, and on launch-scale made-up data by `npm run loadtest`, which
-- compares the answers before and after this migration in one transaction.
--
--   1. The queue (0042's launch_queue(), read by 0049's launch_status() and 0050's Launch tab) was worked out from
--      every sign-up on every call: 176 ms of CPU at 42,600 confirmed people. Now launch_queue_places keeps, for each
--      confirmed address, its queue entry (the first confirmed sign-up, as 0042 picks it), its join time and its count
--      of confirmed friends, brought up to date at the end of every statement that changes what the queue depends on
--      (a sign-up added confirmed, confirmed, deleted or changed; a confirmed sign-up's queue row or invite changed).
--      Only the addresses a change touches are worked out again (a few index lookups), so writes stay cheap wherever
--      in the queue the change is. A place is then counted at read time: the people who joined earlier (the sum of
--      launch_queue_hours, entries per hour of joining, plus a count within the hour on the join-order index), plus
--      those within the largest possible jump (referral_bonus x referral_cap places, 50 with the default rule) whose
--      referrals moved them past. launch_status() reads one entry, about 1,500 hourly counts and at most that many
--      neighbours instead of the whole queue (and finds the key with its index: 0049's "limit 1" made the planner
--      read the queue rows one by one). Places are not stored, so a bonus or cap change needs no work.
--   2. launch_public_count() read every confirmed sign-up per page view (29 ms). The count is kept in
--      launch_queue_totals by the same step; a page view reads one row.
--   3. analytics_ingest() (0014) added each batch to ONE counter row per hour, so batches arriving together waited
--      for each other (about 50 ms each under load). The counter is now up to 16 rows per hour (shards); a batch
--      takes a free one, and the hour's total is their sum. Far from the cap (20,000 events an hour) nothing waits;
--      within 750 of it (15 other batches of at most 50 events could be in flight, unseen) a batch waits for every
--      batch in flight (taking the shards' locks in one order, holding none before, so no deadlock) and counts
--      exactly, as before. So the cap refuses exactly the batches it refused before.
--   (Insights over a year, the fourth point there, is left as it is: its heavy counts are distinct installs and
--   per-install modes, which do not add up across days, so a daily rollup would not serve them; docs/loadtest.md.)
--
-- Privacy: launch_queue_places holds a waitlist row's id, its join time, its count of confirmed friends and two
-- flags, nothing else (no address, code or key); it goes with the sign-up (on delete cascade), like waitlist_queue
-- (0042), and is in the retention inventory as such. launch_queue_totals, launch_queue_hours and the hourly counter
-- hold counts only. Nobody reads or writes the three new tables through the API (row-level security on, no policies,
-- no grants; the service role may read them, as other tables).


-- ---------------------------------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------------------------------
-- At most two rows per confirmed address, usually one:
--   in_queue  the address's queue entry: its first confirmed sign-up that has a queue row (earliest join time, then
--             id, as 0042's queue picks it), with its join time and how many friends' confirmed sign-ups count for it;
--   counted   the address's first confirmed sign-up, counted once by the public counter.
-- Every sign-up gets a queue row (0042), so the two are the same row unless a queue row was deleted on its own.
create table public.launch_queue_places (
  waitlist_id uuid primary key references public.waitlist (id) on delete cascade,
  joined_at   timestamptz not null,
  referrals   integer not null default 0 check (referrals >= 0),
  in_queue    boolean not null,
  counted     boolean not null,
  check (in_queue or counted)
);
-- The queue in join order, with each entry's referrals: a place is counted from this index alone.
create index launch_queue_places_order_idx on public.launch_queue_places (joined_at, waitlist_id) include (referrals) where in_queue;

-- One row: how many addresses are in the queue, and how many confirmed addresses the public counter counts.
create table public.launch_queue_totals (
  id          boolean primary key default true check (id),
  queued      integer not null default 0 check (queued >= 0),
  confirmed   integer not null default 0 check (confirmed >= 0),
  updated_at  timestamptz not null default now()
);
insert into public.launch_queue_totals (id) values (true) on conflict do nothing;

-- How many queue entries joined in each hour (UTC hours since 1970), so an entry's rank in join order is the sum of
-- the hours before its own plus a count within its hour: about 1,500 small rows for two months of sign-ups, instead of
-- counting every entry.
create table public.launch_queue_hours (
  hour bigint primary key,
  n    integer not null
);
create or replace function public.launch_queue_hour(ts timestamptz)
returns bigint
language sql
immutable
set search_path = ''
as $$ select floor(extract(epoch from ts) / 3600)::bigint $$;

alter table public.launch_queue_places enable row level security;
alter table public.launch_queue_totals enable row level security;
alter table public.launch_queue_hours enable row level security;
-- No policies: only the functions below read and write them.

comment on table public.launch_queue_places is 'The launch queue (0042) in join order with referral counts, kept up to date by triggers (0051). Rebuild with launch_queue_rebuild(); check with launch_queue_verify().';
comment on table public.launch_queue_totals is 'Counts for launch_status() and launch_public_count() (0051).';
comment on table public.launch_queue_hours is 'Queue entries per hour of joining, for counting places (0051).';


-- ---------------------------------------------------------------------------------------------------
-- 2. The queue worked out from scratch (0042's launch_queue(), word for word but for its name)
-- ---------------------------------------------------------------------------------------------------
-- Used to fill and rebuild the table, and to check it (launch_queue_verify()). Not callable through the API.
create or replace function public.launch_queue_full()
returns table (waitlist_id uuid, email_key text, code text, joined_at timestamptz, referrals integer, place integer)
language sql
stable
set search_path = ''
set jit = off
as $$
  with s as (select l.referral_bonus as b, l.referral_cap as c from public.launch_settings l where l.id),
  firsts as (
    select distinct on (lower(w.email)) w.id, lower(w.email) as e, w.created_at, q.code, q.referred_by
    from public.waitlist w join public.waitlist_queue q on q.waitlist_id = w.id
    where w.confirmed_at is not null
    order by lower(w.email), w.created_at, w.id),
  ranked as (select f.*, row_number() over (order by f.created_at, f.id) as rn from firsts f),
  refs as (
    select lower(rw.email) as e, count(*)::integer as n
    from firsts f join public.waitlist rw on rw.id = f.referred_by
    where lower(rw.email) <> f.e
    group by lower(rw.email))
  select r.id, r.e, r.code, r.created_at, coalesce(x.n, 0),
         (row_number() over (order by r.rn - coalesce(s.b, 0) * least(coalesce(x.n, 0), coalesce(s.c, 0)), r.rn))::integer
  from ranked r left join s on true left join refs x on x.e = r.e
$$;


-- ---------------------------------------------------------------------------------------------------
-- 3. Keeping the table up to date
-- ---------------------------------------------------------------------------------------------------
-- Row triggers note the addresses (lower-case) a change can affect, in a setting that lasts until the end of the
-- transaction (and is undone with it, or with a rolled-back savepoint): trialrun.lq_emails, a text[] or 'all'. At
-- the end of the statement, launch_queue_sync() works those addresses out again. While a statement on waitlist is
-- still running (trialrun.lq_hold > 0) the statements it sets off (the queue row made for a new sign-up, the rows
-- deleted or cleared with a deleted sign-up) leave the work to it, so it is done once, after everything changed.
--
-- An address is noted when, in this statement:
--   - a sign-up of that address was added confirmed, or its address, join time or confirmation changed (old and new
--     address), or a confirmed one was deleted (with the address its invite came from, while its queue row is there);
--   - a sign-up that some queue row names as its inviter was deleted, or its address changed (that inviter's count);
--   - a confirmed sign-up's queue row was added, deleted, or its invite (referred_by), code or sign-up changed (the
--     sign-up's address, and the addresses of the inviters before and after).
-- launch_queue_sync() adds the inviters of those addresses' queue entries before and after (an address's entry can
-- change without its own row changing, when an earlier sign-up of the same address is confirmed).
create or replace function public.launch_queue_note(p_emails text[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  cur text := coalesce(current_setting('trialrun.lq_emails', true), '');
  arr text[];
  e text;
begin
  if cur = 'all' then return; end if;
  begin
    arr := case when cur = '' then '{}'::text[] else cur::text[] end;
  exception when others then
    perform set_config('trialrun.lq_emails', 'all', true);
    return;
  end;
  foreach e in array coalesce(p_emails, '{}'::text[]) loop
    continue when e is null;
    e := lower(e);
    continue when e = any (arr);
    if cardinality(arr) >= 500 then   -- a big change: rebuild the whole table once instead
      perform set_config('trialrun.lq_emails', 'all', true);
      return;
    end if;
    arr := arr || e;
  end loop;
  perform set_config('trialrun.lq_emails', arr::text, true);
end;
$$;

-- waitlist rows. INSERT and UPDATE: after the row. DELETE: before it, while its queue row (and invite) is still there;
-- the row's own entry is taken out here (and out of the counts), before the delete would remove it (on delete cascade).
create or replace function public.launch_queue_waitlist_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.launch_queue_places%rowtype;
begin
  if tg_op = 'INSERT' then
    perform public.launch_queue_note(array[new.email]);
    return null;
  elsif tg_op = 'UPDATE' then
    perform public.launch_queue_note(array[old.email, new.email]);
    return null;
  end if;
  if old.confirmed_at is not null then
    perform public.launch_queue_note(array[old.email] || array(
      select rw.email from public.waitlist_queue q join public.waitlist rw on rw.id = q.referred_by where q.waitlist_id = old.id));
    select * into p from public.launch_queue_places x where x.waitlist_id = old.id;
    if found then
      perform 1 from public.launch_queue_totals t where t.id for update;   -- see launch_queue_sync()
      update public.launch_queue_totals t set queued = t.queued - p.in_queue::integer, confirmed = t.confirmed - p.counted::integer,
        updated_at = now() where t.id;
      if p.in_queue then
        update public.launch_queue_hours h set n = h.n - 1 where h.hour = public.launch_queue_hour(p.joined_at) and h.n > 1;
        if not found then delete from public.launch_queue_hours h where h.hour = public.launch_queue_hour(p.joined_at); end if;
      end if;
      delete from public.launch_queue_places x where x.waitlist_id = old.id;
    end if;
  elsif exists (select 1 from public.waitlist_queue q where q.referred_by = old.id) then
    perform public.launch_queue_note(array[old.email]);
  end if;
  return old;
end;
$$;

-- waitlist_queue rows: only those of a confirmed sign-up can be in the queue. A queue row deleted (or its invite
-- cleared) because its sign-up (or the inviter's) was deleted is left to the waitlist trigger above.
create or replace function public.launch_queue_queue_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ids uuid[];
  refs uuid[];
begin
  if tg_op = 'INSERT' then
    ids := array[new.waitlist_id]; refs := array[new.referred_by];
  elsif tg_op = 'UPDATE' then
    ids := array[old.waitlist_id, new.waitlist_id]; refs := array[old.referred_by, new.referred_by];
  else
    ids := array[old.waitlist_id]; refs := array[old.referred_by];
  end if;
  if exists (select 1 from public.waitlist w where w.id = any (ids) and w.confirmed_at is not null) then
    perform public.launch_queue_note(
      array(select w.email from public.waitlist w where w.id = any (ids) and w.confirmed_at is not null)
      || array(select rw.email from public.waitlist rw where rw.id = any (refs)));
  end if;
  return null;
end;
$$;

-- Statement level: the hold around a statement on waitlist, and the work at the end.
create or replace function public.launch_queue_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('trialrun.lq_hold', (coalesce(nullif(current_setting('trialrun.lq_hold', true), ''), '0')::integer + 1)::text, true);
  return null;
end;
$$;

create or replace function public.launch_queue_statement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hold integer := coalesce(nullif(current_setting('trialrun.lq_hold', true), ''), '0')::integer;
begin
  if tg_op = 'TRUNCATE' then
    perform set_config('trialrun.lq_emails', 'all', true);
  elsif tg_table_name = 'waitlist' then
    hold := greatest(hold - 1, 0);
    perform set_config('trialrun.lq_hold', hold::text, true);
  end if;
  if hold = 0 then perform public.launch_queue_sync(); end if;
  return null;
end;
$$;

-- The work. It first waits for any other transaction doing the same (the totals row stays locked until commit), so
-- two confirmations at once are applied one after the other, the second on top of the first's result: in READ
-- COMMITTED (PostgREST's default) each statement below sees what the other committed. In REPEATABLE READ or
-- SERIALIZABLE the lock fails with a serialization error instead if another one committed meanwhile, and the caller
-- retries, as for any write-write conflict. Generic plans (plan_cache_mode): its statements are the same every time
-- but for the list of addresses, and planning them afresh for each list took 2 of a confirmation's 3.4 ms.
create or replace function public.launch_queue_sync()
returns void
language plpgsql
volatile
security definer
set search_path = ''
set jit = off
set plan_cache_mode = force_generic_plan
as $$
declare
  pend text := coalesce(current_setting('trialrun.lq_emails', true), '');
  d text[];
  dq bigint;
  dc bigint;
begin
  if pend = '' then return; end if;
  perform set_config('trialrun.lq_emails', '', true);
  perform 1 from public.launch_queue_totals t where t.id for update;
  if pend <> 'all' then
    begin
      d := pend::text[];
    exception when others then
      pend := 'all';
    end;
  end if;

  if pend = 'all' then
    -- Everything from scratch: the entries of 0042's queue, and each confirmed address's first sign-up.
    with f as (select x.waitlist_id, x.joined_at, x.referrals from public.launch_queue_full() x),
    c as (select distinct on (lower(w.email)) w.id, w.created_at from public.waitlist w where w.confirmed_at is not null
          order by lower(w.email), w.created_at, w.id),
    want as materialized (
      select coalesce(f.waitlist_id, c.id) as id, coalesce(f.joined_at, c.created_at) as joined_at, coalesce(f.referrals, 0) as referrals,
             f.waitlist_id is not null as in_queue, c.id is not null as counted
      from f full join c on c.id = f.waitlist_id),
    del as (delete from public.launch_queue_places p where not exists (select 1 from want where want.id = p.waitlist_id) returning 1),
    up as (insert into public.launch_queue_places as p (waitlist_id, joined_at, referrals, in_queue, counted)
             select want.id, want.joined_at, want.referrals, want.in_queue, want.counted from want
           on conflict (waitlist_id) do update set joined_at = excluded.joined_at, referrals = excluded.referrals,
             in_queue = excluded.in_queue, counted = excluded.counted
             where (p.joined_at, p.referrals, p.in_queue, p.counted) is distinct from (excluded.joined_at, excluded.referrals, excluded.in_queue, excluded.counted)
           returning 1)
    update public.launch_queue_totals t set
      queued = (select count(*) from want where want.in_queue), confirmed = (select count(*) from want where want.counted),
      updated_at = now()
    where t.id;   -- (del and up run to completion whether or not this reads them)
    delete from public.launch_queue_hours;
    insert into public.launch_queue_hours (hour, n)
      select public.launch_queue_hour(p.joined_at), count(*) from public.launch_queue_places p where p.in_queue group by 1;
    return;
  end if;
  d := array(select distinct lower(x) from unnest(d) x where x is not null);
  if cardinality(d) = 0 then return; end if;

  -- The inviters of these addresses' queue entries as they are now (before the entries change).
  d := d || array(select lower(rw.email) from public.launch_queue_places p join public.waitlist w on w.id = p.waitlist_id
                  join public.waitlist_queue q on q.waitlist_id = p.waitlist_id join public.waitlist rw on rw.id = q.referred_by
                  where p.in_queue and lower(w.email) = any (d));
  -- Each address's rows: its queue entry (first confirmed sign-up with a queue row) and its first confirmed sign-up.
  with want as materialized (
    select x.id, x.created_at, bool_or(x.q) as in_queue, bool_or(not x.q) as counted
    from ((select distinct on (lower(w.email)) w.id, w.created_at, true as q
           from public.waitlist w join public.waitlist_queue q on q.waitlist_id = w.id
           where w.confirmed_at is not null and lower(w.email) = any (d)
           order by lower(w.email), w.created_at, w.id)
          union all
          (select distinct on (lower(w.email)) w.id, w.created_at, false
           from public.waitlist w
           where w.confirmed_at is not null and lower(w.email) = any (d)
           order by lower(w.email), w.created_at, w.id)) x
    group by x.id, x.created_at),
  cur as materialized (
    select p.waitlist_id, p.joined_at, p.in_queue, p.counted from public.launch_queue_places p join public.waitlist w on w.id = p.waitlist_id
    where lower(w.email) = any (d)),
  del as (delete from public.launch_queue_places p where p.waitlist_id in (select cur.waitlist_id from cur)
            and not exists (select 1 from want where want.id = p.waitlist_id) returning 1),
  up as (insert into public.launch_queue_places as p (waitlist_id, joined_at, in_queue, counted)
           select want.id, want.created_at, want.in_queue, want.counted from want
         on conflict (waitlist_id) do update set joined_at = excluded.joined_at, in_queue = excluded.in_queue, counted = excluded.counted,
           referrals = case when excluded.in_queue then p.referrals else 0 end
           where (p.joined_at, p.in_queue, p.counted) is distinct from (excluded.joined_at, excluded.in_queue, excluded.counted)
         returning 1),
  -- entries per hour: out with the old rows, in with the new (a row that stays as it was counts out and in)
  hd as (select z.h, sum(z.dn)::integer as dn from (
           select public.launch_queue_hour(want.created_at) as h, 1 as dn from want where want.in_queue
           union all select public.launch_queue_hour(cur.joined_at), -1 from cur where cur.in_queue) z
         group by z.h having sum(z.dn) <> 0),
  hu as (insert into public.launch_queue_hours as h (hour, n) select hd.h, hd.dn from hd where hd.dn > 0
         on conflict (hour) do update set n = h.n + excluded.n returning 1),
  hm as (update public.launch_queue_hours h set n = h.n + hd.dn from hd where hd.h = h.hour and hd.dn < 0 returning 1)
  select (select count(*) from want where want.in_queue) - (select count(*) from cur where cur.in_queue),
         (select count(*) from want where want.counted) - (select count(*) from cur where cur.counted)
    into dq, dc;
  delete from public.launch_queue_hours h where h.n <= 0;
  if dq <> 0 or dc <> 0 then
    update public.launch_queue_totals t set queued = t.queued + dq, confirmed = t.confirmed + dc, updated_at = now() where t.id;
  end if;

  -- The inviters of the entries as they are now, then every noted address's count of confirmed friends: queue entries
  -- whose invite came from a sign-up of that address, the friend's own address being another (0042's rule).
  d := d || array(select lower(rw.email) from public.launch_queue_places p join public.waitlist w on w.id = p.waitlist_id
                  join public.waitlist_queue q on q.waitlist_id = p.waitlist_id join public.waitlist rw on rw.id = q.referred_by
                  where p.in_queue and lower(w.email) = any (d));
  d := array(select distinct x from unnest(d) x where x is not null);
  with tgt as (
    select p.waitlist_id, lower(w.email) as e from public.launch_queue_places p join public.waitlist w on w.id = p.waitlist_id
    where p.in_queue and lower(w.email) = any (d)),
  cnt as (
    select t.waitlist_id, (select count(*) from public.waitlist rw
                             join public.waitlist_queue qf on qf.referred_by = rw.id
                             join public.launch_queue_places pf on pf.waitlist_id = qf.waitlist_id and pf.in_queue
                             join public.waitlist wf on wf.id = qf.waitlist_id
                           where lower(rw.email) = t.e and lower(wf.email) <> t.e)::integer as n
    from tgt t)
  update public.launch_queue_places p set referrals = cnt.n from cnt where cnt.waitlist_id = p.waitlist_id and p.referrals <> cnt.n;
end;
$$;

create trigger launch_queue_a_hold before insert or delete or update of id, email, created_at, confirmed_at on public.waitlist
  for each statement execute function public.launch_queue_hold();
create trigger launch_queue_ins after insert on public.waitlist
  for each row when (new.confirmed_at is not null) execute function public.launch_queue_waitlist_row();
create trigger launch_queue_upd after update of id, email, created_at, confirmed_at on public.waitlist
  for each row when (old.id is distinct from new.id or old.email is distinct from new.email or old.created_at is distinct from new.created_at
                     or (old.confirmed_at is null) <> (new.confirmed_at is null))
  execute function public.launch_queue_waitlist_row();
create trigger launch_queue_del before delete on public.waitlist
  for each row execute function public.launch_queue_waitlist_row();
create trigger launch_queue_z_sync after insert or delete or update of id, email, created_at, confirmed_at on public.waitlist
  for each statement execute function public.launch_queue_statement();
create trigger launch_queue_z_truncate after truncate on public.waitlist
  for each statement execute function public.launch_queue_statement();

create trigger launch_queue_row after insert or delete on public.waitlist_queue
  for each row execute function public.launch_queue_queue_row();
create trigger launch_queue_row_upd after update of waitlist_id, code, referred_by on public.waitlist_queue
  for each row when (old.waitlist_id is distinct from new.waitlist_id or old.code is distinct from new.code or old.referred_by is distinct from new.referred_by)
  execute function public.launch_queue_queue_row();
create trigger launch_queue_z_sync after insert or delete or update of waitlist_id, code, referred_by on public.waitlist_queue
  for each statement execute function public.launch_queue_statement();
create trigger launch_queue_z_truncate after truncate on public.waitlist_queue
  for each statement execute function public.launch_queue_statement();


-- ---------------------------------------------------------------------------------------------------
-- 4. Places, counted when asked
-- ---------------------------------------------------------------------------------------------------
-- The place of one queue entry, exactly as 0042's queue numbers it. With rn the entry's rank in join order and m its
-- jump (referral_bonus x its referrals, at most referral_cap of them), 0042 sorts by rn - m, then rn. So:
--   no jump (m = 0): everyone who joined earlier is ahead (rn - 1 people), and of those who joined later only someone
--     t places behind whose own jump is more than t; no jump exceeds referral_bonus x referral_cap (mx), so only the
--     next mx entries need looking at. place = rn + those.
--   a jump (k = rn - m): everyone ranked below k is ahead (k - 1 people); of the entries ranked k to k + mx (the m
--     just before this one, and the mx - m just after) each is ahead if its rn - its jump is below k, or equal to k
--     and it joined earlier. place = 1 + (k - 1, or 0) + those.
-- rn is the sum of the entries per hour before this entry's hour (launch_queue_hours), plus a count within its hour
-- on the join-order index; the rest reads at most mx neighbours (50 with the default rule). Not callable through the
-- API.
create or replace function public.launch_queue_place(p_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
set jit = off
as $$
declare
  b bigint := 0;
  c bigint := 0;
  mx bigint;
  j timestamptz;
  k integer;
  m bigint;
  rn bigint;
  kk bigint;
  n bigint;
begin
  select coalesce(l.referral_bonus, 0), coalesce(l.referral_cap, 0) into b, c from public.launch_settings l where l.id;
  b := coalesce(b, 0); c := coalesce(c, 0);
  select p.joined_at, p.referrals into j, k from public.launch_queue_places p where p.waitlist_id = p_id and p.in_queue;
  if not found then return null; end if;
  mx := b * c;
  m := b * least(k, c);
  -- rn: the entries that joined in earlier hours, then those in the same hour up to this one
  select coalesce(sum(h.n), 0) into rn from public.launch_queue_hours h where h.hour < public.launch_queue_hour(j);
  select rn + count(*) into rn from public.launch_queue_places p
    where p.in_queue and p.joined_at >= to_timestamp(public.launch_queue_hour(j) * 3600) and (p.joined_at, p.waitlist_id) <= (j, p_id);
  if m = 0 then
    select count(*) into n from (
      select p.referrals, row_number() over (order by p.joined_at, p.waitlist_id) as t
      from public.launch_queue_places p where p.in_queue and (p.joined_at, p.waitlist_id) > (j, p_id)
      order by p.joined_at, p.waitlist_id limit mx) x
    where x.t < b * least(x.referrals, c);
    return (rn + n)::integer;
  end if;
  kk := rn - m;
  -- the entries just before this one, ranked k and up: ahead if their rn - jump is at most k (they joined earlier)
  select count(*) into n from (
    select p.referrals, rn - row_number() over (order by p.joined_at desc, p.waitlist_id desc) as r
    from public.launch_queue_places p where p.in_queue and (p.joined_at, p.waitlist_id) < (j, p_id)
    order by p.joined_at desc, p.waitlist_id desc limit rn - greatest(kk, 1)) x
  where x.r - b * least(x.referrals, c) <= kk;
  -- and the entries just after it, ranked up to k + mx: ahead if their rn - jump is below k
  select n + count(*) into n from (
    select p.referrals, rn + row_number() over (order by p.joined_at, p.waitlist_id) as r
    from public.launch_queue_places p where p.in_queue and (p.joined_at, p.waitlist_id) > (j, p_id)
    order by p.joined_at, p.waitlist_id limit greatest(kk + mx - rn, 0)) x
  where x.r - b * least(x.referrals, c) < kk;
  return (1 + greatest(kk - 1, 0) + n)::integer;
end;
$$;

-- For the owner, in the SQL editor: rebuild the table from scratch (after restoring data with triggers off, say), and
-- compare it with the queue worked out from scratch (returns {same, differing, queued}).
create or replace function public.launch_queue_rebuild()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform set_config('trialrun.lq_emails', 'all', true);
  perform public.launch_queue_sync();
  return (select t.queued from public.launch_queue_totals t where t.id);
end;
$$;

-- 0042's launch_queue(), from the table: the same columns, rows and order (by place), every place sorted at once as
-- 0042 did. Still not callable through the API; used by the Launch tab (0050) and launch_queue_verify().
create or replace function public.launch_queue()
returns table (waitlist_id uuid, email_key text, code text, joined_at timestamptz, referrals integer, place integer)
language sql
stable
set search_path = ''
set jit = off
as $$
  with s as (select l.referral_bonus as b, l.referral_cap as c from public.launch_settings l where l.id),
  r as (select p.waitlist_id, p.joined_at, p.referrals, row_number() over (order by p.joined_at, p.waitlist_id) as rn
        from public.launch_queue_places p where p.in_queue),
  np as (select r.waitlist_id, r.joined_at, r.referrals,
                (row_number() over (order by r.rn - coalesce(s.b, 0) * least(r.referrals, coalesce(s.c, 0)), r.rn))::integer as place
         from r left join s on true)
  select np.waitlist_id, lower(w.email), q.code, w.created_at, np.referrals, np.place
  from np join public.waitlist w on w.id = np.waitlist_id join public.waitlist_queue q on q.waitlist_id = np.waitlist_id
  order by np.place
$$;

create or replace function public.launch_queue_verify(p_sample integer default 500)
returns jsonb
language sql
stable
security definer
set search_path = ''
set jit = off
as $$
  with f as materialized (select x.waitlist_id, x.email_key, x.code, x.joined_at, x.referrals, x.place from public.launch_queue_full() x),
  t as (select x.waitlist_id, x.email_key, x.code, x.joined_at, x.referrals, x.place from public.launch_queue() x),
  diff as ((select * from f except all select * from t) union all (select * from t except all select * from f)),
  -- launch_queue_place() one entry at a time: every entry when there are at most p_sample, else p_sample spread
  -- through the queue and the 50 with the most referrals.
  n as (select count(*) as n from f),
  pick as (select f.waitlist_id, f.place from f, n
           where n.n <= p_sample or f.place % greatest(n.n / greatest(p_sample, 1), 1) = 0 or f.place <= 10 or f.place > n.n - 10
           union select y.waitlist_id, y.place from (select f.waitlist_id, f.place from f order by f.referrals desc, f.place limit 50) y),
  one as (select pick.waitlist_id from pick where pick.place is distinct from public.launch_queue_place(pick.waitlist_id))
  select jsonb_build_object(
    'same', not exists (select 1 from diff) and not exists (select 1 from one)
            and (select l.queued from public.launch_queue_totals l where l.id) = (select n.n from n)
            and not exists ((select public.launch_queue_hour(f.joined_at), count(*)::integer from f group by 1)
                            except all (select h.hour, h.n from public.launch_queue_hours h))
            and not exists ((select h.hour, h.n from public.launch_queue_hours h)
                            except all (select public.launch_queue_hour(f.joined_at), count(*)::integer from f group by 1))
            and (select l.confirmed from public.launch_queue_totals l where l.id)
                = (select count(distinct lower(w.email)) from public.waitlist w where w.confirmed_at is not null),
    'differing', (select count(*) from diff), 'places_checked', (select count(*) from pick), 'places_differing', (select count(*) from one),
    'queued', (select n.n from n))
$$;

-- Fill it now, from the sign-ups already there.
select public.launch_queue_rebuild();


-- ---------------------------------------------------------------------------------------------------
-- 5. The readers: same names, arguments, answers and grants
-- ---------------------------------------------------------------------------------------------------
-- 0049's launch_status(): unchanged but for the last lookup, which finds this address's queue entry, counts its place
-- and reads the total, instead of working out the whole queue (and the key lookup's "limit 1", below). Still
-- volatile (it counts the call), security definer, 30 calls a minute per sign-up.
create or replace function public.launch_status(p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set jit = off
as $$
declare
  s public.launch_settings%rowtype;
  e text;
  wid uuid;
  conf timestamptz;
  calls integer;
  me record;
  rule jsonb;
begin
  select * into s from public.launch_settings l where l.id;
  rule := jsonb_build_object('bonus', coalesce(s.referral_bonus, 0), 'cap', coalesce(s.referral_cap, 0), 'placeholder', coalesce(s.placeholder, true));
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{40,64}$' then return rule || jsonb_build_object('state', 'pending'); end if;
  -- The key's sign-up. (0049 had "limit 1" here; SELECT INTO keeps the first row anyway, and without the limit the
  -- planner uses the key index instead of reading the queue rows one by one until a match: 3.6 ms to 0.1 ms.)
  select lower(w.email), w.confirmed_at, q.waitlist_id into e, conf, wid
    from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id
    where q.key_hashes @> array[public.launch_key_hash(p_key)];
  if e is null or conf is null then return rule || jsonb_build_object('state', 'pending'); end if;
  -- The limit: a new minute starts the count again. Over the limit the error rolls the count back, so it stays at 30.
  update public.waitlist_queue q set
      status_calls  = case when q.status_window is null or q.status_window <= now() - interval '1 minute' then 1 else least(q.status_calls + 1, 1000) end,
      status_window = case when q.status_window is null or q.status_window <= now() - interval '1 minute' then now() else q.status_window end
    where q.waitlist_id = wid
    returning q.status_calls into calls;
  if calls > 30 then raise exception 'too_many_requests'; end if;
  -- This address's queue entry, its place, and how many are in the queue.
  select p.waitlist_id, p.referrals, t.queued as total into me
    from public.launch_queue_places p join public.waitlist w on w.id = p.waitlist_id cross join public.launch_queue_totals t
    where t.id and p.in_queue and lower(w.email) = e;
  if not found then return rule || jsonb_build_object('state', 'pending'); end if;
  return rule || jsonb_build_object('state', 'confirmed', 'referrals', me.referrals,
    'position', case when me.total >= 5 then public.launch_queue_place(me.waitlist_id) end, 'total', case when me.total >= 5 then me.total end);
end;
$$;

-- 0042's public counter (as 0050 has it): confirmed addresses, each once, rounded down to a multiple of 5, or null
-- under 5. One row read.
create or replace function public.launch_public_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when n >= 5 then (n / 5 * 5)::integer end
  from (select t.confirmed as n from public.launch_queue_totals t where t.id) x
$$;



-- ---------------------------------------------------------------------------------------------------
-- 6. Usage statistics: the hourly counter in up to 16 rows
-- ---------------------------------------------------------------------------------------------------
-- analytics_hourly gets a shard number (0 to 15); the hour's count is the sum of its rows. The rows already there
-- become shard 0. A batch takes the first shard no other batch holds (pg_try_advisory_xact_lock, until commit), so
-- batches one after another all use shard 0 and concurrent ones spread out. analytics_purge() is unchanged (it
-- deletes by hour).
alter table public.analytics_hourly add column shard smallint not null default 0 check (shard between 0 and 15);
alter table public.analytics_hourly drop constraint analytics_hourly_pkey;
alter table public.analytics_hourly add primary key (hour, shard);
comment on column public.analytics_hourly.shard is 'Up to 16 rows per hour so concurrent batches do not wait for one row (0051); the hour''s count is their sum.';

-- 0014's analytics_ingest(), unchanged but for the hourly count (same name, arguments, answers, errors and grants).
-- Why the cap is exact: a batch adds its events to its shard row while holding that shard's lock until it commits, so
-- at most 15 other batches (one per other shard, at most 50 events each) can have added events this batch cannot see
-- yet: 750 at most. With the total it sees at most 20,000 - 750, the batch is certainly within the cap and goes on
-- (the fast way). Otherwise it counts exactly: it takes every shard's lock in order, 0 to 15, holding none before
-- (a fast attempt that found the total too near is undone first, savepoint and shard lock with it), so every batch in
-- flight has finished and no two batches wait for each other in a circle; then it adds its events, counts again and
-- refuses when over 20,000, as 0014 did; the refusal rolls its own events back out of the count. A transaction that
-- sends a second batch (tests do; each API call is a transaction of its own) always counts exactly, as it could have
-- more than 50 events unseen; it already holds its first batch's shard, so two such transactions at once can meet in a
-- deadlock, which PostgreSQL ends by refusing one. "The first batch of each hour tidies up" (analytics_purge()) is
-- when the hour's count is this batch's own.
create or replace function public.analytics_ingest(p_install uuid, p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
  this_hour timestamptz := date_trunc('hour', now());
  n_in integer;
  used integer;
  hour_total integer;
  shard_no integer;
  batches integer;
  exact boolean;
  i integer;
  ev jsonb;
  spec jsonb;
  props jsonb;
  sp text;
  pl text;
  lo text;
  saved integer := 0;
begin
  if p_install is null or p_events is null or jsonb_typeof(p_events) <> 'array' then raise exception 'invalid_input'; end if;
  n_in := jsonb_array_length(p_events);
  if n_in < 1 or n_in > 50 or octet_length(p_events::text) > 40000 then raise exception 'invalid_input'; end if;
  -- One batch per install at a time, so two batches cannot both slip under the daily limit.
  perform pg_advisory_xact_lock(hashtext('trialrun.analytics:' || p_install::text));
  select count(*) into used from public.analytics_events e where e.install_id = p_install and e.day = today;
  if used + n_in > 500 then raise exception 'too_many_requests'; end if;

  -- The hourly count (see above): the fast way when far from the cap, else exactly.
  batches := coalesce(nullif(current_setting('trialrun.analytics_batches', true), ''), '0')::integer + 1;
  perform set_config('trialrun.analytics_batches', batches::text, true);
  select coalesce(sum(h.events), 0) into hour_total from public.analytics_hourly h where h.hour = this_hour;
  exact := batches > 1 or hour_total + n_in > 20000 - 15 * 50;
  if not exact then
    begin
      for i in 0 .. 15 loop
        if pg_try_advisory_xact_lock(hashtext('trialrun.analytics_hourly'), i) then shard_no := i; exit; end if;
      end loop;
      if shard_no is null then
        shard_no := floor(random() * 16)::integer;
        perform pg_advisory_xact_lock(hashtext('trialrun.analytics_hourly'), shard_no);
      end if;
      insert into public.analytics_hourly as h (hour, shard, events) values (this_hour, shard_no, n_in)
        on conflict (hour, shard) do update set events = h.events + excluded.events;
      select coalesce(sum(h.events), 0) into hour_total from public.analytics_hourly h where h.hour = this_hour;
      if hour_total > 20000 - 15 * 50 then raise exception using errcode = 'TR051', message = 'count exactly'; end if;
    exception when sqlstate 'TR051' then
      exact := true;   -- the shard's lock and the added events are undone with the savepoint
    end;
  end if;
  if exact then
    for i in 0 .. 15 loop
      perform pg_advisory_xact_lock(hashtext('trialrun.analytics_hourly'), i);
    end loop;
    insert into public.analytics_hourly as h (hour, shard, events) values (this_hour, 0, n_in)
      on conflict (hour, shard) do update set events = h.events + excluded.events;
    select coalesce(sum(h.events), 0) into hour_total from public.analytics_hourly h where h.hour = this_hour;
  end if;
  if hour_total > 20000 then raise exception 'too_many_requests'; end if;
  if hour_total = n_in then perform public.analytics_purge(); end if;   -- the first batch of each hour tidies up

  for ev in select x.value from jsonb_array_elements(p_events) x loop
    continue when jsonb_typeof(ev) <> 'object';
    continue when exists (select 1 from jsonb_object_keys(ev) k where k not in ('name', 'props', 'species', 'place', 'locale'));
    continue when jsonb_typeof(ev -> 'name') is distinct from 'string';
    select c.props into spec from public.analytics_catalogue c where c.event = ev ->> 'name';
    continue when spec is null;
    props := coalesce(ev -> 'props', '{}'::jsonb);
    continue when jsonb_typeof(props) <> 'object' or octet_length(props::text) > 1500 or not public.analytics_props_ok(spec, props);
    continue when (ev ? 'species' and jsonb_typeof(ev -> 'species') <> 'string')
               or (ev ? 'place' and jsonb_typeof(ev -> 'place') <> 'string')
               or (ev ? 'locale' and jsonb_typeof(ev -> 'locale') <> 'string');
    sp := ev ->> 'species'; pl := ev ->> 'place'; lo := ev ->> 'locale';
    continue when (sp is not null and sp not in ('dog', 'cat'))
               or (pl is not null and not (pl = any (public.analytics_places())))
               or (lo is not null and lo !~ '^[a-z]{2}$');
    insert into public.analytics_events (install_id, day, event, props, species, place, locale)
      values (p_install, today, ev ->> 'name', props, sp, pl, lo);
    saved := saved + 1;
  end loop;
  return saved;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- 7. Retention inventory and permissions
-- ---------------------------------------------------------------------------------------------------
insert into public.retention_inventory (tbl, rule, items, via, note) values
  ('public.launch_queue_places', 'period', '{}', 'public.waitlist',
   'Each confirmed address''s launch queue entry (join time, count of confirmed friends), kept up to date from the waitlist (0051). Goes with the sign-up.'),
  ('public.launch_queue_totals', 'none', '{}', null, 'How many confirmed addresses are in the launch queue (one row of counts).'),
  ('public.launch_queue_hours', 'none', '{}', null, 'How many launch queue entries joined in each hour (counts only).');
update public.retention_inventory set note = 'Counts per hour (up to 16 rows an hour) for the rate limit (analytics_purge deletes them after 2 days).'
  where tbl = 'public.analytics_hourly';

revoke all on public.launch_queue_places, public.launch_queue_totals, public.launch_queue_hours from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke insert, update, delete, truncate on public.launch_queue_places, public.launch_queue_totals, public.launch_queue_hours from service_role;
  end if;
end $$;
revoke execute on function public.launch_queue_full(), public.launch_queue_note(text[]), public.launch_queue_waitlist_row(),
  public.launch_queue_queue_row(), public.launch_queue_hold(), public.launch_queue_statement(), public.launch_queue_sync(),
  public.launch_queue_place(uuid), public.launch_queue_hour(timestamptz), public.launch_queue_rebuild(), public.launch_queue_verify(integer)
  from public, anon, authenticated;
-- create or replace keeps the other grants: launch_queue() closed to the API (0042); launch_status() and
-- launch_public_count() open to anon, authenticated and service_role (0042); analytics_ingest() to anon and
-- authenticated (0014).
