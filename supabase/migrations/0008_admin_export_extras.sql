-- 0008: the admin console's subject access export and waitlist view now include the email and insurer records
-- that 0006 and 0007 added. Run after 0007.
--
-- admin_export_user keeps its checks and logging: the original body is renamed to admin_export_user_core (callable by
-- nobody through the API) and a wrapper adds two sections:
--   'emails'    : email_export_for (preferences, queued and sent emails, suppression, events)
--   'insurance' : insurer_export_for (consents with their exact wording, leads and withdrawals)
-- admin_waitlist adds confirmed_at (double opt-in).

alter function public.admin_export_user(uuid, text) rename to admin_export_user_core;
revoke execute on function public.admin_export_user_core(uuid, text) from public, anon, authenticated;

create or replace function public.admin_export_user(p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  out := public.admin_export_user_core(p_user, p_reason);   -- checks admin, requires a reason, writes the audit log
  return out || jsonb_build_object(
    'emails', coalesce(public.email_export_for(p_user), '{}'::jsonb),
    'insurance', coalesce(public.insurer_export_for(p_user), '{}'::jsonb));
end;
$$;
revoke execute on function public.admin_export_user(uuid, text) from public, anon;
grant execute on function public.admin_export_user(uuid, text) to authenticated;

create or replace function public.admin_waitlist(p_consented_only boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  perform public.admin_log('waitlist_viewed', 'waitlist', null, 'Viewed in the admin console', jsonb_build_object('consented_only', coalesce(p_consented_only, false)));
  return (select coalesce(jsonb_agg(jsonb_build_object('email', w.email, 'first_name', w.first_name, 'nation', w.nation, 'plans_when', w.plans_when,
      'marketing_consent', w.marketing_consent, 'confirmed_at', w.confirmed_at, 'created_at', w.created_at) order by w.created_at desc), '[]'::jsonb)
    from public.waitlist w where not coalesce(p_consented_only, false) or w.marketing_consent);
end;
$$;
