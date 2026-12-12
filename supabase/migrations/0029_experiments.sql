-- Trial Run: experiments (A/B tests; experiments flag; docs/experiments.md). Runs after 0014 (usage statistics: it
-- adds one event to analytics_catalogue and reads analytics_events) and 0005 (admin roles). Nothing else depends on it.
--
-- What this creates
--   experiment_exposure        one more usage statistics event: the first time someone who agreed to usage statistics
--                              is shown a point in a running experiment, with the experiment's id and their variant
--                              (short codes from the app; never text, never an account)
--   admin_experiment_results() the admin console's Experiments section under Insights (admins only): per variant, the
--                              installs exposed and how many of them then sent the primary metric event
--
-- Privacy
--   Exposures are usage statistics like any other: only from people who agreed, under the random install id, deleted
--   on withdrawal (analytics_forget) and after 13 months (analytics_purge), never linked to an account. The results
--   are counts per variant; no install id leaves the function.
--
-- How a conversion is counted
--   An install converts if it sent the metric event on or after the UTC day of its first exposure, up to p_to. Only
--   the day is stored (no time of day, 0014), so an event earlier on the exposure day counts as well. That adds the
--   same noise to every variant (it does not favour one) and makes the rates a little higher than the truth: compare
--   the variants with each other, never with a rate from elsewhere. An install recorded in two variants of the same
--   experiment (which the app never does) is left out and counted in "mixed".

-- The event (www/js/app/features/analytics/catalogue.js and docs/analytics.md list it too).
insert into public.analytics_catalogue (event, props) values
  ('experiment_exposure', '{"experiment":"id","variant":"id"}')
on conflict (event) do update set props = excluded.props;

-- Counts for one experiment between two dates (UTC days, both included; at most 400 days). Errors: not_signed_in,
-- not_admin, invalid_input (a bad id, dates, or a metric that is not in the catalogue).
create or replace function public.admin_experiment_results(p_experiment text, p_metric text, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  perform public.require_admin('admin');
  if p_experiment is null or p_experiment !~ '^[a-z0-9][a-z0-9-]{2,39}$' or p_metric is null or p_metric = 'experiment_exposure'
     or not exists (select 1 from public.analytics_catalogue c where c.event = p_metric)
     or p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then
    raise exception 'invalid_input';
  end if;
  with exposed as (
    select e.install_id, min(e.day) as day, min(e.props ->> 'variant') as variant, count(distinct e.props ->> 'variant') as n
    from public.analytics_events e
    where e.event = 'experiment_exposure' and e.props ->> 'experiment' = p_experiment and e.day between p_from and p_to
    group by e.install_id),
  one as (select * from exposed where n = 1),
  per as (
    select o.variant, count(*)::integer as exposed,
           count(*) filter (where exists (select 1 from public.analytics_events m
             where m.install_id = o.install_id and m.event = p_metric and m.day >= o.day and m.day <= p_to))::integer as converted
    from one o group by o.variant)
  select jsonb_build_object(
    'experiment', p_experiment, 'metric', p_metric, 'from', p_from, 'to', p_to,
    'mixed', (select count(*)::integer from exposed where n > 1),
    'variants', coalesce((select jsonb_agg(jsonb_build_object('variant', p.variant, 'exposed', p.exposed, 'converted', p.converted)
                                  order by (p.variant = 'control') desc, p.variant) from per p), '[]'::jsonb))
  into out;
  return out;
end;
$$;

revoke execute on function public.admin_experiment_results(text, text, date, date) from public, anon, authenticated;
-- It checks admin_users itself (admin role only).
grant execute on function public.admin_experiment_results(text, text, date, date) to authenticated;
