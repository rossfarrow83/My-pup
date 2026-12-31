#!/usr/bin/env bash
# Runs on GitHub after the iOS build job (.github/workflows/ios.yml) when that job was cancelled, to tell GitHub's
# Mac queue apart from a real problem (docs/ci.md, "Flaky checks").
#
# In December 2026, 17 of the last 60 iOS runs "failed" with no step run at all: GitHub gave up after about 15
# minutes with "The job was not acquired by Runner of type hosted even after multiple attempts" (macOS arm64 runners
# were short). That is not the code. This script reads the cancelled job from GitHub's API: if it never started a
# step (no runner) and GitHub's annotation on it says it was not acquired by a runner, it says so plainly (a ::warning
# annotation and the job summary) and starts the workflow once more for the same branch (a workflow_dispatch run with
# queue_retry=1, which never starts another). A job that did start
# and was then cancelled (a timeout, or someone pressing Cancel), or one cancelled while it waited (a newer push), is
# reported as such, with no new run.
#
# Needs: GH_TOKEN (the workflow's token, with actions: write), REPO, RUN_ID, ATTEMPT, REF (the branch to build),
# JOB (the job's name), RETRY (the run's queue_retry input, "1" on a run this script started), FORK ("true" for a pull
# request from a fork: the branch is not in this repository, so no new run is started).
set -uo pipefail
summary() { [ -n "${GITHUB_STEP_SUMMARY:-}" ] && printf '%s\n' "$1" >> "$GITHUB_STEP_SUMMARY"; printf '%s\n' "$1"; }

field() { printf '%s' "$job" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s)[process.argv[1]];console.log(v==null?"":v)})' "$1"; }
job=$(gh api "repos/$REPO/actions/runs/$RUN_ID/attempts/$ATTEMPT/jobs" --jq ".jobs[] | select(.name == \"$JOB\") | {id, conclusion, steps: (.steps | length), runner: (.runner_name // \"\")}" 2>/dev/null | head -n 1)
if [ -z "$job" ]; then
  echo "::warning title=iOS build cancelled::could not read the job from GitHub's API; see the job's own page"
  exit 0
fi
id=$(field id); steps=$(field steps); runner=$(field runner)
# GitHub's own words on the job when its queue gave up (a check-run annotation, readable without signing in).
queue=$(gh api "repos/$REPO/check-runs/$id/annotations" --jq '.[].message' 2>/dev/null | grep -m 1 -i 'not acquired by Runner' || true)

if [ "$steps" = "0" ] && [ -z "$runner" ] && [ -z "$queue" ]; then
  echo "::warning title=iOS build cancelled before it started::The job was cancelled while it waited for a Mac (a newer push or a cancel by hand), not by GitHub's queue limit. Not retried."
  summary "### iOS build: cancelled before it started"
  summary ""
  summary "Cancelled while waiting for a Mac, by a newer push or by hand. Nothing was built and nothing failed. Not retried."
  exit 0
fi
if [ "$steps" = "0" ] && [ -z "$runner" ]; then
  echo "::warning title=iOS build never started (GitHub's Mac queue)::No macOS runner picked the job up before GitHub gave up. Nothing was built and nothing in the code failed."
  summary "### iOS build: GitHub's Mac queue, not the code"
  summary ""
  summary "The build job never got a macOS runner (GitHub cancels a job it cannot place after about 15 minutes), so it did not run. This is not a build or test failure."
  if [ "$RETRY" = "1" ]; then
    summary ""
    summary "This was already the automatic second try, so no further run is started. Re-run it from the Actions page later."
  elif [ "$FORK" = "true" ]; then
    summary ""
    summary "A pull request from a fork: its branch is not in this repository, so no new run is started. Re-run it from the Actions page."
  elif gh workflow run ios.yml --repo "$REPO" --ref "$REF" -f queue_retry=1; then
    summary ""
    summary "Started the iOS build once more for \`$REF\` (a manual-dispatch run, listed on the Actions page; it does not start another)."
  else
    summary ""
    summary "Could not start a new run; re-run it from the Actions page."
  fi
  exit 0
fi

echo "::warning title=iOS build cancelled::The job started ($steps steps, runner ${runner:-unknown}) and was then cancelled: a timeout or a manual cancel, not the Mac queue. See its log."
summary "### iOS build: cancelled after it started"
summary ""
summary "The job ran on ${runner:-a runner} and was cancelled (the job's time limit, or cancelled by hand). Not retried automatically."
exit 0
