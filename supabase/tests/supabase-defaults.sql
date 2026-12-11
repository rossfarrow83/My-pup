-- Supabase's default privileges, for the security checks only (supabase/tests/security_check.sql, run by run.sh).
-- On a real Supabase project every table, view, sequence and function made in the public schema is granted to anon,
-- authenticated and service_role straight away (ALTER DEFAULT PRIVILEGES ... GRANT ALL). A plain PostgreSQL does not
-- do this, so without it the other checks would miss a migration that forgets to revoke something. Never run this on
-- a real project: it already has these defaults.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
