#!/usr/bin/env bash
# Runs the migrations and the RLS checks on a throwaway local PostgreSQL database: the community checks, the
# entitlement (payments) checks, the partner checks, the admin and moderation checks, the email checks, the
# insurer checks, the store readiness checks, the live household checks, the usage statistics checks, then the
# security checks.
# Needs a running PostgreSQL 15+ you can reach with psql as a superuser, for example:
#   PGHOST=localhost PGPORT=5432 PGUSER=postgres bash supabase/tests/run.sh
# It creates (and drops first) a database called trialrun_rls_test, or TEST_DB if set. Never point it at a real project.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=${TEST_DB:-trialrun_rls_test}
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
# A fresh database with the shim, every migration in order (0001, 0002, 0003, 0004, 0005...) and the word filter's terms.
# "fresh defaults" also applies Supabase's default privileges first (supabase-defaults.sql), as a real project has.
fresh() {
  $PSQL -d postgres -c "drop database if exists $DB" -c "create database $DB"
  $PSQL -d "$DB" -f supabase/tests/supabase-shim.sql
  if [ "${1:-}" = defaults ]; then $PSQL -d "$DB" -f supabase/tests/supabase-defaults.sql; fi
  for m in supabase/migrations/*.sql; do $PSQL -d "$DB" -f "$m"; done
  $PSQL -d "$DB" -f supabase/word-filter.sql
}
check() { echo "=== $1"; $PSQL -d "$DB" -f "$1" 2>&1 | sed -e 's/^psql:[^ ]* NOTICE:  //' -e 's/^NOTICE:  //'; }
fresh
check supabase/tests/rls_check.sql
check supabase/tests/entitlements_check.sql   # reuses the test.* helpers rls_check.sql creates
fresh                                         # the partner checks bring their own helpers and people
check supabase/tests/partners_check.sql
fresh                                         # the admin checks bring their own helpers and people too
check supabase/tests/admin_check.sql
fresh
check supabase/tests/email_check.sql
fresh
check supabase/tests/insurer_check.sql
fresh
check supabase/tests/store_check.sql          # store readiness: AI answer reports, the review demo account, moderator alerts
fresh                                         # live households (0011): shared trials, the action log, push reminders
check supabase/tests/live_check.sql
fresh                                         # usage statistics (0014): strict ingest, rate limits, purge, admins-only Insights
check supabase/tests/analytics_check.sql
fresh defaults                                # security: catalog checks with Supabase's default grants, and the 0012 fixes
check supabase/tests/security_check.sql
