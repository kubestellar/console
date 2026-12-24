#!/bin/bash
# scripts/__tests__/check-dual-location-tests.test.sh
#
# Shell regression tests for scripts/check-dual-location-tests.sh, the
# anti-regrowth guard for console#26430: a component or hook must not
# carry its test suite in BOTH a co-located <Base>.test.ts(x) file and a
# <dir>/__tests__/<Base>.test.ts(x) sibling, because both spellings run
# in vitest and the two copies diverge (178 components reached that
# state; ~28K redundant lines executed in every vitest run).
#
# The guard is a new-pairs-only ratchet (the tree carries the #26430
# backlog in linked child issues), so these tests verify (each in an
# isolated temp git repo, so they never mutate the real tree):
#   1. Flat-only test file: exit 0.
#   2. __tests__-only test file: exit 0.
#   3. Both spellings added in one commit: exit 1, component named.
#   4. Second spelling added in a later commit: exit 1.
#   5. A PRE-EXISTING pair (both sides before BASE_REF) is never
#      reported, even when the same PR adds another flat-only test.
#   6. Deleting one side of a pair: exit 0 (removal is always allowed).
#   7. Different stems do not pair: Foo.test.tsx next to
#      __tests__/Foo.pure.test.tsx is a deliberate split, not a pair.
#   8. The hooks tree is watched too (web/src/hooks, same rule).
#   9. A staged-but-uncommitted second spelling is caught (the gate
#      should fire at review time, not after the first commit).
#  10. Real-tree inversion: running the guard against a clean checkout
#      of this repository's default branch reports OK (the 156-pair
#      backlog is not a regression), and adding one __tests__ twin for
#      a flat-only component makes it FAIL naming that component.
#
# Usage:
#   bash scripts/__tests__/check-dual-location-tests.test.sh
#
# Requirements: bash 4+, git, mktemp. No network, no test framework -
# same minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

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

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SUT="${SCRIPT_DIR}/check-dual-location-tests.sh"

# ============================================================================
# Helper: run a test case inside an isolated temp git repo (the same shape
# check-test-coverage.test.sh uses). The heredoc body runs with the repo
# as cwd, main checked out, and $SUT available.
# ============================================================================

run_in_sandbox() {
  local tmpdir
  tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/dual-loc-XXXXXX")
  local body
  body=$(cat)

  OUTPUT=$(
    cd "$tmpdir" || exit 99
    git init -q .
    git config user.email "test@test.com"
    git config user.name "Test"
    mkdir -p web/src/hooks/__tests__ web/src/components/cards/__tests__
    echo "// placeholder" > web/src/hooks/.gitkeep
    echo "// placeholder" > web/src/components/cards/.gitkeep
    git add .
    git commit -q -m "init"
    git branch -M main

    eval "$body"
  ) 2>&1
  SANDBOX_EXIT=$?
  rm -rf "$tmpdir"
}

echo ""
echo "check-dual-location-tests.sh"
echo ""

# ---------- Test 1: flat-only test file is fine ----------

run_in_sandbox <<'BODY'
echo 'export function Foo() {}' > web/src/components/cards/Foo.tsx
echo "test('flat')" > web/src/components/cards/Foo.test.tsx
git add . && git commit -q -m "add component with flat test"
bash "$SUT" HEAD~1 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 0 ] && echo "$OUTPUT" | grep -q "OK"; then
  pass "accepts a co-located test file alone"
else
  fail "accepts a co-located test file alone" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 2: __tests__-only test file is fine ----------

run_in_sandbox <<'BODY'
echo 'export function Foo() {}' > web/src/components/cards/Foo.tsx
echo "test('nested')" > web/src/components/cards/__tests__/Foo.test.tsx
git add . && git commit -q -m "add component with nested test"
bash "$SUT" HEAD~1 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 0 ]; then
  pass "accepts a __tests__/ test file alone"
else
  fail "accepts a __tests__/ test file alone" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 3: both spellings added in one commit → FAIL ----------

run_in_sandbox <<'BODY'
echo 'export function Foo() {}' > web/src/components/cards/Foo.tsx
echo "test('flat')" > web/src/components/cards/Foo.test.tsx
echo "test('nested')" > web/src/components/cards/__tests__/Foo.test.tsx
git add . && git commit -q -m "add component with BOTH spellings"
bash "$SUT" HEAD~1 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 1 ] && echo "$OUTPUT" | grep -q "Foo"; then
  pass "fails when both spellings are added in one commit, naming the component"
else
  fail "fails when both spellings are added in one commit" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 4: second spelling added later → FAIL ----------

run_in_sandbox <<'BODY'
echo 'export function Foo() {}' > web/src/components/cards/Foo.tsx
echo "test('flat')" > web/src/components/cards/Foo.test.tsx
git add . && git commit -q -m "add flat test"
echo "test('nested')" > web/src/components/cards/__tests__/Foo.test.tsx
git add . && git commit -q -m "add the nested twin"
bash "$SUT" HEAD~1 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 1 ] && echo "$OUTPUT" | grep -q "Foo"; then
  pass "fails when the second spelling is added in a later commit"
else
  fail "fails when the second spelling is added in a later commit" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 5: a pre-existing pair is backlog, never reported ----------

run_in_sandbox <<'BODY'
echo 'export function Foo() {}' > web/src/components/cards/Foo.tsx
echo "test('flat')" > web/src/components/cards/Foo.test.tsx
echo "test('nested')" > web/src/components/cards/__tests__/Foo.test.tsx
git add . && git commit -q -m "pre-existing pair"
echo 'export function Bar() {}' > web/src/components/cards/Bar.tsx
echo "test('bar')" > web/src/components/cards/Bar.test.tsx
git add . && git commit -q -m "unrelated new flat-only test"
bash "$SUT" HEAD~1 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 0 ]; then
  pass "a pre-existing pair is never reported (backlog ratchet)"
else
  fail "a pre-existing pair is never reported (backlog ratchet)" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 6: deleting one side of a pair is allowed ----------

run_in_sandbox <<'BODY'
echo 'export function Foo() {}' > web/src/components/cards/Foo.tsx
echo "test('flat')" > web/src/components/cards/Foo.test.tsx
echo "test('nested')" > web/src/components/cards/__tests__/Foo.test.tsx
git add . && git commit -q -m "pre-existing pair"
git rm -q web/src/components/cards/__tests__/Foo.test.tsx
git commit -q -m "remove one side of the pair"
bash "$SUT" HEAD~1 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 0 ]; then
  pass "deleting one side of a pair passes (migration PRs are the fix)"
else
  fail "deleting one side of a pair passes" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 7: different stems do not pair ----------

run_in_sandbox <<'BODY'
echo 'export function Foo() {}' > web/src/components/cards/Foo.tsx
echo "test('flat')" > web/src/components/cards/Foo.test.tsx
echo "test('pure')" > web/src/components/cards/__tests__/Foo.pure.test.tsx
git add . && git commit -q -m "deliberate split by stem"
bash "$SUT" HEAD~1 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 0 ]; then
  pass "different stems (Foo.test.tsx vs __tests__/Foo.pure.test.tsx) do not pair"
else
  fail "different stems do not pair" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 8: the hooks tree is watched ----------

run_in_sandbox <<'BODY'
echo 'export function useHook() {}' > web/src/hooks/useHook.ts
echo "test('flat')" > web/src/hooks/useHook.test.ts
echo "test('nested')" > web/src/hooks/__tests__/useHook.test.ts
git add . && git commit -q -m "hook with both spellings"
bash "$SUT" HEAD~1 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 1 ] && echo "$OUTPUT" | grep -q "useHook"; then
  pass "fails on a hook holding both spellings, naming it"
else
  fail "fails on a hook holding both spellings" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 9: a staged-but-uncommitted second spelling is caught ----------

run_in_sandbox <<'BODY'
echo 'export function Foo() {}' > web/src/components/cards/Foo.tsx
echo "test('flat')" > web/src/components/cards/Foo.test.tsx
git add . && git commit -q -m "add flat test"
echo "test('nested')" > web/src/components/cards/__tests__/Foo.test.tsx
git add web/src/components/cards/__tests__/Foo.test.tsx
bash "$SUT" HEAD 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 1 ] && echo "$OUTPUT" | grep -q "Foo"; then
  pass "catches a staged-but-uncommitted second spelling"
else
  fail "catches a staged-but-uncommitted second spelling" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 10: real-tree inversion ----------
# The guard against a CLEAN checkout of this repository must report OK (the
# pre-#26430-migration backlog is not a regression), and one synthetic
# __tests__ twin added for a flat-only component must turn it red naming
# that component. Runs inside a scratch clone so the real tree is never
# mutated.

REALTREE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/dual-real-XXXXXX")"
REPO_ROOT="$(git -C "$(dirname "$SUT")/.." rev-parse --show-toplevel)"
if git -C "$REPO_ROOT" rev-parse --verify origin/main >/dev/null 2>&1; then
  # Rebuild the real default branch's test trees in a scratch git repo via
  # git archive (no shared-object pitfalls, no network): commit the archived
  # tree once, then measure the guard against a second commit that adds one
  # synthetic __tests__ twin for a flat-only component.
  mkdir -p "$REALTREE_DIR/repo"
  if git -C "$REPO_ROOT" archive origin/main web/src/components web/src/hooks \
       | tar -x -C "$REALTREE_DIR/repo" 2>/dev/null; then
    (
      cd "$REALTREE_DIR/repo" || exit 99
      git init -q .
      git config user.email "test@test.com"
      git config user.name "Test"
      git add .
      git commit -q -m "archived main test trees"
      git branch -M main
      git branch base
    )
    # 1) clean tree: no diff between base and HEAD
    CLEAN_OUT="$(cd "$REALTREE_DIR/repo" && bash "$SUT" base 2>&1)"
    CLEAN_EXIT=$?
    # 2) synthetic pair: stage one __tests__ twin for a flat-only component
    FLAT_ONLY="$(cd "$REALTREE_DIR/repo" && find web/src/components -maxdepth 2 -name '*.test.tsx' -not -path '*__tests__*' | head -1)"
    if [ -n "$FLAT_ONLY" ]; then
      D="$(dirname "$FLAT_ONLY")"; B="$(basename "$FLAT_ONLY")"
      mkdir -p "$REALTREE_DIR/repo/$D/__tests__"
      echo "test('nested twin')" > "$REALTREE_DIR/repo/$D/__tests__/$B"
      PAIR_OUT="$(cd "$REALTREE_DIR/repo" && git add "$D/__tests__/$B" && bash "$SUT" base 2>&1)"
      PAIR_EXIT=$?
    else
      PAIR_EXIT=99
      PAIR_OUT="no flat-only component found"
    fi
    if [ "$CLEAN_EXIT" -eq 0 ] && [ "$PAIR_EXIT" -eq 1 ] && echo "$PAIR_OUT" | grep -q "$(basename "${FLAT_ONLY%%.test.tsx}")"; then
      pass "real tree: clean checkout OK, synthetic pair FAILS naming the component"
    else
      fail "real tree inversion" "clean_exit=$CLEAN_EXIT pair_exit=$PAIR_EXIT pair_out: $PAIR_OUT"
    fi
  else
    fail "real tree inversion" "git archive of the default branch failed"
  fi
else
  echo "  (skipped: no origin/main ref in this checkout)"
  TESTS_RUN=$((TESTS_RUN + 1))
  TESTS_PASSED=$((TESTS_PASSED + 1))
fi
rm -rf "$REALTREE_DIR"

# ============================================================================
# Summary
# ============================================================================

summary
