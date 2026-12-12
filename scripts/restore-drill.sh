#!/usr/bin/env bash
# Restore drill (docs/operations.md, "Backups and restore"): proves a database dump can be restored, and that what
# comes back is complete and still locked down. It
#   1. dumps the source database (or takes a dump file you downloaded, with DUMP=),
#   2. restores it into a NEW scratch database, restore_drill_<time>, on a LOCAL server (never a hosted one),
#   3. compares, table by table, the row counts in public and auth.users with the source,
#   4. checks row level security is still on for every public table, and the policies and functions all came back,
#   5. lists accounts in the restored copy that were deleted after the dump was taken (from account_deletions, the
#      tombstones 0021 writes), which must be deleted again before the copy is used,
#   6. prints how long it took (your restore time), and drops the scratch database (KEEP=1 keeps it).
# It never writes to the source. It refuses a target server that is not on this computer.
#
# Usage:
#   bash scripts/restore-drill.sh
#       the local Supabase of tests/integration (start it with KEEP_STACK=1 bash tests/integration/run.sh):
#       SOURCE_URL defaults to postgresql://postgres:postgres@127.0.0.1:55322/postgres
#   SOURCE_URL="dbname=trialrun_rls_test" bash scripts/restore-drill.sh      (a plain local PostgreSQL, as a superuser)
#   DUMP=backup.dump SOURCE_URL=... bash scripts/restore-drill.sh            (a custom-format dump; .sql files too)
# Settings (environment):
#   SOURCE_URL      the database to compare with (and to dump when DUMP is empty)
#   DUMP            a dump file to restore instead of dumping SOURCE_URL (pg_dump -Fc, or a plain .sql file)
#   TARGET_SERVER   where to create the scratch database (default: the source's server). Must be this computer.
#   TOMBSTONES_URL  a database whose account_deletions lists accounts deleted since the dump (default: SOURCE_URL).
#                   In a real restore this is the live project, read only.
#   SCHEMAS         only these schemas, e.g. "public auth" (default: the whole database)
#   COMPARE=0       with DUMP: only list the restored row counts (when there is no source to compare with)
#   KEEP=1          keep the scratch database afterwards
# Needs pg_dump, pg_restore and psql of the same major version as the server, or newer.
set -euo pipefail

SOURCE_URL=${SOURCE_URL:-postgresql://postgres:postgres@127.0.0.1:55322/postgres}
DUMP=${DUMP:-}
TOMBSTONES_URL=${TOMBSTONES_URL:-$SOURCE_URL}
SCHEMAS=${SCHEMAS:-}
KEEP=${KEEP:-}
SCRATCH="restore_drill_$(date +%Y%m%d_%H%M%S)"
PSQL="psql -X -q -v ON_ERROR_STOP=1"
WORK=$(mktemp -d)
FAIL=0
t0=$(date +%s)

say() { printf '%s\n' "$*"; }
bad() { printf 'FAIL %s\n' "$*"; FAIL=1; }
# The same server as $1 with database $2: a URL (postgresql://user:pw@host:port/db?x=y) or a conninfo string.
dburl() {
  local base="$1" db="$2" q="" scheme hostpart
  case "$base" in
    *://*)
      case "$base" in *\?*) q="?${base#*\?}"; base="${base%%\?*}" ;; esac
      scheme="${base%%://*}"; hostpart="${base#*://}"; hostpart="${hostpart%%/*}"
      printf '%s://%s/%s%s' "$scheme" "$hostpart" "$db" "$q" ;;
    *) printf '%s dbname=%s' "$base" "$db" ;;
  esac
}
TARGET_SERVER=${TARGET_SERVER:-$(dburl "$SOURCE_URL" postgres)}
TARGET=$(dburl "$TARGET_SERVER" "$SCRATCH")
cleanup() {
  rm -rf "$WORK"
  if [ -z "$KEEP" ] && [ -n "${CREATED:-}" ]; then $PSQL -d "$TARGET_SERVER" -c "drop database if exists $SCRATCH" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

# 0. The target must be on this computer: a Unix socket, or a loopback address.
where=$($PSQL -d "$TARGET_SERVER" -Atc "select coalesce(host(inet_server_addr()), 'socket')") || { say "Cannot connect to the target server."; exit 2; }
case "$where" in
  socket|127.*|::1) ;;
  *) say "Refusing: the target server is at $where, not on this computer. Restore drills run against a local server only."; exit 2 ;;
esac
case "$SCRATCH" in restore_drill_*) ;; *) exit 2 ;; esac

# 1. The dump
if [ -n "$DUMP" ]; then
  [ -r "$DUMP" ] || { say "Cannot read DUMP=$DUMP"; exit 2; }
  FILE="$DUMP"; say "Restoring $DUMP"
else
  FILE="$WORK/drill.dump"
  args=(-Fc --no-owner -f "$FILE")
  for s in $SCHEMAS; do args+=(-n "$s"); done
  say "Dumping the source (${SCHEMAS:-the whole database})"
  pg_dump "${args[@]}" -d "$SOURCE_URL"
fi
t_dumped=$(date +%s)

# 2. Restore into the scratch database
$PSQL -d "$TARGET_SERVER" -c "create database $SCRATCH" >/dev/null
CREATED=1
say "Restoring into $SCRATCH on the target server ($where)"
if head -c 5 "$FILE" | grep -q PGDMP; then
  pg_restore --no-owner -d "$TARGET" "$FILE" 2> "$WORK/restore.log" || true
else
  psql -X -q -d "$TARGET" -f "$FILE" > /dev/null 2> "$WORK/restore.log" || true
fi
errors=$(grep -c "ERROR" "$WORK/restore.log" || true)
if [ "$errors" -gt 0 ]; then
  say "The restore reported $errors error(s). The first ones (extensions a scratch database cannot have, such as pg_cron or pg_net in a second database, are expected on a local Supabase):"
  grep "ERROR" "$WORK/restore.log" | sed -e 's/^/  /' | head -8
fi
t_restored=$(date +%s)

# 3. Row counts: every table in public, and auth.users
COUNTS="select format('%s.%s', n.nspname, c.relname), (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and (n.nspname = 'public' or (n.nspname = 'auth' and c.relname = 'users')) order by 1"
$PSQL -d "$TARGET" -At -F ' ' -c "$COUNTS" > "$WORK/restored.txt"
if [ -n "$DUMP" ] && [ "${COMPARE:-1}" = "0" ]; then
  say "Row counts in the restored copy:"; sed -e 's/^/  /' "$WORK/restored.txt"
else
  $PSQL -d "$SOURCE_URL" -At -F ' ' -c "$COUNTS" > "$WORK/source.txt"
  if diff -u "$WORK/source.txt" "$WORK/restored.txt" > "$WORK/counts.diff"; then
    say "ok row counts: $(wc -l < "$WORK/restored.txt") tables, the same in the source and the restored copy"
  else
    bad "row counts differ between the source (-) and the restored copy (+). If the source changed after a downloaded dump, that is expected; compare with the backup's own time:"
    grep '^[-+][a-z]' "$WORK/counts.diff" | sed -e 's/^/  /' | head -20
  fi
fi

# 4. Still locked down: RLS on every public table; policies and functions all there.
norls=$($PSQL -d "$TARGET" -Atc "select string_agg(c.relname, ', ' order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity")
if [ -n "$norls" ]; then bad "row level security is off on: $norls"; else say "ok row level security is on for every public table"; fi
SHAPE="select (select count(*) from pg_policies where schemaname = 'public') || ' policies, ' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public') || ' functions, ' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef) || ' security definer'"
shape_restored=$($PSQL -d "$TARGET" -Atc "$SHAPE")
shape_source=$($PSQL -d "$SOURCE_URL" -Atc "$SHAPE" 2>/dev/null || echo "?")
if [ "$shape_source" = "$shape_restored" ]; then say "ok $shape_restored, as in the source"; else bad "the source has $shape_source; the restored copy has $shape_restored"; fi
admins=$($PSQL -d "$TARGET" -Atc "select count(*) from public.admin_users" 2>/dev/null || echo "?")
say "   admin_users in the restored copy: $admins (check these are still the right people)"

# 5. Accounts deleted after the dump was taken must be deleted again (docs/operations.md; P38).
if $PSQL -d "$TOMBSTONES_URL" -Atc "select account_id from public.account_deletions" > "$WORK/tombstones.txt" 2>/dev/null; then
  if [ -s "$WORK/tombstones.txt" ]; then
    ids=$(sed -e "s/.*/'&'/" "$WORK/tombstones.txt" | paste -sd, -)
    back=$($PSQL -d "$TARGET" -Atc "select count(*) from auth.users where id::text in ($ids)")
  else back=0; fi
  if [ "$back" = "0" ]; then say "ok no deleted account came back ($(wc -l < "$WORK/tombstones.txt") deletion notes checked)"
  else bad "$back deleted account(s) came back with the restore. Delete them again (public.delete_user_data for each id, as the runbook says) before this copy is used:"
    $PSQL -d "$TARGET" -Atc "select '  ' || id from auth.users where id::text in ($ids)"
  fi
else say "   (no account_deletions table at TOMBSTONES_URL: skipped the deleted-accounts check)"; fi

t_end=$(date +%s)
say "Time: dump $((t_dumped - t0)) s, restore $((t_restored - t_dumped)) s, checks $((t_end - t_restored)) s, total $((t_end - t0)) s."
if [ -n "$KEEP" ]; then say "Kept the scratch database $SCRATCH. Drop it with: psql -d <server> -c 'drop database $SCRATCH'"; fi
if [ "$FAIL" = 1 ]; then say "Restore drill: FAILED"; exit 1; fi
say "Restore drill: passed"
