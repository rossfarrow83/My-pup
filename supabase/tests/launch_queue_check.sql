-- run.sh: own transactions (the batches-at-the-same-time part uses other connections, which must see committed rows)
-- Checks 0051_launch_queue.sql (docs/loadtest.md) on a local PostgreSQL with Supabase's default privileges:
--   1. The queue kept in launch_queue_places gives exactly 0042's queue (copied below word for word, worked out from
--      every sign-up as before): launch_queue(), the place of every entry counted one at a time
--      (launch_queue_place()), the totals and the public counter, after each of several hundred random changes
--      (sign-ups added, confirmed, unconfirmed and deleted, repeat addresses in other letter cases, join times changed
--      to make ties, addresses changed, invites set, changed and cleared, queue rows deleted, the bonus and cap
--      changed, changes undone by a rolled-back savepoint, several rows in one statement), then on the load test's
--      made-up data (scripts/loadtest/seed.sql, small), a change touching more than 500 addresses (a full rebuild)
--      and a TRUNCATE.
--   2. launch_status() answers exactly as 0049's (copied below) for every key, including below 5 confirmed, after a
--      bonus and cap change, and keeps 0049's limit of 30 calls a minute; launch_public_count() as 0050's.
--   3. Who may read or call what: the new tables have row-level security and no grants to the API roles (the service
--      role may read, not write); the new functions are closed to anon and authenticated; launch_status() and
--      launch_public_count() are still open to the public key; the retention inventory lists the new tables.
--   4. Usage statistics: the hourly cap of 20,000 events still refuses exactly the batch that would go over it, with
--      the hour's count spread over several rows (shards) and summed; a refused batch is not counted; one batch after
--      another uses one row; the first batch of an hour still tidies up.
-- Run with supabase/tests/run.sh. Every check raises an error when it fails, so the script stops at the first.

\set ON_ERROR_STOP 1
\set QUIET 1
\o /dev/null
\set WORDING 'Yes, send me occasional emails with news, tips and offers from Trial Run. I can unsubscribe at any time.'

create schema test;
grant usage on schema test to anon, authenticated, service_role;
create function test.expect_error(stmt text, expected text, label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlerrm = expected or sqlstate = expected then raise notice 'ok   %', label; return; end if;
    raise exception 'FAIL % : expected "%" but got "%" (%)', label, expected, sqlerrm, sqlstate;
  end;
  raise exception 'FAIL % : expected "%" but it worked', label, expected;
end $$;
create function test.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;
-- A status key for each sign-up (43 characters, the shape launch_new_key() makes).
create function test.key(wid uuid) returns text language sql immutable as $$ select rpad(translate(md5(wid::text), '0123456789', 'ghijklmnop') || md5(wid::text || 'k'), 43, 'x') $$;

-- 0042's launch_queue(), word for word but for its name.
create function test.launch_queue_0042()
returns table (waitlist_id uuid, email_key text, code text, joined_at timestamptz, referrals integer, place integer)
language sql
stable
set search_path = ''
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

-- 0049's launch_status(), word for word but for its name and the queue it reads (0042's, above).
create function test.launch_status_0049(p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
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
  select lower(w.email), w.confirmed_at, q.waitlist_id into e, conf, wid
    from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id
    where q.key_hashes @> array[public.launch_key_hash(p_key)] limit 1;
  if e is null or conf is null then return rule || jsonb_build_object('state', 'pending'); end if;
  -- The limit: a new minute starts the count again. Over the limit the error rolls the count back, so it stays at 30.
  update public.waitlist_queue q set
      status_calls  = case when q.status_window is null or q.status_window <= now() - interval '1 minute' then 1 else least(q.status_calls + 1, 1000) end,
      status_window = case when q.status_window is null or q.status_window <= now() - interval '1 minute' then now() else q.status_window end
    where q.waitlist_id = wid
    returning q.status_calls into calls;
  if calls > 30 then raise exception 'too_many_requests'; end if;
  -- The queue, once: this address's row, with the number of rows beside it.
  select x.place, x.referrals, x.total into me
    from (select y.email_key, y.place, y.referrals, (count(*) over ())::integer as total from test.launch_queue_0042() y) x
    where x.email_key = e;
  if not found then return rule || jsonb_build_object('state', 'pending'); end if;
  return rule || jsonb_build_object('state', 'confirmed', 'referrals', me.referrals,
    'position', case when me.total >= 5 then me.place end, 'total', case when me.total >= 5 then me.total end);
end;
$$;

-- 0042's launch_public_count() (0050's gives the same; launch_scale_check.sql compares those two).
create function test.launch_public_count_0042()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when n >= 5 then (n / 5 * 5)::integer end
  from (select count(distinct lower(w.email)) as n from public.waitlist w where w.confirmed_at is not null) x
$$;

-- Everything the table answers, against the old way. Raises naming the step when anything differs.
create function test.same(label text) returns void language plpgsql as $$
declare
  a jsonb;
  b jsonb;
  bad integer;
begin
  select coalesce(jsonb_agg(to_jsonb(x) order by x.place), '[]') into a from public.launch_queue() x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.place), '[]') into b from test.launch_queue_0042() x;
  if a is distinct from b then raise exception 'FAIL launch_queue() differs from 0042''s after: %', label; end if;
  select count(*) into bad from test.launch_queue_0042() x where public.launch_queue_place(x.waitlist_id) is distinct from x.place;
  if bad > 0 then raise exception 'FAIL launch_queue_place() differs for % entries after: %', bad, label; end if;
  if (select t.queued from public.launch_queue_totals t) <> (select count(*) from test.launch_queue_0042())
     or (select t.confirmed from public.launch_queue_totals t) <> (select count(distinct lower(w.email)) from public.waitlist w where w.confirmed_at is not null) then
    raise exception 'FAIL the totals differ after: %', label;
  end if;
  if public.launch_public_count() is distinct from test.launch_public_count_0042() then raise exception 'FAIL launch_public_count() differs after: %', label; end if;
  if (public.launch_queue_verify(100000) ->> 'same')::boolean is not true then raise exception 'FAIL launch_queue_verify() after: % (%)', label, public.launch_queue_verify(100000); end if;
end $$;

-- launch_status() against 0049's for every sign-up's key (each sign-up gets the key test.key(id)); the call counters are
-- put back to 0 between the two, so both count from the same start.
create function test.same_status(label text) returns integer language plpgsql as $$
declare
  w record;
  a jsonb;
  b jsonb;
  n integer := 0;
begin
  update public.waitlist_queue q set key_hashes = array[public.launch_key_hash(test.key(q.waitlist_id))]
    where q.key_hashes is distinct from array[public.launch_key_hash(test.key(q.waitlist_id))];
  for w in select q.waitlist_id from public.waitlist_queue q order by q.waitlist_id loop
    update public.waitlist_queue q set status_calls = 0, status_window = null where q.waitlist_id = w.waitlist_id;
    a := public.launch_status(test.key(w.waitlist_id));
    update public.waitlist_queue q set status_calls = 0, status_window = null where q.waitlist_id = w.waitlist_id;
    b := test.launch_status_0049(test.key(w.waitlist_id));
    if a is distinct from b then raise exception 'FAIL launch_status() differs for % after %: % vs %', w.waitlist_id, label, a, b; end if;
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on all functions in schema test to anon, authenticated, service_role;


\echo '--- 1. a small queue with ties, repeat addresses and referrals'
-- Ten people who all joined at the same instant (ties broken by id), two more later; p3 has three friends, one of
-- them under the same address in capitals (not counted), p7 joins twice (the earlier confirmed row counts).
insert into public.waitlist (id, email, marketing_consent, consent_wording, created_at, confirmed_at)
  select ('00000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'p' || i || '@example.test', false, :'WORDING',
         timestamptz '2026-12-01 10:00:00+00', timestamptz '2026-12-01 10:05:00+00' from generate_series(1, 10) i;
insert into public.waitlist (id, email, marketing_consent, consent_wording, created_at, confirmed_at) values
  ('00000000-0000-4000-8000-000000000011', 'f1@example.test', false, :'WORDING', timestamptz '2026-12-02 10:00:00+00', timestamptz '2026-12-02 10:01:00+00'),
  ('00000000-0000-4000-8000-000000000012', 'f2@example.test', false, :'WORDING', timestamptz '2026-12-02 11:00:00+00', timestamptz '2026-12-02 11:01:00+00'),
  ('00000000-0000-4000-8000-000000000013', 'P3@example.test', false, :'WORDING', timestamptz '2026-12-02 12:00:00+00', timestamptz '2026-12-02 12:01:00+00'),
  ('00000000-0000-4000-8000-000000000014', 'f3@example.test', false, :'WORDING', timestamptz '2026-12-02 13:00:00+00', null),
  ('00000000-0000-4000-8000-000000000015', 'P7@Example.test', false, :'WORDING', timestamptz '2026-11-30 10:00:00+00', null);
update public.waitlist_queue set referred_by = '00000000-0000-4000-8000-000000000003'
  where waitlist_id in ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012',
                        '00000000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-000000000014');
select test.same('the first sign-ups');
select test.ok((select referrals from public.launch_queue() where email_key = 'p3@example.test') = 2 and (select count(*) from public.launch_queue()) = 12,
  'p3: two confirmed friends (not itself in capitals, not the unconfirmed one); 12 addresses');
select test.ok((select place from public.launch_queue() where email_key = 'p3@example.test') = 1, 'p3 moved up 10 places, to the front');
update public.waitlist set confirmed_at = now() where id = '00000000-0000-4000-8000-000000000015';
select test.same('p7''s earlier row confirmed');
select test.ok((select waitlist_id from public.launch_queue() where email_key = 'p7@example.test') = '00000000-0000-4000-8000-000000000015'
  and (select place from public.launch_queue() where email_key = 'p7@example.test') = 2, 'p7 now counts from its earlier sign-up: second, behind p3');
update public.launch_settings set referral_bonus = 1, referral_cap = 1;
select test.same('bonus 1, cap 1 (ties between moved and unmoved people)');
update public.launch_settings set referral_bonus = 0, referral_cap = 10;
select test.same('bonus 0');
update public.launch_settings set referral_bonus = 1000, referral_cap = 1000;
select test.same('the largest bonus and cap');
update public.launch_settings set referral_bonus = 5, referral_cap = 10;
select test.ok((select count(*) from public.launch_queue_places) = 12 and (select count(*) from public.launch_queue_places where in_queue) = 12,
  'one row per confirmed address, nothing else');
select test.ok(test.same_status('the small queue') = 15, 'launch_status() as 0049''s for all 15 sign-ups');

\echo '--- 1. below 5 confirmed, and nobody'
delete from public.waitlist where email not in ('p1@example.test', 'p2@example.test', 'p3@example.test', 'f3@example.test');
select test.same('down to 3 confirmed');
select test.ok(public.launch_public_count() is null and (select queued from public.launch_queue_totals) = 3, 'under 5: no count, 3 in the queue');
select test.ok(test.same_status('3 confirmed') = 4, 'launch_status() as 0049''s, with no place shown');
delete from public.waitlist;
select test.same('nobody');
select test.ok((select count(*) from public.launch_queue_places) = 0 and (select count(*) from public.launch_queue_hours) = 0
  and (select queued + confirmed from public.launch_queue_totals) = 0, 'an empty waitlist: an empty table and zero counts');


\echo '--- 1. several hundred random changes, each compared with the old way'
select setseed(0.42);
do $$
declare
  i integer;
  op integer;
  a uuid;
  b uuid;
  addr text;
  ts timestamptz;
  base timestamptz := timestamptz '2026-11-01 00:00:00+00';
  label text;
begin
  for i in 1 .. 420 loop
    op := floor(random() * 18)::integer;   -- 0 .. 6 sign up (so the waitlist grows), 7 .. 17 the other changes
    if op > 6 then op := op - 3; end if;
    -- a random address from a small pool (so addresses repeat), sometimes in capitals
    addr := 'u' || floor(random() * 150)::integer || '@example.test';
    if random() < 0.15 then addr := upper(addr); end if;
    -- join times on a coarse grid, so many sign-ups share one (ties); some in the same hour, some days apart
    ts := base + floor(random() * 30) * interval '7 hours' + floor(random() * 4) * interval '20 minutes';
    select id into a from public.waitlist order by random() limit 1;
    select id into b from public.waitlist order by random() limit 1;
    if op <= 6 or a is null then
      label := 'a new sign-up';
      insert into public.waitlist (email, marketing_consent, consent_wording, created_at, confirmed_at)
        values (addr, false, 'Wording', ts, case when random() < 0.5 then ts + interval '1 minute' end) returning id into a;
      if b is not null and random() < 0.6 then
        update public.waitlist_queue set referred_by = b where waitlist_id = a and b <> a;
        label := label || ' through an invite';
      end if;
    elsif op = 4 then
      label := 'confirm';
      update public.waitlist set confirmed_at = now() where id = (select id from public.waitlist where confirmed_at is null order by random() limit 1);
    elsif op = 5 then
      label := 'unconfirm';
      update public.waitlist set confirmed_at = null where id = a;
    elsif op = 6 then
      label := 'delete one';
      delete from public.waitlist where id = a;
    elsif op = 7 then
      label := 'change the address';
      update public.waitlist set email = addr where id = a;
    elsif op = 8 then
      label := 'change the join time (to another sign-up''s, a tie)';
      update public.waitlist set created_at = (select created_at from public.waitlist where id = b) where id = a;
    elsif op = 9 then
      label := 'change an invite';
      update public.waitlist_queue set referred_by = case when random() < 0.3 or b = a then null else b end where waitlist_id = a;
    elsif op = 10 then
      label := 'the bonus and cap';
      update public.launch_settings set referral_bonus = floor(random() * 8)::integer, referral_cap = floor(random() * 5)::integer;
    elsif op = 11 then
      label := 'several at once: confirm five, unconfirm two';
      update public.waitlist set confirmed_at = case when confirmed_at is null then now() end
        where id in (select id from public.waitlist where confirmed_at is null order by random() limit 5)
           or id in (select id from public.waitlist where confirmed_at is not null order by random() limit 2);
    elsif op = 12 then
      label := 'several at once: delete three';
      delete from public.waitlist where id in (select id from public.waitlist order by random() limit 3);
    elsif op = 13 then
      label := 'undone: a confirmation and a delete in a savepoint rolled back';
      begin
        update public.waitlist set confirmed_at = now() where id in (select id from public.waitlist where confirmed_at is null order by random() limit 2);
        delete from public.waitlist where id = b;
        perform test.same(label || ' (inside)');
        raise exception 'undo';
      exception when raise_exception then
        if sqlerrm <> 'undo' then raise; end if;
      end;
    else
      if random() < 0.25 then
        label := 'a queue row deleted on its own (the public counter still counts the address)';
        delete from public.waitlist_queue where waitlist_id = a;
      else
        label := 'a repeat sign-up of an address already there, confirmed, earlier';
        insert into public.waitlist (email, marketing_consent, consent_wording, created_at, confirmed_at)
          select upper(w.email), false, 'Wording', w.created_at - interval '1 hour', now() from public.waitlist w where w.id = a;
      end if;
    end if;
    perform test.same(i || ': ' || label);
  end loop;
end $$;
select test.ok((select count(*) from public.waitlist) > 100 and (select count(*) from public.launch_queue()) > 30
  and (select count(*) from public.launch_queue() where referrals > 0) > 3, '420 random changes compared, on a queue of some size with referrals');
select test.ok((select count(*) from (select joined_at from public.launch_queue() group by joined_at having count(*) > 1) x) > 3, 'with ties in join time');
select test.ok(exists (select 1 from public.launch_queue_places where counted and not in_queue) or exists (select 1 from public.launch_queue_places where in_queue and not counted)
  or (select count(*) from public.waitlist) > (select count(*) from public.waitlist_queue), 'and sign-ups without a queue row');
select test.ok(test.same_status('the random changes') > 100, 'launch_status() as 0049''s for every sign-up');
update public.launch_settings set referral_bonus = 3, referral_cap = 2;
select test.ok(test.same_status('the random changes, bonus 3 and cap 2') > 100, 'and with another bonus and cap');
update public.launch_settings set referral_bonus = 5, referral_cap = 10;


\echo '--- 1. a big change (more than 500 addresses: a rebuild), and a TRUNCATE'
insert into public.waitlist (email, marketing_consent, consent_wording, created_at)
  select 'bulk' || i || '@example.test', false, 'Wording', timestamptz '2026-11-15 00:00:00+00' + i * interval '1 minute' from generate_series(1, 700) i;
select test.same('700 unconfirmed sign-ups in one statement');
update public.waitlist set confirmed_at = now() where email like 'bulk%';
select test.same('700 confirmed in one statement');
select test.ok((select count(*) from public.launch_queue()) > 700, 'they are in the queue');
set client_min_messages = warning;
truncate public.waitlist cascade;
reset client_min_messages;
select test.same('TRUNCATE');


\echo '--- 1. the load test''s made-up data, small'
\set scale 0.02
\set events 2000
\i scripts/loadtest/seed.sql
\set ON_ERROR_STOP 1
\o /dev/null
select test.same('the seeded waitlist (written with triggers off, then launch_queue_rebuild())');
select test.ok((select count(*) from public.launch_queue()) > 500 and (select count(*) from public.launch_queue() where referrals > 0) > 50,
  'a queue of over 500 with referrals');
do $$
declare
  w record;
  a jsonb;
  b jsonb;
begin
  -- the load test's own keys (loadtest.wkey) for a sample of sign-ups, confirmed or not
  for w in select i from generate_series(1, 1000, 7) i loop
    update public.waitlist_queue set status_calls = 0, status_window = null where waitlist_id = loadtest.wid(w.i);
    a := public.launch_status(loadtest.wkey(w.i));
    update public.waitlist_queue set status_calls = 0, status_window = null where waitlist_id = loadtest.wid(w.i);
    b := test.launch_status_0049(loadtest.wkey(w.i));
    if a is distinct from b then raise exception 'FAIL launch_status() differs on the seeded data for sign-up %', w.i; end if;
  end loop;
end $$;
select test.ok(true, 'launch_status() as 0049''s for 143 seeded keys');
-- A confirmation through the real path, as the public key, then an account deletion through the real path.
create temp table tok as select loadtest.wtoken(i) as t from generate_series(1, 1000) i
  join public.waitlist w on w.id = loadtest.wid(i) where w.confirmed_at is null and w.confirm_expires_at > now() limit 3;
grant select on tok to anon;
set role anon;
select test.ok((select bool_and((public.launch_confirm(t) ->> 'ok')::boolean) from tok), 'three confirmations as the public key');
reset role;
select test.same('launch_confirm() three times');
-- An account for someone in the queue with the most confirmed friends: deleting it deletes the sign-up (0005), by address.
insert into auth.users (id, email)
  select '0a000000-0000-4000-8000-0000000000a1', upper(w.email) from public.launch_queue_places p join public.waitlist w on w.id = p.waitlist_id
  where p.in_queue and p.referrals >= 1 order by p.referrals desc, p.joined_at limit 1;
select test.ok(found_any, 'an account for someone in the queue with friends') from (select count(*) = 1 as found_any from auth.users where id = '0a000000-0000-4000-8000-0000000000a1') x;
select set_config('request.jwt.claim.sub', '0a000000-0000-4000-8000-0000000000a1', false);
set role authenticated;
select public.delete_my_account();
reset role;
select set_config('request.jwt.claim.sub', '', false);
select test.same('delete_my_account() of someone in the queue');
select test.ok(not exists (select 1 from public.waitlist w join auth.users u on lower(u.email) = lower(w.email) where u.id = '0a000000-0000-4000-8000-0000000000a1'),
  'their sign-up and queue entry are gone, and their friends'' places follow');


\echo '--- 2. the public count, the status limit (0049) and who may call what'
set role anon;
select test.ok(public.launch_public_count() = test.launch_public_count_0042() and public.launch_public_count() > 0, 'the public key gets the count, as before');
reset role;
create temp table k as select test.key(p.waitlist_id) as key from public.launch_queue_places p where p.in_queue limit 1;
update public.waitlist_queue q set key_hashes = array[public.launch_key_hash(k.key)], status_calls = 0, status_window = null
  from k, public.launch_queue_places p where p.in_queue and q.waitlist_id = p.waitlist_id and test.key(p.waitlist_id) = k.key;
grant select on k to anon;
set role anon;
do $$
declare r jsonb;
begin
  for i in 1 .. 30 loop r := public.launch_status((select key from k)); end loop;
  perform test.ok(r ->> 'state' = 'confirmed' and (r ->> 'position')::integer >= 1, '30 calls in a minute answer the place');
end $$;
select test.expect_error($q$ select public.launch_status((select key from k)) $q$, 'too_many_requests', 'the 31st call in the minute is refused (0049)');
select test.expect_error($$ select * from public.launch_queue_places $$, '42501', 'the public key cannot read the queue table');
select test.expect_error($$ select * from public.launch_queue_totals $$, '42501', 'or the totals');
select test.expect_error($$ select * from public.launch_queue_hours $$, '42501', 'or the hours');
select test.expect_error($$ select public.launch_queue_place('00000000-0000-4000-8000-000000000001') $$, '42501', 'or count a place');
select test.expect_error($$ select public.launch_queue_rebuild() $$, '42501', 'or rebuild');
select test.expect_error($$ select * from public.launch_queue() $$, '42501', 'or call the queue (0042)');
reset role;
do $$
declare
  t text;
  f regprocedure;
begin
  foreach t in array array['public.launch_queue_places', 'public.launch_queue_totals', 'public.launch_queue_hours'] loop
    perform test.ok((select c.relrowsecurity from pg_class c where c.oid = t::regclass), t || ': row-level security on');
    perform test.ok(not exists (select 1 from pg_policies p where p.schemaname || '.' || p.tablename = t), t || ': no policies');
    perform test.ok(not has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger')
                and not has_table_privilege('authenticated', t, 'select,insert,update,delete,truncate,references,trigger'), t || ': nothing for anon or authenticated');
    perform test.ok(not has_table_privilege('service_role', t, 'insert,update,delete,truncate'), t || ': the service role cannot write it');
    perform test.ok(exists (select 1 from public.retention_inventory i where i.tbl = t), t || ': in the retention inventory');
  end loop;
  perform test.ok((select rule = 'period' and via = 'public.waitlist' from public.retention_inventory where tbl = 'public.launch_queue_places'),
                  'launch_queue_places goes with the sign-up (as waitlist_queue does)');
  perform test.ok(exists (select 1 from pg_constraint k where k.conrelid = 'public.launch_queue_places'::regclass and k.contype = 'f'
                          and k.confrelid = 'public.waitlist'::regclass and k.confdeltype = 'c'), 'on delete cascade from waitlist');
  foreach f in array array['public.launch_queue_full()', 'public.launch_queue_note(text[])', 'public.launch_queue_waitlist_row()',
      'public.launch_queue_queue_row()', 'public.launch_queue_hold()', 'public.launch_queue_statement()', 'public.launch_queue_sync()',
      'public.launch_queue_place(uuid)', 'public.launch_queue_hour(timestamptz)', 'public.launch_queue_rebuild()',
      'public.launch_queue_verify(integer)', 'public.launch_queue()']::regprocedure[] loop
    perform test.ok(not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute'), f::text || ': closed to the API');
    perform test.ok((select not p.prosecdef or p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = f), f::text || ': empty search_path if security definer');
  end loop;
  foreach f in array array['public.launch_status(text)', 'public.launch_public_count()']::regprocedure[] loop
    perform test.ok(has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute')
                and has_function_privilege('service_role', f, 'execute'), f::text || ': still open to the public key');
    perform test.ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = f), f::text || ': security definer, empty search_path');
  end loop;
  perform test.ok((select p.provolatile = 'v' from pg_proc p where p.oid = 'public.launch_status(text)'::regprocedure), 'launch_status: still volatile (0049)');
  perform test.ok((select p.proconfig @> array['jit=off'] from pg_proc p where p.oid = 'public.launch_status(text)'::regprocedure)
              and (select p.proconfig @> array['jit=off'] from pg_proc p where p.oid = 'public.launch_queue()'::regprocedure), 'jit off kept (0050)');
end $$;


\echo '--- 4. usage statistics: the hourly cap, summed over shards'
delete from public.analytics_hourly;
create table test.b50 as select jsonb_agg('{"name": "onboarding_start"}'::jsonb) as b from generate_series(1, 50);
create table test.b1 as select '[{"name": "onboarding_start"}]'::jsonb as b;
grant select on test.b50, test.b1 to anon;
create function test.hour_total() returns bigint language sql security definer as
  $$ select coalesce(sum(events), 0) from public.analytics_hourly where hour = date_trunc('hour', now()) $$;
create function test.hour_rows() returns bigint language sql security definer as
  $$ select count(*) from public.analytics_hourly where hour = date_trunc('hour', now()) $$;
create function test.set_hour(shards integer[], counts integer[]) returns void language sql security definer as $$
  delete from public.analytics_hourly where hour = date_trunc('hour', now());
  insert into public.analytics_hourly (hour, shard, events) select date_trunc('hour', now()), s, c from unnest(shards, counts) x(s, c);
$$;
create function test.ingest(n integer) returns integer language plpgsql as $$
begin
  return public.analytics_ingest(gen_random_uuid(), case when n = 50 then (select b from test.b50) else (select b from test.b1) end);
end $$;
grant execute on all functions in schema test to anon, authenticated, service_role;
set role anon;
select test.ok(test.ingest(1) = 1 and test.hour_total() = 1, 'the first batch of the hour counts');
select test.ok(test.ingest(50) = 50 and test.hour_total() = 51 and test.hour_rows() = 1,
  'batches one after another use one row');
reset role;
-- Just under the cap, on one row
select test.set_hour('{0}', '{19950}');
set role anon;
select test.ok(test.ingest(50) = 50 and test.hour_total() = 20000, '19,950 + 50 = 20,000: accepted');
select test.expect_error('select test.ingest(1)', 'too_many_requests', '20,001: refused');
select test.ok(test.hour_total() = 20000, 'a refused batch is not counted');
reset role;
-- Spread over several rows: the cap is on the sum
select test.set_hour('{0,3,7,15}', '{5000,5000,5000,4999}');
set role anon;
select test.ok(test.ingest(1) = 1 and test.hour_total() = 20000, 'four rows summing to 19,999, + 1: accepted');
select test.expect_error('select test.ingest(1)', 'too_many_requests', 'then refused at 20,001');
reset role;
select test.set_hour('{3,7}', '{10000,9951}');
set role anon;
select test.expect_error('select test.ingest(50)', 'too_many_requests', '19,951 over two rows + 50: refused');
select test.ok(test.hour_total() = 19951, 'and not counted');
reset role;
-- At the edge of the fast path (20,000 - 750): both sides counted exactly
select test.set_hour('{5}', '{19200}');
set role anon;
select test.ok(test.ingest(50) = 50 and test.hour_total() = 19250, '19,250: the last total counted without waiting for others');
select test.ok(test.ingest(50) = 50 and test.hour_total() = 19300, '19,300: counted exactly (waits for batches in flight)');
reset role;
-- Two batches in one transaction: the second counts exactly
select test.set_hour('{0}', '{19940}');
set role anon;
select test.expect_error($$ select test.ingest(50) + test.ingest(50) $$, 'too_many_requests', 'two batches in one transaction: 19,990 then 20,040, the second refused, both rolled back');
select test.ok(test.hour_total() = 19940, 'nothing counted');
select test.ok(test.ingest(50) + test.ingest(1) + test.ingest(1) = 52 and test.hour_total() = 19992, 'three batches in one transaction under the cap: all counted');
reset role;
-- Batches at the same time, from other connections (dblink, a contrib extension; skipped where it is missing).
do $$
declare
  b50 text := (select b::text from test.b50);
  ok boolean := true;
  r record;
begin
  begin
    create extension if not exists dblink;
    perform dblink_connect('lq_a', 'dbname=' || current_database());
    perform dblink_connect('lq_b', 'dbname=' || current_database());
    perform dblink_connect('lq_c', 'dbname=' || current_database());
  exception when others then
    raise notice 'skipped (no dblink connection: %): batches at the same time', sqlerrm;
    return;
  end;
  -- A bug here fails the check instead of waiting for ever. This block's own transaction writes nothing, so the other
  -- connections never wait for it; the hour's count is set through a third connection (committed at once).
  perform dblink_exec('lq_a', 'set lock_timeout = ''10s''');
  perform dblink_exec('lq_b', 'set lock_timeout = ''10s''');
  -- Far from the cap: A's batch is in flight (not committed), B's goes on at once in another row.
  perform * from dblink('lq_c', $q$ select test.set_hour('{0}', '{10000}')::text $q$) x(t text);
  perform dblink_exec('lq_a', 'begin');
  perform * from dblink('lq_a', format('select public.analytics_ingest(gen_random_uuid(), %L::jsonb)', b50)) x(n integer);
  perform * from dblink('lq_b', format('select public.analytics_ingest(gen_random_uuid(), %L::jsonb)', b50)) x(n integer);
  perform test.ok(test.hour_total() = 10050 and test.hour_rows() = 2, 'far from the cap: a second batch does not wait for one in flight (another row)');
  perform dblink_exec('lq_a', 'commit');
  perform test.ok(test.hour_total() = 10100, 'both counted');
  -- Near the cap: A counts exactly and holds every row's lock; B waits for A, then counts A in and is refused.
  perform * from dblink('lq_c', $q$ select test.set_hour('{0,5}', '{9920,10000}')::text $q$) x(t text);
  perform dblink_exec('lq_a', 'begin');
  perform * from dblink('lq_a', format('select public.analytics_ingest(gen_random_uuid(), %L::jsonb)', b50)) x(n integer);
  perform dblink_send_query('lq_b', format('select public.analytics_ingest(gen_random_uuid(), %L::jsonb)', b50));
  perform pg_sleep(0.3);
  perform test.ok(dblink_is_busy('lq_b') = 1, 'near the cap: a batch waits for the one in flight (19,970 unseen)');
  perform dblink_exec('lq_a', 'commit');
  begin
    select * into r from dblink_get_result('lq_b') x(n integer);
    ok := false;
  exception when others then
    ok := sqlerrm like '%too_many_requests%';
  end;
  perform * from dblink_get_result('lq_b') x(n integer);   -- the end of the results
  perform test.ok(ok, 'then sees 19,970 and refuses its 50 (20,020), as one counter row did');
  perform test.ok(test.hour_total() = 19970, '19,970 counted');
  perform dblink_disconnect('lq_a');
  perform dblink_disconnect('lq_b');
  perform dblink_disconnect('lq_c');
end $$;

-- The first batch of an hour tidies up
delete from public.analytics_hourly;
insert into public.analytics_hourly (hour, shard, events) values (date_trunc('hour', now()) - interval '3 days', 0, 5), (date_trunc('hour', now()) - interval '3 days', 9, 5);
set role anon;
select test.ok(test.ingest(1) = 1, 'a first batch');
reset role;
select test.ok(not exists (select 1 from public.analytics_hourly where hour < now() - interval '2 days'), 'tidied up the old hourly rows (every shard)');
select test.ok((select array_agg(a.attname::text order by a.attnum) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
                where i.indrelid = 'public.analytics_hourly'::regclass and i.indisprimary) = '{hour,shard}', 'the hourly counter''s key is (hour, shard)');
select test.ok(not has_table_privilege('anon', 'public.analytics_hourly', 'select,insert,update,delete')
  and not has_table_privilege('authenticated', 'public.analytics_hourly', 'select,insert,update,delete'), 'the hourly counter is still closed to the API');
select test.ok(has_function_privilege('anon', 'public.analytics_ingest(uuid, jsonb)', 'execute'), 'the ingest is still open to the public key');

\o
select 'launch_queue_check: all passed' as result;
