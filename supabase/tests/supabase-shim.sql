-- A tiny stand-in for the parts of Supabase that the migrations rely on, so they can be tested on a plain
-- local PostgreSQL. Never run this on a real Supabase project: Supabase already has all of it.
--   roles anon, authenticated and service_role (the server's role, which bypasses row-level security),
--   the auth schema with auth.users, auth.uid(), and the extensions schema.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists extensions;
create schema if not exists auth;
create table auth.users (
  id uuid primary key,
  email text,
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);
-- Supabase reads the signed-in person from the request's JWT. Here the tests set it with
-- select set_config('request.jwt.claim.sub', '<uuid>', false).
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth, extensions, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
