#!/usr/bin/env bash
# The SQL Editor bundle (npm run supabase:bundle, docs/launch-by-hand.md) against the local PostgreSQL stand-in:
#   1. the normal path (run.sh's "fresh defaults": the shim, Supabase's default privileges, every migration with psql,
#      the word filter and the answer key) and the bundle give the same schema, the same grants and the same rows;
#   2. pasted again, the bundle changes nothing (schema and rows; the word filter's updated_at is refreshed by design);
#   3. pasted as one transaction (psql -1, as the editor runs a paste) and statement by statement (psql without -1)
#      give the same database; so do the numbered parts, in order;
#   4. a part pasted before the one it needs stops and changes nothing; a database whose tables were made outside the
#      list stops before anything runs; a migration that fails leaves nothing of itself and the next paste carries on.
# Needs node and a PostgreSQL 15+ you can reach with psql as a superuser (as run.sh). Never point it at a real project.
#   su postgres -c "cd <repo> && TEST_DB=bundle_test bash supabase/tests/bundle.sh"
set -euo pipefail
cd "$(dirname "$0")/../.."
BASE=${TEST_DB:-trialrun_bundle_test}
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"; for s in a b c d e f; do $PSQL -d postgres -c "drop database if exists ${BASE}_$s" >/dev/null 2>&1 || true; done' EXIT
node scripts/byhand/bundle.mjs --out "$OUT" > /dev/null
ALL="$OUT/supabase-all-in-one.sql"
PARTS=$(ls "$OUT"/supabase-part-*.sql)
fail=0
ok() { echo "  ok  $1"; }
bad() { echo "  FAIL $1"; fail=1; }
base() {   # a database with only what a new Supabase project has (the shim and the default privileges)
  $PSQL -d postgres -c "drop database if exists $1" -c "create database $1" >/dev/null 2>&1
  $PSQL -d "$1" -f supabase/tests/supabase-shim.sql >/dev/null
  $PSQL -d "$1" -f supabase/tests/supabase-defaults.sql >/dev/null
}
paste() { $PSQL "${@:3}" -d "$1" -f "$2" >/dev/null 2>"$OUT/err" || return 1; }
schema() { pg_dump -s -N supabase_migrations "$1" | grep -v '^--\|^\\\(un\)\?restrict ' | sed '/^$/d'; }
# Every table's rows in a fixed order, with columns filled by now() or random ids left out (they differ between any two
# runs); the word filter's terms, actions and categories are compared, not when each was last refreshed.
data() { pg_dump -a -N supabase_migrations "$1" | grep -v '^--\|^\\\(un\)\?restrict '; }
rows() {
  $PSQL -At -d "$1" -c "
    select string_agg(format('%s.%s', table_schema, table_name), ' ' order by table_schema, table_name)
    from information_schema.tables where table_type = 'BASE TABLE' and table_schema in ('public', 'storage', 'auth')" | tr ' ' '\n' | while read -r t; do
    [ -z "$t" ] && continue
    cols=$($PSQL -At -d "$1" -c "select string_agg(quote_ident(column_name), ',' order by ordinal_position) from information_schema.columns c
      where c.table_schema || '.' || c.table_name = '$t' and coalesce(c.column_default, '') !~ '(now\(\)|gen_random_uuid|nextval|clock_timestamp|random)'
      and c.column_name not in ('updated_at', 'created_at')")
    echo "== $t"
    [ -n "$cols" ] && $PSQL -At -d "$1" -c "select $cols from $t order by 1" || true
  done
}
recorded() { $PSQL -At -d "$1" -c "select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations"; }

echo "=== The bundle against the normal migration path"
# a: the normal path, as run.sh does it
base "${BASE}_a"
for m in supabase/migrations/*.sql; do $PSQL -d "${BASE}_a" -f "$m" >/dev/null 2>&1 || { bad "$m failed on the normal path"; exit 1; }; done
$PSQL -d "${BASE}_a" -f supabase/word-filter.sql >/dev/null
$PSQL -d "${BASE}_a" -f supabase/answer-key.sql >/dev/null
schema "${BASE}_a" > "$OUT/a.schema"; rows "${BASE}_a" > "$OUT/a.rows"
echo "  normal path: $(grep -c '^CREATE TABLE' "$OUT/a.schema") tables, $(grep -c '^CREATE FUNCTION' "$OUT/a.schema") functions, $(grep -c '^CREATE POLICY' "$OUT/a.schema") policies, $(grep -c '^GRANT\|^REVOKE' "$OUT/a.schema") grant lines"

# b: the one file, one transaction (as the SQL Editor runs a paste)
base "${BASE}_b"
if paste "${BASE}_b" "$ALL" -1; then ok "the one file runs as one transaction ($(du -k "$ALL" | cut -f1) KB)"; else bad "the one file failed: $(cat "$OUT/err")"; fi
schema "${BASE}_b" > "$OUT/b.schema"; rows "${BASE}_b" > "$OUT/b.rows"
if diff -q "$OUT/a.schema" "$OUT/b.schema" >/dev/null; then ok "same schema, grants, policies and functions as the normal path ($(wc -l < "$OUT/a.schema") lines of pg_dump)"; else bad "schema differs from the normal path"; diff "$OUT/a.schema" "$OUT/b.schema" | head -40 || true; fi
if diff -q "$OUT/a.rows" "$OUT/b.rows" >/dev/null; then ok "same rows in every table (seed data, word filter, answer key)"; else bad "rows differ from the normal path"; diff "$OUT/a.rows" "$OUT/b.rows" | head -20 || true; fi
n=$(ls supabase/migrations/*.sql | wc -l)
[ "$(recorded "${BASE}_b" | tr ',' '\n' | wc -l)" = "$n" ] && ok "all $n migrations recorded in supabase_migrations.schema_migrations" || bad "recorded: $(recorded "${BASE}_b")"

# the same file again: nothing changes
data "${BASE}_b" > "$OUT/b.data1"
if paste "${BASE}_b" "$ALL" -1; then ok "pasted a second time: runs"; else bad "second paste failed: $(cat "$OUT/err")"; fi
schema "${BASE}_b" > "$OUT/b2.schema"; data "${BASE}_b" > "$OUT/b.data2"
diff -q "$OUT/b.schema" "$OUT/b2.schema" >/dev/null && ok "second paste: schema unchanged" || bad "second paste changed the schema"
# the only difference allowed: the word filter's updated_at (it refreshes every term from the file by design)
changed=$(diff "$OUT/b.data1" "$OUT/b.data2" | grep '^[<>]' | grep -v "$(printf '\t')file$(printf '\t')" || true)
words=$(diff "$OUT/b.data1" "$OUT/b.data2" | grep -c '^>' || true)
[ -z "$changed" ] && ok "second paste: every row unchanged (word filter: $words terms re-saved with the same values, only updated_at moves)" || { bad "second paste changed rows"; echo "$changed" | head -10 || true; }
[ "$(recorded "${BASE}_b" | tr ',' '\n' | wc -l)" = "$n" ] && ok "second paste: still $n migrations recorded, none twice" || bad "recorded after the second paste: $(recorded "${BASE}_b")"

# c: statement by statement (an editor or tool that does not wrap the paste in a transaction)
base "${BASE}_c"
if paste "${BASE}_c" "$ALL"; then ok "the one file also runs statement by statement"; else bad "statement by statement failed: $(cat "$OUT/err")"; fi
schema "${BASE}_c" | diff -q "$OUT/a.schema" - >/dev/null && ok "statement by statement: same schema" || bad "statement by statement: schema differs"
rows "${BASE}_c" | diff -q "$OUT/a.rows" - >/dev/null && ok "statement by statement: same rows" || bad "statement by statement: rows differ"

# d: the parts, in order
base "${BASE}_d"
np=$(echo "$PARTS" | wc -l); i=0
for p in $PARTS; do i=$((i+1)); paste "${BASE}_d" "$p" -1 || { bad "part $i failed: $(cat "$OUT/err")"; break; }; done
schema "${BASE}_d" | diff -q "$OUT/a.schema" - >/dev/null && ok "the $np parts in order: same schema" || bad "the parts: schema differs"
rows "${BASE}_d" | diff -q "$OUT/a.rows" - >/dev/null && ok "the $np parts in order: same rows" || bad "the parts: rows differ"
for p in $PARTS; do paste "${BASE}_d" "$p" -1 || bad "part pasted again failed: $(cat "$OUT/err")"; done
schema "${BASE}_d" | diff -q "$OUT/a.schema" - >/dev/null && ok "every part pasted again: schema unchanged" || bad "parts pasted again changed the schema"

echo "=== Mistakes stop cleanly"
# e: part 2 before part 1
base "${BASE}_e"
schema "${BASE}_e" > "$OUT/e.before"
p2=$(echo "$PARTS" | sed -n 2p)
if paste "${BASE}_e" "$p2" -1; then bad "part 2 ran before part 1"; else grep -q "Run part 1 first" "$OUT/err" && ok "part 2 before part 1: stops with \"Run part 1 first\"" || bad "part 2 before part 1: unexpected error $(cat "$OUT/err")"; fi
schema "${BASE}_e" | diff -q "$OUT/e.before" - >/dev/null && ok "... and changes nothing" || bad "part 2 before part 1 changed something"
# the normal path's database (tables made without the list): stops before running anything
if paste "${BASE}_a" "$ALL" -1; then bad "the bundle ran on tables made outside the list"; else grep -q "no record of which migrations" "$OUT/err" && ok "tables made outside the list: stops before running anything" || bad "unexpected error $(cat "$OUT/err")"; fi
schema "${BASE}_a" | diff -q "$OUT/a.schema" - >/dev/null && ok "... and changes nothing" || bad "it changed the database"
# f: a migration that fails, statement by statement: earlier ones kept and recorded, nothing of the failing one, and
# the next paste (fixed) carries on
base "${BASE}_f"
FIRST=$(ls supabase/migrations/*.sql | head -1); SECOND=$(ls supabase/migrations/*.sql | sed -n 2p)
mkdir -p "$OUT/broken/supabase/migrations" "$OUT/broken/www"
cp supabase/word-filter.sql supabase/answer-key.sql "$OUT/broken/supabase/"; cp www/brand.json "$OUT/broken/www/"
cp "$FIRST" "$OUT/broken/supabase/migrations/"
{ cat "$SECOND"; echo; echo "create table public.bundle_half_done (x int);"; echo "select 1/0;"; } > "$OUT/broken/supabase/migrations/$(basename "$SECOND")"
node scripts/byhand/bundle.mjs --root "$OUT/broken" --out "$OUT/broken/dist" > /dev/null
if paste "${BASE}_f" "$OUT/broken/dist/supabase-all-in-one.sql"; then bad "a failing migration did not stop the paste"; else ok "a failing migration stops the paste (statement by statement)"; fi
[ "$(recorded "${BASE}_f")" = "$(basename "$FIRST" | cut -c1-4)" ] && ok "the migration before it is kept and recorded; the failing one is not recorded" || bad "recorded: $(recorded "${BASE}_f")"
[ -z "$($PSQL -At -d "${BASE}_f" -c "select to_regclass('public.bundle_half_done')")" ] && ok "nothing of the failing migration is kept" || bad "half of the failing migration was kept"
paste "${BASE}_f" "$ALL" -1 && [ "$(recorded "${BASE}_f" | tr ',' '\n' | wc -l)" = "$n" ] && ok "the fixed file pasted next carries on from there" || bad "the next paste did not carry on: $(cat "$OUT/err")"
schema "${BASE}_f" | diff -q "$OUT/a.schema" - >/dev/null && ok "... and ends with the same schema as the normal path" || bad "after carrying on, the schema differs"

[ $fail = 0 ] && echo "bundle: all checks passed" || { echo "bundle: FAILED"; exit 1; }
