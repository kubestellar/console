#!/bin/bash
# scripts/__tests__/bot-roundtrip-failure-issue-drift.test.sh
#
# Drift tests pinning docs/runbooks/bot-roundtrip-failures.md (and its
# docs/runbooks/README.md index row) to the failure-reporting behavior of
# .github/workflows/console-app-roundtrip.yml's "Create issue on failure"
# step.
#
# Why: through the 2026-10-15..2026-12-04 incident, 51 consecutive daily
# failures produced zero appends to the then-open tracking issue #24337
# after the owner's 2026-10-24 "subsequent failures append here"
# instruction, because the workflow's reuse branch found the open issue,
# logged "Issue already open: #<N>" and returned WITHOUT commenting
# (verified on run 47279816553, 2026-12-04). The workflow-file half of
# #25253 landed on 2026-12-04: the reuse branch now appends one dated
# "Still failing" comment per calendar day to the open tracking issue,
# deduped against the issue's 20 most recent comments so a manual same-day
# re-run does not double-comment.
#
# These tests verify:
#   1. The runbook names the reuse-branch append behavior with the
#      #25253 tracker (append, not skip).
#   2. The runbook keeps the run-history command as the cross-check that
#      the daily append actually happened.
#   3. The runbook records the 51-day incident (last success date,
#      41-failures-zero-appends evidence, run-log proof run id) as the
#      historical gap the append fixed.
#   4. The runbook pins the underlying parked diagnosis (secrets point
#      at the wrong App, owner-side, do not retry).
#   5. The runbooks README index row carries the append behavior with
#      the tracker.
#   6. The workflow's append mechanics are pinned: createComment in the
#      reuse branch, the roundtrip-failed day tag, the bot-authored
#      dedup check, and the 20-comment dedup window.
#   7. INVERSION: workflow state and runbook claim must move together -
#      if the reuse branch's createComment is ever removed again, the
#      runbook's "a quiet tracking issue again means what it should"
#      claim must be reverted to the skip warning in the same change,
#      and vice versa.
#
# Usage:
#   bash scripts/__tests__/bot-roundtrip-failure-issue-drift.test.sh
#
# Requirements: bash 4+ (grep). No network, no test framework - same
# minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as pr-target-startup-failure-runbook-drift.test.sh)
# ============================================================================

TESTS_RUN=0
TESTS_PASSED=0
TESTS_FAILED=0
FAILURES=""

pass() {
  TESTS_RUN=$((TESTS_RUN + 1))
  TESTS_PASSED=$((TESTS_PASSED + 1))
  echo "  ✓ $1"
}

fail() {
  TESTS_RUN=$((TESTS_RUN + 1))
  TESTS_FAILED=$((TESTS_FAILED + 1))
  FAILURES="${FAILURES}\n  ✗ $1: $2"
  echo "  ✗ $1"
  echo "    → $2"
}

summary() {
  echo ""
  echo "──────────────────────────────────────────"
  echo "  ${TESTS_PASSED} passed, ${TESTS_FAILED} failed (${TESTS_RUN} total)"
  if [ "$TESTS_FAILED" -gt 0 ]; then
    echo ""
    echo "  Failed tests:"
    echo -e "$FAILURES"
  fi
  echo "──────────────────────────────────────────"
  [ "$TESTS_FAILED" -eq 0 ]
}

# ============================================================================
# Locate the files under test
# ============================================================================

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RUNBOOK="${REPO_ROOT}/docs/runbooks/bot-roundtrip-failures.md"
RB_INDEX="${REPO_ROOT}/docs/runbooks/README.md"
WORKFLOW="${REPO_ROOT}/.github/workflows/console-app-roundtrip.yml"
SLO="${REPO_ROOT}/docs/SLO.md"
DOCS_INDEX="${REPO_ROOT}/docs/README.md"

for f in "$RUNBOOK" "$RB_INDEX" "$WORKFLOW" "$SLO" "$DOCS_INDEX"; do
  if [ ! -f "$f" ]; then
    echo "bot-roundtrip-failure-issue-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Tests
# ============================================================================

# --- 1. The reuse-branch append behavior is named with its tracker ----------------

if grep -q "The reuse branch is an append, not a skip" "$RUNBOOK" && \
   grep -q "#25253" "$RUNBOOK"; then
  pass "runbook names the reuse-branch append behavior with tracker #25253"
else
  fail "runbook names the reuse-branch append behavior with tracker #25253" \
    "restore the reuse-branch append description and its tracker - without it, the 51-day silent-streak incident has no documented resolution"
fi

if grep -q "Still failing" "$RUNBOOK" && \
   grep -q "roundtrip-failed" "$RUNBOOK"; then
  pass "runbook names the append comment's shape (Still failing / roundtrip-failed day tag)"
else
  fail "runbook names the append comment's shape (Still failing / roundtrip-failed day tag)" \
    "an operator scanning the tracking issue must recognize the workflow's dated failure comments; keep the comment shape named"
fi

# --- 2. The run-history cross-check is documented ---------------------------------

if grep -q "cross-check" "$RUNBOOK" && \
   grep -q -- "--workflow=console-app-roundtrip.yml" "$RUNBOOK"; then
  pass "runbook documents the run-history command as the cross-check"
else
  fail "runbook documents the run-history command as the cross-check" \
    "restore the gh run list command - it is how an operator verifies the daily append actually happened rather than trusting quietness"
fi

# --- 3. The incident record is pinned --------------------------------------------

for fact in "2026-10-14T06:22:39Z" "47279816553" "2026-10-15"; do
  if grep -q "$fact" "$RUNBOOK"; then
    pass "incident record pins: ${fact}"
  else
    fail "incident record pins: ${fact}" \
      "the fact '${fact}' bounds the recorded incident (last success, run-log proof run, streak start) - restore it"
  fi
done

if grep -q "produced zero appends" "$RUNBOOK"; then
  pass "incident record pins the zero-appends evidence"
else
  fail "incident record pins the zero-appends evidence" \
    "the 41-failures-zero-appends fact is the incident's whole point; keep it quantified"
fi

# --- 4. The parked owner-side diagnosis is referenced ------------------------------

if grep -q "KUBESTELLAR_CONSOLE_APP_\*" "$RUNBOOK" && \
   grep -q "does not retry" "$RUNBOOK"; then
  pass "runbook keeps the owner-parked secrets diagnosis and the no-retry rule"
else
  fail "runbook keeps the owner-parked secrets diagnosis and the no-retry rule" \
    "the secrets fix is owner-side and parked on #24337; the runbook must not read as an invitation to retry it from CI"
fi

# --- 5. The runbooks README index row carries the append behavior ------------------

if grep -q "bot-roundtrip-failures.md" "$RB_INDEX" && \
   grep -q "#25253" "$RB_INDEX"; then
  pass "runbooks README index row carries the append behavior with tracker"
else
  fail "runbooks README index row carries the append behavior with tracker" \
    "the index row must say what the tracking issue's comments mean now that the reuse branch appends - an operator starting triage from the index otherwise cannot tell failure comments from quiet days"
fi

# --- 6. The workflow's append mechanics are pinned ---------------------------------

if grep -q "createComment" "$WORKFLOW"; then
  pass "workflow reuse branch appends via createComment"
else
  fail "workflow reuse branch appends via createComment" \
    "the reuse branch lost its createComment call - the #25253 fix regressed; restore the append or update the runbook and this test to describe the new shape"
fi

if grep -q "roundtrip-failed" "$WORKFLOW" && \
   grep -q "todayTag" "$WORKFLOW"; then
  pass "workflow dedups appends by the roundtrip-failed day tag"
else
  fail "workflow dedups appends by the roundtrip-failed day tag" \
    "the once-per-calendar-day dedup is what keeps a manual same-day re-run from double-commenting; restore the todayTag check"
fi

if grep -q "c.user.type === 'Bot'" "$WORKFLOW" && \
   grep -q "per_page: 20" "$WORKFLOW"; then
  pass "workflow dedup window is bot-authored comments in the last 20"
else
  fail "workflow dedup window is bot-authored comments in the last 20" \
    "the dedup must only count the workflow's own bot comments within its 20-comment window; a human comment containing the day tag must not suppress the append"
fi

# --- 7. INVERSION: workflow state and runbook claim must move together -------------

if grep -q "createComment" "$WORKFLOW"; then
  if grep -q "quiet tracking issue again means what it" "$RUNBOOK"; then
    pass "runbook's quiet-issue claim matches the appending workflow"
  else
    fail "runbook's quiet-issue claim matches the appending workflow" \
      "the workflow's reuse branch appends (createComment present) but the runbook no longer says a quiet tracking issue means no failure that day - restore the claim or re-describe the current shape (issue #25253)"
  fi
else
  if grep -q "reuse branch is a skip, not an append" "$RUNBOOK"; then
    pass "runbook's skip claim matches the non-commenting reuse branch"
  else
    fail "runbook's skip claim matches the non-commenting reuse branch" \
      "the workflow's reuse branch returns without commenting (no createComment) but the runbook still claims appends - restore the skip warning so a quiet issue is not read as recovery (issue #25253)"
  fi
fi

# --- 8. The SLO row exists (issue #26081) ------------------------------------------
#
# docs/SLO.md defined the canary class as exactly two rows (SLO 3
# upgrade-smoke, SLO 4 auth-login-smoke) while the third scheduled canary
# of the same class - this workflow - sat in a 65-consecutive-failure
# outage with no row, no alerting-guidance entry, and no honest-state
# record. A responder reading docs/SLO.md saw two healthy canaries and
# nothing about the only red one. The row must keep naming the canary,
# its SLI basis (the rewards classifier dependency), and the parked
# outage; a row that stops naming any of these is the gap again.

if grep -q "### SLO 6 — Console App Attribution Roundtrip" "$SLO"; then
  pass "docs/SLO.md carries the roundtrip canary as SLO 6"
else
  fail "docs/SLO.md carries the roundtrip canary as SLO 6" \
    "the third scheduled canary has no SLO row - SLO 3/4 name only the healthy two, so the only red canary is invisible to an SLO reader (issue #26081)"
fi

if grep -q "console-app-roundtrip.yml" "$SLO" && \
   grep -q "isConsoleAppSubmitted" "$SLO"; then
  pass "SLO 6 names the workflow and the rewards-classifier dependency"
else
  fail "SLO 6 names the workflow and the rewards-classifier dependency" \
    "the row's SLI must state WHY the canary matters (the classifier's console-tier attribution signal), not just that the workflow exists - a row without the dependency reads as a hygiene job (issue #26081)"
fi

if grep -q "#24337" "$SLO"; then
  pass "SLO 6 records the parked outage with its tracker"
else
  fail "SLO 6 records the parked outage with its tracker" \
    "the canary has been failing every scheduled run since 2026-10-15 with an owner-parked cause; a row that omits this states an objective for a canary whose current state is red, which is the false-coverage shape (issue #26081)"
fi

if grep -q "console-app-roundtrip.yml" "$SLO" && \
   grep -q "Still failing" "$SLO"; then
  pass "alerting guidance names the roundtrip's failure issue and append behavior"
else
  fail "alerting guidance names the roundtrip's failure issue and append behavior" \
    "the guidance's should-alert-on list names upgrade-smoke and auth-login-smoke as the canaries with automated issue-creation; the roundtrip has the same property and must be named beside them (issue #26081)"
fi

# --- 9. The docs index row reflects all three canaries (issue #26081) ---------------

if grep -q "all three scheduled canaries" "$DOCS_INDEX"; then
  pass "docs/README.md SLO row names all three canaries"
else
  fail "docs/README.md SLO row names all three canaries" \
    "the index row describes the SLO doc's canary coverage; with three canary rows the row must not read as a two-canary document (issue #26081)"
fi

summary
