#!/bin/bash
# scripts/__tests__/check-component-doc-coverage.test.sh
#
# Regression suite for scripts/check-component-doc-coverage.sh
# (console#26568, third-generation carrier; criterion #26447): the
# floor-file ratchet that pins the docs/components/ reference program's
# measured number to INVENTORY.md. The number moved 43 -> 46 -> 47 -> 51
# across four hand re-measures in five days (Dec 24-27, 2026), each
# stale within the hour it was recorded, because the outreach lane
# merges pages daily and no gate recomputed the join. Existing drift
# gates measure the other directions (doc-to-index #25311, Summary
# counts #25685); this suite guards the component-to-doc direction.
#
# These tests verify (against a sandbox copy, so the real tree is never
# mutated - same minimal harness as the neighboring *.test.sh suites):
#   1. The real tree passes: the measured count equals the floor.
#   2. A deleted page (floor above measured) fails and names the floor.
#   3. An added page (measured above floor) fails and demands the raise
#      - the exact drift class this gate exists to end.
#   4. A floor raised without a page fails (below-floor arm).
#   5. An allowlisted undocumented row is excluded from neither count
#      and stays legal (allowlist does not change the floor).
#   6. An allowlist entry for a documented row fails as stale.
#   7. An allowlist entry naming no INVENTORY row fails as stale.
#   8. A malformed floor file (non-integer) exits 2, not 0.
#   9. TEMPLATE.md and component-criteria.md do not count as pages
#      (the ROADMAP line's stated exclusions).
#
# Usage:
#   bash scripts/__tests__/check-component-doc-coverage.test.sh
#
# Requirements: bash 4+, mktemp. No network, no test framework.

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

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CHECKER="${REPO_ROOT}/scripts/check-component-doc-coverage.sh"
REAL_INVENTORY="${REPO_ROOT}/INVENTORY.md"
REAL_PAGES_DIR="${REPO_ROOT}/docs/components"
REAL_FLOOR="${REPO_ROOT}/.github/component-doc-coverage-floor.txt"
REAL_ALLOWLIST="${REPO_ROOT}/.github/component-doc-coverage-allowlist.txt"

for f in "$CHECKER" "$REAL_INVENTORY" "$REAL_FLOOR" "$REAL_ALLOWLIST"; do
  if [ ! -f "$f" ]; then
    echo "component-doc-coverage: missing file under test: $f" >&2
    exit 1
  fi
done
[ -d "$REAL_PAGES_DIR" ] || { echo "missing dir: $REAL_PAGES_DIR" >&2; exit 1; }

SANDBOX="$(mktemp -d)"
trap 'rm -rf "$SANDBOX"' EXIT

mkdir -p "$SANDBOX/scripts" "$SANDBOX/docs/components" "$SANDBOX/.github"
cp "$CHECKER" "$SANDBOX/scripts/check-component-doc-coverage.sh"
chmod +x "$SANDBOX/scripts/check-component-doc-coverage.sh"

# A minimal, self-consistent tree: 3 card rows, 2 documented (AlphaCard,
# BetaCard), 1 undocumented (GammaCard). The checker resolves paths from
# its own location, so the sandbox IS the repo root for the copy.
cat > "$SANDBOX/INVENTORY.md" <<'INNER'
# Sandbox Inventory

## Dashboard Card Components

| Component | File | Type |
|-----------|------|------|
| AlphaCard | web/src/components/cards/AlphaCard.tsx | `alpha` |
| BetaCard | web/src/components/cards/sub/BetaWidget.tsx | `beta` |
| GammaCard | web/src/components/cards/GammaCard.tsx | `gamma` |
INNER

cat > "$SANDBOX/docs/components/AlphaCard.md" <<'INNER'
# AlphaCard
INNER
# documents BetaCard via file basename (BetaWidget), the join's second arm
cat > "$SANDBOX/docs/components/BetaWidget.md" <<'INNER'
# BetaWidget
INNER
# must NOT count as a page
cat > "$SANDBOX/docs/components/TEMPLATE.md" <<'INNER'
# Template
INNER
cat > "$SANDBOX/docs/components/component-criteria.md" <<'INNER'
# Criteria
INNER

printf '2\n' > "$SANDBOX/.github/component-doc-coverage-floor.txt"
: > "$SANDBOX/.github/component-doc-coverage-allowlist.txt"

run_check() {
  ( cd "$SANDBOX" && ./scripts/check-component-doc-coverage.sh 2>&1 )
}

# --- 1. Real tree passes ---------------------------------------------------
REAL_OUT="$("$CHECKER")"
REAL_RC=$?
if [ "$REAL_RC" -eq 0 ]; then
  pass "real tree passes (floor == measured)"
else
  fail "real tree passes" "exit $REAL_RC: $REAL_OUT"
fi

# --- 2. Deleted page falls below the floor ---------------------------------
rm "$SANDBOX/docs/components/BetaWidget.md"
OUT="$(run_check)"
RC=$?
if [ "$RC" -eq 1 ] && printf '%s' "$OUT" | grep -q "fell below the floor"; then
  pass "deleted page fails below-floor"
else
  fail "deleted page fails below-floor" "exit $RC"
fi
printf '2\n' > "$SANDBOX/.github/component-doc-coverage-floor.txt"
cat > "$SANDBOX/docs/components/BetaWidget.md" <<'INNER'
# BetaWidget
INNER

# --- 3. Added page rises above the floor (the drift class) ------------------
cat > "$SANDBOX/docs/components/GammaCard.md" <<'INNER'
# GammaCard
INNER
OUT="$(run_check)"
RC=$?
if [ "$RC" -eq 1 ] && printf '%s' "$OUT" | grep -q "rose above the floor"; then
  pass "added page fails above-floor (drift caught)"
else
  fail "added page fails above-floor" "exit $RC"
fi
printf '3\n' > "$SANDBOX/.github/component-doc-coverage-floor.txt"
OUT="$(run_check)"
RC=$?
if [ "$RC" -eq 0 ]; then
  pass "raised floor passes"
else
  fail "raised floor passes" "exit $RC: $OUT"
fi
rm "$SANDBOX/docs/components/GammaCard.md"
printf '2\n' > "$SANDBOX/.github/component-doc-coverage-floor.txt"

# --- 4. Floor raised without a page (below-floor arm) -----------------------
printf '4\n' > "$SANDBOX/.github/component-doc-coverage-floor.txt"
OUT="$(run_check)"
RC=$?
if [ "$RC" -eq 1 ] && printf '%s' "$OUT" | grep -q "fell below the floor"; then
  pass "over-high floor fails"
else
  fail "over-high floor fails" "exit $RC"
fi
printf '2\n' > "$SANDBOX/.github/component-doc-coverage-floor.txt"

# --- 5. Allowlisted undocumented row stays legal ----------------------------
printf 'GammaCard deliberately deferred (sandbox test)\n' \
  > "$SANDBOX/.github/component-doc-coverage-allowlist.txt"
OUT="$(run_check)"
RC=$?
if [ "$RC" -eq 0 ]; then
  pass "allowlisted deferral passes"
else
  fail "allowlisted deferral passes" "exit $RC: $OUT"
fi

# --- 6. Allowlist entry for a documented row fails as stale -----------------
printf 'AlphaCard documented, not deferred\n' \
  > "$SANDBOX/.github/component-doc-coverage-allowlist.txt"
OUT="$(run_check)"
RC=$?
if [ "$RC" -eq 1 ] && printf '%s' "$OUT" | grep -q "now documented"; then
  pass "stale allowlist (documented row) fails"
else
  fail "stale allowlist (documented row) fails" "exit $RC"
fi

# --- 7. Allowlist entry naming no INVENTORY row fails as stale --------------
printf 'NoSuchRow gone\n' \
  > "$SANDBOX/.github/component-doc-coverage-allowlist.txt"
OUT="$(run_check)"
RC=$?
if [ "$RC" -eq 1 ] && printf '%s' "$OUT" | grep -q "no such INVENTORY row"; then
  pass "stale allowlist (vanished row) fails"
else
  fail "stale allowlist (vanished row) fails" "exit $RC"
fi
: > "$SANDBOX/.github/component-doc-coverage-allowlist.txt"

# --- 8. Malformed floor file exits 2 ----------------------------------------
printf 'fifty-one\n' > "$SANDBOX/.github/component-doc-coverage-floor.txt"
OUT="$(run_check)"
RC=$?
if [ "$RC" -eq 2 ]; then
  pass "malformed floor exits 2"
else
  fail "malformed floor exits 2" "exit $RC"
fi
printf '2\n' > "$SANDBOX/.github/component-doc-coverage-floor.txt"

# --- 9. TEMPLATE and criteria pages do not count ----------------------------
# Remove both real pages' documentation by pointing the floor at 2 while
# only TEMPLATE/criteria + one real page exist: delete AlphaCard.md so
# only BetaWidget.md documents, floor 2 -> below-floor. If TEMPLATE.md
# counted as a page the count would stay 2 and the check would pass.
rm "$SANDBOX/docs/components/AlphaCard.md"
OUT="$(run_check)"
RC=$?
if [ "$RC" -eq 1 ]; then
  pass "TEMPLATE/criteria do not count as pages"
else
  fail "TEMPLATE/criteria do not count as pages" "exit $RC (counted excluded files?)"
fi
cat > "$SANDBOX/docs/components/AlphaCard.md" <<'INNER'
# AlphaCard
INNER

summary
