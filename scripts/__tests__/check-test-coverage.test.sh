#!/bin/bash
# scripts/__tests__/check-test-coverage.test.sh
#
# Shell regression tests for scripts/check-test-coverage.sh
# (Issue #15739, Part of #4189)
#
# These tests verify:
#   1. All source files have corresponding test files → exits 0 with gap_count=0
#   2. New source file without test → exits 0 (informational) with gap_count>0 and filename in report
#   3. Component file without test → gap counted correctly
#   4. Co-located test file accepted (ComponentName.test.tsx alongside source)
#   5. Generated/skip-worthy files (index, types, constants, etc.) excluded
#   6. Test/spec files not flagged as untested sources
#   7. Script always exits 0 (informational only)
#   8. Markdown report has proper structure when gaps exist
#   9. Clean success report when all covered
#
# Usage:
#   bash scripts/__tests__/check-test-coverage.test.sh
#
# Requirements: git, bash 4+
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
# Locate the script under test (SUT) using an absolute path
# ============================================================================

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SUT="${SCRIPT_DIR}/check-test-coverage.sh"

# Per-suite dir for the reports the SUT writes (one per sandboxed test, so
# assertions can read them after run_in_sandbox deletes its sandbox).
SUITE_TMPDIR="$(mktemp -d "${TMPDIR:-/tmp}/cov-suite-XXXXXX")"
SUITE_SEQ=0
trap 'rm -rf "$SUITE_TMPDIR"' EXIT

# ============================================================================
# Helper: run a test case inside an isolated temp git repo
#
# Usage: run_in_sandbox <<'BODY' ... BODY
#
# Inside the heredoc body you can use:
#   - All standard git/bash commands
#   - $SUT (absolute path to the script under test)
#   - web/src/hooks/ and web/src/components/ directories (pre-created)
#   - "exit N" to signal test result: 0=pass, non-zero=fail
#
# The function captures stdout and stderr from the subshell as OUTPUT.
# ============================================================================

run_in_sandbox() {
  local tmpdir
  tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/cov-test-XXXXXX")
  local body
  body=$(cat)  # read heredoc from stdin

  # Point the SUT at a suite-local report path (exported: the SUT runs as
  # a child bash). The SUT default is the shared /tmp/test-coverage-gaps.md,
  # which collides between concurrent checkouts on a shared runner (two
  # builds of this repo on one host would otherwise delete and overwrite
  # each other's report mid-run); this suite runs in the shared build-gate
  # job, so the report lives under the suite's own mktemp dir (outliving
  # the sandbox, since assertions read it after run_in_sandbox returns)
  # and every report read below uses it.
  export TEST_COVERAGE_REPORT="$SUITE_TMPDIR/report-$SUITE_SEQ.md"
  SUITE_SEQ=$((SUITE_SEQ + 1))
  rm -f "$TEST_COVERAGE_REPORT"

  # Run the test body in a subshell so cd never leaks, capturing both stdout and stderr
  OUTPUT=$(
    cd "$tmpdir" || exit 99
    git init -q .
    git config user.email "test@test.com"
    git config user.name "Test"

    # Seed the repo with required directory structure
    mkdir -p web/src/hooks/__tests__ web/src/components/cards/__tests__
    echo "// placeholder" > web/src/hooks/.gitkeep
    echo "// placeholder" > web/src/components/cards/.gitkeep
    git add .
    git commit -q -m "init"
    git branch -M main

    # Execute the test body
    eval "$body"
  ) 2>&1
  SANDBOX_EXIT=$?
  rm -rf "$tmpdir"
}

# ============================================================================
# Tests
# ============================================================================

echo ""
echo "check-test-coverage.sh"
echo ""

# ---------- Test 1: All files have tests → gap_count=0 ----------

run_in_sandbox <<'BODY'
echo "export function useFoo() {}" > web/src/hooks/useFoo.ts
echo "test('useFoo')" > web/src/hooks/__tests__/useFoo.test.ts
git add . && git commit -q -m "add hook with test"
bash "$SUT" "HEAD~1" 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 0 ] && echo "$OUTPUT" | grep -q "gap_count=0"; then
  pass "reports gap_count=0 when all new source files have matching tests"
else
  fail "reports gap_count=0 when all new source files have matching tests" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 2: Missing test file → gap reported ----------

run_in_sandbox <<'BODY'
echo "export function useBar() {}" > web/src/hooks/useBar.ts
git add . && git commit -q -m "add hook without test"
bash "$SUT" "HEAD~1" 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 0 ] && echo "$OUTPUT" | grep -q "gap_count=1"; then
  # Verify the report mentions the file
  if [ -f "$TEST_COVERAGE_REPORT" ] && grep -q "useBar" "$TEST_COVERAGE_REPORT"; then
    pass "reports gap_count>0 and filename when source file has no test"
  else
    fail "reports gap_count>0 and filename when source file has no test" "report does not mention useBar"
  fi
else
  fail "reports gap_count>0 and filename when source file has no test" "got exit=$SANDBOX_EXIT, output: $OUTPUT"
fi

# ---------- Test 3: Component file without test → gap reported ----------

run_in_sandbox <<'BODY'
echo "export function MyCard() {}" > web/src/components/cards/MyCard.tsx
git add . && git commit -q -m "add component without test"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=1"; then
  if [ -f "$TEST_COVERAGE_REPORT" ] && grep -q "MyCard" "$TEST_COVERAGE_REPORT"; then
    pass "reports component gap when new .tsx has no test"
  else
    fail "reports component gap when new .tsx has no test" "report does not mention MyCard"
  fi
else
  fail "reports component gap when new .tsx has no test" "expected gap_count=1, output: $OUTPUT"
fi

# ---------- Test 4: Co-located test file is also accepted ----------

run_in_sandbox <<'BODY'
echo "export function Widget() {}" > web/src/components/cards/Widget.tsx
echo "test('Widget')" > web/src/components/cards/Widget.test.tsx
git add . && git commit -q -m "add component with co-located test"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=0"; then
  pass "accepts co-located test file (ComponentName.test.tsx alongside source)"
else
  fail "accepts co-located test file (ComponentName.test.tsx alongside source)" "expected gap_count=0, output: $OUTPUT"
fi

# ---------- Test 5: Generated/skipped files are excluded ----------

run_in_sandbox <<'BODY'
for name in index types constants demoData demo mocks fixtures stories; do
  echo "// auto" > "web/src/hooks/${name}.ts"
done
git add . && git commit -q -m "add skip-worthy files"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=0"; then
  pass "excludes index.ts, types.ts, constants.ts, demoData.ts from gap count"
else
  fail "excludes index.ts, types.ts, constants.ts, demoData.ts from gap count" "expected gap_count=0, output: $OUTPUT"
fi

# ---------- Test 6: Test/spec files not flagged ----------

run_in_sandbox <<'BODY'
echo "test('x')" > web/src/hooks/useSomething.test.ts
echo "test('x')" > web/src/components/cards/MyCard.spec.tsx
git add . && git commit -q -m "add test files only"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=0"; then
  pass "does not flag .test.ts or .spec.ts files as untested sources"
else
  fail "does not flag .test.ts or .spec.ts files as untested sources" "expected gap_count=0, output: $OUTPUT"
fi

# ---------- Test 7: Script always exits 0 ----------

run_in_sandbox <<'BODY'
echo "export function useUntested() {}" > web/src/hooks/useUntested.ts
git add . && git commit -q -m "add untested hook"
bash "$SUT" "HEAD~1" > /dev/null 2>&1
BODY
if [ "$SANDBOX_EXIT" -eq 0 ]; then
  pass "always exits 0 even when gaps exist (informational only)"
else
  fail "always exits 0 even when gaps exist (informational only)" "expected exit 0, got $SANDBOX_EXIT"
fi

# ---------- Test 8: Report has markdown structure ----------

run_in_sandbox <<'BODY'
echo "export function useMissing() {}" > web/src/hooks/useMissing.ts
git add . && git commit -q -m "add missing hook"
bash "$SUT" "HEAD~1" > /dev/null 2>&1
BODY
if [ -f "$TEST_COVERAGE_REPORT" ] && grep -q "Test Coverage Gaps" "$TEST_COVERAGE_REPORT" && grep -q "Suggested test location" "$TEST_COVERAGE_REPORT"; then
  pass "generates valid markdown report with table headers when gaps exist"
else
  fail "generates valid markdown report with table headers when gaps exist" "report missing expected markdown structure"
fi

# ---------- Test 9: Clean report when all covered ----------

run_in_sandbox <<'BODY'
echo "export function useGood() {}" > web/src/hooks/useGood.ts
echo "test('useGood')" > web/src/hooks/__tests__/useGood.test.ts
git add . && git commit -q -m "covered hook"
bash "$SUT" "HEAD~1" > /dev/null 2>&1
BODY
if [ -f "$TEST_COVERAGE_REPORT" ] && grep -q "Test Coverage Check" "$TEST_COVERAGE_REPORT" && grep -q "All new source files" "$TEST_COVERAGE_REPORT"; then
  pass "generates success markdown when no gaps"
else
  fail "generates success markdown when no gaps" "report should show success message"
fi

# ---------- Test 10: Hook in a SUBDIRECTORY of web/src/hooks/ is scanned ----------

# The hooks scan regex only matched direct children of web/src/hooks/
# ("^${HOOKS_DIR}/[^/]+\.ts$"), so a hook added under one of the six real
# subdirectories (mcp/, version/, useCachedData/, useIntoto/, useMarketplace/,
# globalFilters/) escaped the gate with a false "all covered" green, while
# the same file at the top level was flagged. The components scan already
# matched at any depth. These tests pin the subdirectory behavior.

run_in_sandbox <<'BODY'
mkdir -p web/src/hooks/version
echo "export function useSubFeature() {}" > web/src/hooks/version/useSubFeature.ts
git add . && git commit -q -m "add hook in subdirectory without test"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=1"; then
  if [ -f "$TEST_COVERAGE_REPORT" ] && grep -q "useSubFeature" "$TEST_COVERAGE_REPORT"; then
    pass "reports gap when a hook in a web/src/hooks/ subdirectory has no test"
  else
    fail "reports gap when a hook in a web/src/hooks/ subdirectory has no test" "report does not mention useSubFeature"
  fi
else
  fail "reports gap when a hook in a web/src/hooks/ subdirectory has no test" "expected gap_count=1, output: $OUTPUT"
fi

# ---------- Test 11: Subdirectory hook WITH test in its __tests__/ dir → covered ----------

run_in_sandbox <<'BODY'
mkdir -p web/src/hooks/mcp/__tests__
echo "export function useCoveredSub() {}" > web/src/hooks/mcp/useCoveredSub.ts
echo "test('useCoveredSub')" > web/src/hooks/mcp/__tests__/useCoveredSub.pure.test.ts
git add . && git commit -q -m "add subdirectory hook with test"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=0"; then
  pass "accepts test in the subdirectory's own __tests__/ dir (any suffix)"
else
  fail "accepts test in the subdirectory's own __tests__/ dir (any suffix)" "expected gap_count=0, output: $OUTPUT"
fi

# ---------- Test 12: Subdirectory hook with co-located test → covered ----------

run_in_sandbox <<'BODY'
mkdir -p web/src/hooks/version
echo "export function useCoLocatedSub() {}" > web/src/hooks/version/useCoLocatedSub.ts
echo "test('useCoLocatedSub')" > web/src/hooks/version/useCoLocatedSub.test.ts
git add . && git commit -q -m "add subdirectory hook with co-located test"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=0"; then
  pass "accepts co-located test next to a subdirectory hook"
else
  fail "accepts co-located test next to a subdirectory hook" "expected gap_count=0, output: $OUTPUT"
fi

# ---------- Test 13: Skip-listed basenames still skipped in subdirectories ----------

run_in_sandbox <<'BODY'
mkdir -p web/src/hooks/mcp
echo "// auto" > web/src/hooks/mcp/types.ts
echo "// auto" > web/src/hooks/mcp/index.ts
git add . && git commit -q -m "add skip-worthy subdirectory files"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=0"; then
  pass "excludes skip-listed basenames (types, index) in subdirectories"
else
  fail "excludes skip-listed basenames (types, index) in subdirectories" "expected gap_count=0, output: $OUTPUT"
fi

# ---------- Test 14: __tests__ helper files in subdirectories are not flagged ----------

run_in_sandbox <<'BODY'
mkdir -p web/src/hooks/mcp/__tests__
echo "// helper" > web/src/hooks/mcp/__tests__/someHelper.ts
git add . && git commit -q -m "add helper under __tests__"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=0"; then
  pass "does not flag non-test files under a subdirectory's __tests__/ as untested sources"
else
  fail "does not flag non-test files under a subdirectory's __tests__/ as untested sources" "expected gap_count=0, output: $OUTPUT"
fi

# ---------- Test 15: Report suggests the subdirectory's own __tests__/ location ----------

run_in_sandbox <<'BODY'
mkdir -p web/src/hooks/useCachedData
echo "export function useDeepFetch() {}" > web/src/hooks/useCachedData/useDeepFetch.ts
git add . && git commit -q -m "add untested deep hook"
bash "$SUT" "HEAD~1" > /dev/null 2>&1
BODY
if [ -f "$TEST_COVERAGE_REPORT" ] \
   && grep -q "useCachedData/useDeepFetch" "$TEST_COVERAGE_REPORT" \
   && grep -q "web/src/hooks/useCachedData/__tests__/useDeepFetch.test.ts" "$TEST_COVERAGE_REPORT"; then
  pass "report suggests the subdirectory's own __tests__/ path for the test file"
else
  fail "report suggests the subdirectory's own __tests__/ path for the test file" "report lacks per-directory suggestion: $(grep -i useDeepFetch "$TEST_COVERAGE_REPORT" 2>/dev/null | head -2)"
fi

# ---------- Test 16: Parent-directory family tests satisfy the gate ----------
# useCachedData/fetchers.ts is tested by hooks/__tests__/useCachedData-*.test.ts
# and mcp/networking/useIngresses.ts by mcp/__tests__/networking-*.test.ts —
# the split-module convention (issue #25895). A lookup that only accepted
# per-directory tests would flag every file of those families on the real
# tree.

run_in_sandbox <<'BODY'
mkdir -p web/src/hooks/useCachedData/__tests__ web/src/hooks/mcp/__tests__ web/src/hooks/mcp/networking
echo "test('family')" > web/src/hooks/__tests__/useCachedData-fetchers.rest.test.ts
echo "export function fetchThings() {}" > web/src/hooks/useCachedData/fetchThings.ts
echo "test('networking family')" > web/src/hooks/mcp/__tests__/networking-pure.test.ts
echo "export function useIngresses() {}" > web/src/hooks/mcp/networking/useIngresses.ts
git add . && git commit -q -m "add subdirectory hooks covered by family tests"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=0"; then
  pass "accepts parent-directory family tests (useCachedData-*.test.ts, networking-*.test.ts)"
else
  fail "accepts parent-directory family tests (useCachedData-*.test.ts, networking-*.test.ts)" "expected gap_count=0, output: $OUTPUT"
fi

# ---------- Test 17: A similarly-named test is NOT a family test ----------
# hooks/__tests__/versionUtils.test.ts must not read as a family test for the
# version/ subdirectory (no '-' or '.' separator), so version/useX.ts with no
# own test stays a gap.

run_in_sandbox <<'BODY'
mkdir -p web/src/hooks/version web/src/hooks/__tests__
echo "test('versionUtils')" > web/src/hooks/__tests__/versionUtils.test.ts
echo "export function useVersionThing() {}" > web/src/hooks/version/useVersionThing.ts
git add . && git commit -q -m "add version hook, only versionUtils.test.ts exists"
bash "$SUT" "HEAD~1" 2>&1
BODY
if echo "$OUTPUT" | grep -q "gap_count=1"; then
  pass "versionUtils.test.ts does not count as a family test for version/ (separator required)"
else
  fail "versionUtils.test.ts does not count as a family test for version/ (separator required)" "expected gap_count=1, output: $OUTPUT"
fi

# ---------- Test 18: Hostile filename cannot plant live markdown in the report ----------

# The report this script writes is a PR-controlled markdown surface: the
# workflow cats it into $GITHUB_STEP_SUMMARY and posts it as a PR comment
# (test-coverage-check.yml), and the gap tables interpolate the new file's
# PR-controlled name and its derivation. A filename carrying backtick,
# bracket, angle-bracket or pipe bytes is a legal git path and used to
# break out of the code-span wrappers in both cells of the posted row
# (console#25337), the same class the five gate renderers were fixed for.
# This case copies the SUT and lib_md_escape.sh into a sandbox repo so the
# renderer boundary under test is the script's own, and asserts the
# hostile name renders as inert entities with no live link syntax.
HOSTILE_SANDBOX="$(mktemp -d "${TMPDIR:-/tmp}/cov-hostile-XXXXXX")"
mkdir -p "$HOSTILE_SANDBOX/scripts" \
         "$HOSTILE_SANDBOX/web/src/hooks/__tests__" \
         "$HOSTILE_SANDBOX/web/src/components/cards/__tests__"
cp "$SUT" "$HOSTILE_SANDBOX/scripts/check-test-coverage.sh"
cp "${SCRIPT_DIR}/lib_md_escape.sh" "$HOSTILE_SANDBOX/scripts/lib_md_escape.sh"
echo "// placeholder" > "$HOSTILE_SANDBOX/web/src/hooks/.gitkeep"
echo "// placeholder" > "$HOSTILE_SANDBOX/web/src/components/cards/.gitkeep"
EVIL_COMPONENT='evil`[n](evil.example)<b>.tsx'
EVIL_HOOK='useP|ipe.ts'
HOSTILE_REPORT="$HOSTILE_SANDBOX/report.md"
(
  cd "$HOSTILE_SANDBOX" || exit 99
  git init -q .
  git config user.email "test@test.com"
  git config user.name "Test"
  git add .
  git commit -q -m "init"
  git branch -M main
  printf 'export function Evil() {}\n' > "web/src/components/cards/$EVIL_COMPONENT"
  printf 'export function usePipe() {}\n' > "web/src/hooks/$EVIL_HOOK"
  git add .
  git commit -q -m "add hostile names"
  # The SUT copies the report path from the environment (TEST_COVERAGE_REPORT,
  # inherited from run_in_sandbox above); point it at this test's own file.
  TEST_COVERAGE_REPORT="$HOSTILE_REPORT" \
    bash scripts/check-test-coverage.sh "HEAD~1" > /dev/null 2>&1
)
if [ -f "$HOSTILE_REPORT" ] \
   && grep -q 'evil&#96;&#91;n&#93;(evil.example)&lt;b&gt;.tsx' "$HOSTILE_REPORT" \
   && grep -q 'useP\\|ipe' "$HOSTILE_REPORT" \
   && ! grep -qF '`[n]' "$HOSTILE_REPORT" \
   && ! grep -qF '<b>' "$HOSTILE_REPORT" \
   && [ "$(grep -c '^|' "$HOSTILE_REPORT")" -ge 4 ]; then
  pass "hostile filename renders escaped in the report (no live link syntax, table rows intact)"
else
  fail "hostile filename escaped in report" "report:\n$(cat "$HOSTILE_REPORT" 2>/dev/null)"
fi
rm -rf "$HOSTILE_SANDBOX"

# ============================================================================
# Summary
# ============================================================================

summary
