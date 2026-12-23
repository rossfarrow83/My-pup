-- Load test harness (scripts/loadtest/run.mjs loads it after seed.sql). A THROWAWAY local database only.
--
-- loadtest.cases lists the calls a busy launch day makes, each as the role that makes it (anon for the public key,
-- authenticated for a signed-in person, service_role for the Workers, postgres for pg_cron jobs) and as a random
-- person of the right kind. loadtest.run_once(case, phase) picks fresh arguments (outside the timing), becomes that
-- person, times one call with clock_timestamp() and keeps the time in loadtest.timings. Calls that write are undone
-- afterwards (a savepoint is rolled back), so every phase sees exactly the same data and the before/after timings
-- compare like with like; the writes still happen, with their index updates, triggers and locks, before the undo.
\set ON_ERROR_STOP on

create or replace function loadtest.rnd(n integer) returns integer language sql volatile as
  $$ select 1 + floor(random() * greatest(n, 1))::integer $$;

-- Pools of real values to pick from (waitlist keys and tokens, running trials).
create table loadtest.pool_confirmed as
  select row_number() over (order by i) as n, i from loadtest.sizes s, generate_series(1, s.waitlist) i
  join public.waitlist w on w.id = loadtest.wid(i) where w.confirmed_at is not null;
create table loadtest.pool_unconfirmed as
  select row_number() over (order by i) as n, i from loadtest.sizes s, generate_series(1, s.waitlist) i
  join public.waitlist w on w.id = loadtest.wid(i) where w.confirmed_at is null;
create table loadtest.pool_trials as
  select row_number() over (order by t.created_at, t.id) as n, t.id, t.household_id, t.members, t.seq,
         to_char(t.starts_at + interval '3 days', 'YYYY-MM-DD') || '-train3' as due_moment
  from public.live_trials t where t.status = 'running';
create table loadtest.pool_households as
  select row_number() over (order by h.id) as n, h.id, i.code
  from public.households h join public.household_invites i on i.household_id = h.id and i.used_at is null;
create or replace function loadtest.pick_confirmed() returns integer language sql volatile as
  $$ select p.i from loadtest.pool_confirmed p where p.n = (select loadtest.rnd(count(*)::integer) from loadtest.pool_confirmed) $$;
create or replace function loadtest.pick_unconfirmed() returns integer language sql volatile as
  $$ select p.i from loadtest.pool_unconfirmed p where p.n = (select loadtest.rnd(count(*)::integer) from loadtest.pool_unconfirmed) $$;
create or replace function loadtest.pick_trial() returns loadtest.pool_trials language sql volatile as
  $$ select p from loadtest.pool_trials p where p.n = (select loadtest.rnd(count(*)::integer) from loadtest.pool_trials) $$;
create or replace function loadtest.pick_invite() returns loadtest.pool_households language sql volatile as
  $$ select p from loadtest.pool_households p where p.n = (select loadtest.rnd(count(*)::integer) from loadtest.pool_households) $$;
-- A typical batch of usage statistics from the app (20 events).
create table loadtest.sample_batch as select jsonb_agg(e) as batch from (
  select jsonb_build_object('name', 'sim_decision', 'props', jsonb_build_object('id', 'd1', 'grade', 'good', 'seconds', 4, 'expired', false),
                            'species', 'dog', 'place', 'eng', 'locale', 'en') as e from generate_series(1, 16)
  union all select '{"name": "app_opened", "props": {"days": 0}, "species": "dog", "place": "eng", "locale": "en"}'::jsonb
  union all select '{"name": "lesson_completed", "props": {"lesson": 3}, "species": "dog", "place": "eng", "locale": "en"}'::jsonb
  union all select '{"name": "stop_completed", "props": {"stop": 2}, "species": "dog", "place": "eng", "locale": "en"}'::jsonb
  union all select '{"name": "sim_mark", "props": {"result": "hit", "timingAssist": false}}'::jsonb) x;

-- area: where on launch day the call comes from. role: who makes it. pick: a SELECT list giving text[] (element 1 is
-- the person, or null), worked out before the timing. stmt: the call, with $1 the text[]. writes: undo afterwards.
-- repeats: how many timed calls (the runner can scale them). The admin cases are the console's tabs.
create table loadtest.cases (
  ord serial, name text primary key, area text not null, role text not null, pick text not null, stmt text not null,
  writes boolean not null default false, repeats integer not null default 100, note text);

insert into loadtest.cases (name, area, role, pick, stmt, writes, repeats, note) values
-- The launch page (public key)
('launch_join', 'launch page', 'anon',
 $$ array[null, md5(random()::text), loadtest.code(loadtest.rnd((select waitlist from loadtest.sizes)), 10)] $$,
 $$ select public.launch_join(jsonb_build_object('email', 'new' || $1[2] || '@example.test', 'first_name', 'New', 'marketing_consent', true,
      'consent_wording', 'Load test wording', 'invite', $1[3], 'campaign_consent', 'analytics', 'campaign', '{"source": "instagram"}'::jsonb)) $$,
 true, 200, 'sign-up with a friend''s invite code and a campaign tag'),
('launch_confirm', 'launch page', 'anon', $$ array[null, loadtest.wtoken(loadtest.pick_unconfirmed())] $$,
 $$ select public.launch_confirm($1[2]) $$, true, 200, 'the confirmation link'),
('launch_status', 'launch page', 'anon', $$ array[null, loadtest.wkey(loadtest.pick_confirmed())] $$,
 $$ select public.launch_status($1[2]) $$, true, 60, 'place in the queue (0049: the queue once per call, 30 calls a minute per sign-up)'),
('launch_status_unconfirmed', 'launch page', 'anon', $$ array[null, loadtest.wkey(loadtest.pick_unconfirmed())] $$,
 $$ select public.launch_status($1[2]) $$, false, 200, 'place in the queue before confirming'),
('launch_public_count', 'launch page', 'anon', $$ array[null] $$, $$ select public.launch_public_count() $$, false, 100, 'the counter on the page'),
('verify_certificate', 'public pages', 'anon', $$ array[null, loadtest.code(loadtest.rnd((select certificates from loadtest.sizes)), 12)] $$,
 $$ select * from public.verify_certificate($1[2]) $$, false, 200, 'certificate check'),
('analytics_ingest', 'app', 'anon', $$ array[null, gen_random_uuid()::text, (select b.batch::text from loadtest.sample_batch b)] $$,
 $$ select public.analytics_ingest($1[2]::uuid, $1[3]::jsonb) $$, true, 200, 'a batch of 20 usage events'),
-- The app, signed in
('progress_load', 'app', 'authenticated', $$ array[loadtest.uid(loadtest.rnd((select users from loadtest.sizes)))::text] $$,
 $$ select state, updated_at from public.progress where user_id = $1[1]::uuid $$, false, 300, 'PostgREST select, row-level security'),
('progress_save', 'app', 'authenticated',
 $$ array[loadtest.uid(loadtest.rnd((select users from loadtest.sizes)))::text, (select p.state::text from public.progress p where p.user_id = loadtest.uid(7))] $$,
 $$ insert into public.progress (user_id, state, client_version) values ($1[1]::uuid, $1[2]::jsonb, 3)
    on conflict (user_id) do update set state = excluded.state, client_version = excluded.client_version returning updated_at $$,
 true, 300, 'PostgREST upsert of a ~5 KB save'),
('profile_load', 'app', 'authenticated', $$ array[loadtest.uid(loadtest.rnd((select users from loadtest.sizes)))::text] $$,
 $$ select first_name, adult_confirmed, nation, plans_when from public.profiles where id = $1[1]::uuid $$, false, 200, null),
('entitlements_load', 'app', 'authenticated', $$ array[loadtest.uid(loadtest.rnd((select users from loadtest.sizes)))::text] $$,
 $$ select pass, source, granted_at from public.entitlements where revoked_at is null $$, false, 200, 'no user filter: row-level security does it'),
('household_pass_for_me', 'app', 'authenticated', $$ array[loadtest.uid(loadtest.rnd(3 * (select households from loadtest.sizes)))::text] $$,
 $$ select public.household_pass_for_me() $$, false, 200, null),
('household_mine', 'household sync', 'authenticated', $$ array[loadtest.uid(loadtest.rnd(3 * (select households from loadtest.sizes)))::text] $$,
 $$ select m.household_id, m2.user_id, m2.display_name, m2.role from public.household_members m
      join public.household_members m2 on m2.household_id = m.household_id where m.user_id = $1[1]::uuid $$, false, 200, 'cloud.js: my households and their members'),
('create_household', 'household sync', 'authenticated', $$ array[loadtest.uid(loadtest.rnd((select users from loadtest.sizes)))::text] $$,
 $$ select public.create_household('Load test home', 'Me') $$, true, 100, null),
('accept_invite', 'household sync', 'authenticated',
 $$ array[(select loadtest.uid(round(z.users * 0.7)::integer + loadtest.rnd(round(z.users * 0.1)::integer)) from loadtest.sizes z)::text, (loadtest.pick_invite()).code] $$,
 $$ select * from public.accept_invite($1[2], 'Joiner') $$, true, 100, null),
('live_load', 'household sync', 'authenticated',
 $$ (select array[t.members[loadtest.rnd(3)]::text, t.household_id::text] from loadtest.pick_trial() t) $$,
 $$ select public.live_load($1[2]::uuid) $$, true, 200, 'opening the shared trial'),
('live_since', 'household sync', 'authenticated',
 $$ (select array[t.members[loadtest.rnd(3)]::text, t.id::text, greatest(t.seq - 5, 0)::text] from loadtest.pick_trial() t) $$,
 $$ select public.live_since($1[2]::uuid, $1[3]::bigint) $$, false, 300, 'catching up after a Realtime message'),
('live_act', 'household sync', 'authenticated',
 $$ (select array[t.members[loadtest.rnd(3)]::text, t.id::text, t.due_moment, 'ltact-' || md5(random()::text)] from loadtest.pick_trial() t) $$,
 $$ select public.live_act($1[2]::uuid, 'moment', $1[3], '{"opt": 1}'::jsonb, 'ltdevice01', $1[4]) $$, true, 200, 'ticking off a moment'),
('issue_certificate', 'certificate', 'authenticated', $$ array[loadtest.uid(loadtest.rnd((select certificates from loadtest.sizes)))::text] $$,
 $$ select public.issue_certificate('Person', 'england', '{}'::jsonb) $$, true, 100, null),
('start_test_attempt', 'certificate', 'authenticated', $$ array[loadtest.uid(loadtest.rnd((select users from loadtest.sizes)))::text] $$,
 $$ select public.start_test_attempt('dog', null) $$, true, 100, null),
('queue_email_welcome', 'app', 'authenticated', $$ array[loadtest.uid(loadtest.rnd((select users from loadtest.sizes)))::text] $$,
 $$ select public.queue_email('welcome', null, null, 'en') $$, true, 100, null),
('referral_my_link', 'app', 'authenticated', $$ array[loadtest.uid(loadtest.rnd((select users from loadtest.sizes)))::text] $$,
 $$ select public.referral_my_link(null) $$, true, 100, null),
('referral_accept', 'app', 'authenticated',
 $$ array[loadtest.uid(loadtest.rnd((select users from loadtest.sizes)))::text, loadtest.code(loadtest.rnd(100), 10, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'), md5(random()::text)] $$,
 $$ select public.referral_accept($1[2], $1[3]) $$, true, 100, null),
('pilot_me', 'pilot', 'authenticated',
 $$ array[loadtest.uid(round((select users from loadtest.sizes) * 0.4)::integer + loadtest.rnd((select pilot_members from loadtest.sizes)))::text] $$,
 $$ select public.pilot_me() $$, false, 200, null),
('pilot_send_feedback', 'pilot', 'authenticated',
 $$ array[loadtest.uid(round((select users from loadtest.sizes) * 0.4)::integer + loadtest.rnd((select pilot_members from loadtest.sizes)))::text, gen_random_uuid()::text] $$,
 $$ select public.pilot_send_feedback($1[2]::uuid, 'Load test feedback', 4, '{"screen": "road"}'::jsonb, null) $$, true, 100, null),
('list_meetups', 'app', 'authenticated', $$ array[loadtest.uid(loadtest.rnd((select users from loadtest.sizes)))::text, 'Area ' || loadtest.rnd(60)] $$,
 $$ select count(*) from public.list_meetups($1[2]) $$, false, 100, null),
('export_my_data', 'account', 'authenticated', $$ array[loadtest.uid(loadtest.rnd(3 * (select households from loadtest.sizes)))::text] $$,
 $$ select octet_length(public.export_my_data()::text) $$, false, 20, 'download my data'),
('delete_my_account', 'account', 'authenticated', $$ array[loadtest.uid(loadtest.rnd(3 * (select trials_running from loadtest.sizes)))::text] $$,
 $$ select public.delete_my_account() $$, true, 20, 'someone in a running household trial'),
-- The Workers (service role), every minute
('email_claim_due', 'workers', 'service_role', $$ array[null] $$,
 $$ select count(*) from public.email_claim_due(25) $$, true, 50, 'the email Worker, every minute'),
('live_push_due', 'workers', 'service_role', $$ array[null] $$,
 $$ select count(*) from public.live_push_due(now()) $$, false, 50, 'the push Worker, every minute'),
-- The admin console (admin account)
('admin_insights_30d', 'admin', 'authenticated', $$ array[loadtest.uid(1)::text] $$,
 $$ select octet_length(public.admin_insights(null, null)::text) $$, false, 7, 'Insights, the default 30 days'),
('admin_insights_year', 'admin', 'authenticated', $$ array[loadtest.uid(1)::text] $$,
 $$ select octet_length(public.admin_insights(((now() at time zone 'utc')::date - 364), null)::text) $$, false, 3, 'Insights over a year'),
('admin_pilot_report', 'admin', 'authenticated', $$ array[loadtest.uid(1)::text] $$,
 $$ select octet_length(public.admin_pilot_report()::text) $$, false, 10, 'Pilot report'),
('admin_take_pilot_snapshot', 'admin', 'authenticated', $$ array[loadtest.uid(1)::text] $$,
 $$ select public.admin_take_pilot_snapshot('load test') $$, true, 7, 'pilot snapshot (also the weekly job)'),
('admin_pilot_snapshots', 'admin', 'authenticated', $$ array[loadtest.uid(1)::text] $$,
 $$ select octet_length(public.admin_pilot_snapshots()::text) $$, false, 20, 'Pilot trends'),
('admin_pilot_surveys', 'admin', 'authenticated', $$ array[loadtest.uid(1)::text] $$,
 $$ select octet_length(public.admin_pilot_surveys(null)::text) $$, false, 10, 'unchanged here: 0049 owns it'),
('admin_pilot_feedback', 'admin', 'authenticated', $$ array[loadtest.uid(1)::text] $$,
 $$ select octet_length(public.admin_pilot_feedback(null, 50)::text) $$, false, 20, null),
('admin_launch_overview', 'admin', 'authenticated', $$ array[loadtest.uid(1)::text] $$,
 $$ select octet_length(public.admin_launch_overview()::text) $$, true, 5, 'Launch tab'),
('admin_retention_dry_run', 'admin', 'authenticated', $$ array[loadtest.uid(1)::text] $$,
 $$ select public.admin_retention_dry_run('load test') -> 'items' $$, true, 5, 'retention dry run'),
-- Daily jobs (pg_cron or a Worker's daily run)
('email_reminder_candidates', 'daily jobs', 'service_role', $$ array[null] $$,
 $$ select count(*) from public.email_reminder_candidates() $$, false, 5, 'the email Worker, daily'),
('lifecycle_queue_due', 'daily jobs', 'service_role', $$ array[null] $$,
 $$ select public.lifecycle_queue_due() $$, true, 5, 'lifecycle emails, daily'),
('retention_run', 'daily jobs', 'postgres', $$ array[null] $$,
 $$ with s as (update public.retention_control set retention_enabled = true where id returning 1)
    select (select count(*) from s), public.retention_run_core(false, 'database') -> 'items' $$, true, 3,
 'a real (deleting) run with the default periods; undone afterwards');

-- pgbench's usage statistics script: the ingest as the app calls it, after bench_reset(), which puts the hour's count
-- of the hourly cap of 20,000 events (0014) back to zero when it nears the cap, or the cap would turn the rest of the
-- run into cheap refusals. The reset is a statement (a transaction) of its own, and since 0051 (the hour's count in up
-- to 16 rows, each guarded by a lock the ingest takes first) it takes those locks as an exact count does: all of them,
-- in order, holding none before, so it neither waits for a row held by a batch that waits for it nor deadlocks.
create or replace function loadtest.bench_reset() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select coalesce(sum(h.events), 0) from public.analytics_hourly h where h.hour = date_trunc('hour', now())) > 15000 then
    if exists (select 1 from information_schema.columns c
               where c.table_schema = 'public' and c.table_name = 'analytics_hourly' and c.column_name = 'shard') then
      for i in 0 .. 15 loop perform pg_advisory_xact_lock(hashtext('trialrun.analytics_hourly'), i); end loop;
    end if;
    update public.analytics_hourly h set events = 0 where h.hour = date_trunc('hour', now());
  end if;
end $$;
create or replace function loadtest.bench_ingest(p_install uuid, p_events jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  return public.analytics_ingest(p_install, p_events);
end $$;

create table loadtest.timings (
  phase text not null, name text not null, ms double precision, error text, at timestamptz not null default clock_timestamp());

-- One timed call. Returns the milliseconds (null when it failed; the error is kept).
create or replace function loadtest.run_once(p_name text, p_phase text) returns double precision
language plpgsql as $$
declare
  c loadtest.cases;
  p text[];
  t0 timestamptz;
  ms double precision;
  err text;
begin
  select * into c from loadtest.cases where name = p_name;
  if not found then raise exception 'no such case %', p_name; end if;
  execute 'select ' || c.pick into p;
  begin
    perform set_config('request.jwt.claim.sub', coalesce(p[1], ''), true);
    perform set_config('request.jwt.claim.role', c.role, true);
    perform set_config('request.jwt.claims', json_build_object('sub', p[1], 'role', c.role)::text, true);
    if c.role <> 'postgres' then execute format('set local role %I', c.role); end if;
    t0 := clock_timestamp();
    execute c.stmt using p;
    ms := extract(epoch from clock_timestamp() - t0) * 1000;
    if c.writes then raise exception 'loadtest_undo'; end if;
    reset role;
  exception when others then
    if sqlerrm = 'loadtest_undo' then
      null;   -- the writes are undone; ms stays
    else
      ms := null;
      err := sqlerrm;
    end if;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  insert into loadtest.timings (phase, name, ms, error) values (p_phase, p_name, ms, err);
  return ms;
end $$;

-- The summary of a phase: calls, errors, p50, p95, max, mean (milliseconds).
create or replace function loadtest.summary(p_phase text)
returns table (ord integer, name text, area text, calls bigint, errors bigint, p50 numeric, p95 numeric, max numeric, mean numeric, sample_error text)
language sql as $$
  select c.ord, c.name, c.area, count(t.*), count(t.error),
         round(percentile_cont(0.5) within group (order by t.ms)::numeric, 2),
         round(percentile_cont(0.95) within group (order by t.ms)::numeric, 2),
         round(max(t.ms)::numeric, 2), round(avg(t.ms)::numeric, 2), min(t.error)
  from loadtest.cases c left join loadtest.timings t on t.name = c.name and t.phase = p_phase
  group by c.ord, c.name, c.area order by c.ord
$$;
