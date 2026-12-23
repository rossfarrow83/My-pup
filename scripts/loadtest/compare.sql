-- The answers of the functions the load test's migrations rewrite or re-tune (0050: Insights, the Launch tab, the
-- public count; 0051: the launch queue, launch_status, the public count), on the load test's data, before and after.
-- run.mjs runs: begin; this file; capture('before'); the migration; analyze; capture('after'); compare(); commit.
-- In one transaction now() does not move, so "the last 7 days" and the like are the same instant both times, and
-- nothing else writes in between. compare() raises an error naming every call whose answer changed.
create table if not exists loadtest.outputs (phase text not null, name text not null, answer jsonb, primary key (phase, name));
create table if not exists loadtest.compared (name text primary key, same boolean not null, note text);

create or replace function loadtest.capture(p_phase text) returns integer language plpgsql as $$
declare
  today date := (now() at time zone 'utc')::date;
  n integer := 0;
  k integer;
  calls text[][] := array[
    ['admin_insights_30d', $q$ select public.admin_insights(null, null) $q$],
    ['admin_insights_7d', $q$ select public.admin_insights(((now() at time zone 'utc')::date - 6), null) $q$],
    ['admin_insights_year', $q$ select public.admin_insights(((now() at time zone 'utc')::date - 364), null) $q$],
    ['admin_insights_old_window', $q$ select public.admin_insights(((now() at time zone 'utc')::date - 200), ((now() at time zone 'utc')::date - 150)) $q$],
    ['admin_launch_overview', $q$ select public.admin_launch_overview() $q$],
    ['launch_public_count', $q$ select to_jsonb(public.launch_public_count()) $q$],
    ['launch_status_sample', $q$ select jsonb_agg(public.launch_status(loadtest.wkey(i)) order by i) from generate_series(1, 400, 7) i $q$],
    ['launch_status_spread', $q$ select jsonb_agg(public.launch_status(loadtest.wkey(i)) order by i) from generate_series(401, 50000, 997) i $q$],
    ['launch_queue', $q$ select jsonb_agg(to_jsonb(q) order by q.place) from public.launch_queue() q $q$],
    ['admin_pilot_report', $q$ select public.admin_pilot_report() $q$],
    ['pilot_snapshot_current', $q$ select public.pilot_snapshot_current() $q$],
    ['admin_pilot_snapshots', $q$ select public.admin_pilot_snapshots() $q$],
    ['email_reminder_candidates', $q$ select jsonb_agg(to_jsonb(r) order by r.user_id) from public.email_reminder_candidates() r $q$],
    ['retention_dry_run', $q$ select public.retention_run_core(true, 'admin') - 'run_id' $q$]];
  ans jsonb;
begin
  perform set_config('request.jwt.claim.sub', loadtest.uid(1)::text, true);   -- the load test's admin account
  for k in 1 .. array_length(calls, 1) loop
    execute calls[k][2] into ans;
    insert into loadtest.outputs values (p_phase, calls[k][1], ans);
    n := n + 1;
  end loop;
  -- The segment tables: 0047's three calls before; after, both those and 0050's one-pass function, which must match.
  foreach k in array array[29, 6, 364] loop
    if p_phase = 'before' or to_regprocedure('public.analytics_segments_all(date, date)') is null then
      ans := jsonb_build_object('species', public.analytics_segments(today - k, today, 'species'),
        'place', public.analytics_segments(today - k, today, 'place'), 'locale', public.analytics_segments(today - k, today, 'locale'));
    else
      execute 'select public.analytics_segments_all($1, $2)' into ans using today - k, today;
    end if;
    insert into loadtest.outputs values (p_phase, 'segments_' || k, ans);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function loadtest.compare() returns integer language plpgsql as $$
declare
  bad text;
begin
  delete from loadtest.compared;
  insert into loadtest.compared (name, same, note)
  select b.name, a.answer is not distinct from b.answer,
         case when a.answer is null and b.answer is not null then 'no answer after' when a.answer is distinct from b.answer then 'differs' end
  from loadtest.outputs b left join loadtest.outputs a on a.name = b.name and a.phase = 'after' where b.phase = 'before';
  select string_agg(name || ' (' || note || ')', ', ' order by name) into bad from loadtest.compared where not same;
  if bad is not null then raise exception 'answers changed: %', bad; end if;
  -- Not trivially equal: the calls must have had something to say.
  if exists (select 1 from loadtest.outputs where phase = 'before' and (answer is null or answer = '[]'::jsonb) and name not in ('email_reminder_candidates')) then
    raise exception 'a compared call answered nothing: %', (select string_agg(name, ', ') from loadtest.outputs where phase = 'before' and (answer is null or answer = '[]'::jsonb));
  end if;
  return (select count(*) from loadtest.compared);
end $$;
