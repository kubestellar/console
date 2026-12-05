#!/bin/bash
# scripts/__tests__/deploy-checksum-drift.test.sh
#
# Drift tests pinning deploy.sh.sha256 to the deploy.sh it claims to
# verify, and docs/runbooks/deploy-checksum-no-alert.md (plus its
# docs/runbooks/README.md index row) to the failure-reporting behavior
# the runbook describes.
#
# Why: through 2026-09-11..2026-12-05, deploy.sh.sha256 was stale for 84
# days. Run 34622531462 (the push that landed #23281's deploy.sh change)
# failed with a git push rejection (fetch first) BEFORE the workflow's
# "Create issue on failure" step existed (that step landed 2026-10-07 in
# #24055), so no deploy-checksum-failure issue was ever filed; the
# workflow is path-filtered on deploy.sh, deploy.sh did not change again,
# and no later run regenerated the checksum. Every user following the
# documented curl | sha256sum -c | bash verification path in deploy.sh's
# header got "deploy.sh: FAILED" for the whole window. Verified live on
# 2026-12-05: main's deploy.sh hashed to dc7e9923... while
# deploy.sh.sha256 still recorded 5e021f2f... (the pre-#23271 value).
#
# The committed-state check below is the piece the workflow-side alert
# cannot provide: an if: failure() step only fires on runs that fail
# after it exists, so a stale checksum left by an earlier failure has no
# detector until deploy.sh changes again. This suite fails in exactly
# that state, independent of any workflow run.
#
# These tests verify:
#   1. deploy.sh.sha256 matches sha256sum of the committed deploy.sh
#      (the core drift guard).
#   2. The recorded filename is exactly "deploy.sh" (a regenerated
#      checksum naming another file would verify nothing).
#   3. The runbook exists, keeps its RESOLVED-with-backfill current
#      status, and records the 84-day incident (failed run id, the
#      four-week alert-timing gap, the stale/expected hashes).
#   4. The runbook keeps the timing-blind-spot warning (an if: failure()
#      alert cannot cover a failure that predates it).
#   5. The runbook names this suite as the committed-state guard.
#   6. The runbooks README index row exists for this runbook.
#   7. deploy.sh's header still documents the verification path the
#      checksum serves (the path whose breakage is the whole impact).
#   8. INVERSION: the workflow keeps its if: failure() step and the
#      issues: write permission that files the tracking issue; if either
#      is removed, the runbook's "Fixed" status claim must be reverted in
#      the same change.
#
# Usage:
#   bash scripts/__tests__/deploy-checksum-drift.test.sh
#
# Requirements: bash 4+, coreutils sha256sum, grep. No network, no test
# framework — same minimal built-in harness as the neighboring *.test.sh
# suites.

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
DEPLOY_SH="${REPO_ROOT}/deploy.sh"
CHECKSUM_FILE="${REPO_ROOT}/deploy.sh.sha256"
RUNBOOK="${REPO_ROOT}/docs/runbooks/deploy-checksum-no-alert.md"
RB_INDEX="${REPO_ROOT}/docs/runbooks/README.md"
WORKFLOW="${REPO_ROOT}/.github/workflows/deploy-checksum.yml"

for f in "$DEPLOY_SH" "$CHECKSUM_FILE" "$RUNBOOK" "$RB_INDEX" "$WORKFLOW"; do
  if [ ! -f "$f" ]; then
    echo "deploy-checksum-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Tests
# ============================================================================

# --- 1. The committed checksum matches the committed script ------------------------

ACTUAL_HASH=$(sha256sum "$DEPLOY_SH" | awk '{print $1}')
RECORDED_HASH=$(awk 'NR==1 {print $1}' "$CHECKSUM_FILE")

if [ -n "$ACTUAL_HASH" ] && [ "$ACTUAL_HASH" = "$RECORDED_HASH" ]; then
  pass "deploy.sh.sha256 matches sha256sum of the committed deploy.sh"
else
  fail "deploy.sh.sha256 matches sha256sum of the committed deploy.sh" \
    "deploy.sh hashes to ${ACTUAL_HASH:-<empty>} but deploy.sh.sha256 records ${RECORDED_HASH:-<empty>}; the documented curl | sha256sum -c verification path fails for every user. Regenerate with: sha256sum deploy.sh > deploy.sh.sha256 (see docs/runbooks/deploy-checksum-no-alert.md)"
fi

# --- 2. The checksum names the file it verifies ------------------------------------

RECORDED_NAME=$(awk 'NR==1 {print $2}' "$CHECKSUM_FILE")
if [ "$RECORDED_NAME" = "deploy.sh" ]; then
  pass "deploy.sh.sha256 records the filename deploy.sh"
else
  fail "deploy.sh.sha256 records the filename deploy.sh" \
    "the checksum line names '${RECORDED_NAME:-<empty>}' — sha256sum -c run from a checkout would not match any file; the file must be recorded as exactly 'deploy.sh'"
fi

# --- 3. The runbook records the 84-day incident ------------------------------------

for fact in "34622531462" "2026-09-11" "2026-12-05" "dc7e9923" "5e021f2f" "84 days"; do
  if grep -q "$fact" "$RUNBOOK"; then
    pass "runbook incident record pins: ${fact}"
  else
    fail "runbook incident record pins: ${fact}" \
      "the fact '${fact}' bounds the recorded 2026-09-11..2026-12-05 stale-checksum incident (failed run id, window, both hashes); restore it so the blind-spot lesson is not relearned"
  fi
done

if grep -q "backfill repair" "$RUNBOOK"; then
  pass "runbook current status names the backfill repair"
else
  fail "runbook current status names the backfill repair" \
    "the status header must distinguish the landed alert (2026-10-07) from the 2026-12-05 checksum backfill; a bare 'Fixed' reads as if no drift was left behind"
fi

# --- 4. The timing blind spot is documented ----------------------------------------

if grep -q "only fires on a run that fails AFTER it exists\|only covers failures from runs that started after" "$RUNBOOK"; then
  pass "runbook documents the if: failure() timing blind spot"
else
  fail "runbook documents the if: failure() timing blind spot" \
    "an if: failure() alert step cannot file an issue for a failure that predates it; the runbook must keep this constraint so a green Actions tab is not read as 'no drift'"
fi

# --- 5. This suite is named as the committed-state guard ---------------------------

if grep -q "deploy-checksum-drift.test.sh" "$RUNBOOK"; then
  pass "runbook names this suite as the committed-state drift guard"
else
  fail "runbook names this suite as the committed-state drift guard" \
    "the runbook's Detecting Drift Today section points operators at the automated check; keep the suite named"
fi

# --- 6. The runbooks README index row exists ---------------------------------------

if grep -q "deploy-checksum-no-alert.md" "$RB_INDEX"; then
  pass "runbooks README index has a row for the runbook"
else
  fail "runbooks README index has a row for the runbook" \
    "the index is the on-call entry point; a runbook not in the index is a runbook nobody finds"
fi

# --- 7. deploy.sh still documents the verification path ----------------------------

if grep -q "sha256sum -c deploy.sh.sha256" "$DEPLOY_SH"; then
  pass "deploy.sh header documents the verification path the checksum serves"
else
  fail "deploy.sh header documents the verification path the checksum serves" \
    "the documented curl | sha256sum -c | bash path is the entire user impact of a stale checksum; if the path changed, update this suite and the runbook in the same change"
fi

# --- 8. INVERSION: workflow alert state and runbook claim move together ------------

if grep -q "if: failure()" "$WORKFLOW" && grep -q "issues: write" "$WORKFLOW"; then
  if grep -q "self-contained .if: failure(). step" "$RUNBOOK"; then
    pass "runbook's Fixed claim matches the workflow's failure-alert step"
  else
    fail "runbook's Fixed claim matches the workflow's failure-alert step" \
      "the workflow still has its if: failure() step and issues: write, but the runbook no longer claims the alert; restore the claim or re-describe the current shape"
  fi
else
  if grep -q "RESOLVED" "$RUNBOOK"; then
    fail "runbook's RESOLVED claim matches the workflow's failure-alert step" \
      "the workflow lost its if: failure() step or issues: write permission, but the runbook still claims the alert exists; revert the status to unresolved in the same change"
  else
    pass "runbook no longer claims a failure alert the workflow lacks"
  fi
fi

summary
