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
#  11. The runbook records the owner's 2026-12-10 replay close of the
#      patrol's first filed tracker (#25673): the filing facts, the
#      close, the superseded endgame, and the later slots'
#      green-and-silent expected shape.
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

# --- 11. The owner's replay close of the first filed tracker is recorded ----------

# The owner shut the patrol's first-ever filed tracker (2026-12-10
# 14:34:50Z, not_planned) on a detector-replay ruling four minutes
# BEFORE the "Resolved as predicted" record merged (14:38:39Z), so the
# record's endgame half (the Dec-11 all-clear comment and the
# maintainer's close on that evidence) was superseded on arrival. The
# runbook must record the close, what it does to the recorded endgame,
# and the Dec-11 slot's now-expected green-and-silent shape, or the
# first clean window reads as a defect and a future filing reads as
# replay. Issue #25673.

if grep -q "### The owner's replay close of the first filed tracker (2026-12-10)" "$RUNBOOK"; then
  pass "the replay-close record subsection exists"
else
  fail "the replay-close record subsection exists" \
    "the owner shut the first filed tracker at 14:34:50Z Dec 10 on a detector-replay ruling; without the subsection the Resolved-as-predicted paragraph reads as an open prediction that was superseded before it landed (issue #25673)"
fi

if grep -q "created 2026-12-10T08:28:34Z" "$RUNBOOK" && \
   grep -q '"run_count":"219","action":"issue"' "$RUNBOOK"; then
  pass "the filing facts (run id, created-at, the patrol summary line) are recorded"
else
  fail "the filing facts (run id, created-at, the patrol summary line) are recorded" \
    "the 2026-12-10 patrol run (48504943860, created 08:28:34Z, burst/219/issue) filed the first tracker; re-verify against the Actions API before rewording (issue #25673)"
fi

if grep -q "created 2026-12-09T06:54:35Z" "$RUNBOOK" && \
   tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "06:54:35Z through 15:14:28Z" && \
   tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "Hold Issue Guard 147, Tier Classifier 22"; then
  pass "the filing's window bounds and workflow split are recorded"
else
  fail "the filing's window bounds and workflow split are recorded" \
    "the 219-run window (Dec-9 06:54:35Z through 15:14:28Z, Hold Issue Guard 147 of 7 workflows on 15 branches) is the filing's evidence; re-verify against the tracker's run table before rewording (issue #25673)"
fi

if tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "shut it at 2026-12-10T14:34:50Z" && \
   grep -q "state_reason: not_planned" "$RUNBOOK" && \
   grep -q "detector replay" "$RUNBOOK"; then
  pass "the owner's close (timestamp, state reason, replay ruling) is recorded"
else
  fail "the owner's close (timestamp, state reason, replay ruling) is recorded" \
    "the owner's 14:34:50Z not_planned close with the 14:34:41Z detector-replay evidence comment is the disposition of the only tracker this patrol has filed; re-verify against the tracker timeline before rewording (issue #25673)"
fi

if tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "Actions policy id 28092 allows" && \
   tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "console-marketplace 14:34:52Z, console-kb 14:34:56Z, docs 14:34:57Z"; then
  pass "the org-wide replay-close scope (five repos, 14:34:50-57Z) is recorded"
else
  fail "the org-wide replay-close scope (five repos, 14:34:50-57Z) is recorded" \
    "the same ruling closed five repos' fresh trackers within seven seconds (policy ids 28092-28097); re-verify against each sibling's tracker timeline before rewording (issue #25673)"
fi

if grep -q "superseded four minutes" "$RUNBOOK" || \
   grep -qF "That endgame was superseded" "$RUNBOOK"; then
  pass "the Resolved-as-predicted paragraph carries its resolution pointer"
else
  fail "the Resolved-as-predicted paragraph carries its resolution pointer" \
    "without the pointer the paragraph's endgame prediction (Dec-11 all-clear comment, maintainer close) reads as open when the owner's 14:34:50Z close already superseded it (issue #25673)"
fi

if grep -q "no repository-side issue should re-file" "$RUNBOOK"; then
  pass "the owner-side tracking of the detector gap is recorded with its do-not-re-file rule"
else
  fail "the owner-side tracking of the detector gap is recorded with its do-not-re-file rule" \
    "the close comment tracks the detector gap separately owner-side; without the rule a future lane re-files a gap the owner already owns (issue #25673)"
fi

if grep -q '"status":"pass","run_count":"0","action":"none"' "$RUNBOOK" && \
   grep -q "green and silent" "$RUNBOOK" && \
   grep -q "PATROL_ACTION=none" "$RUNBOOK"; then
  pass "the Dec-11 slot's now-expected green-and-silent shape is recorded"
else
  fail "the Dec-11 slot's now-expected green-and-silent shape is recorded" \
    "with no open tracker left, the first clean window records PATROL_ACTION=none by design; without the record that silent pass reads as a defect (issue #25673)"
fi

if grep -q "a genuine recurrence: the" "$RUNBOOK" && \
   grep -q "cutoff filter now guarantees" "$RUNBOOK"; then
  pass "the post-cutoff filing discriminator is recorded"
else
  fail "the post-cutoff filing discriminator is recorded" \
    "a fresh filing after the replay close means a NEW in-class run (the cutoff filter drops pre-policy history, so the filing's window holds post-policy runs) - without the discriminator a future filing is mis-ruled as replay (issue #25673)"
fi

if tr '\n' ' ' < "$SLO" | tr -s ' ' | grep -q "the owner then shut that tracker the same day on a detector-replay ruling"; then
  pass "the SLO gap entry records the settled state, not the superseded endgame"
else
  fail "the SLO gap entry records the settled state, not the superseded endgame" \
    "the SLO entry still names a Dec-11 all-clear on a tracker the owner shut at 14:34:50Z Dec 10 - flip the tail to the settled green-and-silent shape (issue #25673)"
fi

if grep -q "the 2026-12-10 owner replay close of the patrol's first filed tracker" "$RB_INDEX"; then
  pass "the runbooks README index row carries the replay-close record"
else
  fail "the runbooks README index row carries the replay-close record" \
    "the index row still ends on the 2026-12-09 fix without the 2026-12-10 close; a triager reaching the runbook through the index misses the disposition (issue #25673)"
fi

# --- 12. The stuck-queued class section is pinned (issue #25720) --------------

# The run-that-never-startes class is this runbook's shadow class: a
# run created and stuck in `queued` with zero jobs produces no
# conclusion, no in_progress state and no events, so every detector
# this runbook names is blind to it. The section recording it (the
# landed stuck-queued-count mode, the by-hand backstop, the maintainer
# cancel loop) must stay; while no workflow invokes the mode, the
# manual-only caveat must stay too (the both-direction pin the
# scheduled-workflow-liveness suite established for its own wiring).

stuck_invokees=""
for wf in "$WF_DIR"/*.yml; do
  if grep -q "stuck-queued-count" "$wf" 2>/dev/null; then
    stuck_invokees="${stuck_invokees} $(basename "$wf")"
  fi
done

if grep -q "A run that never starts (stuck \`queued\`)" "$RUNBOOK" && \
   grep -q "stuck-queued-count" "$RUNBOOK"; then
  pass "runbook carries the stuck-queued class section and names the mode"
else
  fail "runbook carries the stuck-queued class section and names the mode" \
    "the run-that-never-starts class (issue #25720: 35 queued runs with zero jobs) is invisible to every detector the runbook names; the section recording the landed stuck-queued-count mode and the by-hand backstop must stay (issue #25720)"
fi

if grep -q "REPOSITORY=kubestellar/console node scripts/startup-failure-patrol.mjs stuck-queued-count" "$RUNBOOK"; then
  pass "the by-hand backstop command stays runnable verbatim from any checkout"
else
  fail "the by-hand backstop command stays runnable verbatim from any checkout" \
    "without the verbatim command the manual backstop is prose, not a step a responder can paste (issue #25720)"
fi

if [ -n "$stuck_invokees" ]; then
  if tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "No workflow invokes the mode yet"; then
    fail "a workflow now invokes the stuck-queued mode but the runbook still says none does" \
      "invokees:${stuck_invokees} - flip the manual-only caveat to the wired state in the same change that wired the mode (issue #25720)"
  else
    pass "a workflow invokes the stuck-queued mode and the runbook no longer claims manual-only"
  fi
else
  if grep -q "No workflow invokes the mode yet" "$RUNBOOK"; then
    pass "while the canary step is unlanded, the runbook carries the manual-only caveat"
  else
    fail "while the canary step is unlanded, the runbook carries the manual-only caveat" \
      "no workflow invokes stuck-queued-count today; dropping the caveat without the wiring would let the class read as covered when only the by-hand form exists (issue #25720)"
  fi
fi

# --- 13. The record's status/action pair coherence is named (issue #25779) ----

if grep -q "How to read the pair, not just the word" "$RUNBOOK" && \
   grep -q "a .stuck. window requires a filing or sweeping action" "$RUNBOOK" && \
   grep -q "with an unknown status is refused" "$RUNBOOK" && \
   grep -q "The burst pair carries the same rule" "$RUNBOOK" && \
   grep -q "requires a filing .PATROL_ACTION." "$RUNBOOK"; then
  pass "runbook names the pair-coherence rule and both arms' shapes"
else
  fail "runbook names the pair-coherence rule and both arms' shapes" \
    "the patrol-summary mode rejects incoherent status/action pairs (issue #25779: stuck+none, clean+filing, query_error+any-write, count-without-status, burst+none, pass+issue); a responder reading the record needs the pair rule in the runbook, or an exit-1 pair reads as a patrol defect instead of a broken binding"
fi

if grep -q "The status/action pairs are validated" "$SLO" && grep -q "pairs are trustworthy" "$SLO"; then
  pass "SLO names the pair validation as part of the record's trust contract"
else
  fail "SLO names the pair validation as part of the record's trust contract" \
    "the SLO reading guide says the PATROL_SUMMARY record is the measurement for this class; without the pair-validation clause a reader cannot know a green record's pairs are checked, not just its words (issue #25779)"
fi

# --- 14. The sweep's 409 semantics is pinned (issue #25804) -------------------

# The first armed sweep (2026-12-13 run 49086980681) answered 409 on all
# 35 zombies and left all 35 queued: a 409 on a run the server still
# lists queued is terminal residue the endpoint cannot move, not a
# convergent re-run of somebody's earlier cancel. The runbook must
# record that reading and the refused_count leg that carries it, in
# BOTH directions: the falsified "409/404 answer counts as done"
# sentence must stay out (reverting the semantics would make the next
# sweep print cancelled_count=35 over a queue that never cleared
# again), and the correction plus the manual-fallback warning must
# stay in (a responder reading only the runbook needs to know the
# one-pass cancel loop cannot clear refused residue).

if grep -q "a 409/404 answer counts as done" "$RUNBOOK"; then
  fail "the runbook no longer reads a 409 as already-done" \
    "the first armed sweep (2026-12-13 run 49086980681, issue #25804) proved a 409 lands on runs nobody cancelled: no other identity could have (agent tokens get 403), and all 35 stayed queued with unchanged updated_at; the runbook sentence re-introducing that reading would send a responder to re-run the manual cancel loop over residue that cannot move"
else
  pass "the runbook no longer reads a 409 as already-done"
fi

if grep -q "A \*\*409 is not \"already cancelled\"\*\*" "$RUNBOOK" && \
   grep -q "terminal residue" "$RUNBOOK" && \
   grep -q 'refused_count=<N>' "$RUNBOOK" && \
   grep -q "cannot clear" "$RUNBOOK" && \
   grep -q "refused residue either" "$RUNBOOK"; then
  pass "runbook records the 409-refusal reading, the refused_count leg and the manual-fallback limit"
else
  fail "runbook records the 409-refusal reading, the refused_count leg and the manual-fallback limit" \
    "without the corrected 409 semantics (terminal residue, refused_count, the manual cancel loop returning the same 409), a responder facing the daily stuck tracker re-files the contradictory body or re-runs a cancel pass that cannot clear (issue #25804)"
fi

if grep -q "which 409-refused residue can never" "$RUNBOOK"; then
  pass "runbook scopes cancel_clean to an accepted cancel the re-measure confirmed"
else
  fail "runbook scopes cancel_clean to an accepted cancel the re-measure confirmed" \
    "the record's cancel_clean word means the sweep CLEARED the window; refused residue exits the re-measure non-zero and can never produce it - a reader without that scope can read a refused-only sweep as a resolved window (issue #25804)"
fi

# --- 15. The re-measure classifies residue by the sweep's own convergent
# semantics (issue #25756) -----------------------------------------------

# The cancel POST is asynchronous on GitHub's side: a zero-jobs run can
# answer 409 already-cancelled on every sweep yet still read
# status=queued (the terminal-but-immutable state run 49086980681
# measured on all 35 zombies). The runbook must record that the
# post-sweep re-measure is the stuck-queued-residue-count mode and what
# it classifies as resolved residue, or a reader debugging a tracker
# that says "cancelled N of them and N remain queued" concludes the
# sweep failed when it succeeded.

if tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "The re-measure classifies residue by the sweep's own convergent" && \
   tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "stuck-queued-residue-count" && \
   tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "zero jobs.*plus a 409/404 answer on the cancel endpoint.*is resolved" && \
   tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "a dead re-measure can never read as a resolved window"; then
  pass "runbook names the residue re-measure mode and its resolved-residue classification"
else
  fail "runbook names the residue re-measure mode and its resolved-residue classification" \
    "the post-sweep re-measure is the stuck-queued-residue-count mode (issue #25756, run 49086980681's live defect); without the runbook paragraph a reader debugging the tracker's 'cancelled 35 of them and 35 remain queued' body concludes the sweep failed when every cancel was accepted (409), and the residue semantics - zero jobs plus 409/404 is resolved, jobs or a live cancel path is remaining - are nowhere stated"
fi

# --- 16. The sweep's zero-jobs guard is named (issue #25788) ------------------

# The age window the stuck modes read cannot see jobs, so the sweep
# guards each cancel with the class's own signature (zero jobs). The
# runbook's self-heal paragraph must record the guard and its manual
# corollary, or a responder following the by-hand fallback cancels a
# legitimately long-queued run with jobs (a runner-capacity wait) and
# the runbook keeps teaching the sweep it documents as unguarded.

if tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "The sweep applies the class signature before each cancel" && \
   tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "a queued run.*with jobs.*is a runner-capacity wait" && \
   tr '\n' ' ' < "$RUNBOOK" | tr -s ' ' | grep -q "an unmeasured run is never cancelled"; then
  pass "runbook names the sweep's zero-jobs guard and the with-jobs runner-capacity distinction"
else
  fail "runbook names the sweep's zero-jobs guard and the with-jobs runner-capacity distinction" \
    "the stuck-queued-cancel sweep guards each cancel POST with the jobs query (issue #25788, PR #25790); without the runbook paragraph a responder following the manual fallback cancels a legitimately queued run with jobs - a capacity wait, not this class - and the manual corollary (confirm total_count 0 before cancelling by hand) is nowhere stated"
fi

# --- 17. The event-caller class section is pinned (issue #26039) --------------

# The seven event-triggered reusable-caller workflows sit outside every
# startup-failure detector (the watch-list arm is dead on arrival for
# startup_failure sources, list-runs is pull_request_target-only, the
# liveness table is schedule-only, the stuck window is for runs that
# never concluded). The section recording the class, its two
# multi-day instances and the by-hand backstop must stay; while no
# workflow invokes the mode, the manual-only caveat must stay too.
# The #26123 widening moved the heading from five-file to seven-file
# (greetings and ai-fix joined the class; the boundary keys on the
# event, not the whole trigger set), so this grep pins the new
# heading verbatim.

if grep -q "Event-triggered reusable callers (the seven-file class)" "$RUNBOOK" && \
   grep -q "event-caller-failure-count" "$RUNBOOK" && \
   grep -q "EVENT_CALLER_WATCH_TABLE" "$RUNBOOK"; then
  pass "runbook carries the event-caller class section and names the mode and watch table"
else
  fail "runbook carries the event-caller class section and names the mode and watch table" \
    "the seven-file event-triggered reusable-caller class (issue #26039, widened by #26123: label-helper 1.83 days dark in June, feedback + label-helper 3.25 days in July, four Greetings issues-event runs uncounted in the June-30..July-3 window) is invisible to every detector the runbook names; the section recording the landed event-caller-failure-count mode and the by-hand backstop must stay"
fi

if grep -q "REPOSITORY=kubestellar/console node scripts/startup-failure-patrol.mjs event-caller-failure-count" "$RUNBOOK"; then
  pass "the event-caller by-hand backstop command stays runnable verbatim from any checkout"
else
  fail "the event-caller by-hand backstop command stays runnable verbatim from any checkout" \
    "without the verbatim command the manual backstop is prose, not a step a responder can paste (issue #26039)"
fi

event_caller_invokees=""
for wf in "$WF_DIR"/*.yml; do
  if grep -q "event-caller-failure-count" "$wf" 2>/dev/null; then
    event_caller_invokees="${event_caller_invokees} $(basename "$wf")"
  fi
done

if [ -n "$event_caller_invokees" ]; then
  if grep -q "No workflow invokes the event-caller mode yet" "$RUNBOOK"; then
    fail "a workflow now invokes the event-caller mode but the runbook still says none does" \
      "invokees:${event_caller_invokees} - flip the manual-only caveat to the wired state in the same change that wired the mode (issue #26039)"
  else
    pass "a workflow invokes the event-caller mode and the runbook no longer claims manual-only"
  fi
else
  if grep -q "No workflow invokes the event-caller mode yet" "$RUNBOOK"; then
    pass "while the event-caller step is unlanded, the runbook carries the manual-only caveat"
  else
    fail "while the event-caller step is unlanded, the runbook carries the manual-only caveat" \
      "no workflow invokes event-caller-failure-count today; dropping the caveat without the wiring would let the class read as covered when only the by-hand form exists (issue #26039)"
  fi
fi

# 17b. In the wired state the runbook names the wiring's own facts:
# the step that carries it, the stable tracker title it dedupes
# against, and the record legs the summary emits. A responder
# following a filed tracker needs all three to connect the alarm to
# its detector and to the outcome record (the same runbook-teaches-
# the-wiring contract arms 4-8 hold the burst and stuck arms to).
if [ -n "$event_caller_invokees" ]; then
  if grep -q "Check for event-caller startup failures" "$RUNBOOK" && \
     grep -q "Workflow failure: event-triggered workflow failing at startup" "$RUNBOOK" && \
     grep -q "event_caller_status" "$RUNBOOK"; then
    pass "the wired-state runbook names the event-caller step, its stable tracker title and the record legs"
  else
    fail "the wired-state runbook names the event-caller step, its stable tracker title and the record legs" \
      "the event-caller mode is wired (${event_caller_invokees}) but the runbook section no longer names the step that carries it, the stable title its tracker dedupes against, or the event_caller_* record legs the patrol-summary emits - a responder following a filed tracker cannot connect the alarm to its detector (issue #26039)"
  fi
fi

# --- 18. The watch table is pinned to the seven workflow files, both
# directions (issue #26039, widened by #26123) ------------------------------

# The mode's coverage is exactly its watch table, so the table and
# the workflows directory cannot be allowed to drift apart in EITHER
# direction: a deleted workflow file leaves a stale entry (the mode
# counts a name nothing can produce), and a workflow file that joins
# the class (an event trigger plus a kubestellar/infra reusable call
# and no other job body) without a table entry is un-enumerated
# (invisible to the mode exactly as it was before the mode existed).
# The both-directions pin the scheduled-workflow-liveness suite
# established for its own table, applied to this one.
# The #26123 widening moved the exclusion from "carries a
# pull_request_target trigger" to "pull_request_target is its sole
# event trigger" (the prt-only rule): a dual-trigger workflow's
# issues-event runs are dropped by the burst projection's
# server-side event filter, so carrying prt does NOT remove a
# workflow from this class.

LIB_PATROL="${REPO_ROOT}/scripts/lib/startup-failure-patrol.mjs"

if [ ! -f "$LIB_PATROL" ]; then
  echo "pr-target-startup-failure-runbook-drift: missing file under test: $LIB_PATROL" >&2
  exit 1
fi

# (a) every table entry's file exists and carries the infra reusable
# call plus an event trigger (no schedule:) - the shape that defines
# the class
table_entries_ok=true
while IFS= read -r entry; do
  file="$(printf '%s' "$entry" | sed -n "s/^.*file: '\([^']*\)'.*$/\1/p")"
  name="$(printf '%s' "$entry" | sed -n "s/^.*name: '\([^']*\)'.*$/\1/p")"
  if [ -z "$file" ] || [ -z "$name" ]; then
    fail "every EVENT_CALLER_WATCH_TABLE entry carries file and name" \
      "entry ${entry:-<unparsed>} is missing its file or name field; the projection keys on names and the drift pin keys on files (issue #26039)"
    table_entries_ok=false
    continue
  fi
  wf_path="${WF_DIR}/${file}"
  if [ ! -f "$wf_path" ]; then
    fail "watch-table entry ${file} names a workflow file that no longer exists" \
      "a deleted workflow file leaves a stale entry: the mode's projection counts a name nothing in this repository can produce - remove the entry in the same change that deletes the file (issue #26039)"
    table_entries_ok=false
    continue
  fi
  if ! grep -q "uses: kubestellar/infra/" "$wf_path"; then
    fail "watch-table entry ${file} no longer delegates to a kubestellar/infra reusable" \
      "the class is defined by the infra reusable call; a workflow that stopped delegating left the class and its table entry is stale (issue #26039)"
    table_entries_ok=false
    continue
  fi
  if grep -qE '^ *- +cron:' "$wf_path" || grep -q "^on:" "$wf_path" && ! grep -qE "issues:|issue_comment:|pull_request:" "$wf_path"; then
    fail "watch-table entry ${file} no longer carries an issue/pull_request event trigger" \
      "the class is event-triggered; a scheduled or dispatch-only workflow left the class and its table entry is stale (issue #26039)"
    table_entries_ok=false
    continue
  fi
  # the entry's name must match the workflow file's own name: field,
  # because the projection counts API names - a renamed workflow
  # silently drops out of the count (the stale-entry shape, one edit
  # earlier)
  wf_name="$(sed -n 's/^name: *//p' "$wf_path" | head -1)"
  if [ "$wf_name" != "$name" ]; then
    fail "watch-table entry ${file} carries name '${name}' but the workflow file's name: is '${wf_name}'" \
      "the mode's --jq projection counts API names; a workflow rename that does not update the table silently drops the workflow out of the count (issue #26039)"
    table_entries_ok=false
    continue
  fi
done < <(sed -n '/^export const EVENT_CALLER_WATCH_TABLE = \[/,/^\]/p' "$LIB_PATROL" | grep '{ file:')

if [ "$table_entries_ok" = true ]; then
  pass "every watch-table entry names an existing event-triggered infra-caller workflow file, name matching"
fi

# (b) the reverse direction: every workflow file that carries the
# class shape (an event trigger and a kubestellar/infra reusable as
# its only job body, no schedule) is enumerated in the table - an
# eighth caller landing un-enumerated is invisible to the mode.
# The #26123 rule: the exclusion keys on the EVENT, not the whole
# trigger set - a workflow is excluded only when pull_request_target
# is its SOLE event trigger (the burst projection's server-side
# event filter covers prt runs only, so a dual-trigger workflow's
# issues/issue_comment/pull_request runs are still uncounted). The
# trigger greps read the on: block only (from ^on: to the next
# top-level key), because a permissions: block's `issues: write`
# line is indented like a trigger key and would otherwise
# over-match (the drift-test bug #26123's widening exposed: the old
# file-wide grep matched copilot-automation's permissions mapping
# and flagged it un-enumerated).
#
# on_block: the file's `on:` block, from ^on: to the next top-level
# key (permissions:, jobs:, env:, concurrency: - the first line
# matching ^[a-z_]+: after the on: line).
on_block() {
  sed -n "/^on:/,/^[a-z_]*:/p" "$1" | sed '$d'
}

# The on: block's direct (two-space-indented) keys.
on_keys() {
  on_block "$1" | grep -E "^  [a-z_]+:" | tr -d ' :'
}

# Whether the workflow carries one of the three class triggers
# (issues, issue_comment, pull_request - an on:-block key).
has_class_trigger() {
  on_keys "$1" | grep -Eq '^(issues|issue_comment|pull_request)$'
}

# Whether the workflow's ONLY event triggers are pull_request_target
# (workflow_dispatch, workflow_call and schedule produce no
# event-driven runs, so they cannot leave a gap either way and are
# ignored here). A prt-only workflow's runs are fully inside the
# burst projection; a workflow carrying prt BESIDE a class trigger
# is NOT covered (the burst projection drops its class-event runs).
prt_only_events() {
  on_keys "$1" | grep -q '^pull_request_target$' || return 1
  ! on_keys "$1" | grep -Eq '^(issues|issue_comment|pull_request)$'
}

unenumerated=""
for wf in "$WF_DIR"/*.yml; do
  base="$(basename "$wf")"
  # only files whose ENTIRE job body is the infra reusable call: the
  # uses: line at job level and no run:/script: steps of their own.
  # copilot-automation (pull_request_target plus dispatch, no class
  # event) is excluded by the prt-only rule; stale/scorecard carry
  # schedule: and sit in the liveness table's class instead.
  if grep -q "uses: kubestellar/infra/" "$wf" && \
     has_class_trigger "$wf" && \
     ! prt_only_events "$wf" && \
     ! grep -qE "^ *- +cron:" "$wf" && \
     ! grep -qE "^ *run: |^ *uses: actions/" "$wf"; then
    if ! grep -q "file: '${base}'" "$LIB_PATROL"; then
      unenumerated="${unenumerated} ${base}"
    fi
  fi
done

if [ -z "$unenumerated" ]; then
  pass "every event-triggered infra-caller workflow file is enumerated in the watch table"
else
  fail "every event-triggered infra-caller workflow file is enumerated in the watch table" \
    "unenumerated:${unenumerated} - a workflow that joins the class without a table entry is invisible to the mode exactly as it was before the mode existed; add it to EVENT_CALLER_WATCH_TABLE in the same change that lands it (issue #26039)"
fi

# (c) the table is exactly seven entries today - the count is pinned
# so an entry added or removed by a drive-by edit surfaces in review
entry_count="$(sed -n '/^export const EVENT_CALLER_WATCH_TABLE = \[/,/^\]/p' "$LIB_PATROL" | grep -c '{ file:')"
if [ "$entry_count" -eq 7 ]; then
  pass "the watch table carries exactly seven entries (the seven-file class)"
else
  fail "the watch table carries exactly seven entries (the seven-file class)" \
    "found ${entry_count} entries; the class is the seven event-triggered reusable callers named in issues #26039/#26123 - an edit that adds or removes an entry must update this count and name its reason (both-direction pins above hold the membership itself)"
fi

# (d) the two dual-trigger members are held in the table, both
# directions (issue #26123): greetings.yml and ai-fix.yml carry
# pull_request_target beside their class triggers, so a re-application
# of the old file-scoped exclusion (drop any workflow carrying prt)
# would silently remove them again. Each is pinned present in the
# table AND carrying a class trigger in its on: block.
for dual in greetings.yml ai-fix.yml; do
  if ! grep -q "file: '${dual}'" "$LIB_PATROL"; then
    fail "the dual-trigger member ${dual} is pinned in the watch table" \
      "${dual} fires on a class event (its issues-event startup_failure runs are dropped by the burst projection's server-side event filter) and delegates to kubestellar/infra; the #26123 widening added it and the prt-only exclusion rule keeps it - removing it re-opens the four-layer blindness for its class-event runs"
  else
    pass "the dual-trigger member ${dual} is pinned in the watch table"
  fi
  if ! has_class_trigger "${WF_DIR}/${dual}"; then
    fail "the dual-trigger member ${dual} still carries a class event trigger" \
      "a workflow that stops firing on issues/issue_comment/pull_request leaves the class (the burst projection or nothing covers it); remove its table entry in the same change (issue #26123)"
  fi
done

summary
