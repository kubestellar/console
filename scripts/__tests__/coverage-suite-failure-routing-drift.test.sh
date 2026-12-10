#!/bin/bash
# scripts/__tests__/coverage-suite-failure-routing-drift.test.sh
#
# Drift tests pinning docs/runbooks/coverage-suite-failure-routing.md
# (and its docs/runbooks/README.md index row) to the dedup behavior of
# .github/workflows/coverage-hourly.yml's "Open issue for test failures"
# step (issue #25641).
#
# Why: the step's dedup used to comment on the FIRST open issue labeled
# `test-failure` (listForRepo per_page: 1, no subject check), so every
# red Coverage Suite run landed on whatever long-lived labeled issue was
# open - #24889, the console-live canary issue, absorbed 31 unrelated
# reports between 2026-11-09 and the fix, while no new issue was ever
# created for any of them. The scoped-match fix (same failing-file
# matching as this repo's select-tracker precedent #25598) is what these
# tests pin.
#
# These tests verify:
#   1. The workflow reads more than one candidate (per_page: 1 is the
#      misrouting shape; the fix needs a real candidate window).
#   2. The match is scoped to failing test files (the failedFiles
#      derivation from FAILED_TESTS) - the step never comments on an
#      issue merely for carrying the label.
#   3. The comment target is one of this step's own reports (the
#      `Coverage Suite run` title check) - a canary or human issue
#      carrying the label can never absorb a report again.
#   4. The comment walk reads the candidate's comments (the body check
#      alone misses every report after the first, whose failing files
#      live in comments).
#   5. The no-names fallback stays scoped: empty FAILED_TESTS matches
#      only the step's own reports (same-signature fallback), not any
#      labeled issue.
#   6. The fresh-issue branch survives (issues.create with the
#      `Coverage Suite run` title) - a run matching no open report
#      files a new issue, which is the visibility the fix exists for.
#   7. The runbook names the scoped match, the #24889 record with its
#      report count, and the same-signature fallback.
#   8. INVERSION: workflow state and runbook claim must move together -
#      if the scoped match is ever removed, the runbook's fixed-status
#      claim must flip back in the same change.
#   9. The runbooks README index row carries the runbook with the
#      #25641 tracker.
#
# Usage:
#   bash scripts/__tests__/coverage-suite-failure-routing-drift.test.sh
#
# Requirements: bash 4+ (grep). No network, no test framework - same
# minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as bot-roundtrip-failure-issue-drift.test.sh)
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
RUNBOOK="${REPO_ROOT}/docs/runbooks/coverage-suite-failure-routing.md"
RB_INDEX="${REPO_ROOT}/docs/runbooks/README.md"
WORKFLOW="${REPO_ROOT}/.github/workflows/coverage-hourly.yml"

for f in "$RUNBOOK" "$RB_INDEX" "$WORKFLOW"; do
  if [ ! -f "$f" ]; then
    echo "coverage-suite-failure-routing-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# The step body only: from the step's - name: line to the next one at the
# same indentation, so assertions cannot accidentally match a different
# step of the same workflow.
step_body() {
  awk '/^      - name: Open issue for test failures$/{f=1;next} /^      - name: /{f=0} f' "$WORKFLOW"
}
STEP="$(step_body)"

# ============================================================================
# Tests
# ============================================================================

# --- 1. The candidate window is not the misrouting single read ------------------

# Anchored: the misrouting shape is the literal per_page: 1 (per_page: 1
# followed by end-of-line or a non-digit); a bare substring grep would also
# fire on per_page: 10/100 - the comment walk's page size - and report the
# fixed workflow as misrouting.
if grep -q "per_page: 1\($\|[^0-9]\)" <<< "$STEP"; then
  fail "workflow reads a real candidate window" \
    "per_page: 1 is the #25641 misrouting shape: the first open labeled issue wins and every red run lands on it; restore the candidate window (DEDUP_CANDIDATES)"
else
  pass "workflow reads a real candidate window (no per_page: 1 in the step)"
fi

if grep -q "DEDUP_CANDIDATES" <<< "$STEP"; then
  pass "workflow names its dedup candidate window (DEDUP_CANDIDATES)"
else
  fail "workflow names its dedup candidate window (DEDUP_CANDIDATES)" \
    "the candidate count is part of the dedup contract; a rewrite that loses the constant must re-state the window explicitly"
fi

# --- 2. The match is scoped to the failing test files ---------------------------

if grep -q "failedFiles" <<< "$STEP" && \
   grep -q "split('>')" <<< "$STEP"; then
  pass "workflow derives failing test files from FAILED_TESTS (failedFiles)"
else
  fail "workflow derives failing test files from FAILED_TESTS (failedFiles)" \
    "the scoped match keys on the failing file paths; without the derivation the dedup falls back to label-first and the misrouting returns"
fi

if grep -q "failedFiles.some(f => text.includes(f))" <<< "$STEP"; then
  pass "workflow body-match is a failing-file containment check"
else
  fail "workflow body-match is a failing-file containment check" \
    "the issue body must be matched on the failing file paths (the same-subject scoping), not on the label or an unscoped predicate"
fi

# --- 3. Only this step's own reports can absorb a comment -----------------------

if grep -q "isCoverageSuiteReport" <<< "$STEP" && \
   grep -q "Coverage Suite run" <<< "$STEP"; then
  pass "workflow restricts the comment target to its own reports (Coverage Suite run title)"
else
  fail "workflow restricts the comment target to its own reports (Coverage Suite run title)" \
    "a canary or human-filed issue carrying the test-failure label must never absorb a report (#24889); restore the title check"
fi

# --- 4. The comment walk covers the candidate's comments ------------------------

if grep -q "issues.listComments" <<< "$STEP" && \
   grep -q "failedFiles.some(f => (c.body || '').includes(f))" <<< "$STEP"; then
  pass "workflow matches failing files against the candidate's comments too"
else
  fail "workflow matches failing files against the candidate's comments too" \
    "every report after the first carries its failing files only in comments; a body-only match re-misroutes a second distinct failure onto a fresh issue every run"
fi

if grep -q "github.paginate(\s*$" <<< "$STEP" && \
   grep -q "github.rest.issues.listComments" <<< "$STEP" && \
   ! grep -q "await github.rest.issues.listComments({" <<< "$STEP"; then
  pass "comment walk pages to the end of the comment list (github.paginate)"
else
  fail "comment walk pages to the end of the comment list (github.paginate)" \
    "listComments returns comments oldest-first and ignores sort/direction on this endpoint, so a per_page-bounded read sees the OLDEST comments; a report issue past one page loses its newest reports from the dedup match and every subsequent run of the same failure files a fresh issue - walk to the end (github.paginate), do not bound the read"
fi

# --- 5. The no-names fallback stays scoped --------------------------------------

if grep -q "failedFiles.length === 0) return true" <<< "$STEP" && \
   grep -q "if (!isCoverageSuiteReport(issue)) return false" <<< "$STEP"; then
  pass "workflow no-names fallback returns true only after the own-report check"
else
  fail "workflow no-names fallback returns true only after the own-report check" \
    "the same-signature fallback (no failing names extracted) must still be scoped to this step's own reports, or an unnamed failure re-misroutes onto any labeled issue"
fi

# --- 6. The fresh-issue branch survives -----------------------------------------

if grep -q "issues.create" <<< "$STEP" && \
   grep -q "test failure(s) in Coverage Suite run" <<< "$STEP"; then
  pass "workflow files a fresh issue titled the usual way when nothing matches"
else
  fail "workflow files a fresh issue titled the usual way when nothing matches" \
    "the fresh-issue branch is the visibility the fix exists for; without it an unmatched red run reports nowhere"
fi

# --- 7. The runbook records the contract ----------------------------------------

if grep -q "Scoped match" "$RUNBOOK" && \
   grep -q "#25641" "$RUNBOOK"; then
  pass "runbook names the scoped-match contract with tracker #25641"
else
  fail "runbook names the scoped-match contract with tracker #25641" \
    "restore the contract description - an operator reading the runbook must know the dedup keys on failing files, not the label"
fi

if grep -q "#24889" "$RUNBOOK" && \
   grep -q "32 unrelated" "$RUNBOOK"; then
  pass "runbook records the #24889 misrouting with its report count"
else
  fail "runbook records the #24889 misrouting with its report count" \
    "the 32-report incident is the record of what the label-first read did; keep it so the class is recognizable if it returns"
fi

if grep -q "same-signature fallback" "$RUNBOOK"; then
  pass "runbook records the no-names same-signature fallback"
else
  fail "runbook records the no-names same-signature fallback" \
    "the empty-FAILED_TESTS behavior is part of the dedup contract and must stay documented"
fi

if grep -q "Repairing a Misrouted Report" "$RUNBOOK"; then
  pass "runbook documents the manual repair for a misrouted report"
else
  fail "runbook documents the manual repair for a misrouted report" \
    "an operator who finds a misrouted report needs the repair steps; keep the section"
fi

# --- 8. INVERSION: workflow state and runbook claim must move together ----------

if grep -q "isCoverageSuiteReport" <<< "$STEP" && grep -q "failedFiles" <<< "$STEP"; then
  if grep -q "Fixed (2026-12-10)" "$RUNBOOK"; then
    pass "runbook's fixed claim matches the scoped-match workflow"
  else
    fail "runbook's fixed claim matches the scoped-match workflow" \
      "the workflow carries the scoped match but the runbook no longer records the fix; restore the fixed-status claim (issue #25641)"
  fi
else
  if grep -q "misroutes onto the first open" "$RUNBOOK"; then
    pass "runbook describes the label-first misrouting to match the unscoped workflow"
  else
    fail "runbook describes the label-first misrouting to match the unscoped workflow" \
      "the workflow lost its scoped match but the runbook still claims the fix - flip the status back so a quiet misroute is not read as correct routing (issue #25641)"
  fi
fi

# --- 9. The runbooks README index row -------------------------------------------

if grep -q "coverage-suite-failure-routing.md" "$RB_INDEX" && \
   grep -q "#25641" "$RB_INDEX"; then
  pass "runbooks README index row carries the runbook with the #25641 tracker"
else
  fail "runbooks README index row carries the runbook with the #25641 tracker" \
    "the index is the on-call discovery surface; a runbook missing from it is a runbook nobody finds"
fi

summary
