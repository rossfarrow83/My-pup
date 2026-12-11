-- Trial Run: email the moderator when something is reported (Apple 1.2: "timely responses" to reports). Run after
-- 0001 to 0009 (it uses the email outbox from 0006 and the reports tables from 0002, 0005 and 0009).
--
-- What this adds
--   moderator_alert      a new email template in a new category, 'staff': an email to our own moderator, never to a
--                        user. It says how many new reports are waiting and links to the admin console. It carries no
--                        report text, names or email addresses: the moderator reads those in the console.
--   queue_moderator_alert(kind, id)   queues one: called by the triggers below after a new meet-up or person report
--                        (public.reports), a concern from support.html (public.concern_reports) or a report about an AI
--                        answer (public.ai_answer_reports).
--
-- Where the address comes from: nowhere in the database. The outbox row has no address; the email Worker fills in its
-- MODERATOR_EMAIL setting when it sends (worker/email/wrangler.toml). With MODERATOR_EMAIL empty, alerts are skipped
-- ('no_address') and expire, so nothing is sent until the address is set. SENDING must be "on" as for every email.
--
-- Not flooding the inbox: while an alert is still waiting to be sent, new reports add to its count instead of queuing
-- another, so at most one alert goes out per run of the Worker (every minute). After 20 alerts in an hour, no more are
-- queued until the hour has passed; the reports themselves are always in the admin console.

-- The categories of 0006, plus 'staff'. Must match CATEGORY in worker/email/src/render.ts.
create or replace function public.email_category(tpl text)
returns text language sql immutable set search_path = '' as $$
  select case
    when tpl in ('waitlist_confirm', 'welcome', 'pass_receipt', 'certificate') then 'service'
    when tpl in ('stalled_1', 'stalled_2', 'stalled_3') then 'reminders'
    when tpl in ('reengage') then 'marketing'
    when tpl in ('household_invite', 'partner_invite') then 'invite'
    when tpl in ('moderator_alert') then 'staff'
  end
$$;

create or replace function public.queue_moderator_alert(p_kind text, p_ref text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  waiting uuid;
begin
  if p_kind is null or p_kind not in ('meetup', 'person', 'concern', 'ai_answer') then return; end if;
  select s.id into waiting from public.scheduled_sends s
    where s.template = 'moderator_alert' and s.status = 'pending' order by s.created_at limit 1 for update;
  if waiting is not null then
    update public.scheduled_sends s
      set vars = s.vars || jsonb_build_object('count', (coalesce((s.vars->>'count')::integer, 1) + 1)::text,
                                              p_kind, (coalesce((s.vars->>p_kind)::integer, 0) + 1)::text)
      where s.id = waiting;
    return;
  end if;
  if (select count(*) from public.scheduled_sends s where s.template = 'moderator_alert' and s.created_at > now() - interval '1 hour') >= 20 then
    return;
  end if;
  insert into public.scheduled_sends (template, ref, vars, dedupe_key, expires_at)
    values ('moderator_alert', left(p_ref, 64), jsonb_build_object('count', '1', p_kind, '1'),
            'moderator_alert:' || p_kind || ':' || left(p_ref, 64), now() + interval '1 day')
    on conflict (dedupe_key) do nothing;
end;
$$;

create or replace function public.reports_after_insert_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public.queue_moderator_alert(coalesce(new.kind, case when new.meetup_id is null then 'person' else 'meetup' end), new.id::text);
  exception when others then
    null;   -- an alert must never stop a report from being saved
  end;
  return new;
end;
$$;
create trigger reports_moderator_alert after insert on public.reports
  for each row execute function public.reports_after_insert_alert();

create or replace function public.concern_reports_after_insert_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public.queue_moderator_alert('concern', new.reference);
  exception when others then
    null;   -- an alert must never stop a report from being saved
  end;
  return new;
end;
$$;
create trigger concern_reports_moderator_alert after insert on public.concern_reports
  for each row execute function public.concern_reports_after_insert_alert();

create or replace function public.ai_answer_reports_after_insert_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public.queue_moderator_alert('ai_answer', new.reference);
  exception when others then
    null;   -- an alert must never stop a report from being saved
  end;
  return new;
end;
$$;
create trigger ai_answer_reports_moderator_alert after insert on public.ai_answer_reports
  for each row execute function public.ai_answer_reports_after_insert_alert();

revoke execute on function public.queue_moderator_alert(text, text), public.reports_after_insert_alert(),
  public.concern_reports_after_insert_alert(), public.ai_answer_reports_after_insert_alert()
  from public, anon, authenticated;
-- email_category keeps the grants 0006 gave it (create or replace keeps privileges).

-- ---------------------------------------------------------------------------------------------------
-- Subject access: the admin export (0005, wrapped in 0008) also lists the AI answers a person reported (0009).
-- Their own question, the answer and their note are theirs; resolved_by (a staff id) is left out.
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
      from public.ai_answer_reports r where r.reporter_id = p_user));
end;
$$;
