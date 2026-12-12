-- Trial Run: fixes from the security review of 0030 to 0039 (docs/security-review.md, findings 25 and on). Run after
-- 0001 to 0039. No new table and no new flag: each change is inside a function a feature already has, and with nobody
-- using that feature nothing changes. Checked by supabase/tests/secreview_check.sql.


-- ---------------------------------------------------------------------------------------------------
-- #26 Council dashboards (0035): a hidden count could be worked out from the total
-- ---------------------------------------------------------------------------------------------------
-- council_dashboard() showed the totals next to the 12 months, and council_codes() the people per invite link, with every
-- count under 5 as null. When only a little was hidden, subtracting the months (or links) shown from the total gave it
-- back: 5 people in each of 11 months and a total of 58 says 3 linked this month; an invite link made for one street,
-- next to the library's, gave its 2 back the same way. Now, whenever the parts hidden would add up to 1 to 4 people,
-- the smallest part still shown is hidden too, until they add up to 5 or more (a primary and secondary suppression,
-- as the research export does). Hidden parts that add up to 0 stay as they are: that says only that nobody is there.

-- The parts as the dashboard may show them: each under 5 (zero too) is null, then, while what is hidden adds up to 1 to
-- 4 out of p_total, the smallest part still shown (the first of equals) is hidden too.
create or replace function public.council_hide_parts(p_parts bigint[], p_total bigint)
returns integer[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  shown integer[] := array[]::integer[];
  rest bigint;
  pick integer;
begin
  for i in 1 .. coalesce(cardinality(p_parts), 0) loop
    shown := shown || case when coalesce(p_parts[i], 0) < 5 then null else p_parts[i]::integer end;
  end loop;
  loop
    exit when array_position(shown, null) is null;   -- nothing hidden
    rest := coalesce(p_total, 0) - coalesce((select sum(x) from unnest(shown) x), 0);
    exit when rest <= 0 or rest >= 5;
    pick := null;
    for i in 1 .. cardinality(shown) loop
      if shown[i] is not null and (pick is null or shown[i] < shown[pick]) then pick := i; end if;
    end loop;
    exit when pick is null;
    shown[pick] := null;
  end loop;
  return shown;
end;
$$;

-- 0035's function, the same answer, with the months of each count passed through council_hide_parts.
create or replace function public.council_dashboard(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  first_month date := (date_trunc('month', now() at time zone 'Europe/London') - interval '11 months')::date;
  m text := 'Europe/London';
  ms date[];
  k text;
  raw bigint[];
  total bigint;
  cols jsonb := '{}'::jsonb;
  totals jsonb := '{}'::jsonb;
begin
  perform public.council_require(p_org, 'council', true);
  select array_agg(g.d order by g.d) into ms
    from (select generate_series(first_month::timestamp, (first_month + interval '11 months')::timestamp, interval '1 month')::date as d) g;
  foreach k in array array['started', 'finished', 'passed', 'certificates'] loop
    select array_agg((select count(*) from public.council_links l
                      where l.org_id = p_org
                        and date_trunc('month', (case k when 'started' then l.linked_at when 'finished' then l.finished_at
                                                        when 'passed' then l.passed_at else l.certificate_at end) at time zone m)::date = d.d)
                     order by d.d)
      into raw from unnest(ms) d(d);
    select count(*) into total from public.council_links l
      where l.org_id = p_org and (case k when 'started' then l.linked_at when 'finished' then l.finished_at
                                         when 'passed' then l.passed_at else l.certificate_at end) is not null;
    cols := cols || jsonb_build_object(k, to_jsonb(public.council_hide_parts(raw, total)));
    totals := totals || jsonb_build_object(k, public.council_small(total));
  end loop;
  return jsonb_build_object(
    'totals', totals,
    'months', (select jsonb_agg(jsonb_build_object('month', to_char(ms[i], 'YYYY-MM'),
                 'started', cols -> 'started' -> (i - 1), 'finished', cols -> 'finished' -> (i - 1),
                 'passed', cols -> 'passed' -> (i - 1), 'certificates', cols -> 'certificates' -> (i - 1)) order by i)
               from generate_series(1, cardinality(ms)) i));
end;
$$;

-- 0035's function, the same answer, with the people per invite link passed through council_hide_parts against everyone
-- linked to the council.
create or replace function public.council_codes(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ks public.council_codes[];
  raw bigint[];
  shown integer[];
begin
  perform public.council_require(p_org, 'council', false);
  select array_agg(k order by k.created_at desc, k.code) into ks from public.council_codes k where k.org_id = p_org;
  if ks is null then return '[]'::jsonb; end if;
  select array_agg((select count(*) from public.council_links l where l.code = (ks[i]).code) order by i) into raw from generate_series(1, cardinality(ks)) i;
  shown := public.council_hide_parts(raw, (select count(*) from public.council_links l where l.org_id = p_org));
  return (select jsonb_agg(jsonb_build_object('code', (ks[i]).code, 'label', (ks[i]).label, 'created_at', (ks[i]).created_at,
            'expires_at', (ks[i]).expires_at, 'revoked_at', (ks[i]).revoked_at, 'linked', shown[i]) order by i)
          from generate_series(1, cardinality(ks)) i);
end;
$$;

revoke execute on function public.council_hide_parts(bigint[], bigint) from public, anon, authenticated;
