-- Trial Run: the launch kit (launchKit flag; docs/launch-kit.md). Runs after 0001 to 0041. Checked by
-- supabase/tests/launch_kit_check.sql.
--
-- A waitlist queue people can move up by inviting friends, before a public launch:
--   waitlist_queue      one row per waitlist row (made by a trigger, and filled in for the rows already there): an
--                       opaque invite code (10 random characters, nothing about the person in it), who invited them
--                       (another waitlist row, only when the address differs), up to 3 hashed status keys (the phone
--                       that joined and the one that confirmed keep a key; the key itself is never stored), and the
--                       campaign tags (utm_source, utm_medium, utm_campaign, utm_content) ONLY when the person agreed
--                       (campaign_consent: 'analytics', the app's usage statistics consent, or 'form', the optional box
--                       on join.html). It is a table of its own, not more columns on waitlist, because waitlist's
--                       public insert grant (0001) names its columns and the queue needs secrets (key hashes) that must
--                       never be insertable through the API. waitlist.source (0020) is left as it is.
--   launch_settings     one row: the places a confirmed referral moves someone up (referral_bonus, default 5), the most
--                       referrals that count (referral_cap, default 10), and the public key's hourly sign-up limit
--                       (anon_hourly_limit, default 300, as 0012 had it). The two referral numbers are ASSUMPTIONS until
--                       the owner saves them in the admin console's Launch tab (placeholder stays true until then).
--
-- The place in the queue (launch_queue(), not callable through the API): only CONFIRMED sign-ups (double opt-in, 0006)
-- count, each address once (its earliest confirmed row). Join order, minus referral_bonus places for each friend who
-- joined through the person's link and confirmed (a different address, counted once, only when that was the friend's
-- first confirmed sign-up), at most referral_cap of them. Ties keep join order. Unconfirmed friends never count.
--
-- Functions:
--   launch_join(p)              anyone (the email Worker's /forms/waitlist with the service role, or join.html with the
--                               public key when no Worker is set): adds the waitlist row exactly as the form does, plus
--                               the invite and consented campaign tags; returns {code, key}. When the waitlist limits
--                               drop a sign-up quietly (0012: the same address 3 times a day), it still returns a code
--                               and key that lead nowhere, so the answer never says whether an address is on the list.
--   launch_confirm(p_token)     anyone with the confirmation link: confirm_waitlist(), then {ok, code, key} for this phone.
--   launch_status(p_key)        anyone with a status key: pending, or confirmed with the place and total (only once at
--                               least 5 people are confirmed: no count under 5 is shown), own confirmed referrals, and
--                               the rule. An unknown key looks exactly like an unconfirmed one.
--   launch_public_count()       anyone: how many confirmed people, rounded down to a multiple of 5; null under 5.
--   admin_launch_overview()     admins: totals, by campaign source and campaign (consented tags only; parts under 5
--                               hidden so they cannot be worked out from the total: council_hide_parts, 0040), the
--                               referral leaderboard by invite code only, joins and confirmations per day (30 days).
--   admin_launch_settings(...)  admins: the bonus, cap and hourly limit, with a reason (audit log).
-- waitlist_before_insert (0012) now reads its hourly limit from launch_settings (300 unless an admin changes it).
-- Privacy: Download my data gets a "waitlist_queue" section (codes, whether they came through an invite, consented tags);
-- deleting the waitlist row (or the account, 0001/0005/0021) deletes the queue row (on delete cascade).
-- Usage statistics: two events (campaign_arrived, launch_invite_shared) for the first-party store (0014).


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.launch_settings (
  id                boolean primary key default true check (id),
  referral_bonus    integer not null default 5 check (referral_bonus between 0 and 1000),
  referral_cap      integer not null default 10 check (referral_cap between 0 and 1000),
  anon_hourly_limit integer not null default 300 check (anon_hourly_limit between 50 and 100000),
  placeholder       boolean not null default true,
  updated_at        timestamptz not null default now(),
  updated_by        uuid
);
insert into public.launch_settings (id) values (true) on conflict do nothing;

-- A campaign tag as the app cleans it: lower case, letters, digits and _ . : - only, at most 40 characters.
create or replace function public.launch_tag(v text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(left(regexp_replace(regexp_replace(lower(btrim(coalesce(v, ''))), '[^a-z0-9_.:-]+', '_', 'g'), '^[^a-z0-9]+', ''), 40), '')
$$;

create table public.waitlist_queue (
  waitlist_id      uuid primary key references public.waitlist (id) on delete cascade,
  code             text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{10}$'),
  referred_by      uuid references public.waitlist (id) on delete set null,
  key_hashes       text[] not null default '{}'
                   check (cardinality(key_hashes) <= 3 and array_to_string(key_hashes, ',') ~ '^([0-9a-f]{64}(,[0-9a-f]{64})*)?$'),
  utm_source       text check (utm_source ~ '^[a-z0-9][a-z0-9_.:-]{0,39}$'),
  utm_medium       text check (utm_medium ~ '^[a-z0-9][a-z0-9_.:-]{0,39}$'),
  utm_campaign     text check (utm_campaign ~ '^[a-z0-9][a-z0-9_.:-]{0,39}$'),
  utm_content      text check (utm_content ~ '^[a-z0-9][a-z0-9_.:-]{0,39}$'),
  campaign_consent text check (campaign_consent in ('analytics', 'form')),
  created_at       timestamptz not null default now(),
  -- campaign tags only with a recorded consent
  check ((utm_source is null and utm_medium is null and utm_campaign is null and utm_content is null) or campaign_consent is not null),
  check (referred_by is distinct from waitlist_id)
);
create index waitlist_queue_ref_idx on public.waitlist_queue (referred_by) where referred_by is not null;
create index waitlist_queue_keys_idx on public.waitlist_queue using gin (key_hashes);

alter table public.launch_settings enable row level security;
alter table public.waitlist_queue enable row level security;
-- No policies: nobody reads or writes these through the API; only the functions below (and the dashboard) do.

-- Every waitlist row gets a queue row with its own code, however it was added (the form, the Worker, back.html).
create or replace function public.waitlist_queue_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  loop
    begin
      insert into public.waitlist_queue (waitlist_id, code) values (new.id, public.random_code(10));
      exit;
    exception when unique_violation then
      if exists (select 1 from public.waitlist_queue q where q.waitlist_id = new.id) then exit; end if;   -- already there
    end;
  end loop;
  return null;
end;
$$;
create trigger waitlist_queue_code after insert on public.waitlist
  for each row execute function public.waitlist_queue_after_insert();

-- The rows already on the list keep their place: each gets a code now, in join order.
insert into public.waitlist_queue (waitlist_id, code)
  select w.id, public.random_code(10) from public.waitlist w
  where not exists (select 1 from public.waitlist_queue q where q.waitlist_id = w.id)
  order by w.created_at
on conflict do nothing;

-- 0012's limit on sign-ups through the public key, with the hourly number from launch_settings (300 unless changed).
create or replace function public.waitlist_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('role', true), '') not in ('anon', 'authenticated') then return new; end if;
  if (select count(*) from public.waitlist w where w.created_at > now() - interval '1 hour')
       >= coalesce((select s.anon_hourly_limit from public.launch_settings s where s.id), 300) then
    raise exception 'too_many_requests';
  end if;
  if (select count(*) from public.waitlist w
        where lower(w.email) = lower(btrim(new.email)) and w.created_at > now() - interval '1 day') >= 3 then
    return null;   -- dropped quietly: the caller cannot tell this address was already on the list
  end if;
  return new;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- The queue
-- ---------------------------------------------------------------------------------------------------
-- Everyone in the queue, with their place. Not callable through the API (it holds every address's key).
create or replace function public.launch_queue()
returns table (waitlist_id uuid, email_key text, code text, joined_at timestamptz, referrals integer, place integer)
language sql
stable
set search_path = ''
as $$
  with s as (select l.referral_bonus as b, l.referral_cap as c from public.launch_settings l where l.id),
  firsts as (
    select distinct on (lower(w.email)) w.id, lower(w.email) as e, w.created_at, q.code, q.referred_by
    from public.waitlist w join public.waitlist_queue q on q.waitlist_id = w.id
    where w.confirmed_at is not null
    order by lower(w.email), w.created_at, w.id),
  ranked as (select f.*, row_number() over (order by f.created_at, f.id) as rn from firsts f),
  refs as (
    select lower(rw.email) as e, count(*)::integer as n
    from firsts f join public.waitlist rw on rw.id = f.referred_by
    where lower(rw.email) <> f.e
    group by lower(rw.email))
  select r.id, r.e, r.code, r.created_at, coalesce(x.n, 0),
         (row_number() over (order by r.rn - coalesce(s.b, 0) * least(coalesce(x.n, 0), coalesce(s.c, 0)), r.rn))::integer
  from ranked r left join s on true left join refs x on x.e = r.e
$$;

-- A random status key for one phone, and its hash.
create or replace function public.launch_new_key()
returns text
language sql
volatile
set search_path = ''
as $$ select translate(encode(extensions.gen_random_bytes(32), 'base64'), E'+/=\n', '-_') $$;
create or replace function public.launch_key_hash(k text)
returns text
language sql
immutable
set search_path = ''
as $$ select encode(extensions.digest(k, 'sha256'), 'hex') $$;

-- Joining. p: {email, first_name, nation, plans_when, marketing_consent, consent_wording} as the form sends them, plus
-- invite (a friend's code, optional), campaign {source, medium, campaign, content} and campaign_consent ('analytics' or
-- 'form'; without it the tags are thrown away). Errors: invalid_input, invalid_email, too_many_requests (0012).
create or replace function public.launch_join(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e text;
  fn text;
  na text;
  pw text;
  cw text;
  wid uuid;
  ref uuid;
  inv text;
  cons text;
  c jsonb;
  k text := public.launch_new_key();
  out_code text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'invalid_input'; end if;
  e := lower(btrim(coalesce(p->>'email', '')));
  if char_length(e) > 254 or e !~ '^[^@\s<>()",;:]+@[^@\s<>()",;:]+\.[^@\s<>()",;:.]{2,}$' then raise exception 'invalid_email'; end if;
  fn := nullif(btrim(coalesce(p->>'first_name', '')), '');
  na := nullif(btrim(coalesce(p->>'nation', '')), '');
  pw := nullif(btrim(coalesce(p->>'plans_when', '')), '');
  cw := btrim(coalesce(p->>'consent_wording', ''));
  if char_length(coalesce(fn, '')) > 40 or char_length(coalesce(na, '')) > 20 or char_length(coalesce(pw, '')) > 40
     or char_length(cw) not between 1 and 2000 or jsonb_typeof(p->'marketing_consent') is distinct from 'boolean' then
    raise exception 'invalid_input';
  end if;
  inv := upper(btrim(coalesce(p->>'invite', '')));
  if inv ~ '^[A-HJ-NP-Z2-9]{10}$' then
    select q.waitlist_id into ref from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id
      where q.code = inv and lower(w.email) <> e;   -- never your own link
  end if;
  cons := case when p->>'campaign_consent' in ('analytics', 'form') then p->>'campaign_consent' end;
  c := case when cons is not null and jsonb_typeof(p->'campaign') = 'object' then p->'campaign' else '{}'::jsonb end;

  insert into public.waitlist (email, first_name, nation, plans_when, marketing_consent, consent_wording)
    values (e, fn, na, pw, (p->>'marketing_consent')::boolean, cw)
    returning id into wid;
  if wid is null then
    -- Dropped by the waitlist's own limits: answer as if it worked (a code and key that lead nowhere).
    return jsonb_build_object('code', public.random_code(10), 'key', k);
  end if;
  update public.waitlist_queue q set
    referred_by = ref,
    key_hashes = array[public.launch_key_hash(k)],
    utm_source = public.launch_tag(c->>'source'), utm_medium = public.launch_tag(c->>'medium'),
    utm_campaign = public.launch_tag(c->>'campaign'), utm_content = public.launch_tag(c->>'content'),
    campaign_consent = case when public.launch_tag(c->>'source') is not null or public.launch_tag(c->>'medium') is not null
                              or public.launch_tag(c->>'campaign') is not null or public.launch_tag(c->>'content') is not null then cons end
    where q.waitlist_id = wid
    returning q.code into out_code;
  return jsonb_build_object('code', out_code, 'key', k);
end;
$$;

-- Confirming from the email's link (join.html?confirm=TOKEN), with the launch kit on: the same as confirm_waitlist(),
-- then the code and a new status key for the phone that confirmed (the last 3 keys work).
create or replace function public.launch_confirm(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  wid uuid;
  k text := public.launch_new_key();
  c text;
begin
  if not public.confirm_waitlist(p_token) then return jsonb_build_object('ok', false); end if;
  select w.id into wid from public.waitlist w where w.confirm_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if wid is null then return jsonb_build_object('ok', true); end if;
  update public.waitlist_queue q
    set key_hashes = (q.key_hashes || public.launch_key_hash(k))[greatest(1, cardinality(q.key_hashes) - 1):]
    where q.waitlist_id = wid returning q.code into c;
  if c is null then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', true, 'code', c, 'key', k);
end;
$$;

-- Where someone is in the queue, by their status key.
create or replace function public.launch_status(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.launch_settings%rowtype;
  e text;
  conf timestamptz;
  tot integer;
  me record;
  rule jsonb;
begin
  select * into s from public.launch_settings l where l.id;
  rule := jsonb_build_object('bonus', coalesce(s.referral_bonus, 0), 'cap', coalesce(s.referral_cap, 0), 'placeholder', coalesce(s.placeholder, true));
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{40,64}$' then return rule || jsonb_build_object('state', 'pending'); end if;
  select lower(w.email), w.confirmed_at into e, conf
    from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id
    where q.key_hashes @> array[public.launch_key_hash(p_key)] limit 1;
  if e is null or conf is null then return rule || jsonb_build_object('state', 'pending'); end if;
  select count(*)::integer into tot from public.launch_queue();
  select * into me from public.launch_queue() x where x.email_key = e;
  if not found then return rule || jsonb_build_object('state', 'pending'); end if;
  return rule || jsonb_build_object('state', 'confirmed', 'referrals', me.referrals,
    'position', case when tot >= 5 then me.place end, 'total', case when tot >= 5 then tot end);
end;
$$;

-- For the public page: confirmed people, rounded down to a multiple of 5, or null under 5.
create or replace function public.launch_public_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when n >= 5 then (n / 5 * 5)::integer end
  from (select count(distinct lower(w.email)) as n from public.waitlist w where w.confirmed_at is not null) x
$$;


-- ---------------------------------------------------------------------------------------------------
-- The admin console's Launch tab (admins only)
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_launch_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.launch_settings%rowtype;
  q_total integer;
  tagged integer;
  src text[];
  src_n bigint[];
  src_shown integer[];
  cam text[];
  cam_n bigint[];
  cam_shown integer[];
  out jsonb;
begin
  perform public.require_admin('admin');
  select * into s from public.launch_settings l where l.id;
  select count(*) into q_total from public.launch_queue();
  select count(*) into tagged from public.launch_queue() x join public.waitlist_queue q on q.waitlist_id = x.waitlist_id where q.utm_source is not null;
  select array_agg(t.k order by t.n desc, t.k), array_agg(t.n order by t.n desc, t.k) into src, src_n
    from (select q.utm_source as k, count(*) as n from public.launch_queue() x join public.waitlist_queue q on q.waitlist_id = x.waitlist_id
          where q.utm_source is not null group by q.utm_source) t;
  select array_agg(t.k order by t.n desc, t.k), array_agg(t.n order by t.n desc, t.k) into cam, cam_n
    from (select q.utm_source || ' / ' || coalesce(q.utm_campaign, '-') as k, count(*) as n
          from public.launch_queue() x join public.waitlist_queue q on q.waitlist_id = x.waitlist_id
          where q.utm_source is not null group by 1) t;
  src_shown := public.council_hide_parts(coalesce(src_n, '{}'), tagged);
  cam_shown := public.council_hide_parts(coalesce(cam_n, '{}'), tagged);
  out := jsonb_build_object(
    'settings', jsonb_build_object('referral_bonus', s.referral_bonus, 'referral_cap', s.referral_cap, 'anon_hourly_limit', s.anon_hourly_limit,
                                   'placeholder', s.placeholder, 'updated_at', s.updated_at),
    'rows', (select count(*) from public.waitlist),
    'people', (select count(distinct lower(w.email)) from public.waitlist w),
    'confirmed', q_total,
    'referred', (select count(*) from public.launch_queue() x join public.waitlist_queue q on q.waitlist_id = x.waitlist_id
                 join public.waitlist rw on rw.id = q.referred_by where lower(rw.email) <> x.email_key),
    'tagged', case when tagged >= 5 or tagged = 0 then tagged end,
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source', src[i], 'people', src_shown[i]) order by i) from generate_subscripts(src, 1) i), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('campaign', cam[i], 'people', cam_shown[i]) order by i) from generate_subscripts(cam, 1) i), '[]'::jsonb),
    'leaderboard', coalesce((select jsonb_agg(jsonb_build_object('code', x.code, 'referrals', x.referrals, 'place', x.place) order by x.referrals desc, x.place)
                             from (select * from public.launch_queue() y where y.referrals > 0 order by y.referrals desc, y.place limit 20) x), '[]'::jsonb),
    'daily', (select jsonb_agg(jsonb_build_object('day', d::date,
                  'joined', (select count(*) from public.waitlist w where (w.created_at at time zone 'Europe/London')::date = d::date),
                  'confirmed', (select count(*) from public.waitlist w where (w.confirmed_at at time zone 'Europe/London')::date = d::date)) order by d desc)
              from generate_series((now() at time zone 'Europe/London')::date - 29, (now() at time zone 'Europe/London')::date, interval '1 day') d));
  perform public.admin_log('launch_viewed', 'waitlist', null, 'Viewed in the admin console', '{}'::jsonb);
  return out;
end;
$$;

create or replace function public.admin_launch_settings(p_bonus integer, p_cap integer, p_hourly integer, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  before public.launch_settings%rowtype;
begin
  perform public.require_admin('admin', p_reason);
  if p_bonus is null or p_bonus not between 0 and 1000 or p_cap is null or p_cap not between 0 and 1000
     or p_hourly is null or p_hourly not between 50 and 100000 then
    raise exception 'invalid_input';
  end if;
  select * into before from public.launch_settings l where l.id for update;
  update public.launch_settings l set referral_bonus = p_bonus, referral_cap = p_cap, anon_hourly_limit = p_hourly,
    placeholder = false, updated_at = now(), updated_by = auth.uid() where l.id;
  perform public.admin_log('launch_settings', 'launch_settings', null, p_reason,
    jsonb_build_object('before', jsonb_build_object('bonus', before.referral_bonus, 'cap', before.referral_cap, 'hourly', before.anon_hourly_limit),
                       'after', jsonb_build_object('bonus', p_bonus, 'cap', p_cap, 'hourly', p_hourly)));
  return (select jsonb_build_object('referral_bonus', l.referral_bonus, 'referral_cap', l.referral_cap, 'anon_hourly_limit', l.anon_hourly_limit,
                                    'placeholder', l.placeholder, 'updated_at', l.updated_at) from public.launch_settings l where l.id);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download my data: the queue rows of the account's address
-- ---------------------------------------------------------------------------------------------------
alter function public.user_data_export(uuid) rename to user_data_export_before_launch;
revoke execute on function public.user_data_export_before_launch(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_launch(p_uid) || jsonb_build_object('waitlist_queue',
    (select coalesce(jsonb_agg(jsonb_build_object('invite_code', q.code, 'joined_through_an_invite', q.referred_by is not null,
              'utm_source', q.utm_source, 'utm_medium', q.utm_medium, 'utm_campaign', q.utm_campaign, 'utm_content', q.utm_content,
              'campaign_consent', q.campaign_consent, 'created_at', q.created_at) order by q.created_at), '[]'::jsonb)
       from public.waitlist_queue q join public.waitlist w on w.id = q.waitlist_id
       where lower(w.email) = (select lower(u.email) from auth.users u where u.id = p_uid)));
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Usage statistics: the launch kit's two events (www/js/app/features/analytics/catalogue.js and docs/analytics.md)
-- ---------------------------------------------------------------------------------------------------
--   campaign_arrived       the app was opened from a link with campaign tags or a waitlist invite, once per visit
--   launch_invite_shared   the share card was shared, downloaded or its link copied while it carried the invite link
insert into public.analytics_catalogue (event, props) values
  ('campaign_arrived', '{"source":"id","medium":"id","campaign":"id","content":"id","invite":"bool"}'),
  ('launch_invite_shared', '{"method":"id"}')
on conflict (event) do update set props = excluded.props;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.launch_settings, public.waitlist_queue from public, anon, authenticated;
revoke execute on function public.launch_tag(text), public.waitlist_queue_after_insert(), public.launch_queue(), public.launch_new_key(),
  public.launch_key_hash(text), public.launch_join(jsonb), public.launch_confirm(text), public.launch_status(text), public.launch_public_count(),
  public.admin_launch_overview(), public.admin_launch_settings(integer, integer, integer, text), public.user_data_export(uuid)
  from public, anon, authenticated;
grant execute on function public.launch_join(jsonb), public.launch_confirm(text), public.launch_status(text), public.launch_public_count()
  to anon, authenticated, service_role;
grant execute on function public.admin_launch_overview(), public.admin_launch_settings(integer, integer, integer, text) to authenticated;
