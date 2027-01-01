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
#   8. docs/SLO.md's SLO 6 row (issue #26081): through 2026-10-15..
#      2026-12-18, 65 consecutive daily failures left no trace in the
#      SLO document - it named exactly two canary SLOs (3, 4), both
#      healthy, while the only red canary of the class had no row. The
#      row must exist, carry the honest known-red state (streak start,
#      last success), the owner-parked no-retry rule from tracker
#      #24337, and the classifier dependency with its nil-impact-today
#      reason.
#   9. The Alerting Guidance names the roundtrip canary alongside the
#      other two, with the per-day append behavior and the liveness
#      watch-table coverage (a stopped roundtrip pages the patrol, not
#      a green SLO).
#  10. INVERSION: the three canaries the SLO rows name must exist as
#      scheduled workflows, and the workflow's failure-issue step must
#      stay in step with the guidance's automated-issue claim.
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
UPGRADE_WF="${REPO_ROOT}/.github/workflows/upgrade-smoke.yml"
AUTH_WF="${REPO_ROOT}/.github/workflows/auth-login-smoke.yml"
LIVENESS="${REPO_ROOT}/scripts/scheduled_workflow_liveness.sh"

for f in "$RUNBOOK" "$RB_INDEX" "$WORKFLOW" "$SLO" "$UPGRADE_WF" \
         "$AUTH_WF" "$LIVENESS"; do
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

# --- 1b. The tracking-issue label list matches what the workflow applies ----------
#
# The runbook opened with "labelled console-app-roundtrip-failure /
# priority/critical / ai-needs-human" from April 2026, but the owner
# removed ai-needs-human from every automated failure issue on
# 2026-04-25 (9ed489583, "Remove ai-needs-human label from automated
# failure issues"); the workflow's create/update steps carry only the
# two-label set. A triager routing by the runbook's label list would
# expect a label the live tracker does not carry (the open #24337's
# set is help wanted / triage/accepted / ai-fix-requested /
# priority/critical / console-app-roundtrip-failure / hold /
# approved-direction / stage/005-excluded - no ai-needs-human).
if grep -q 'ai-needs-human`\. That issue is' "$RUNBOOK" 2>/dev/null; then
  fail "runbook's tracking-issue label list matches the workflow's" \
    "docs/runbooks/bot-roundtrip-failures.md still names ai-needs-human as a label the roundtrip failure issue carries - the workflow stopped applying it on 2026-04-25 (9ed489583); keep the label list at the two-label set the workflow actually applies, with the removal recorded"
else
  pass "runbook's tracking-issue label list matches the workflow's"
fi
if grep -Fq 'console-app-roundtrip-failure` / `priority/critical`.' "$RUNBOOK" \
  && grep -q 'until 2026-04-25 (`9ed489583`)' "$RUNBOOK"; then
  pass "runbook names the two-label set and records the ai-needs-human removal"
else
  fail "runbook names the two-label set and records the ai-needs-human removal" \
    "the entry-point paragraph must name the two labels the workflow applies (console-app-roundtrip-failure / priority/critical) and carry the removal note (ai-needs-human dropped 2026-04-25, 9ed489583) so the next label-list question is answered by the record instead of re-derived"
fi
if grep -q "labels: \['console-app-roundtrip-failure', 'priority/critical'\]" "$WORKFLOW"; then
  pass "workflow still applies exactly the two-label set the runbook names"
else
  fail "workflow still applies exactly the two-label set the runbook names" \
    ".github/workflows/console-app-roundtrip.yml's create step must keep its labels array at the two-label set (or the runbook and this pin move together in the same change); a silent third-label add or drop re-opens the mismatch this arm closed"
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

# --- 8. The SLO 6 row exists with its honest state (issue #26081) ------------------

if grep -q "### SLO 6 — Console App Attribution Roundtrip" "$SLO"; then
  pass "SLO 6 row exists for the roundtrip canary"
else
  fail "SLO 6 row exists for the roundtrip canary" \
    "docs/SLO.md named only SLO 3/SLO 4 canaries while the third scheduled canary sat red for 65 days with no row (issue #26081) - restore the row or renumber deliberately, never silently drop it"
fi

if grep -q -- "--workflow=console-app-roundtrip.yml" "$SLO" && \
   grep -q "Proportion of scheduled \`console-app-roundtrip.yml\`" "$SLO" && \
   grep -q "100% of scheduled runs pass" "$SLO"; then
  pass "SLO 6 states the canary SLI shape, its measurement and the 100% objective"
else
  fail "SLO 6 states the canary SLI shape, its measurement and the 100% objective" \
    "the row must keep the SLO 3/4 shape (proportion of scheduled runs that pass, a measurement command naming the workflow, objective 100%) - a canary with a partial objective is a canary nobody has to act on"
fi

for fact in "2026-10-15" "2026-10-14T06:22:39Z" "known-red"; do
  if grep -q "$fact" "$SLO"; then
    pass "SLO 6 row pins the current-state fact: ${fact}"
  else
    fail "SLO 6 row pins the current-state fact: ${fact}" \
      "the fact '${fact}' bounds the recorded red state (streak start, last success, the wording that says the row is red) - restore it or update it to the new state in the same change; a stale 'known-red' claim is as wrong as a missing row"
  fi
done

# The streak count is a dated record the row hangs truth on (the same
# rot class SLO 7's record-currency arms in promote-failure-streak.test.sh
# close: #26610, #26512, #26650 all filed a record one failure behind the
# run history). Through 2026-12-30 the row read 77 consecutive daily
# failures; the Dec-31 run (52914133093) and the Jan-1 run (53099142702,
# both attribution mismatches with their daily appends visible on #24337)
# made it 79. These arms refuse the superseded count
# so the row cannot present a stale streak as current, and pin the
# current one so the next failure fails here in the same way (the
# movement the failure demands re-dates the record, not the arm).
if grep -q '77 consecutive daily failures through 2026-12-30' "$SLO" 2>/dev/null; then
  fail "SLO 6 streak count moved to the 2027-01-01 run" \
    "docs/SLO.md's SLO 6 current state still carries the superseded 77-through-2026-12-30 count - the Dec-31 scheduled run (52914133093) and the Jan-1 scheduled run (53099142702) both failed the same attribution check (the daily appends are on #24337), making it 79 consecutive; move the record in the same change"
else
  pass "SLO 6 streak count moved to the 2027-01-01 run"
fi
if grep -q '79 consecutive daily failures through 2027-01-01' "$SLO" \
  && grep -q '53099142702' "$SLO"; then
  pass "SLO 6 streak count names the current count, end date and newest run"
else
  fail "SLO 6 streak count names the current count, end date and newest run" \
    "the SLO 6 current state must name the current streak (79 consecutive daily failures through 2027-01-01, newest run 53099142702) so the next advance is comparable against a recorded one instead of re-derived from scratch"
fi

if grep -q "kubestellar-console-bot\[bot\]" "$SLO"; then
  pass "SLO 6 row names the attribution contract the canary verifies"
else
  fail "SLO 6 row names the attribution contract the canary verifies" \
    "the row must say what 'pass' means (issue.user.login = kubestellar-console-bot[bot]) - otherwise the SLI reads as workflow plumbing rather than the rewards-classifier contract it is"
fi

if grep -q "#24337" "$SLO" && \
   grep -q "must not be retried" "$SLO"; then
  pass "SLO 6 row pins the parked tracker and the no-retry rule"
else
  fail "SLO 6 row pins the parked tracker and the no-retry rule" \
    "tracker #24337 is hold-labeled with owner decisions from 2026-10-20 onward; the SLO doc must carry the no-retry rule so a responder landing on the row does not 'helpfully' retry the secrets fix from CI"
fi

if grep -q "KUBESTELLAR_CONSOLE_APP_\*" "$SLO" && \
   grep -q "hivecommons-hive" "$SLO"; then
  pass "SLO 6 row names the parked cause (secrets point at the wrong App)"
else
  fail "SLO 6 row names the parked cause (secrets point at the wrong App)" \
    "the row's known-red statement must name its cause - 'red for 65 days' without the secrets diagnosis sends every reader to re-derive it"
fi

if grep -q "CONSOLE_APP_ATTRIBUTION_CUTOFF" "$SLO" && \
   grep -q "isConsoleAppSubmitted" "$SLO"; then
  pass "SLO 6 row names the classifier dependency and its cutoff gate"
else
  fail "SLO 6 row names the classifier dependency and its cutoff gate" \
    "the row must say WHY the canary matters (isConsoleAppSubmitted tiering) and why the red state costs nothing today (cutoff unset) - that pair is what keeps the row from being read as a live points incident"
fi

if grep -q "bot-roundtrip-failures.md" "$SLO"; then
  pass "SLO 6 row links its runbook"
else
  fail "SLO 6 row links its runbook" \
    "the row must link docs/runbooks/bot-roundtrip-failures.md - the runbook holds the full triage; an SLO reader who cannot reach it from the SLO doc never gets there (the #26081 finding)"
fi

# --- 9. Alerting Guidance names the third canary -----------------------------------

if grep -q "console-app-roundtrip.yml" "$SLO" && \
   grep -q "#25253" "$SLO" && \
   grep -q "Still failing" "$SLO"; then
  pass "Alerting Guidance names the roundtrip canary with its append behavior"
else
  fail "Alerting Guidance names the roundtrip canary with its append behavior" \
    "the guidance's canary list must carry console-app-roundtrip.yml with the #25253 per-day append - naming only the healthy two repeats the original hole the SLO 6 row exists to close"
fi

if grep -q "scheduled_workflow_liveness.sh" "$SLO" && \
   grep -q "console-app-roundtrip.yml:Console App Roundtrip:" "$LIVENESS"; then
  pass "guidance names the liveness-patrol coverage and the watch table carries the workflow"
else
  fail "guidance names the liveness-patrol coverage and the watch table carries the workflow" \
    "the guidance must keep the liveness-patrol sentence AND scripts/scheduled_workflow_liveness.sh must keep the roundtrip watch entry - if the two ever disagree, a stopped roundtrip either pages nobody or pages about a workflow nobody documented"
fi

# --- 10. INVERSION: SLO rows and canary workflows move together ---------------------

if grep -q "Create issue on failure" "$WORKFLOW"; then
  if grep -q "console-app-roundtrip-failure" "$SLO"; then
    pass "guidance's automated-issue claim matches the workflow's failure step"
  else
    fail "guidance's automated-issue claim matches the workflow's failure step" \
      "the workflow keeps its 'Create issue on failure' step but docs/SLO.md no longer names the console-app-roundtrip-failure tracking shape - restore the guidance entry or re-describe the new shape (issue #26081)"
  fi
else
  if grep -q "SLO 6 — Console App Attribution Roundtrip" "$SLO" && \
     ! grep -q "console-app-roundtrip-failure" "$SLO"; then
    pass "SLO 6 row makes no automated-issue claim without the workflow step"
  else
    fail "SLO 6 row makes no automated-issue claim without the workflow step" \
      "the workflow lost its 'Create issue on failure' step but docs/SLO.md still credits automated issue-creation - a red canary would now be silent while the SLO doc says it cannot be"
  fi
fi

for pair in "upgrade-smoke.yml:$UPGRADE_WF:SLO 3" \
            "auth-login-smoke.yml:$AUTH_WF:SLO 4"; do
  wf_file="${pair%%:*}"
  rest="${pair#*:}"
  wf_path="${rest%%:*}"
  slo_row="${rest##*:}"
  if grep -q "^on:" "$wf_path" && grep -q "schedule:" "$wf_path" && \
     grep -q -- "--workflow=${wf_file}" "$SLO"; then
    pass "${slo_row}'s canary workflow exists, stays scheduled and stays measured"
  else
    fail "${slo_row}'s canary workflow exists, stays scheduled and stays measured" \
      "${wf_file} is missing or no longer scheduled while docs/SLO.md still carries its row - delete or re-shape the row in the same change; an SLO for a workflow that no longer runs is a false coverage claim"
  fi
done

summary
