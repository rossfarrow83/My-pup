#!/usr/bin/env bash
# The integration suite (tests/integration/README.md): a real local Supabase (the Supabase CLI, in Docker) with every
# migration and the test seed, the Workers in Miniflare with the third parties stubbed, and the web app in Chromium.
#
#   bash tests/integration/run.sh                  start the stack, run every journey, stop the stack
#   KEEP_STACK=1 bash tests/integration/run.sh     leave the stack running afterwards (a second run reuses it)
#   IT_ONLY=signin,household bash ...              only these journeys (see journeys.mjs)
#   IT_HEADED=1 / IT_VERBOSE=1                     watch the browser / see the Workers' logs
#   IT_BYHAND=1 bash ...                           the launch by hand instead (docs/launch-by-hand.md): the stack starts with
#                                                  no migrations and no seed, journeys.mjs pastes dist/supabase-all-in-one.sql
#                                                  (npm run supabase:bundle) the way the SQL Editor does and points the app at
#                                                  it with npm run connect:supabase (lib/byhand.mjs)
#   IT_BYHAND=1 IT_BYHAND_KEY=publishable bash ... the same with the publishable key (sb_publishable_...) in config.js
#                                                  instead of the anon key, as a newer project may only have that
#
# Needs Docker, Node.js 22 and the Chromium that Playwright installs (npx playwright install chromium, run in
# tests/integration). The stack has its own project id and ports (553xx), so a Supabase you run for development is
# left alone. Nothing here uses a real key or reaches a real provider.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
WORK="$HERE/.stack"
cd "$HERE"
# The Supabase CLI's own usage statistics: not sent from a test run.
export DO_NOT_TRACK=1 SUPABASE_TELEMETRY_DISABLED=1

[ -d node_modules ] || npm ci --no-audit --no-fund
[ -d "$ROOT/node_modules/esbuild" ] || (cd "$ROOT" && npm ci --no-audit --no-fund)
SUPA="$HERE/node_modules/.bin/supabase"
if ! docker info >/dev/null 2>&1; then
  echo "run.sh: Docker is not running. The Supabase CLI runs the local Supabase in containers." >&2
  exit 2
fi

# The CLI's project folder, made fresh from the repository each run: the settings, every migration in order, the
# seed files (word filter, answer key, test data) and the app's own sign-in email templates.
rm -rf "$WORK/supabase"
mkdir -p "$WORK/supabase/migrations" "$WORK/supabase/seed" "$WORK/supabase/templates"
cp "$HERE/stack/config.jsonc" "$WORK/supabase/config.jsonc"
if [ "${IT_BYHAND:-}" = "1" ]; then
  # By hand: an empty database (the CLI still wants the seed files it is told about, so they are empty); the paste
  # and the test data come from journeys.mjs (lib/byhand.mjs).
  for f in 1-word-filter 2-answer-key 3-integration; do echo "-- by hand: pasted by tests/integration/lib/byhand.mjs" > "$WORK/supabase/seed/$f.sql"; done
  # And Auth as docs/launch-by-hand.md sets it in the dashboard: email sign-in with "Confirm email" on, so a new
  # person's first email is the Confirm signup template (with its code), as it will be on the real project.
  sed -i 's/"enable_confirmations": false/"enable_confirmations": true/' "$WORK/supabase/config.jsonc"
  grep -q '"enable_confirmations": true' "$WORK/supabase/config.jsonc" || { echo "run.sh: could not switch Confirm email on in the by-hand settings" >&2; exit 2; }
else
  cp "$ROOT"/supabase/migrations/*.sql "$WORK/supabase/migrations/"
  cp "$ROOT/supabase/word-filter.sql" "$WORK/supabase/seed/1-word-filter.sql"
  cp "$ROOT/supabase/answer-key.sql" "$WORK/supabase/seed/2-answer-key.sql"
  cp "$HERE/stack/seed.sql" "$WORK/supabase/seed/3-integration.sql"
fi
cp "$ROOT/worker/email/auth-templates/magic_link.html" "$ROOT/worker/email/auth-templates/confirm_signup.html" "$WORK/supabase/templates/"

stop() {
  local code=$?
  local auth
  auth=$(docker ps -a --filter name=supabase_auth_trialrun --format '{{.Names}}' 2>/dev/null | head -n 1 || true)
  if [ "$code" != 0 ] && [ -n "$auth" ]; then
    # Auth's own account of the emails it sent (template loads, SMTP), for a failed sign-in.
    echo "run.sh: Supabase Auth's log about email templates and sending, and its errors (the last 40 lines):"
    docker logs "$auth" 2>&1 | grep -iE 'templatemailer|smtp|mail_type|"level":"(error|warning)"' | grep -v MAILER_EXTERNAL_HOSTS | tail -n 40 | cut -c1-400 || true
  fi
  if [ -z "${KEEP_STACK:-}" ]; then
    echo "run.sh: stopping the local Supabase"
    "$SUPA" stop --workdir "$WORK" --no-backup >/dev/null 2>&1 || true
  else
    echo "run.sh: KEEP_STACK is set, so the local Supabase is still running (stop it: $SUPA stop --workdir $WORK --no-backup)"
  fi
  exit $code
}
trap stop EXIT

if [ -n "${KEEP_STACK:-}" ] && "$SUPA" status --workdir "$WORK" >/dev/null 2>&1; then
  echo "run.sh: reusing the running local Supabase; resetting its database to the migrations and seed"
  "$SUPA" db reset --workdir "$WORK"
else
  # What an earlier run left (the by-hand step comes straight after the provisioned one in CI): its containers
  # removed, and its ports given back, or the database cannot bind 55322 ("address already in use", seen on GitHub).
  "$SUPA" stop --workdir "$WORK" --no-backup >/dev/null 2>&1 || true
  docker ps -aq --filter name=_trialrun-integration | xargs -r docker rm -f >/dev/null 2>&1 || true
  for _ in $(seq 1 30); do
    busy=""
    for port in 55321 55322 55324; do (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null && busy="$busy $port"; done
    [ -z "$busy" ] && break
    echo "run.sh: waiting for port(s)$busy to be free"; sleep 2
  done
  echo "run.sh: starting the local Supabase (the first run pulls its images, which takes a few minutes)"
  # Postgres, the API gateway, PostgREST, Auth, Realtime, Storage (0037 makes the lesson-videos bucket) and Mailpit.
  start() { "$SUPA" start --workdir "$WORK" -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,postgres-meta; }
  if ! start; then
    # Most often an image pull refused by the registry ("Rate exceeded"): the CLI retries each pull a few times, but
    # can still give up. Clear what started, wait, and try once more; the images already pulled are kept.
    echo "run.sh: supabase start failed; trying once more in 30 seconds" >&2
    "$SUPA" stop --workdir "$WORK" --no-backup >/dev/null 2>&1 || true
    sleep 30
    start
  fi
fi

# Where it is, under the names journeys.mjs reads (IT_API_URL="http://127.0.0.1:55321" and so on).
eval "$("$SUPA" status --workdir "$WORK" -o env \
  --override-name api.url=IT_API_URL,db.url=IT_DB_URL,mailpit.url=IT_MAIL_URL,auth.anon_key=IT_ANON_KEY,auth.service_role_key=IT_SERVICE_ROLE_KEY \
  | grep -E '^IT_[A-Z_]+=' | sed 's/^/export /')"
# The new-style public key too (sb_publishable_...), for IT_BYHAND_KEY=publishable.
IT_PUBLISHABLE_KEY="$("$SUPA" status --workdir "$WORK" -o env 2>/dev/null | sed -n 's/^PUBLISHABLE_KEY="\(.*\)"$/\1/p')"
export IT_PUBLISHABLE_KEY
echo "run.sh: Supabase at $IT_API_URL, mail at ${IT_MAIL_URL:-?}"

node "$HERE/journeys.mjs"
