#!/bin/bash
# scripts/__tests__/build-deploy-metadata-retry-drift.test.sh
#
# Drift tests pinning .github/workflows/build-deploy.yml's
# docker/metadata-action retry ladders (both the `build` job's and the
# `merge` job's "Extract metadata" steps).
#
# Why: on 2026-12-10, main push run #48496228666 failed the arm64 leg
# of the `build` job 25s in, at the "Extract metadata" step, with a
# bare `##[error]Server Error` (a GitHub API 5xx inside
# docker/metadata-action) while the amd64 twin on the same commit,
# same Dockerfile, succeeded (issues #25658 / #25659). No build step
# ever ran; the failure cost the whole main deploy for one transient
# API error on one matrix leg. The workflow already carried the exact
# retry shape needed for its build steps (429 backoff ladder); the
# metadata steps had none.
#
# These tests verify:
#   1. Both jobs' first metadata attempt is continue-on-error with id
#      meta1 (INVERSION: a bare id-meta step re-opens the single-5xx
#      failure mode).
#   2. Both jobs carry a backoff step gated on meta1's failure.
#   3. Both jobs carry a second metadata attempt gated on meta1's
#      failure, and the retry keeps the same pinned action SHA.
#   4. Both jobs carry a hard-fail step when both attempts fail, so a
#      persistent API outage still fails attributably instead of
#      silently proceeding with empty metadata.
#   5. The build steps' label inputs still read the metadata outputs
#      through the fallback chain (meta1 first, meta second), so the
#      retry cannot silently strip labels from the built image.
#
# Usage:
#   bash scripts/__tests__/build-deploy-metadata-retry-drift.test.sh
#
# Requirements: bash 4+, grep. No network, no test framework — same
# minimal built-in harness as the neighboring *.test.sh suites
# (mc-kind-e2e-download-retry-drift.test.sh, build-deploy-crash-evidence-drift.test.sh).

set -uo pipefail

# ============================================================================
# Test harness (same shape as mc-kind-e2e-download-retry-drift.test.sh)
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
# Locate the file under test
# ============================================================================

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORKFLOW="${REPO_ROOT}/.github/workflows/build-deploy.yml"

if [ ! -f "$WORKFLOW" ]; then
  echo "build-deploy-metadata-retry-drift: missing file under test: $WORKFLOW" >&2
  exit 1
fi

# Extract one job's step block: from the job's "steps:" line to the
# next top-level job key. $1 = job id (e.g. "build", "merge").
job_block() {
  awk -v job="^  $1:" '
    $0 ~ job { found = 1 }
    found && NR > 1 && /^  [a-z][a-zA-Z0-9-]*:$/ && $0 !~ job { exit }
    found { print }
  ' "$WORKFLOW"
}

BUILD_BLOCK="$(job_block build)"
MERGE_BLOCK="$(job_block merge)"

if [ -z "$BUILD_BLOCK" ] || [ -z "$MERGE_BLOCK" ]; then
  echo "build-deploy-metadata-retry-drift: could not locate build/merge jobs in $WORKFLOW" >&2
  exit 1
fi

# The pinned metadata-action SHA both attempts must use.
PINNED_METADATA_ACTION="docker/metadata-action@dc802804100637a589fabce1cb79ff13a1411302"

# ============================================================================
# Tests
# ============================================================================

# --- 1. First metadata attempt is continue-on-error with id meta1 -------

for name_block in "build:${BUILD_BLOCK}" "merge:${MERGE_BLOCK}"; do
  name="${name_block%%:*}"
  block="${name_block#*:}"
  first_meta="$(echo "$block" | awk '/- name: Extract metadata$/{found=1} found{print; if (/uses:/) exit}')"
  if echo "$first_meta" | grep -q "continue-on-error: true"; then
    pass "$name: first metadata attempt is continue-on-error"
  else
    fail "$name: first metadata attempt is continue-on-error" \
      "run #48496228666 lost the arm64 main deploy to one GitHub API 5xx inside docker/metadata-action; the first attempt must not fail the job outright"
  fi
  if echo "$first_meta" | grep -q "id: meta1"; then
    pass "$name: first metadata attempt carries id meta1"
  else
    fail "$name: first metadata attempt carries id meta1" \
      "the retry ladder and the fallback chain both address the first attempt by steps.meta1"
  fi
done

# --- 2. Backoff step gated on meta1 failure ------------------------------

for name_block in "build:${BUILD_BLOCK}" "merge:${MERGE_BLOCK}"; do
  name="${name_block%%:*}"
  block="${name_block#*:}"
  if echo "$block" | grep -A3 "Back off before metadata retry" | grep -q "steps.meta1.outcome == 'failure'"; then
    pass "$name: backoff step is gated on meta1 failure"
  else
    fail "$name: backoff step is gated on meta1 failure" \
      "an unconditional backoff burns 30s on every green run; the gate is the point"
  fi
done

# --- 3. Second metadata attempt gated on meta1 failure, same pin --------

for name_block in "build:${BUILD_BLOCK}" "merge:${MERGE_BLOCK}"; do
  name="${name_block%%:*}"
  block="${name_block#*:}"
  retry_meta="$(echo "$block" | awk '/- name: Extract metadata \(attempt 2\/2\)$/{found=1} found{print; if (/uses:/) exit}')"
  if [ -n "$retry_meta" ]; then
    pass "$name: second metadata attempt exists"
  else
    fail "$name: second metadata attempt exists" \
      "one 5xx must not cost the deploy; restore the retry step (see docs/runbooks/build-deploy-metadata-retry.md)"
  fi
  if echo "$retry_meta" | grep -q "if: steps.meta1.outcome == 'failure'"; then
    pass "$name: second metadata attempt is gated on meta1 failure"
  else
    fail "$name: second metadata attempt is gated on meta1 failure" \
      "running both attempts unconditionally doubles the API calls and overwrites the good first result"
  fi
  if echo "$retry_meta" | grep -q "${PINNED_METADATA_ACTION}"; then
    pass "$name: second metadata attempt keeps the pinned action SHA"
  else
    fail "$name: second metadata attempt keeps the pinned action SHA" \
      "the retry must use the same pinned metadata-action commit as the first attempt, not a floating tag"
  fi
done

# --- 4. Hard fail when both attempts fail --------------------------------

for name_block in "build:${BUILD_BLOCK}" "merge:${MERGE_BLOCK}"; do
  name="${name_block%%:*}"
  block="${name_block#*:}"
  fail_step="$(echo "$block" | grep -A5 "Fail on metadata extraction failure")"
  if echo "$fail_step" | grep -q "steps.meta1.outcome == 'failure' && steps.meta.outcome == 'failure'"; then
    pass "$name: hard-fail step covers both attempts failing"
  else
    fail "$name: hard-fail step covers both attempts failing" \
      "a persistent API outage must still fail the job attributably instead of proceeding with empty labels/tags"
  fi
  if echo "$fail_step" | grep -q "exit 1"; then
    pass "$name: hard-fail step exits nonzero"
  else
    fail "$name: hard-fail step exits nonzero" \
      "the step must exit 1, not just log, or the job continues with unlabelled images"
  fi
done

# --- 5. Build label inputs read the fallback chain ------------------------

for label_line in $(echo "$BUILD_BLOCK" | grep -n "labels:"); do
  :
done
if echo "$BUILD_BLOCK" | grep -q "labels: \${{ steps.meta1.outputs.labels || steps.meta.outputs.labels }}"; then
  pass "build: label inputs read meta1-then-meta fallback chain"
  build_label_refs="$(echo "$BUILD_BLOCK" | grep -c "steps.meta1.outputs.labels || steps.meta.outputs.labels")"
  if [ "$build_label_refs" -eq 3 ]; then
    pass "build: all three build attempts read the fallback chain"
  else
    fail "build: all three build attempts read the fallback chain" \
      "found ${build_label_refs} of 3 label lines using the chain; a bare steps.meta reference goes empty when the first attempt succeeded and the retry was skipped"
  fi
else
  fail "build: label inputs read meta1-then-meta fallback chain" \
    "when the first metadata attempt succeeds the id-meta retry is skipped, so a bare steps.meta.outputs.labels reference resolves empty and the image builds unlabelled"
fi

summary
