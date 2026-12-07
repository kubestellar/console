#!/bin/bash
# scripts/__tests__/check-release-changelog.test.sh
#
# Regression suite for scripts/check-release-changelog.sh (console#25389):
# the release-time pre-flight that fails when a version tag is about to
# be cut from a state where the curated changelog does not reflect the
# code being tagged.
#
# The finding this guards: the release workflow never runs the
# changelog assembler (GoReleaser generates release notes from commit
# subjects and excludes docs:/test:/chore:), and the RELEASING.md fold
# step was a manual pre-step nothing enforced - the arrangement that
# produced v0.4.1's one-commit release notes for a 34-commit range
# (#25299), backfilled after the fact by #25300.
#
# Tests (against a sandbox copy, so the real tree is never mutated):
#   1.  Usage: a missing TAG exits 2.
#   2.  Usage: a malformed TAG (not vX.Y.Z[...]) exits 2.
#   3.  Class F: unconsumed fragments fail, the count is named, and
#       each fragment file is listed.
#   4.  Class F resolution: consuming the fragments (deleting them)
#       clears the failure.
#   5.  Class S: a tag with no matching CHANGELOG section fails and
#       names the missing section.
#   6.  Class S resolution: adding the section clears the failure.
#   7.  Both classes at once report both (2 drift classes).
#   8.  Clean state exits 0 with the OK line.
#   9.  A channel-suffixed tag (nightly) checks its own bracket,
#       not the bare version.
#   10. README.md in changelog.d/ does not count as a fragment.
#
# Requirements: bash 4+, find, grep, mktemp. No network, no test
# framework - same minimal built-in harness as the neighboring
# *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as issue-labels.test.sh / docs-index-drift.test.sh)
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

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CHECKER="${REPO_ROOT}/scripts/check-release-changelog.sh"

if [ ! -f "$CHECKER" ]; then
  echo "check-release-changelog: missing file under test: $CHECKER" >&2
  exit 1
fi

# ============================================================================
# Sandbox: minimal repo shape the checker expects (CHANGELOG.md +
# changelog.d/). The checker resolves paths from its own location, so
# the sandbox gets a copy of the checker itself.
# ============================================================================

fresh_sandbox() {
  SANDBOX="$(mktemp -d)"
  mkdir -p "$SANDBOX/scripts" "$SANDBOX/changelog.d"
  cp "$CHECKER" "$SANDBOX/scripts/check-release-changelog.sh"

  # Clean baseline: an [Unreleased] section, a released section the
  # clean tag matches, and an empty fragment directory.
  cat > "$SANDBOX/CHANGELOG.md" << 'INNER'
# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added
- Unreleased bullet.

## [v0.4.2] - 2026-12-07

### Added
- Released bullet.

[v0.4.2]: https://example/tag/v0.4.2
INNER
}

run_checker() {
  local tag="$1"
  ( cd "$SANDBOX" && TAG="$tag" bash "$SANDBOX/scripts/check-release-changelog.sh" 2>&1 )
}

cleanup_sandbox() {
  [ -n "${SANDBOX:-}" ] && rm -rf "$SANDBOX"
}
trap cleanup_sandbox EXIT

# ============================================================================
# Tests
# ============================================================================

echo ""
echo "check-release-changelog guard (console#25389)"
echo ""

# --- 1. Usage: missing TAG exits 2 ---------------------------------------------

fresh_sandbox
( cd "$SANDBOX" && bash "$SANDBOX/scripts/check-release-changelog.sh" ) >/dev/null 2>&1
RC=$?
if [ "$RC" -eq 2 ]; then
  pass "usage: missing TAG exits 2"
else
  fail "usage: missing TAG exits 2" "rc=$RC (expected 2)"
fi

# --- 2. Usage: malformed TAG exits 2 -------------------------------------------

OUT="$(run_checker 'not-a-tag')"; RC=$?
if [ "$RC" -eq 2 ] && echo "$OUT" | grep -q "does not look like"; then
  pass "usage: malformed TAG exits 2 with the reason named"
else
  fail "usage: malformed TAG exits 2" "rc=$RC; output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 3. Class F: unconsumed fragments fail and are listed -----------------------

fresh_sandbox
echo "-   Unfolded work." > "$SANDBOX/changelog.d/added-unfolded.md"
echo "-   More unfolded work." > "$SANDBOX/changelog.d/fixed-more.md"
OUT="$(run_checker 'v0.4.2')"; RC=$?
if [ "$RC" -eq 1 ] \
  && echo "$OUT" | grep -q "2 unconsumed fragment" \
  && echo "$OUT" | grep -q "added-unfolded.md" \
  && echo "$OUT" | grep -q "fixed-more.md"; then
  pass "class F: unconsumed fragments fail, count and files named"
else
  fail "class F: unconsumed fragments fail" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 4. Class F resolution: consuming the fragments clears the failure ----------

rm "$SANDBOX/changelog.d/added-unfolded.md" "$SANDBOX/changelog.d/fixed-more.md"
OUT="$(run_checker 'v0.4.2')"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q "OK"; then
  pass "class F resolution: consumed fragments pass"
else
  fail "class F resolution: consumed fragments pass" "rc=$RC; output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 5. Class S: missing section fails and names it ------------------------------

fresh_sandbox
OUT="$(run_checker 'v0.4.3')"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -Fq "## [v0.4.3]"; then
  pass "class S: a tag without its CHANGELOG section fails and names the section"
else
  fail "class S: missing section fails" "rc=$RC; output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 6. Class S resolution: adding the section clears the failure ----------------

sed -i 's/^## \[v0.4.2\] - 2026-12-07$/## [v0.4.3] - 2026-12-07/' "$SANDBOX/CHANGELOG.md"
OUT="$(run_checker 'v0.4.3')"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "class S resolution: the promoted section passes"
else
  fail "class S resolution: the promoted section passes" "rc=$RC; output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 7. Both classes at once report both ----------------------------------------

fresh_sandbox
echo "-   Unfolded work." > "$SANDBOX/changelog.d/added-unfolded.md"
OUT="$(run_checker 'v0.4.9')"; RC=$?
if [ "$RC" -eq 1 ] \
  && echo "$OUT" | grep -q "1 unconsumed fragment" \
  && echo "$OUT" | grep -Fq "## [v0.4.9]" \
  && echo "$OUT" | grep -q "2 drift class"; then
  pass "both classes at once report both counts"
else
  fail "both classes at once report both" "rc=$RC; output: $(echo "$OUT" | head -8 | tr '\n' ' ')"
fi

# --- 8. Clean state exits 0 ------------------------------------------------------

fresh_sandbox
OUT="$(run_checker 'v0.4.2')"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q "release-ready"; then
  pass "clean state exits 0 with the OK line"
else
  fail "clean state exits 0" "rc=$RC; output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 9. Channel-suffixed tags check their own bracket ----------------------------

fresh_sandbox
OUT="$(run_checker 'v0.4.2-nightly.20261207')"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -Fq "[v0.4.2-nightly.20261207]"; then
  pass "a channel-suffixed tag checks its own bracket, not the bare version"
else
  fail "channel-suffixed tag checks its own bracket" "rc=$RC; output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 10. README.md does not count as a fragment ----------------------------------

fresh_sandbox
echo "# Fragment index" > "$SANDBOX/changelog.d/README.md"
OUT="$(run_checker 'v0.4.2')"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "README.md in changelog.d/ is not a fragment"
else
  fail "README.md is not a fragment" "rc=$RC; output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 11. A missing changelog.d/ reads as zero fragments --------------------------
# The post-fold shape: a fold that consumes the last fragment deletes
# the directory (git tracks no empty directory), so a fresh clone of a
# fully folded tree has no changelog.d/. That state is release-ready
# on the fragment axis, not a usage error (the assembler's
# listFragments() gives ENOENT the same zero-fragments verdict).

fresh_sandbox
rm -rf "$SANDBOX/changelog.d"
OUT="$(run_checker 'v0.4.2')"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q "release-ready"; then
  pass "a missing changelog.d/ with a matching section exits 0 (release-ready)"
else
  fail "missing changelog.d/ reads as zero fragments" "rc=$RC; output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 12. A missing changelog.d/ still fails a sectionless tag --------------------

rm -rf "$SANDBOX/changelog.d"
OUT="$(run_checker 'v0.4.3')"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -Fq "## [v0.4.3]"; then
  pass "a missing changelog.d/ still fails a sectionless tag and names it"
else
  fail "missing changelog.d/ keeps class S working" "rc=$RC; output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# ============================================================================
# Real-repo smoke: the checker runs against the real tree and fails
# on a version no section exists for. The real changelog.d/ content is
# deliberately NOT asserted (fragments accumulate between folds by
# design - the check exists to catch that), so the deterministic
# assertion is the class-S failure for a tag that certainly has no
# section: v0.0.0.
# ============================================================================

REAL_OUT="$( cd "$REPO_ROOT" && TAG="v0.0.0" bash "$CHECKER" 2>&1 )"; REAL_RC=$?
if [ "$REAL_RC" -eq 1 ] && echo "$REAL_OUT" | grep -Fq "## [v0.0.0]"; then
  pass "the real repo fails a sectionless tag and names it (fragments on disk are reported, not asserted)"
else
  fail "the real repo fails a sectionless tag" "rc=$REAL_RC; output: $(echo "$REAL_OUT" | head -3 | tr '\n' ' ')"
fi

summary
