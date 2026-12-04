#!/bin/bash
# scripts/__tests__/bot-roundtrip-failure-issue-drift.test.sh
#
# Drift tests pinning docs/runbooks/bot-roundtrip-failures.md (and its
# docs/runbooks/README.md index row) to the failure-reporting behavior of
# .github/workflows/console-app-roundtrip.yml's "Create issue on failure"
# step.
#
# Why: the workflow's reuse branch finds an already-open tracking issue,
# logs "Issue already open: #<N>" and returns WITHOUT commenting (verified
# on run 47279816553, 2026-12-04). Through the 2026-10-15..2026-12-04
# incident, 51 consecutive daily failures produced zero appends to the
# then-open tracking issue #24337 after the owner's 2026-10-24
# "subsequent failures append here" instruction - the runbook then said
# the workflow "opens (or reuses) an issue", which read as if reuse kept
# the issue current. These tests fail if the runbook regresses to that
# claim, or if the runbook/README stop carrying the "quiet issue does not
# mean passing" warning while the workflow still skips.
#
# Two-directional by design, like the sibling drift suites: if the
# workflow's reuse branch is ever changed to append (issue #25253's
# workflow-file half landing), the runbook's gap warning must be updated
# in the same change or these tests fail.
#
# These tests verify:
#   1. The runbook exists and names the reuse-branch behavior (skip, not
#      append) with the #25253 tracker.
#   2. The runbook carries the live status check (run history command)
#      as the only live signal while the gap stands.
#   3. The runbook records the 51-day incident (last success date,
#      41-failures-zero-appends evidence, run-log proof run id).
#   4. The runbook pins the underlying parked diagnosis (secrets point
#      at the wrong App, owner-side, do not retry).
#   5. The runbooks README index row carries the gap warning.
#   6. INVERSION: while the workflow's reuse branch still returns
#      without commenting, the runbook must not claim it appends; if the
#      branch gains a createComment call, the runbook's "does not append"
#      claim must be updated in the same change.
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

for f in "$RUNBOOK" "$RB_INDEX" "$WORKFLOW"; do
  if [ ! -f "$f" ]; then
    echo "bot-roundtrip-failure-issue-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Tests
# ============================================================================

# --- 1. The reuse-branch gap is named with its tracker ------------------------

if grep -q "reuse branch is a skip, not an append" "$RUNBOOK" && \
   grep -q "#25253" "$RUNBOOK"; then
  pass "runbook names the reuse-branch skip behavior with tracker #25253"
else
  fail "runbook names the reuse-branch skip behavior with tracker #25253" \
    "restore the reuse-branch gap description and its tracker - without it, a quiet tracking issue reads as recovery again"
fi

if grep -q "Issue already open" "$RUNBOOK"; then
  pass "runbook quotes the reuse branch's log line"
else
  fail "runbook quotes the reuse branch's log line" \
    "the log line 'Issue already open: #<N>' is what an operator sees in the run log; keep it so the gap is recognizable from either side"
fi

# --- 2. The live status check is documented -------------------------------------

if grep -q "does not mean the check is passing" "$RUNBOOK" && \
   grep -q -- "--workflow=console-app-roundtrip.yml" "$RUNBOOK"; then
  pass "runbook documents the run-history check as the only live signal"
else
  fail "runbook documents the run-history check as the only live signal" \
    "restore the 'quiet issue does not mean passing' warning and the gh run list command - they are the only current-status method while the gap stands"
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

if grep -q "zero failure comments after 2026-10-24\|produced zero appends" "$RUNBOOK"; then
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

# --- 5. The runbooks README index row carries the gap warning ----------------------

if grep -q "bot-roundtrip-failures.md" "$RB_INDEX" && \
   grep -q "#25253" "$RB_INDEX"; then
  pass "runbooks README index row carries the gap warning with tracker"
else
  fail "runbooks README index row carries the gap warning with tracker" \
    "the index row must warn that a quiet tracking issue does not mean the check passes - an operator starting triage from the index otherwise repeats the stale-issue mistake"
fi

# --- 6. INVERSION: workflow state and runbook claim must move together -------------

if grep -q "Issue already open" "$WORKFLOW"; then
  # The reuse branch still exists in the workflow. It either returns without
  # commenting (gap live) or gained a createComment call (gap fixed).
  if grep -q "createComment" "$WORKFLOW"; then
    if grep -q "reuse branch is a skip, not an append" "$RUNBOOK"; then
      fail "runbook claim inverts with the workflow's reuse branch" \
        "console-app-roundtrip.yml's reuse branch now calls createComment (the #25253 workflow-file half landed) but the runbook still says it does not append - update the runbook's gap section and this test in the same change"
    else
      pass "runbook no longer claims a skip while the workflow appends"
    fi
  else
    if grep -q "reuse branch is a skip, not an append" "$RUNBOOK"; then
      pass "runbook's skip claim matches the workflow's return-without-commenting branch"
    else
      fail "runbook's skip claim matches the workflow's return-without-commenting branch" \
        "the workflow's reuse branch still returns without commenting but the runbook no longer says so - restore the gap description (issue #25253)"
    fi
  fi
else
  fail "workflow still has the reuse branch under test" \
    "console-app-roundtrip.yml no longer contains the 'Issue already open' reuse branch - the failure-reporting step was restructured; update this test and docs/runbooks/bot-roundtrip-failures.md to describe the new shape"
fi

summary
