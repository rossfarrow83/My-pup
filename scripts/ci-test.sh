#!/usr/bin/env bash
# Runs one browser test suite on GitHub. If it fails, its FAIL lines are also posted as GitHub annotations
# (::error), which anyone can read from the run page or the public checks API without signing in.
# Local runs are unchanged: use `node tests/<suite>.js` directly.
#
# One retry, for known infrastructure errors only (docs/ci.md): when the run failed, printed one of the messages in
# INFRA below (a port another process held, a browser that closed or a frame detached under the runner) and printed
# no assertion failure (a FAIL line or an AssertionError), the suite runs once more after a short pause. A real test
# failure is never retried. Each retry is posted as a ::warning annotation and in the job summary, so a suite that
# needs one keeps showing up. CI_TEST_RETRY=0 turns the retry off (the accessibility job: tests/a11y.js has its own).
set -o pipefail
suite="$1"; shift
INFRA='EADDRINUSE|Target page, context or browser has been closed|detached'
ASSERTION='(^|[^A-Za-z])FAIL([^A-Za-z]|$)|AssertionError'
log="$(mktemp)"
attempt=1
while :; do
  node "$suite" "$@" 2>&1 | tee "$log"
  code=${PIPESTATUS[0]}
  [ "$code" -eq 0 ] && break
  [ "$attempt" -ge 2 ] && break
  [ "${CI_TEST_RETRY:-1}" = "0" ] && break
  grep -Eq "$INFRA" "$log" || break
  grep -Eq "$ASSERTION" "$log" && break
  why=$(grep -Eo "$INFRA" "$log" | head -n 1)
  echo "::warning title=$(basename "$suite") retried::exit $code on an infrastructure error ($why), no assertion failed; running it once more"
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "- retried \`$suite\` once: $why (exit $code, no assertion failed)" >> "$GITHUB_STEP_SUMMARY"
  attempt=$((attempt+1))
  sleep 5
done
if [ "$code" -ne 0 ]; then
  n=0
  while IFS= read -r line; do
    msg=$(printf '%s' "$line" | tr -d '\r' | sed 's/%/%25/g' | cut -c1-900)
    echo "::error title=$(basename "$suite") failed::$msg"
    n=$((n+1)); [ "$n" -ge 10 ] && break
  done < <(grep -E "FAIL|Error:|Timeout|timed out" "$log")
  [ "$n" -eq 0 ] && echo "::error title=$(basename "$suite") failed::exit $code; last line: $(tail -n 1 "$log" | cut -c1-900)"
fi
rm -f "$log"
exit "$code"
