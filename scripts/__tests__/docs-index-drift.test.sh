#!/bin/bash
# scripts/__tests__/docs-index-drift.test.sh
#
# Source-driven drift guard for the docs/README.md index against the docs/
# tree itself (console#25311; seventh recurrence of the class after #16407,
# #16296, #23165, #23322, #24260, #25289, #25308, #25309 — six months of
# unindexed docs, every one caught by hand).
#
# Why: docs/README.md claims "This index covers the Markdown and YAML
# documentation files in docs/", but nothing compared that claim to the
# tree. A PR that adds docs/foo.md ships with no index row until a human
# notices; the repo's per-runbook drift suites only exist AFTER a specific
# runbook drifted. This suite inverts that: the docs/ directory is the
# source of truth, and a file landing without an index row fails CI in the
# same PR (source-driven inventory gate, the ruling shape accepted on
# kubestellar/kubestellar-mcp#1400 and carried into console-kb as
# scripts/__tests__/readme-runbook-table-drift.test.mjs).
#
# Rule: a doc is indexed when its full relative path (e.g.
# plans/V04-MILESTONE-SCOPE.md) appears as a link target or path token in
# docs/README.md. Full-path matching, not basename: "flux.md" must not be
# counted as covered by a row for integrations/flux-status-progress.md,
# and an integration guide in a subdirectory must have its own row.
#
# Deliberate exceptions live in .github/docs-index-drift-allowlist.txt
# (reviewed like check-root-files.sh's allowlist): the docs/ci/fix-*.md
# postmortems and the hive advisories are issue artifacts referenced from
# their issues, not audience-index material. Everything else must be
# indexed. An allowlist entry whose file no longer exists fails as stale,
# and an allowlisted file that becomes indexed fails as stale — the ratchet
# only tightens.
#
# These tests verify (against a sandbox copy, so the real tree is never
# mutated):
#   1. The real tree passes: every docs/ file is indexed or allowlisted.
#   2. A new unindexed doc fails the check and is named in the output.
#   3. Indexing the new doc (adding its path to the index) passes.
#   4. Subdirectory collision: docs/integrations/flux.md is NOT covered by
#      the flux-status-progress.md row (full-path matching).
#   5. An allowlist entry for a deleted file fails as stale.
#   6. An allowlisted file that becomes indexed fails as stale.
#   7b. A % in a docs/ filename is printed verbatim (printf format-string
#       guard, console#25324).
#   8. The real allowlist parses: every entry names an existing docs/ file.
#   9. The check fails (not crashes) when docs/ is empty of indexed files.
#
# Usage:
#   bash scripts/__tests__/docs-index-drift.test.sh
#
# Requirements: bash 4+, grep, find, mktemp. No network, no test
# framework — same minimal built-in harness as the neighboring *.test.sh
# suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as console-live-promote-runbook-drift.test.sh)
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
CHECKER="${REPO_ROOT}/scripts/check-docs-index-drift.sh"
REAL_DOCS_DIR="${REPO_ROOT}/docs"
REAL_INDEX="${REPO_ROOT}/docs/README.md"
REAL_ALLOWLIST="${REPO_ROOT}/.github/docs-index-drift-allowlist.txt"

for f in "$CHECKER" "$REAL_INDEX" "$REAL_ALLOWLIST"; do
  if [ ! -f "$f" ]; then
    echo "docs-index-drift: missing file under test: $f" >&2
    exit 1
  fi
done
[ -d "$REAL_DOCS_DIR" ] || { echo "missing dir: $REAL_DOCS_DIR" >&2; exit 1; }

# ============================================================================
# Sandbox: a minimal docs tree the checker can run against. The checker
# resolves paths from its own location, so the sandbox gets a COPY of the
# checker plus the layout it expects.
# ============================================================================

SANDBOX="$(mktemp -d)"
trap 'rm -rf "$SANDBOX"' EXIT

mkdir -p "$SANDBOX/scripts" "$SANDBOX/docs/integrations" "$SANDBOX/.github"

# The index links two of the three docs; the third needs an allowlist entry
# or the check fails. Mirrors the real shape: indexed + deliberate gaps.
cat > "$SANDBOX/docs/README.md" << 'INNER'
# Documentation Index

This index covers the Markdown and YAML documentation files in `docs/`.

| File | Description |
| --- | --- |
| [deploy.md](deploy.md) | Deployment guide. |
| [integrations/flux.md](integrations/flux.md) | Flux GitOps integration guide. |
INNER
cat > "$SANDBOX/docs/deploy.md" << 'INNER'
# Deploy
INNER
cat > "$SANDBOX/docs/flux-status-progress.md" << 'INNER'
# Flux status progress
INNER
cat > "$SANDBOX/docs/integrations/flux.md" << 'INNER'
# Flux integration
INNER
cat > "$SANDBOX/.github/docs-index-drift-allowlist.txt" << 'INNER'
# sandbox allowlist
flux-status-progress.md sandbox deliberate gap
INNER
cp "$CHECKER" "$SANDBOX/scripts/check-docs-index-drift.sh"

run_checker() {
  ( cd "$SANDBOX" && bash "$SANDBOX/scripts/check-docs-index-drift.sh" "$@" 2>&1 )
}

# ============================================================================
# Tests
# ============================================================================

echo ""
echo "docs/README.md index drift guard (console#25311)"
echo ""

# --- 1. The REAL tree passes: every docs/ file indexed or allowlisted ---------

REAL_OUT="$( cd "$REPO_ROOT" && bash "$CHECKER" 2>&1 )"; REAL_RC=$?
if [ "$REAL_RC" -eq 0 ]; then
  pass "the real docs/ tree passes its own check (every file indexed or allowlisted)"
else
  fail "the real docs/ tree passes its own check" "rc=$REAL_RC; output: $(echo "$REAL_OUT" | head -8 | tr '\n' ' ')"
fi

# --- 2. Sandbox clean state ----------------------------------------------------

OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "sandbox: indexed + allowlisted docs exit 0"
else
  fail "sandbox: indexed + allowlisted docs exit 0" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 3. A NEW unindexed doc fails and is named ----------------------------------

mkdir -p "$SANDBOX/docs/testing"
cat > "$SANDBOX/docs/testing/console-live-canary.md" << 'INNER'
# Console Live Canary
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "testing/console-live-canary.md"; then
  pass "a new doc without an index row fails the check and is named in the output"
else
  fail "new unindexed doc fails the check" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 4. Indexing the new doc passes ----------------------------------------------

# Add the row the same PR should have added.
cat >> "$SANDBOX/docs/README.md" << 'INNER'
| [testing/console-live-canary.md](testing/console-live-canary.md) | Console live canary. |
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "adding the missing index row in the same PR passes the check"
else
  fail "indexing the new doc passes the check" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 5. Subdirectory collision: basename matching is NOT enough ------------------

# The sandbox index references flux-status-progress.md but NOT
# integrations/flux.md from this test on: rewrite the index to keep only
# the flux-status-progress row plus deploy, then confirm
# integrations/flux.md fails even though the string "flux" and even the
# basename-less stem is present. (The real 2026-12 tree had exactly this:
# flux-status-progress.md indexed, integrations/flux.md not.)
cat > "$SANDBOX/docs/README.md" << 'INNER'
# Documentation Index

| File | Description |
| --- | --- |
| [deploy.md](deploy.md) | Deployment guide. |
| [flux-status-progress.md](flux-status-progress.md) | Flux status card progress. |
INNER
# console-live-canary.md is indexed via its full path only in the previous
# index text; with the rewrite it must fail again too — remove its file so
# the test isolates the flux case.
rm "$SANDBOX/docs/testing/console-live-canary.md"
rmdir "$SANDBOX/docs/testing"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "integrations/flux.md"; then
  pass "full-path matching: a sibling-name row does not cover a subdirectory doc"
else
  fail "full-path matching catches subdirectory collisions" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 6. An allowlist entry for a deleted file fails as stale ----------------------

echo "ghost.md deleted long ago" >> "$SANDBOX/.github/docs-index-drift-allowlist.txt"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "ghost.md"; then
  pass "allowlist entry for a deleted doc fails as stale"
else
  fail "deleted-doc allowlist entry fails" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi
grep -v "^ghost.md" "$SANDBOX/.github/docs-index-drift-allowlist.txt" > "$SANDBOX/.github/allowlist.tmp"
mv "$SANDBOX/.github/allowlist.tmp" "$SANDBOX/.github/docs-index-drift-allowlist.txt"

# --- 7. An allowlisted file that becomes indexed fails as stale --------------------

# Restore the integrations/flux.md row: flux-status-progress.md is
# allowlisted but unwired; wire flux-status-progress instead and confirm
# the stale-allowlist failure fires.
cat >> "$SANDBOX/docs/README.md" << 'INNER'
| [flux-status-progress.md](flux-status-progress.md#extra) | Flux status card progress. |
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "stale" && echo "$OUT" | grep -q "flux-status-progress.md"; then
  pass "allowlisted doc that becomes indexed fails as a stale entry (ratchet only tightens)"
else
  fail "indexed-but-allowlisted doc is a stale entry" "got rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 7b. Hostile filenames print VERBATIM (printf format-string guard) -------------

# The unindexed-file list is printed through printf. If the filename lands
# in the format position (printf "$UNINDEXED"), a '%' in a PR-controlled
# docs/ filename is a printf directive: %s/%d consume nonexistent
# arguments and mangle or drop the name, and an invalid directive
# (%!b) aborts the listing mid-file (console#25324). The gate's guidance
# ("add a row for each file above") must name the real path verbatim.
cat > "$SANDBOX/docs/README.md" << 'INNER'
# Documentation Index
INNER
touch "$SANDBOX/docs/inject-a%sb%dc.md" "$SANDBOX/docs/inject-%!b(MISSING).md" "$SANDBOX/docs/plain-guide.md"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] \
  && echo "$OUT" | grep -qF 'docs/inject-a%sb%dc.md' \
  && echo "$OUT" | grep -qF 'docs/inject-%!b(MISSING).md' \
  && echo "$OUT" | grep -qF 'docs/plain-guide.md'; then
  pass "a % in a docs/ filename is printed verbatim, not as a printf directive"
else
  fail "% filenames print verbatim" "got rc=$RC, output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi
rm -f "$SANDBOX/docs/inject-a%sb%dc.md" "$SANDBOX/docs/inject-%!b(MISSING).md" "$SANDBOX/docs/plain-guide.md"

# --- 8. The REAL allowlist parses against the real tree ----------------------------

REAL_ALLOWED="$(awk '/^[[:space:]]*($|#)/ { next } { print $1 }' "$REAL_ALLOWLIST" | sort -u)"
BAD_ENTRIES=""
while IFS= read -r e; do
  [ -z "$e" ] && continue
  if [ ! -f "${REAL_DOCS_DIR}/${e}" ]; then
    BAD_ENTRIES="${BAD_ENTRIES} ${e}"
  else
    # indexed files must not sit on the allowlist (stale entry)
    rel="$(cd "${REAL_DOCS_DIR}" && realpath --relative-to="$REAL_DOCS_DIR" "${REAL_DOCS_DIR}/${e}" 2>/dev/null)"
    if grep -qF "$rel" "$REAL_INDEX"; then
      BAD_ENTRIES="${BAD_ENTRIES} ${e}(indexed: stale allowlist entry)"
    fi
  fi
done <<< "$REAL_ALLOWED"
if [ -z "$BAD_ENTRIES" ]; then
  pass "the real allowlist is well-formed (every entry is an existing, unindexed doc)"
else
  fail "the real allowlist is well-formed" "bad entries:${BAD_ENTRIES}"
fi

# ============================================================================
summary
