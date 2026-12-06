#!/bin/bash
# scripts/__tests__/issue-labels.test.sh
#
# Regression suite for scripts/check-issue-labels.sh (console#25365):
# the rule that a pre-filled issue URL must only name labels that
# exist in its target repository, enforced as a static comparison of
# web/src label literals against .github/issue-labels-allowlist.txt
# instead of review discipline alone.
#
# The finding this guards: GitHub drops unknown labels from
# issues/new?...&labels=x,y silently, so the issue arrives
# uncategorized and invisible to the triage view the label was chosen
# for. Four independent introductions in nine months (#25322's
# ai-mission/community-improvement against console-kb, the ACMM
# feedback loop's criterion-feedback since #8284, the Übersicht
# widget generators' area/widgets since #14873, the SubmitToKB
# dialog's new-mission since #25218), and both one-off fixes shipped
# negative-list tests that stay green when the NEXT nonexistent label
# lands - verified by mutation in #25365. This suite fails instead.
#
# Tests (against a sandbox copy, so the real tree is never mutated):
#   1.  The real repo is FAILING today on purpose: every currently
#       nonexistent label (area/widgets, criterion-feedback,
#       ai-mission, community-improvement, new-mission) is named in
#       the failure output. (Red-first landing: flip to "passes" once
#       the literals are fixed or the labels are created. Until the
#       workflow wiring lands from a workflows-capable lane, this
#       suite is the runnable half of the gate.)
#   2.  Sandbox clean state: a label-bearing URL whose labels are all
#       allowlisted exits 0.
#   3.  Class L: a URL naming an unlisted label fails and the label
#       is named in the output (the drop-silently bug).
#   4.  Class L resolution: adding the label to the allowlist passes.
#   5.  Class L via the URL-encoded form (labels=kind%2Ffeature)
#       decodes and matches the plain allowlist entry kind/feature.
#   6.  Class L resolution via literal fix: replacing the bad label
#       with an allowlisted one passes.
#   7.  Builder call shape: buildGitHubIssueUrl({ owner: 'o', repo:
#       'r', labels: ['a', 'b'] }) sites are checked like URL sites.
#   8.  Builder with local const labels array (const labels =
#       ['a','b'] ... labels,) resolves the array by name.
#   9.  Builder with imported owner/repo constants (CONSOLE_KB_OWNER
#       / CONSOLE_KB_REPO) resolves to the defining literals.
#   10. Class T: a label-bearing URL against a target repo with NO
#       allowlist entries at all fails with the repo named.
#   11. Class S: an allowlist entry no site names anymore fails as
#       stale (the ratchet only tightens).
#   12. Dynamic labels slot: a labels array containing a variable
#       (missionClass) is reported as unreadable, not silently
#       skipped - a label the gate cannot read is a label the gate
#       cannot verify.
#   13. Test files are excluded: a *.test.tsx with a bad label does
#       not fail the check (extraction scope is production code).
#
# Usage:
#   bash scripts/__tests__/issue-labels.test.sh
#
# Requirements: bash 4+, grep, python3, mktemp. No network, no test
# framework - same minimal built-in harness as the neighboring
# *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as docs-index-drift.test.sh)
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
CHECKER="${REPO_ROOT}/scripts/check-issue-labels.sh"
REAL_ALLOWLIST="${REPO_ROOT}/.github/issue-labels-allowlist.txt"

for f in "$CHECKER" "$REAL_ALLOWLIST"; do
  if [ ! -f "$f" ]; then
    echo "issue-labels: missing file under test: $f" >&2
    exit 1
  fi
done

# ============================================================================
# Sandbox: minimal repo shape the checker expects (web/src tree +
# .github/issue-labels-allowlist.txt). The checker resolves paths from
# its own location, so the sandbox gets a copy of the checker itself.
# ============================================================================

fresh_sandbox() {
  SANDBOX="$(mktemp -d)"
  mkdir -p "$SANDBOX/scripts" "$SANDBOX/.github" "$SANDBOX/web/src/lib"

  cp "$CHECKER" "$SANDBOX/scripts/check-issue-labels.sh"

  # Clean allowlist: one target repo, the two labels the clean
  # source uses (an unused entry would fail class S by design).
  cat > "$SANDBOX/.github/issue-labels-allowlist.txt" << 'INNER'
# sandbox allowlist
kubestellar/console kind/bug
kubestellar/console acmm
INNER

  # Clean source: one literal URL site, all labels allowlisted.
  cat > "$SANDBOX/web/src/lib/report.ts" << 'INNER'
export const CONSOLE_REPO = 'kubestellar/console'

export function bugUrl(title: string, body: string): string {
  return `https://github.com/${CONSOLE_REPO}/issues/new?title=${title}&body=${body}&labels=kind/bug,acmm`
}
INNER
}

run_checker() {
  ( cd "$SANDBOX" && bash "$SANDBOX/scripts/check-issue-labels.sh" 2>&1 )
}

cleanup_sandbox() {
  [ -n "${SANDBOX:-}" ] && rm -rf "$SANDBOX"
}
trap cleanup_sandbox EXIT

# ============================================================================
# Tests
# ============================================================================

echo ""
echo "issue-labels guard (console#25365)"
echo ""

# --- 1. The REAL repo names every currently-nonexistent label -----------------

REAL_OUT="$( cd "$REPO_ROOT" && bash "$CHECKER" 2>&1 )"; REAL_RC=$?
# Red-first landing state: main still ships the five known-dropped
# labels, so the check fails and names them. When the literals are
# fixed (or the labels created and allowlisted), flip this test to
# expect rc=0.
MISSING_LABELS="area/widgets criterion-feedback ai-mission community-improvement new-mission"
ALL_NAMED=1
for label in $MISSING_LABELS; do
  if ! echo "$REAL_OUT" | grep -q "'$label'"; then
    ALL_NAMED=0
  fi
done
if [ "$REAL_RC" -eq 1 ] && [ "$ALL_NAMED" -eq 1 ]; then
  pass "the real repo fails today, naming every known-dropped label (red-first; flip when fixed)"
else
  fail "the real repo names every known-dropped label" \
    "rc=$REAL_RC all_named=$ALL_NAMED; output: $(echo "$REAL_OUT" | head -6 | tr '\n' ' ')"
fi

# --- 2. Sandbox clean state ----------------------------------------------------

fresh_sandbox
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q "OK"; then
  pass "sandbox: clean state (all labels allowlisted) exits 0"
else
  fail "sandbox: clean state exits 0" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 3. Class L: unlisted label fails and is named ------------------------------

cat > "$SANDBOX/web/src/lib/report.ts" << 'INNER'
export const CONSOLE_REPO = 'kubestellar/console'

export function bugUrl(title: string, body: string): string {
  return `https://github.com/${CONSOLE_REPO}/issues/new?title=${title}&body=${body}&labels=kind/bug,acmm,does-not-exist`
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "'does-not-exist'"; then
  pass "class L: an unlisted label fails and is named"
else
  fail "class L: unlisted label fails" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 4. Class L resolution: allowlisting the label passes ------------------------

echo "kubestellar/console does-not-exist" >> "$SANDBOX/.github/issue-labels-allowlist.txt"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "class L resolution: adding the label to the allowlist passes"
else
  fail "class L resolution: allowlist entry passes" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 5. URL-encoded label values decode against plain entries -------------------

fresh_sandbox
cat > "$SANDBOX/.github/issue-labels-allowlist.txt" << 'INNER'
# sandbox allowlist (exactly the label the URL below uses)
kubestellar/console kind/feature
INNER
cat > "$SANDBOX/web/src/lib/report.ts" << 'INNER'
export function featureUrl(title: string): string {
  return `https://github.com/kubestellar/console/issues/new?title=${title}&labels=kind%2Ffeature`
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "URL-encoded labels=kind%2Ffeature matches the plain kind/feature entry"
else
  fail "URL-encoded label decodes" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 6. Class L resolution via literal fix --------------------------------------

fresh_sandbox
cat > "$SANDBOX/web/src/lib/report.ts" << 'INNER'
export const CONSOLE_REPO = 'kubestellar/console'

export function bugUrl(title: string, body: string): string {
  return `https://github.com/${CONSOLE_REPO}/issues/new?title=${title}&body=${body}&labels=kind/bug,area/widgets`
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "'area/widgets'"; then
  pass "the widgets class-L shape still fails on main's literal (area/widgets)"
else
  fail "area/widgets fails" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi
# Fix by replacing with an allowlisted label (acmm is in the clean allowlist):
sed -i 's|area/widgets|acmm|' "$SANDBOX/web/src/lib/report.ts"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "class L resolution: correcting the literal passes"
else
  fail "class L resolution: corrected literal passes" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 7. Builder call shape: labels array in the options object -------------------

fresh_sandbox
mkdir -p "$SANDBOX/web/src/lib"
cat > "$SANDBOX/web/src/lib/submit.ts" << 'INNER'
import { buildGitHubIssueUrl } from './githubUrls'

export function open() {
  return buildGitHubIssueUrl({
    owner: 'kubestellar',
    repo: 'console',
    title: 'x',
    labels: ['kind/bug', 'made-up-label'],
  })
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "'made-up-label'"; then
  pass "builder call sites are checked (array literal labels)"
else
  fail "builder call sites checked" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 8. Builder with local const labels array -----------------------------------

fresh_sandbox
cat > "$SANDBOX/web/src/lib/submit.ts" << 'INNER'
import { buildGitHubIssueUrl } from './githubUrls'

export function open() {
  const labels = ['kind/bug', 'another-fake']
  return buildGitHubIssueUrl({
    owner: 'kubestellar',
    repo: 'console',
    title: 'x',
    labels,
  })
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "'another-fake'"; then
  pass "local const labels array is resolved by name"
else
  fail "local const labels resolved" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 9. Builder with imported owner/repo constants ------------------------------

fresh_sandbox
mkdir -p "$SANDBOX/web/src/components/missions"
cat > "$SANDBOX/web/src/components/missions/constants.ts" << 'INNER'
export const CONSOLE_KB_OWNER = 'kubestellar'
export const CONSOLE_KB_REPO = 'console-kb'
INNER
cat > "$SANDBOX/web/src/components/missions/dialog.ts" << 'INNER'
import { buildGitHubIssueUrl } from '../../lib/githubUrls'
import { CONSOLE_KB_OWNER, CONSOLE_KB_REPO } from './constants'

export function open() {
  return buildGitHubIssueUrl({
    owner: CONSOLE_KB_OWNER,
    repo: CONSOLE_KB_REPO,
    title: 'x',
    labels: ['nope-label'],
  })
}
INNER
echo "kubestellar/console-kb nope-label" >> "$SANDBOX/.github/issue-labels-allowlist.txt"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "imported owner/repo constants resolve to their defining literals"
else
  fail "imported constants resolve" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 10. Class T: target repo with no allowlist entries --------------------------

fresh_sandbox
cat > "$SANDBOX/web/src/lib/report.ts" << 'INNER'
export function bugUrl(title: string): string {
  return `https://github.com/kubestellar/console-marketplace/issues/new?title=${title}&labels=kind/bug`
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "kubestellar/console-marketplace" \
   && echo "$OUT" | grep -q "NO"; then
  pass "class T: unregistered target repository fails and is named"
else
  fail "class T: unregistered target fails" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 11. Class S: stale allowlist entry ------------------------------------------

fresh_sandbox
echo "kubestellar/console nobody-uses-this" >> "$SANDBOX/.github/issue-labels-allowlist.txt"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "stale"; then
  pass "class S: an allowlist entry no site names fails as stale"
else
  fail "class S: stale entry fails" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 12. Dynamic labels slot is reported, not skipped ----------------------------

fresh_sandbox
cat > "$SANDBOX/web/src/lib/submit.ts" << 'INNER'
import { buildGitHubIssueUrl } from './githubUrls'

export function open(missionClass: string) {
  return buildGitHubIssueUrl({
    owner: 'kubestellar',
    repo: 'console',
    title: 'x',
    labels: ['new-mission', missionClass],
  })
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "dynamic"; then
  pass "a labels slot holding a variable is reported as unreadable (not skipped)"
else
  fail "dynamic labels slot reported" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

# --- 13. Test files are excluded --------------------------------------------------

fresh_sandbox
mkdir -p "$SANDBOX/web/src/lib"
cat > "$SANDBOX/web/src/lib/submit.test.ts" << 'INNER'
export function testUrl(): string {
  return 'https://github.com/kubestellar/console/issues/new?labels=totally-fake-test-label'
}
INNER
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "test files are outside the extraction scope"
else
  fail "test files excluded" "rc=$RC; output: $(echo "$OUT" | head -6 | tr '\n' ' ')"
fi

summary
