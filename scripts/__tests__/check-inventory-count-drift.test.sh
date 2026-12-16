#!/bin/bash
# scripts/__tests__/check-inventory-count-drift.test.sh
#
# Source-driven drift guard for the docs/INVENTORY.md Summary counts
# (console#25685, the third audited instance of the repo-content count
# drift class after #25653 and homebrew-tap#952: a maintained doc states a
# numeric count of repo content, the count drifts from its source, and
# nothing compares them - "Cards with Live Data" said 88 while the runtime
# set held 90, and the modal-infra count said 8 while the directory held
# 16, both caught by hand days or months after the drift landed).
#
# The check under test (scripts/check-inventory-count-drift.sh) recomputes
# every Summary-table count from the source the row itself names and fails
# on disagreement. This suite verifies the check's own logic against a
# sandbox copy of the repo layout, so the real tree is never mutated:
#
#   1. The real tree passes: every Summary count matches its source.
#   2. A drifted Count cell (doc says 88, source holds 90) fails and the
#      row is named in the output.
#   3. Fixing the doc number back passes.
#   4. A source-side change without a doc touch (one more card type in the
#      manifest) fails the same way - the PR-time direction.
#   5. A new modal file under components/ fails the modal row.
#   6. A new drill-down view file fails the views row.
#   7. A new ROUTES constant fails the route-constants row.
#   8. A deleted Summary row fails as "no row found" rather than passing
#      vacuously (a deleted row must not silence its derivation).
#   9. The composite-count form ("59 (1 main + 58 dedicated)") reads its
#      leading integer, so composite cells do not false-positive.
#
# Usage:
#   bash scripts/__tests__/check-inventory-count-drift.test.sh
#
# Requirements: bash 4+, node, mktemp. No network, no web/ install - the
# same minimal built-in harness as the neighboring *.test.sh suites.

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

# ============================================================================
# Locate the files under test
# ============================================================================

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CHECKER="${REPO_ROOT}/scripts/check-inventory-count-drift.sh"

[ -f "$CHECKER" ] || { echo "inventory-count-drift: missing check under test: $CHECKER" >&2; exit 1; }
[ -f "${REPO_ROOT}/docs/INVENTORY.md" ] || { echo "missing docs/INVENTORY.md" >&2; exit 1; }

# ============================================================================
# Sandbox: a copy of the real layout (the real INVENTORY.md, the real
# source files the summary rows name), so the check runs against genuinely
# current derivations without touching the working tree.
# ============================================================================

SANDBOX="$(mktemp -d)"
trap 'rm -rf "$SANDBOX"' EXIT

mkdir -p "$SANDBOX/scripts" "$SANDBOX/docs"
cp "$CHECKER" "$SANDBOX/scripts/check-inventory-count-drift.sh"
cp "${REPO_ROOT}/docs/INVENTORY.md" "$SANDBOX/docs/INVENTORY.md"

# Single-file sources the Summary rows name, copied whole: the
# derivations read them exactly as the doc describes.
for src in \
  web/src/config/dashboards/index.ts \
  web/src/routes/routeTitles.ts \
  web/src/config/routes.ts \
  web/src/components/cards/card-registry-manifest.json \
  web/src/components/cards/cardDescriptors.registry.ts \
  web/src/hooks/useDrillDown.actions.ts \
  web/src/components/ui/StatsBlockDefinitions.ts ; do
  mkdir -p "$SANDBOX/$(dirname "$src")"
  cp "${REPO_ROOT}/$src" "$SANDBOX/$src"
done
# The walking derivations need whole directories: the modal row walks all
# of web/src/components (every *Modal*/*Dialog* file in any subdir), the
# drill-wired row walks web/src/components/cards, and the infra count
# walks web/src/lib/modals. Copy those trees whole (the suite mutates
# only the sandbox, never the real tree).
mkdir -p "$SANDBOX/web/src/components" "$SANDBOX/web/src/lib"
cp -r "${REPO_ROOT}/web/src/components/." "$SANDBOX/web/src/components/"
cp -r "${REPO_ROOT}/web/src/lib/modals" "$SANDBOX/web/src/lib/modals"

run_checker() {
  ( cd "$SANDBOX" && bash "$SANDBOX/scripts/check-inventory-count-drift.sh" 2>&1 )
}

# ============================================================================
# Tests
# ============================================================================

echo ""
echo "docs/INVENTORY.md count drift guard (console#25685)"
echo ""

# --- 1. The REAL tree passes ------------------------------------------------

REAL_OUT="$( cd "$REPO_ROOT" && bash "$CHECKER" 2>&1 )"; REAL_RC=$?
if [ "$REAL_RC" -eq 0 ]; then
  pass "the real docs/INVENTORY.md Summary counts all match their named sources"
else
  fail "the real tree passes its own check" "rc=$REAL_RC; output: $(echo "$REAL_OUT" | head -8 | tr '\n' ' ')"
fi

# --- 2. Sandbox clean state --------------------------------------------------

OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "sandbox: the copied layout passes"
else
  fail "sandbox: the copied layout passes" "got rc=$RC, output: $(echo "$OUT" | head -5 | tr '\n' ' ')"
fi

# --- 3. A DRIFTED doc count fails and the row is named ------------------------

# The #25685-instance shape: drift the live 'Cards with Live Data' count (whatever
# the real doc currently says) down to a stale 88. The pattern reads the current
# cell rather than hardcoding the count, so a legitimate doc-count refresh in a
# later PR does not silently un-match this sed and break the drift test itself
# (the failure mode the agentic_detection_runs registration hit when the live
# count moved 93 -> 94).
sed -i -E 's/\| Cards with Live Data \| [0-9]+ \|/| Cards with Live Data | 88 |/' "$SANDBOX/docs/INVENTORY.md"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "Cards with Live Data"; then
  pass "a drifted Count cell fails the check and the row is named in the output"
else
  fail "a drifted doc count fails the check" "got rc=$RC, output: $(echo "$OUT" | head -4 | tr '\n' ' ')"
fi

# --- 4. Fixing the doc number back passes --------------------------------------

# Restore the sandbox's cell to the REAL doc's current count (read from the
# source of truth, not hardcoded), so test 2's clean state is restored exactly
# however the live count evolves.
REAL_LIVE_COUNT="$(grep -E '^\| Cards with Live Data \|' "$REPO_ROOT/docs/INVENTORY.md" | grep -oE '[0-9]+' | head -1)"
sed -i -E "s/\| Cards with Live Data \| 88 \|/| Cards with Live Data | ${REAL_LIVE_COUNT} |/" "$SANDBOX/docs/INVENTORY.md"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "correcting the doc count in the same PR passes the check"
else
  fail "corrected doc count passes" "got rc=$RC, output: $(echo "$OUT" | head -4 | tr '\n' ' ')"
fi

# --- 5. A source-side change without a doc touch fails --------------------------

# One more card type in the manifest the doc does not know about yet.
node - "$SANDBOX" <<'NODE'
const fs = require('fs');
const p = process.argv[2] + '/web/src/components/cards/card-registry-manifest.json';
const m = JSON.parse(fs.readFileSync(p, 'utf8'));
m.cardTypes.push('zzz_gate_test_card');
fs.writeFileSync(p, JSON.stringify(m, null, 1));
NODE
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "Card Types"; then
  pass "a source-side change (new card type) without a doc touch fails and names the row"
else
  fail "source-side drift fails the check" "got rc=$RC, output: $(echo "$OUT" | head -4 | tr '\n' ' ')"
fi
node - "$SANDBOX" <<'NODE'
const fs = require('fs');
const p = process.argv[2] + '/web/src/components/cards/card-registry-manifest.json';
const m = JSON.parse(fs.readFileSync(p, 'utf8'));
m.cardTypes = m.cardTypes.filter((c) => c !== 'zzz_gate_test_card');
fs.writeFileSync(p, JSON.stringify(m, null, 1));
NODE

# --- 6. A new modal file fails the modal row ------------------------------------

touch "$SANDBOX/web/src/components/clusters/ZzzGateTestModal.tsx"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "Standalone Modal/Dialog files"; then
  pass "a new *Modal* file under components/ fails the modal row"
else
  fail "new modal file fails the modal row" "got rc=$RC, output: $(echo "$OUT" | head -4 | tr '\n' ' ')"
fi
rm "$SANDBOX/web/src/components/clusters/ZzzGateTestModal.tsx"

# --- 7. A new drill-down view fails the views row ---------------------------------

touch "$SANDBOX/web/src/components/drilldown/views/ZzzGateTestDrillDown.tsx"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "Drill-Down Views"; then
  pass "a new *DrillDown.tsx view file fails the views row"
else
  fail "new drill-down view fails the views row" "got rc=$RC, output: $(echo "$OUT" | head -4 | tr '\n' ' ')"
fi
rm "$SANDBOX/web/src/components/drilldown/views/ZzzGateTestDrillDown.tsx"

# --- 8. A new ROUTES constant fails the route-constants row ------------------------

sed -i "s|^  HOME: '/',|  HOME: '/',\n  ZZZ_GATE_TEST: '/zzz-gate-test',|" "$SANDBOX/web/src/config/routes.ts"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "Route Constants"; then
  pass "a new ROUTES constant fails the route-constants row"
else
  fail "new route constant fails the route row" "got rc=$RC, output: $(echo "$OUT" | head -4 | tr '\n' ' ')"
fi
cp "${REPO_ROOT}/web/src/config/routes.ts" "$SANDBOX/web/src/config/routes.ts"

# --- 9. A deleted Summary row fails rather than passing vacuously -------------------

sed -i '/| Cards with Demo Data | 44 |/d' "$SANDBOX/docs/INVENTORY.md"
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "no Summary-table row found"; then
  pass "a deleted Summary row fails as 'no row found' instead of passing vacuously"
else
  fail "deleted row fails loudly" "got rc=$RC, output: $(echo "$OUT" | head -4 | tr '\n' ' ')"
fi
cp "${REPO_ROOT}/docs/INVENTORY.md" "$SANDBOX/docs/INVENTORY.md"

# --- 10. The composite-count form reads its leading integer --------------------------

# "59 (1 main + 58 dedicated)" must compare as 59, not fail to parse.
OUT="$(run_checker)"; RC=$?
if [ "$RC" -eq 0 ]; then
  pass "composite Count cells ('59 (1 main + 58 dedicated)') parse by leading integer"
else
  fail "composite cells parse" "got rc=$RC, output: $(echo "$OUT" | head -4 | tr '\n' ' ')"
fi

# ============================================================================
summary
