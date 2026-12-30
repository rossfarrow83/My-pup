-- Pawprentice: invite-only sign-up (December 2026; www/config.js signupMode, docs/invite-signup.md). Runs after 0053.
-- Uses 0018's pilot codes and groups, 0005's admin roles and audit log, and 0045's retention inventory.
--
-- The app's sign-in (www/js/cloud.js) asks Supabase Auth for an email link. Until now that also made an account for a
-- new address. A switch here makes a NEW account need a valid pilot invite code, whatever sends the request (the app,
-- or someone calling the Auth API directly with the public key): the check runs in the database, when Supabase Auth
-- adds the row to auth.users, so it cannot be skipped from outside.
--
--   signup_settings         one row: mode 'open' (as shipped: anyone, as before) or 'invite'
--   signup_mode()           the mode, for anyone signed in (not the public key: nothing signed out needs it; the app reads
--                           config.js signupMode, which the owner keeps the same, docs/invite-signup.md)
--   admin_set_signup_mode() admins only, with a reason, recorded in the audit log
--   signup_gate()           a trigger after each new auth.users row. In 'invite' mode the new account must carry a valid
--                           pilot code in its sign-up data (user metadata invite_code, which cloud.js sends): one that
--                           exists, is not cancelled or expired and has uses left (the rules of pilot_join() in 0018).
--                           Then the account joins that code's pilot group and the code's use is counted, in the same
--                           transaction. Without one the insert fails, so no account is made and no email is sent:
--                           Supabase Auth answers "Database error saving new user", which the app shows as "That
--                           invite code did not work". Accounts an admin adds are let through: invited from the
--                           dashboard (invited_at is set), or made with the admin API with app_metadata
--                           {"signup_gate": "exempt"} (people cannot set app_metadata themselves).
--
-- What it does not change: signing in to an account that already exists (no row is added), pilot_join() for people
-- already signed in, anything stored on a phone. In 'open' mode the trigger returns at once and nothing is different.
-- A wrong code is not recorded (the whole insert is rolled back): codes are 10 characters from 32 (50 bits), and
-- Supabase Auth limits sign-up requests per address and per hour.

create table public.signup_settings (
  id         boolean primary key default true check (id),     -- one row only
  mode       text not null default 'open' check (mode in ('open', 'invite')),
  updated_at timestamptz not null default now(),
  updated_by uuid                                              -- no foreign key: outlives the admin's account
);
insert into public.signup_settings (id, mode) values (true, 'open');

-- The mode, for anyone signed in.
create or replace function public.signup_mode()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.mode from public.signup_settings s where s.id), 'open');
$$;

-- Admins only (not moderators). Returns the new mode.
create or replace function public.admin_set_signup_mode(p_mode text, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  was text;
begin
  perform public.require_admin('admin', p_reason);
  if p_mode is null or p_mode not in ('open', 'invite') then raise exception 'invalid_input'; end if;
  select s.mode into was from public.signup_settings s where s.id for update;
  update public.signup_settings s set mode = p_mode, updated_at = now(), updated_by = auth.uid() where s.id;
  perform public.admin_log('signup_mode_set', 'signup_settings', p_mode, p_reason, jsonb_build_object('from', was, 'to', p_mode));
  return p_mode;
end;
$$;

create or replace function public.signup_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text;
  pc public.pilot_codes%rowtype;
begin
  if public.signup_mode() <> 'invite' then return null; end if;
  if new.invited_at is not null or coalesce(new.raw_app_meta_data ->> 'signup_gate', '') = 'exempt' then return null; end if;
  c := public.normalise_code(new.raw_user_meta_data ->> 'invite_code');
  select * into pc from public.pilot_codes x where x.code = c for update;
  if not found or pc.revoked_at is not null or (pc.expires_at is not null and pc.expires_at <= now())
     or (pc.max_uses is not null and pc.uses >= pc.max_uses) then
    raise exception 'signup_invite_required';
  end if;
  insert into public.pilot_members (user_id, cohort_id, code) values (new.id, pc.cohort_id, pc.code) on conflict (user_id) do nothing;
  update public.pilot_codes x set uses = x.uses + 1 where x.code = pc.code;
  return null;
end;
$$;

create trigger signup_gate after insert on auth.users for each row execute function public.signup_gate();

-- Retention inventory (0045): one row of settings, no personal data.
insert into public.retention_inventory (tbl, rule, items, via, note) values
  ('public.signup_settings', 'none', '{}', null, 'Whether new accounts need an invite code (one row; the admin who last changed it, as an id).');

-- Nobody reads or writes the table through the API; the functions above do.
alter table public.signup_settings enable row level security;
revoke all on public.signup_settings from public, anon, authenticated;
revoke execute on function public.signup_mode(), public.admin_set_signup_mode(text, text), public.signup_gate() from public, anon, authenticated;
grant execute on function public.signup_mode() to authenticated;
-- admin_set_signup_mode checks admin_users itself (admin role only), so this grant only lets an admin's session in.
grant execute on function public.admin_set_signup_mode(text, text) to authenticated;
