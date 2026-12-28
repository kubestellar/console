#!/bin/bash
# scripts/__tests__/coverage-weekly-review-trend-drift.test.sh
#
# Drift tests pinning .github/workflows/coverage-weekly-review.yml's
# weekly-review step to docs/runbooks/coverage-weekly-review-trend.md
# (issue #26620) in BOTH directions while the four defects stand, and to
# the fixed state once they are repaired.
#
# Why: the weekly review is the only week-over-week read of the hourly
# Coverage Suite, and its 2026-12-28 filing (#26619, 11%) counted nine
# failures that were all fixed - three deterministic classes, zero flaky
# tests, green from each fix merge onward - as an open bug asking for
# flaky-test hardening. Worse, the step's label-wide dedup had already
# suppressed the two worst weeks in its history: the Nov 23 and Nov 30
# 2026 reviews both measured 4/8 failed (50%) and logged `Skipped
# duplicate` against the open Nov-16 tracker (#25037), filing nothing
# (run-log evidence in the issue). The same invisibility-by-dedup class
# #25641 fixed for the hourly routing: dedup keys on the failure's
# identity, never on "an issue carrying the label exists".
#
# These tests verify:
#   1. The runbook exists and names the #26620 tracker.
#   2. The runbook's Current Status names the four defects, and the
#      workflow still carries each defective construct the prose pins
#      (the calendar-day window floor `split('T')[0]`, the label-wide
#      dedup `find`, the dead `titlePrefix`). DOC-TRUTH: while the
#      workflow is unrepaired, the gap prose must stay.
#   3. INVERSION (workflow fixed, docs stale): if the workflow drops a
#      defective construct (any one of the three), the runbook's
#      "open defects" status MUST flip - the suite reddens a fixed
#      workflow whose runbook still claims four open defects, and passes
#      only when the runbook records the fixed state ("All four defects
#      fixed"). The #26620 fix landed both halves in one change.
#   4. INVERSION (docs flipped, workflow stale): if the runbook's status
#      stops claiming the defects open while the workflow still carries
#      the constructs, that is a false healthy claim - reddens.
#   5. The workflow still counts only `conclusion === 'failure'` runs
#      with no resolved/open attribution (defect 1's construct: no read
#      of the per-run trackers, no later-green check) while the runbook
#      says so.
#   6. The runbook names this suite as its drift guard.
#   7. The runbooks README index and docs/README.md index carry rows for
#      the runbook.
#   8. The TEST-COVERAGE-ARCHITECTURE CI-workflows row for the weekly
#      review names the open defects and links the runbook, and flips
#      with the status (a fixed workflow whose row still says "four
#      reporting defects open" reddens).
#
# Usage:
#   bash scripts/__tests__/coverage-weekly-review-trend-drift.test.sh
#
# Requirements: bash 4+, grep. No network, no test framework - same
# minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as coverage-suite-failure-routing-drift.test.sh)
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
WORKFLOW="${REPO_ROOT}/.github/workflows/coverage-weekly-review.yml"
RUNBOOK="${REPO_ROOT}/docs/runbooks/coverage-weekly-review-trend.md"
RB_INDEX="${REPO_ROOT}/docs/runbooks/README.md"
DOCS_INDEX="${REPO_ROOT}/docs/README.md"
ARCH_DOC="${REPO_ROOT}/docs/TEST-COVERAGE-ARCHITECTURE.md"

for f in "$WORKFLOW" "$RUNBOOK" "$RB_INDEX" "$DOCS_INDEX" "$ARCH_DOC"; do
  if [ ! -f "$f" ]; then
    echo "coverage-weekly-review-trend-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# The step body only: the github-script block of the analyze step, so
# assertions cannot match a different part of the workflow.
STEP="$(awk '/Analyze past week.s coverage runs/{f=1} f && /^  [a-z]/ && !/Analyze/ {f=0} f' "$WORKFLOW")"

# The runbook's Current Status section (between its heading and the next
# ## heading).
STATUS="$(awk '/^## Current Status/{f=1;next} /^## /{f=0} f' "$RUNBOOK")"

# --- 1. The runbook exists and names the tracker ------------------------------

if grep -q "#26620" "$RUNBOOK"; then
  pass "runbook names the #26620 tracker"
else
  fail "runbook names the #26620 tracker" \
    "the runbook is the finding's doc half; without the tracker pointer a reader cannot find the spec or the evidence"
fi

# --- 2. Doc-truth: the gap prose matches the standing defects -----------------

# 2a. Calendar-day window floor: the workflow floors `since` to the date
# part; the runbook says so.
if grep -q "split('T')\[0\]" <<< "$STEP"; then
  if grep -q "floors to calendar days" <<< "$STATUS"; then
    pass "calendar-day window floor: workflow carries it, runbook records it"
  else
    fail "calendar-day window floor recorded" \
      "the workflow still floors created: to the date part (split('T')[0]) but the runbook's Current Status no longer says the window floors to calendar days"
  fi
else
  # 3. INVERSION: the workflow was fixed; the status must not still claim it.
  if grep -q "floors to calendar days" <<< "$STATUS"; then
    fail "calendar-day window floor flipped with the fix" \
      "the workflow no longer carries split('T')[0] (the #26620 window fix landed) but the runbook still claims the defect open - rewrite Current Status in the same change as the workflow fix"
  else
    pass "calendar-day window floor: fixed in workflow, runbook flipped"
  fi
fi

# 2b. Label-wide dedup: the workflow's find matches any [Coverage] title.
if grep -q "title.includes('\[Coverage\]')" <<< "$STEP"; then
  if grep -q "label-wide, not week-scoped" <<< "$STATUS"; then
    pass "label-wide dedup: workflow carries it, runbook records it"
  else
    fail "label-wide dedup recorded" \
      "the workflow still dedups on any open [Coverage] title but the runbook's Current Status no longer says the dedup is label-wide"
  fi
else
  if grep -q "label-wide, not week-scoped" <<< "$STATUS"; then
    fail "label-wide dedup flipped with the fix" \
      "the workflow no longer dedups on the bare [Coverage] substring (the #26620 dedup fix landed) but the runbook still claims the defect open - rewrite Current Status in the same change"
  else
    pass "label-wide dedup: fixed in workflow, runbook flipped"
  fi
fi

# 2c. Dead titlePrefix line: computed and never used.
if grep -q "const titlePrefix" <<< "$STEP" && ! grep -q "titlePrefix\." <<< "$STEP"; then
  if grep -q "titlePrefix" <<< "$STATUS"; then
    pass "dead titlePrefix: workflow carries it, runbook records it"
  else
    fail "dead titlePrefix recorded" \
      "the workflow still computes titlePrefix without using it but the runbook's Current Status no longer names it"
  fi
else
  if grep -q "never used" <<< "$STATUS"; then
    fail "dead titlePrefix flipped with the fix" \
      "the workflow no longer carries the unused titlePrefix (or now uses it) but the runbook still claims it dead - rewrite Current Status in the same change"
  else
    pass "dead titlePrefix: fixed in workflow, runbook flipped"
  fi
fi

# --- 5. Defect 1's construct: failure counting with no attribution -------------

# The workflow counts conclusion === 'failure' with no resolved/open read:
# no per-run-tracker lookup and no later-green check in the step.
if grep -q "conclusion === 'failure'" <<< "$STEP" && \
   ! grep -qE "still open|resolved" <<< "$STEP"; then
  if grep -q "resolved failure counts exactly like an open one" <<< "$STATUS"; then
    pass "resolved-counts-like-open: workflow carries it, runbook records it"
  else
    fail "resolved-counts-like-open recorded" \
      "the step still buckets every failure together with no resolved/open attribution but the runbook's Current Status no longer says so"
  fi
else
  if grep -q "resolved failure counts exactly like an open one" <<< "$STATUS"; then
    fail "resolved-counts-like-open flipped with the fix" \
      "the step now attributes failures (the #26620 attribution fix landed) but the runbook still claims the defect open - rewrite Current Status in the same change"
  else
    pass "resolved-counts-like-open: fixed in workflow, runbook flipped"
  fi
fi

# --- 4. The status section must exist and claim a coherent state ---------------

# The runbook's Current Status names exactly one of the two states the
# workflow can be in: the gap state (four defects open) or the fixed
# state (all four fixed). A status that says neither is drift, and the
# inversion arms below already redden a fixed-workflow/gap-prose or
# gap-workflow/fixed-prose mismatch, so this arm only pins that the
# status names one of them at all.
if grep -q "Four known defects, all open" <<< "$STATUS"; then
  pass "runbook status names the open-defects state"
elif grep -q "All four defects fixed" <<< "$STATUS"; then
  pass "runbook status names the fixed state"
else
  fail "runbook status names a coherent state" \
    "Current Status must either name the four open defects (while the workflow is unrepaired) or record the fix with the phrase the fixed-state arms match; a status that says neither is drift"
fi

# --- 6. The runbook names this suite -------------------------------------------

if grep -q "coverage-weekly-review-trend-drift.test.sh" "$RUNBOOK"; then
  pass "runbook names this suite as its drift guard"
else
  fail "runbook names this suite as its drift guard" \
    "a reader of the runbook must be able to find the suite that pins it"
fi

# --- 7. Index rows --------------------------------------------------------------

if grep -q "coverage-weekly-review-trend.md" "$RB_INDEX"; then
  pass "runbooks README index carries the runbook row"
else
  fail "runbooks README index carries the runbook row" \
    "the index is the runbook's only discoverability surface during on-call triage"
fi

if grep -q "coverage-weekly-review-trend.md" "$DOCS_INDEX"; then
  pass "docs/README.md index carries the runbook row"
else
  fail "docs/README.md index carries the runbook row" \
    "docs/README.md's runbooks table is the docs-tree index; the docs-index drift suite requires the row too"
fi

# --- 8. The architecture row flips with the status ------------------------------

ARCH_ROW="$(grep "coverage-weekly-review.yml" "$ARCH_DOC" | head -1)"

if grep -q "four reporting defects open" <<< "$ARCH_ROW"; then
  if grep -q "Four known defects, all open" <<< "$STATUS"; then
    pass "TEST-COVERAGE-ARCHITECTURE row claims the defects open, matching the runbook"
  else
    fail "TEST-COVERAGE-ARCHITECTURE row matches the runbook status" \
      "the architecture row still says four reporting defects open while the runbook's Current Status no longer claims them open - the two doc surfaces must move together"
  fi
else
  if grep -q "Four known defects, all open" <<< "$STATUS"; then
    fail "TEST-COVERAGE-ARCHITECTURE row flipped with the fix" \
      "the runbook still claims the four defects open but the architecture row no longer says so - the two doc surfaces must move together"
  else
    pass "TEST-COVERAGE-ARCHITECTURE row and runbook both record the fixed state"
  fi
fi

summary
