#!/bin/bash
# scripts/__tests__/build-deploy-crash-evidence-drift.test.sh
#
# Drift tests pinning .github/workflows/build-deploy.yml's app-pod crash
# evidence capture and docs/runbooks/build-deploy-crash-evidence.md (plus
# its docs/runbooks/README.md and docs/README.md index rows) to the
# behavior they describe.
#
# Why: on 2026-12-07, runs #47728257257 and #47736385298 failed
# deploy-vllm-d with "Deployment/kc/kc-kubestellar-console not ready,
# Available: 0/1" on two consecutive main pushes (issues #25398/#25399).
# Namespace events showed BackOff restarting the kubestellar-console
# container on BOTH the new image and the previously-green image, but
# every diagnostic command printed "No resources found in kc namespace":
# deploy_helm runs with --atomic --cleanup-on-fail, which uninstalls the
# release and deletes the pods BEFORE the job-level "Collect diagnostics
# on deploy failure" step runs, and the only in-loop dump covered the
# PVC-migration hook, not the app pod. entrypoint.sh has written a
# crash.log to the data PVC for exactly this purpose since its
# introduction; no workflow step ever read it. The incident issues
# opened with nothing but the single Helm error line.
#
# These tests verify:
#   1. The workflow defines dump_app_pod_diagnostics and deploy_helm
#      calls it while the pods still exist (INVERSION: deleting the
#      call re-opens the blind spot the runbook documents).
#   2. deploy_helm applies the chart with --wait=false and NOT --atomic:
#      --atomic completes the uninstall INSIDE the failing helm command,
#      so anything running after helm returns finds no pods (runs
#      #47748556597/#47750325424, issue #25412). The retry loop
#      uninstalls the failed release only AFTER the evidence dump.
#   3. The dump captures the --previous container instance's logs (the
#      crashed instance, not just the current one).
#   4. The dump reads the entrypoint crash.log from the data PVC (the
#      post-mortem path that survives pod deletion), including the
#      data-dir capacity evidence (ls/du/df) that distinguishes a full
#      PVC from an OOM kill.
#   5. The job-level post-failure step still reads the PVC crash.log
#      (the PVCs survive the uninstall; helm.sh/resource-policy: keep).
#   6. deploy_helm keeps the startupProbe.failureThreshold override — the
#      chart's own values.yaml documents that this target (IBM VPC Block
#      on vllm-d) can exceed the default 120s startup budget, and the
#      incident pods were killed ~4m after start on the old image too.
#   7. The runbook exists and names both incident runs and both issues.
#   8. The runbook pins the do-not-revert rule (both images crashed).
#   9. The runbooks README index has a row for the runbook.
#  10. The docs/README.md index has a row for the runbook.
#  11. The runbook names this suite as its drift guard.
#  12. deploy_helm polls the rollout itself and dumps LIVE pod status
#      (restartCount/lastState) on every not-ready cycle, so the run
#      shows the crash loop forming instead of one final Helm error.
#
# Usage:
#   bash scripts/__tests__/build-deploy-crash-evidence-drift.test.sh
#
# Requirements: bash 4+, grep. No network, no test framework — same
# minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as deploy-checksum-drift.test.sh)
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
WORKFLOW="${REPO_ROOT}/.github/workflows/build-deploy.yml"
RUNBOOK="${REPO_ROOT}/docs/runbooks/build-deploy-crash-evidence.md"
RB_INDEX="${REPO_ROOT}/docs/runbooks/README.md"
DOCS_INDEX="${REPO_ROOT}/docs/README.md"

for f in "$WORKFLOW" "$RUNBOOK" "$RB_INDEX" "$DOCS_INDEX"; do
  if [ ! -f "$f" ]; then
    echo "build-deploy-crash-evidence-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Tests
# ============================================================================

# --- 1. The dump function is defined and called while pods exist --------------------

if grep -q "dump_app_pod_diagnostics()" "$WORKFLOW"; then
  pass "workflow defines dump_app_pod_diagnostics"
else
  fail "workflow defines dump_app_pod_diagnostics" \
    "without the function the deploy failure leaves only the Helm error line; restore it (see docs/runbooks/build-deploy-crash-evidence.md)"
fi

# The function must be called from INSIDE deploy_helm's rollout poll
# loop (before any uninstall), not only after the loop. Find any call
# line inside the deploy_helm function body (between its definition and
# the next function definition).
DEPLOY_START=$(grep -n "^          deploy_helm() {" "$WORKFLOW" | cut -d: -f1)
NEXT_FUNC=$(awk -v start="$DEPLOY_START" 'NR > start && /^          [a-z_]+\(\) \{/ {print NR; exit}' "$WORKFLOW")
IN_LOOP_CALL=$(awk -v start="$DEPLOY_START" -v end="$NEXT_FUNC" 'NR >= start && NR < end && /dump_app_pod_diagnostics$/ {print NR; exit}' "$WORKFLOW")
if [ -n "$IN_LOOP_CALL" ]; then
  pass "deploy_helm calls dump_app_pod_diagnostics while the pods exist"
else
  fail "deploy_helm calls dump_app_pod_diagnostics while the pods exist" \
    "a dump that runs only after helm returns is too late when helm uninstalls the release itself; the call must sit inside the rollout poll loop"
fi

# --- 2. helm applies without --atomic; the loop uninstalls after the dump -----------

WAIT_FALSE_IN_DEPLOY=$(awk -v start="$DEPLOY_START" -v end="$NEXT_FUNC" 'NR >= start && NR < end && /--wait=false/ {print NR; exit}' "$WORKFLOW")
if [ -n "$WAIT_FALSE_IN_DEPLOY" ]; then
  pass "deploy_helm applies the chart with --wait=false"
else
  fail "deploy_helm applies the chart with --wait=false" \
    "with helm's own wait the uninstall completes inside the failing helm command; the workflow must decide readiness itself"
fi

# Match --atomic/--cleanup-on-fail only on continuation lines of the
# helm upgrade invocation (indented flag lines), not in comments.
ATOMIC_IN_DEPLOY=$(awk -v start="$DEPLOY_START" -v end="$NEXT_FUNC" 'NR >= start && NR < end && /^ +--(atomic|cleanup-on-fail)( |$)/ {print NR}' "$WORKFLOW")
if [ -z "$ATOMIC_IN_DEPLOY" ]; then
  pass "deploy_helm does not use --atomic/--cleanup-on-fail"
else
  fail "deploy_helm does not use --atomic/--cleanup-on-fail" \
    "--atomic deletes the pods inside the failing helm command, before any dump can read them (issue #25412)"
fi

# The retry loop's uninstall must come after the in-loop dump call.
LOOP_UNINSTALL=$(awk -v start="$NEXT_FUNC" 'NR > start && /helm uninstall/ {print NR; exit}' "$WORKFLOW")
if [ -n "$LOOP_UNINSTALL" ] && [ -n "$IN_LOOP_CALL" ] && [ "$IN_LOOP_CALL" -lt "$LOOP_UNINSTALL" ]; then
  pass "retry loop uninstalls the failed release after the evidence dump"
else
  fail "retry loop uninstalls the failed release after the evidence dump" \
    "the uninstall replaces the pods; it must run after dump_app_pod_diagnostics has captured them"
fi

# --- 3. The dump captures the previous (crashed) container instance ----------------

if grep -q -- "--previous --tail" "$WORKFLOW"; then
  pass "dump captures --previous container logs"
else
  fail "dump captures --previous container logs" \
    "the current instance's logs restart from scratch mid-CrashLoop; the crashed instance's logs are the --previous ones"
fi

# --- 4. The dump reads the entrypoint crash.log from the data PVC -------------------

if grep -q "crash.log" "$WORKFLOW"; then
  pass "workflow reads the entrypoint crash.log"
else
  fail "workflow reads the entrypoint crash.log" \
    "entrypoint.sh appends the crash line (which child exited, exit code) to \${DATABASE_PATH%/*}/crash.log on the data PVC; nothing reads it otherwise"
fi

if grep -q "kc-crash-log-reader" "$WORKFLOW"; then
  pass "crash.log read uses the one-off reader pod"
else
  fail "crash.log read uses the one-off reader pod" \
    "the crashing pod cannot be exec'd into mid-CrashLoop reliably; the PVC must be read from a one-off pod"
fi

# The reader must also capture capacity evidence: the 2026-12-07
# incident's crash.log went silent mid-crash-loop (last line
# WATCHDOG EXITED code=1 at 02:51:21Z, then nothing despite continued
# BackOff events) — the signature of a full PVC, where log_crash's
# append fails silently. ls/du/df on the mounted data dir is the only
# way to tell that from an OOM kill next run.
for CAPACITY_CMD in "ls -la /app/data" "du -sh /app/data" "df -h /app/data"; do
  if grep -q -- "$CAPACITY_CMD" "$WORKFLOW"; then
    pass "PVC reader captures capacity evidence: ${CAPACITY_CMD%% *}"
  else
    fail "PVC reader captures capacity evidence: ${CAPACITY_CMD%% *}" \
      "a silent crash.log is indistinguishable from a full PVC without listing/size/capacity output from the data volume"
  fi
done

# --- 5. The post-failure step still reads the PVC crash.log -------------------------

# Two reads exist (in-loop dump + job-level step): count them.
CRASH_READS=$(grep -c "kc-crash-log-reader" "$WORKFLOW")
if [ "$CRASH_READS" -ge 2 ]; then
  pass "job-level post-failure step also reads the PVC crash.log (${CRASH_READS} reads)"
else
  fail "job-level post-failure step also reads the PVC crash.log" \
    "found ${CRASH_READS} reader invocations, expected at least 2 (one in the in-loop dump, one in the post-failure step that runs after the uninstall; the PVCs survive it)"
fi

# --- 6. deploy_helm keeps the startupProbe override --------------------------------

if grep -q -- "--set startupProbe.failureThreshold=48" "$WORKFLOW"; then
  pass "deploy_helm sets startupProbe.failureThreshold=48"
else
  fail "deploy_helm sets startupProbe.failureThreshold=48" \
    "the chart's own values.yaml documents that this target (IBM VPC Block on vllm-d) can exceed the default 24x5s=120s startup budget; removing the override re-exposes the CrashLoopBackOff-on-slow-storage mode (#25398/#25399)"
fi

# --- 7. The runbook records the incident --------------------------------------------

for fact in "47728257257" "47736385298" "#25398" "#25399" "5cf31237"; do
  if grep -q "$fact" "$RUNBOOK"; then
    pass "runbook incident record pins: ${fact}"
  else
    fail "runbook incident record pins: ${fact}" \
      "the fact '${fact}' bounds the recorded 2026-12-07 both-images-crashed incident; restore it so the do-not-revert lesson is not relearned"
  fi
done

# --- 8. The runbook pins the do-not-revert rule -------------------------------------

if grep -q "Do not revert the source PR" "$RUNBOOK"; then
  pass "runbook pins the do-not-revert-on-image-crash-evidence rule"
else
  fail "runbook pins the do-not-revert-on-image-crash-evidence rule" \
    "both incident images crashed identically; a revert could not have fixed it, and the runbook must keep saying so"
fi

# --- 9. The runbooks README index row exists ----------------------------------------

if grep -q "build-deploy-crash-evidence.md" "$RB_INDEX"; then
  pass "runbooks README index has a row for the runbook"
else
  fail "runbooks README index has a row for the runbook" \
    "the index is the on-call entry point; a runbook not in the index is a runbook nobody finds"
fi

# --- 10. The docs/README.md index row exists ----------------------------------------

if grep -q "runbooks/build-deploy-crash-evidence.md" "$DOCS_INDEX"; then
  pass "docs/README.md index has a row for the runbook"
else
  fail "docs/README.md index has a row for the runbook" \
    "the docs-index-drift gate requires every file under docs/ to carry an index row; add it or the docs-index-drift suite fails"
fi

# --- 11. The runbook names this suite ------------------------------------------------

if grep -q "build-deploy-crash-evidence-drift.test.sh" "$RUNBOOK"; then
  pass "runbook names this suite as the drift guard"
else
  fail "runbook names this suite as its drift guard" \
    "the runbook's Detecting Drift Today section points operators at the automated check; keep the suite named"
fi

# --- 12. deploy_helm polls the rollout and dumps live pod status --------------------

LIVE_GROUP=$(awk -v start="$DEPLOY_START" -v end="$NEXT_FUNC" 'NR >= start && NR < end && /Live pod status/ {print NR; exit}' "$WORKFLOW")
if [ -n "$LIVE_GROUP" ]; then
  pass "deploy_helm dumps live pod status each not-ready cycle"
else
  fail "deploy_helm dumps live pod status each not-ready cycle" \
    "restartCount/lastState are visible only while the pods exist; without the live group the run shows one final Helm error, not the crash loop forming"
fi

if awk -v start="$DEPLOY_START" -v end="$NEXT_FUNC" 'NR >= start && NR < end && /kubectl rollout status/ {found=1} END {exit !found}' "$WORKFLOW"; then
  pass "deploy_helm decides readiness via kubectl rollout status"
else
  fail "deploy_helm decides readiness via kubectl rollout status" \
    "with --wait=false nothing else decides the attempt's success; the poll loop must ask the rollout"
fi

# --- 13. Crash-log reader pod names are per-call unique -------------------------------

# The dump runs after every failed attempt and the job-level post-failure
# step runs once more. All reads use the same `kubectl run` pod name, and
# the reads can be seconds apart (run #47750325424's events show two
# kc-crash-log-reader pods created 20s apart under the same name); a
# still-terminating reader makes the next `kubectl run` fail AlreadyExists,
# silently, behind the 2>/dev/null || true the dump wraps it in. The
# sequence suffix (CRASH_READER_SEQ) keeps each read's pod name unique.

READER_SEQ_USES=$(grep -c "kc-crash-log-reader-\${{ github.run_id }}-\$CRASH_READER_SEQ" "$WORKFLOW")
if [ "$READER_SEQ_USES" -ge 2 ]; then
  pass "crash-log reader pod names are per-call unique (${READER_SEQ_USES} reads)"
else
  fail "crash-log reader pod names are per-call unique" \
    "found ${READER_SEQ_USES} sequenced reader invocations, expected at least 2 (in-loop dump + post-failure step); the fixed kc-crash-log-reader-<run> name collides with a still-terminating reader pod and the read fails silently behind 2>/dev/null || true"
fi

if grep -q "CRASH_READER_SEQ=\$((CRASH_READER_SEQ + 1))" "$WORKFLOW"; then
  pass "reader sequence counter increments before each read"
else
  fail "reader sequence counter increments before each read" \
    "without the increment every read reuses the same pod name and the collision returns"
fi

summary
