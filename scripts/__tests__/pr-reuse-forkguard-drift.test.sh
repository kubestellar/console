#!/bin/bash
# scripts/__tests__/pr-reuse-forkguard-drift.test.sh
#
# Drift guard pinning the fork guard on every PR-reuse probe that feeds a
# force-push (kubestellar/console#25996, the security fix landed from the
# sec-check finding on the #25908 reuse arm).
#
# Why: the changelog-fragment-fold and adoption-metrics-ga4 workflows
# reuse their own still-open PR by listing every open PR in the
# repository, selecting the lowest-numbered one whose head ref name starts
# with a fixed prefix, then force-pushing onto that branch name in THIS
# repository with the workflow's contents:write credential. `gh pr list`
# returns fork PRs too, and a fork PR's head ref name is entirely
# attacker-chosen: without a filter, anyone can fork this public repo,
# open a PR from a spoofed branch name on the prefix, and steer the next
# scheduled run's force-push onto it - creating a spoofed branch in this
# repository, misdirecting the genuine fold/refresh cycle (no genuine PR
# is ever opened, so the changelog discipline silently stops working
# while every run reports success), and holding their PR open to be
# re-selected on every run. The runbook's manual probe was blind the same
# way, so an operator following it during an incident would confirm "no
# fold PR open" while a spoofed one holds the prefix.
#
# The guard: each probe projects isCrossRepository and selects only
# same-repository PRs (`select(.isCrossRepository == false)`) before
# matching the head ref prefix. These tests fail if the guard drifts out
# of either workflow, out of the runbook's manual probe, or is weakened
# to a form that no longer excludes fork PRs:
#
#   1. every workflow that carries the probe shape (a `gh pr list` whose
#      jq selects on `headRefName | startswith(...)` feeding a
# `--force` push) projects isCrossRepository AND selects it false -
#      source-driven, so a NEW paste of the shape cannot land unguarded
#      (the #1543/#25598 inline-drift class, watched here for the
#      guardless form specifically);
#   2. the changelog-fragment-fold probe keeps the changelog/fold-
#      prefix and the adoption-metrics-ga4 probe keeps the
#      adoption-metrics/refresh- prefix (the guard must not narrow the
#      reuse away entirely - the anti-"a pull request for this branch
#      already exists" purpose stands);
#   3. the runbook's manual probe (docs/runbooks/changelog-fragment-fold.md)
#      filters fork PRs the same way, so operator guidance cannot
#      diverge from the guarded code;
#   4. the runbook's LIVE paragraph records the same-repository select
#      as part of the probe's contract.
#
# Usage:
#   bash scripts/__tests__/pr-reuse-forkguard-drift.test.sh
#
# Requirements: bash 4+, grep. No network, no repo mutation.

set -uo pipefail

TESTS_RUN=0
TESTS_PASSED=0
TESTS_FAILED=0

pass() {
  TESTS_RUN=$((TESTS_RUN + 1))
  TESTS_PASSED=$((TESTS_PASSED + 1))
  echo "  ✓ $1"
}

fail() {
  TESTS_RUN=$((TESTS_RUN + 1))
  TESTS_FAILED=$((TESTS_FAILED + 1))
  echo "  ✗ $1"
  echo "    → $2"
}

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORKFLOWS_DIR="$ROOT/.github/workflows"
RUNBOOK="$ROOT/docs/runbooks/changelog-fragment-fold.md"

if [ ! -d "$WORKFLOWS_DIR" ]; then
  echo "pr-reuse-forkguard-drift.test.sh: no .github/workflows at $WORKFLOWS_DIR" >&2
  exit 2
fi
if [ ! -f "$RUNBOOK" ]; then
  echo "pr-reuse-forkguard-drift.test.sh: runbook not found at $RUNBOOK" >&2
  exit 2
fi

echo ""
echo "pr-reuse-forkguard (PR-reuse probes vs fork-spoof contract)"
echo ""

# Case 1: every probe-shaped workflow carries the fork guard. The shape:
# a gh pr list selecting on headRefName startswith(...) in a file that
# also force-pushes. Compiled *.lock.yml artifacts are exempt (gh-aw
# regenerates them from sources; the inline-drift gate carries the same
# exemption).
unguarded=""
probed=""
for f in "$WORKFLOWS_DIR"/*.yml; do
  case "$(basename "$f")" in
    *.lock.yml) continue ;;
  esac
  if grep -q 'gh pr list' "$f" 2>/dev/null \
    && grep -q 'headRefName | startswith' "$f" 2>/dev/null \
    && grep -q -- '--force' "$f" 2>/dev/null; then
    probed="$probed $(basename "$f")"
    if ! grep -q -- '--json number,headRefName,isCrossRepository' "$f" 2>/dev/null \
      || ! grep -q 'select(.isCrossRepository == false)' "$f" 2>/dev/null; then
      unguarded="$unguarded $(basename "$f")"
    fi
  fi
done
if [ -n "$probed" ] && [ -z "$unguarded" ]; then
  pass "every PR-reuse probe workflow ($probed ) projects and selects isCrossRepository"
elif [ -z "$probed" ]; then
  fail "no PR-reuse probe workflow found at all" \
    "the reuse arm was removed or reshaped; update this suite and the runbook together in the same PR"
else
  fail "PR-reuse probe without the fork guard found in:$unguarded" \
    "each probe must project isCrossRepository and select it false before matching the head-ref prefix; a fork PR's head ref name is attacker-chosen and would steer the workflow's force-push (kubestellar/console#25996)"
fi

# Case 2: the two known probes keep their prefixes (the reuse purpose).
FOLD_WF="$WORKFLOWS_DIR/changelog-fragment-fold.yml"
METRICS_WF="$WORKFLOWS_DIR/adoption-metrics-ga4.yml"
if grep -q 'startswith("changelog/fold-")' "$FOLD_WF" 2>/dev/null; then
  pass "the fold probe still matches the changelog/fold- prefix"
else
  fail "the fold workflow no longer matches the changelog/fold- prefix" \
    "the reuse exists to stop 'a pull request for this branch already exists' failures; a prefix change must update the runbook record and these pins together"
fi
if grep -q 'startswith("adoption-metrics/refresh-")' "$METRICS_WF" 2>/dev/null; then
  pass "the refresh probe still matches the adoption-metrics/refresh- prefix"
else
  fail "the adoption-metrics workflow no longer matches the adoption-metrics/refresh- prefix" \
    "the reuse exists to stop 'a pull request for this branch already exists' failures; a prefix change must update the runbook record and these pins together"
fi

# Case 3: the runbook's manual probe filters fork PRs the same way.
if grep -q 'select(.isCrossRepository == false)' "$RUNBOOK"; then
  pass "the runbook's manual probe filters fork PRs out"
else
  fail "the runbook's manual probe lost its isCrossRepository == false select" \
    "an unfiltered manual probe confirms 'no fold PR open' while a spoofed fork PR holds the prefix; restore the same-repository select (kubestellar/console#25996)"
fi

# Case 4: the runbook's LIVE paragraph records the fork guard as part of
# the probe's contract (the paragraph an operator reads first).
if grep -q 'isCrossRepository == false' "$RUNBOOK" \
  && grep -qE 'the #25996|fork guard' "$RUNBOOK"; then
  pass "the runbook's LIVE paragraph records the same-repository select"
else
  fail "the runbook's LIVE paragraph no longer records the fork guard" \
    "the probe contract description and the guarded code must not diverge; flip the paragraph and this pin in the same PR"
fi

echo ""
if [ "$TESTS_FAILED" -ne 0 ]; then
  echo "✗ $TESTS_FAILED of $TESTS_RUN drift checks failed"
  exit 1
fi
echo "✓ $TESTS_RUN drift checks passed"
