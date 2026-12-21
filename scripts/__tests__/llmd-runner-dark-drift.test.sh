#!/bin/bash
# scripts/__tests__/llmd-runner-dark-drift.test.sh
#
# Drift tests pinning the "Escalate fully-dark streak" and "Clear
# runner-dark label on recovery" steps of
# .github/workflows/nightly-llmd-guides.yml to the behavior issue #26294
# found broken on the live tracker (#25744).
#
# Why: the escalation step's own comment broke the streak count it
# re-computes every run. The step counted the tracker's trailing 7
# comments as dark when each body matched "No guides ran" or
# "0/${TOTAL} passed"; the escalation comment it posts at DARK=7 matches
# neither pattern, so from the next run on it sat inside the trailing-7
# window and the newest-first walk stopped one comment short of 7
# forever - the step fired once on 2026-12-18 16:36Z at DARK=7 and then
# read DARK=6 on Dec 19, Dec 20 and Dec 21 while the tracker's fully-dark
# run stretched from 7 to 9+ consecutive reports. The second gap: the
# escalation arm adds the runner-dark label but nothing in the workflow
# ever removed it (no remove-label anywhere in the file), so once the
# runner recovered the tracker would keep reading as an outage - the
# #26088 failure mode (a signal that hides the real state) in the other
# direction.
#
# These tests verify:
#   1. The streak walk only counts nightly-report comments: the loop
#      fetches the comment body once, requires the first line to match
#      the report header, and skips (continue) non-report comments
#      instead of ending the streak (break).
#   2. The dark-signature grep runs against the stored body variable,
#      not a second API fetch.
#   3. A fetched body that fails the API call breaks the walk rather
#      than counting an empty body as dark or light.
#   4. The recovery step exists, runs whenever the run was NOT fully
#      dark (passed or failed nonzero), and removes the runner-dark
#      label.
#   5. INVERSION: the escalation arm must keep posting its own
#      comment (the one the walk must now skip) and keep the
#      runner-dark add-label - the recovery step would be dead code
#      without the arm that adds the label.
#
# Usage:
#   bash scripts/__tests__/llmd-runner-dark-drift.test.sh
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
# Locate the file under test
# ============================================================================

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORKFLOW="${REPO_ROOT}/.github/workflows/nightly-llmd-guides.yml"

if [ ! -f "$WORKFLOW" ]; then
  echo "llmd-runner-dark-drift: missing file under test: $WORKFLOW" >&2
  exit 1
fi

# ============================================================================
# Extract the two step blocks
# ============================================================================

# The escalation step block: from its - name line to the next - name line.
ESCALATE_RUN="$(awk '/- name: Escalate fully-dark streak/{flag=1} flag && /- name: Report workflow status/{exit} flag{print}' "$WORKFLOW")"

# The recovery step block: from its - name line to the next - name line.
RECOVERY_STEP="$(awk '/- name: Clear runner-dark label on recovery/{flag=1} flag && /- name: Escalate fully-dark streak/{exit} flag{print}' "$WORKFLOW")"

# ============================================================================
# Tests
# ============================================================================

# --- 1. The streak walk only counts nightly-report comments ---------------------

if printf '%s\n' "$ESCALATE_RUN" | grep -q 'BODY="\$(gh api' && \
   printf '%s\n' "$ESCALATE_RUN" | grep -q 'head -1' && \
   printf '%s\n' "$ESCALATE_RUN" | grep -q '\^## \.\*Nightly llm-d Guide E2E'; then
  pass "streak walk fetches the body once and requires the report header on the first line"
else
  fail "streak walk fetches the body once and requires the report header on the first line" \
    "without the first-line report-header check, the step's own escalation comment (or a human reply) inside the trailing-7 window ends the walk early and the streak freezes (#26294)"
fi

if printf '%s\n' "$ESCALATE_RUN" | grep -A1 "Nightly llm-d Guide E2E'; then" | grep -q 'continue'; then
  pass "non-report comments are skipped (continue), not streak-ending (break)"
else
  fail "non-report comments are skipped (continue), not streak-ending (break)" \
    "the header check must fall through to continue - a break after the header check would reproduce the frozen streak with extra steps"
fi

if [ "$(printf '%s\n' "$ESCALATE_RUN" | grep -c 'gh api "repos/')" -le 2 ]; then
  pass "the walk fetches each comment body at most once per iteration"
else
  fail "the walk fetches each comment body at most once per iteration" \
    "the body must be stored in a variable and reused by both greps - a double fetch per comment doubles the API calls for no value"
fi

# --- 2. The dark-signature grep reads the stored body ----------------------------

if printf '%s\n' "$ESCALATE_RUN" | grep -q "printf '%s\\\\n' \"\$BODY\"" && \
   ! printf '%s\n' "$ESCALATE_RUN" | grep -q "No guides ran.*gh api"; then
  pass "the dark-signature grep runs against the stored body variable"
else
  fail "the dark-signature grep runs against the stored body variable" \
    "grep 'No guides ran' must read \$BODY, not a second gh api fetch of the same comment"
fi

# --- 3. A failed body fetch breaks the walk, not the count -----------------------

if printf '%s\n' "$ESCALATE_RUN" | grep -q '2>/dev/null)" || break'; then
  pass "a failed body fetch breaks the walk instead of counting an empty body"
else
  fail "a failed body fetch breaks the walk instead of counting an empty body" \
    "an API hiccup must not count as a dark (or light) report - break out of the walk and keep the count conservative"
fi

# --- 4. The recovery step removes the label when guides run again -----------------

if [ -n "$RECOVERY_STEP" ]; then
  pass "the recovery step (Clear runner-dark label on recovery) exists"
else
  fail "the recovery step (Clear runner-dark label on recovery) exists" \
    "nothing else in the workflow removes runner-dark - without this step the label outlives the outage it signalled (#26294)"
fi

if printf '%s\n' "$RECOVERY_STEP" | grep -q -- "--remove-label runner-dark"; then
  pass "the recovery step removes the runner-dark label"
else
  fail "the recovery step removes the runner-dark label" \
    "the step is named for removing the label; restore the gh issue edit --remove-label call"
fi

if printf '%s\n' "$RECOVERY_STEP" | grep -q "passed != '0' || steps.summary.outputs.failed != '0'"; then
  pass "the recovery step runs whenever the run was not fully dark"
else
  fail "the recovery step runs whenever the run was not fully dark" \
    "the condition must fire on passed != 0 OR failed != 0 - a run with any executed guide (pass or fail) proves the runner is back; restricting it further leaves stale-label windows"
fi

if printf '%s\n' "$RECOVERY_STEP" | grep -q "continue-on-error: true"; then
  pass "the recovery step is best-effort (continue-on-error)"
else
  fail "the recovery step is best-effort (continue-on-error)" \
    "a label API hiccup must not fail the report job - the same contract the escalation arm carries"
fi

# --- 5. INVERSION: the escalation arm keeps adding the label ---------------------

if printf '%s\n' "$ESCALATE_RUN" | grep -q -- "--add-label runner-dark" && \
   printf '%s\n' "$ESCALATE_RUN" | grep -q 'escalation_body='; then
  pass "the escalation arm still adds runner-dark and posts its comment"
else
  fail "the escalation arm still adds runner-dark and posts its comment" \
    "the recovery step removes a label this arm must keep adding - removing the add-label or the escalation comment makes the recovery step dead code"
fi

summary
