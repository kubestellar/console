#!/bin/bash
# scripts/__tests__/check-script-suite-wiring.test.sh
#
# Regression tests for scripts/check-script-suite-wiring.sh, the ratchet
# that fails CI when a NEW scripts/__tests__ suite lands without being
# referenced by any workflow under .github/workflows/.
#
# Why: through 2026-12-04..05, five merged drift suites (console#25225,
# #25241, #25254, #25268, #25283) landed with no workflow running them -
# each author assumed "the suite exists" meant "the suite runs". The
# 84-day deploy.sh.sha256 drift (#25284) proved what an unenforced guard
# is worth. The class has no in-repo detector: a workflow that runs the
# SCRIPT a suite tests does not run the SUITE, so nothing greps for the
# suite's own filename.
#
# These tests verify (against a sandbox copy of the repo layout, so they
# never mutate the real tree):
#   1. Clean tree (all suites wired or allowlisted): exit 0, success line.
#   2. A NEW unwired suite (not in the allowlist): exit 1, named in output.
#   3. A new suite referenced by a workflow (by filename): exit 0.
#   4. An allowlisted suite that becomes wired: stale-entry failure,
#      exit 1 even without --strict (ratchet only tightens).
#   5. An allowlist entry whose suite was deleted: stale-entry failure.
#   6. --strict fails on allowlisted-but-unwired suites.
#   7. Script-run-but-suite-not does NOT count as wired (the workflow
#      references scripts/lint-dashboards.sh, not the suite).
#   8. Missing allowlist file: exit 2 with a usage error.
#   9. The allowlist file in THIS repo parses: every non-comment line
#      names an existing suite or the check itself reports it (guards
#      hand-edits that would wedge CI).
#  10. INVERSION: the checker script itself and this test are consistent -
#      the checker's "wired" definition (bare filename match in a
#      workflow) is the one the allowlist header documents.
#
# Usage:
#   bash scripts/__tests__/check-script-suite-wiring.test.sh
#
# Requirements: bash 4+, grep, find, mktemp. No network, no test
# framework - same minimal built-in harness as the neighboring *.test.sh
# suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as deploy-checksum-drift.test.sh)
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
CHECKER="${REPO_ROOT}/scripts/check-script-suite-wiring.sh"
REAL_ALLOWLIST="${REPO_ROOT}/.github/script-suite-wiring-allowlist.txt"
REAL_WORKFLOWS_DIR="${REPO_ROOT}/.github/workflows"
REAL_SUITES_DIR="${REPO_ROOT}/scripts/__tests__"

for f in "$CHECKER" "$REAL_ALLOWLIST"; do
  if [ ! -f "$f" ]; then
    echo "check-script-suite-wiring: missing file under test: $f" >&2
    exit 1
  fi
done
[ -d "$REAL_WORKFLOWS_DIR" ] || { echo "missing dir: $REAL_WORKFLOWS_DIR" >&2; exit 1; }
[ -d "$REAL_SUITES_DIR" ] || { echo "missing dir: $REAL_SUITES_DIR" >&2; exit 1; }

# ============================================================================
# Sandbox: a minimal repo-shaped tree the checker can run against.
# The checker resolves paths from its own location, so the sandbox gets a
# COPY of the checker plus the layout it expects.
# ============================================================================

SANDBOX="$(mktemp -d)"
trap 'rm -rf "$SANDBOX"' EXIT

mkdir -p "$SANDBOX/scripts/__tests__" "$SANDBOX/.github/workflows"

# One wired suite, one allowlisted suite: the minimal clean tree.
cat > "$SANDBOX/scripts/__tests__/wired-suite.test.sh" << 'INNER'
#!/bin/bash
exit 0
INNER
cat > "$SANDBOX/scripts/__tests__/backlog-suite.test.sh" << 'INNER'
#!/bin/bash
exit 0
INNER
cat > "$SANDBOX/.github/workflows/ci.yml" << 'INNER'
name: CI
on:
  pull_request:
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: bash scripts/__tests__/wired-suite.test.sh
      # runs the SCRIPT, not the suite - must not count as wiring
      - run: bash scripts/lint-dashboards.sh
INNER
cat > "$SANDBOX/.github/script-suite-wiring-allowlist.txt" << 'INNER'
# sandbox allowlist
backlog-suite.test.sh sandbox backlog entry
INNER
cp "$CHECKER" "$SANDBOX/scripts/check-script-suite-wiring.sh"
# The checker sources its shared markdown escaper from its own directory
# (renderer boundary fix, console#25337), so the sandbox needs the lib too.
cp "${REPO_ROOT}/scripts/lib_md_escape.sh" "$SANDBOX/scripts/lib_md_escape.sh"

run_checker() {
  ( cd "$SANDBOX" && bash "$SANDBOX/scripts/check-script-suite-wiring.sh" "$@" 2>&1 )
}

# ============================================================================
# Tests
# ============================================================================

# --- 1. Clean tree: wired + allowlisted, nothing new -------------------------------

OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q "wired in a workflow or allowlisted"; then
  pass "clean tree (wired + allowlisted suites) exits 0 with the success line"
else
  fail "clean tree exits 0 with the success line" "got rc=$RC, output: $(echo "$OUT" | head -2 | tr '\n' ' ')"
fi

# --- 2. A NEW unwired suite fails ---------------------------------------------------

cat > "$SANDBOX/scripts/__tests__/new-suite.test.sh" << 'INNER'
#!/bin/bash
exit 0
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "new-suite.test.sh"; then
  pass "new unwired suite fails the check and is named in the output"
else
  fail "new unwired suite fails the check" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
rm "$SANDBOX/scripts/__tests__/new-suite.test.sh"

# --- 3. Referencing the suite by filename in a workflow wires it ---------------------

cat > "$SANDBOX/scripts/__tests__/new-suite.test.sh" << 'INNER'
#!/bin/bash
exit 0
INNER
cat >> "$SANDBOX/.github/workflows/ci.yml" << 'INNER'
      - run: bash scripts/__tests__/new-suite.test.sh
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "a workflow step naming the suite's filename counts as wired"
else
  fail "workflow reference wires the suite" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 4. An allowlisted suite that becomes wired is a STALE entry (fails) -------------

# backlog-suite.test.sh is allowlisted in the sandbox; wire it now.
cat >> "$SANDBOX/.github/workflows/ci.yml" << 'INNER'
      - run: bash scripts/__tests__/backlog-suite.test.sh
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "stale allowlist" && echo "$OUT" | grep -q "backlog-suite.test.sh"; then
  pass "allowlisted suite that becomes wired fails as a stale entry (ratchet only tightens)"
else
  fail "wired allowlisted suite is a stale entry" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 5. An allowlist entry whose suite was deleted fails ------------------------------

# Remove new-suite.test.sh (wired in the workflow but allowlist has no entry for it);
# instead delete backlog-suite.test.sh after removing its allowlist line is NOT the case -
# use a dedicated entry: add allowlist line for a suite that does not exist.
echo "ghost-suite.test.sh deleted long ago" >> "$SANDBOX/.github/script-suite-wiring-allowlist.txt"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "ghost-suite.test.sh"; then
  pass "allowlist entry for a deleted suite fails as stale"
else
  fail "deleted-suite allowlist entry fails" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
# restore sandbox allowlist (drop the ghost line)
grep -v "ghost-suite" "$SANDBOX/.github/script-suite-wiring-allowlist.txt" > "$SANDBOX/.github/script-suite-wiring-allowlist.txt.tmp"
mv "$SANDBOX/.github/script-suite-wiring-allowlist.txt.tmp" "$SANDBOX/.github/script-suite-wiring-allowlist.txt"

# --- 6. --strict fails on allowlisted-but-unwired ------------------------------------

# Unwire backlog-suite.test.sh again: rewrite the workflow without its step.
grep -v "backlog-suite" "$SANDBOX/.github/workflows/ci.yml" > "$SANDBOX/.github/workflows/ci.yml.tmp"
mv "$SANDBOX/.github/workflows/ci.yml.tmp" "$SANDBOX/.github/workflows/ci.yml"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "without --strict, allowlisted-but-unwired is a warning only (rc 0)"
else
  fail "allowlisted-but-unwired warns without --strict" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
OUT="$(run_checker --strict)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q -- "--strict"; then
  pass "--strict fails on allowlisted-but-unwired suites"
else
  fail "--strict fails on the backlog" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 7. A workflow running the SCRIPT a suite tests does not wire the SUITE -----------

# ci.yml still references scripts/lint-dashboards.sh (a script name that shares
# its basename stem with scripts/__tests__/lint-dashboards.test.sh in the REAL
# repo, but no such suite exists in the sandbox). Add the real suite name to
# the sandbox WITHOUT a workflow reference and confirm it fails.
cat > "$SANDBOX/scripts/__tests__/lint-dashboards.test.sh" << 'INNER'
#!/bin/bash
exit 0
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "lint-dashboards.test.sh"; then
  pass "running the script (scripts/lint-dashboards.sh) does not wire the suite"
else
  fail "script-run does not count as suite wiring" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
rm "$SANDBOX/scripts/__tests__/lint-dashboards.test.sh"

# --- 7b. A suite referenced ONLY by a schedule-only workflow is UNWIRED --------------

# nightly.yml references the suite by filename but has no pull_request
# trigger: it runs on main after merge, never on the PR that adds the suite.
cat > "$SANDBOX/scripts/__tests__/nightly-suite.test.sh" << 'INNER'
#!/bin/bash
exit 0
INNER
cat > "$SANDBOX/.github/workflows/nightly.yml" << 'INNER'
name: Nightly
on:
  schedule:
    - cron: '0 4 * * *'
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: bash scripts/__tests__/nightly-suite.test.sh
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "nightly-suite.test.sh" && echo "$OUT" | grep -q "no pull_request trigger"; then
  pass "a suite referenced only by a schedule-only workflow fails as unreachable"
else
  fail "schedule-only reference does not count as wiring" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
# ...unless it is allowlisted (backlog semantics hold for unreachable too)
echo "nightly-suite.test.sh schedule-only home, tracked in the backlog" >> "$SANDBOX/.github/script-suite-wiring-allowlist.txt"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "an allowlisted schedule-only suite stays a backlog warning, not a failure"
else
  fail "allowlisted schedule-only suite warns" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
rm "$SANDBOX/.github/workflows/nightly.yml" "$SANDBOX/scripts/__tests__/nightly-suite.test.sh"
grep -v "nightly-suite" "$SANDBOX/.github/script-suite-wiring-allowlist.txt" > "$SANDBOX/.github/script-suite-wiring-allowlist.txt.tmp"
mv "$SANDBOX/.github/script-suite-wiring-allowlist.txt.tmp" "$SANDBOX/.github/script-suite-wiring-allowlist.txt"

# --- 7c. A suite referenced by a path-filtered workflow that excludes it is UNWIRED --

# filtered.yml has a pull_request trigger with a paths filter that does not
# cover the suite's path: a PR changing only the suite never runs it.
cat > "$SANDBOX/scripts/__tests__/filtered-suite.test.sh" << 'INNER'
#!/bin/bash
exit 0
INNER
cat > "$SANDBOX/.github/workflows/filtered.yml" << 'INNER'
name: Filtered
on:
  pull_request:
    paths:
      - '**.go'
      - 'scripts/check-filtered.sh'
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: bash scripts/__tests__/filtered-suite.test.sh
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "filtered-suite.test.sh" && echo "$OUT" | grep -q "path-filters it out"; then
  pass "a suite named in a workflow whose paths exclude it fails as unreachable"
else
  fail "path-filtered reference does not count as wiring" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
# adding the suite's own path to the filter fixes it
sed -i "s|      - 'scripts/check-filtered.sh'|      - 'scripts/check-filtered.sh'\n      - 'scripts/__tests__/filtered-suite.test.sh'|" "$SANDBOX/.github/workflows/filtered.yml"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "adding the suite's path to the workflow's paths filter makes it reachable"
else
  fail "paths entry containing the suite wires it" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
rm "$SANDBOX/.github/workflows/filtered.yml" "$SANDBOX/scripts/__tests__/filtered-suite.test.sh"

# --- 7d. Glob reachability: dir/** covers nested suites, one-star does not -------------

cat > "$SANDBOX/scripts/__tests__/glob-suite.test.sh" << 'INNER'
#!/bin/bash
exit 0
INNER
cat > "$SANDBOX/.github/workflows/glob.yml" << 'INNER'
name: Glob
on:
  pull_request:
    paths:
      - 'scripts/**'
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: bash scripts/__tests__/glob-suite.test.sh
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "a 'scripts/**' paths entry covers every suite under scripts/__tests__"
else
  fail "dir/** glob reaches nested suites" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
# swap the glob for a single star: no longer covers the nested suite
sed -i "s|      - 'scripts/\*\*'|      - 'scripts/*'|" "$SANDBOX/.github/workflows/glob.yml"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "glob-suite.test.sh"; then
  pass "a 'scripts/*' paths entry does not reach scripts/__tests__/ (one segment only)"
else
  fail "one-star glob does not cross directories" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
rm "$SANDBOX/.github/workflows/glob.yml" "$SANDBOX/scripts/__tests__/glob-suite.test.sh"

# --- 8. Missing allowlist: usage error ------------------------------------------------

mv "$SANDBOX/.github/script-suite-wiring-allowlist.txt" "$SANDBOX/allowlist.hidden"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 2 ] && echo "$OUT" | grep -q "Allowlist not found"; then
  pass "missing allowlist file is a usage error (exit 2)"
else
  fail "missing allowlist exits 2" "got rc=$RC, output: $(echo "$OUT" | head -2 | tr '\n' ' ')"
fi
mv "$SANDBOX/allowlist.hidden" "$SANDBOX/.github/script-suite-wiring-allowlist.txt"

# --- 9. The REAL repo's allowlist parses against the real tree ------------------------

REAL_RC="$( cd "$REPO_ROOT" && bash "$CHECKER" >/dev/null 2>&1; echo $? )"
REAL_UNWIRED=$(find "$REAL_SUITES_DIR" -maxdepth 1 -type f \( -name '*.test.sh' -o -name '*.test.mjs' -o -name '*.test.py' \) -printf '%f\n' | while IFS= read -r s; do
  grep -qF -- "$s" "$REAL_WORKFLOWS_DIR"/*.yml 2>/dev/null || echo "$s"
done)
REAL_ALLOWED=$(awk '/^[[:space:]]*($|#)/ { next } { print $1 }' "$REAL_ALLOWLIST" | sort -u)
# every unwired real suite must be allowlisted (else the check would already fail)
MISSING_FROM_ALLOWLIST="$(printf '%s\n' "$REAL_UNWIRED" | while IFS= read -r s; do
  [ -z "$s" ] && continue
  printf '%s\n' "$REAL_ALLOWED" | grep -qxF -- "$s" || echo "$s"
done)"
if [ -z "$MISSING_FROM_ALLOWLIST" ] && [ "$REAL_RC" -eq 0 ]; then
  pass "the real repo's tree passes its own check (every unwired suite allowlisted)"
else
  fail "the real repo passes its own check" "rc=$REAL_RC, un-allowlisted unwired suites: $(echo "$MISSING_FROM_ALLOWLIST" | tr '\n' ' ')"
fi
# and no allowlisted suite is already wired (would be a stale entry the check should have failed on)
REAL_STALE="$(printf '%s\n' "$REAL_ALLOWED" | while IFS= read -r s; do
  [ -z "$s" ] && continue
  grep -qF -- "$s" "$REAL_WORKFLOWS_DIR"/*.yml 2>/dev/null && echo "$s"
done)"
if [ -z "$REAL_STALE" ]; then
  pass "no real allowlist entry is stale (all listed suites are genuinely unwired)"
else
  fail "real allowlist has stale entries" "wired-but-allowlisted: $(echo "$REAL_STALE" | tr '\n' ' ')"
fi

# --- 10. INVERSION: the checker's definition matches the allowlist header -------------

if grep -q "suite's own filename" "$REAL_ALLOWLIST" && grep -q "referenced by a workflow" "$REAL_ALLOWLIST" && grep -q "changes only that suite" "$REAL_ALLOWLIST"; then
  pass "allowlist header states the wiring definition the checker enforces"
else
  fail "allowlist header states the wiring definition" "the header must keep defining wired as referenced-by-filename in a workflow a suite-only PR can reach, so a reader of either file gets the same rule"
fi

# --- 11. A hostile suite filename cannot plant live markdown in the step summary ------
# A filename carrying backtick/bracket/paren/angle-bracket bytes is a legal
# git path, and the wiring checker renders suite filenames into
# $GITHUB_STEP_SUMMARY. The renderer must escape them (console#25337) so the
# Summary page shows the literal filename instead of a live link.
HOSTILE="$(mktemp -d)"
mkdir -p "$HOSTILE/scripts/__tests__" "$HOSTILE/.github/workflows"
cp "$CHECKER" "$HOSTILE/scripts/check-script-suite-wiring.sh"
cp "${REPO_ROOT}/scripts/lib_md_escape.sh" "$HOSTILE/scripts/lib_md_escape.sh"
: > "$HOSTILE/.github/script-suite-wiring-allowlist.txt"
EVIL='evil`[n](evil.example)<b>.test.sh'
printf '#!/bin/bash\nexit 0\n' > "$HOSTILE/scripts/__tests__/$EVIL"
OUT="$(cd "$HOSTILE" && GITHUB_STEP_SUMMARY="$HOSTILE/summary.md" bash scripts/check-script-suite-wiring.sh 2>&1)"; RC=$?
SUMMARY="$(cat "$HOSTILE/summary.md" 2>/dev/null || true)"
if [ "$RC" -eq 1 ] \
  && grep -q 'evil&#96;&#91;n&#93;(evil.example)&lt;b&gt;.test.sh' <<< "$SUMMARY" \
  && ! grep -qF '`[n]' <<< "$SUMMARY"; then
  pass "hostile suite filename renders escaped (no live link syntax in the summary)"
else
  fail "hostile suite filename renders escaped" "rc=$RC summary=$SUMMARY"
fi
rm -rf "$HOSTILE"

# ============================================================================
summary
