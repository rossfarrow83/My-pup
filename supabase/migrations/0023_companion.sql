-- 0023: "Puppy's here" companion (companion flag; docs/companion.md).
--
-- The first 16 weeks after a puppy or kitten comes home: the person's own records (toilet, sleep, meals, weight, the
-- socialisation checklist and the dates they enter, such as vaccinations or an insurance renewal). Records only: the
-- app and the database never suggest a schedule, a dose or a diagnosis.
--
-- Kept on the device by default (trialrun.companion.v1). When accounts are on and the person is signed in, the app
-- also keeps a copy here, so it survives a new phone, and the owner can share one animal's record with their household
-- (one household per record): every member can then read and add to it. Members' names never appear in it; an entry
-- only says whether the person reading it made it.
--
-- Tables
--   companion_pets      one record per animal: species, name, date of birth or estimated age, arrival date, owner,
--                       and the household it is shared with (or none). Its id is made on the device.
--   companion_entries   one row per log entry, checklist tick or entered date, with the device's change time (the
--                       later change wins) and who entered it. Removing an entry keeps a row with no data, so the
--                       other phones learn it was removed.
-- Functions (the app calls these; nobody writes to the tables directly)
--   companion_save_pet(jsonb)            add or update a record; only the owner shares or stops sharing it
--   companion_push(uuid, jsonb)          add or update up to 200 entries of a record the caller may use
--   companion_pull(timestamptz)          the caller's records, and their entries changed since a time
--   companion_delete_pet(uuid)           the owner deletes a record with every entry
--   companion_export_for(uuid)           the "companion" section of Download my data (user_data_export, wrapped below)
-- Download and delete my data (0021) are wrapped the way 0021 wrapped them: user_data_export gains a "companion"
-- section, and delete_user_data first passes a record shared with a household to the longest-standing other member
-- (as households themselves pass on), deletes the person's other records, and keeps entries they made in records that
-- stay with the household without saying who made them.
--
-- Checks: supabase/tests/companion_check.sql, and supabase/tests/privacy_check.sql (export and delete).


-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------
create table public.companion_pets (
  id                uuid primary key,                                   -- made on the device
  owner_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  household_id      uuid references public.households (id) on delete set null,
  species           text not null check (species in ('dog', 'cat')),
  name              text not null default '' check (char_length(name) <= 40),
  born_on           date,                                               -- empty when unknown
  age_weeks         smallint check (age_weeks between 0 and 520),       -- estimated age on arrival, when born_on is unknown
  arrived_on        date not null,
  client_updated_at timestamptz not null default now(),                 -- the device's change time: the later change wins
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()                  -- the server's: what companion_pull looks at
);
create index companion_pets_owner_idx on public.companion_pets (owner_id);
create index companion_pets_household_idx on public.companion_pets (household_id) where household_id is not null;

create table public.companion_entries (
  id                uuid primary key,                                   -- made on the device
  pet_id            uuid not null references public.companion_pets (id) on delete cascade,
  kind              text not null check (kind in ('toilet', 'sleep', 'meal', 'weight', 'social', 'date')),
  at                timestamptz not null,
  data              jsonb not null default '{}'::jsonb
                    check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 2000),
  deleted           boolean not null default false,
  entered_by        uuid default auth.uid() references auth.users (id) on delete set null,
  client_updated_at timestamptz not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index companion_entries_pet_idx on public.companion_entries (pet_id, updated_at);
create index companion_entries_by_idx on public.companion_entries (entered_by) where entered_by is not null;


-- ---------------------------------------------------------------------------------------------------
-- Row-level security: the owner and, for a shared record, its household's members read it; nobody writes directly
-- ---------------------------------------------------------------------------------------------------
-- May the signed-in person use this record? The owner, or a member of the household it is shared with.
create or replace function public.companion_can(p_pet uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.companion_pets p where p.id = p_pet
                 and (p.owner_id = (select auth.uid())
                      or (p.household_id is not null and public.is_household_member(p.household_id))));
$$;

alter table public.companion_pets    enable row level security;
alter table public.companion_entries enable row level security;
create policy "companion_pets: owner and household read" on public.companion_pets for select to authenticated
  using (owner_id = (select auth.uid()) or (household_id is not null and public.is_household_member(household_id)));
create policy "companion_entries: owner and household read" on public.companion_entries for select to authenticated
  using (public.companion_can(pet_id));


-- ---------------------------------------------------------------------------------------------------
-- Checks
-- ---------------------------------------------------------------------------------------------------
-- The keys each kind of entry may hold (the app's shapes, features/companion/store.js), so nothing else is stored.
create or replace function public.companion_data_ok(p_kind text, p_data jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(p_data), '') = 'object' and octet_length(p_data::text) <= 2000
    and coalesce(char_length(p_data ->> 'note'), 0) <= 300
    and coalesce(char_length(p_data ->> 'label'), 0) <= 60
    and not exists (select 1 from jsonb_object_keys(p_data) k where not k = any (case p_kind
      when 'toilet' then array['what', 'place', 'ok', 'note']
      when 'sleep'  then array['type', 'end', 'note']
      when 'meal'   then array['ate', 'note']
      when 'weight' then array['kg', 'note']
      when 'social' then array['item', 'note']
      when 'date'   then array['type', 'label', 'on', 'time', 'remind', 'done', 'note']
      else array[]::text[] end));
$$;

-- Milliseconds since 1970 (as the app keeps times) to a timestamp, or null when it is not a sensible time.
create or replace function public.companion_ms(v jsonb)
returns timestamptz
language plpgsql
immutable
set search_path = ''
as $$
declare
  n numeric;
begin
  if coalesce(jsonb_typeof(v), '') <> 'number' then return null; end if;
  n := (v #>> '{}')::numeric;
  if n < 946684800000 or n > 4102444800000 then return null; end if;   -- 2000 to 2100
  return to_timestamp(n / 1000);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Records
-- ---------------------------------------------------------------------------------------------------
-- p_pet: { id, species, name, born ('YYYY-MM-DD' or null), age_weeks (or null), arrived ('YYYY-MM-DD'), household
-- (uuid or null), updated (ms) }. A new record belongs to the caller (at most 5). On an existing one the later change
-- (updated) wins; only the owner can share it with a household (one they belong to) or stop sharing it.
-- Returns { id, mine, household_id }. Errors: not_signed_in, invalid_input, not_allowed, not_household_member,
-- too_many_pets.
create or replace function public.companion_save_pet(p_pet jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  pid uuid;
  sp text;
  nm text;
  born date;
  wk int;
  arr date;
  hid uuid;
  upd timestamptz;
  cur public.companion_pets;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if coalesce(jsonb_typeof(p_pet), '') <> 'object' then raise exception 'invalid_input'; end if;
  begin
    pid := (p_pet ->> 'id')::uuid;
    sp := p_pet ->> 'species';
    nm := btrim(coalesce(p_pet ->> 'name', ''));
    born := nullif(p_pet ->> 'born', '')::date;
    wk := (p_pet ->> 'age_weeks')::numeric::int;
    arr := (p_pet ->> 'arrived')::date;
    hid := nullif(p_pet ->> 'household', '')::uuid;
  exception when others then raise exception 'invalid_input';
  end;
  upd := coalesce(public.companion_ms(p_pet -> 'updated'), now());
  if pid is null or sp not in ('dog', 'cat') or char_length(nm) > 40 or arr is null
     or arr not between date '2000-01-01' and current_date + 366
     or (born is not null and (born > arr or born < arr - 3650)) or (wk is not null and wk not between 0 and 520) then
    raise exception 'invalid_input';
  end if;
  if upd > now() + interval '1 day' then upd := now(); end if;

  select * into cur from public.companion_pets p where p.id = pid for update;
  if cur.id is null then
    if (select count(*) from public.companion_pets p where p.owner_id = uid) >= 5 then raise exception 'too_many_pets'; end if;
    if hid is not null and not public.is_household_member(hid) then raise exception 'not_household_member'; end if;
    insert into public.companion_pets (id, owner_id, household_id, species, name, born_on, age_weeks, arrived_on, client_updated_at)
      values (pid, uid, hid, sp, nm, born, wk, arr, upd);
    return jsonb_build_object('id', pid, 'mine', true, 'household_id', hid);
  end if;

  if not public.companion_can(pid) then raise exception 'not_allowed'; end if;
  if cur.owner_id = uid then
    if hid is not null and hid is distinct from cur.household_id and not public.is_household_member(hid) then
      raise exception 'not_household_member';
    end if;
  else
    hid := cur.household_id;   -- only the owner shares or stops sharing
  end if;
  if upd >= cur.client_updated_at then
    update public.companion_pets p set species = sp, name = nm, born_on = born, age_weeks = wk, arrived_on = arr,
      household_id = hid, client_updated_at = upd, updated_at = now() where p.id = pid;
  elsif hid is distinct from cur.household_id then
    update public.companion_pets p set household_id = hid, updated_at = now() where p.id = pid;
  end if;
  return jsonb_build_object('id', pid, 'mine', cur.owner_id = uid, 'household_id', hid);
end;
$$;

-- The owner deletes a record and every entry in it. Errors: not_signed_in, not_allowed.
create or replace function public.companion_delete_pet(p_pet uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  delete from public.companion_pets p where p.id = p_pet and p.owner_id = auth.uid();
  if not found and exists (select 1 from public.companion_pets p where p.id = p_pet) then raise exception 'not_allowed'; end if;
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Entries
-- ---------------------------------------------------------------------------------------------------
-- p_entries: [{ id, kind, at (ms), data, deleted, updated (ms) }], 1 to 200. An entry that exists is changed only when
-- this change is later (updated) and it belongs to the same record. A removed entry keeps no data. Returns how many
-- were added or changed. Errors: not_signed_in, not_allowed, invalid_input, too_many_entries.
create or replace function public.companion_push(p_pet uuid, p_entries jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e jsonb;
  eid uuid;
  k text;
  at_ timestamptz;
  upd timestamptz;
  del boolean;
  d jsonb;
  n integer := 0;
  c integer;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_pet is null or not public.companion_can(p_pet) then raise exception 'not_allowed'; end if;
  if coalesce(jsonb_typeof(p_entries), '') <> 'array' or jsonb_array_length(p_entries) not between 1 and 200 then
    raise exception 'invalid_input';
  end if;
  if (select count(*) from public.companion_entries x where x.pet_id = p_pet) + jsonb_array_length(p_entries) > 20000 then
    raise exception 'too_many_entries';
  end if;
  for e in select * from jsonb_array_elements(p_entries) loop
    begin
      eid := (e ->> 'id')::uuid;
    exception when others then raise exception 'invalid_input';
    end;
    k := e ->> 'kind';
    at_ := public.companion_ms(e -> 'at');
    upd := coalesce(public.companion_ms(e -> 'updated'), now());
    del := coalesce(jsonb_typeof(e -> 'deleted'), '') = 'boolean' and (e ->> 'deleted')::boolean;
    d := case when del then '{}'::jsonb else coalesce(e -> 'data', '{}'::jsonb) end;
    if eid is null or at_ is null or k is null or k not in ('toilet', 'sleep', 'meal', 'weight', 'social', 'date')
       or not public.companion_data_ok(k, d) then
      raise exception 'invalid_input';
    end if;
    if upd > now() + interval '1 day' then upd := now(); end if;
    insert into public.companion_entries as x (id, pet_id, kind, at, data, deleted, entered_by, client_updated_at)
      values (eid, p_pet, k, at_, d, del, auth.uid(), upd)
      on conflict (id) do update set kind = excluded.kind, at = excluded.at, data = excluded.data, deleted = excluded.deleted,
        client_updated_at = excluded.client_updated_at, updated_at = now()
      where x.pet_id = p_pet and excluded.client_updated_at >= x.client_updated_at and not (x.deleted and not excluded.deleted);
    get diagnostics c = row_count;
    n := n + c;
  end loop;
  return n;
end;
$$;

-- The caller's records (their own and those shared with their households) and the entries changed after p_since
-- (all of them when it is null), oldest change first, at most 2000 at a time. Returns { now, more, pets: [...],
-- entries: [...] }: with more = true, call again with now. Entries say only whether the caller made them (mine).
create or replace function public.companion_pull(p_since timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  lim constant int := 2000;
  rows jsonb;
  cnt int;
  last_at timestamptz;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select coalesce(jsonb_agg(r.j order by r.u), '[]'::jsonb), count(*), max(r.u) into rows, cnt, last_at from (
    select jsonb_build_object('id', x.id, 'pet', x.pet_id, 'kind', x.kind, 'at', (extract(epoch from x.at) * 1000)::bigint,
             'data', x.data, 'deleted', x.deleted, 'updated', (extract(epoch from x.client_updated_at) * 1000)::bigint,
             'mine', x.entered_by = uid) as j, x.updated_at as u
    from public.companion_entries x join public.companion_pets p on p.id = x.pet_id
    where (p.owner_id = uid or (p.household_id is not null and public.is_household_member(p.household_id)))
      and (p_since is null or x.updated_at > p_since)
    order by x.updated_at, x.id limit lim) r;
  return jsonb_build_object(
    'now', case when cnt >= lim then last_at else now() end,
    'more', cnt >= lim,
    'pets', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'species', p.species, 'name', p.name,
               'born', p.born_on, 'age_weeks', p.age_weeks, 'arrived', p.arrived_on, 'household_id', p.household_id,
               'mine', p.owner_id = uid, 'updated', (extract(epoch from p.client_updated_at) * 1000)::bigint)
               order by p.created_at), '[]'::jsonb)
             from public.companion_pets p
             where p.owner_id = uid or (p.household_id is not null and public.is_household_member(p.household_id))),
    'entries', rows);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Download and delete my data (0021)
-- ---------------------------------------------------------------------------------------------------
-- The records the person owns, with every entry in them (whoever made it, but never who), and the entries they made in
-- records other people share with them.
create or replace function public.companion_export_for(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'records', (select coalesce(jsonb_agg(jsonb_build_object('species', p.species, 'name', p.name, 'born_on', p.born_on,
                  'estimated_age_weeks_on_arrival', p.age_weeks, 'arrived_on', p.arrived_on,
                  'shared_with_household', p.household_id is not null, 'created_at', p.created_at,
                  'entries', (select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'at', x.at, 'data', x.data,
                                'entered_by_me', x.entered_by = p_user, 'created_at', x.created_at) order by x.at), '[]'::jsonb)
                              from public.companion_entries x where x.pet_id = p.id and not x.deleted))
                  order by p.created_at), '[]'::jsonb)
                from public.companion_pets p where p.owner_id = p_user),
    'entries_in_shared_records', (select coalesce(jsonb_agg(jsonb_build_object('record', p.name, 'kind', x.kind, 'at', x.at,
                  'data', x.data, 'created_at', x.created_at) order by x.at), '[]'::jsonb)
                from public.companion_entries x join public.companion_pets p on p.id = x.pet_id
                where x.entered_by = p_user and p.owner_id <> p_user and not x.deleted));
$$;

alter function public.user_data_export(uuid) rename to user_data_export_before_companion;
revoke execute on function public.user_data_export_before_companion(uuid) from public, anon, authenticated;
create or replace function public.user_data_export(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.user_data_export_before_companion(p_uid) || jsonb_build_object('companion', public.companion_export_for(p_uid));
end;
$$;

alter function public.delete_user_data(uuid) rename to delete_user_data_before_companion;
revoke execute on function public.delete_user_data_before_companion(uuid) from public, anon, authenticated;
create or replace function public.delete_user_data(p_uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_uid is null then raise exception 'not_signed_in'; end if;
  -- A record shared with a household that has other members passes to the longest-standing of them, like the household.
  update public.companion_pets p set owner_id = (
      select m.user_id from public.household_members m
      where m.household_id = p.household_id and m.user_id <> p_uid order by m.joined_at, m.user_id limit 1),
    updated_at = now()
    where p.owner_id = p_uid and p.household_id is not null
      and exists (select 1 from public.household_members m where m.household_id = p.household_id and m.user_id <> p_uid);
  -- Their other records go, with every entry in them.
  delete from public.companion_pets p where p.owner_id = p_uid;
  -- Entries they made in records that stay keep the record whole, without saying who made them.
  update public.companion_entries x set entered_by = null where x.entered_by = p_uid;
  perform public.delete_user_data_before_companion(p_uid);
end;
$$;


-- ---------------------------------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------------------------------
revoke all on public.companion_pets, public.companion_entries from anon, authenticated;
grant select on public.companion_pets, public.companion_entries to authenticated;

revoke execute on function public.companion_can(uuid), public.companion_data_ok(text, jsonb), public.companion_ms(jsonb),
  public.companion_save_pet(jsonb), public.companion_delete_pet(uuid), public.companion_push(uuid, jsonb),
  public.companion_pull(timestamptz), public.companion_export_for(uuid), public.user_data_export(uuid),
  public.delete_user_data(uuid)
  from public, anon, authenticated;
grant execute on function public.companion_can(uuid) to authenticated;   -- used by the read policy
grant execute on function public.companion_save_pet(jsonb), public.companion_delete_pet(uuid),
  public.companion_push(uuid, jsonb), public.companion_pull(timestamptz) to authenticated;
