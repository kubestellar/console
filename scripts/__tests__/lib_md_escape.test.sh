#!/bin/bash
# scripts/__tests__/lib_md_escape.test.sh
#
# Behavior tests for scripts/lib_md_escape.sh — the shared markdown
# escaper every $GITHUB_STEP_SUMMARY renderer in scripts/ sources
# (console#25337). The rule: a PR-controlled field interpolated into a
# step summary or a markdown table cell must not be able to break out of
# a code span, split a table row, or plant live link syntax.
#
# The class history that made this a shared lib rather than a per-renderer
# fix: kubestellar/homebrew-tap #836 (patrol issue bodies), #847/#848
# (workflow_failure_notify.sh), #862 (validate_formulae.py step summary),
# and kubestellar/console-kb #2637 (scanner.mjs escape order) — four
# renderer-by-renderer fixes before this one owner of the rule.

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
LIB="${SCRIPT_DIR}/lib_md_escape.sh"

if [ ! -f "$LIB" ]; then
  echo "lib_md_escape.test.sh: lib not found at $LIB" >&2
  exit 2
fi

# shellcheck source=scripts/lib_md_escape.sh
source "$LIB"

echo ""
echo "lib_md_escape.sh (console#25337)"
echo ""

# --- every metacharacter is neutralised ---------------------------------------

OUT="$(md_escape_field 'evil`[n](evil.example)<b>')"
if [ "$OUT" = 'evil&#96;&#91;n&#93;(evil.example)&lt;b&gt;' ]; then
  pass "backtick, brackets, parens-content and angle brackets become inert entities"
else
  fail "metacharacters escaped" "got: $OUT"
fi

# --- ampersand double-escaping is avoided -------------------------------------

OUT="$(md_escape_field 'a&b')"
if [ "$OUT" = 'a&amp;b' ]; then
  pass "ampersand becomes &amp; exactly once"
else
  fail "ampersand escaped once" "got: $OUT"
fi

# --- pipe cannot break a table row ---------------------------------------------

OUT="$(md_escape_field 'a|b')"
if [ "$OUT" = 'a\|b' ]; then
  pass "pipe becomes a literal \\| so a table cell cannot split"
else
  fail "pipe escaped" "got: $OUT"
fi

# --- a backslash before a pipe cannot undo the pipe rule ------------------------

# GFM reads `\` as escaping the next character, so md_escape_field's old
# chain (pipe rule last, backslash never escaped) turned `a\|b` into
# `a\\|b`, which renders as a literal backslash followed by an UNescaped
# pipe — the table row still splits. The backslash rule must run first so
# the escaped form keeps every consumer's row intact (console#25337).
OUT="$(md_escape_field 'a\|b')"
if [ "$OUT" = 'a\\\|b' ]; then
  pass "backslash-pipe becomes \\\\ then \\| so GFM renders both literally"
else
  fail "backslash before pipe escaped" "got: $OUT"
fi

OUT="$(md_escape_field 'back\slash')"
if [ "$OUT" = 'back\\slash' ]; then
  pass "a lone backslash becomes \\\\ so it cannot escape a following byte"
else
  fail "lone backslash escaped" "got: $OUT"
fi

# --- the escaped form carries no live syntax -----------------------------------

OUT="$(md_escape_field 'evil`[n](evil.example)<b>')"
if ! printf '%s' "$OUT" | grep -qF '`[n]' && ! printf '%s' "$OUT" | grep -qF '<b>'; then
  pass "escaped output contains no backtick-link or raw-HTML syntax"
else
  fail "no live syntax" "got: $OUT"
fi

# --- benign paths pass through unchanged ---------------------------------------

OUT="$(md_escape_field 'pkg/api/handlers/gitops/handler.go:532')"
if [ "$OUT" = 'pkg/api/handlers/gitops/handler.go:532' ]; then
  pass "benign file paths pass through byte-identical"
else
  fail "benign path unchanged" "got: $OUT"
fi

OUT="$(md_escape_field 'deploy-checksum-drift.test.sh')"
if [ "$OUT" = 'deploy-checksum-drift.test.sh' ]; then
  pass "benign suite names pass through byte-identical"
else
  fail "benign name unchanged" "got: $OUT"
fi

# --- empty and newline handling --------------------------------------------------

OUT="$(md_escape_field '')"
if [ -z "$OUT" ]; then
  pass "empty string escapes to empty"
else
  fail "empty string" "got: $OUT"
fi

# --- the renderers' bullet shape round-trips -----------------------------------

# The renderers wrap each entry as `- \`$(md_escape_field "$entry")\``.
# Assert that wrapper shape cannot be broken out of by a hostile entry.
ENTRY='evil`[n](evil.example)<b>.test.sh'
BULLET="- \`$(md_escape_field "$ENTRY")\`"
if printf '%s' "$BULLET" | grep -qF '&#96;&#91;n&#93;' && ! printf '%s' "$BULLET" | grep -qF '`[n]'; then
  pass "the bullet wrapper shape holds against a hostile entry"
else
  fail "bullet wrapper holds" "got: $BULLET"
fi

summary
