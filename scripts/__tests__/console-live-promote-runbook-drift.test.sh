#!/bin/bash
# scripts/__tests__/console-live-promote-runbook-drift.test.sh
#
# Drift tests pining docs/runbooks/console-live-promote-no-alert.md (and its
# docs/README.md index row) to the live text of
# .github/workflows/console-live-promote.yml and
# .github/workflows/console-live-promote-failure-issue.yml.
#
# Why: PR #24963 (2026-12-04) made the live semantic gate advisory
# (continue-on-error, daily schedule, in-workflow tracking issue) and none of
# the runbook's claims about schedule, escalation semantics or rollback
# citations were updated by that PR — the runbook taught the pre-#24963
# failure model for the workflow that deploys to the public console-live
# environment until #25224 caught it by hand. These tests fail on the PR that
# changes the workflow without the runbook, instead of shipping stale
# operator guidance.
#
# These tests verify:
#   1. Runbook's schedule claim matches the workflow's cron line (daily).
#   2. Runbook's schedule claim does NOT describe the pre-#24963 12h cadence.
#   3. The live_semantic step is advisory: continue-on-error present, and the
#      runbook says so.
#   4. The workflow's advisory tracking-issue step and hidden marker exist,
#      and the runbook names that marker.
#   5. All four rollback steps exist in the workflow, each keyed to its step
#      outcome; the semantic one uses !cancelled() not failure().
#   6. The runbook cites the four rollback steps by NAME (stable), not by
#      line number (drifted twice already: #24963 shifted them all).
#   7. The alert workflow's conclusion gate (failure/cancelled/timed_out
#      only) exists, and the runbook explains that advisory semantic
#      failures (success conclusion) never reach it.
#   8. The docs/README.md index row for the runbook matches the runbook's
#      own current claims (advisory semantic gate, no stale #23336 gap).
#   9. The runbook keeps an explicit pointer to #24937, the owner decision
#      the advisory gate implements.
#  10. The failure-signature triage classifies 503s by shape (cross-route
#      burst vs route-selective vs single-cluster), not by cluster count:
#      runs 326/327 showed a route-selective 503 the old all-clusters rule
#      misclassified as capacity (#25313).
#
# Usage:
#   bash scripts/__tests__/console-live-promote-runbook-drift.test.sh
#
# Requirements: bash 4+ (grep). No network, no test framework — same minimal
# built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as kb-query-gap-tracker.test.sh)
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
RUNBOOK="${REPO_ROOT}/docs/runbooks/console-live-promote-no-alert.md"
PROMOTE_YML="${REPO_ROOT}/.github/workflows/console-live-promote.yml"
ALERT_YML="${REPO_ROOT}/.github/workflows/console-live-promote-failure-issue.yml"
DOCS_INDEX="${REPO_ROOT}/docs/README.md"
# The failure-issue classifier the alert workflow runs
# (.github/scripts/console-live-promote-failure-issue.cjs): section 14 pins
# the link between the workflow's deployer RBAC pre-flight step and the
# classifier's arm for it, so the two cannot drift apart.
CLASSIFIER_CJS="${REPO_ROOT}/.github/scripts/console-live-promote-failure-issue.cjs"
# The classifier's own unit tests: the pre-flight classification arm must
# also exist there, or the .cjs pin guards a code path nothing exercises.
CLASSIFIER_TEST_CJS="${REPO_ROOT}/.github/scripts/console-live-promote-failure-issue.test.cjs"
# Section 20e's doc-truth arms read the SLO 7 row and the changelog
# record of the #26543 fix (#26554): both claimed the helm-test.yml
# render check was live while the workflow carried no such step.
SLO_DOC="${REPO_ROOT}/docs/SLO.md"
CHANGELOG_MAIN="${REPO_ROOT}/CHANGELOG.md"
CHANGELOG_FRAGMENT="${REPO_ROOT}/changelog.d/fixed-live-promote-digest-render.md"
# The #26543 record lives in changelog.d/ only until the daily fold
# consumes it (changelog-fragment-fold.yml, #25821): the fold's designed
# steady state leaves changelog.d/ EMPTY (docs/RELEASING.md - a release
# runner normally finds it empty at tag time), so requiring the fragment
# file unconditionally fails the fold PR itself. The first fold after
# the #26560/#26563 arms landed (PR #26581, 2026-12-27) died at this
# suite's file check with 'missing file under test:
# changelog.d/fixed-live-promote-digest-render.md' while the record it
# guards sat folded into CHANGELOG.md intact; the previous day's fold
# (#26528) passed only because it ran before those arms existed. Resolve
# the record to whichever surface holds it: the fragment pre-fold, its
# folded CHANGELOG.md bullet post-fold (the marker picks that one line,
# so unrelated changelog entries cannot satisfy or trip the arm). An
# empty resolution means the record is gone from both surfaces and arm
# 20e fails on that instead of the suite dying at the file check.
CHANGELOG_RECORD_MARKER="fixed the console-live promote canary's invalid image render"
if [ -f "$CHANGELOG_FRAGMENT" ]; then
  CHANGELOG_RECORD_TEXT="$(cat "$CHANGELOG_FRAGMENT")"
elif grep -q "$CHANGELOG_RECORD_MARKER" "$CHANGELOG_MAIN"; then
  CHANGELOG_RECORD_TEXT="$(grep "$CHANGELOG_RECORD_MARKER" "$CHANGELOG_MAIN" | head -n 1)"
else
  CHANGELOG_RECORD_TEXT=""
fi

for f in "$RUNBOOK" "$PROMOTE_YML" "$ALERT_YML" "$DOCS_INDEX" "$CLASSIFIER_CJS" "$CLASSIFIER_TEST_CJS" "$SLO_DOC" "$CHANGELOG_MAIN"; do
  if [ ! -f "$f" ]; then
    echo "console-live-promote-runbook-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Tests
# ============================================================================

# --- 1. Schedule: runbook claim matches the workflow cron -------------------

cron_line="$(grep -m1 "cron:" "$PROMOTE_YML" | sed "s/.*cron:[[:space:]]*//" | tr -d ' ')"
rb_schedule="$(grep -c "runs once daily" "$RUNBOOK" || true)"

if [ "$cron_line" = "'1712***'" ]; then
  if [ "$rb_schedule" -ge 1 ]; then
    pass "runbook schedule claim (daily) matches workflow cron"
  else
    fail "runbook schedule claim (daily) matches workflow cron" \
      "workflow cron is daily ($cron_line) but the runbook never says 'runs once daily' — update docs/runbooks/console-live-promote-no-alert.md"
  fi
else
  if [ "$rb_schedule" -ge 1 ]; then
    fail "runbook schedule claim (daily) matches workflow cron" \
      "runbook claims a daily schedule but the workflow cron is now $cron_line — update both the runbook's schedule wording and this test's expected cron"
  else
    pass "runbook does not claim a daily schedule while cron is non-daily"
  fi
fi

# --- 2. The pre-#24963 12h cadence must not be presented as current ---------

if grep -q "runs every 12 hours" "$RUNBOOK"; then
  fail "runbook does not teach the retired 12h cadence as current" \
    "'runs every 12 hours' still present as a present-tense claim — say 'once daily (every 12h before #24963)' instead"
else
  pass "runbook does not teach the retired 12h cadence as current"
fi

if grep -q "next 12h cycle" "$RUNBOOK"; then
  fail "runbook does not teach the retired 12h cadence as current" \
    "'next 12h cycle' still present — the retry cycle is the next daily run"
else
  pass "runbook does not reference a 12h retry cycle"
fi

# --- 3. live_semantic step is advisory, and the runbook says so -------------

if grep -q "continue-on-error: true" "$PROMOTE_YML"; then
  if grep -q "the live semantic gate is now advisory" "$RUNBOOK"; then
    pass "live_semantic continue-on-error and runbook advisory claim agree"
  else
    fail "live_semantic continue-on-error and runbook advisory claim agree" \
      "the workflow marks the live semantic step continue-on-error but the runbook never says the gate is advisory — see PR #24963 and issue #25224"
  fi
else
  if grep -q "the live semantic gate is now advisory" "$RUNBOOK"; then
    fail "live_semantic continue-on-error and runbook advisory claim agree" \
      "the runbook says the gate is advisory but the workflow no longer has continue-on-error on the semantic step — re-check #24963's change and update the runbook"
  else
    pass "no continue-on-error in workflow and no advisory claim in runbook"
  fi
fi

# --- 4. Advisory tracking issue step + hidden marker -------------------------

if grep -q "Report advisory live semantic failure" "$PROMOTE_YML" \
  && grep -q "console-live-promote:advisory-semantic-gate" "$PROMOTE_YML"; then
  pass "workflow keeps the advisory tracking-issue step and marker"
else
  fail "workflow keeps the advisory tracking-issue step and marker" \
    "the 'Report advisory live semantic failure' step or the 'console-live-promote:advisory-semantic-gate' marker is gone from console-live-promote.yml — the runbook's advisory detection section needs a rewrite"
fi

if grep -q "console-live-promote:advisory-semantic-gate" "$RUNBOOK"; then
  pass "runbook names the advisory tracking-issue marker"
else
  fail "runbook names the advisory tracking-issue marker" \
    "the runbook's detection section must name the hidden marker so operators can find the deduplicated tracking issue"
fi

# --- 5. All four rollback steps exist and key off step outcomes --------------

rollback_steps=(
  "Roll back live on deployment or auth-boundary failure"
  "Roll back live on session-smoke failure"
  "Roll back live on semantic-test failure"
  "Roll back live on browser-matrix failure"
)

for step in "${rollback_steps[@]}"; do
  if grep -q -- "- name: ${step}" "$PROMOTE_YML"; then
    pass "workflow has rollback step: ${step}"
  else
    fail "workflow has rollback step: ${step}" \
      "the rollback step is missing or renamed in console-live-promote.yml — update this test AND the runbook's rollback citations together"
  fi
done

# The semantic rollback must not depend on failure(): continue-on-error
# suppresses it. #24963 switched the condition to the step outcome.
semantic_block="$(sed -n "/- name: Roll back live on semantic-test failure/,/run: |/p" "$PROMOTE_YML")"
if echo "$semantic_block" | grep -q "steps.live_semantic.outcome == 'failure'"; then
  pass "semantic rollback keys off steps.live_semantic.outcome"
else
  fail "semantic rollback keys off steps.live_semantic.outcome" \
    "the semantic rollback condition no longer references steps.live_semantic.outcome — the runbook's 'keyed off the step outcome' claim needs re-checking"
fi
if echo "$semantic_block" | grep -q "failure() &&"; then
  fail "semantic rollback does not use failure()" \
    "failure() is never true for a continue-on-error step, so this rollback would be dead code"
else
  pass "semantic rollback does not use failure()"
fi

# --- 6. Runbook cites rollback steps by name, not by line number -------------

if grep -qE "Line [0-9]+:" "$RUNBOOK"; then
  fail "runbook cites rollback conditions by step name, not line number" \
    "line-number citations drifted twice (#23520, #24963); cite the rollback step names, which survive step insertions"
else
  pass "runbook cites rollback conditions by step name, not line number"
fi

for step in "${rollback_steps[@]}"; do
  if grep -q -- "${step}" "$RUNBOOK"; then
    pass "runbook cites rollback step: ${step}"
  else
    fail "runbook cites rollback step: ${step}" \
      "the runbook must name this rollback step so operators can find it in the workflow file"
  fi
done

# --- 7. Alert workflow conclusion gate, and the runbook's blind-spot note -----

if grep -q 'fromJSON('\''\["failure","cancelled","timed_out"\]'\'')' "$ALERT_YML"; then
  pass "alert workflow gates on failure/cancelled/timed_out"
else
  fail "alert workflow gates on failure/cancelled/timed_out" \
    "console-live-promote-failure-issue.yml's conclusion gate changed — re-check which promote conclusions reach the alert, and the runbook's blind-spot note with it"
fi

if grep -q "never.*sees it\|does not appear in either list" "$RUNBOOK"; then
  pass "runbook documents that advisory failures bypass the alert workflow"
else
  fail "runbook documents that advisory failures bypass the alert workflow" \
    "the runbook's detection section must say an advisory semantic failure (success conclusion) is invisible to console-live-promote-failure-issue.yml"
fi

# --- 8. docs/README.md index row matches the runbook -------------------------

index_row="$(grep "console-live-promote-no-alert.md" "$DOCS_INDEX" || true)"
if [ -z "$index_row" ]; then
  fail "docs/README.md indexes the runbook" \
    "the runbooks index row for console-live-promote-no-alert.md is missing from docs/README.md"
else
  pass "docs/README.md indexes the runbook"
fi

if echo "$index_row" | grep -q "rollback does not cover"; then
  fail "index row no longer claims the fixed #23336 rollback gap" \
    "docs/README.md still says 'automatic rollback does not cover semantic-test or browser-matrix failures' — that gap was fixed by #23520; the row must match the runbook"
else
  pass "index row no longer claims the fixed #23336 rollback gap"
fi

if echo "$index_row" | grep -q "advisory"; then
  pass "index row mentions the advisory semantic gate"
else
  fail "index row mentions the advisory semantic gate" \
    "docs/README.md's row must reflect the post-#24963 advisory semantic gate, or a maintainer skimming the index gets the pre-#24963 model"
fi

# --- 9. Runbook keeps the #24937 owner-decision pointer -----------------------

if grep -q "#24937" "$RUNBOOK"; then
  pass "runbook references the #24937 owner decision"
else
  fail "runbook references the #24937 owner decision" \
    "the advisory gate exists because of the #24937 owner decision; the escalation section must keep that pointer so responders do not re-litigate it as a P2 application regression"
fi

# --- 10. Failure-signature triage text (runs 326/327 misclassification) -------
#
# Why: through 2026-12-05 the workflow's signature note said "all three CI
# clusters failing equally and simultaneously points at backend capacity/the
# limiter" - but run 327 (47519617391) failed on exactly /api/mcp/replicasets
# and /api/mcp/hpas across all three CI clusters while the clusters, nodes,
# pods and namespaces pages passed in the same minutes on the same backend. A
# limiter burst does not select exactly the two resource kinds a missing read
# grant would block. Runs 326/327 also showed rate-limit headers near-full
# (1870-1999 of 2000 remaining) with all 18 recovery probes classified
# errorType=auth. The old rule therefore misclassified a route-selective RBAC
# signature as capacity, sending triage to the wrong parked decision (#24937
# instead of #25271). The corrected model classifies by SHAPE (cross-route vs
# route-selective vs single-cluster), not by cluster count.

if grep -q "all three CI clusters failing equally and simultaneously\|all-cluster simultaneous 503 burst" "$PROMOTE_YML"; then
  fail "signature note classifies by cluster count, not shape" \
    "the workflow's signature note still equates all-clusters-failing with capacity/limiter - runs 326/327 showed a route-selective 503 (replicasets/hpas only, other pages passing in the same minutes) which that rule misclassifies; classify by shape (cross-route burst vs route-selective vs single-cluster) instead, see #25313"
else
  pass "signature note does not classify by cluster count alone"
fi

if grep -q "route-selective" "$PROMOTE_YML" \
  && grep -q "cross-route 503 burst" "$PROMOTE_YML"; then
  pass "signature note names the route-selective and cross-route shapes"
else
  fail "signature note names the route-selective and cross-route shapes" \
    "the tracking-issue body must tell the triager both shapes: a cross-route 503 burst points at capacity/the limiter (#24937), a route-selective 503 (all clusters, same few resource kinds, other pages passing) points at the live backend per-cluster credential path (#25271) - see #25313"
fi

if grep -q "#25271" "$PROMOTE_YML"; then
  pass "signature note points route-selective failures at #25271"
else
  fail "signature note points route-selective failures at #25271" \
    "route-selective 503 triage needs the #25271 parked owner check (backend per-cluster credential path), otherwise responders re-open the capacity decision (#24937) that already ruled this shape out - see #25313"
fi

# Both blocks (job summary and tracking-issue body) must carry the corrected
# model; the tracking issue is the durable artifact the workflow refreshes.
sig_blocks="$(grep -c "route-selective" "$PROMOTE_YML")"
if [ "$sig_blocks" -ge 2 ]; then
  pass "both the job summary and the tracking-issue body carry the corrected signature"
else
  fail "both the job summary and the tracking-issue body carry the corrected signature" \
    "only ${sig_blocks} of the two advisory blocks (job summary + tracking-issue body) name the route-selective shape - a future edit to one block alone reintroduces the split-brain triage model, see #25313"
fi

if grep -q "route-selective" "$RUNBOOK"; then
  pass "runbook triage names the route-selective shape"
else
  fail "runbook triage names the route-selective shape" \
    "docs/runbooks/console-live-promote-no-alert.md must teach the same three-shape model the workflow's tracking issue teaches, or responders following the runbook misclassify route-selective 503s as capacity - see #25313"
fi


# --- 11. Evidence-artifact pointer and stale-tracker fix (run 328, #25367) ----
#
# Why: through 2026-12-06 the runbook told triagers to "distinguish [503s] using
# response bodies, traces and server logs" but never said WHERE the bodies live.
# They are already captured per attempt in the run's evidence artifact
# (console-live-promote-evidence.zip -> web/test-results/reports/live-routes.json,
# kind live-api-transient-recovery, endpoints[].attempts[].bodyExcerpt), and on
# runs 326/327/328 every body was auth-classified ("Authentication to cluster
# failed"), which is the strongest discriminator against the capacity hypothesis.
# Separately, the route-selective bullet and the escalation section both cited
# only runs 326 and 327 after run 328 (47649200853) confirmed the identical
# signature a third consecutive time, and item 3 of the follow-up list still
# said "keep #24736 open" though #24736 closed on 2026-11-03 - the runbook was
# teaching a dead tracker as the escalation target.

if grep -q "live-api-transient-recovery" "$RUNBOOK" && grep -q "bodyExcerpt" "$RUNBOOK"; then
  pass "runbook points at the recovery-probe body evidence"
else
  fail "runbook points at the recovery-probe body evidence" \
    "docs/runbooks/console-live-promote-no-alert.md must tell triagers WHERE the 503 response bodies live (the evidence artifact's live-routes.json, kind live-api-transient-recovery, endpoints[].attempts[].bodyExcerpt) - the 'distinguish using response bodies' advice had no pointer to the captured bodies, see #25367"
fi

if grep -q "47649200853" "$RUNBOOK"; then
  pass "runbook records run 328 in the route-selective evidence"
else
  fail "runbook records run 328 in the route-selective evidence" \
    "run 328 (47649200853, 2026-12-06) confirmed the identical route-selective signature a third consecutive time; the runbook still cites only runs 326/327 - the evidence line is one run stale, see #25367"
fi

if grep -q "post-rollback pod" "$RUNBOOK"; then
  pass "runbook warns the captured live pod is the post-rollback pod"
else
  fail "runbook warns the captured live pod is the post-rollback pod" \
    "the diagnostics capture step runs after the rollback step, so live-pod-logs.log is the REPLACEMENT pod's log, not the pod that served the failing requests (verified on run 328: captured pod starts 6s after the rollback began) - a triager reading the pod logs for the 503 cause finds nothing and may conclude wrongly, see #25367"
fi

if grep -qi "keep #24736 open" "$RUNBOOK"; then
  fail "runbook no longer teaches the closed #24736 as an open tracker" \
    "#24736 closed on 2026-11-03; the follow-up list must point at the live trackers (#25271 and the advisory tracking issue) instead"
else
  pass "runbook no longer teaches the closed #24736 as an open tracker"
fi


# --- 12. Groundtruth RBAC pre-flight step and pre-rollback log capture ---------
#
# Why: runs 326/327/328 showed the same route-selective 503 (replicasets/hpas
# denied, deployments passing) and every triage of it ended at the parked owner
# check on #25271 because the workflow itself could not distinguish "the
# identity lacks the grant" from "the backend cannot use it". The pre-flight
# step answers that from inside the workflow: it probes `kubectl auth can-i
# list` for the /deployments-page resource kinds with the SAME kubeconfig the
# live backend mounts (kc-live-kubeconfig, written from KUBECONFIG_B64 in
# 'Prepare live secrets'), so the SelfSubjectAccessReview runs as the serving
# identity. Its verdict must also reach the tracking issue, or the next triager
# re-derives the capacity-vs-RBAC question by hand. And the serving pod's logs
# must be captured BEFORE the semantic rollback replaces the pod, or the
# post-rollback caveat (item 11) keeps being the only guidance.

if grep -q -- "- name: Pre-flight groundtruth RBAC check on CI clusters" "$PROMOTE_YML"; then
  pass "workflow has the groundtruth RBAC pre-flight step"
else
  fail "workflow has the groundtruth RBAC pre-flight step" \
    "the step that settles capacity-vs-RBAC with the backend's own kubeconfig is missing from console-live-promote.yml - without it every route-selective 503 re-parks on the owner check (#25271), see #25367"
fi

# The pre-flight must run with the groundtruth kubeconfig (the identity the
# live backend serves as), not the deploy kubeconfig, and never fail the run.
preflight_block="$(sed -n "/- name: Pre-flight groundtruth RBAC check on CI clusters/,/- name: Roll back live on semantic-test failure/p" "$PROMOTE_YML")"
if echo "$preflight_block" | grep -q "groundtruth-kubeconfig.outputs.path" \
  && echo "$preflight_block" | grep -q "continue-on-error: true"; then
  pass "pre-flight uses the groundtruth kubeconfig and never fails the run"
else
  fail "pre-flight uses the groundtruth kubeconfig and never fails the run" \
    "the pre-flight must set KUBECONFIG from steps.groundtruth-kubeconfig.outputs.path (the identity the live backend mounts as kc-live-kubeconfig - probing with the deploy kubeconfig answers a different identity's question) and stay continue-on-error, see #25367"
fi

# The pre-flight must probe the five /deployments-page kinds; apps/deployments
# is the passing control that makes a split verdict meaningful.
if echo "$preflight_block" | grep -q "apps/deployments" \
  && echo "$preflight_block" | grep -q "apps/replicasets" \
  && echo "$preflight_block" | grep -q "apps/statefulsets" \
  && echo "$preflight_block" | grep -q "apps/daemonsets" \
  && echo "$preflight_block" | grep -q "autoscaling/horizontalpodautoscalers"; then
  pass "pre-flight probes all five /deployments-page resource kinds"
else
  fail "pre-flight probes all five /deployments-page resource kinds" \
    "the probe set must include apps/{deployments,replicasets,statefulsets,daemonsets} and autoscaling/horizontalpodautoscalers - deployments is the passing control whose split against replicasets/hpas IS the RBAC signature, see #25367"
fi

# The verdict must be quoted in the tracking issue the workflow refreshes.
if echo "$preflight_block" | grep -q "GROUNDTRUTH_RBAC_PREFLIGHT"; then
  pass "pre-flight exports the GROUNDTRUTH_RBAC_PREFLIGHT verdict"
else
  fail "pre-flight exports the GROUNDTRUTH_RBAC_PREFLIGHT verdict" \
    "the pre-flight's one-line verdict (rbac-gaps/clean/skipped) must reach GITHUB_ENV so the advisory tracking issue quotes it, see #25367"
fi
report_block="$(sed -n "/- name: Report advisory live semantic failure/,/- name: Cool down before browser matrix/p" "$PROMOTE_YML")"
if echo "$report_block" | grep -q "GROUNDTRUTH_RBAC_PREFLIGHT"; then
  pass "tracking-issue report quotes the pre-flight verdict"
else
  fail "tracking-issue report quotes the pre-flight verdict" \
    "the 'Report advisory live semantic failure' step must surface the pre-flight verdict in the job summary and the tracking-issue body, or the workflow's own authorization answer never reaches the triager, see #25367"
fi

# The serving pod's logs must be captured before the semantic rollback.
if grep -q -- "- name: Capture pre-rollback serving pod logs" "$PROMOTE_YML" \
  && grep -q "live-pod-logs-pre-rollback.log" "$PROMOTE_YML"; then
  pass "workflow captures pre-rollback serving pod logs"
else
  fail "workflow captures pre-rollback serving pod logs" \
    "a step must tail the live pod BEFORE 'Roll back live on semantic-test failure' replaces it and upload the result as diagnostics/live-pod-logs-pre-rollback.log - the post-rollback diagnostics step captures the replacement pod by construction (item 11), see #25367"
fi
# And the capture step must run before the rollback step in file order.
preflight_line="$(grep -n -- "- name: Capture pre-rollback serving pod logs" "$PROMOTE_YML" | cut -d: -f1)"
rollback_line="$(grep -n -- "- name: Roll back live on semantic-test failure" "$PROMOTE_YML" | cut -d: -f1)"
if [ -n "$preflight_line" ] && [ -n "$rollback_line" ] && [ "$preflight_line" -lt "$rollback_line" ]; then
  pass "pre-rollback capture step precedes the semantic rollback step"
else
  fail "pre-rollback capture step precedes the semantic rollback step" \
    "the capture step is after the rollback step in the workflow file, so it tails the replacement pod - the same defect the run-328 evidence showed, see #25367"
fi

# The runbook must teach the pre-flight and its verdicts.
if grep -q "Groundtruth RBAC pre-flight" "$RUNBOOK" \
  && grep -q "groundtruth-rbac-preflight.log" "$RUNBOOK" \
  && grep -q "rbac-gaps" "$RUNBOOK"; then
  pass "runbook documents the groundtruth RBAC pre-flight and its verdicts"
else
  fail "runbook documents the groundtruth RBAC pre-flight and its verdicts" \
    "docs/runbooks/console-live-promote-no-alert.md must teach the pre-flight step, where its probe table lives (diagnostics/groundtruth-rbac-preflight.log) and what rbac-gaps vs clean means for triage, see #25367"
fi

if grep -q "live-pod-logs-pre-rollback.log" "$RUNBOOK"; then
  pass "runbook points at the pre-rollback pod log file"
else
  fail "runbook points at the pre-rollback pod log file" \
    "the runbook's post-rollback caveat must be paired with the pre-rollback capture's filename so triagers read the right log, see #25367"
fi


# --- 13. The settled owner check: runs 329/330 named the missing grant -----
#
# Why: through 2026-12-08 the runbook's route-selective bullet and escalation
# section stopped at runs 326/327/328 and the #25271 owner check, presenting
# the cause as an open question ("per-cluster credential path") - but the
# pre-flight had already answered it twice: run 329 (47820521250, 2026-12-07)
# and run 330 (48059889759, 2026-12-08) both returned
# `rbac-gaps (12 of 15 list probes denied)` with apps/deployments allowed and
# the four #24529 kinds denied on all three CI clusters, and run 330's
# pre-rollback pod log carries the apiserver's own
# `forbidden: User "system:serviceaccount:default:visual-login-groundtruth-reader"
# cannot list resource "replicasets" ...` line - an authorization verdict, not
# a credential failure. The "auth-classified 503 body" the runbook taught as
# the capacity-vs-credential discriminator was the sanitizer rendering a
# forbidden error: classifyError maps any message containing "forbidden" to
# auth. Without this record the next triager re-derives the question by hand
# and re-parks it on an owner check that is already answered.

if grep -q "47820521250" "$RUNBOOK" && grep -q "48059889759" "$RUNBOOK"; then
  pass "runbook records runs 329/330, the pre-flight verdicts that settled the cause"
else
  fail "runbook records runs 329/330, the pre-flight verdicts that settled the cause" \
    "runs 329 (47820521250) and 330 (48059889759) both returned rbac-gaps (12 of 15) with the four #24529 kinds denied on every CI cluster; the runbook still teaches the cause as an open per-cluster credential question - record the settled verdict, see #25438"
fi

if grep -q 'cannot list resource' "$RUNBOOK"; then
  pass "runbook quotes the apiserver forbidden line as the RBAC verdict"
else
  fail "runbook quotes the apiserver forbidden line as the RBAC verdict" \
    "run 330's live-pod-logs-pre-rollback.log carries the literal 'forbidden: User ... cannot list resource' line for each denied kind - quoting it (not just the sanitized 503 body) is what distinguishes an authorization verdict from a credential failure, see #25438"
fi

if grep -q "12 of 15 list probes denied" "$RUNBOOK"; then
  pass "runbook records the verified 12-of-15 denial count"
else
  fail "runbook records the verified 12-of-15 denial count" \
    "both verified runs reported 'groundtruth RBAC pre-flight: 12 of 15 list probes denied' - the count is the instance record the next recurrence is compared against, see #25438"
fi

# The auth-classification caveat: the runbook must not present the sanitized
# "Authentication to cluster failed" body as evidence of a credential problem
# without naming that classifyError maps forbidden to auth.
if grep -q "classifyError" "$RUNBOOK" && grep -q "forbidden" "$RUNBOOK"; then
  pass "runbook explains the auth-classified 503 body can be a forbidden error"
else
  fail "runbook explains the auth-classified 503 body can be a forbidden error" \
    "classifyError (pkg/k8s/client_health.go) maps any error containing 'forbidden' to auth, and HandleK8sError then renders the sanitized 'Authentication to cluster failed' text - a triager reading only the 503 body misreads an RBAC denial as a credential failure, see #25438"
fi

# --- 14. The operator fix section: the re-apply procedure itself -----------
#
# Why: through 2026-12-08 the runbook said only "re-apply the manifest to the
# named clusters" and pointed at the operator check embedded in the tracking
# issue - the actual kubectl commands, the by-hand verification loop, and what
# the next run should report all lived in a scanner comment on the tracking
# issue (#25438), the one artifact a future triager of a DIFFERENT tracker
# will not read. The runbook is the durable home; the section must also say
# the manifest is idempotent (an operator must not fear re-applying) and that
# no workflow applies it (by design - the reason the drift persisted).

if grep -q -- "- name: Pre-flight groundtruth RBAC check on CI clusters" "$PROMOTE_YML"; then
  if grep -q "kubectl --context ks-console-ci-1 apply -f deploy/testing/visual-login-groundtruth-reader.yaml" "$RUNBOOK"; then
    pass "runbook carries the exact re-apply commands for the three CI clusters"
  else
    fail "runbook carries the exact re-apply commands for the three CI clusters" \
      "the operator step a rbac-gaps verdict asks for must be executable from the runbook alone - the three kubectl apply commands for ks-console-ci-1/2/3, see #25438"
  fi
else
  pass "no pre-flight step in workflow; re-apply commands not required"
fi

if grep -q "auth can-i list" "$RUNBOOK" && grep -q "deploy/testing/visual-login-groundtruth-reader.yaml" "$RUNBOOK"; then
  if grep -q "All 15 probes must answer" "$RUNBOOK"; then
    pass "runbook gives the by-hand verification loop and its expected answer"
  else
    fail "runbook gives the by-hand verification loop and its expected answer" \
      "an operator who re-applied the manifest needs the same SelfSubjectAccessReview the pre-flight runs to verify without waiting a day for the next promote - the loop and the all-15-yes expectation belong in the runbook, see #25438"
  fi
else
  fail "runbook gives the by-hand verification loop and its expected answer" \
    "the verification loop (kubectl auth can-i list for the five kinds on the three contexts) is missing, see #25438"
fi

if grep -q "idempotent" "$RUNBOOK" && grep -q "no workflow applies" "$RUNBOOK"; then
  pass "runbook states the manifest is idempotent and nothing applies it"
else
  fail "runbook states the manifest is idempotent and nothing applies it" \
    "an operator hesitates to re-apply a manifest they believe might already be current, and the 'nothing applies it automatically' fact is why the drift persisted across runs 326-330 - both belong next to the re-apply commands, see #25438"
fi

# --- 15. The services caveat: the grant the fix does NOT close -------------
#
# Why: run 330's pre-rollback pod log also shows 12
# `services is forbidden` WARN lines for the same identity, while
# /api/mcp/services answers 200 (the MCP handler treats a per-cluster list
# failure as zero services, slog.Warn + continue). The service_status card
# therefore renders 0-service clusters from live data with no gate red. The
# runbook must record the gap so the fix for it (a manifest rule plus the
# probe set growing together) is not mistaken for a regression of this one.

if grep -q "services is forbidden" "$RUNBOOK" || grep -q "does not grant \`services\`" "$RUNBOOK"; then
  pass "runbook records the services grant gap and its zero-count symptom"
else
  fail "runbook records the services grant gap and its zero-count symptom" \
    "the reader manifest grants nodes/namespaces/pods/events/the four workload kinds/HPAs/PVCs but not services; run 330 shows the GetServices WARN per cluster while /api/mcp/services stays 200 with zero counts - the data-accuracy gap must be recorded so a future probe/grant pair fixes it deliberately, see #25438"
fi

# --- 14. The deployer RBAC pre-flight and the failure-issue classifier -----
#
# Why: PR #26090 landed the `Pre-flight deployer RBAC escalation check`
# (workflow + runbook section) but taught nothing to
# .github/scripts/console-live-promote-failure-issue.cjs, so the FIRST
# pre-flight failure (the next scheduled promote while the owner-side grant
# is pending) classified as `canary-setup` - the fallback - instead of
# `deployment-rollout`. Because the failure-issue script dedupes by
# failure-type-titled trackers, that meant a NEW "[canary-setup] private
# canary setup failed" issue instead of appending to the existing
# deployment-rollout tracker #21087, splitting one owner-parked cause's
# recurrence history across two issues (found as #26110, 2026-12-19, before
# any pre-flight run had fired: the classification was verified by replaying
# the step's ::error:: text through the module's _test.classifyFailure).
# The pre-flight's error line contains no "upgrade failed"/timeout symptom
# word (it says "RBAC escalation refusal will fail the live helm upgrade"),
# so the arm must be explicit. These pins fail the PR that removes either
# half of the pair.

if grep -q -- "- name: Pre-flight deployer RBAC escalation check" "$PROMOTE_YML"; then
  pass "workflow has the deployer RBAC escalation pre-flight step"
else
  fail "workflow has the deployer RBAC escalation pre-flight step" \
    "console-live-promote.yml must keep the Pre-flight deployer RBAC escalation check step before Deploy candidate to console-live, see #26085"
fi

# The classifier must carry a dedicated arm for the pre-flight's error text.
if grep -q "DEPLOYER_RBAC_PREFLIGHT_PATTERN" "$CLASSIFIER_CJS" \
  && grep -q "rbac escalation refusal will fail the live helm upgrade" "$CLASSIFIER_CJS"; then
  pass "classifier has a dedicated deployer RBAC pre-flight arm"
else
  fail "classifier has a dedicated deployer RBAC pre-flight arm" \
    "console-live-promote-failure-issue.cjs must classify the pre-flight's ::error:: line (RBAC escalation refusal will fail the live helm upgrade) as deployment-rollout; without the arm it falls through to canary-setup and files a new tracker instead of appending to #21087, see #26110"
fi

# The pre-flight's ::error:: wording in the workflow must stay inside the
# classifier's arm pattern: the arm matches on the phrase, and a reworded
# step error silently un-classifies the failure class again.
if grep -q "RBAC escalation refusal will fail the live helm upgrade" "$PROMOTE_YML"; then
  pass "workflow's pre-flight error keeps the phrase the classifier matches"
else
  fail "workflow's pre-flight error keeps the phrase the classifier matches" \
    "the Pre-flight deployer RBAC escalation check ::error:: line must keep the phrase 'RBAC escalation refusal will fail the live helm upgrade' (or the classifier arm and this pin must change together), see #26110"
fi

# The per-rule sweep's ::error:: wording (the sufficient predicate PR #26150
# added) must stay inside the classifier's arm too, in both directions: the
# workflow keeps its phrase, and the classifier keeps the alternative that
# matches it. A reword on either side silently un-classifies the sweep's
# red-first failure back to the canary-setup fallback (#26172, the #26110
# split-history class).
if grep -q "the RBAC escalation guard will refuse the upgrade" "$PROMOTE_YML"; then
  pass "workflow's sweep error keeps the phrase the classifier matches"
else
  fail "workflow's sweep error keeps the phrase the classifier matches" \
    "the per-rule sweep ::error:: line must keep the phrase 'the RBAC escalation guard will refuse the upgrade' (or the classifier arm and this pin must change together), see #26172"
fi
if grep -q "rbac escalation guard will refuse the upgrade" "$CLASSIFIER_CJS"; then
  pass "classifier arm matches the sweep error phrase"
else
  fail "classifier arm matches the sweep error phrase" \
    "DEPLOYER_RBAC_PREFLIGHT_PATTERN must keep the 'rbac escalation guard will refuse the upgrade' alternative so the per-rule sweep's failure classifies as deployment-rollout (or the workflow wording and this pin must change together), see #26172"
fi
if grep -q "Grant the deployer SA every permission the chart" "$PROMOTE_YML" \
  && grep -q "Grant the deployer SA every permission the chart" "$CLASSIFIER_CJS"; then
  pass "sweep guidance line stays in the workflow and the excerpt pattern"
else
  fail "sweep guidance line stays in the workflow and the excerpt pattern" \
    "the sweep prints 'Grant the deployer SA every permission the chart ...' after the missing set (the only cause line that survives the kubeconfig sensitive-word filter); both the workflow's echo and RBAC_ESCALATION_CAUSE_PATTERN must keep it so the tracker excerpt carries the cause, see #26172"
fi

# The sweep's field parsing must not route the empty core apiGroup through a
# tab-separated field (#21087, the run-52520197129 shape): bash treats a tab
# as IFS whitespace, so `while IFS=$'\t' read -r verb api_group resource`
# collapses the empty core-group field and shifts the resource into the
# apiGroup position - the sweep then asks `kubectl auth can-i get .nodes`
# (a resource that cannot exist) and prints 36 phantom missing pairs for
# the 12 core resources even when the deployer holds every one of them
# (the Dec-19 mid-deploy refusal names 30 rules; the sweep's list carried
# 24 real + 6 core artifacts per day, 130 printed pairs of which 94 were
# real). The fix qualified the resource in the python heredoc (bare `res`
# for the core group, `res.group` otherwise) and reads TWO fields, so an
# empty field can never shift. These pins fail the PR that reintroduces a
# three-field read or moves the empty apiGroup back into its own field.
if grep -q "read -r verb fq_resource" "$PROMOTE_YML" \
  && ! grep -q "read -r verb api_group resource" "$PROMOTE_YML"; then
  pass "sweep reads two fields with the resource pre-qualified"
else
  fail "sweep reads two fields with the resource pre-qualified" \
    "the per-rule sweep must read 'verb fq_resource' (the python heredoc qualifies the core group into the bare resource form); a three-field 'verb api_group resource' read collapses the empty core apiGroup and asks can-i on '.nodes' - 36 phantom missing pairs the owner grant can never clear, see #21087"
fi
if grep -q 'f"{verb}\\t{res}.{ag}" if (ag := (r.get('"'"'apiGroups'"'"'' "$PROMOTE_YML"; then
  pass "sweep python emits the core group as the bare resource form"
else
  fail "sweep python emits the core group as the bare resource form" \
    "the sweep's python heredoc must keep the walrus-qualified emit (f\"{verb}\\t{res}.{ag}\" when the apiGroup is non-empty, the bare f\"{verb}\\t{res}\" for the core group); without it the empty group travels as its own tab field and the read collapses it, see #21087"
fi

# The classifier's own unit tests must exercise the arm, so the .cjs pin
# above never guards a dead code path.
if grep -q "classifies the deployer RBAC escalation pre-flight failure as production rollout" "$CLASSIFIER_TEST_CJS"; then
  pass "classifier unit tests cover the pre-flight classification"
else
  fail "classifier unit tests cover the pre-flight classification" \
    "console-live-promote-failure-issue.test.cjs must keep a test classifying the pre-flight ::error:: text as deployment-rollout, see #26110"
fi
if grep -q "classifies the per-rule sweep pre-flight failure from log text alone" "$CLASSIFIER_TEST_CJS"; then
  pass "classifier unit tests cover the sweep classification"
else
  fail "classifier unit tests cover the sweep classification" \
    "console-live-promote-failure-issue.test.cjs must keep a test classifying the per-rule sweep ::error:: text as deployment-rollout, see #26172"
fi

# The pre-flight step must also count as a production safety gate for the
# tracker's "Safety rollback/auth gate triggered" field: without it the
# field reports unknown on every pre-flight failure (no deploy/rollback ran).
if grep -q "'Pre-flight deployer RBAC escalation check'" "$CLASSIFIER_CJS"; then
  pass "classifier counts the pre-flight as a production safety gate"
else
  fail "classifier counts the pre-flight as a production safety gate" \
    "productionBlocked's safetyStepNames must include 'Pre-flight deployer RBAC escalation check' so the tracker's safety-gate field answers yes instead of unknown on a pre-flight failure, see #26110"
fi

# --- 15. The pre-flight's predicate honesty (the pass-through shape) ---------
#
# Why: the landed pre-flight asks `kubectl auth can-i patch <clusterrole>`,
# a SelfSubjectAccessReview for verb=patch on clusterroles. On the first
# scheduled run that carried it (50486883293, 2026-12-19 12:23:59Z) the
# predicate PASSED and the helm upgrade was refused eight seconds later
# with the exact escalation refusal the step exists to fail fast on
# (29 rules "not currently held", UPGRADE FAILED, atomic rollback): patch
# permission is necessary but not sufficient, because the RBAC admission
# guard for rbac.authorization.k8s.io objects requires the actor to hold
# every rule in the resulting object, not the patch verb alone. While the
# workflow keeps the single-question predicate, the runbook must carry the
# pass-through paragraph so an operator reading a green pre-flight line
# does not treat it as an admission verdict; when a workflows-capable lane
# lands the per-rule sweep (the tracking issue's replacement text), the
# paragraph must flip in the same change.

# The runbook's pre-flight section must state the necessary-not-sufficient
# predicate while the workflow keeps the single can-i patch question.
preflight_block="$(sed -n "/- name: Pre-flight deployer RBAC escalation check/,/- name: Deploy candidate to console-live/p" "$PROMOTE_YML")"
runbook_preflight_section="$(sed -n "/### Deployer RBAC escalation pre-flight/,/### Groundtruth RBAC pre-flight/p" "$RUNBOOK")"
if printf '%s' "$preflight_block" | grep -q -- 'kubectl auth can-i patch' \
  && ! printf '%s' "$preflight_block" | grep -q -- 'auth can-i --list'; then
  single_predicate_step=true
else
  single_predicate_step=false
fi
if [ "$single_predicate_step" = true ]; then
  if printf '%s' "$runbook_preflight_section" | grep -q -- "necessary, not sufficient"; then
    pass "runbook states the pre-flight predicate is necessary, not sufficient"
  else
    fail "runbook states the pre-flight predicate is necessary, not sufficient" \
      "while the pre-flight keeps the single can-i patch question, the runbook's deployer RBAC section must keep the pass-through paragraph (run 50486883293: the predicate passed and the upgrade was refused eight seconds later); a reader treating a green pre-flight as an admission verdict re-derives the outage by hand"
  fi
  if printf '%s' "$runbook_preflight_section" | grep -q -- "50486883293"; then
    pass "runbook cites the pass-through run"
  else
    fail "runbook cites the pass-through run" \
      "the pass-through paragraph must cite run 50486883293 (the first scheduled run carrying the pre-flight) so the evidence is checkable from the Actions tab"
  fi
  if printf '%s' "$runbook_preflight_section" | grep -q -- "every rule in the resulting object"; then
    pass "runbook names the admission guard's actual requirement"
  else
    fail "runbook names the admission guard's actual requirement" \
      "the pass-through paragraph must state WHY the predicate passes through: the RBAC admission guard requires the actor to hold every rule in the resulting object, not the patch verb alone"
  fi
else
  # The per-rule sweep landed: the pass-through paragraph is now stale and
  # must flip with the workflow change.
  if printf '%s' "$runbook_preflight_section" | grep -q -- "necessary, not sufficient"; then
    fail "runbook flips the predicate paragraph when the step changes" \
      "the pre-flight now sweeps every rendered rule (auth can-i --list or per-rule SSAR), so the necessary-not-sufficient paragraph describes a predicate the step no longer carries; flip it in the same change that landed the sweep"
  else
    pass "runbook flipped the predicate paragraph with the sweep"
  fi
fi

# --- 16. The recurrence update must preserve the tracker's labels -----------
#
# Why: issues.update with a `labels` array REPLACES the issue's full label
# set, and the recurrence/reopen paths passed labelsForFailureType() alone.
# Every daily promote failure therefore stripped whatever a maintainer or a
# triage bot had added after filing: the stage/045-needs-decision park (the
# owner-answer this very tracker waits on), help wanted, and any hold label
# (#21087's event history 2026-12-18..22 shows the flap: park -> stripped
# -> re-parked -> stripped, once per scheduled run). The fix merges the
# required tracker labels with the labels the existing issue already
# carries; these pins fail the PR that reverts the merge or drops it from
# either update path.

# Both recurrence paths must route their labels through the merge helper.
recurrence_label_updates=$(grep -c "labels: mergePreservingLabels(existing, issueLabels)" "$CLASSIFIER_CJS" || true)
if [ "$recurrence_label_updates" -ge 2 ]; then
  pass "both recurrence paths merge labels instead of replacing them"
else
  fail "both recurrence paths merge labels instead of replacing them" \
    "the open-recurrence and reopen issues.update calls must pass labels: mergePreservingLabels(existing, issueLabels), see #21087 (a bare labels: issueLabels replaces the set and strips the park label daily)"
fi

# The label-replacing shape must be gone from the update paths: the create
# path (a new issue has nothing to preserve) is the only place a bare
# labels: issueLabels may remain.
if grep -q "issue_number: existing.number, title, body, labels: issueLabels" "$CLASSIFIER_CJS" \
  || grep -A 6 "state_reason: 'reopened'" "$CLASSIFIER_CJS" | grep -q "labels: issueLabels"; then
  fail "no recurrence update path may pass a bare labels array" \
    "an issues.update on the existing tracker with labels: issueLabels replaces the label set and strips park/hold/triage labels, see #21087"
else
  pass "no recurrence update path passes a bare labels array"
fi

# The classifier's own unit tests must pin the merge both ways, so the
# .cjs pins never guard a code path nothing exercises: one test for the
# merge helper itself, one for the open-recurrence update preserving the
# park label, one for the reopen path, and one holding the create path to
# exactly the required labels (a new tracker must not inherit anything).
if grep -q "merges tracker labels with labels an existing issue already carries" "$CLASSIFIER_TEST_CJS" \
  && grep -q "a recurrence on an open issue preserves its park and triage labels" "$CLASSIFIER_TEST_CJS" \
  && grep -q "a reopen preserves labels the closed tracker carried" "$CLASSIFIER_TEST_CJS" \
  && grep -q "a newly created tracker still receives exactly the required labels" "$CLASSIFIER_TEST_CJS"; then
  pass "classifier unit tests cover label preservation on every path"
else
  fail "classifier unit tests cover label preservation on every path" \
    "console-live-promote-failure-issue.test.cjs must keep tests for the merge helper, the open-recurrence preservation, the reopen preservation, and the create path's exact label set, see #21087"
fi

# --- 17. A 5xx on an authenticated canary poll is availability, not auth ----
#
# Why: the Dec 22 12:48 UTC macOS canary run (51061487593) polled /api/me
# with a correctly minted signed cookie, expected 200, and the live site
# answered 503. The classifier's status-blind fallback arms matched the
# assert's own message text, so the outage reopened the auth-boundary
# tracker (#20594) and seeded #26330 for a UI bug that does not exist
# (#26343). The 5xx arm must stay BEFORE the auth-boundary arm, its own
# failure type must exist so a recurrence gets its own tracker, and the
# 401 shapes must keep classifying as auth-boundary.

if grep -q "'live-site-unavailable'" "$CLASSIFIER_CJS"; then
  pass "classifier has a live-site-unavailable failure type"
else
  fail "classifier has a live-site-unavailable failure type" \
    "FAILURE_TYPE_METADATA and classifyFailure must keep the live-site-unavailable type so 5xx outages do not land in the auth-boundary tracker, see #26343"
fi
if grep -q "hasLiveSiteUnavailableFailure(authEvidenceText) && !hasStructuredProductEvidence) return 'live-site-unavailable'" "$CLASSIFIER_CJS" \
  && grep -n "hasLiveSiteUnavailableFailure(authEvidenceText) && !hasStructuredProductEvidence) return 'live-site-unavailable'" "$CLASSIFIER_CJS" \
    | head -1 | cut -d: -f1 | { read -r unavail_line; grep -n "hasAuthBoundaryFailure(authEvidenceText) && !hasLiveSiteUnavailableFailure(authEvidenceText)) return 'auth-boundary'" "$CLASSIFIER_CJS" | head -1 | cut -d: -f1 | { read -r auth_line; if [ -n "$unavail_line" ] && [ -n "$auth_line" ] && [ "$unavail_line" -lt "$auth_line" ]; then exit 0; else exit 1; fi; } }; then
  pass "5xx arm classifies before the auth-boundary arm"
else
  fail "5xx arm classifies before the auth-boundary arm" \
    "classifyFailure must test hasLiveSiteUnavailableFailure before hasAuthBoundaryFailure: the auth arm's fallbacks match the assert's own message text, so an outage would be reabsorbed into #20594 if the order flips, see #26343"
fi
if grep -q "classifies signed-session /api/me 5xx as live-site-unavailable, not auth boundary" "$CLASSIFIER_TEST_CJS" \
  && grep -q "still classifies /api/me 401 shapes as auth-boundary when 5xx arm exists" "$CLASSIFIER_TEST_CJS"; then
  pass "classifier unit tests cover the 5xx/401 boundary both ways"
else
  fail "classifier unit tests cover the 5xx/401 boundary both ways" \
    "console-live-promote-failure-issue.test.cjs must keep a test classifying the Dec-22 Expected: 200 / Received: 503 poll shape as live-site-unavailable AND a test holding the 401 shapes to auth-boundary, see #26343"
fi
if grep -q "live-site-unavailable" "$RUNBOOK" \
  && grep -q "inspect the ingress/controller and pod events around the" "$RUNBOOK"; then
  pass "runbook teaches the availability-vs-auth boundary and the owner diagnosis step"
else
  fail "runbook teaches the availability-vs-auth boundary and the owner diagnosis step" \
    "docs/runbooks/console-live-promote-no-alert.md must keep the section explaining a 5xx on an authenticated canary poll is availability (its own tracker, not #20594) and that diagnosing the outage window needs console-live cluster access, see #26343"
fi
if grep -q "misfiled recurrence" "$RUNBOOK" \
  && grep -q "replay the run's log shape" "$RUNBOOK" \
  && grep -q "not disarm the recurrence path" "$RUNBOOK"; then
  pass "runbook teaches the misfiled-recurrence triage for an already-reopened tracker"
else
  fail "runbook teaches the misfiled-recurrence triage for an already-reopened tracker" \
    "docs/runbooks/console-live-promote-no-alert.md must keep the section teaching what to do with a tracker the pre-fix classifier already reopened with a misfiled 503 recurrence (the #20594 shape): verify the class no longer routes there by replaying the log shape, check the surrounding slots, then close-as-resolved or retitle - closing does not disarm the recurrence path, see #26343 and #26345"
fi

# The mixed shape (run 51873535056, 2026-12-26): the availability arm is
# scoped to the POLL-ONLY shape. When structured product evidence exists
# in the same run, the product evidence classifies it and the 5xx rides
# along in the body - otherwise the availability note ("nothing in this
# repository can fix it") gets filed on a tracker whose own evidence
# names a fixable product failure. These pins hold the scoping in place
# so the arm cannot re-widen to a catch-all.
if grep -q "hasStructuredProductEvidence" "$CLASSIFIER_CJS" \
  && grep -q "&& !hasStructuredProductEvidence) return 'live-site-unavailable'" "$CLASSIFIER_CJS"; then
  pass "availability arm is scoped to the poll-only shape"
else
  fail "availability arm is scoped to the poll-only shape" \
    "classifyFailure must keep hasLiveSiteUnavailableFailure gated on !hasStructuredProductEvidence: without the gate, any run whose log carries a 5xx poll classifies as availability even when its structured evidence names a fixable product failure (the run-51873535056 masking class), see the folded operations finding on #26416"
fi
if grep -q "hasAuthBoundaryFailure(authEvidenceText) && !hasLiveSiteUnavailableFailure(authEvidenceText)) return 'auth-boundary'" "$CLASSIFIER_CJS"; then
  pass "auth arm does not absorb a 5xx-explained poll displaced by product evidence"
else
  fail "auth arm does not absorb a 5xx-explained poll displaced by product evidence" \
    "the auth-boundary arm must stay gated on !hasLiveSiteUnavailableFailure: a 5xx-explained /api/me mention displaced from the availability arm by product evidence would otherwise fall into auth-boundary (the #26343 absorption one arm later), reopening #20594 for a bug that does not exist"
fi
if grep -q "classifies the mixed shape on its structured product evidence, not the 5xx poll" "$CLASSIFIER_TEST_CJS" \
  && grep -q "a 5xx poll displaced by product evidence does not fall into auth-boundary" "$CLASSIFIER_TEST_CJS" \
  && grep -q "keeps a poll-only 5xx outage as availability beside non-product network evidence" "$CLASSIFIER_TEST_CJS"; then
  pass "classifier unit tests cover the mixed-shape boundary both ways"
else
  fail "classifier unit tests cover the mixed-shape boundary both ways" \
    "console-live-promote-failure-issue.test.cjs must keep the mixed-shape tests: the run-51873535056 replay (browserMatrixFailures + 503 poll -> macos-top-layer-hidden), the displaced-poll guard (dashboardMismatches + 503 -> dashboard-groundtruth-mismatch, NOT auth-boundary), and the poll-only-with-network-evidence hold (-> live-site-unavailable)"
fi
if grep -q "mixed shape" "$RUNBOOK" \
  && grep -q "Transient 5xx window alongside this failure" "$CLASSIFIER_CJS"; then
  pass "runbook teaches the mixed shape and the classifier surfaces it in the body"
else
  fail "runbook teaches the mixed shape and the classifier surfaces it in the body" \
    "docs/runbooks/console-live-promote-no-alert.md must keep the mixed-shape paragraph (product evidence classifies; the 5xx window is a separate transient note), and buildBody must keep the Transient-5xx-window note for the mixed shape so the tracker says what the 5xx was instead of an availability claim that does not hold"
fi

# --- 18. What production is actually serving during a dark channel -------------------------
#
# The streak section's recovery story ("close it once the channel has
# advanced") and every "promote-availability, not an availability
# outage" framing rest on the assumption that production is frozen on
# the last green promote's image. That assumption is false while the
# promote deploys a mutable tag with pullPolicy Always: a pod restart
# re-pulls whatever :main points at, and during the Dec 18-24 outage a
# Dec-22 crash (exit 137) advanced the live environment to a build no
# green promote ever tested (main-d324a2b1, vs the last green promote's
# main-c40f6812). The runbook must keep the section that says so and
# gives the version-check command, or the next dark channel reads as
# quiet while production drifts.
if grep -q "What production is actually serving during a dark channel" "$RUNBOOK" \
  && grep -q "console-live.kubestellar.io/api/version" "$RUNBOOK" \
  && grep -q "no green gate and no record" "$RUNBOOK"; then
  pass "runbook teaches the mutable-tag serving drift and its version check"
else
  fail "runbook teaches the mutable-tag serving drift and its version check" \
    "docs/runbooks/console-live-promote-no-alert.md must keep the section explaining that a dark channel does not freeze the serving image (the mutable :main tag plus pullPolicy Always advances production on any pod restart), with the /api/version check and the last green run's evidence artifact as the comparison pair - see the SLO 7 known-red correction"
fi
if grep -q "image.tag: main" "$RUNBOOK" \
  && grep -q "main-c40f6812" "$RUNBOOK" \
  && grep -q "main-d324a2b1" "$RUNBOOK" \
  && grep -q "50052130038" "$RUNBOOK"; then
  pass "runbook records the verified serving-drift incident pair (last green vs actually served)"
else
  fail "runbook records the verified serving-drift incident pair (last green vs actually served)" \
    "the serving-drift section must name the verified incident facts (run 50052130038 / main-c40f6812 as the last green promote, main-d324a2b1 as the untested build that reached production) so the next occurrence can be compared against a recorded one instead of re-derived from scratch"
fi
if grep -q 'keeps serving the last green promote' "$RUNBOOK" 2>/dev/null; then
  fail "runbook does not carry the frozen-serving claim the drift disproved" \
    "docs/runbooks/console-live-promote-no-alert.md must not claim production 'keeps serving the last green promote' during a dark channel - the mutable-tag re-pull disproved exactly that; the correct framing is the section on what production is actually serving"
else
  pass "runbook does not carry the frozen-serving claim the drift disproved"
fi

# --- 19. Deploy-by-digest: the promote pins the candidate digest (issue #26485) ------
#
# The serving-drift section's structural fix: the mutable :main tag with
# pullPolicy Always advanced production to an untested build during the
# Dec 18-24 dark channel (a Dec-22 OOM restart re-pulled main-d324a2b1
# while the last green promote had deployed main-c40f6812). The fix
# landed in the workflow: the resolve step captures the candidate
# digest and both values blocks pin it. These pins hold the pinning in
# place so a regression to a mutable-tag deploy fails this gate.
if grep -q 'digest=.*>>.*GITHUB_OUTPUT' "$PROMOTE_YML" \
  && grep -q 'steps.candidate.outputs.digest' "$PROMOTE_YML"; then
  pass "promote workflow resolves and emits the candidate digest"
else
  fail "promote workflow resolves and emits the candidate digest" \
    "the Resolve candidate image step must capture the digest (docker buildx imagetools inspect --format) and emit it as the digest output; a dropped capture regresses the promote to mutable-tag deploys (issue #26485, the #25244 hazard class)"
fi
digest_tag_count="$(grep -c 'tag: "${{ steps.candidate.outputs.digest }}"' "$PROMOTE_YML" || true)"
if [ "$digest_tag_count" -ge 2 ]; then
  pass "both values blocks pin the digest (canary and prod)"
else
  fail "both values blocks pin the digest (canary and prod)" \
    "canary_values and prod_values must both set image.tag to the resolved digest output ($digest_tag_count of 2 found); a mutable-tag values block re-opens the unpinned-pull hazard on that half"
fi
if grep -q 'candidate_pinned=' "$PROMOTE_YML" \
  && grep -q 'normalize_image' "$PROMOTE_YML"; then
  pass "the skip comparison runs on the pinned reference with form normalization"
else
  fail "the skip comparison runs on the pinned reference with form normalization" \
    "the Check current live image step must compare the live image against the pinned digest reference (normalizing the rendered colon form); a string comparison against the mutable tag makes every run read as changed"
fi
if grep -q 'skip is digest-based' "$RUNBOOK"; then
  pass "runbook records the digest-based skip"
else
  fail "runbook records the digest-based skip" \
    "the dark-channel serving section must keep the line saying the skip is digest-based (a green daily promote may end in already-deployed rather than a rollout); without it the skip path reads like a malfunction"
fi

# --- 20. The digest pin must RENDER as a valid image reference (issue #26543)
#
# Section 19's pins proved the workflow sets image.tag to the digest, but
# the chart then rendered repository:sha256:<hash> (a colon join), which the
# kubelet rejects as "invalid reference format" (run 51947265067, the first
# promote after #26490 merged): the Dec-26 canary pod sat 10 minutes in
# InvalidImageName and the run died at Deploy candidate to private canary.
# The chart now joins a sha256: tag with "@" (kubestellar-console.image in
# _helpers.tpl, used by all three app-image template sites); these checks
# pin that rendering so a workflow-side OR chart-side change cannot rebuild
# the invalid colon form.
CHART_HELPERS="${REPO_ROOT}/deploy/helm/kubestellar-console/templates/_helpers.tpl"
CHART_DEPLOYMENT="${REPO_ROOT}/deploy/helm/kubestellar-console/templates/deployment.yaml"
CHART_CRONJOB="${REPO_ROOT}/deploy/helm/kubestellar-console/templates/cronjob-db-backup.yaml"
for f in "$CHART_HELPERS" "$CHART_DEPLOYMENT" "$CHART_CRONJOB"; do
  if [ ! -f "$f" ]; then
    echo "console-live-promote-runbook-drift: missing chart file under test: $f" >&2
    exit 1
  fi
done
# 20a. the helper exists and joins a sha256: tag with @, any other tag with :
if grep -q 'define "kubestellar-console.image"' "$CHART_HELPERS" \
  && grep -q 'hasPrefix "sha256:" $tag' "$CHART_HELPERS" \
  && grep -q 'printf "%s@%s" .Values.image.repository $tag' "$CHART_HELPERS" \
  && grep -q 'printf "%s:%s" .Values.image.repository $tag' "$CHART_HELPERS"; then
  pass "chart helper renders @ for digest pins and : for tags"
else
  fail "chart helper renders @ for digest pins and : for tags" \
    "templates/_helpers.tpl must define kubestellar-console.image: hasPrefix \"sha256:\" on the tag selects printf \"%s@%s\" repository tag (digest pin), otherwise printf \"%s:%s\" (mutable tag); a colon-only join renders repository:sha256:<hash>, the invalid form the kubelet rejected on run 51947265067 (#26543)"
fi
# 20b. every app-image template site renders through the helper, not a bare
# colon join (a new site copying the old form rebuilds the bug one file away)
app_image_colon_joins="$(grep -c 'image: "{{ *\.Values\.image\.repository *}}:{{' "$CHART_DEPLOYMENT" "$CHART_CRONJOB" | awk -F: '{s+=$NF} END {print s+0}')"
app_image_helper_uses="$(grep -c 'include "kubestellar-console.image"' "$CHART_DEPLOYMENT" "$CHART_CRONJOB" | awk -F: '{s+=$NF} END {print s+0}')"
if [ "$app_image_colon_joins" -eq 0 ] && [ "$app_image_helper_uses" -ge 3 ]; then
  pass "all app-image template sites render through kubestellar-console.image"
else
  fail "all app-image template sites render through kubestellar-console.image" \
    "deployment.yaml (2 sites: init container + main container) and cronjob-db-backup.yaml (1 site) must render image via include \"kubestellar-console.image\"; found $app_image_helper_uses helper uses and $app_image_colon_joins bare colon joins - a bare '{{ .Values.image.repository }}:{{ .Values.image.tag ... }}' join renders an invalid reference whenever the tag is a digest (#26543)"
fi
# 20c. the migration Job's kubectl image is a different values tree and keeps
# its own colon join (it is never digest-pinned by the promote); this pins
# that the 20b sweep did not get weakened to "no colon join anywhere"
if grep -q 'image: "{{ *\.Values\.migration\.image\.repository *}}:{{ *\.Values\.migration\.image\.tag *}}"' \
  "${REPO_ROOT}/deploy/helm/kubestellar-console/templates/pre-upgrade-pvc-migration.yaml"; then
  pass "migration Job keeps its own tag-based image render"
else
  fail "migration Job keeps its own tag-based image render" \
    "pre-upgrade-pvc-migration.yaml renders .Values.migration.image (bitnami/kubectl, tag-based only); if this changed, re-check whether the 20b sweep still covers every .Values.image site"
fi
# 20d. (workflow half, #26543) helm-test.yml must render the chart with a
# digest-pinned tag and assert the @ form. The arm was OPTIONAL until the
# wiring landed (the render check lives in .github/workflows/helm-test.yml,
# which only a workflows-capable lane can change); the wiring is now live,
# so the "|| not-yet-wired" tolerance clause is gone and the arm is
# mandatory in both directions.
HELM_TEST_YML="${REPO_ROOT}/.github/workflows/helm-test.yml"
if [ -f "$HELM_TEST_YML" ] \
  && grep -q 'DIGEST_HASH' "$HELM_TEST_YML" \
  && grep -q 'image.tag="sha256:${DIGEST_HASH}"' "$HELM_TEST_YML" \
  && grep -q 'helm-digest.yaml' "$HELM_TEST_YML" \
  && grep -q 'console@sha256:${DIGEST_HASH}' "$HELM_TEST_YML"; then
  pass "helm-test renders a digest-pinned values set and asserts the @ form"
else
  fail "helm-test renders a digest-pinned values set and asserts the @ form" \
    "helm-test.yml must render the chart with --set image.tag=sha256:<64-hex> into /tmp/helm-digest.yaml and assert every rendered app image line matches repository@sha256:<64-hex> - the gate that would have caught #26490's invalid rendering before the daily promote burned a day on it (#26543)"
fi
# 20e. (doc truth, #26554) while the 20d wiring is ABSENT, the SLO 7 row
# and this runbook must not claim the helm-test.yml render check is live:
# PR #26550's records said "helm-test.yml gates the form" / "asserts the
# form" / "are the fix and its gate" while the workflow carried no such
# step (verified: zero DIGEST_HASH matches, last commit 1827b340,
# 2026-12-08) - the records described the spec, not the tree. These arms
# hold the doc surfaces to the workflow file's real state in BOTH
# directions: gap prose while unwired (these checks), the flip to the
# wired claim in the same change that lands the 20d wiring (the wiring
# lane's PR must update the three doc sites and this arm together).
HELM_TEST_WIRED=0
if [ -f "$HELM_TEST_YML" ] \
  && grep -q 'DIGEST_HASH' "$HELM_TEST_YML" \
  && grep -q 'helm-digest.yaml' "$HELM_TEST_YML"; then
  HELM_TEST_WIRED=1
fi
if [ "$HELM_TEST_WIRED" -eq 0 ]; then
  # Unwired: every doc surface must carry the not-yet-wired statement and
  # none may claim the gate is live.
  if [ "$(grep -c 'not yet wired' "$SLO_DOC")" -ge 2 ] \
    && ! grep -q 'gates the form' "$SLO_DOC" \
    && ! grep -q 'asserts the form' "$SLO_DOC"; then
    pass "SLO 7 states the helm-test render check is not yet wired"
  else
    fail "SLO 7 states the helm-test render check is not yet wired" \
      "while .github/workflows/helm-test.yml carries no digest-pinned render step, docs/SLO.md's SLO 7 passages must say the check is specified (#26543) but not yet wired, and must not claim 'helm-test.yml gates/asserts the form' - a claim the workflow file disproves one grep away (#26554)"
  fi
  if grep -q 'not yet wired' "$RUNBOOK" \
    && grep -q 'workflows-capable lane' "$RUNBOOK" \
    && ! grep -q 'are the fix and its gate' "$RUNBOOK"; then
    pass "runbook states the helm-test render check is not yet wired"
  else
    fail "runbook states the helm-test render check is not yet wired" \
      "while .github/workflows/helm-test.yml carries no digest-pinned render step, the promote runbook's digest-pinning paragraph must name the check as not yet wired (a workflows-capable lane change) and must not say the helper and the render check 'are the fix and its gate' - the gate half is absent from the tree (#26554)"
  fi
  if grep -q 'not yet wired' <<<"$CHANGELOG_RECORD_TEXT" \
    && ! grep -q 'fails on any app image line not in the' <<<"$CHANGELOG_RECORD_TEXT"; then
    pass "changelog record states the render check is not yet wired"
  else
    fail "changelog record states the render check is not yet wired" \
      "changelog.d/fixed-live-promote-digest-render.md (or its folded CHANGELOG.md bullet once the daily fold consumes the fragment) must say the helm-test.yml render check is not yet wired and must not claim it fails on any app image line form while the workflow carries no such step - the daily changelog-fragment-fold would ship the false claim into CHANGELOG.md (#26554)"
  fi
else
  # Wired: the doc surfaces' not-yet-wired statements must be gone in the
  # same change that lands the 20d wiring (the mirror direction - a
  # wiring PR that leaves the gap prose behind re-creates this drift in
  # the opposite direction).
  if ! grep -q 'not yet wired' "$SLO_DOC" && ! grep -q 'not yet wired' "$RUNBOOK"; then
    pass "doc surfaces flipped to the wired state with the helm-test wiring"
  else
    fail "doc surfaces flipped to the wired state with the helm-test wiring" \
      ".github/workflows/helm-test.yml now carries the digest-pinned render step, so the SLO 7 row and the promote runbook must drop their not-yet-wired statements in the same change - flip the docs with the wiring, never one without the other (#26554)"
  fi
  # The record itself must still exist on one of its two surfaces: the
  # old file check enforced presence by dying on a missing changelog.d/
  # fragment (and thereby broke the fold, which empties the directory);
  # this arm keeps the presence guarantee while the resolution above
  # follows the record through the fold.
  if [ -n "$CHANGELOG_RECORD_TEXT" ]; then
    pass "the #26543 changelog record exists (fragment or folded bullet)"
  else
    fail "the #26543 changelog record exists (fragment or folded bullet)" \
      "the #26543 render-fix record is on neither surface: changelog.d/fixed-live-promote-digest-render.md is absent and CHANGELOG.md carries no bullet matching 'fixed the console-live promote canary's invalid image render' - a PR that deletes the record outright must not pass this suite"
  fi
fi

summary
