-- Trial Run: admin and operations (the admin console's Support inbox, Purchases and Service health tabs; docs/operations.md).
-- Runs after 0001 to 0024. It reads concern_reports (0005), pilot_feedback and pilot_cohorts (0018), entitlements (0003),
-- backers (0019), partner_orgs (0004), ai_answer_reports (0009), filter_reviews and reports (0005), and uses 0005's
-- require_admin() and admin_log(). Nothing in the app calls anything here: with no admin using the console, nothing changes.
--
-- What this creates
--   support_items   triage for things people send that are not moderation reports: pilot feedback ("Send feedback",
--                   0018), concerns from support.html in the categories account, privacy, content and other (the
--                   moderation categories stay in the Concerns tab only), and items an admin or moderator logs by hand
--                   (for example a data request that arrived by email). One row per item once someone has acted on it:
--                   status (new, in progress, waiting, closed), who it is assigned to, its kind and, for data requests,
--                   the date it is due (one month after it was received, UK GDPR art. 12(3)).
--                   Feedback and concerns have no row until someone acts on them, so nothing is copied.
--   support_notes   internal notes on an item (never shown to the person).
--   admin_support_inbox()     the list, oldest first, overdue data requests at the top. Recorded in the audit log.
--   admin_support_update()    status, assign to me or nobody, kind. A reason is required and recorded. Closing an
--                             item from a concern also closes the concern ("actioned").
--   admin_support_note()      a note (recorded).
--   admin_support_create()    log an item by hand (a request by email or phone).
--   admin_support_person()    admins only: the email of the account behind an item, to open their record in People
--                             (feedback is otherwise shown without the sender). Recorded with the reason.
--   admin_purchases()         admins only: one person's passes (with the payment references needed to find them in
--                             Stripe or the stores) and Kickstarter rewards. Recorded with the reason. Granting and
--                             revoking passes stay admin_grant_pass() and admin_revoke_pass() (0005).
--   admin_ops_backlog()       moderators and admins: counts only, for the Service health screen (open reports,
--                             concerns, AI answer reports, word filter reviews, support items, pending partners, data
--                             requests open and past their due date). Also proves the database answers.
--   admin_export_user()       the subject access export now includes the person's support items and their notes
--                             (wrapped, as 0018 and 0021 did).
--
-- Who sees what
--   Moderators: concerns in the support categories and items logged by hand, except data requests.
--   Admins: everything, including pilot feedback (admins only since 0018) and data requests.
--
-- Privacy
--   support_items has no foreign key to accounts on purpose (like admin_audit): the triage record of a request (its
--   kind, dates and status) is evidence that the request was handled. When an account is deleted, a trigger on
--   auth.users clears the account id and the contact email from its items; the notes stay, without the account.
--   Items from feedback or a concern go when the feedback or concern is deleted (with the account, or by the retention
--   clean-ups), together with their notes. See docs/legal-review-list.md P43 to P46.
--
-- Security model: the same as 0005. RLS is on and there are no policies and no grants on the tables: only the
-- security definer functions below read or write them, and each checks admin_users first.


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.support_items (
  id            uuid primary key default gen_random_uuid(),
  source        text not null check (source in ('feedback', 'concern', 'manual')),
  source_id     uuid,                                    -- pilot_feedback.id or concern_reports.id; null for manual items
  kind          text not null default 'general' check (kind in ('general', 'account', 'billing', 'bug', 'content', 'privacy',
                                                                  'data_access', 'data_erasure', 'data_correction', 'data_other')),
  status        text not null default 'new' check (status in ('new', 'in_progress', 'waiting', 'closed')),
  assignee      uuid,                                    -- an admin_users member; no foreign key (outlives the account)
  subject       text check (char_length(btrim(subject)) between 1 and 200),
  details       text check (char_length(details) <= 4000),
  contact_email text check (contact_email is null or (char_length(contact_email) <= 254 and contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  user_id       uuid,                                    -- the account it is about, when known; cleared when it is deleted
  received_at   timestamptz not null default now(),
  due_at        timestamptz,                             -- data requests: one month after received_at
  closed_at     timestamptz,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check ((source = 'manual') = (source_id is null)),
  check (source <> 'manual' or subject is not null)
);
create unique index support_items_source_idx on public.support_items (source, source_id) where source_id is not null;
create index support_items_status_idx on public.support_items (status, received_at);
create index support_items_user_idx on public.support_items (user_id) where user_id is not null;
create trigger support_items_updated_at before update on public.support_items
  for each row execute function public.set_updated_at();

create table public.support_notes (
  id         uuid primary key default gen_random_uuid(),
  item_id    uuid not null references public.support_items (id) on delete cascade,
  author_id  uuid,
  note       text not null check (char_length(btrim(note)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index support_notes_item_idx on public.support_notes (item_id, created_at);

alter table public.support_items enable row level security;
alter table public.support_notes enable row level security;
revoke all on public.support_items, public.support_notes from public, anon, authenticated;
-- No policies and no grants: the admin_support_* functions below are the only way in.


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------
-- The concern categories that are support (the rest are moderation: meetup, person, safeguarding, animal_welfare).
create or replace function public.support_concern_kind(p_category text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_category when 'account' then 'account' when 'privacy' then 'privacy' when 'content' then 'content'
                         when 'other' then 'general' else null end;
$$;

create or replace function public.support_is_data(p_kind text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_kind like 'data\_%', false);
$$;

-- The triage row for an item, made on first use. Checks the caller may see it (feedback and data requests: admins).
-- Errors: not_found, not_admin.
create or replace function public.support_item_for(p_source text, p_source_id uuid, p_role text)
returns public.support_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.support_items%rowtype;
  f record;
  c record;
begin
  if p_source = 'manual' then
    select * into s from public.support_items x where x.id = p_source_id and x.source = 'manual';
    if not found then raise exception 'not_found'; end if;
  elsif p_source = 'feedback' then
    if p_role <> 'admin' then raise exception 'not_admin'; end if;
    select x.id, x.created_at, x.user_id into f from public.pilot_feedback x where x.id = p_source_id;
    if f.id is null then raise exception 'not_found'; end if;
    insert into public.support_items (source, source_id, kind, received_at, user_id, created_by)
      values ('feedback', f.id, 'general', f.created_at, f.user_id, auth.uid())
      on conflict (source, source_id) where source_id is not null do nothing;
    select * into s from public.support_items x where x.source = 'feedback' and x.source_id = f.id;
  elsif p_source = 'concern' then
    select x.id, x.created_at, x.reporter_id, x.category, x.status into c from public.concern_reports x where x.id = p_source_id;
    if c.id is null or public.support_concern_kind(c.category) is null then raise exception 'not_found'; end if;
    insert into public.support_items (source, source_id, kind, status, received_at, user_id, created_by, closed_at)
      values ('concern', c.id, public.support_concern_kind(c.category), case when c.status = 'open' then 'new' else 'closed' end,
              c.created_at, c.reporter_id, auth.uid(), case when c.status = 'open' then null else now() end)
      on conflict (source, source_id) where source_id is not null do nothing;
    select * into s from public.support_items x where x.source = 'concern' and x.source_id = c.id;
  else
    raise exception 'invalid_input';
  end if;
  if public.support_is_data(s.kind) and p_role <> 'admin' then raise exception 'not_admin'; end if;
  return s;
end;
$$;

-- When feedback or a concern is deleted (with the account, or by a retention clean-up), its triage row and notes go too.
create or replace function public.support_source_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.support_items s where s.source = tg_argv[0] and s.source_id = old.id;
  return old;
end;
$$;
create trigger support_feedback_gone after delete on public.pilot_feedback
  for each row execute function public.support_source_gone('feedback');
create trigger support_concern_gone after delete on public.concern_reports
  for each row execute function public.support_source_gone('concern');

-- When an account is deleted, its items keep the record of the request but lose the account id and email address.
create or replace function public.support_forget_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.support_items s set user_id = null,
    contact_email = case when old.email is not null and lower(s.contact_email) = lower(old.email) then null else s.contact_email end
    where s.user_id = old.id or (old.email is not null and lower(s.contact_email) = lower(old.email));
  update public.support_items s set assignee = null where s.assignee = old.id;
  return old;
end;
$$;
create trigger support_forget_account after delete on auth.users
  for each row execute function public.support_forget_account();

-- One item as the console shows it.
create or replace function public.support_item_json(s public.support_items)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'item_id', s.id, 'kind', coalesce(s.kind, 'general'), 'status', coalesce(s.status, 'new'),
    'assignee', (select u.email from auth.users u where u.id = s.assignee), 'mine', s.assignee is not distinct from auth.uid() and s.assignee is not null,
    'due_at', s.due_at, 'overdue', s.due_at is not null and s.due_at < now() and coalesce(s.status, 'new') <> 'closed',
    'closed_at', s.closed_at,
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('note', n.note, 'created_at', n.created_at,
                'author', (select u.email from auth.users u where u.id = n.author_id)) order by n.created_at), '[]'::jsonb)
              from public.support_notes n where s.id is not null and n.item_id = s.id));
$$;


-- ---------------------------------------------------------------------------------------------------
-- The Support inbox (moderators and admins)
-- ---------------------------------------------------------------------------------------------------
-- p_status: 'open' (not closed), 'closed', 'mine' (open and assigned to me) or 'all'. At most 200, overdue data requests
-- first, then oldest first. Each call is recorded in the audit log (the list holds what people wrote).
create or replace function public.admin_support_inbox(p_status text default 'open')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text;
  st text := coalesce(p_status, 'open');
begin
  r := public.require_admin('moderator');
  if st not in ('open', 'closed', 'mine', 'all') then raise exception 'invalid_input'; end if;
  perform public.admin_log('support_inbox_viewed', 'support', st, 'Viewed in the admin console', '{}'::jsonb);
  return (select coalesce(jsonb_agg(x.j order by x.overdue desc, x.received_at), '[]'::jsonb) from (
    select z.j, z.received_at, coalesce((z.j ->> 'overdue')::boolean, false) as overdue from (
      -- pilot feedback (admins only)
      select f.created_at as received_at, coalesce(s.status, 'new') as status, s.assignee, s.kind,
        jsonb_build_object('key', 'feedback:' || f.id, 'source', 'feedback', 'source_id', f.id, 'received_at', f.created_at,
          'subject', 'Pilot feedback', 'text', f.what, 'rating', f.rating, 'context', f.context, 'cohort', k.label,
          'has_picture', f.image is not null, 'has_person', true) || public.support_item_json(s) as j
      from public.pilot_feedback f
      left join public.pilot_cohorts k on k.id = f.cohort_id
      left join public.support_items s on s.source = 'feedback' and s.source_id = f.id
      where r = 'admin'
      union all
      -- concerns in the support categories
      select c.created_at, coalesce(s.status, case when c.status = 'open' then 'new' else 'closed' end), s.assignee,
        coalesce(s.kind, public.support_concern_kind(c.category)),
        jsonb_build_object('key', 'concern:' || c.id, 'source', 'concern', 'source_id', c.id, 'received_at', c.created_at,
          'subject', coalesce(nullif(btrim(c.about), ''), 'Concern from the support page'), 'text', c.details, 'category', c.category,
          'reference', c.reference, 'contact_email', c.contact_email, 'concern_status', c.status, 'has_person', c.reporter_id is not null)
        || public.support_item_json(s)
        || case when s.id is null then jsonb_build_object('kind', public.support_concern_kind(c.category),
                                                          'status', case when c.status = 'open' then 'new' else 'closed' end) else '{}'::jsonb end
      from public.concern_reports c
      left join public.support_items s on s.source = 'concern' and s.source_id = c.id
      where public.support_concern_kind(c.category) is not null
      union all
      -- logged by hand
      select s.received_at, s.status, s.assignee, s.kind,
        jsonb_build_object('key', 'manual:' || s.id, 'source', 'manual', 'source_id', s.id, 'received_at', s.received_at,
          'subject', s.subject, 'text', s.details, 'contact_email', s.contact_email, 'has_person', s.user_id is not null or s.contact_email is not null)
        || public.support_item_json(s)
      from public.support_items s
      where s.source = 'manual'
    ) z (received_at, status, assignee, kind, j)
    where (r = 'admin' or not public.support_is_data(z.kind))
      and (st = 'all' or (st = 'closed' and z.status = 'closed') or (st = 'open' and z.status <> 'closed')
           or (st = 'mine' and z.status <> 'closed' and z.assignee = auth.uid()))
    order by 3 desc, 2 limit 200) x);
end;
$$;

-- Status, assignment and kind of one item. p_assign: 'me', 'none' or null (leave it). Any of p_status, p_assign and
-- p_kind may be null (leave it). Returns the item's id. Moderators cannot see or make data requests.
create or replace function public.admin_support_update(p_source text, p_source_id uuid, p_status text, p_assign text, p_kind text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text;
  s public.support_items%rowtype;
begin
  r := public.require_admin('moderator', p_reason);
  if p_status is not null and p_status not in ('new', 'in_progress', 'waiting', 'closed') then raise exception 'invalid_input'; end if;
  if p_assign is not null and p_assign not in ('me', 'none') then raise exception 'invalid_input'; end if;
  if p_kind is not null and p_kind not in ('general', 'account', 'billing', 'bug', 'content', 'privacy', 'data_access', 'data_erasure', 'data_correction', 'data_other') then
    raise exception 'invalid_input';
  end if;
  if public.support_is_data(p_kind) and r <> 'admin' then raise exception 'not_admin'; end if;
  if p_status is null and p_assign is null and p_kind is null then raise exception 'invalid_input'; end if;
  s := public.support_item_for(p_source, p_source_id, r);
  update public.support_items x set
    status = coalesce(p_status, x.status),
    closed_at = case when p_status = 'closed' and x.status <> 'closed' then now() when p_status is not null and p_status <> 'closed' then null else x.closed_at end,
    assignee = case p_assign when 'me' then auth.uid() when 'none' then null else x.assignee end,
    kind = coalesce(p_kind, x.kind),
    due_at = case when p_kind is null then x.due_at
                  when public.support_is_data(p_kind) then coalesce(x.due_at, x.received_at + interval '1 month')
                  else null end
    where x.id = s.id;
  if p_status = 'closed' and p_source = 'concern' then
    update public.concern_reports c set status = 'actioned', resolved_at = now(), resolved_by = auth.uid() where c.id = p_source_id and c.status = 'open';
    if found then
      insert into public.moderation_actions (action, concern_id, reason, actor_id) values ('concern_actioned', p_source_id, btrim(p_reason), auth.uid());
    end if;
  end if;
  perform public.admin_log('support_updated', 'support', s.id::text, p_reason,
    jsonb_strip_nulls(jsonb_build_object('source', p_source, 'status', p_status, 'assign', p_assign, 'kind', p_kind)));
  return s.id;
end;
$$;

-- An internal note on an item. The note is the reason recorded in the audit log.
create or replace function public.admin_support_note(p_source text, p_source_id uuid, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text;
  s public.support_items%rowtype;
begin
  r := public.require_admin('moderator', p_note);
  if char_length(btrim(p_note)) > 2000 then raise exception 'invalid_input'; end if;
  s := public.support_item_for(p_source, p_source_id, r);
  insert into public.support_notes (item_id, author_id, note) values (s.id, auth.uid(), btrim(p_note));
  update public.support_items x set updated_at = now() where x.id = s.id;
  perform public.admin_log('support_note', 'support', s.id::text, p_note, jsonb_build_object('source', p_source));
  return s.id;
end;
$$;

-- An item logged by hand (a request by email, post or phone). p_received: the day it arrived (default today; not in
-- the future, at most a year ago). Data requests are due one month after that.
create or replace function public.admin_support_create(p_kind text, p_subject text, p_details text, p_contact_email text, p_received date, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text;
  rec timestamptz;
  em text := nullif(lower(btrim(coalesce(p_contact_email, ''))), '');
  uid uuid;
  nid uuid;
begin
  r := public.require_admin('moderator', p_reason);
  if p_kind is null or p_kind not in ('general', 'account', 'billing', 'bug', 'content', 'privacy', 'data_access', 'data_erasure', 'data_correction', 'data_other') then
    raise exception 'invalid_input';
  end if;
  if public.support_is_data(p_kind) and r <> 'admin' then raise exception 'not_admin'; end if;
  if char_length(btrim(coalesce(p_subject, ''))) < 3 or char_length(btrim(p_subject)) > 200 or char_length(coalesce(p_details, '')) > 4000 then raise exception 'invalid_input'; end if;
  if em is not null and (char_length(em) > 254 or em !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then raise exception 'invalid_email'; end if;
  if p_received is not null and (p_received > current_date or p_received < current_date - 366) then raise exception 'invalid_input'; end if;
  rec := case when p_received is null or p_received = current_date then now() else p_received::timestamptz end;
  if em is not null then select u.id into uid from auth.users u where lower(u.email) = em limit 1; end if;
  insert into public.support_items (source, kind, subject, details, contact_email, user_id, received_at, due_at, created_by)
    values ('manual', p_kind, btrim(p_subject), nullif(btrim(coalesce(p_details, '')), ''), em, uid, rec,
            case when public.support_is_data(p_kind) then rec + interval '1 month' end, auth.uid())
    returning id into nid;
  perform public.admin_log('support_created', 'support', nid::text, p_reason, jsonb_build_object('kind', p_kind, 'account_found', uid is not null));
  return nid;
end;
$$;

-- The email address of the account behind an item (admins only), to open their record in People. Recorded.
-- Returns null when there is no account (not signed in, or deleted) and no contact email.
create or replace function public.admin_support_person(p_source text, p_source_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  em text;
begin
  perform public.require_admin('admin', p_reason);
  if p_source = 'feedback' then select f.user_id into uid from public.pilot_feedback f where f.id = p_source_id;
    if not found then raise exception 'not_found'; end if;
  elsif p_source = 'concern' then select c.reporter_id, c.contact_email into uid, em from public.concern_reports c
      where c.id = p_source_id and public.support_concern_kind(c.category) is not null;
    if not found then raise exception 'not_found'; end if;
  elsif p_source = 'manual' then select s.user_id, s.contact_email into uid, em from public.support_items s where s.id = p_source_id and s.source = 'manual';
    if not found then raise exception 'not_found'; end if;
  else raise exception 'invalid_input';
  end if;
  if uid is not null then select u.email into em from auth.users u where u.id = uid; end if;
  perform public.admin_log('support_person_viewed', 'support', p_source || ':' || p_source_id::text, p_reason, jsonb_build_object('found', em is not null));
  return em;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Purchases (admins only)
-- ---------------------------------------------------------------------------------------------------
-- One person's passes and Kickstarter rewards, by email. Recorded with the reason. Returns null when there is no account.
create or replace function public.admin_purchases(p_email text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  perform public.require_admin('admin', p_reason);
  if char_length(btrim(coalesce(p_email, ''))) > 254 or btrim(coalesce(p_email, '')) !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'invalid_email'; end if;
  select x.id, x.email, x.created_at into u from auth.users x where lower(x.email) = lower(btrim(p_email)) limit 1;
  perform public.admin_log('purchases_lookup', 'user', coalesce(u.id::text, 'not_found'), p_reason, jsonb_build_object('found', u.id is not null));
  if u.id is null then return null; end if;
  return jsonb_build_object(
    'id', u.id, 'email', u.email, 'created_at', u.created_at,
    'is_admin', exists (select 1 from public.admin_users a where a.user_id = u.id),
    'entitlements', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'pass', e.pass, 'source', e.source, 'source_ref', e.source_ref,
                       'payment_ref', e.payment_ref, 'market', e.market, 'price_variant', e.price_variant, 'sandbox', e.sandbox,
                       'granted_at', e.granted_at, 'revoked_at', e.revoked_at, 'revoke_reason', e.revoke_reason) order by e.granted_at), '[]'::jsonb)
                     from public.entitlements e where e.user_id = u.id),
    'backers', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'backer_ref', b.backer_ref, 'tier', b.tier, 'tier_pass', t.pass, 'founding', t.founding,
                  'redeemed_at', b.redeemed_at, 'revoked_at', b.revoked_at, 'entitlement_id', b.entitlement_id,
                  'licence_org', (select o.name from public.partner_orgs o where o.id = b.licence_org), 'credit_status', b.credit_status)
                  order by b.redeemed_at), '[]'::jsonb)
                from public.backers b left join public.backer_tiers t on t.id = b.tier where b.redeemed_by = u.id));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Service health: the backlog (moderators and admins; counts only)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_ops_backlog()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r text;
begin
  r := public.require_admin('moderator');
  return jsonb_build_object(
    'checked_at', now(),
    'open_reports', (select count(*) from public.reports x where x.status = 'open'),
    'oldest_open_report', (select min(x.created_at) from public.reports x where x.status = 'open'),
    'open_concerns', (select count(*) from public.concern_reports x where x.status = 'open'),
    'open_ai_reports', (select count(*) from public.ai_answer_reports x where x.status = 'open'),
    'open_filter_reviews', (select count(*) from public.filter_reviews x where x.status = 'open'),
    'pending_partners', (select count(*) from public.partner_orgs x where x.verification = 'pending'),
    -- support: concerns in the support categories that nobody has triaged yet count as new
    'support_open', (select count(*) from public.support_items s where s.status <> 'closed' and (r = 'admin' or not public.support_is_data(s.kind)))
                    + (select count(*) from public.concern_reports c where c.status = 'open' and public.support_concern_kind(c.category) is not null
                       and not exists (select 1 from public.support_items s where s.source = 'concern' and s.source_id = c.id))
                    + case when r = 'admin' then (select count(*) from public.pilot_feedback f
                       where not exists (select 1 from public.support_items s where s.source = 'feedback' and s.source_id = f.id)) else 0 end,
    'support_unassigned', (select count(*) from public.support_items s where s.status <> 'closed' and s.assignee is null and (r = 'admin' or not public.support_is_data(s.kind))),
    'data_requests_open', (select count(*) from public.support_items s where s.status <> 'closed' and public.support_is_data(s.kind)),
    'data_requests_overdue', (select count(*) from public.support_items s where s.status <> 'closed' and public.support_is_data(s.kind) and s.due_at < now()),
    'data_requests_due_7_days', (select count(*) from public.support_items s where s.status <> 'closed' and public.support_is_data(s.kind)
                                 and s.due_at >= now() and s.due_at < now() + interval '7 days'));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Subject access: the admin export includes the person's support items (wrapped, as 0018 and 0021 did).
-- ---------------------------------------------------------------------------------------------------
create or replace function public.support_export_for(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'status', s.status, 'subject', s.subject, 'details', s.details,
           'received_at', s.received_at, 'due_at', s.due_at, 'closed_at', s.closed_at, 'source', s.source,
           'notes', (select coalesce(jsonb_agg(jsonb_build_object('note', n.note, 'created_at', n.created_at) order by n.created_at), '[]'::jsonb)
                     from public.support_notes n where n.item_id = s.id)) order by s.received_at), '[]'::jsonb)
  from public.support_items s
  where s.user_id = p_user
     or (s.source = 'feedback' and exists (select 1 from public.pilot_feedback f where f.id = s.source_id and f.user_id = p_user))
     or (s.source = 'concern' and exists (select 1 from public.concern_reports c where c.id = s.source_id and c.reporter_id = p_user));
$$;

alter function public.admin_export_user(uuid, text) rename to admin_export_user_before_ops;
revoke execute on function public.admin_export_user_before_ops(uuid, text) from public, anon, authenticated;
create or replace function public.admin_export_user(p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  out := public.admin_export_user_before_ops(p_user, p_reason);   -- checks admin, requires a reason, writes the audit log
  return out || jsonb_build_object('support', public.support_export_for(p_user));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke execute on function public.support_concern_kind(text), public.support_is_data(text), public.support_item_for(text, uuid, text),
  public.support_source_gone(), public.support_forget_account(), public.support_item_json(public.support_items),
  public.admin_support_inbox(text), public.admin_support_update(text, uuid, text, text, text, text), public.admin_support_note(text, uuid, text),
  public.admin_support_create(text, text, text, text, date, text), public.admin_support_person(text, uuid, text),
  public.admin_purchases(text, text), public.admin_ops_backlog(), public.support_export_for(uuid), public.admin_export_user(uuid, text)
  from public, anon, authenticated;
-- Each admin_* function checks admin_users itself, so these grants only let a moderator's or admin's session in.
grant execute on function public.admin_support_inbox(text), public.admin_support_update(text, uuid, text, text, text, text),
  public.admin_support_note(text, uuid, text), public.admin_support_create(text, text, text, text, date, text),
  public.admin_support_person(text, uuid, text), public.admin_purchases(text, text), public.admin_ops_backlog(),
  public.admin_export_user(uuid, text) to authenticated;
-- support_item_for, support_item_json, support_export_for and the triggers run inside the functions above.
