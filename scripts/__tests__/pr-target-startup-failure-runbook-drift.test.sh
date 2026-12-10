#!/bin/bash
# scripts/__tests__/pr-target-startup-failure-runbook-drift.test.sh
#
# Drift tests pining docs/runbooks/pr-target-startup-failure.md (and its
# docs/runbooks/README.md index row + the docs/SLO.md alert-coverage-gap
# entry) to the alerting facts they describe.
#
# Why: the pull_request_target startup_failure incident class was live in
# this repository from 2026-12-02 23:27 UTC (Hold Issue Guard — the hold-label
# safety control — dark on every PR event, 1642+ runs by the 2026-12-06
# refresh, zero alert coverage) with no runbook, no index row and no SLO gap
# entry. The class also has two provably-dead proposed remedies that keep
# being re-proposed; the runbook pins the constraint so a future editor
# cannot silently reintroduce them. These tests fail if the runbook, the
# index row or the SLO entry is deleted or stops carrying the load-bearing
# claims.
#
# These tests verify:
#   1. The runbook exists and its Applies-to covers every
#      pull_request_target workflow file in .github/workflows/ (a new
#      pull_request_target workflow without runbook coverage fails).
#   2. The runbook pins the two-arm blindness of workflow-failure-issue.yml
#      (failure-gate AND missing watch-list entries).
#   3. The runbook records the workflow_run constraint: GitHub never
#      dispatches workflow_run for a startup_failure source, citing
#      console-kb#3980.
#   4. The runbook names the only viable detector (scheduled Actions-API
#      patrol) and where its spec lives.
#   5. The runbook names Hold Issue Guard as the hold-label safety control
#      and carries the dark-guard audit step in Recovery.
#   6. The runbook pins the signature (zero jobs, 404 logs, green
#      pull_request runs on the same head) and the do-not-edit-workflows
#      triage rule.
#   7. The runbook names the owner-parked root-cause tracker (#25210).
#   8. The runbooks README index has a row for this runbook.
#   9. docs/SLO.md carries the alert-coverage-gap entry with the constraint
#      and the deliberate no-SLO-row statement.
#
# Usage:
#   bash scripts/__tests__/pr-target-startup-failure-runbook-drift.test.sh
#
# Requirements: bash 4+ (grep). No network, no test framework — same minimal
# built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as console-live-promote-runbook-drift.test.sh)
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
RUNBOOK="${REPO_ROOT}/docs/runbooks/pr-target-startup-failure.md"
RB_INDEX="${REPO_ROOT}/docs/runbooks/README.md"
SLO="${REPO_ROOT}/docs/SLO.md"
ALERT_YML="${REPO_ROOT}/.github/workflows/workflow-failure-issue.yml"
WF_DIR="${REPO_ROOT}/.github/workflows"

for f in "$RUNBOOK" "$RB_INDEX" "$SLO" "$ALERT_YML"; do
  if [ ! -f "$f" ]; then
    echo "pr-target-startup-failure-runbook-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Tests
# ============================================================================

# --- 1. Runbook covers every pull_request_target workflow file --------------

covered=0
uncovered=""
for wf in "$WF_DIR"/*.yml; do
  if grep -q "pull_request_target" "$wf" 2>/dev/null; then
    covered=$((covered + 1))
    base="$(basename "$wf")"
    if ! grep -q "$base" "$RUNBOOK"; then
      uncovered="${uncovered} ${base}"
    fi
  fi
done

if [ -z "$uncovered" ]; then
  pass "runbook Applies-to covers all ${covered} pull_request_target workflow files"
else
  fail "runbook Applies-to covers all pull_request_target workflow files" \
    "these pull_request_target workflows are not named in the runbook:${uncovered} — add them to docs/runbooks/pr-target-startup-failure.md so the class coverage is complete"
fi

# --- 2. The two-arm blindness is pinned --------------------------------------

if grep -q "conclusion == 'failure'" "$ALERT_YML"; then
  if grep -q "gates on" "$RUNBOOK" && grep -q "conclusion == 'failure'" "$RUNBOOK"; then
    pass "runbook records the failure-only gate of the catch-all alert"
  else
    fail "runbook records the failure-only gate of the catch-all alert" \
      "workflow-failure-issue.yml still gates on conclusion == 'failure' but the runbook no longer says so — an editor may have 'fixed' the blindness claim; re-verify against the workflow"
  fi
fi

pt_names_missing=""
for n in "Hold Issue Guard" "Tier Classifier" "Greetings" "New Contributor PR Gate"; do
  if grep -q "\"${n}\"" "$ALERT_YML"; then
    pt_names_missing="${pt_names_missing} ${n}"
  fi
done
if [ -z "$pt_names_missing" ]; then
  if grep -q "watch list contains none" "$RUNBOOK"; then
    pass "runbook records that no pull_request_target name is on the watch list"
  else
    fail "runbook records that no pull_request_target name is on the watch list" \
      "the catch-all still watches no pull_request_target workflow but the runbook no longer records the missing-watch-list half of the blindness — restore it"
  fi
else
  if grep -q "watch list contains none" "$RUNBOOK"; then
    fail "runbook records that no pull_request_target name is on the watch list" \
      "the catch-all now watches:${pt_names_missing} — the watch-list blindness is partially fixed; update the runbook's blindness claim and this test to match"
  else
    pass "runbook does not claim a missing watch list while entries exist"
  fi
fi

# --- 3. The workflow_run constraint is pinned ---------------------------------

if grep -q "never dispatches a \`workflow_run\`-triggered run" "$RUNBOOK" && \
   grep -q "console-kb#3980" "$RUNBOOK"; then
  pass "runbook pins the workflow_run-never-fires-for-startup_failure constraint with its evidence"
else
  fail "runbook pins the workflow_run-never-fires-for-startup_failure constraint with its evidence" \
    "the runbook must keep the kubestellar/console-kb#3980 finding (GitHub never dispatches workflow_run for a startup_failure source) — without it, the dead arm gets re-proposed"
fi

# --- 4. The viable detector is named ------------------------------------------

if grep -q "scheduled Actions-API patrol" "$RUNBOOK"; then
  pass "runbook names the scheduled Actions-API patrol as the only viable detector"
else
  fail "runbook names the scheduled Actions-API patrol as the only viable detector" \
    "restore the patrol naming — it is the only detector demonstrated to work for this class"
fi

# --- 5. Hold Issue Guard is named as the safety control ------------------------

if grep -q "hold-label safety control" "$RUNBOOK" && \
   grep -q "Hold Issue Guard" "$RUNBOOK"; then
  pass "runbook names Hold Issue Guard as the hold-label safety control"
else
  fail "runbook names Hold Issue Guard as the hold-label safety control" \
    "the governance risk (hold protection dark) is the reason this class is urgent — keep the naming"
fi

if grep -q "Reopen" "$RUNBOOK" || grep -q "reopen" "$RUNBOOK"; then
  pass "runbook recovery includes the dark-guard hold-issue audit"
else
  fail "runbook recovery includes the dark-guard hold-issue audit" \
    "Recovery must keep the step that audits merged PRs for wrongly-closed hold-labeled issues after the guard was dark"
fi

# --- 6. Signature and triage rule are pinned ----------------------------------

for sig in "total_count: 0" "404" "same head SHA"; do
  if grep -q "$sig" "$RUNBOOK"; then
    pass "runbook signature includes: ${sig}"
  else
    fail "runbook signature includes: ${sig}" \
      "the signature element '${sig}' is load-bearing for recognizing the class — restore it"
  fi
done

if grep -q "Do not edit any workflow file" "$RUNBOOK"; then
  pass "runbook triage forbids editing workflow files during a burst"
else
  fail "runbook triage forbids editing workflow files during a burst" \
    "restore the do-not-edit rule — churning workflow files during a platform-side burst adds a real breakage"
fi

# --- 6b. The Current Status record carries the burst's end and final totals ------

# The incident ended 2026-12-09 by owner action; the runbook's Current
# Status must record the ended state, not the mid-incident "ongoing"
# snapshot (the original Dec-6 table sat for four days after the end
# while every sibling repo recorded its own). An operator opening this
# runbook during a NEW burst must be able to see when the last one ended
# and how big it was, and an operator opening it after THIS one must not
# read a six-day-old "ongoing incident" header.

if grep -q "Ended 2026-12-09" "$RUNBOOK" && \
   grep -qF "**Ended 2026-12-09" "$RUNBOOK"; then
  pass "Current Status records the burst's 2026-12-09 end, not an ongoing incident"
else
  fail "Current Status records the burst's 2026-12-09 end, not an ongoing incident" \
    "the burst ended 2026-12-09 ~15:30 UTC by the owner's org-wide Actions policy fix - Current Status must say ended with its date, not an undated or stale ongoing header"
fi

if grep -q "Ongoing incident" "$RUNBOOK"; then
  fail "no stale ongoing-incident header remains" \
    "the Ongoing incident header described a burst that ended 2026-12-09 - leaving it in place after the end record is exactly the undated-snapshot drift this suite exists to prevent"
else
  pass "no stale ongoing-incident header remains"
fi

if grep -q "| \*\*Total\*\* | \*\*4435\*\* | \*\*2753\*\* |" "$RUNBOOK"; then
  pass "Current Status carries the final 4435-run total and 2753 Hold Issue Guard total"
else
  fail "Current Status carries the final 4435-run total and 2753 Hold Issue Guard total" \
    "the final counts table (14/1/884/513/678/903/1074/368 = 4435, Hold Issue Guard 2753) is what sizes the outage for anyone reading the record later - restore the totals row or re-measure and update it"
fi

if grep -q "48333781976" "$RUNBOOK" && grep -q "48336613649" "$RUNBOOK"; then
  pass "the boundary run ids (last failure, first post-fix success) are pinned"
else
  fail "the boundary run ids (last failure, first post-fix success) are pinned" \
    "the outage window is bounded by run 48333781976 (last startup_failure, 15:14:28Z Dec 9) and run 48336613649 (first post-fix success, 15:27:52Z Dec 9) - unpinned boundaries break the window math"
fi

if grep -q "2026-12-02 05:03:34 UTC" "$RUNBOOK" && grep -q "(Hold Issue Guard). Human PRs" "$RUNBOOK"; then
  pass "last-success claim is pinned to its workflow and timestamp"
else
  fail "last-success claim is pinned to its workflow and timestamp" \
    "the last pre-onset success was Hold Issue Guard at 2026-12-02 05:03:34 UTC - an unpinned or shifted last-success claim breaks the outage-window math"
fi

if grep -q "did NOT self-recover" "$RUNBOOK"; then
  pass "Recovery records that this burst ended by owner fix, not self-recovery"
else
  fail "Recovery records that this burst ended by owner fix, not self-recovery" \
    "the 2026-12-02..09 burst ended only via the owner's Actions policy fix after 6.7 days - a reader of Recovery alone would keep waiting for a self-recovery that did not come"
fi

if grep -q "is itself capped" "$RUNBOOK" && grep -q "reports exactly 2500" "$RUNBOOK"; then
  pass "the measured 2500 total_count cap is recorded for future refresherers"
else
  fail "the measured 2500 total_count cap is recorded for future refresherers" \
    "anyone re-measuring this burst with a multi-day range hits the 2500 total_count cap and undercounts - the caveat must stay in the record"
fi

if grep -q "Dec-6..9 range whose per-day sum is 3023" "$RUNBOOK"; then
  pass "the 2500-cap example carries its reproducible per-day sum (3023)"
else
  fail "the 2500-cap example carries its reproducible per-day sum (3023)" \
    "the Dec-6..9 range reports the capped 2500 against a per-day sum of 3023 (678/903/1074/368) - an unreproducible example sum makes the caveat unfalsifiable"
fi

if grep -q "886 on" "$RUNBOOK" && grep -q "plus 17 on other events" "$RUNBOOK" && \
   grep -q "889 is 886" "$RUNBOOK" && grep -q "remaining 14 non" "$RUNBOOK"; then
  pass "the Dec-7 event split (886 prt + 17 other; 889 = 886 + 3; 14 outside the seven) is pinned"
else
  fail "the Dec-7 event split (886 prt + 17 other; 889 = 886 + 3; 14 outside the seven) is pinned" \
    "Dec-7 is the one mixed-event day (903 = 886 pull_request_target + 17 other; the seven named workflows' 889 = 886 + 3 of those; 14 outside the seven) - an unsplit or mis-split count makes the 903-vs-889 gap read as an error"
fi

if grep -q "expected first clean window" "$RUNBOOK" || grep -q "first clean window" "$RUNBOOK"; then
  pass "the expected first-clean-window patrol slot is recorded"
else
  fail "the expected first-clean-window patrol slot is recorded" \
    "the Dec-10 patrol slot reports a non-zero count from its 26-hour lookback (an artifact, not a recurrence) and the Dec-11 slot posts the first all-clear - without the discriminator the expected Dec-10 filing reads as a regression"
fi

# --- 7. The owner-parked tracker is named --------------------------------------

if grep -q "#25210" "$RUNBOOK"; then
  pass "runbook cites the owner-parked root-cause tracker #25210"
else
  fail "runbook cites the owner-parked root-cause tracker #25210" \
    "the root-cause investigation is owner-only and parked — keep the pointer so operators do not re-open it"
fi

# --- 8. The runbooks index row exists -------------------------------------------

if grep -q "pr-target-startup-failure.md" "$RB_INDEX"; then
  pass "runbooks README has an index row for the runbook"
else
  fail "runbooks README has an index row for the runbook" \
    "add the row to docs/runbooks/README.md — an unindexed runbook is undiscoverable during triage"
fi

# --- 10. The landed patrol is recorded (Detection + SLO) -----------------------

# The patrol landed 2026-12-08 (issue #25210): the runbook's Detection
# section must name the workflow and its script, and the SLO gap entry
# must record the landed state instead of the pending one. A revert of
# the patrol that leaves the runbook claiming detection would be the
# exact silent-regression shape this suite exists to prevent.

if grep -q "startup-failure-patrol.yml" "$RUNBOOK" && \
   grep -q "startup-failure-patrol.mjs" "$RUNBOOK"; then
  pass "runbook Detection names the landed patrol workflow and script"
else
  fail "runbook Detection names the landed patrol workflow and script" \
    "the startup-failure patrol landed (.github/workflows/startup-failure-patrol.yml, issue #25210); the runbook's Detection section must record it or a reader will keep checking manually"
fi

if [ -f "${REPO_ROOT}/.github/workflows/startup-failure-patrol.yml" ]; then
  pass "the patrol workflow file exists"
else
  fail "the patrol workflow file exists" \
    "the runbook and SLO record a landed patrol but .github/workflows/startup-failure-patrol.yml is missing - a revert removed the detector while its documentation stayed"
fi

if grep -q "startup-failure-patrol.yml" "$SLO"; then
  pass "SLO gap entry records the landed patrol"
else
  fail "SLO gap entry records the landed patrol" \
    "docs/SLO.md's alert-coverage-gap entry must name the landed startup-failure-patrol.yml, not stay on the pending-lane wording"
fi

# The watch-table line: a patrol that stops triggering entirely must
# page the liveness tracker (the never-started class the liveness
# patrol exists for). Without the line, a deleted schedule block or a
# 60-day auto-disable silences the only detector for this class.
LIVENESS="${REPO_ROOT}/scripts/scheduled_workflow_liveness.sh"
if [ -f "$LIVENESS" ]; then
  if grep -q "startup-failure-patrol.yml:Startup Failure Patrol:" "$LIVENESS"; then
    pass "liveness watch table carries the startup-failure patrol"
  else
    fail "liveness watch table carries the startup-failure patrol" \
      "scripts/scheduled_workflow_liveness.sh's WATCHED_SCHED table must carry startup-failure-patrol.yml - a patrol that stops triggering is invisible to every event-driven alert (the #25435 class)"
  fi
else
  fail "liveness watch table carries the startup-failure patrol" \
    "scripts/scheduled_workflow_liveness.sh is missing"
fi

# --- 9. The SLO gap entry exists -------------------------------------------------

if grep -q "Known alert-coverage gap" "$SLO"; then
  pass "docs/SLO.md carries the alert-coverage-gap entry"
else
  fail "docs/SLO.md carries the alert-coverage-gap entry" \
    "restore the gap entry in docs/SLO.md Alerting Guidance — without it the gap looks unrecorded"
fi

if grep -q "never dispatches \`workflow_run\` for a \`startup_failure\` source" "$SLO"; then
  pass "SLO gap entry pins the workflow_run constraint"
else
  fail "SLO gap entry pins the workflow_run constraint" \
    "the SLO entry must keep the constraint so a watch-list-only 'fix' is not mistaken for coverage"
fi

if grep -q "No SLO row is" "$SLO"; then
  pass "SLO gap entry states the deliberate no-SLO-row decision"
else
  fail "SLO gap entry states the deliberate no-SLO-row decision" \
    "restore the explicit no-SLO-row statement — a row with no detector to measure it would be a false coverage claim"
fi

summary
