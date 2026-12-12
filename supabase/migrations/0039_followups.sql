-- Trial Run: follow-ups to features already merged (docs/followups.md). Run after 0001 to 0034.
--
-- No new feature flag and no new table. Each change sits behind the feature it extends, and with nobody using that
-- feature every function behaves exactly as before.
--
-- 1. Partner code counts in the partner portal (referrals and partners2 flags; docs/referrals.md, docs/partners2.md).
--    partners2_code_counts(p_org): the caller's own organisation's partner codes (0033), counts only, with the same
--    "fewer than 5" rule as the cohort dashboard: any number of uses from 1 to 4 is returned as null, so the exact number
--    never reaches the browser. There is deliberately no total across codes (a total next to per-code numbers would let
--    someone work out a suppressed one). Never who used a code, never when. The same rules as every partners2 function
--    (partner2_require: a member of the organisation, not rejected, verified, a breeder only after the licence check).
--    0033's partner_code_counts(p_org) returned exact counts and was never called by the app or the portal; it is no
--    longer open to signed-in people, so the suppressed counts are the only way a partner sees partner code use.
--
-- 2. Bulk invites and the hourly limit (partners2 flag). 0004's create_partner_invite refuses a 31st invite within an
--    hour (too_many_invites). It counted every invite of the organisation, so a bulk batch of 30 or more codes or
--    emails (0034) blocked single invite links for an hour. It now counts only invites that are not part of a bulk
--    batch (partner2_batch_invites). Bulk batches keep their own limits (0034: 5 code batches and 1,000 codes a day,
--    300 emails a day) and still count towards the plan's invites a year, here and in 0034. With no bulk batches (the
--    partners2 flag off), the count is exactly as before.


-- ---------------------------------------------------------------------------------------------------
-- 1. Partner code counts for partner staff
-- ---------------------------------------------------------------------------------------------------

-- Staff of the organisation: its partner codes, newest first, counts only.
-- [{ label, hint (the code's last 4 characters, as the admin console shows), pass, max_uses, uses (null for 1 to 4),
--    expires_at, active (not revoked and not expired) }]. Errors as partner2_require.
create or replace function public.partners2_code_counts(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.partner2_require(p_org, false, true);
  return coalesce((select jsonb_agg(jsonb_build_object('label', pc.partner_label, 'hint', pc.code_hint, 'pass', pc.pass, 'max_uses', pc.max_uses,
      'uses', public.partner2_small(pc.uses), 'expires_at', pc.expires_at, 'active', pc.revoked_at is null and pc.expires_at > now())
      order by pc.created_at desc, pc.id)
    from public.partner_codes pc where pc.org_id = p_org), '[]'::jsonb);
end;
$$;

revoke execute on function public.partners2_code_counts(uuid) from public, anon, authenticated;
grant execute on function public.partners2_code_counts(uuid) to authenticated;
-- 0033's exact counts: nobody through the API now (admins see codes in the admin console's own functions).
revoke execute on function public.partner_code_counts(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------------------------------------
-- 2. The hourly single-invite limit leaves bulk invites out
-- ---------------------------------------------------------------------------------------------------

-- 0004's function, unchanged except for the hourly count, which leaves out invites made by a bulk batch (0034).
-- Errors: not_partner_member, org_rejected, invalid_input, contact_details, email_consent, invalid_email, too_many_invites,
-- plan_limit, plan_lapsed.
create or replace function public.create_partner_invite(p_org uuid, p_reference text, p_email text default null, p_email_consent boolean default false)
returns table (code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  o public.partner_orgs%rowtype;
  lim public.partner_plans%rowtype;
  em text := nullif(btrim(coalesce(p_email, '')), '');
  c text;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.is_partner_member(p_org) then raise exception 'not_partner_member'; end if;
  select * into o from public.partner_orgs where id = p_org;
  if o.verification = 'rejected' then raise exception 'org_rejected'; end if;
  if char_length(btrim(coalesce(p_reference, ''))) not between 1 and 60 then raise exception 'invalid_input'; end if;
  if public.has_contact_details(p_reference) then raise exception 'contact_details'; end if;
  if em is not null and p_email_consent is not true then raise exception 'email_consent'; end if;
  if em is not null and (char_length(em) > 254 or em !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then raise exception 'invalid_email'; end if;
  lim := public.partner_limits(p_org);
  if (select count(*) from public.partner_invites i where i.org_id = p_org and i.created_at > now() - interval '1 hour'
        and not exists (select 1 from public.partner2_batch_invites bi where bi.invite_code = i.code)) >= 30 then
    raise exception 'too_many_invites';
  end if;
  if (select count(*) from public.partner_invites i where i.org_id = p_org and i.created_at > now() - interval '365 days') >= lim.invites_per_year then
    raise exception 'plan_limit';
  end if;
  insert into public.partner_invites (org_id, reference, email, email_consent_at, created_by)
    values (p_org, btrim(p_reference), em, case when em is null then null else now() end, auth.uid())
    returning partner_invites.code into c;
  perform public.partner_log(p_org, 'invite_created', jsonb_build_object('code', c, 'email', em is not null));
  return query select i.code, i.expires_at from public.partner_invites i where i.code = c;
end;
$$;

revoke execute on function public.create_partner_invite(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.create_partner_invite(uuid, text, text, boolean) to authenticated;
