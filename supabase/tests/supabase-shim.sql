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
  last_sign_in_at timestamptz,
  -- as on Supabase: the sign-up data a person may send (user), the data only the service role sets (app), and when an
  -- admin invited them from the dashboard (0054 reads all three)
  raw_user_meta_data jsonb default '{}'::jsonb,
  raw_app_meta_data jsonb default '{}'::jsonb,
  invited_at timestamptz
);
-- Supabase reads the signed-in person from the request's JWT. Here the tests set it with
-- select set_config('request.jwt.claim.sub', '<uuid>', false).
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth, extensions, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
-- Supabase Storage, in small: the buckets and objects tables (row-level security on, as on a real project, with the
-- same grants), so migrations can create a bucket and policies on storage.objects (0037_video.sql). The storage
-- service itself (uploads, signed URLs) is not here: the tests insert and delete object rows as each role.
create schema if not exists storage;
create table storage.buckets (
  id text primary key, name text not null unique, owner uuid, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now(), updated_at timestamptz default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, owner uuid,
  metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now(), last_accessed_at timestamptz default now(),
  unique (bucket_id, name)
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
