#!/bin/bash
# scripts/check-test-coverage.sh
#
# Finds newly added source files in web/src/hooks/ and web/src/components/
# that have no corresponding test file, then writes a markdown gap report.
#
# Usage:
#   ./scripts/check-test-coverage.sh          # uses origin/main as base ref
#   ./scripts/check-test-coverage.sh <BASE>   # custom base ref / SHA
#
# Output:
#   $TEST_COVERAGE_REPORT (default /tmp/test-coverage-gaps.md) — markdown report (always written)
#   stdout                      — gap_count=N  (read by the workflow)
#   Exit code: 0 always — informational only, never blocks CI.
#
# Test detection rules:
#   Hooks:      web/src/hooks/useFoo.ts        → hooks/__tests__/useFoo*.test.{ts,tsx}
#   Components: web/src/components/X/Foo.tsx   → X/__tests__/Foo*.test.{ts,tsx}
#                                                 or X/Foo.test.{ts,tsx} (co-located)

set -euo pipefail

# Shared markdown escaper for the report renderer below (console#25337):
# the gap tables interpolate PR-controlled filenames and their
# derivations, and the workflow cats this report into
# $GITHUB_STEP_SUMMARY and posts it as a PR comment, where a name
# carrying backtick/bracket/pipe bytes would otherwise render as live
# link syntax or split the table row.
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib_md_escape.sh"

BASE_REF="${1:-origin/main}"
REPORT="${TEST_COVERAGE_REPORT:-/tmp/test-coverage-gaps.md}"
REPO_ROOT="$(git rev-parse --show-toplevel)"

cd "$REPO_ROOT"

# ── Collect newly added (A) and renamed (R) source files in this PR ──────────

CHANGED=$(git diff --name-only --diff-filter=AR "${BASE_REF}...HEAD" 2>/dev/null \
  || git diff --name-only --diff-filter=AR "${BASE_REF}..HEAD" 2>/dev/null \
  || true)

# ── Helper: true when at least one test file exists for <base> in <dir> ──────
# Uses `find` rather than shell globs so this works correctly as a bash script.

has_test() {
  local dir="$1"
  local base="$2"
  # Check __tests__/ subdirectory first (primary convention in this repo)
  [ -n "$(find "${dir}/__tests__" -maxdepth 1 -name "${base}*.test.*" 2>/dev/null | head -1)" ] && return 0
  # Fall back to co-located test files (used by a few top-level components)
  [ -n "$(find "${dir}" -maxdepth 1 -name "${base}.test.*" 2>/dev/null | head -1)" ] && return 0
  return 1
}

# ── Helper: true when a test file exists for a hook source file ──────────────
# Hook tests follow three naming conventions in this repo, all of which must
# satisfy the gate (a lookup that honored only the first would flag every
# useCachedData/ and mcp/networking/ file as untested on the real tree):
#   1. <dir>/__tests__/<base>*.test.*   — primary (version/, mcp/ top level)
#   2. <dir>/<base>.test.*              — co-located
#   3. Family tests named after the containing directory, one level up:
#      useCachedData/fetchers.ts is tested by hooks/__tests__/useCachedData-*.test.ts
#      mcp/networking/useIngresses.ts   by mcp/__tests__/networking-*.test.ts
#      (the separator — '-' or '.' — is required so versionUtils.test.ts does
#      not read as a family test for the version/ directory)

has_hook_test() {
  local file="$1"   # repo-relative path under web/src/hooks/
  local dir base parent_dir dir_name

  dir="$(dirname "$file")"
  base="$(basename "$file")"
  base="${base%.tsx}"
  base="${base%.ts}"

  has_test "${REPO_ROOT}/${dir}" "$base" && return 0

  # Family convention: only meaningful inside a subdirectory (for a top-level
  # hook the containing directory IS web/src/hooks, whose parent has no
  # hooks-* family tests).
  if [ "${REPO_ROOT}/${HOOKS_DIR}" != "${REPO_ROOT}/${dir}" ]; then
    parent_dir="$(dirname "${REPO_ROOT}/${dir}")"
    dir_name="$(basename "$dir")"
    [ -n "$(find "${parent_dir}/__tests__" -maxdepth 1 \
        \( -name "${dir_name}-*.test.*" -o -name "${dir_name}.*.test.*" \) 2>/dev/null | head -1)" ] && return 0
  fi

  return 1
}

# ── Helper: true for files we always skip (not worth flagging) ────────────────

should_skip_file() {
  local base="$1"
  case "$base" in
    index | types | constants | demoData | demo | mocks | fixtures | stories) return 0 ;;
  esac
  return 1
}

# ── Scan hooks ────────────────────────────────────────────────────────────────

HOOKS_DIR="web/src/hooks"
HOOK_GAPS=()

while IFS= read -r f; do
  [ -z "$f" ] && continue

  # Any .ts/.tsx under web/src/hooks/ at any depth. Hooks now live in
  # subdirectories too (mcp/, version/, useCachedData/, useIntoto/,
  # useMarketplace/, globalFilters/); a "direct children only" pattern let
  # a hook added there escape the gate with a false "all covered" green
  # while the identical file at the top level was flagged.
  echo "$f" | grep -qE "^${HOOKS_DIR}/.+\.(ts|tsx)$" || continue

  # Skip test files, spec files, and anything under a __tests__/ directory
  echo "$f" | grep -qE '__tests__|node_modules|\.(test|spec)\.' && continue

  base=$(basename "$f")
  base="${base%.tsx}"
  base="${base%.ts}"

  should_skip_file "$base" && continue

  # Test lookup honors all three hook test naming conventions
  # (own __tests__/, co-located, parent-dir family tests).
  if ! has_hook_test "$f"; then
    HOOK_GAPS+=("$f")
  fi
done <<< "$CHANGED"

# ── Scan components ───────────────────────────────────────────────────────────

COMPONENTS_DIR="web/src/components"
COMPONENT_GAPS=()

while IFS= read -r f; do
  [ -z "$f" ] && continue

  # Any .ts/.tsx under web/src/components/ at any depth
  echo "$f" | grep -qE "^${COMPONENTS_DIR}/.+\.(ts|tsx)$" || continue

  # Skip __tests__ directories, test/spec files
  echo "$f" | grep -qE '__tests__|node_modules|\.(test|spec)\.' && continue

  base=$(basename "$f")
  base="${base%.tsx}"
  base="${base%.ts}"

  should_skip_file "$base" && continue

  dir="${REPO_ROOT}/$(dirname "$f")"

  if ! has_test "$dir" "$base"; then
    COMPONENT_GAPS+=("$f")
  fi
done <<< "$CHANGED"

# ── Build markdown report ─────────────────────────────────────────────────────

TOTAL=$(( ${#HOOK_GAPS[@]} + ${#COMPONENT_GAPS[@]} ))

{
  if [ "$TOTAL" -eq 0 ]; then
    echo "## :white_check_mark: Test Coverage Check"
    echo ""
    echo "All new source files in this PR have corresponding test files."
    echo ""
    echo "_Checked \`web/src/hooks/\` and \`web/src/components/\` against \`${BASE_REF}\`._"
  else
    echo "## :warning: Test Coverage Gaps"
    echo ""
    echo "**${TOTAL} new file(s) have no matching test.** This is informational — it will not block merge."
    echo ""
    echo "> To add tests, see the [test patterns in CLAUDE.md](CLAUDE.md) and existing examples"
    echo "> in \`web/src/hooks/__tests__/\`."
    echo ""

    if [ "${#HOOK_GAPS[@]}" -gt 0 ]; then
      echo "### Hooks (${#HOOK_GAPS[@]} untested)"
      echo ""
      echo "| New file | Suggested test location |"
      echo "|----------|------------------------|"
      for f in "${HOOK_GAPS[@]}"; do
        dir=$(dirname "$f")
        base=$(basename "$f")
        base="${base%.tsx}"
        base="${base%.ts}"
        # Both cells escaped at the renderer boundary (console#25337): the
        # filename and its derivation are PR-controlled text. The suggestion
        # mirrors the per-directory test lookup: a hook in a subdirectory
        # gets that subdirectory's own __tests__/ dir.
        echo "| \`$(md_escape_field "$f")\` | \`${dir}/__tests__/$(md_escape_field "$base").test.ts\` |"
      done
      echo ""
      echo "<details><summary>Hook test template</summary>"
      echo ""
      echo '```ts'
      echo "// web/src/hooks/__tests__/<HookName>-pure.test.ts"
      echo "import { describe, it, expect, vi } from 'vitest'"
      echo "// Mock external deps, then:"
      echo "import { __testables } from '../<HookName>'"
      echo "const { myPureHelper } = __testables"
      echo ""
      echo "describe('myPureHelper', () => {"
      echo "  it('happy path', () => { expect(myPureHelper('input')).toBe('expected') })"
      echo "})"
      echo '```'
      echo ""
      echo "</details>"
      echo ""
    fi

    if [ "${#COMPONENT_GAPS[@]}" -gt 0 ]; then
      echo "### Components (${#COMPONENT_GAPS[@]} untested)"
      echo ""
      echo "| New file | Suggested test location |"
      echo "|----------|------------------------|"
      for f in "${COMPONENT_GAPS[@]}"; do
        dir=$(dirname "$f")
        base=$(basename "$f")
        base="${base%.tsx}"
        base="${base%.ts}"
        # Both cells escaped at the renderer boundary (console#25337): the
        # filename and its derivation are PR-controlled text.
        echo "| \`$(md_escape_field "$f")\` | \`${dir}/__tests__/$(md_escape_field "$base").test.tsx\` |"
      done
      echo ""
    fi

    echo "---"
    echo "_Checked against \`${BASE_REF}\`. Remove the \`needs-tests\` label once tests are added._"
  fi
} > "$REPORT"

# Emit structured output for the workflow to consume
echo "gap_count=${TOTAL}"
exit 0
