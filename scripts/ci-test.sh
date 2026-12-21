#!/usr/bin/env bash
# Runs one browser test suite on GitHub. If it fails, its FAIL lines are also posted as GitHub annotations
# (::error), which anyone can read from the run page or the public checks API without signing in.
# Local runs are unchanged: use `node tests/<suite>.js` directly.
set -o pipefail
suite="$1"; shift
log="$(mktemp)"
node "$suite" "$@" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}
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
