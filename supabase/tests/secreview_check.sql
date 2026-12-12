-- Security review of migrations 0030 to 0039 (docs/security-review.md, findings 25 and on; migration 0040_secreview.sql),
-- on a local PostgreSQL with Supabase's default privileges. Run with supabase/tests/run.sh. Every check raises an error
-- when it fails, so the script stops at the first problem.
--
--   #26 council dashboards: a count hidden as "fewer than 5" could be worked out by subtracting the months (or the
--       invite links) shown from the total.

\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\set ADM '5e000000-0000-4000-8000-0000000000ad'
\set CO  '5e000000-0000-4000-8000-000000000001'
\set ORG '5e100000-0000-4000-8000-000000000001'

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
create function test.as_user(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false) $$;
-- What subtracting the parts shown from the total gives: null when nothing is hidden or the total is hidden itself,
-- else the number of people in the hidden parts together. It must never be 1 to 4.
create function test.rest(total jsonb, parts jsonb) returns integer language sql immutable as $$
  select case when total = 'null'::jsonb or not exists (select 1 from jsonb_array_elements(parts) p where p = 'null'::jsonb) then null
              else (total #>> '{}')::integer - coalesce((select sum((p #>> '{}')::integer) from jsonb_array_elements(parts) p where p <> 'null'::jsonb), 0)::integer end
$$;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email) values (:'ADM', 'ada@example.test'), (:'CO', 'cora@example.test');
insert into public.admin_users (user_id, role, note) values (:'ADM', 'admin', 'Test admin');


\echo '--- #26 council dashboards: hidden counts cannot be worked out from the total'
-- A verified council with Cora as staff, two invite links and 58 people linked: 5 in each of the last 11 months before
-- this one and 3 this month; 56 through the library link, 2 through a link made for one street. 7 finished the 10
-- stops: 5 in one month and 2 in the next.
insert into public.partner_orgs (id, name, type, area, created_by, verification) values (:'ORG', 'Exampleshire Council', 'council', 'Exampleshire', :'CO', 'verified');
update public.partner_orgs set verification = 'verified' where id = :'ORG';   -- (a new organisation starts pending)
insert into public.partner_members (org_id, user_id, role, display_name) values (:'ORG', :'CO', 'owner', 'Cora');
insert into public.council_orgs (org_id, kind) values (:'ORG', 'council');
insert into public.council_codes (code, org_id, label, created_at) values ('LIBRARY222', :'ORG', 'Library', now() - interval '2 days'), ('ONESTREET2', :'ORG', 'Acacia Avenue', now() - interval '1 day');
insert into auth.users (id, email) select ('5e200000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'p' || g || '@example.test' from generate_series(1, 58) g;
-- month index 0 is this month, 1 last month ... 11: 3 people this month, 5 in each earlier month
insert into public.council_links (org_id, user_id, code, linked_at, finished_at)
  select :'ORG', ('5e200000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, case when g <= 2 then 'ONESTREET2' else 'LIBRARY222' end,
         date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London' + interval '1 hour'
           - make_interval(months => case when g <= 3 then 0 else 1 + (g - 4) / 5 end),
         case when g between 4 and 8 then date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London' - interval '1 month' + interval '2 days'
              when g between 9 and 10 then date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London' + interval '2 hours' end
  from generate_series(1, 58) g;

set role authenticated;
select test.as_user(:'CO');
create temporary table cdash as select public.council_dashboard(:'ORG') as j;
create temporary table ccodes as select public.council_codes(:'ORG') as j;
select test.ok((select (j #>> '{totals,started}')::int = 58 and (j #>> '{totals,finished}')::int = 7 from cdash), 'the totals are shown (58 linked, 7 finished)');
select test.ok((select j -> 'months' -> 11 -> 'started' = 'null'::jsonb from cdash), 'this month''s 3 are hidden ("fewer than 5")');
select test.ok((select coalesce(test.rest(j #> '{totals,started}', jsonb_path_query_array(j, '$.months[*].started')), 0) not between 1 and 4 from cdash),
  'the months shown cannot be subtracted from the total to give the hidden 3 (started)');
select test.ok((select coalesce(test.rest(j #> '{totals,finished}', jsonb_path_query_array(j, '$.months[*].finished')), 0) not between 1 and 4 from cdash),
  'nor the hidden 2 who finished');
select test.ok((select bool_and(coalesce(test.rest(j #> array['totals', k], jsonb_path_query_array(j, ('$.months[*].' || k)::jsonpath)), 0) not between 1 and 4)
                from cdash, unnest(array['started', 'finished', 'passed', 'certificates']) k), 'nor anything hidden in any column');
select test.ok((select (select count(*) from jsonb_array_elements(j -> 'months') m where m -> 'started' <> 'null'::jsonb) >= 10 from cdash),
  'and no more is hidden than needed (one more month at most)');
select test.ok((select coalesce(test.rest(d.j #> '{totals,started}', jsonb_path_query_array(c.j, '$[*].linked')), 0) not between 1 and 4 from cdash d, ccodes c),
  'the invite links shown cannot be subtracted from the total to give the 2 who linked through the one-street link');
select test.ok((select bool_and(x.started is null or x.started >= 5) from public.council_export(:'ORG') x)
               and (select count(*) filter (where x.started is null) from public.council_export(:'ORG') x where x.period <> 'total')
                   = (select count(*) from cdash, jsonb_array_elements(j -> 'months') m where m -> 'started' = 'null'::jsonb),
  'the CSV hides exactly what the dashboard hides');
reset role;

\echo 'secreview: all checks passed'
