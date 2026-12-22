-- Trial Run: fixes from the second security review (docs/security-review-2.md, findings 31 and on), of what merged
-- after the first review: 0041 to 0045 and the tools around them. Run after 0001 to 0045 (0046 and 0047 are not needed).
-- No new table and no new flag. Checked by supabase/tests/secreview2_check.sql.


-- ---------------------------------------------------------------------------------------------------
-- #31 The launch kit (0042): launch_join() kept the public key's way onto the waitlist open
-- ---------------------------------------------------------------------------------------------------
-- The first review's finding 4 asks the owner, once Turnstile is on, to drop the "waitlist: anyone can join" policy and
-- the waitlist insert grant to anon (owner action 4), so sign-ups (and the confirmation email each one sends) only come
-- through the email Worker after its spam check. launch_join() runs as its owner and inserts into the waitlist itself,
-- and 0042 lets the public key run it, so that step no longer closed anything: a script with the public key could still
-- add sign-ups and send confirmation emails to any address, with no Turnstile, through launch_join().
--
-- Now launch_join() lets the public key (anon, or a signed-in session) in only while the public key may still add a
-- waitlist row itself: it holds the insert grant AND a policy lets it insert. Once the owner withdraws either, the public
-- key gets 'not_allowed' here too, and only the Worker (service role, after Turnstile) can add sign-ups. Until then
-- nothing changes: the same caps as a direct sign-up apply (0012 and 0042's hourly number).

-- True while `r` (anon or authenticated) may insert a waitlist row through the API.
create or replace function public.waitlist_public_insert_open(r text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select r in ('anon', 'authenticated')
     and exists (select 1 from pg_catalog.pg_roles x where x.rolname = r)
     and pg_catalog.has_any_column_privilege(r, 'public.waitlist'::regclass, 'INSERT')
     and exists (select 1 from pg_catalog.pg_policies p
                 where p.schemaname = 'public' and p.tablename = 'waitlist' and p.cmd in ('INSERT', 'ALL') and p.permissive = 'PERMISSIVE'
                   and (r::name = any (p.roles) or 'public'::name = any (p.roles)))
$$;

alter function public.launch_join(jsonb) rename to launch_join_unchecked;
revoke execute on function public.launch_join_unchecked(jsonb) from public, anon, authenticated;
create or replace function public.launch_join(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text := coalesce(nullif(current_setting('role', true), ''), 'none');
begin
  -- The service role (the email Worker, after Turnstile) and the database owner are not limited here.
  if r in ('anon', 'authenticated') and not public.waitlist_public_insert_open(r) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return public.launch_join_unchecked(p);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- #32 Pilot surveys (0043): an admin's session could read every answer's free text directly
-- ---------------------------------------------------------------------------------------------------
-- 0043 keeps free text apart so it is never counted or shown, except as quotes from exit surveys whose E14 answer is
-- yes, each time with a reason in the audit log (admin_pilot_survey_quotes). But the table's read policy also let any
-- admin's session select every row, free text included (entry surveys, and exit surveys whose author said no to being
-- quoted), with one API call and nothing in the audit log. The console never does that; a stolen admin session or a
-- script in the console could. The admin functions run as the table's owner, so they do not need the policy: people
-- now read only their own rows. (Subject access through admin_export_user, which is logged, still includes them.)
drop policy if exists "pilot surveys: read own or admin" on public.pilot_survey_responses;
drop policy if exists "pilot surveys: read own" on public.pilot_survey_responses;
create policy "pilot surveys: read own" on public.pilot_survey_responses for select to authenticated
  using (user_id = (select auth.uid()));


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke execute on function public.waitlist_public_insert_open(text), public.launch_join(jsonb) from public, anon, authenticated;
grant execute on function public.launch_join(jsonb) to anon, authenticated, service_role;
