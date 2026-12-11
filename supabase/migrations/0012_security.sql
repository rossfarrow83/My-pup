-- Trial Run: security fixes from the review (docs/security-review.md). Checked by supabase/tests/security_check.sql.
--
--   1. The admin audit log is for admins. 0005's policy let anyone in admin_users read admin_audit directly, so a
--      moderator could read every admin action (actor emails, reasons, details) that admin_audit_log() refuses them.
--   2. Web push subscriptions must point at a browser push service. push_subscribe() took any https:// address, and the
--      push Worker POSTs to whatever is saved, so a signed-in person could make it call any host. Saved rows that do
--      not match are removed (no browser hands out such an address) and the table refuses them from now on.
--   3. The waitlist through the public key is limited: the same address is saved at most 3 times a day (more are
--      dropped quietly, so the form says nothing about who signed up), and at most 300 sign-ups an hour come in through
--      the public key in all (then too_many_requests). Each sign-up queues a confirmation email, so without this a
--      script could send one to any number of addresses. The email Worker (service role, after Turnstile) is not limited.
--   4. Household invite emails: at most 3 different invites from one person to the same address in 7 days
--      (too_many_invites). 0006 allowed one email per invite and address, but a household owner can make any number of
--      invites, so the same address could get 10 a day.
--   5. Sequences: the audit and event id sequences are the server's (Supabase's default privileges grant them to anon
--      and authenticated).
--   6. Subject access: the admin export (admin_export_user, last defined in 0010) also includes the person's live
--      household data from 0011 (live_export_for: their actions in shared trials, reminder choices, push devices).
-- Every function here pins search_path and is revoked from public, anon and authenticated (they run as triggers or
-- inside push_subscribe()).

-- 1. ------------------------------------------------------------------------------------------------
drop policy if exists "audit: admins read" on public.admin_audit;
create policy "audit: admins read" on public.admin_audit for select to authenticated
  using ((select public.my_admin_role()) = 'admin');

-- 2. ------------------------------------------------------------------------------------------------
-- The push services browsers use: Chrome, Edge (Chromium), Samsung Internet, Opera and Brave use FCM; Firefox uses
-- Mozilla's autopush; Safari uses Apple's; older Edge uses Windows Notification Service. The host must end in '/', so
-- no port, user name or look-alike host gets through.
create or replace function public.push_endpoint_ok(p_endpoint text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_endpoint ~ ('^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com'
                               || '|web\.push\.apple\.com|[a-z0-9-]+(\.[a-z0-9-]+)*\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'), false);
$$;

delete from public.push_subscriptions where platform = 'web' and not public.push_endpoint_ok(endpoint);
alter table public.push_subscriptions add constraint push_subscriptions_web_host
  check (platform <> 'web' or endpoint ~ ('^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com'
                                          || '|web\.push\.apple\.com|[a-z0-9-]+(\.[a-z0-9-]+)*\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'));

-- As 0011, plus the host check.
create or replace function public.push_subscribe(p_platform text, p_endpoint text, p_p256dh text default null, p_auth text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  sid uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_platform is null or p_platform not in ('web', 'apns', 'fcm') or p_endpoint is null or char_length(p_endpoint) not between 8 and 1000
     or (p_platform = 'web' and (not public.push_endpoint_ok(p_endpoint) or p_p256dh is null or p_auth is null))
     or (p_platform <> 'web' and p_endpoint !~ '^[A-Za-z0-9:_.-]+$') then
    raise exception 'invalid_input';
  end if;
  delete from public.push_subscriptions s where s.endpoint = p_endpoint and s.user_id <> uid;
  insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth)
    values (uid, p_platform, p_endpoint, case when p_platform = 'web' then p_p256dh end, case when p_platform = 'web' then p_auth end)
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, failures = 0
    returning id into sid;
  delete from public.push_subscriptions s where s.user_id = uid and s.id in
    (select x.id from public.push_subscriptions x where x.user_id = uid order by x.created_at desc offset 10);
  return sid;
end;
$$;

-- 3. ------------------------------------------------------------------------------------------------
create index if not exists waitlist_email_day_idx on public.waitlist (lower(email), created_at);
create index if not exists waitlist_created_idx on public.waitlist (created_at);

-- current_setting('role') is the role PostgREST switched to for the request (anon or authenticated), also inside a
-- SECURITY DEFINER function; the service role, the dashboard and migrations are not limited.
create or replace function public.waitlist_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('role', true), '') not in ('anon', 'authenticated') then return new; end if;
  if (select count(*) from public.waitlist w where w.created_at > now() - interval '1 hour') >= 300 then
    raise exception 'too_many_requests';
  end if;
  if (select count(*) from public.waitlist w
        where lower(w.email) = lower(btrim(new.email)) and w.created_at > now() - interval '1 day') >= 3 then
    return null;   -- dropped quietly: the caller cannot tell this address was already on the list
  end if;
  return new;
end;
$$;
create trigger waitlist_limit before insert on public.waitlist
  for each row execute function public.waitlist_before_insert();

-- 4. ------------------------------------------------------------------------------------------------
-- queue_email() writes dedupe_key 'household_invite:<code>:<address hash>' and created_by = the sender. Asking again
-- for the same invite and address (same dedupe_key) is still fine: it queues nothing new.
create or replace function public.scheduled_sends_invite_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.template = 'household_invite' and new.created_by is not null and new.dedupe_key like 'household_invite:%:_%'
     and (select count(*) from public.scheduled_sends s
            where s.created_by = new.created_by and s.template = 'household_invite' and s.created_at > now() - interval '7 days'
              and s.dedupe_key <> new.dedupe_key
              and split_part(s.dedupe_key, ':', 3) = split_part(new.dedupe_key, ':', 3)) >= 3 then
    raise exception 'too_many_invites';
  end if;
  return new;
end;
$$;
create trigger scheduled_sends_invite_limit before insert on public.scheduled_sends
  for each row execute function public.scheduled_sends_invite_limit();

-- 5. ------------------------------------------------------------------------------------------------
revoke all on all sequences in schema public from anon, authenticated;

-- 6. ------------------------------------------------------------------------------------------------
-- As 0010, plus 'live_households'. Privileges are kept (create or replace).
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
    'insurance', coalesce(public.insurer_export_for(p_user), '{}'::jsonb),
    'ai_answer_reports', (select coalesce(jsonb_agg(jsonb_build_object('reference', r.reference, 'reason', r.reason, 'note', r.note,
        'question', r.question, 'answer', r.answer, 'status', r.status, 'created_at', r.created_at) order by r.created_at), '[]'::jsonb)
      from public.ai_answer_reports r where r.reporter_id = p_user),
    'live_households', coalesce(public.live_export_for(p_user), '{}'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------------
revoke execute on function public.push_endpoint_ok(text), public.waitlist_before_insert(),
  public.scheduled_sends_invite_limit() from public, anon, authenticated;
revoke execute on function public.push_subscribe(text, text, text, text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;
