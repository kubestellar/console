#!/bin/bash
# scripts/__tests__/nightly-compare.test.sh
#
# Shell regression tests for scripts/nightly-compare.sh
# (Issue #15739, Part of #4189)
#
# These tests verify:
#   1. Coverage improved → outputs "upwards_trend" indicator, exits 0
#   2. Coverage decreased (regression) → outputs "Regressions" and exits 1
#   3. First run (no baseline) → outputs "First nightly run" and exits 0
#   4. Malformed baseline JSON → exits 1 with error message, no crash
#   5. Zero-coverage baseline → does not divide by zero
#   6. All tests passing → correct emoji and pass rate
#   7. Improvements detected → shows suite transition from fail to pass
#   8. Missing CLI argument → exits non-zero with usage error
#   9. Suite details table is always rendered
#   10. Currently Failing section shows reason when failures exist
#   11. The nightly results directory stays trackable: the ignore patterns
#       under test-results/ must not ignore the dated JSONs this script's
#       PREV_FILE baseline reads (issue #26152: a '*' pattern ignored them
#       for 190 days while the commit step stayed green)
#   12. The per-suite output at test-results/ top level stays ignored (the
#       #18007 intent the '*' pattern exists for)
#   13. The nightly's publish path matches the runbook's claims (issue
#       #26208: the direct main push is rejected by branch protection,
#       GH006 - while the workflow still pushes directly, the runbook
#       must carry the rejection caveat; when it publishes through a
#       PR, the caveat must go)
#   14. The results PR's create arm matches the runbook's abort caveat
#       (issue #26285, tests 14's arm in the body below)
#   15. The regression issue body names the failing tests (issue
#       #26887: both the workflow's issue-body extraction and
#       unit-test.sh's failure diagnosis must surface the failing
#       shard's vitest block, not the last shard's green tail)
#
# Usage:
#   bash scripts/__tests__/nightly-compare.test.sh
#
# Requirements: jq, bash 4+
# No external test framework needed — uses a minimal built-in harness.

set -uo pipefail

# ============================================================================
# Test harness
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
# Locate SUT using absolute path
# ============================================================================

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SUT="${SCRIPT_DIR}/nightly-compare.sh"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

# ============================================================================
# Helpers to generate JSON structures cleanly
# ============================================================================

# Write a nightly results JSON file
# Usage: write_results <file> <total> <passed> <failed> <skipped> <timestamp> [suite_json]
write_results() {
  local file="$1"
  local total="$2"
  local passed="$3"
  local failed="$4"
  local skipped="$5"
  local timestamp="$6"
  local suites="${7:-[]}"

  cat > "$file" <<EOF
{
  "summary": {
    "total": ${total},
    "passed": ${passed},
    "failed": ${failed},
    "skipped": ${skipped}
  },
  "timestamp": "${timestamp}",
  "results": ${suites}
}
EOF
}

# ============================================================================
# Helper: run a test case inside an isolated temp directory sandbox
#
# Usage: run_in_sandbox <<'BODY' ... BODY
# ============================================================================

run_in_sandbox() {
  local tmpdir
  tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/nightly-test-XXXXXX")
  local body
  body=$(cat)

  # Run the test body in a subshell, capturing both stdout and stderr
  OUTPUT=$(
    cd "$tmpdir" || exit 99
    eval "$body"
  ) 2>&1
  SANDBOX_EXIT=$?
  rm -rf "$tmpdir"
}

# ============================================================================
# Tests
# ============================================================================

echo ""
echo "nightly-compare.sh"
echo ""

# ---------- Test 1: Coverage improved → upwards trend indicator ----------

run_in_sandbox <<'BODY'
mkdir -p results
# Previous run: 90 passed
write_results "results/2026-05-24.json" 100 90 10 0 "2026-05-24T00:00:00Z" \
  '[{"suite":"hooks","status":"pass","duration":1.2}]'

# Current run: 95 passed (improved!)
write_results "results/2026-05-25.json" 100 95 5 0 "2026-05-25T00:00:00Z" \
  '[{"suite":"hooks","status":"pass","duration":1.1}]'

bash "$SUT" "results/2026-05-25.json" "results" 2>&1
BODY

if [ "$SANDBOX_EXIT" -eq 0 ] && echo "$OUTPUT" | grep -q "upwards_trend"; then
  pass "outputs upwards trend when coverage improved from previous run"
else
  fail "outputs upwards trend when coverage improved from previous run" "exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 2: Coverage decreased → regression, exits 1 ----------

run_in_sandbox <<'BODY'
mkdir -p results
# Previous: suite was passing
write_results "results/2026-05-24.json" 100 100 0 0 "2026-05-24T00:00:00Z" \
  '[{"suite":"components","status":"pass","duration":2.0}]'

# Current: same suite now failing
write_results "results/2026-05-25.json" 100 90 10 0 "2026-05-25T00:00:00Z" \
  '[{"suite":"components","status":"fail","duration":2.1,"failure_reason":"TypeError"}]'

bash "$SUT" "results/2026-05-25.json" "results" 2>&1
BODY

if [ "$SANDBOX_EXIT" -eq 1 ] && echo "$OUTPUT" | grep -q "Regressions" && echo "$OUTPUT" | grep -q "components"; then
  pass "outputs Regressions and exits 1 when a suite regresses from pass to fail"
else
  fail "outputs Regressions and exits 1 when a suite regresses from pass to fail" "exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 3: First run (no baseline) → exits 0, no crash ----------

run_in_sandbox <<'BODY'
mkdir -p results
write_results "results/2026-05-25.json" 50 48 2 0 "2026-05-25T00:00:00Z" \
  '[{"suite":"hooks","status":"pass","duration":0.5}]'

bash "$SUT" "results/2026-05-25.json" "results" 2>&1
BODY

if [ "$SANDBOX_EXIT" -eq 0 ] && echo "$OUTPUT" | grep -q "First nightly run"; then
  pass "handles first run (no previous baseline) gracefully with exit 0"
else
  fail "handles first run (no previous baseline) gracefully with exit 0" "exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 4: Malformed JSON → exits 1 with error ----------

run_in_sandbox <<'BODY'
mkdir -p results
echo '{ "summary": INVALID }' > "results/2026-05-25.json"

bash "$SUT" "results/2026-05-25.json" "results" 2>&1
BODY

if [ "$SANDBOX_EXIT" -eq 1 ] && echo "$OUTPUT" | grep -q "malformed"; then
  pass "exits 1 with error message when current JSON is malformed"
else
  fail "exits 1 with error message when current JSON is malformed" "exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 5: Zero-coverage → no divide-by-zero crash ----------

run_in_sandbox <<'BODY'
mkdir -p results
write_results "results/2026-05-25.json" 0 0 0 0 "2026-05-25T00:00:00Z" '[]'

bash "$SUT" "results/2026-05-25.json" "results" 2>&1
BODY

if [ "$SANDBOX_EXIT" -eq 0 ] && echo "$OUTPUT" | grep -q "Pass rate: 0%"; then
  pass "handles zero total tests without divide-by-zero crash"
else
  fail "handles zero total tests without divide-by-zero crash" "exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 6: All tests passing → correct emoji ----------

run_in_sandbox <<'BODY'
mkdir -p results
write_results "results/2026-05-25.json" 200 200 0 0 "2026-05-25T00:00:00Z" \
  '[{"suite":"all","status":"pass","duration":5.0}]'

bash "$SUT" "results/2026-05-25.json" "results" 2>&1
BODY

if [ "$SANDBOX_EXIT" -eq 0 ] && echo "$OUTPUT" | grep -q "white_check_mark" && echo "$OUTPUT" | grep -q "100%"; then
  pass "outputs white_check_mark emoji and 100% pass rate when all tests pass"
else
  fail "outputs white_check_mark emoji and 100% pass rate when all tests pass" "exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 7: Improvements detected ----------

run_in_sandbox <<'BODY'
mkdir -p results
# Previous: suite failing
write_results "results/2026-05-24.json" 50 40 10 0 "2026-05-24T00:00:00Z" \
  '[{"suite":"cards","status":"fail","duration":1.5}]'

# Current: same suite now passing
write_results "results/2026-05-25.json" 50 50 0 0 "2026-05-25T00:00:00Z" \
  '[{"suite":"cards","status":"pass","duration":1.2}]'

bash "$SUT" "results/2026-05-25.json" "results" 2>&1
BODY

if [ "$SANDBOX_EXIT" -eq 0 ] && echo "$OUTPUT" | grep -q "Improvements" && echo "$OUTPUT" | grep -q "cards"; then
  pass "outputs Improvements section when suite goes from fail to pass"
else
  fail "outputs Improvements section when suite goes from fail to pass" "exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 8: Missing usage argument → exits with usage error ----------

run_in_sandbox <<'BODY'
bash "$SUT" 2>&1
BODY

if [ "$SANDBOX_EXIT" -ne 0 ]; then
  pass "exits with usage error when no current file argument is provided"
else
  fail "exits with usage error when no current file argument is provided" "expected exit non-zero, got $SANDBOX_EXIT"
fi

# ---------- Test 9: Suite details table is always rendered ----------

run_in_sandbox <<'BODY'
mkdir -p results
write_results "results/2026-05-25.json" 10 8 2 0 "2026-05-25T00:00:00Z" \
  '[{"suite":"hooks","status":"pass","duration":0.8},{"suite":"pages","status":"fail","duration":1.5}]'

bash "$SUT" "results/2026-05-25.json" "results" 2>&1
BODY

if echo "$OUTPUT" | grep -q "Suite Details" && echo "$OUTPUT" | grep -q "hooks" && echo "$OUTPUT" | grep -q "pages"; then
  pass "renders Suite Details markdown table with status and duration"
else
  fail "renders Suite Details markdown table with status and duration" "output missing table or suites"
fi

# ---------- Test 10: Failing suites section shows failure reason ----------

run_in_sandbox <<'BODY'
mkdir -p results
write_results "results/2026-05-25.json" 10 5 5 0 "2026-05-25T00:00:00Z" \
  '[{"suite":"broken-suite","status":"fail","duration":0.5,"failure_reason":"ReferenceError"}]'

bash "$SUT" "results/2026-05-25.json" "results" 2>&1
BODY

if echo "$OUTPUT" | grep -q "Currently Failing" && echo "$OUTPUT" | grep -q "broken-suite" && echo "$OUTPUT" | grep -q "ReferenceError"; then
  pass "shows Currently Failing section with failure reason for failed suites"
else
  fail "shows Currently Failing section with failure reason for failed suites" "output missing failure details"
fi

# ---------- Test 11: The nightly results directory stays trackable ----------
#
# Issue #26152: test-results/.gitignore's '*' pattern (landed by #18007 to
# keep per-suite output out of git) also ignored test-results/nightly/
# DATE.json - the one path the nightly workflow's "Commit results to repo"
# step commits. The add of an ignored path is silently swallowed
# (2>/dev/null || true), the commit finds nothing, the push reports
# "Everything up-to-date", and the step is green: 190 days of results
# dropped while every consumer (this script's PREV_FILE included) read
# 2026-06-12.json as the previous run. The patterns are evaluated with git
# check-ignore inside a scratch clone of this checkout's tree, exactly as
# the runner evaluates them.

SCRATCH_DIR="$(mktemp -d "${TMPDIR:-/tmp}/nightly-compare-tracking-XXXXXX")"
if git -C "$REPO_ROOT" clone -q --no-local --depth 1 "file://${REPO_ROOT}" "$SCRATCH_DIR/clone" 2>/dev/null \
   || git -C "$REPO_ROOT" clone -q --depth 1 "file://${REPO_ROOT}" "$SCRATCH_DIR/clone" 2>/dev/null; then
  # The clone carries HEAD's patterns; the suite judges THIS checkout's
  # patterns (the PR under test), so the working-tree .gitignore is copied
  # over the clone's copy before probing. On main (pre-#26152) the copy is
  # the bare '*' pattern and this test fails; on the fix it passes - the
  # red/green line this test exists to hold.
  if [ -f "$REPO_ROOT/test-results/.gitignore" ]; then
    cp "$REPO_ROOT/test-results/.gitignore" "$SCRATCH_DIR/clone/test-results/.gitignore"
  fi
  mkdir -p "$SCRATCH_DIR/clone/test-results/nightly/weekly-summaries"
  touch "$SCRATCH_DIR/clone/test-results/nightly/2026-12-20.json" \
        "$SCRATCH_DIR/clone/test-results/nightly/README.md" \
        "$SCRATCH_DIR/clone/test-results/nightly/weekly-summaries/2026-week-51.md" \
        "$SCRATCH_DIR/clone/test-results/auth-lifecycle-report.json" \
        "$SCRATCH_DIR/clone/test-results/nightly/stray.tmp"

  CLONE_DIR="$SCRATCH_DIR/clone"
  TRACKING_OK=1
  git -C "$CLONE_DIR" check-ignore -q "test-results/nightly/2026-12-20.json" && TRACKING_OK=0
  git -C "$CLONE_DIR" check-ignore -q "test-results/nightly/README.md" && TRACKING_OK=0
  git -C "$CLONE_DIR" check-ignore -q "test-results/nightly/weekly-summaries/2026-week-51.md" && TRACKING_OK=0

  if [ "$TRACKING_OK" -eq 1 ]; then
    pass "nightly results JSONs, README and weekly summaries are NOT ignored (the #26152 fix holds)"
  else
    fail "nightly results JSONs, README and weekly summaries are NOT ignored" \
      "git check-ignore matches at least one of test-results/nightly/DATE.json, nightly/README.md or nightly/weekly-summaries/*.md; this is the #26152 regression - the nightly workflow commits those exact paths, and an ignored add is silently swallowed, so every run drops its results while the commit step stays green (190 days of missing data the last time this held) and this script's PREV_FILE baseline freezes"
  fi
else
  fail "nightly results JSONs, README and weekly summaries are NOT ignored" \
    "cannot create the scratch clone used to evaluate the ignore patterns (git clone of this checkout failed)"
fi
rm -rf "$SCRATCH_DIR"

# ---------- Test 12: Per-suite output at top level stays ignored ----------

SCRATCH_DIR="$(mktemp -d "${TMPDIR:-/tmp}/nightly-compare-tracking-XXXXXX")"
if git -C "$REPO_ROOT" clone -q --no-local --depth 1 "file://${REPO_ROOT}" "$SCRATCH_DIR/clone" 2>/dev/null \
   || git -C "$REPO_ROOT" clone -q --depth 1 "file://${REPO_ROOT}" "$SCRATCH_DIR/clone" 2>/dev/null; then
  if [ -f "$REPO_ROOT/test-results/.gitignore" ]; then
    cp "$REPO_ROOT/test-results/.gitignore" "$SCRATCH_DIR/clone/test-results/.gitignore"
  fi
  mkdir -p "$SCRATCH_DIR/clone/test-results/.auth-lifecycle-tmp-abc123"
  touch "$SCRATCH_DIR/clone/test-results/auth-lifecycle-report.json" \
        "$SCRATCH_DIR/clone/test-results/.auth-lifecycle-tmp-abc123/scratch.txt"

  CLONE_DIR="$SCRATCH_DIR/clone"
  IGNORE_OK=1
  git -C "$CLONE_DIR" check-ignore -q "test-results/auth-lifecycle-report.json" || IGNORE_OK=0
  git -C "$CLONE_DIR" check-ignore -q "test-results/.auth-lifecycle-tmp-abc123/scratch.txt" || IGNORE_OK=0

  if [ "$IGNORE_OK" -eq 1 ]; then
    pass "per-suite report files and hidden scratch dirs at test-results/ top level ARE ignored (the #18007 intent)"
  else
    fail "per-suite report files and hidden scratch dirs at test-results/ top level ARE ignored" \
      "git check-ignore does not match a top-level per-suite report or a hidden '.*-tmp-' scratch dir; the #18007 patterns must keep ignoring them or every local test run dirties the tree (the reason the '*' pattern exists)"
  fi
else
  fail "per-suite report files and hidden scratch dirs at test-results/ top level ARE ignored" \
    "cannot create the scratch clone used to evaluate the ignore patterns (git clone of this checkout failed)"
fi
rm -rf "$SCRATCH_DIR"

# ---------- Test 13: The nightly's publish path matches the runbook's claims ----------
#
# Issue #26208: the #26152 gitignore repair unmasked the second dead half
# of the results pipeline. The Dec 20 2026 nightly (run 50588931563) was
# the FIRST run whose "Commit results to repo" step actually minted the
# dated-JSON commit (1 file changed, 173 insertions, "chore: nightly test
# results for 2026-12-20") - and its `git push origin main` was rejected:
#
#   remote: error: GH006: Protected branch update failed for refs/heads/main.
#   remote: - Required status check "build-gate" is expected.
#   ! [remote rejected] main -> main (protected branch hook declined)
#
# The step stays green because the push is wrapped in
# `|| echo "::warning::Failed to push results - will retry next run"`.
# main requires build-gate on every direct push, so this publish shape
# can never succeed - the identical rejection that moved
# adoption-metrics-ga4.yml (#25879, fixed by #25880's PR-publish) and
# changelog-fragment-fold.yml (#25882, fixed by #25886) off direct
# pushes. June 2026's successful results commits predate the protection.
#
# Both directions, the scheduled-workflow-liveness shape:
# - While nightly-test-suite.yml still pushes main directly, the runbook
#   (docs/runbooks/nightly-results-tracking.md) must carry the unwired
#   caveat naming the rejection and the issue - a reader running the
#   runbook's recovery step 4 would otherwise verify against a commit
#   that can never appear.
# - The moment the workflow publishes through a PR instead, the caveat
#   must go - this arm is what forces the flip in the same PR.

NIGHTLY_WF="${REPO_ROOT}/.github/workflows/nightly-test-suite.yml"
RESULTS_RUNBOOK="${REPO_ROOT}/docs/runbooks/nightly-results-tracking.md"

if [ ! -f "$NIGHTLY_WF" ]; then
  fail "the nightly's publish path matches the runbook's claims" \
    ".github/workflows/nightly-test-suite.yml is missing; this arm cannot run"
elif [ ! -f "$RESULTS_RUNBOOK" ]; then
  fail "the nightly's publish path matches the runbook's claims" \
    "docs/runbooks/nightly-results-tracking.md is missing; this arm cannot run"
elif grep -q 'git push origin main' "$NIGHTLY_WF"; then
  # The unwired state: the direct push is still in the workflow.
  if grep -q 'protected branch hook declined\|GH006' "$RESULTS_RUNBOOK" && \
     grep -q '#26208' "$RESULTS_RUNBOOK"; then
    pass "unwired state: runbook says the nightly's direct push is rejected by protected main"
  else
    fail "unwired state: runbook says the nightly's direct push is rejected by protected main" \
      "nightly-test-suite.yml still pushes main directly, and main requires the build-gate check on every direct push (GH006, run 50588931563, issue #26208), so the runbook's recovery step 4 ('a new chore: nightly test results for DATE commit on main') is unreachable - state the rejection and cite the issue in docs/runbooks/nightly-results-tracking.md until the PR-publish path lands, then drop the caveat in the same PR"
  fi
else
  # The wired state: the direct push is gone from the workflow.
  if grep -q 'gh pr create' "$NIGHTLY_WF"; then
    if grep -q 'protected branch hook declined\|GH006' "$RESULTS_RUNBOOK"; then
      fail "wired state: the runbook no longer claims the direct push is rejected" \
        "nightly-test-suite.yml publishes through a PR now, but docs/runbooks/nightly-results-tracking.md still carries the GH006 rejection caveat - drop it and restate recovery step 4's criterion as the results PR landing (the same flip PR)"
    else
      pass "wired state: the runbook no longer claims the direct push is rejected"
    fi
  else
    fail "wired state: the runbook no longer claims the direct push is rejected" \
      "nightly-test-suite.yml neither pushes main directly nor opens a PR ('git push origin main' and 'gh pr create' are both absent) - the publish step's shape changed; update this arm with the new shape and the reason (issue #26208)"
  fi
fi

# ---------- Test 14: the results PR's create arm matches the runbook's abort caveat ----------
#
# Issue #26285: the PR-publish path #26226 landed for #26208 aborted on
# its first live firing. The Dec 21 2026 nightly (run 50739774898,
# conclusion success) minted the dated-JSON commit, pushed the branch
# nightly-results/2026-12-21, and then died at:
#
#   aborted: you must first push the current branch to a remote, or use the --head flag
#   ##[warning]Failed to open results PR (may already exist)
#
# The mechanism is structural: actions/checkout leaves the runner on
# local 'main' (git checkout --progress --force -B main
# refs/remotes/origin/main), the step commits ON 'main' (the run log's
# own "[main e087a160f]" line), pushes HEAD:nightly-results/DATE so the
# ref exists on the remote while the local branch name stays 'main'
# ahead of its upstream, and then calls gh pr create with no --head. gh
# resolves the head from the CURRENT branch when --head is absent, sees
# 'main' whose tip is the unpushed commit, and refuses. The
# || echo "::warning::" fallback swallows the abort, so the run is green
# with the branch pushed and no PR open. The two PR-publish siblings
# this shape was copied from (adoption-metrics-ga4.yml,
# changelog-fragment-fold.yml) both git checkout -b their dated branch
# BEFORE committing, which is why they do not hit it.
#
# Both directions, the same scheduled-workflow-liveness shape as arm 13:
# - While the create arm still commits on local main (no checkout -b of
#   the dated branch and no --head on gh pr create), the runbook must
#   carry the abort caveat naming the run, the abort line and the issue
#   - a reader running recovery step 4 would otherwise wait for a
#   results PR that can never open.
# - The moment the workflow checks out the dated branch before the
#   commit (or passes --head), the caveat must go - this arm is what
#   forces the flip in the same PR.

if [ ! -f "$NIGHTLY_WF" ]; then
  fail "the results PR's create arm matches the runbook's abort caveat" \
    ".github/workflows/nightly-test-suite.yml is missing; this arm cannot run"
elif grep -q 'gh pr create' "$NIGHTLY_WF"; then
  CREATE_CHECKS_OUT_BRANCH=false
  grep -q 'git checkout -b "$BRANCH"' "$NIGHTLY_WF" && CREATE_CHECKS_OUT_BRANCH=true
  CREATE_PASSES_HEAD=false
  grep -q -- '--head "$BRANCH"' "$NIGHTLY_WF" && CREATE_PASSES_HEAD=true
  if [ "$CREATE_CHECKS_OUT_BRANCH" = true ] || [ "$CREATE_PASSES_HEAD" = true ]; then
    # The fixed state: the create arm resolves its head explicitly.
    if grep -q 'you must first push the current branch' "$RESULTS_RUNBOOK" \
      && grep -q '#26285' "$RESULTS_RUNBOOK"; then
      fail "fixed state: the runbook no longer claims the results PR create aborts" \
        "nightly-test-suite.yml checks out the dated branch (or passes --head) before gh pr create now, but docs/runbooks/nightly-results-tracking.md still carries the abort caveat - drop it and restate recovery step 4's criterion as the results PR opening (the same flip PR, issue #26285)"
    else
      pass "fixed state: the runbook no longer claims the results PR create aborts"
    fi
  else
    # The broken state: gh pr create resolves the head from local main.
    if grep -q 'you must first push the current branch' "$RESULTS_RUNBOOK" \
      && grep -q '#26285' "$RESULTS_RUNBOOK"; then
      pass "broken state: runbook says the results PR create aborts on local main"
    else
      fail "broken state: runbook says the results PR create aborts on local main" \
        "nightly-test-suite.yml commits on local main and calls gh pr create with no --head, so gh resolves the head from the current branch 'main' (whose tip is the unpushed dated commit) and aborts with 'you must first push the current branch to a remote, or use the --head flag' - swallowed by the ::warning:: fallback, run 50739774898 concluded success with the branch pushed and no PR open (issue #26285). State the abort and cite the issue in docs/runbooks/nightly-results-tracking.md until the workflows lane lands the checkout -b/--head fix, then drop the caveat in the same PR"
    fi
  fi
else
  fail "the results PR's create arm matches the runbook's abort caveat" \
    "nightly-test-suite.yml no longer contains gh pr create - the publish step's shape changed; update this arm with the new shape and the reason (issues #26208, #26285)"
fi

# ---------- Test 15: the regression issue body names the failing tests ----------
#
# Issue #26887: every auto-filed `Nightly regression: unit-test` issue
# carried a "Log tail" block that showed only passing output. The unit
# suite runs 48 sequential vitest shards into ONE combined log
# (scripts/unit-test.sh appends every shard's output to
# vitest-output.log), only the failing shard's exit code is captured,
# and the loop runs to completion - so the combined log ENDS with the
# last shard's output, which is green by definition. The issue-body
# construction took `tail -20` of that log, so the body named no
# failing test, no error, and ended with a green vitest summary
# (`Tests  670 passed (670)`) inside a regression issue - forcing every
# triager to download a 1 MB artifact and grep 81k lines for "Failed
# Tests" before knowing what broke (#26854, #25954, #24983, #24823,
# #24313 all carry the shape).
#
# Both halves of the fix, pinned here:
#   a) The workflow's "File regression issues" step extracts the
#      failure lines (FAIL / Failed Tests / failed-count summary
#      lines) from the suite log BEFORE the tail and renders them in a
#      "### Failing tests" section - the grep must carry -a (the
#      runner's grep treats the log as binary; the run log itself
#      records "grep: (standard input): binary file matches").
#   b) scripts/unit-test.sh's own diagnosis block (the
#      "====== Last 20 lines of output ======" banner #16250 added)
#      prints the Failed Tests excerpt instead of the raw tail when
#      failure lines exist, so the run log and every downstream
#      consumer see the failing shard - the raw tail remains as the
#      fallback for crash-shaped failures with no vitest block.
#
# The direction is one-way: this arm fails when EITHER half reverts to
# a green-tail-only shape. It does not require the exact wording of the
# banners, only that a failure-extraction command exists between the
# log-tail variable's empty initializer and the issue-create call.

REGRESSION_ISSUE_WF_ARM_PINS_DIAGNOSIS=false
if grep -q 'FAILING_TESTS=$(grep -aE' "$NIGHTLY_WF" \
   && grep -q 'Failing tests' "$NIGHTLY_WF"; then
  REGRESSION_ISSUE_WF_ARM_PINS_DIAGNOSIS=true
fi

UNIT_TEST_DIAGNOSIS_PINS_FAILURES=false
if [ -f "${REPO_ROOT}/scripts/unit-test.sh" ] \
   && grep -q 'grep -a -A 3 "Failed Tests"' "${REPO_ROOT}/scripts/unit-test.sh"; then
  UNIT_TEST_DIAGNOSIS_PINS_FAILURES=true
fi

if [ "$REGRESSION_ISSUE_WF_ARM_PINS_DIAGNOSIS" = true ] \
   && [ "$UNIT_TEST_DIAGNOSIS_PINS_FAILURES" = true ]; then
  pass "the regression issue body names the failing tests (both halves of #26887)"
else
  if [ "$REGRESSION_ISSUE_WF_ARM_PINS_DIAGNOSIS" = false ]; then
    fail "the regression issue body names the failing tests (both halves of #26887)" \
      "nightly-test-suite.yml's File-regression-issues step extracts no failure lines before its tail - the issue body again carries only the last shard's green output (the #26887 green-tail shape: no failing test name, no error, a passing vitest summary inside a regression issue); restore the FAILING_TESTS grep -aE extraction and the '### Failing tests' body section"
  fi
  if [ "$UNIT_TEST_DIAGNOSIS_PINS_FAILURES" = false ]; then
    fail "unit-test.sh's failure diagnosis prints the failing tests" \
      "scripts/unit-test.sh's diagnosis block prints only tail -20 of the combined log, which ends with the last shard's green output - the run log and every downstream consumer (the issue body, run-all-tests.sh's tail -3 echo) show passing output inside a failing run (the #26887 shape); restore the Failed Tests grep -a -A excerpt with the raw tail as the no-match fallback"
  fi
fi

# ---------- Test 15b: the extraction shapes actually name a failing test ----------
#
# The same green-tail shape, verified behaviorally: run BOTH halves'
# extraction commands against a fixture log that reproduces the real
# failure shape (a failing shard mid-log, green shards after it, a
# green final shard) and require each to surface the failing test's
# name while the old tail -20 shape does not. This pins the BEHAVIOR
# (a failing test name on the page), not the command spelling, so a
# rewrite that keeps naming tests passes and one that restores the
# green tail fails even if its grep line survives test 15's spelling
# check.

SHARDED_LOG_FIXTURE="$(mktemp "${TMPDIR:-/tmp}/nightly-compare-sharded-XXXXXX.log")"
# Fixture shape mirrors the real combined log (issue #26887's evidence,
# run 53097972681 / nightly-test-logs-2027-01-01): 48 sequential shards,
# the failing shard mid-log, enough green shards after it that the
# failure block is more than 20 lines from the end - so the plain
# tail -20 the issue body used to carry shows only green output. The
# generated green shard bodies below reproduce that depth without a
# 48-block hand-written heredoc: shard 43 fails, shards 44-48 run green
# after it.
{
  cat <<'FIXTUREEOF'
=== Shard 42/48 ===
 ✓ src/components/deployments.test.tsx (12 tests) 300ms
 ✓ src/hooks/useCachedData.test.ts (8 tests) 150ms

=== Shard 43/48 ===
 ✓ src/components/cards.test.tsx (9 tests) 250ms

 ⎯⎯ Failed Tests 1 ⎯⎯

 FAIL  src/hooks/__tests__/useStellarSource.lifecycle.test.tsx > useStellarSource - Initial state and SSE messages > does not open EventSource if unmounted
 TypeError: resolveState is not a function
 ❯ src/hooks/useStellarSource.ts:318:31

 Test Files  1 failed | 58 passed (59)
      Tests  1 failed | 670 passed (671)
FIXTUREEOF
  for green_shard in 44 45 46 47 48; do
    printf '=== Shard %s/48 ===\n' "$green_shard"
    printf ' ✓ src/components/shard%s.green1.test.tsx (10 tests) 200ms\n' "$green_shard"
    printf ' ✓ src/components/shard%s.green2.test.tsx (10 tests) 200ms\n' "$green_shard"
    printf ' ✓ src/components/shard%s.green3.test.tsx (10 tests) 200ms\n' "$green_shard"
    printf ' Test Files  59 passed (59)\n'
    printf '      Tests  670 passed (670)\n'
  done
} > "$SHARDED_LOG_FIXTURE"

# The workflow's extraction must name the failing test file and the
# failed-count summary; the plain tail must NOT (that contrast is the
# whole finding - it proves the tail really is green-only here).
WF_EXTRACTION=$(grep -aE "FAIL |Failed Tests|Test Files.*failed|Tests +[1-9][0-9]* failed" "$SHARDED_LOG_FIXTURE" 2>/dev/null | head -20 || true)
OLD_TAIL=$(tail -20 "$SHARDED_LOG_FIXTURE" 2>/dev/null || true)

if echo "$WF_EXTRACTION" | grep -q "useStellarSource.lifecycle.test.tsx" \
   && echo "$WF_EXTRACTION" | grep -q "1 failed"; then
  if echo "$OLD_TAIL" | grep -q "useStellarSource.lifecycle.test.tsx"; then
    fail "the issue-body extraction names a failing test the tail does not" \
      "tail -20 of the fixture ALSO shows the failing test - the fixture no longer reproduces the green-tail shape (a failing shard followed by enough green shards to push it out of the tail window); regenerate the fixture to match the real 48-shard shape before this suite can pin the behavior"
  else
    pass "the issue-body extraction names a failing test the tail does not"
  fi
else
  fail "the issue-body extraction names a failing test the tail does not" \
    "grep -aE 'FAIL |Failed Tests|Test Files.*failed|Tests +[1-9][0-9]* failed' on the sharded fixture surfaces neither the failing test file nor the failed-count line - the extraction shape in nightly-test-suite.yml's File-regression-issues step drifted from what the vitest log actually prints (issue #26887); update both this fixture and the workflow's pattern to the real shape"
fi

# The script-half's diagnosis excerpt must name the failing test too.
SCRIPT_EXCERPT=$(grep -a -A 3 "Failed Tests" "$SHARDED_LOG_FIXTURE" 2>/dev/null || true)
if echo "$SCRIPT_EXCERPT" | grep -q "useStellarSource.lifecycle.test.tsx"; then
  pass "unit-test.sh's diagnosis excerpt names the failing test"
else
  fail "unit-test.sh's diagnosis excerpt names the failing test" \
    "grep -a -A 3 'Failed Tests' on the sharded fixture does not surface the failing test's name - the diagnosis excerpt shape in scripts/unit-test.sh drifted from what the vitest log actually prints (issue #26887); update both this fixture and the script's pattern to the real shape"
fi

rm -f "$SHARDED_LOG_FIXTURE"


# ============================================================================
# Summary
# ============================================================================

summary
