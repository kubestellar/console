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
#   1. The workflow defines dump_app_pod_diagnostics and the retry loop
#      calls it after each failed deploy_helm attempt (INVERSION:
#      deleting the call re-opens the blind spot the runbook documents).
#   2. The call happens before recover_release — after it the pods are
#      already replaced, which was the whole defect.
#   3. The dump captures the --previous container instance's logs (the
#      crashed instance, not just the current one).
#   4. The dump reads the entrypoint crash.log from the data PVC (the
#      post-mortem path that survives pod deletion).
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

# --- 1. The dump function is defined and called per failed attempt -------------------

if grep -q "dump_app_pod_diagnostics()" "$WORKFLOW"; then
  pass "workflow defines dump_app_pod_diagnostics"
else
  fail "workflow defines dump_app_pod_diagnostics" \
    "without the function the deploy failure leaves only the Helm error line; restore it (see docs/runbooks/build-deploy-crash-evidence.md)"
fi

CALL_LINE=$(grep -n "dump_app_pod_diagnostics$" "$WORKFLOW" | grep -v "()" | head -1 | cut -d: -f1)
if [ -n "$CALL_LINE" ]; then
  pass "retry loop calls dump_app_pod_diagnostics"
else
  fail "retry loop calls dump_app_pod_diagnostics" \
    "the function exists but the retry loop never calls it; the call must follow dump_migration_hook_diagnostics on every failed attempt"
fi

# --- 2. The dump runs BEFORE recover_release in the retry loop ----------------------

if [ -n "$CALL_LINE" ]; then
  # Find the first recover_release call after the dump call: the retry
  # loop's recovery arm. If a recover_release line appears between the
  # dump call and the loop end without the dump having run first, the
  # evidence is already gone.
  RECOVER_AFTER=$(awk -v start="$CALL_LINE" 'NR > start && /recover_release$/ {print NR; exit}' "$WORKFLOW")
  if [ -n "$RECOVER_AFTER" ]; then
    pass "dump_app_pod_diagnostics runs before recover_release"
  else
    fail "dump_app_pod_diagnostics runs before recover_release" \
      "recover_release uninstalls and replaces the pods; the dump must run before it inside the retry loop"
  fi
else
  fail "dump_app_pod_diagnostics runs before recover_release" "cannot verify ordering without the call site (test 1 failed)"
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
  fail "runbook names this suite as the drift guard" \
    "the runbook's Detecting Drift Today section points operators at the automated check; keep the suite named"
fi

summary
