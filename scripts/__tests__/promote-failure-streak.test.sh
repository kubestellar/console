#!/bin/bash
# scripts/__tests__/promote-failure-streak.test.sh
#
# Regression tests for scripts/promote_failure_streak.sh, the streak
# reader for SLO 7's 3-day promote-failure escalation rule (issue
# #26350). SLO 7's objective (docs/SLO.md, merged #26344) names "a
# failure streak of 3 or more consecutive days escalated to the owner
# as a release-channel outage", and until this check landed nothing
# enforced it: every alert layer in this repository is per-run
# (console-live-promote-failure-issue.yml files-or-appends one comment
# per failure; scheduled_workflow_liveness.sh detects workflows that
# stop TRIGGERING, explicitly not consecutive failures of a workflow
# that keeps running). The Dec 18-22 outage read as one ordinary
# recurring issue while the channel was dark 5 days.
#
# All tests run against a fake gh (a stub that answers the Actions API
# query from a fixture table) and a fixed NOW, so nothing here needs
# the network, a token, or the real repository state - the same
# offline-fake-gh shape the scheduled-workflow-liveness suite uses.
#
# These tests verify:
#   1. Clean channel (newest scheduled run green): nothing printed,
#      exit 0.
#   2. A streak at the threshold (3 consecutive scheduled failures)
#      escalates with the exact count, threshold and run list.
#   3. A streak below the threshold (2 failures) is silent.
#   4. The boundary is inclusive: streak == threshold escalates,
#      threshold-1 does not.
#   5. A success ENDS the streak: failures before the newest success
#      count zero, and the run list stops at the success.
#   6. Manual (workflow_dispatch) runs are skipped in both
#      directions: a manual green retry mid-streak does not reset the
#      streak (the Dec 18-22 class: an owner retrying by hand while
#      every scheduled run fails), and a manual failure mid-clean
#      window does not start one.
#   7. A run still in progress (null conclusion) is skipped, not
#      counted as either dark or light.
#   8. Cancelled and timed_out scheduled conclusions count as
#      failures (the channel did not advance).
#   9. A failed query exits 1 and names the workflow (a dead check
#      never reports a false all-clear).
#  10. A malformed gh answer exits 1 (an unparseable projection is a
#      failed read, not a clean window).
#  11. Missing REPOSITORY exits 1 with the env-var error.
#  12. No mode / unknown mode exits 2 with usage.
#  13. A non-integer STREAK_THRESHOLD_DAYS exits 2.
#  14. The output is markdown: header with the detected timestamp,
#      repository and the SLO 7 threshold, one bullet per escalating
#      workflow, run list in the bullet.
#  15. A display name carrying markdown metacharacters is escaped in
#      the output, as are the header table cells (REPOSITORY, the
#      detected timestamp fallback and PATROL_RUN_URL) a pipe- or
#      markup-carrying value cannot split or forge (the renderer
#      boundary rule, console#25337).
#  16. INVERSION (watch-table completeness): every watch-table line
#      names a real workflow file, and the promote workflow the SLO 7
#      row measures is on the table.
#  17. The SLO 7 objective's threshold constant matches the script's
#      default (the objective says 3; the check defaults to 3; a
#      change to either must move both).
#  18. The workflow half is wired: scheduled-workflow-liveness.yml
#      runs this script, and SLO.md's alerting guidance no longer
#      says no automation reads the streak.
#  19. The SLO 7 known-red record names the true last green promote
#      and the mutable-tag serving caveat, and the serving reading is
#      the current one (the record-currency arms of case 19).
#  20. The SLO 7 streak count is the current one (record-currency):
#      the superseded count is refused and the current count, end
#      date and newest run id are required - the same pair of arms
#      SLO 6's row has in bot-roundtrip-failure-issue-drift.test.sh.
#
# Usage:
#   bash scripts/__tests__/promote-failure-streak.test.sh
#
# Requirements: bash 4+, date, mktemp. No network, no test framework -
# same minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as scheduled-workflow-liveness.test.sh)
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
CHECK="${REPO_ROOT}/scripts/promote_failure_streak.sh"
LIVENESS_WF="${REPO_ROOT}/.github/workflows/scheduled-workflow-liveness.yml"
WORKFLOWS_DIR="${REPO_ROOT}/.github/workflows"
SLO_DOC="${REPO_ROOT}/docs/SLO.md"

for f in "$CHECK"; do
  if [ ! -f "$f" ]; then
    echo "promote-failure-streak: missing file under test: $f" >&2
    exit 1
  fi
done
[ -d "$WORKFLOWS_DIR" ] || { echo "missing dir: $WORKFLOWS_DIR" >&2; exit 1; }

# ============================================================================
# The fake gh: answers repos/<repo>/actions/workflows/<file>/runs from a
# fixture table at $FIXTURE (one JSON array of [conclusion, event, id]
# triplets per workflow file, newest-first), so every case below is
# hermetic. Any other invocation fails so a query-shape change in the
# script is caught as a failed query, not silently satisfied.
# ============================================================================

FIXTURE="$(mktemp)"
FAKE_GH="$(mktemp -d)/gh"
mkdir -p "$(dirname "$FAKE_GH")"
cat > "$FAKE_GH" << 'FAKE'
#!/bin/bash
# Fake gh for the streak suite: parses the workflow file out of the
# API path and answers from $FIXTURE. Any other invocation fails so a
# query-shape change in the script is caught as a failed query, not
# silently satisfied.
FIXTURE="${FIXTURE:?}"
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/workflows/*/runs*)
      file="${arg#*actions/workflows/}"
      file="${file%%/*}"
      if [ ! -f "$FIXTURE" ]; then
        echo "fake gh: fixture missing" >&2
        exit 1
      fi
      val="$(grep "^${file}=" "$FIXTURE" | tail -1 | cut -d= -f2-)"
      if [ -z "$val" ]; then
        echo "fake gh: no fixture entry for $file" >&2
        exit 1
      fi
      echo "$val"
      exit 0
      ;;
  esac
done
echo "fake gh: unexpected invocation: $*" >&2
exit 1
FAKE
chmod +x "$FAKE_GH"

# The fixed clock: the header's detected timestamp is measured against
# this NOW so the output is deterministic, not wall-clock dependent.
NOW="2026-12-22T23:30:00Z"

run_check() {
  ( cd "$REPO_ROOT" && REPOSITORY="kubestellar/console" \
      GH="$FAKE_GH" FIXTURE="$FIXTURE" NOW="$NOW" \
      bash scripts/promote_failure_streak.sh check 2>&1 )
}

# set_runs <file> <json-array-of-[conclusion,event,id]>
# The fixture row for one workflow; the array is the run history,
# newest-first, exactly what the runs API returns.
set_runs() {
  printf '%s=%s\n' "$1" "$2" >> "$FIXTURE"
}

# refresh_fixture - the clean-slate default: both watched canaries
# green on their newest scheduled run.
refresh_fixture() {
  : > "$FIXTURE"
  set_runs console-live-promote.yml \
    '[["success","schedule",1003],["success","schedule",1002],["success","schedule",1001]]'
  set_runs console-live-macos-canary.yml \
    '[["success","schedule",2002],["failure","schedule",2001],["success","schedule",2000]]'
}
refresh_fixture
trap 'rm -f "$FIXTURE"; rm -rf "$(dirname "$FAKE_GH")"' EXIT

# ============================================================================
# Tests
# ============================================================================

# --- 1. Clean channel: nothing printed, exit 0 ----------------------------------------

OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && [ -z "$OUT" ]; then
  pass "clean channel (newest scheduled run green) prints nothing and exits 0"
else
  fail "clean channel prints nothing and exits 0" "rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 2. A streak at the threshold escalates -------------------------------------------

# The Dec 18-22 outage shape: 5 consecutive scheduled failures, the
# newest green before them. Threshold 3, so this escalates with the
# full run list.
refresh_fixture
set_runs console-live-promote.yml \
  '[["failure","schedule",1005],["failure","schedule",1004],["failure","schedule",1003],["failure","schedule",1002],["failure","schedule",1001],["success","schedule",1000]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] \
  && echo "$OUT" | grep -qF '`Console Live Promote` (`console-live-promote.yml`)' \
  && echo "$OUT" | grep -qF 'release channel dark for 5 consecutive scheduled runs (threshold 3)' \
  && echo "$OUT" | grep -qF 'runs: 1005, 1004, 1003, 1002, 1001'; then
  pass "a 5-failure streak escalates with count, threshold and run list"
else
  fail "5-failure streak reporting" "rc=$RC, output: $(echo "$OUT" | grep 'release channel' | head -1)"
fi
# The macOS canary in the default fixture has a 1-failure streak:
# only the escalating workflow appears in the output.
if echo "$OUT" | grep -q 'macos'; then
  fail "below-threshold workflow stays out of the output" "the macOS canary's 1-failure streak must not appear"
else
  pass "below-threshold workflow stays out of the output"
fi
refresh_fixture

# --- 3. A streak below the threshold is silent ----------------------------------------

refresh_fixture
set_runs console-live-promote.yml \
  '[["failure","schedule",1002],["failure","schedule",1001],["success","schedule",1000]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && [ -z "$OUT" ]; then
  pass "a 2-failure streak (below threshold 3) is silent"
else
  fail "below-threshold silence" "rc=$RC, output: $(echo "$OUT" | grep 'release channel' | head -1)"
fi
refresh_fixture

# --- 4. The boundary is inclusive ------------------------------------------------------

# Exactly 3 (== threshold) escalates.
refresh_fixture
set_runs console-live-promote.yml \
  '[["failure","schedule",1003],["failure","schedule",1002],["failure","schedule",1001],["success","schedule",1000]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -qF 'dark for 3 consecutive scheduled runs (threshold 3)'; then
  pass "boundary: streak == threshold escalates (inclusive)"
else
  fail "boundary inclusive" "rc=$RC, expected a 3-run streak bullet, got: $(echo "$OUT" | grep 'release channel' | head -1)"
fi
refresh_fixture

# --- 5. A success ends the streak ------------------------------------------------------

# Failures BEFORE the newest success count zero: the streak is the
# trailing run of consecutive failures only.
refresh_fixture
set_runs console-live-promote.yml \
  '[["success","schedule",1005],["failure","schedule",1004],["failure","schedule",1003],["failure","schedule",1002],["failure","schedule",1001]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && [ -z "$OUT" ]; then
  pass "a success at the head of the history ends the streak (old failures count zero)"
else
  fail "success ends the streak" "rc=$RC, output: $(echo "$OUT" | grep 'release channel' | head -1)"
fi
refresh_fixture

# --- 6. Manual runs are skipped in both directions ------------------------------------

# A manual GREEN retry mid-streak must not reset the streak: the Dec
# 18-22 class is every scheduled run failing while an owner grant
# pends, and a hand retry that succeeds says nothing about the
# scheduled channel.
refresh_fixture
set_runs console-live-promote.yml \
  '[["failure","schedule",1004],["success","workflow_dispatch",1003],["failure","schedule",1002],["failure","schedule",1001]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -qF 'dark for 3 consecutive scheduled runs (threshold 3)'; then
  pass "a manual green retry mid-streak does not reset the streak"
else
  fail "manual green retry skipped" "rc=$RC, output: $(echo "$OUT" | grep 'release channel' | head -1)"
fi
refresh_fixture

# A manual FAILURE mid-clean-window does not start a streak either.
refresh_fixture
set_runs console-live-promote.yml \
  '[["success","schedule",1003],["failure","workflow_dispatch",1002],["success","schedule",1001]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && [ -z "$OUT" ]; then
  pass "a manual failure mid-clean-window does not start a streak"
else
  fail "manual failure skipped" "rc=$RC, output: $(echo "$OUT" | grep 'release channel' | head -1)"
fi
refresh_fixture

# --- 7. An in-progress run is skipped ---------------------------------------------------

# A null conclusion (run still running) must not count as either dark
# or light: it has concluded nothing yet.
refresh_fixture
set_runs console-live-promote.yml \
  '[[null,"schedule",1004],["failure","schedule",1003],["failure","schedule",1002],["failure","schedule",1001]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -qF 'dark for 3 consecutive scheduled runs (threshold 3)'; then
  pass "an in-progress run (null conclusion) is skipped, not counted"
else
  fail "in-progress run skipped" "rc=$RC, output: $(echo "$OUT" | grep 'release channel' | head -1)"
fi
refresh_fixture

# --- 8. Cancelled and timed_out count as failures ---------------------------------------

# The channel did not advance on a cancelled or timed-out scheduled
# run either; only success is a green data point.
refresh_fixture
set_runs console-live-promote.yml \
  '[["cancelled","schedule",1004],["timed_out","schedule",1003],["failure","schedule",1002],["success","schedule",1001]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -qF 'dark for 3 consecutive scheduled runs (threshold 3)'; then
  pass "cancelled and timed_out scheduled conclusions count toward the streak"
else
  fail "cancelled/timed_out counting" "rc=$RC, output: $(echo "$OUT" | grep 'release channel' | head -1)"
fi
refresh_fixture

# --- 9. A failed query exits 1, no false all-clear --------------------------------------

# Point the fixture at a table with no entry for the second watched
# canary: the fake gh exits 1 on its query, which the script must
# treat as fatal.
: > "$FIXTURE"
set_runs console-live-promote.yml '[["success","schedule",1001]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'gh api failed for workflow=console-live-macos-canary.yml'; then
  pass "failed query exits 1 (no false all-clear) and names the workflow"
else
  fail "failed query handling" "rc=$RC, output: $(echo "$OUT" | head -2 | tr '\n' ' ')"
fi
refresh_fixture

# --- 10. A malformed gh answer exits 1 --------------------------------------------------

# The fixture row is not a JSON array: the jq projection fails, which
# must fail the check rather than reading as a clean window.
: > "$FIXTURE"
set_runs console-live-promote.yml 'not-json-at-all'
set_runs console-live-macos-canary.yml '[["success","schedule",2001]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'jq projection failed'; then
  pass "a malformed gh answer exits 1 instead of a clean window"
else
  fail "malformed answer handling" "rc=$RC, output: $(echo "$OUT" | head -2 | tr '\n' ' ')"
fi
refresh_fixture

# --- 11. Missing REPOSITORY exits 1 -----------------------------------------------------

OUT="$( cd "$REPO_ROOT" && GH="$FAKE_GH" FIXTURE="$FIXTURE" NOW="$NOW" \
  bash scripts/promote_failure_streak.sh check 2>&1 )"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'missing required env var REPOSITORY'; then
  pass "missing REPOSITORY exits 1 with the env-var error"
else
  fail "missing REPOSITORY" "rc=$RC, output: $(echo "$OUT" | head -2 | tr '\n' ' ')"
fi

# --- 12. No mode / unknown mode exits 2 -------------------------------------------------

OUT="$( cd "$REPO_ROOT" && bash scripts/promote_failure_streak.sh 2>&1 )"; RC=$?
if [ "$RC" -eq 2 ] && echo "$OUT" | grep -q 'Usage:'; then
  pass "no mode exits 2 with usage"
else
  fail "no mode usage" "rc=$RC"
fi
OUT="$( cd "$REPO_ROOT" && bash scripts/promote_failure_streak.sh frobnicate 2>&1 )"; RC=$?
if [ "$RC" -eq 2 ] && echo "$OUT" | grep -q 'Usage:'; then
  pass "unknown mode exits 2 with usage"
else
  fail "unknown mode usage" "rc=$RC"
fi

# --- 13. A non-integer threshold exits 2 ------------------------------------------------

OUT="$( cd "$REPO_ROOT" && REPOSITORY="kubestellar/console" GH="$FAKE_GH" FIXTURE="$FIXTURE" NOW="$NOW" \
  STREAK_THRESHOLD_DAYS=three bash scripts/promote_failure_streak.sh check 2>&1 )"; RC=$?
if [ "$RC" -eq 2 ] && echo "$OUT" | grep -q 'STREAK_THRESHOLD_DAYS'; then
  pass "a non-integer STREAK_THRESHOLD_DAYS exits 2"
else
  fail "non-integer threshold" "rc=$RC, output: $(echo "$OUT" | head -2 | tr '\n' ' ')"
fi

# --- 14. Output shape: markdown header with repository, timestamp, threshold -------------

refresh_fixture
set_runs console-live-promote.yml \
  '[["failure","schedule",1003],["failure","schedule",1002],["failure","schedule",1001]]'
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] \
  && echo "$OUT" | grep -qF '## Console live promote failure streak' \
  && echo "$OUT" | grep -qF '| **Repository** | `kubestellar/console` |' \
  && echo "$OUT" | grep -qF '| **Detected** | 2026-12-22 23:30 UTC |' \
  && echo "$OUT" | grep -qF '| **SLO 7 threshold** | 3 consecutive scheduled runs |'; then
  pass "escalating output carries the markdown header with repository, detected timestamp and threshold"
else
  fail "output shape" "rc=$RC, header: $(echo "$OUT" | head -8 | tr '\n' ' ')"
fi
refresh_fixture

# --- 15. Markdown escaping of the display name ------------------------------------------

# A hostile display name must not plant live link syntax in the
# auto-filed issue the workflow half builds from this output (the
# renderer boundary rule, console#25337). Build a sandbox copy of the
# script whose watch table carries an evil display name.
HOSTILE="$(mktemp -d)"
mkdir -p "$HOSTILE/scripts/__tests__"
cp "$CHECK" "$HOSTILE/scripts/promote_failure_streak.sh"
cp "${REPO_ROOT}/scripts/lib_md_escape.sh" "$HOSTILE/scripts/lib_md_escape.sh"
sed -i 's|console-live-promote.yml:Console Live Promote|console-live-promote.yml:ev`il[n](evil.example)<b>|' \
  "$HOSTILE/scripts/promote_failure_streak.sh"
refresh_fixture
set_runs console-live-promote.yml \
  '[["failure","schedule",1003],["failure","schedule",1002],["failure","schedule",1001]]'
OUT="$( cd "$HOSTILE" && REPOSITORY="kubestellar/console" GH="$FAKE_GH" FIXTURE="$FIXTURE" NOW="$NOW" \
  bash scripts/promote_failure_streak.sh check 2>&1 )"
if echo "$OUT" | grep -q 'ev&#96;il&#91;n&#93;(evil.example)&lt;b&gt;' \
  && ! echo "$OUT" | grep -qF '`[n]'; then
  pass "hostile display name renders escaped (no live link syntax)"
else
  fail "hostile name escaping" "line: $(echo "$OUT" | grep 'release channel' | head -1)"
fi
rm -rf "$HOSTILE"
refresh_fixture

# --- 15b. Markdown escaping of the header table cells -----------------------------------

# The header interpolates REPOSITORY, the detected timestamp and
# PATROL_RUN_URL into a markdown table. A value carrying a pipe must
# not split the row into a forged extra column, and one carrying
# link/HTML syntax must not render live (the same renderer boundary
# rule as the display-name arm above, console#25337 - the review of
# this PR flagged the raw header interpolations).
refresh_fixture
set_runs console-live-promote.yml \
  '[["failure","schedule",1003],["failure","schedule",1002],["failure","schedule",1001]]'
OUT="$( cd "$REPO_ROOT" && REPOSITORY='ev|il`[n](evil.example)<b>' GH="$FAKE_GH" FIXTURE="$FIXTURE" NOW="$NOW" \
  PATROL_RUN_URL='https://x/runs/1|2' bash scripts/promote_failure_streak.sh check 2>&1 )"
if echo "$OUT" | grep -qF '| **Repository** | `ev\|il&#96;&#91;n&#93;(evil.example)&lt;b&gt;` |' \
  && echo "$OUT" | grep -qF '| **Patrol run** | https://x/runs/1\|2 |' \
  && ! echo "$OUT" | grep -qF '`[n]' \
  && ! echo "$OUT" | grep -qF '| 2 |'; then
  pass "hostile REPOSITORY and PATROL_RUN_URL header cells render escaped (row cannot split, no live link syntax)"
else
  fail "header cell escaping" "line: $(echo "$OUT" | grep -E 'Repository|Patrol run' | head -2 | tr '\n' ' ')"
fi
# A timestamp the date command cannot parse (a hostile NOW shape the
# fallback carries raw) must not plant markup either: the fallback
# interpolates the unparseable value verbatim.
OUT="$( cd "$REPO_ROOT" && REPOSITORY="kubestellar/console" GH="$FAKE_GH" FIXTURE="$FIXTURE" \
  NOW='2026-12-22|<b>`x`' bash scripts/promote_failure_streak.sh check 2>&1 )"
if echo "$OUT" | grep -qF '| **Detected** | 2026-12-22\|&lt;b&gt;&#96;x&#96; |' \
  && ! echo "$OUT" | grep -qF '| <b>`x` |'; then
  pass "an unparseable NOW fallback value renders escaped in the Detected cell"
else
  fail "Detected cell escaping" "line: $(echo "$OUT" | grep 'Detected' | head -1)"
fi
refresh_fixture

# --- 16. INVERSION: watch-table lines name real workflows --------------------------------

# A watch-table line whose workflow file vanished is a dead query
# every run; the promote workflow the SLO 7 row measures must stay on
# the table.
TABLE_FILES="$(sed -n '/^[[:space:]]*WATCHED_CANARYS=/,/^EOF$/p' "$CHECK" \
  | grep -oE '^[a-z0-9][a-z0-9-]*\.yml' | sort)"
DEAD_TABLE_ENTRIES=""
while IFS= read -r tf; do
  [ -n "$tf" ] || continue
  [ -f "${WORKFLOWS_DIR}/${tf}" ] || DEAD_TABLE_ENTRIES="${DEAD_TABLE_ENTRIES} ${tf}"
done <<< "$TABLE_FILES"
if [ -z "$DEAD_TABLE_ENTRIES" ]; then
  pass "every watch-table line names a real workflow file"
else
  fail "watch-table liveness" "watched but not on disk (renamed or deleted): ${DEAD_TABLE_ENTRIES}"
fi
if grep -q '^console-live-promote\.yml$' <<< "$TABLE_FILES"; then
  pass "the SLO 7 workflow (console-live-promote.yml) is on the watch table"
else
  fail "SLO 7 workflow on the watch table" "the promote workflow docs/SLO.md's SLO 7 row measures must stay watched"
fi

# --- 17. The default threshold matches the SLO 7 objective --------------------------------

# The objective names 3; the check's default must say the same, or a
# threshold edit silently breaks the SLO's escalation rule.
DEFAULT_THRESHOLD="$(grep -oE 'DEFAULT_STREAK_THRESHOLD_DAYS=[0-9]+' "$CHECK" | head -1 | cut -d= -f2)"
if grep -q 'streak of 3 or more consecutive days' "$SLO_DOC" \
  && [ "$DEFAULT_THRESHOLD" = "3" ]; then
  pass "script default threshold 3 matches the SLO 7 objective's 3-day rule"
else
  fail "threshold matches SLO 7" "script default is ${DEFAULT_THRESHOLD} while docs/SLO.md's SLO 7 objective names a 3-day streak - move both in the same change"
fi

# --- 18. The workflow half is wired and the SLO doc's gap note flipped ---------------------

# scheduled-workflow-liveness.yml must run this script (the check's
# daily cadence), and docs/SLO.md's alerting guidance must no longer
# claim no automation reads the streak - the exact sentence this
# check lands must flip in the same PR (the same state-coupled shape
# the liveness suite's case 16 holds for its own workflow half).
if grep -q 'promote_failure_streak.sh check' "$LIVENESS_WF" 2>/dev/null; then
  pass "the liveness patrol runs the streak check"
else
  fail "liveness patrol runs the streak check" "scheduled-workflow-liveness.yml must invoke scripts/promote_failure_streak.sh check on its daily cadence, see #26350"
fi
if grep -q 'What no automation currently does is read the \*\*streak\*\*' "$SLO_DOC" 2>/dev/null; then
  fail "SLO 7 gap note flipped" "docs/SLO.md's SLO 7 alerting guidance still says no automation reads the streak - flip the sentence to name this check in the same PR that lands it"
else
  pass "SLO 7 alerting guidance no longer claims the streak is unread"
fi

# --- 19. The SLO 7 known-red record stays current and names the true serving image ---------
#
# The row's current-state paragraph is a dated record: its streak count
# and its serving-image claim must match the reality the check itself
# reads. This rot already happened once: the row recorded "5 consecutive
# scheduled runs (Dec 18-22)" and "Production keeps serving the last
# green promote (main-d324a2b1, the Dec-22 nightly-results commit)" on
# 2026-12-22, and both were false by 2026-12-25 (7 failures; the last
# green promote is the Dec-17 run 50052130038, which deployed
# main-c40f6812, while the live environment served main-d324a2b1 - a
# build no green promote ever tested - after a pod restart re-pulled
# the mutable :main tag). A known-red record that drifts behind the
# outage it describes is as wrong as a missing row.
if grep -q '50052130038' "$SLO_DOC" \
  && grep -q 'main-c40f6812' "$SLO_DOC" \
  && grep -q 'What production is actually serving\|serving image is NOT pinned' "$SLO_DOC"; then
  pass "SLO 7 known-red row names the true last green promote and the mutable-tag serving caveat"
else
  fail "SLO 7 known-red row names the true last green promote and the mutable-tag serving caveat" \
    "docs/SLO.md's SLO 7 current state must record the last green promote (run 50052130038, main-c40f6812) and the unpinned-serving caveat, never a claim that production 'keeps serving the last green promote' while the channel is dark - restore the corrected record or update it to the new state in the same change"
fi
if grep -q 'keeps serving the last green promote (`main-d324a2b1`' "$SLO_DOC" 2>/dev/null; then
  fail "SLO 7 serving-image rot removed" \
    "docs/SLO.md still claims production keeps serving 'the last green promote (main-d324a2b1)' - a Dec-22 image cannot be the output of a promote that last went green Dec-17; the sentence contradicts itself and hides that a pod restart advanced production past the last tested build"
else
  pass "SLO 7 serving-image rot removed"
fi
# The serving reading is itself a dated record the row hangs truth on
# (issue #26610's class: the record said "second build past" while the
# live environment had already advanced again). The 2026-12-30 movement
# refreshed it to main-1c437a57, the third untested build past the last
# green promote; these arms refuse the superseded reading so the row
# cannot keep presenting a stale build as what production serves, and
# pin the current one so the next advance fails here in the same way
# (the movement the failure demands re-dates the reading, not the arm).
if grep -q 'main-2472058e6` (the 2026-12-25 17:06 merge of #26496), the second build' "$SLO_DOC" 2>/dev/null \
  || grep -q 'unchanged on re-read 2026-12-29' "$SLO_DOC" 2>/dev/null; then
  fail "SLO 7 serving reading refreshed to the 2026-12-30 re-read" \
    "docs/SLO.md's serving-image paragraph still carries the superseded 2026-12-29 reading (main-2472058e6 as what /api/version returns, 'unchanged on re-read 2026-12-29') - the live environment advanced to the third untested build past the last green promote (main-1c437a57, the 2026-12-29 12:24 UTC merge of #26655, verified 2026-12-30 02:35 UTC); re-read /api/version and move the record in the same change"
else
  pass "SLO 7 serving reading refreshed to the 2026-12-30 re-read"
fi
if grep -q 'main-1c437a57' "$SLO_DOC" \
  && grep -q 'the third' "$SLO_DOC" \
  && grep -q 're-read 2026-12-30' "$SLO_DOC"; then
  pass "SLO 7 serving reading names the current serving build and its position past the last green promote"
else
  fail "SLO 7 serving reading names the current serving build and its position past the last green promote" \
    "docs/SLO.md's serving-image paragraph must name the current serving build (main-1c437a57, the third build past the last green promote's main-c40f6812) with its re-read date (2026-12-30), so the next advance is comparable against a recorded one instead of re-derived from scratch"
fi

# --- 20. The SLO 7 streak count stays current (record-currency arms) -----------------------
#
# The streak count in the SLO 7 current state is a dated record the row
# hangs truth on, exactly like SLO 6's count (whose arms live in
# bot-roundtrip-failure-issue-drift.test.sh) and like the serving-image
# reading above. Until these arms landed nothing in this suite pinned the
# count: #26610, #26512 and #26650 all filed a record one failure behind
# the run history, and after the #26721 movement the row fell two behind
# (13 recorded through Dec-30 while the Dec-31 and Jan-1 runs failed at
# the same owner-only pre-flight step, runs 52964316084 and 53138199314)
# with this suite green, because its case-19 arms pin the last-green
# promote and the serving caveat, never the count. These arms refuse the
# superseded count so the row cannot present a stale streak as current,
# and pin the current one so the next failure demands the movement here
# in the same way (the movement re-dates the record, not the arm).
if grep -q '13 consecutive scheduled runs (Dec 18–30' "$SLO_DOC" 2>/dev/null; then
  fail "SLO 7 streak count moved to the 2027-01-01 run" \
    "docs/SLO.md's SLO 7 current state still carries the superseded 13-through-Dec-30 count - the Dec-31 scheduled run (52964316084) and the Jan-1 scheduled run (53138199314) both failed at the same pre-flight deployer RBAC escalation check (the streak-check tracker #26716 appends both), making it 15 consecutive; move the record in the same change"
else
  pass "SLO 7 streak count moved to the 2027-01-01 run"
fi
if grep -q '15 consecutive scheduled runs (Dec 18–Jan-1' "$SLO_DOC" \
  && grep -q '53138199314' "$SLO_DOC"; then
  pass "SLO 7 streak count names the current count, end date and newest run"
else
  fail "SLO 7 streak count names the current count, end date and newest run" \
    "the SLO 7 current state must name the current streak (15 consecutive scheduled runs through 2027-01-01, newest run 53138199314) so the next advance is comparable against a recorded one instead of re-derived from scratch"
fi

# ============================================================================
summary
