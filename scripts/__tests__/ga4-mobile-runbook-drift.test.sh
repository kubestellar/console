#!/bin/bash
# scripts/__tests__/ga4-mobile-runbook-drift.test.sh
#
# Drift tests pinning docs/runbooks/ga4-regression-no-alert.md (and its two
# index rows) to the live .github/workflows/ga4-mobile-monitor.yml it tells
# an on-call to read runs of.
#
# Why: the mobile monitor's MIN_DAILY_SESSIONS floor sat at 200 from
# 2026-04-15 while the site's traffic stayed in the 42-179 sessions/day
# band, so every day in every window was skipped, the consecutive-low
# counter reset on every skipped day, and every run printed "Mobile
# traffic healthy - no action needed" about a window it never measured
# (#26882) - the alert could not fire for 8+ months and a repeat of the
# March 2026 Sidebar.tsx render-loop collapse would have been invisible.
# The fix landed the two-arm contract this suite pins: a count arm for the
# 50-199 sessions/day band, a GA4_MOBILE_SUMMARY record on every exit
# path, a [GA4-Mobile-Skipped] tracker for the fully-skipped window, and
# a min_daily_sessions dispatch input. These tests fail the PR that
# changes the workflow contract or lets the runbook drift from it, and
# the PR that reverts any guard back toward the inert state.
#
# These tests verify:
#   1. The workflow still carries the two floors as separate constants
#      (PCT_SAMPLE_FLOOR for the percentage arm's sample-size floor,
#      MIN_DAILY_SESSIONS for the any-arm floor) and the runbook still
#      names both values.
#   2. The count arm still exists: a measured day below the percentage
#      floor is judged by MIN_MOBILE_SESSIONS, not skipped (the mechanism
#      that keeps the crash class visible in the traffic band).
#   3. The GA4_MOBILE_SUMMARY record is still emitted on the success path
#      (the every-exit-path outcome record, PATROL_SUMMARY shape).
#   4. The all-skipped window still files a [GA4-Mobile-Skipped] tracker
#      instead of reading healthy (the inert-green guard: the blind state
#      must be a signal).
#   5. The skipped-day branch still resets the consecutive-low counter
#      (the flapping protection, #8136).
#   6. The min_daily_sessions dispatch input still exists (the triage
#      paragraph's premise: a dispatch can lower the floor).
#   7. The runbook still carries the inert-green section and its
#      load-bearing content: the two-arm table, the record, the tracker,
#      and the status framing that the green-run half is FIXED (not a
#      standing condition).
#   8. Both index rows (docs/runbooks/README.md, docs/README.md) still
#      describe the fixed state.
#   9. The catch-all still watches the mobile monitor's name (the red-run
#      half the runbook's Current Status calls fixed must stay fixed).
#
# Usage:
#   bash scripts/__tests__/ga4-mobile-runbook-drift.test.sh
#
# Requirements: bash 4+ (grep). No network, no test framework - same
# minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as backend-health-runbook-drift.test.sh)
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
    echo "    Failed tests:"
    echo -e "$FAILURES"
  fi
  echo "──────────────────────────────────────────"
  [ "$TESTS_FAILED" -eq 0 ]
}

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RUNBOOK="${REPO_ROOT}/docs/runbooks/ga4-regression-no-alert.md"
WORKFLOW="${REPO_ROOT}/.github/workflows/ga4-mobile-monitor.yml"
CATCH_ALL="${REPO_ROOT}/.github/workflows/workflow-failure-issue.yml"
RUNBOOKS_INDEX="${REPO_ROOT}/docs/runbooks/README.md"
DOCS_INDEX="${REPO_ROOT}/docs/README.md"

for f in "$RUNBOOK" "$WORKFLOW" "$CATCH_ALL" "$RUNBOOKS_INDEX" "$DOCS_INDEX"; do
  if [ ! -f "$f" ]; then
    echo "ga4-mobile-runbook-drift: missing file under test: $f" >&2
    exit 1
  fi
done

echo ""
echo "ga4 mobile monitor runbook drift (issue #26882)"
echo ""

# --- 1. The two floors exist as separate constants --------------------------

PCT_FLOOR_LINE="$(grep -E "^\s+PCT_SAMPLE_FLOOR: [0-9]+" "$WORKFLOW" | head -1 | tr -d ' ')"
PCT_FLOOR_VALUE="${PCT_FLOOR_LINE##*:}"
ANY_FLOOR_LINE="$(grep -E "^\s+MIN_DAILY_SESSIONS: [0-9]+" "$WORKFLOW" | head -1 | tr -d ' ')"
ANY_FLOOR_VALUE="${ANY_FLOOR_LINE##*:}"

if [ -n "$PCT_FLOOR_VALUE" ] && [ "$PCT_FLOOR_VALUE" -gt 0 ] 2>/dev/null; then
  pass "workflow sets the PCT_SAMPLE_FLOOR percentage-arm floor (${PCT_FLOOR_VALUE})"
else
  fail "workflow sets the PCT_SAMPLE_FLOOR percentage-arm floor" \
    "ga4-mobile-monitor.yml no longer carries an integer PCT_SAMPLE_FLOOR env constant - the two-arm contract (#26882) is gone; if the floors merged, the runbook's two-arm table must change in the same PR"
fi

if [ -n "$ANY_FLOOR_VALUE" ] && [ "$ANY_FLOOR_VALUE" -gt 0 ] 2>/dev/null && [ "$ANY_FLOOR_VALUE" -lt "$PCT_FLOOR_VALUE" ]; then
  pass "workflow sets the MIN_DAILY_SESSIONS any-arm floor below the percentage floor (${ANY_FLOOR_VALUE} < ${PCT_FLOOR_VALUE})"
else
  fail "workflow sets the MIN_DAILY_SESSIONS any-arm floor below the percentage floor" \
    "the any-arm floor is unset or not below PCT_SAMPLE_FLOOR - at >= PCT_SAMPLE_FLOOR the traffic band the count arm serves (50-199) is skipped again, the #26882 inert state"
fi

if grep -q "MIN_DAILY_SESSIONS: ${ANY_FLOOR_VALUE}" "$RUNBOOK"; then
  pass "runbook names the live any-arm floor value (${ANY_FLOOR_VALUE})"
else
  fail "runbook names the live any-arm floor value" \
    "the runbook's two-arm table cites MIN_DAILY_SESSIONS: ${ANY_FLOOR_VALUE:-<unset>} but the workflow's live value differs - update the runbook in the same PR that changes the floor"
fi

if grep -q "PCT_SAMPLE_FLOOR" "$RUNBOOK"; then
  pass "runbook names the percentage-arm floor constant"
else
  fail "runbook names the percentage-arm floor constant" \
    "the runbook's two-arm table lost its PCT_SAMPLE_FLOOR row - the table is the contract's readable form"
fi

# --- 2. The count arm exists -------------------------------------------------

if grep -q "minMobileSessions" "$WORKFLOW" && grep -q "MIN_MOBILE_SESSIONS: [0-9]" "$WORKFLOW"; then
  pass "workflow carries the count arm (MIN_MOBILE_SESSIONS constant + judgment)"
else
  fail "workflow carries the count arm" \
    "ga4-mobile-monitor.yml lost the absolute mobile-session judgment - the 50-199 sessions/day band reverts to skipped, the #26882 inert state; the March 2026 crash class at current traffic becomes invisible again"
fi

COUNT_ARM_SENTENCE='day.mobile < minMobileSessions'
if grep -q "day.mobile < minMobileSessions" "$WORKFLOW"; then
  pass "count arm judges a sub-floor day by absolute mobile sessions"
else
  fail "count arm judges a sub-floor day by absolute mobile sessions" \
    "the count arm's comparison changed - the runbook's 'mobile sessions < 2' row must follow in the same PR"
fi

if grep -q "MIN_MOBILE_SESSIONS (${ANY_FLOOR_VALUE}\|mobile sessions < \`MIN_MOBILE_SESSIONS\` (2)" "$RUNBOOK" || grep -q "MIN_MOBILE_SESSIONS" "$RUNBOOK"; then
  pass "runbook names the count-arm floor constant"
else
  fail "runbook names the count-arm floor constant" \
    "the runbook's two-arm table lost its count row - the contract's crash-class coverage is undocumented"
fi

# --- 3. The GA4_MOBILE_SUMMARY record ---------------------------------------

if grep -q "GA4_MOBILE_SUMMARY" "$WORKFLOW" && grep -q "all_skipped" "$WORKFLOW"; then
  pass "workflow emits the GA4_MOBILE_SUMMARY record with the all_skipped status"
else
  fail "workflow emits the GA4_MOBILE_SUMMARY record with the all_skipped status" \
    "the structured outcome record (#26882's every-exit-path contract) is gone - a silently inert window leaves nothing grep-able behind again"
fi

if grep -q "GA4_MOBILE_SUMMARY" "$RUNBOOK"; then
  pass "runbook teaches the GA4_MOBILE_SUMMARY record"
else
  fail "runbook teaches the GA4_MOBILE_SUMMARY record" \
    "the Detection section's record grep is missing - a responder has no one-command window-coverage check"
fi

# --- 4. The all-skipped tracker ----------------------------------------------

if grep -q "GA4-Mobile-Skipped" "$WORKFLOW" && grep -q "SKIPPED_TAG" "$WORKFLOW"; then
  pass "workflow files the [GA4-Mobile-Skipped] tracker on a fully skipped window"
else
  fail "workflow files the [GA4-Mobile-Skipped] tracker on a fully skipped window" \
    "the fully-skipped window's tracker is gone - the blind state reads healthy again (the exact #26882 shape)"
fi

if grep -q "GA4-Mobile-Skipped" "$RUNBOOK"; then
  pass "runbook documents the skipped-window tracker"
else
  fail "runbook documents the skipped-window tracker" \
    "the runbook's one-command check for the blind state (the tracker search) is missing"
fi

# --- 5. The skipped-day streak reset ----------------------------------------

if grep -q "consecutiveLowDays = 0" "$WORKFLOW"; then
  pass "workflow still resets the streak on a skipped day (flapping protection, #8136)"
else
  fail "workflow still resets the streak on a skipped day (flapping protection, #8136)" \
    "ga4-mobile-monitor.yml no longer resets consecutiveLowDays on a skipped day - low-volume noise days can chain into a false alert; update both surfaces together"
fi

# --- 6. The dispatch input ---------------------------------------------------

if grep -qE "^\s+min_daily_sessions:" "$WORKFLOW"; then
  pass "workflow exposes the min_daily_sessions dispatch input"
else
  fail "workflow exposes the min_daily_sessions dispatch input" \
    "the triage paragraph's premise (a dispatch can lower the floor) is gone - either restore the input or rewrite the runbook's triage section in the same PR"
fi

# --- 7. The runbook's inert-green section and status framing ------------------

if grep -q "## The inert-green window (all days skipped)" "$RUNBOOK"; then
  pass "runbook carries the inert-green section"
else
  fail "runbook carries the inert-green section" \
    "the section documenting the inert-green window and its fix is gone - a responder reading a green run as mobile coverage is the exact failure #26882 filed"
fi

if grep -q "two-arm contract" "$RUNBOOK"; then
  pass "runbook records the two-arm contract"
else
  fail "runbook records the two-arm contract" \
    "the fix's readable form (the band/arm/low-when table) is missing from the inert-green section"
fi

if grep -q "Green-run half: fixed" "$RUNBOOK"; then
  pass "runbook Current Status records the green-run half as fixed"
else
  fail "runbook Current Status records the green-run half as fixed" \
    "the status framing drifted - the section below still describes the fix, so the Current Status line must say fixed (a standing-condition framing tells a responder the contract can be ignored)"
fi

# --- 8. Both index rows describe the fixed state -----------------------------

if grep -q "two-arm\|GA4_MOBILE_SUMMARY" "$RUNBOOKS_INDEX" && grep -q "ga4-regression-no-alert" "$RUNBOOKS_INDEX"; then
  pass "docs/runbooks/README.md row names the fixed green-run half"
else
  fail "docs/runbooks/README.md row names the fixed green-run half" \
    "the runbooks index row describes the standing-condition state - a responder starting triage at the index would read the monitor as still blind"
fi

if grep -q "26882" "$DOCS_INDEX" && grep -q "ga4-regression-no-alert" "$DOCS_INDEX"; then
  pass "docs/README.md row names the fix and its tracker"
else
  fail "docs/README.md row names the fix and its tracker" \
    "the docs index row lost its green-run-half description or its #26882 link - an unindexed condition is an unread one"
fi

# --- 9. The catch-all still watches the mobile monitor -----------------------

if grep -q '"GA4 Mobile Traffic Monitor"' "$CATCH_ALL"; then
  pass "catch-all still watches GA4 Mobile Traffic Monitor (red-run half pin)"
else
  fail "catch-all still watches GA4 Mobile Traffic Monitor (red-run half pin)" \
    "workflow-failure-issue.yml dropped GA4 Mobile Traffic Monitor from its workflows: list - the red-run half the runbook calls fixed is no longer fixed; either restore the entry or rewrite the runbook's Current Status in the same change"
fi

summary
