-- Trial Run: Kickstarter backer rewards (the backers flag). Run after 0001 to 0005 and 0014 (it uses random_code(),
-- normalise_code(), has_contact_details(), the entitlements, the partner organisations, the admin roles and the
-- analytics catalogue).
--
-- Nothing here is used until accounts are switched on (www/config.js) AND the backers flag is on. The campaign's
-- rewards (owner-confirmed, goal £30,000):
--   thank-you          £5    Thank you: name on the supporters page
--   early-learner      £12   Early bird Learner pass
--   learner            £15   Learner pass
--   early-household    £20   Early bird Household pass
--   household          £25   Household pass
--   founding-household £45   Founding household: Household pass, founding-backer badge, name in the credits, a vote on
--                            what we build next, early access to test versions (sent by email, outside the app)
--   founding-licence   £99   Rescue or breeder founding licence: a year's partner licence (rescue or breeder plan)
--   sponsor-rescue     £250  Sponsor a rescue: a year's partner licence for a UK rescue of the backer's choice, and the
--                            backer's name on the supporters page with the rescue they sponsored. The backer redeems their
--                            own code (badge, credits, vote); an admin puts the licence on the rescue once it has a partner
--                            account (admin_backer_sponsor_licence), so the gift never depends on passing a code on.
-- "Founding" tiers (founding-household, founding-licence, sponsor-rescue) get the founding-backer badge, a place in the credits and the vote.
--
-- What this creates
--   backer_tiers         the tiers above, with what each gives. The ids and prices are those in www/data/backers.json
--                        (back.html's tiers; tests/backers.js checks they agree).
--   analytics_catalogue  two more events: backer_code_redeemed (the tier) and backer_vote_cast (docs/analytics.md).
--   backers              one row per backer, imported by an admin from Kickstarter's backer report: the backer number,
--                        the tier, the email address (only to send the code; deleted on a timetable, see Retention), a
--                        HASH of their single-use code (never the code), the last 4 characters of the code (to help
--                        with support), the name they chose for the credits (only if they gave one) and the rescue they
--                        sponsored. Who redeemed it, when, the pass it gave, and the organisation a partner licence went on.
--   backer_attempts      redemption attempts (who, when, whether it worked), for the rate limit. Kept 30 days.
--   backer_polls, backer_poll_options, backer_votes
--                        the founding backers' vote on "what we build next": options set by admins, one vote per
--                        founding backer code (so one per founding household), results to admins and, as percentages,
--                        to people who have voted.
--   backer_supporters    a view of approved names only (group, name, and the rescue for sponsors). The public key can
--                        read it: www/supporters.html and the app's Credits screen.
--
-- Security model (same approach as 0001 to 0005)
--   RLS is on for every new table and nobody can read or write them through the API: everything goes through the
--   functions below. Codes are made on the server (random_code(16): 16 characters from a 32-letter alphabet with no
--   0/O or 1/I, so 80 bits) and returned ONCE to the admin who imported the backers, for the mailing; only their
--   SHA-256 hash is stored, so a copy of the database does not give anyone a code. A code works once. Redemption needs
--   a signed-in account and is rate limited: 5 failed attempts in 15 minutes or 20 in a day per account, and a pause for
--   everyone after 300 failed attempts in 10 minutes. The grant is made here (security definer), never by the app.
--   Credit names are shown only after an admin approves them (the console shows word filter hits as a hint; approving
--   is a person's decision). Every admin_* function needs the admin role and a reason, and records it in admin_audit.
--
-- Retention (docs/backers.md; privacy.html section 7)
--   - Backer email addresses: deleted 30 days after the code is redeemed, and for codes nobody redeemed, 18 months
--     after import (the end of reward fulfilment). Admins can delete them all sooner in the console once the codes
--     are mailed (admin_backers_forget_emails). purge_backer_data() does the timetable (pg_cron, commented out below).
--   - Household email addresses from the survey are never stored: the console shows them in the export only.
--   - Redemption attempts: 30 days.
--   - If the person who redeemed a code deletes their account, the row keeps the tier and that the code was used (the
--     record of the reward), and loses their credit name and email address straight away.
--   - Credit names, rescues and votes: until the person withdraws their name (in the app), or asks us.


-- ---------------------------------------------------------------------------------------------------
-- Passes from backer codes are a new source of entitlements
-- ---------------------------------------------------------------------------------------------------
alter table public.entitlements drop constraint if exists entitlements_source_check;
alter table public.entitlements add constraint entitlements_source_check
  check (source in ('stripe', 'app_store', 'play_store', 'partner', 'admin', 'backer'));


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.backer_tiers (
  id              text primary key check (id in ('thank-you', 'early-learner', 'learner', 'early-household', 'household', 'founding-household',
                  'founding-licence', 'sponsor-rescue')),   -- the ids in www/data/backers.json
  pledge_gbp      integer not null check (pledge_gbp > 0),
  pass            text check (pass in ('learner', 'household')),
  founding        boolean not null default false,                        -- badge, credits and the vote
  partner_months  integer not null default 0 check (partner_months between 0 and 24),
  partner_types   text[] not null default '{}' check (partner_types <@ array['rescue', 'breeder', 'club', 'council']::text[]),
  supporter_group text check (supporter_group in ('thanks', 'founding', 'sponsor')),   -- where an approved name is shown
  takes_rescue    boolean not null default false,                        -- the backer names a rescue (sponsor)
  check ((partner_months > 0) = (cardinality(partner_types) > 0))
);
insert into public.backer_tiers (id, pledge_gbp, pass, founding, partner_months, partner_types, supporter_group, takes_rescue) values
  ('thank-you',         5, null,        false,  0, '{}',               'thanks',   false),
  ('early-learner',    12, 'learner',   false,  0, '{}',               null,       false),
  ('learner',          15, 'learner',   false,  0, '{}',               null,       false),
  ('early-household',  20, 'household', false,  0, '{}',               null,       false),
  ('household',        25, 'household', false,  0, '{}',               null,       false),
  ('founding-household',45, 'household', true,   0, '{}',               'founding', false),
  ('founding-licence', 99, null,        true,  12, '{rescue,breeder}', 'founding', false),
  ('sponsor-rescue',  250, null,        true,  12, '{rescue}',         'sponsor',  true);

create table public.backers (
  id              uuid primary key default gen_random_uuid(),
  batch           text not null check (char_length(btrim(batch)) between 1 and 60),
  backer_ref      text not null unique check (char_length(btrim(backer_ref)) between 1 and 80),   -- Kickstarter backer number or UID
  tier            text not null references public.backer_tiers (id),
  email           text check (email is null or (char_length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  code_hash       text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  code_hint       text not null check (code_hint ~ '^[A-Z0-9]{4}$'),
  issued_at       timestamptz not null default now(),
  reissues        integer not null default 0 check (reissues >= 0),
  credit_name     text check (credit_name is null or (char_length(btrim(credit_name)) between 1 and 60 and not public.has_contact_details(credit_name))),
  credit_status   text not null default 'none' check (credit_status in ('none', 'pending', 'approved', 'rejected')),
  credit_at       timestamptz,                                    -- when the name was last given or decided
  rescue_name     text check (rescue_name is null or (char_length(btrim(rescue_name)) between 2 and 80 and not public.has_contact_details(rescue_name))),
  redeemed_by     uuid references auth.users (id) on delete set null,
  redeemed_at     timestamptz,
  licence_org     uuid references public.partner_orgs (id) on delete set null,   -- where a partner licence went
  licence_at      timestamptz,
  entitlement_id  uuid references public.entitlements (id) on delete set null,
  revoked_at      timestamptz,
  email_purged_at timestamptz,
  created_at      timestamptz not null default now(),
  check ((credit_name is null) = (credit_status = 'none'))
);
create index backers_redeemed_by_idx on public.backers (redeemed_by) where redeemed_by is not null;
create index backers_credit_idx on public.backers (credit_status) where credit_status <> 'none';

create table public.backer_attempts (
  id      uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  ok      boolean not null,
  at      timestamptz not null default now()
);
create index backer_attempts_user_idx on public.backer_attempts (user_id, at desc);
create index backer_attempts_failed_idx on public.backer_attempts (at desc) where not ok;

create table public.backer_polls (
  id         uuid primary key default gen_random_uuid(),
  question   text not null check (char_length(btrim(question)) between 5 and 200),
  status     text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  created_at timestamptz not null default now(),
  opened_at  timestamptz,
  closed_at  timestamptz
);
create table public.backer_poll_options (
  id       uuid primary key default gen_random_uuid(),
  poll_id  uuid not null references public.backer_polls (id) on delete cascade,
  label    text not null check (char_length(btrim(label)) between 1 and 120),
  position smallint not null check (position between 1 and 20),
  unique (poll_id, position),
  unique (poll_id, id)
);
create table public.backer_votes (
  poll_id   uuid not null references public.backer_polls (id) on delete cascade,
  option_id uuid not null,
  backer_id uuid not null references public.backers (id) on delete cascade,
  user_id   uuid references auth.users (id) on delete set null,
  voted_at  timestamptz not null default now(),
  primary key (poll_id, backer_id),
  foreign key (poll_id, option_id) references public.backer_poll_options (poll_id, id) on delete cascade
);
create unique index backer_votes_user_idx on public.backer_votes (poll_id, user_id) where user_id is not null;

-- When the person who redeemed a code deletes their account (redeemed_by is set to null by the foreign key), their
-- credit name and email address go too. The row stays as the record that the reward was given.
create or replace function public.backers_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.redeemed_by is not null and new.redeemed_by is null then
    new.credit_name := null; new.credit_status := 'none'; new.credit_at := null;
    if new.email is not null then new.email := null; new.email_purged_at := now(); end if;
  end if;
  return new;
end;
$$;
create trigger backers_before_update before update on public.backers
  for each row execute function public.backers_before_update();

alter table public.backer_tiers        enable row level security;
alter table public.backers             enable row level security;
alter table public.backer_attempts     enable row level security;
alter table public.backer_polls        enable row level security;
alter table public.backer_poll_options enable row level security;
alter table public.backer_votes        enable row level security;
-- No policies: nobody reads or writes these tables through the API. The functions below are the only way in.
revoke all on public.backer_tiers, public.backers, public.backer_attempts, public.backer_polls, public.backer_poll_options,
  public.backer_votes from public, anon, authenticated;

-- Approved names only, for www/supporters.html and the app's Credits screen. It runs with the owner's rights (not the
-- caller's), so it can read the approved rows of backers and nothing else leaves it: no ids, emails, codes or tiers.
create view public.backer_supporters with (security_invoker = false) as
  select t.supporter_group as grp, btrim(b.credit_name) as name,
         case when t.takes_rescue then btrim(b.rescue_name) end as rescue
  from public.backers b
  join public.backer_tiers t on t.id = b.tier
  where b.credit_status = 'approved' and b.credit_name is not null and b.revoked_at is null and t.supporter_group is not null;
revoke all on public.backer_supporters from public, anon, authenticated;
grant select on public.backer_supporters to anon, authenticated;

-- Two analytics events (0014's catalogue; www/js/app/features/analytics/catalogue.js and docs/analytics.md list them too).
insert into public.analytics_catalogue (event, props) values
  ('backer_code_redeemed', '{"tier":"id"}'),
  ('backer_vote_cast', '{}')
on conflict (event) do update set props = excluded.props;


-- ---------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------
-- The hash a code is stored under: SHA-256 of the code with spaces, dashes and case taken out.
create or replace function public.backer_code_hash(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(public.normalise_code(p_code), 'sha256'), 'hex');
$$;

-- A new code, shown as four groups of four: K7QM-3XRA-PZ2D-HN8W.
create or replace function public.backer_new_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select regexp_replace(public.random_code(16), '(.{4})(?!$)', '\1-', 'g');
$$;

-- A partner licence: the plan for the organisation's type (rescue or breeder) for p_months from today, or from the end
-- of the same plan if it runs later (two licences on one organisation give two years). An open-ended plan stays open.
-- Recorded in the organisation's own log. Returns the new end date (null: open-ended).
create or replace function public.backer_extend_plan(p_org uuid, p_months integer, p_tier text)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.partner_orgs%rowtype;
  base date;
begin
  select * into o from public.partner_orgs x where x.id = p_org for update;
  base := case when o.plan = o.type and o.plan_until is not null and o.plan_until > current_date then o.plan_until else current_date end;
  update public.partner_orgs x
    set plan = o.type,
        plan_until = case when o.plan = o.type and o.plan_until is null then null else (base + make_interval(months => p_months))::date end
    where x.id = o.id returning * into o;
  perform public.partner_log(o.id, 'backer_licence', jsonb_build_object('tier', p_tier, 'months', p_months, 'until', o.plan_until));
  return o.plan_until;
end;
$$;

-- One redeemed code, as the app sees it.
create or replace function public.backer_row_json(b public.backers)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', b.id, 'tier', t.id, 'pass', t.pass, 'founding', t.founding, 'group', t.supporter_group,
    'takes_rescue', t.takes_rescue, 'partner_months', t.partner_months, 'credit_name', b.credit_name, 'credit_status', b.credit_status,
    'rescue_name', b.rescue_name, 'redeemed_at', b.redeemed_at,
    'org', (select jsonb_build_object('id', o.id, 'name', o.name, 'plan', o.plan, 'plan_until', o.plan_until) from public.partner_orgs o where o.id = b.licence_org))
  from public.backer_tiers t where t.id = b.tier;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Functions for people with a code (signed in)
-- ---------------------------------------------------------------------------------------------------

-- Redeem a code. Failures are returned (not raised) so the attempt is recorded for the rate limit:
--   { ok: true, backer: {...}, already?: true }
--   { ok: false, error: 'code_invalid' | 'code_used' | 'too_many_attempts' }
--   { ok: false, error: 'choose_org', orgs: [{ id, name, type }] }   a partner licence: say which organisation
--   { ok: false, error: 'needs_org', types: [...] }                   a partner licence, and no organisation to put it on
--   { ok: false, error: 'org_not_allowed', types: [...] }             not an owner of that organisation, or the wrong type
-- Raises not_signed_in.
create or replace function public.backer_redeem(p_code text, p_org uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  b public.backers%rowtype;
  t public.backer_tiers%rowtype;
  o public.partner_orgs%rowtype;
  c text := public.normalise_code(p_code);
  eid uuid;
  orgs jsonb;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if (select count(*) from public.backer_attempts a where a.user_id = uid and not a.ok and a.at > now() - interval '15 minutes') >= 5
     or (select count(*) from public.backer_attempts a where a.user_id = uid and not a.ok and a.at > now() - interval '1 day') >= 20
     or (select count(*) from public.backer_attempts a where not a.ok and a.at > now() - interval '10 minutes') >= 300 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;
  if char_length(c) = 16 then
    select * into b from public.backers x where x.code_hash = public.backer_code_hash(c) for update;
  end if;
  if b.id is null or b.revoked_at is not null then
    insert into public.backer_attempts (user_id, ok) values (uid, false);
    return jsonb_build_object('ok', false, 'error', 'code_invalid');
  end if;
  if b.redeemed_at is not null then
    if b.redeemed_by = uid then
      insert into public.backer_attempts (user_id, ok) values (uid, true);
      return jsonb_build_object('ok', true, 'already', true, 'backer', public.backer_row_json(b));
    end if;
    insert into public.backer_attempts (user_id, ok) values (uid, false);
    return jsonb_build_object('ok', false, 'error', 'code_used');
  end if;
  select * into t from public.backer_tiers x where x.id = b.tier;

  -- A partner licence goes on an organisation the person owns, of a type the tier allows. (A sponsored licence is put
  -- on the backer's chosen rescue by an admin instead: admin_backer_sponsor_licence.)
  if t.partner_months > 0 and not t.takes_rescue then
    insert into public.backer_attempts (user_id, ok) values (uid, true);   -- a right code: not a failed attempt
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'type', x.type) order by x.created_at), '[]'::jsonb) into orgs
      from public.partner_orgs x join public.partner_members m on m.org_id = x.id and m.user_id = uid and m.role = 'owner'
      where x.type = any (t.partner_types);
    if p_org is null then
      if jsonb_array_length(orgs) = 0 then return jsonb_build_object('ok', false, 'error', 'needs_org', 'types', to_jsonb(t.partner_types)); end if;
      return jsonb_build_object('ok', false, 'error', 'choose_org', 'orgs', orgs);
    end if;
    select x.* into o from public.partner_orgs x join public.partner_members m on m.org_id = x.id and m.user_id = uid and m.role = 'owner'
      where x.id = p_org and x.type = any (t.partner_types);
    if o.id is null then return jsonb_build_object('ok', false, 'error', 'org_not_allowed', 'types', to_jsonb(t.partner_types)); end if;
    perform public.backer_extend_plan(o.id, t.partner_months, t.id);
  else
    insert into public.backer_attempts (user_id, ok) values (uid, true);
  end if;

  if t.pass is not null then
    insert into public.entitlements (user_id, pass, source, source_ref) values (uid, t.pass, 'backer', 'backer:' || b.id::text)
      returning id into eid;
  end if;
  update public.backers x set redeemed_by = uid, redeemed_at = now(), licence_org = o.id, licence_at = case when o.id is not null then now() end, entitlement_id = eid
    where x.id = b.id returning * into b;
  return jsonb_build_object('ok', true, 'backer', public.backer_row_json(b));
end;
$$;

-- The caller's redeemed codes: { founding: bool, backers: [...] }. Raises not_signed_in.
create or replace function public.backer_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  return jsonb_build_object(
    'founding', exists (select 1 from public.backers b join public.backer_tiers t on t.id = b.tier
                        where b.redeemed_by = uid and b.revoked_at is null and t.founding),
    'backers', coalesce((select jsonb_agg(public.backer_row_json(b) order by b.redeemed_at) from public.backers b
                         where b.redeemed_by = uid and b.revoked_at is null), '[]'::jsonb));
end;
$$;

-- Give, change or withdraw the name shown for one of the caller's codes (an empty name withdraws it). A new name
-- waits for an admin to approve it. p_rescue only for the sponsor tier. Errors: not_signed_in, not_found,
-- not_allowed (this tier shows no names), invalid_input, contact_details.
create or replace function public.backer_set_credit(p_backer uuid, p_name text, p_rescue text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  b public.backers%rowtype;
  t public.backer_tiers%rowtype;
  n text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
  r text := nullif(btrim(regexp_replace(coalesce(p_rescue, ''), '\s+', ' ', 'g')), '');
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into b from public.backers x where x.id = p_backer and x.redeemed_by = uid and x.revoked_at is null for update;
  if b.id is null then raise exception 'not_found'; end if;
  select * into t from public.backer_tiers x where x.id = b.tier;
  if t.supporter_group is null then raise exception 'not_allowed'; end if;
  if n is null then
    update public.backers x set credit_name = null, credit_status = 'none', credit_at = now() where x.id = b.id;
    return 'none';
  end if;
  if char_length(n) > 60 or (r is not null and (not t.takes_rescue or char_length(r) not between 2 and 80)) then raise exception 'invalid_input'; end if;
  if public.has_contact_details(n) or public.has_contact_details(r) then raise exception 'contact_details'; end if;
  if b.credit_name is not distinct from n and (not t.takes_rescue or b.rescue_name is not distinct from coalesce(r, b.rescue_name)) and b.credit_status <> 'none' then
    return b.credit_status;   -- nothing changed: an approved name stays approved
  end if;
  update public.backers x set credit_name = n, credit_status = 'pending', credit_at = now(),
    rescue_name = case when t.takes_rescue then coalesce(r, x.rescue_name) else x.rescue_name end
    where x.id = b.id;
  return 'pending';
end;
$$;

-- Results of a poll as whole percentages: [{ id, label, pct }] (and counts for admins).
create or replace function public.backer_poll_results(p_poll uuid, p_counts boolean default false)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with tot as (select count(*)::numeric as n from public.backer_votes v where v.poll_id = p_poll)
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
           'pct', case when tot.n > 0 then round(100 * (select count(*) from public.backer_votes v where v.option_id = o.id and v.poll_id = p_poll) / tot.n) else 0 end)
           || case when p_counts then jsonb_build_object('votes', (select count(*) from public.backer_votes v where v.option_id = o.id and v.poll_id = p_poll)) else '{}'::jsonb end
         order by o.position), '[]'::jsonb)
  from public.backer_poll_options o, tot where o.poll_id = p_poll;
$$;

-- Open and closed polls for a founding backer: [{ id, question, status, options: [{ id, label }], voted: option id or
-- null, results: [{ id, label, pct }] once they have voted }]. Someone who is not a founding backer gets [].
create or replace function public.backer_polls_for_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.backers b join public.backer_tiers t on t.id = b.tier
                 where b.redeemed_by = uid and b.revoked_at is null and t.founding) then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'question', p.question, 'status', p.status,
      'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label) order by o.position) from public.backer_poll_options o where o.poll_id = p.id),
      'voted', v.option_id,
      'results', case when v.option_id is not null then public.backer_poll_results(p.id) end) order by p.opened_at desc)
    from public.backer_polls p
    left join public.backer_votes v on v.poll_id = p.id and v.user_id = uid
    where p.status in ('open', 'closed') and p.opened_at is not null), '[]'::jsonb);
end;
$$;

-- Vote. One vote per founding backer code in each poll (and one per account). Returns the results as percentages.
-- Errors: not_signed_in, not_backer, poll_closed, already_voted, invalid_input.
create or replace function public.backer_vote(p_poll uuid, p_option uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  bid uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.backers b join public.backer_tiers t on t.id = b.tier
                 where b.redeemed_by = uid and b.revoked_at is null and t.founding) then
    raise exception 'not_backer';
  end if;
  if not exists (select 1 from public.backer_polls p where p.id = p_poll and p.status = 'open') then raise exception 'poll_closed'; end if;
  if not exists (select 1 from public.backer_poll_options o where o.id = p_option and o.poll_id = p_poll) then raise exception 'invalid_input'; end if;
  if exists (select 1 from public.backer_votes v where v.poll_id = p_poll and v.user_id = uid) then raise exception 'already_voted'; end if;
  select b.id into bid from public.backers b join public.backer_tiers t on t.id = b.tier
    where b.redeemed_by = uid and b.revoked_at is null and t.founding
      and not exists (select 1 from public.backer_votes v where v.poll_id = p_poll and v.backer_id = b.id)
    order by b.redeemed_at limit 1;
  if bid is null then raise exception 'already_voted'; end if;
  insert into public.backer_votes (poll_id, option_id, backer_id, user_id) values (p_poll, p_option, bid, uid);
  return public.backer_poll_results(p_poll);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Admin functions (admins only; every call needs a reason and is recorded in admin_audit)
-- ---------------------------------------------------------------------------------------------------

-- Import backers from the console's mapping step and make their codes. p_rows: [{ ref, tier, email, name, rescue }]
-- (at most 5000 a call). Returns { created: [{ id, ref, tier, email, code }], skipped: [ref...], invalid: [{ row, ref,
-- problem }] }. The codes in "created" are shown only this once: the database keeps their hashes.
-- A backer number already imported is skipped (use admin_backer_reissue for a new code).
create or replace function public.admin_backers_import(p_batch text, p_rows jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  i integer := 0;
  ref text; tier text; em text; nm text; rs text; code text;
  bid uuid;
  created jsonb := '[]'::jsonb;
  skipped jsonb := '[]'::jsonb;
  invalid jsonb := '[]'::jsonb;
  t public.backer_tiers%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if char_length(btrim(coalesce(p_batch, ''))) not between 1 and 60 or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'invalid_input';
  end if;
  for r in select x from jsonb_array_elements(p_rows) x loop
    i := i + 1;
    ref := nullif(btrim(r ->> 'ref'), '');
    tier := r ->> 'tier';
    em := nullif(lower(btrim(coalesce(r ->> 'email', ''))), '');
    nm := nullif(btrim(regexp_replace(coalesce(r ->> 'name', ''), '\s+', ' ', 'g')), '');
    rs := nullif(btrim(regexp_replace(coalesce(r ->> 'rescue', ''), '\s+', ' ', 'g')), '');
    select * into t from public.backer_tiers x where x.id = tier;
    if ref is null or char_length(ref) > 80 or t.id is null then
      invalid := invalid || jsonb_build_object('row', i, 'ref', left(ref, 80), 'problem', case when ref is null then 'no_backer_number' when t.id is null then 'no_tier' else 'backer_number_too_long' end);
      continue;
    end if;
    if em is not null and (char_length(em) > 254 or em !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
      invalid := invalid || jsonb_build_object('row', i, 'ref', ref, 'problem', 'bad_email');
      continue;
    end if;
    if exists (select 1 from public.backers x where x.backer_ref = ref) then skipped := skipped || to_jsonb(ref); continue; end if;
    -- A name or rescue that is too long or holds contact details is left out (the backer can add one in the app).
    if t.supporter_group is null or char_length(nm) > 60 or public.has_contact_details(nm) then nm := null; end if;
    if not t.takes_rescue or char_length(rs) not between 2 and 80 or public.has_contact_details(rs) then rs := null; end if;
    code := public.backer_new_code();
    insert into public.backers (batch, backer_ref, tier, email, code_hash, code_hint, credit_name, credit_status, credit_at, rescue_name)
      values (btrim(p_batch), ref, t.id, em, public.backer_code_hash(code), right(public.normalise_code(code), 4), nm,
              case when nm is null then 'none' else 'pending' end, case when nm is null then null else now() end, rs)
      returning id into bid;
    created := created || jsonb_build_object('id', bid, 'ref', ref, 'tier', t.id, 'email', em, 'code', code);
  end loop;
  perform public.admin_log('backers_imported', 'backers', left(btrim(p_batch), 100), p_reason,
    jsonb_build_object('created', jsonb_array_length(created), 'skipped', jsonb_array_length(skipped), 'invalid', jsonb_array_length(invalid)));
  return jsonb_build_object('created', created, 'skipped', skipped, 'invalid', invalid);
end;
$$;

-- Records that the codes were downloaded (the CSV is made in the console from the import or reissue result).
create or replace function public.admin_backers_exported(p_rows integer, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin', p_reason);
  perform public.admin_log('export_backer_codes_csv', 'export', 'backer_codes_csv', p_reason, jsonb_build_object('rows', p_rows));
end;
$$;

-- Backers, newest first, with counts by tier. p_search matches the backer number, email or code hint. Viewing is recorded.
create or replace function public.admin_backers(p_search text default null, p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  q text := nullif(lower(btrim(coalesce(p_search, ''))), '');
begin
  perform public.require_admin('admin');
  perform public.admin_log('backers_viewed', 'backers', null, 'Viewed in the admin console', jsonb_build_object('search', q is not null));
  return jsonb_build_object(
    'tiers', (select coalesce(jsonb_agg(jsonb_build_object('tier', t.id, 'pledge_gbp', t.pledge_gbp,
                'backers', (select count(*) from public.backers b where b.tier = t.id and b.revoked_at is null),
                'redeemed', (select count(*) from public.backers b where b.tier = t.id and b.revoked_at is null and b.redeemed_at is not null))
              order by t.pledge_gbp), '[]'::jsonb) from public.backer_tiers t),
    'emails_held', (select count(*) from public.backers b where b.email is not null),
    'backers', (select coalesce(jsonb_agg(x order by x ->> 'created_at' desc), '[]'::jsonb) from (
      select jsonb_build_object('id', b.id, 'batch', b.batch, 'ref', b.backer_ref, 'tier', b.tier, 'email', b.email, 'code_hint', b.code_hint,
        'issued_at', b.issued_at, 'reissues', b.reissues, 'redeemed_at', b.redeemed_at, 'org', b.licence_org, 'licence_at', b.licence_at, 'credit_name', b.credit_name,
        'credit_status', b.credit_status, 'rescue_name', b.rescue_name, 'revoked_at', b.revoked_at, 'created_at', b.created_at) as x
      from public.backers b
      where q is null or lower(b.backer_ref) = q or lower(coalesce(b.email, '')) = q or lower(b.code_hint) = right(public.normalise_code(q), 4)
            or lower(b.backer_ref) like '%' || replace(replace(q, '%', ''), '_', '') || '%'
      order by b.created_at desc limit greatest(1, least(coalesce(p_limit, 200), 1000))) s));
end;
$$;

-- A new code for a backer who lost theirs (only if it was not redeemed). The old code stops working. Returns the code.
create or replace function public.admin_backer_reissue(p_backer uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  code text := public.backer_new_code();
  b public.backers%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  update public.backers x set code_hash = public.backer_code_hash(code), code_hint = right(public.normalise_code(code), 4),
    issued_at = now(), reissues = x.reissues + 1
    where x.id = p_backer and x.redeemed_at is null and x.revoked_at is null returning * into b;
  if b.id is null then raise exception 'not_found'; end if;
  perform public.admin_log('backer_code_reissued', 'backer', b.id::text, p_reason, jsonb_build_object('ref', b.backer_ref, 'tier', b.tier));
  return code;
end;
$$;

-- Cancel a backer's code (a refunded or cancelled pledge). p_confirm must be 'REVOKE'. A pass it gave is revoked too;
-- a partner licence it gave is changed by hand in the Partners tab (the organisation may have paid for more since).
create or replace function public.admin_backer_revoke(p_backer uuid, p_reason text, p_confirm text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.backers%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if coalesce(p_confirm, '') <> 'REVOKE' then raise exception 'confirm_required'; end if;
  update public.backers x set revoked_at = now() where x.id = p_backer and x.revoked_at is null returning * into b;
  if b.id is null then raise exception 'not_found'; end if;
  if b.entitlement_id is not null then
    update public.entitlements e set revoked_at = now(), revoke_reason = 'admin' where e.id = b.entitlement_id and e.revoked_at is null;
  end if;
  perform public.admin_log('backer_code_revoked', 'backer', b.id::text, p_reason,
    jsonb_build_object('ref', b.backer_ref, 'tier', b.tier, 'redeemed', b.redeemed_at is not null, 'org', b.licence_org));
end;
$$;

-- Put a sponsored licence (the sponsor tier) on the rescue the backer chose, once it has a partner account. Once per
-- code. Errors: not_found (no such sponsor code, revoked, or its licence already given), org_not_allowed (not a rescue).
create or replace function public.admin_backer_sponsor_licence(p_backer uuid, p_org uuid, p_reason text)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.backers%rowtype;
  t public.backer_tiers%rowtype;
  until date;
begin
  perform public.require_admin('admin', p_reason);
  select x.* into b from public.backers x join public.backer_tiers y on y.id = x.tier
    where x.id = p_backer and y.takes_rescue and x.revoked_at is null and x.licence_org is null for update of x;
  if b.id is null then raise exception 'not_found'; end if;
  select * into t from public.backer_tiers x where x.id = b.tier;
  if not exists (select 1 from public.partner_orgs o where o.id = p_org and o.type = any (t.partner_types)) then raise exception 'org_not_allowed'; end if;
  until := public.backer_extend_plan(p_org, t.partner_months, t.id);
  update public.backers x set licence_org = p_org, licence_at = now() where x.id = b.id;
  perform public.admin_log('backer_sponsor_licence', 'partner_org', p_org::text, p_reason, jsonb_build_object('ref', b.backer_ref, 'until', until));
  return until;
end;
$$;

-- Names waiting for a decision (or 'approved', 'rejected', 'all'), with word filter hits as a hint for the admin.
create or replace function public.admin_backer_credits(p_status text default 'pending')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  if p_status is null or p_status not in ('pending', 'approved', 'rejected', 'all') then raise exception 'invalid_input'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'ref', b.backer_ref, 'tier', b.tier, 'group', t.supporter_group,
      'name', b.credit_name, 'rescue', b.rescue_name, 'status', b.credit_status, 'at', b.credit_at, 'redeemed', b.redeemed_at is not null,
      'filter', public.word_filter_hits(concat_ws(' ', b.credit_name, b.rescue_name))) order by b.credit_at, b.id)
    from public.backers b join public.backer_tiers t on t.id = b.tier
    where b.credit_status <> 'none' and b.revoked_at is null and (p_status = 'all' or b.credit_status = p_status)), '[]'::jsonb);
end;
$$;

-- Approve or reject a name. An admin may correct the name or rescue at the same time (p_name, p_rescue).
create or replace function public.admin_backer_credit(p_backer uuid, p_decision text, p_reason text, p_name text default null, p_rescue text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.backers%rowtype;
  n text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
  r text := nullif(btrim(regexp_replace(coalesce(p_rescue, ''), '\s+', ' ', 'g')), '');
begin
  perform public.require_admin('admin', p_reason);
  if p_decision is null or p_decision not in ('approve', 'reject') then raise exception 'invalid_input'; end if;
  update public.backers x set
      credit_name = coalesce(n, x.credit_name),
      rescue_name = case when r is not null and exists (select 1 from public.backer_tiers t where t.id = x.tier and t.takes_rescue) then r else x.rescue_name end,
      credit_status = case when p_decision = 'approve' then 'approved' else 'rejected' end, credit_at = now()
    where x.id = p_backer and x.credit_status <> 'none' and x.revoked_at is null returning * into b;
  if b.id is null then raise exception 'not_found'; end if;
  perform public.admin_log('backer_credit_' || case when p_decision = 'approve' then 'approved' else 'rejected' end, 'backer', b.id::text, p_reason,
    jsonb_build_object('ref', b.backer_ref, 'edited', n is not null or r is not null));
end;
$$;

-- Polls with their options and results (counts and percentages).
create or replace function public.admin_backer_polls()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin('admin');
  return jsonb_build_object(
    'voters', (select count(*) from public.backers b join public.backer_tiers t on t.id = b.tier where t.founding and b.redeemed_at is not null and b.revoked_at is null),
    'polls', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'question', p.question, 'status', p.status, 'created_at', p.created_at,
        'opened_at', p.opened_at, 'closed_at', p.closed_at, 'votes', (select count(*) from public.backer_votes v where v.poll_id = p.id),
        'results', public.backer_poll_results(p.id, true)) order by p.created_at desc) from public.backer_polls p), '[]'::jsonb));
end;
$$;

-- A new poll (a draft) with 2 to 10 options.
create or replace function public.admin_backer_poll_create(p_question text, p_options text[], p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  pid uuid;
  opts text[] := array(select btrim(o) from unnest(coalesce(p_options, '{}')) o where btrim(o) <> '');
begin
  perform public.require_admin('admin', p_reason);
  if char_length(btrim(coalesce(p_question, ''))) not between 5 and 200 or cardinality(opts) not between 2 and 10
     or exists (select 1 from unnest(opts) o where char_length(o) > 120) then
    raise exception 'invalid_input';
  end if;
  insert into public.backer_polls (question) values (btrim(p_question)) returning id into pid;
  insert into public.backer_poll_options (poll_id, label, position) select pid, o, n from unnest(opts) with ordinality as u(o, n);
  perform public.admin_log('backer_poll_created', 'backer_poll', pid::text, p_reason, jsonb_build_object('options', cardinality(opts)));
  return pid;
end;
$$;

-- Open a draft poll, or close an open one.
create or replace function public.admin_backer_poll_status(p_poll uuid, p_status text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.backer_polls%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if p_status is null or p_status not in ('open', 'closed') then raise exception 'invalid_input'; end if;
  update public.backer_polls x set status = p_status,
      opened_at = case when p_status = 'open' then now() else x.opened_at end,
      closed_at = case when p_status = 'closed' then now() else null end
    where x.id = p_poll and ((p_status = 'open' and x.status = 'draft') or (p_status = 'closed' and x.status = 'open'))
    returning * into p;
  if p.id is null then raise exception 'not_found'; end if;
  perform public.admin_log('backer_poll_' || p_status, 'backer_poll', p.id::text, p_reason, '{}'::jsonb);
end;
$$;

-- Delete every backer email address now (once the codes are mailed). p_confirm must be 'DELETE'. Returns how many.
create or replace function public.admin_backers_forget_emails(p_reason text, p_confirm text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform public.require_admin('admin', p_reason);
  if coalesce(p_confirm, '') <> 'DELETE' then raise exception 'confirm_required'; end if;
  update public.backers b set email = null, email_purged_at = now() where b.email is not null;
  get diagnostics n = row_count;
  perform public.admin_log('backer_emails_deleted', 'backers', null, p_reason, jsonb_build_object('rows', n));
  return n;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Retention: run daily (pg_cron below, or the email Worker's daily job). Nobody can run it through the API.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.purge_backer_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e integer;
  a integer;
begin
  update public.backers b set email = null, email_purged_at = now()
    where b.email is not null and ((b.redeemed_at is not null and b.redeemed_at < now() - interval '30 days')
                                   or b.issued_at < now() - interval '18 months' or b.revoked_at is not null);
  get diagnostics e = row_count;
  delete from public.backer_attempts x where x.at < now() - interval '30 days';
  get diagnostics a = row_count;
  return jsonb_build_object('emails', e, 'attempts', a);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Who can run what
-- ---------------------------------------------------------------------------------------------------
revoke execute on function public.backers_before_update(), public.backer_code_hash(text), public.backer_new_code(),
  public.backer_extend_plan(uuid, integer, text), public.admin_backer_sponsor_licence(uuid, uuid, text),
  public.backer_row_json(public.backers), public.backer_redeem(text, uuid), public.backer_status(), public.backer_set_credit(uuid, text, text),
  public.backer_poll_results(uuid, boolean), public.backer_polls_for_me(), public.backer_vote(uuid, uuid),
  public.admin_backers_import(text, jsonb, text), public.admin_backers_exported(integer, text), public.admin_backers(text, integer),
  public.admin_backer_reissue(uuid, text), public.admin_backer_revoke(uuid, text, text), public.admin_backer_credits(text),
  public.admin_backer_credit(uuid, text, text, text, text), public.admin_backer_polls(), public.admin_backer_poll_create(text, text[], text),
  public.admin_backer_poll_status(uuid, text, text), public.admin_backers_forget_emails(text, text), public.purge_backer_data()
  from public, anon, authenticated;

grant execute on function public.backer_redeem(text, uuid)               to authenticated;
grant execute on function public.backer_status()                         to authenticated;
grant execute on function public.backer_set_credit(uuid, text, text)     to authenticated;
grant execute on function public.backer_polls_for_me()                   to authenticated;
grant execute on function public.backer_vote(uuid, uuid)                 to authenticated;
-- Every admin_* function checks admin_users itself, so these grants only let an admin's own session in.
grant execute on function public.admin_backers_import(text, jsonb, text), public.admin_backers_exported(integer, text),
  public.admin_backers(text, integer), public.admin_backer_reissue(uuid, text), public.admin_backer_revoke(uuid, text, text),
  public.admin_backer_sponsor_licence(uuid, uuid, text), public.admin_backer_credits(text), public.admin_backer_credit(uuid, text, text, text, text), public.admin_backer_polls(),
  public.admin_backer_poll_create(text, text[], text), public.admin_backer_poll_status(uuid, text, text),
  public.admin_backers_forget_emails(text, text)
  to authenticated;
-- backer_code_hash, backer_new_code, backer_extend_plan, backer_row_json, backer_poll_results, the trigger and
-- purge_backer_data: nobody
-- through the API. They run inside the functions above.

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.purge_backer_data() to service_role;
  end if;
end $$;

-- Optional: daily retention job (needs pg_cron). Left commented out, like the other migrations' jobs.
-- select cron.schedule('trialrun-backers', '41 3 * * *', $$ select public.purge_backer_data(); $$);
-- To stop it later: select cron.unschedule('trialrun-backers');
