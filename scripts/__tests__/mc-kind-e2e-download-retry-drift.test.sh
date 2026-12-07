#!/bin/bash
# scripts/__tests__/mc-kind-e2e-download-retry-drift.test.sh
#
# Drift tests pinning .github/workflows/mission-control-kind-e2e.yml's
# kind/kubectl download retry loops and
# docs/runbooks/mc-kind-e2e-download-retry.md to the behavior they
# describe.
#
# Why: on 2026-12-07, nightly run #47753462263 failed the kubectl
# install step with curl exit 35 "TLS connect error: unexpected eof
# while reading" from https://dl.k8s.io (issue #25414) after ten
# straight green nightly runs. The step was a bare `curl -sSL` with no
# retry, so one dropped TLS connection cost a 40-minute nightly E2E
# slot that had already built the frontend and both Go binaries. The
# downloads are not the thing under test; the SHA256 pins already
# guarantee the right bytes arrive.
#
# These tests verify:
#   1. Both install steps wrap the curl in a retry loop (INVERSION:
#      removing the loop re-opens the single-connection failure mode).
#   2. Both curls keep --retry and --retry-all-errors so curl itself
#      re-attempts transient transport errors inside one attempt.
#   3. Both curls keep --connect-timeout so a hung connection cannot
#      burn the whole 60-minute job budget.
#   4. The SHA256 pins are still verified after download (the retry
#      must not weaken the supply-chain check).
#   5. The runbook exists and names the incident run and issue.
#   6. The runbooks README index has a row for the runbook.
#   7. The docs/README.md index has a row for the runbook.
#   8. The runbook names this suite as its drift guard.
#
# Usage:
#   bash scripts/__tests__/mc-kind-e2e-download-retry-drift.test.sh
#
# Requirements: bash 4+, grep. No network, no test framework — same
# minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as build-deploy-crash-evidence-drift.test.sh)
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

# ============================================================================
# Locate the files under test
# ============================================================================

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORKFLOW="${REPO_ROOT}/.github/workflows/mission-control-kind-e2e.yml"
RUNBOOK="${REPO_ROOT}/docs/runbooks/mc-kind-e2e-download-retry.md"
RB_INDEX="${REPO_ROOT}/docs/runbooks/README.md"
DOCS_INDEX="${REPO_ROOT}/docs/README.md"

for f in "$WORKFLOW" "$RUNBOOK" "$RB_INDEX" "$DOCS_INDEX"; do
  if [ ! -f "$f" ]; then
    echo "mc-kind-e2e-download-retry-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# Extract one install step's run block: from the step's `name:` line to
# the version-print line that ends it ("kind version" /
# "kubectl version --client"). The block must include everything the
# step runs, including the SHA256 constant and the retry loop that
# precede the URL line.
# $1 = step name (e.g. "Install kind CLI")
# $2 = URL fragment (e.g. "kind-linux-amd64", "bin/linux/amd64/kubectl")
# $3 = version-print line that ends the step (e.g. "kind version")
step_block() {
  awk -v step="^      - name: $1\$" -v url="$2" -v end="$3" '
    $0 ~ step { found = 1 }
    found { print }
    found && $0 ~ ("^          " end "$") { exit }
  ' "$WORKFLOW"
}

KIND_BLOCK="$(step_block 'Install kind CLI' 'kind-linux-amd64' 'kind version')"
KUBECTL_BLOCK="$(step_block 'Install kubectl' 'bin/linux/amd64/kubectl' 'kubectl version --client')"

# ============================================================================
# Tests
# ============================================================================

# --- 1. Both install steps retry the download ---------------------------

for name_url in "kind:${KIND_BLOCK}" "kubectl:${KUBECTL_BLOCK}"; do
  name="${name_url%%:*}"
  block="${name_url#*:}"
  if echo "$block" | grep -q "for attempt in"; then
    pass "${name} download runs in a retry loop"
  else
    fail "${name} download runs in a retry loop" \
      "run #47753462263 lost a nightly to one dropped TLS connection (curl exit 35); restore the for-attempt loop (see docs/runbooks/mc-kind-e2e-download-retry.md)"
  fi
done

# --- 2. curl itself retries transient transport errors ------------------

for name_url in "kind:${KIND_BLOCK}" "kubectl:${KUBECTL_BLOCK}"; do
  name="${name_url%%:*}"
  block="${name_url#*:}"
  if echo "$block" | grep -q -- "--retry"; then
    pass "${name} curl keeps --retry"
  else
    fail "${name} curl keeps --retry" \
      "the loop only re-attempts after curl gives up; --retry (with --retry-all-errors) covers transient transport errors inside one attempt"
  fi
  if echo "$block" | grep -q -- "--retry-all-errors"; then
    pass "${name} curl keeps --retry-all-errors"
  else
    fail "${name} curl keeps --retry-all-errors" \
      "without it curl treats exit 35 (TLS connect error) as non-transient and does not re-attempt"
  fi
done

# --- 3. A hung connection cannot eat the job budget ---------------------

for name_url in "kind:${KIND_BLOCK}" "kubectl:${KUBECTL_BLOCK}"; do
  name="${name_url%%:*}"
  block="${name_url#*:}"
  if echo "$block" | grep -q -- "--connect-timeout"; then
    pass "${name} curl keeps --connect-timeout"
  else
    fail "${name} curl keeps --connect-timeout" \
      "a stalled connection with no --connect-timeout can burn the 60-minute job timeout before the retry loop ever runs"
  fi
done

# --- 4. The SHA256 pin still guards the download ------------------------

for name_url in "kind:${KIND_BLOCK}" "kubectl:${KUBECTL_BLOCK}"; do
  name="${name_url%%:*}"
  block="${name_url#*:}"
  if echo "$block" | grep -q "sha256sum --check"; then
    pass "${name} download still verified with sha256sum"
  else
    fail "${name} download still verified with sha256sum" \
      "the retry loop must not weaken the supply-chain pin (#20490); the check runs after download regardless of which attempt succeeded"
  fi
done

# --- 5. The runbook exists and names the incident -----------------------

if grep -q "47753462263" "$RUNBOOK" && grep -q "25414" "$RUNBOOK"; then
  pass "runbook names incident run #47753462263 and issue #25414"
else
  fail "runbook names incident run #47753462263 and issue #25414" \
    "docs/runbooks/mc-kind-e2e-download-retry.md must keep the evidence linking the retry loops to the failure that motivated them"
fi

if grep -q "curl: (35)" "$RUNBOOK" || grep -q "TLS connect error" "$RUNBOOK"; then
  pass "runbook quotes the curl exit 35 signature"
else
  fail "runbook quotes the curl exit 35 signature" \
    "the signature is what distinguishes this transient network failure from a bad URL or a bad SHA256 pin"
fi

# --- 6. The runbooks README index has a row -----------------------------

if grep -q "mc-kind-e2e-download-retry.md" "$RB_INDEX"; then
  pass "docs/runbooks/README.md indexes the runbook"
else
  fail "docs/runbooks/README.md indexes the runbook" \
    "an unindexed runbook is undiscoverable; add the row (see docs/runbooks/README.md)"
fi

# --- 7. The docs/README.md index has a row ------------------------------

if grep -q "mc-kind-e2e-download-retry" "$DOCS_INDEX"; then
  pass "docs/README.md indexes the runbook"
else
  fail "docs/README.md indexes the runbook" \
    "docs/README.md covers the docs/ tree (enforced by docs-index-drift); add the row"
fi

# --- 8. The runbook names this suite as its drift guard -----------------

if grep -q "mc-kind-e2e-download-retry-drift.test.sh" "$RUNBOOK"; then
  pass "runbook names its drift guard"
else
  fail "runbook names its drift guard" \
    "the runbook must point at this suite so a future revert of the retry loop fails CI with the runbook link"
fi

summary
