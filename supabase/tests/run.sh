#!/usr/bin/env bash
# Runs the migrations, the community RLS checks and the entitlement (payments) RLS checks on a throwaway local PostgreSQL database.
# Needs a running PostgreSQL 15+ you can reach with psql as a superuser, for example:
#   PGHOST=localhost PGPORT=5432 PGUSER=postgres bash supabase/tests/run.sh
# It creates (and drops first) a database called trialrun_rls_test. Never point it at a real project.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=${TEST_DB:-trialrun_rls_test}
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
$PSQL -d postgres -c "drop database if exists $DB" -c "create database $DB"
$PSQL -d "$DB" -f supabase/tests/supabase-shim.sql
$PSQL -d "$DB" -f supabase/migrations/0001_init.sql
$PSQL -d "$DB" -f supabase/migrations/0002_community.sql
$PSQL -d "$DB" -f supabase/migrations/0003_entitlements.sql
$PSQL -d "$DB" -f supabase/tests/rls_check.sql 2>&1 | sed -e 's/^psql:[^ ]* NOTICE:  //' -e 's/^NOTICE:  //'
$PSQL -d "$DB" -f supabase/tests/entitlements_check.sql 2>&1 | sed -e 's/^psql:[^ ]* NOTICE:  //' -e 's/^NOTICE:  //'
