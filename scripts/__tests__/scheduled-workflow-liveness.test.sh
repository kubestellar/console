#!/bin/bash
# scripts/__tests__/scheduled-workflow-liveness.test.sh
#
# Regression tests for scripts/scheduled_workflow_liveness.sh, the
# never-started-class detector for this repository's scheduled
# workflows (issue #25435). A scheduled workflow that stops triggering
# entirely (GitHub 60-day repository-inactivity auto-disable, a
# schedule: block dropped in a refactor, a manual disable in the
# Actions UI) produces no run and no workflow_run event, so no
# event-driven alert layer in this repository can see it; this suite
# pins the check that can.
#
# All tests run against a fake gh (a stub that answers the Actions API
# queries from a fixture table) and a fixed NOW, so nothing here needs
# the network, a token, or the real repository state - the same
# offline-fake-gh shape the console-marketplace patrol's suite uses
# for its check-liveness leg (kubestellar/console-marketplace#1169).
#
# These tests verify:
#   1. Clean window: every watched workflow within period + grace
#      prints nothing, exits 0.
#   2. A late daily workflow (newest run older than 24h + 36h) is
#      reported with its exact age and limit math.
#   3. A late hourly workflow pages at 2h (1h period + 1h grace): the
#      sub-daily grace is two periods, not the daily 36h.
#   4. A late weekly workflow pages at 204h (168h + 36h).
#   5. The inclusive boundary: age == limit is late, age == limit-1
#      is not (the check must not flicker at the edge).
#   6. A workflow with ZERO runs ever is reported as no-runs-found,
#      late by definition, with the landing-to-first-cron note.
#   7. A failed query exits 1 (a dead check never reports a false
#      all-clear) and names the workflow that failed.
#   8. Missing REPOSITORY exits 1 with the env-var error.
#   9. No mode / unknown mode exits 2 with usage.
#  10. The output is markdown: header with the detected timestamp and
#      repository, one bullet per late workflow, runbook-shape table.
#  11. A display name carrying markdown metacharacters is escaped in
#      the output (the renderer boundary rule, console#25337).
#  12. INVERSION (watch-table completeness): every workflow file with
#      a schedule: trigger in .github/workflows/ has a watch-table
#      line, and every watch-table line names a real workflow file -
#      a new scheduled workflow cannot silently miss the watch, and a
#      renamed/deleted workflow cannot leave a dead entry behind.
#  13. The watch table's periods match the cron intervals of the real
#      workflow files (an edited cron that changes the cadence must
#      update the table in the same PR).
#  14. The runbook exists, documents this script as the manual
#      detection command, and carries the workflow-half YAML spec.
#  15. The runbooks README index row exists for the runbook.
#  16. INVERSION (workflow-half flip): while no workflow runs this
#      script, the runbook must say the workflow half is NOT landed
#      and give the manual command; the moment a workflow references
#      the script, that paragraph must flip (the gap note in the
#      runbook then describes landed wiring instead of a spec).
#
# Usage:
#   bash scripts/__tests__/scheduled-workflow-liveness.test.sh
#
# Requirements: bash 4+, date, mktemp. No network, no test framework -
# same minimal built-in harness as the neighboring *.test.sh suites.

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
CHECK="${REPO_ROOT}/scripts/scheduled_workflow_liveness.sh"
RUNBOOK="${REPO_ROOT}/docs/runbooks/scheduled-workflow-liveness.md"
RUNBOOK_INDEX="${REPO_ROOT}/docs/runbooks/README.md"
WORKFLOWS_DIR="${REPO_ROOT}/.github/workflows"

for f in "$CHECK"; do
  if [ ! -f "$f" ]; then
    echo "scheduled-workflow-liveness: missing file under test: $f" >&2
    exit 1
  fi
done
[ -d "$WORKFLOWS_DIR" ] || { echo "missing dir: $WORKFLOWS_DIR" >&2; exit 1; }

# ============================================================================
# The fake gh: answers repos/<repo>/actions/workflows/<file>/runs?per_page=1
# from a fixture table at $FIXTURE (one "<file>=<created-at or EMPTY>" line
# per workflow), so every case below is hermetic.
# ============================================================================

FIXTURE="$(mktemp)"
FAKE_GH="$(mktemp -d)/gh"
mkdir -p "$(dirname "$FAKE_GH")"
cat > "$FAKE_GH" << 'FAKE'
#!/bin/bash
# Fake gh for the liveness suite: parses the workflow file out of the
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
      if [ "$val" = "EMPTY" ]; then
        # .workflow_runs[0].created_at // empty -> prints nothing
        exit 0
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

# The fixed clock: every fixture timestamp is measured relative to
# this NOW so the ages are exact integers, not wall-clock dependent.
NOW="2026-12-07T12:00:00Z"

# age_hours <n> - the created_at timestamp exactly <n> hours before NOW.
age_hours() {
  date -u -d "$NOW -${1} hours" '+%Y-%m-%dT%H:%M:%SZ'
}

run_check() {
  ( cd "$REPO_ROOT" && REPOSITORY="kubestellar/console" \
      GH="$FAKE_GH" FIXTURE="$FIXTURE" NOW="$NOW" \
      bash scripts/scheduled_workflow_liveness.sh check 2>&1 )
}

# Clean-slate fixture: every watched workflow fresh (ages well under
# every period). refresh_fixture rebuilds it for cases that age one
# workflow specifically.
refresh_fixture() {
  : > "$FIXTURE"
  while IFS=':' read -r wf_file wf_name period_h grace_h; do
    [ -n "$wf_file" ] || continue
    # fresh = half the period old (always under period + grace)
    fresh_h=$(( period_h / 2 ))
    [ "$fresh_h" -lt 1 ] && fresh_h=0
    printf '%s=%s\n' "$wf_file" "$(age_hours "$fresh_h")" >> "$FIXTURE"
  done < <(sed -n '/^[[:space:]]*WATCHED_SCHED=/,/^EOF$/p' "$CHECK" \
    | grep -E '^[a-z0-9][a-z0-9-]*\.yml:' )
}

# Extract the watch table from the script under test so the fixture
# follows it automatically (a table edit without a fixture rebuild is
# a failed query, which case 7 covers).
refresh_fixture
trap 'rm -f "$FIXTURE"; rm -rf "$(dirname "$FAKE_GH")"' EXIT

# ============================================================================
# Tests
# ============================================================================

# --- 1. Clean window: nothing printed, exit 0 ----------------------------------------

OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && [ -z "$OUT" ]; then
  pass "clean window prints nothing and exits 0"
else
  fail "clean window prints nothing and exits 0" "rc=$RC, output: $(echo "$OUT" | head -3 | tr '\n' ' ')"
fi

# --- 2. A late daily workflow: exact age and limit math ------------------------------

# stale.yml: 24h period + 36h grace = 60h limit. Age it 75h.
printf 'stale.yml=%s\n' "$(age_hours 75)" >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] \
  && echo "$OUT" | grep -qF '`Stale Issues` (`stale.yml`): newest run' \
  && echo "$OUT" | grep -qF 'is 75h old (limit 60h = 24h period + 36h grace)'; then
  pass "late daily workflow reported with exact age and limit math"
else
  fail "late daily workflow math" "rc=$RC, output: $(echo "$OUT" | grep stale | head -1)"
fi
# restore
refresh_fixture

# --- 3. A late hourly workflow: sub-daily grace is two periods ------------------------

# route-smoke.yml: 1h period + 1h grace = 2h limit (NOT 36h).
printf 'route-smoke.yml=%s\n' "$(age_hours 5)" >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] \
  && echo "$OUT" | grep -qF '`Route &amp; Modal Smoke Test` (`route-smoke.yml`)' \
  && echo "$OUT" | grep -qF 'is 5h old (limit 2h = 1h period + 1h grace)'; then
  pass "late hourly workflow pages at 2h (two periods, not the daily grace)"
else
  fail "hourly limit math" "rc=$RC, output: $(echo "$OUT" | grep route-smoke | head -1)"
fi
# and a 1h-old hourly run is NOT late (one missed run does not page)
refresh_fixture
printf 'route-smoke.yml=%s\n' "$(age_hours 1)" >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && ! echo "$OUT" | grep -q 'route-smoke'; then
  pass "a single missed hourly run (1h old) does not page"
else
  fail "single missed hourly run does not page" "rc=$RC, output: $(echo "$OUT" | grep route-smoke | head -1)"
fi
refresh_fixture

# --- 4. A late weekly workflow: 204h limit ---------------------------------------------

# scorecard.yml: 168h period + 36h grace = 204h limit. Age it 250h.
printf 'scorecard.yml=%s\n' "$(age_hours 250)" >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] \
  && echo "$OUT" | grep -qF 'is 250h old (limit 204h = 168h period + 36h grace)'; then
  pass "late weekly workflow reported at the 204h limit"
else
  fail "weekly limit math" "rc=$RC, output: $(echo "$OUT" | grep scorecard | head -1)"
fi
refresh_fixture

# --- 5. Inclusive boundary: age == limit is late, limit-1 is not ----------------------

printf 'scorecard.yml=%s\n' "$(age_hours 204)" >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'is 204h old (limit 204h'; then
  pass "boundary: age == limit is late (inclusive)"
else
  fail "boundary inclusive" "rc=$RC, expected scorecard line at exactly 204h, got: $(echo "$OUT" | grep scorecard | head -1)"
fi
refresh_fixture
printf 'scorecard.yml=%s\n' "$(age_hours 203)" >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && ! echo "$OUT" | grep -q 'scorecard'; then
  pass "boundary: age == limit-1 is not late"
else
  fail "boundary exclusive below" "rc=$RC, scorecard should not be late at 203h: $(echo "$OUT" | grep scorecard | head -1)"
fi
refresh_fixture

# --- 6. Zero runs ever: late by definition with the note ------------------------------

printf 'scorecard.yml=EMPTY\n' >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] \
  && echo "$OUT" | grep -qF '`OpenSSF Scorecard` (`scorecard.yml`): **no runs found**' \
  && echo "$OUT" | grep -qF 'never executed; expected only between its landing and its first cron'; then
  pass "zero-runs workflow reported as no-runs-found with the landing note"
else
  fail "zero-runs reporting" "rc=$RC, output: $(echo "$OUT" | grep scorecard | head -1)"
fi
refresh_fixture

# --- 7. A failed query exits 1 and names the workflow ---------------------------------

# Point the fixture at a file with no entry for the workflow: the fake
# gh exits 1 (a query failure), which the script must treat as fatal.
: > "$FIXTURE"
printf 'stale.yml=%s\n' "$(age_hours 1)" > "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'gh api failed for workflow=' ; then
  pass "failed query exits 1 (no false all-clear) and names the workflow"
else
  fail "failed query handling" "rc=$RC, output: $(echo "$OUT" | head -2 | tr '\n' ' ')"
fi
refresh_fixture

# --- 8. Missing REPOSITORY exits 1 ----------------------------------------------------

OUT="$( cd "$REPO_ROOT" && GH="$FAKE_GH" FIXTURE="$FIXTURE" NOW="$NOW" \
  bash scripts/scheduled_workflow_liveness.sh check 2>&1 )"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'missing required env var REPOSITORY'; then
  pass "missing REPOSITORY exits 1 with the env-var error"
else
  fail "missing REPOSITORY" "rc=$RC, output: $(echo "$OUT" | head -2 | tr '\n' ' ')"
fi

# --- 9. No mode / unknown mode exits 2 ------------------------------------------------

OUT="$( cd "$REPO_ROOT" && bash scripts/scheduled_workflow_liveness.sh 2>&1 )"; RC=$?
if [ "$RC" -eq 2 ] && echo "$OUT" | grep -q 'Usage:'; then
  pass "no mode exits 2 with usage"
else
  fail "no mode usage" "rc=$RC"
fi
OUT="$( cd "$REPO_ROOT" && bash scripts/scheduled_workflow_liveness.sh frobnicate 2>&1 )"; RC=$?
if [ "$RC" -eq 2 ] && echo "$OUT" | grep -q 'Usage:'; then
  pass "unknown mode exits 2 with usage"
else
  fail "unknown mode usage" "rc=$RC"
fi

# --- 10. Output shape: markdown header with detected timestamp and repository ---------

printf 'stale.yml=%s\n' "$(age_hours 75)" >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] \
  && echo "$OUT" | grep -qF '## Scheduled workflow not running (liveness)' \
  && echo "$OUT" | grep -qF '| **Repository** | `kubestellar/console` |' \
  && echo "$OUT" | grep -qF '| **Detected** | 2026-12-07 12:00 UTC |'; then
  pass "late output carries the markdown header with repository and detected timestamp"
else
  fail "output shape" "rc=$RC, header: $(echo "$OUT" | head -8 | tr '\n' ' ')"
fi
refresh_fixture

# --- 11. Markdown escaping of the display name ----------------------------------------

# The & in "Route & Modal Smoke Test" must render escaped; a hostile
# name must not plant live link syntax. The real table's name is the
# first check; a hostile-name sandbox is the second.
refresh_fixture; printf 'route-smoke.yml=%s\n' "$(age_hours 5)" >> "$FIXTURE"
OUT="$(run_check)"
if echo "$OUT" | grep -qF '`Route &amp; Modal Smoke Test`'; then
  pass "ampersand in a display name renders escaped"
else
  fail "ampersand escaping" "line: $(echo "$OUT" | grep route-smoke | head -1)"
fi

# Hostile name: build a sandbox copy of the script whose watch table
# carries an evil display name, and confirm the escaping rule holds
# (the renderer boundary rule, console#25337).
HOSTILE="$(mktemp -d)"
mkdir -p "$HOSTILE/scripts/__tests__" "$HOSTILE/.github/workflows"
cp "$CHECK" "$HOSTILE/scripts/scheduled_workflow_liveness.sh"
cp "${REPO_ROOT}/scripts/lib_md_escape.sh" "$HOSTILE/scripts/lib_md_escape.sh"
sed -i 's|route-smoke.yml:Route & Modal Smoke Test:1:1|route-smoke.yml:ev`il[n](evil.example)<b>:1:1|' \
  "$HOSTILE/scripts/scheduled_workflow_liveness.sh"
refresh_fixture; printf 'route-smoke.yml=%s\n' "$(age_hours 5)" >> "$FIXTURE"
OUT="$( cd "$HOSTILE" && REPOSITORY="kubestellar/console" GH="$FAKE_GH" FIXTURE="$FIXTURE" NOW="$NOW" \
  bash scripts/scheduled_workflow_liveness.sh check 2>&1 )"
if echo "$OUT" | grep -q 'ev&#96;il&#91;n&#93;(evil.example)&lt;b&gt;' \
  && ! echo "$OUT" | grep -qF '`[n]'; then
  pass "hostile display name renders escaped (no live link syntax)"
else
  fail "hostile name escaping" "line: $(echo "$OUT" | grep route-smoke | head -1)"
fi
rm -rf "$HOSTILE"
refresh_fixture

# --- 12. INVERSION: watch table vs real workflows directory ---------------------------

# Every schedule:-bearing workflow file must have a watch-table line.
SCHEDULED_FILES="$(grep -l '^  schedule:' "$WORKFLOWS_DIR"/*.yml 2>/dev/null | xargs -n1 basename | sort)"
TABLE_FILES="$(sed -n '/^[[:space:]]*WATCHED_SCHED=/,/^EOF$/p' "$CHECK" \
  | grep -oE '^[a-z0-9][a-z0-9-]*\.yml' | sort)"
MISSING_FROM_TABLE="$(comm -23 <(printf '%s\n' "$SCHEDULED_FILES") <(printf '%s\n' "$TABLE_FILES"))"
if [ -z "$MISSING_FROM_TABLE" ]; then
  pass "every scheduled workflow file has a watch-table line"
else
  fail "watch-table completeness" "scheduled but unwatched: $(echo "$MISSING_FROM_TABLE" | tr '\n' ' ')"
fi
DEAD_TABLE_ENTRIES="$(comm -13 <(printf '%s\n' "$SCHEDULED_FILES") <(printf '%s\n' "$TABLE_FILES"))"
if [ -z "$DEAD_TABLE_ENTRIES" ]; then
  pass "every watch-table line names a real scheduled workflow file"
else
  fail "watch-table liveness" "watched but not scheduled (renamed or dropped schedule): $(echo "$DEAD_TABLE_ENTRIES" | tr '\n' ' ')"
fi

# --- 13. Watch-table periods match the real cron intervals ---------------------------

# period_h must equal the workflow's cron interval: 0.5h for */30, 1h
# for hourly, 2h for */2, 6h for */6 and 4x/day, 12h for */12, 24h for
# dailies, 168h for the weekday crons. A cron edit that changes the
# cadence without a table update fails here.
period_mismatch=""
while IFS=':' read -r wf_file wf_name period_h grace_h; do
  [ -n "$wf_file" ] || continue
  wf_path="$WORKFLOWS_DIR/$wf_file"
  [ -f "$wf_path" ] || continue
  cron="$(grep -m1 'cron:' "$wf_path" | sed "s/.*cron:[[:space:]]*['\"]\\([^'\"]*\\)['\"].*/\\1/")"
  [ -z "$cron" ] && continue
  hours="$(printf '%s' "$cron" | awk '{
    split($0, f, " ")
    if (f[3] == "*" && f[4] == "*" && f[5] == "*") {
      # minute step: */30 -> every 30 minutes (0.5h)
      if (f[1] ~ /^\*\/[0-9]+$/) { print substr(f[1], 3) / 60; exit }
      # hour step: */12 -> every 12 hours (the step IS the period)
      if (f[2] ~ /^\*\/[0-9]+$/) { print substr(f[2], 3); exit }
      # every hour: '42 * * * *' (minute fixed, hour wildcard)
      if (f[2] == "*") { print 1; exit }
      # hour list: 1,7,13,19 -> 4 runs/day -> 24/4 = 6h
      if (f[2] ~ /^[0-9,]+$/) {
        n = split(f[2], h, ","); print 24 / n; exit
      }
      # fixed hour, fixed minute: daily
      print 24; exit
    }
    if (f[5] != "*") { print 168; exit }
    print 24; exit
  }')"
  [ -z "$hours" ] && continue
  # compare as integers where possible (0.5 -> compare doubled)
  if [ "$period_h" != "$hours" ]; then
    # allow the doubling trick: 0.5h period stored as 1 would mismatch;
    # the table stores integer hours, so 0.5h is stored as 1 with 1h
    # grace - treat a stored 1 against a computed 0.5 as correct.
    if ! { [ "$hours" = "0.5" ] && [ "$period_h" = "1" ]; }; then
      period_mismatch="${period_mismatch} ${wf_file}(table=${period_h}h,cron=${hours}h)"
    fi
  fi
done < <(sed -n '/^[[:space:]]*WATCHED_SCHED=/,/^EOF$/p' "$CHECK" | grep -E '^[a-z0-9][a-z0-9-]*\.yml:')
if [ -z "$period_mismatch" ]; then
  pass "watch-table periods match the workflow files' cron intervals"
else
  fail "watch-table period match" "mismatches:${period_mismatch}"
fi

# --- 14. The runbook exists and documents the manual command + workflow spec ----------

if [ -f "$RUNBOOK" ]; then
  pass "runbook exists at docs/runbooks/scheduled-workflow-liveness.md"
else
  fail "runbook exists" "missing: $RUNBOOK"
fi
if grep -q 'scheduled_workflow_liveness.sh check' "$RUNBOOK" 2>/dev/null; then
  pass "runbook documents the manual detection command"
else
  fail "runbook manual command" "the runbook must name the check command an operator runs by hand"
fi
if grep -q 'workflow half' "$RUNBOOK" 2>/dev/null || grep -q 'workflow-half' "$RUNBOOK" 2>/dev/null; then
  pass "runbook carries the workflow-half spec section"
else
  fail "runbook workflow-half spec" "the runbook must carry the exact YAML for the workflows lane"
fi

# --- 15. Runbooks README index row ----------------------------------------------------

if grep -q 'scheduled-workflow-liveness.md' "$RUNBOOK_INDEX" 2>/dev/null; then
  pass "runbooks README index row exists"
else
  fail "runbooks README index row" "add a row to docs/runbooks/README.md for the new runbook"
fi

# --- 16. INVERSION: workflow-half flip instruction ------------------------------------

# While no workflow references the script, the runbook must state the
# workflow half is NOT landed and give the manual command as the only
# detector. The moment a workflow references it, that statement must
# flip - this assertion is what forces the flip.
WIRED="$(grep -l 'scheduled_workflow_liveness' "$WORKFLOWS_DIR"/*.yml 2>/dev/null || true)"
if [ -z "$WIRED" ]; then
  if grep -q 'workflow half is not landed' "$RUNBOOK" 2>/dev/null; then
    pass "unwired state: runbook says the workflow half is not landed"
  else
    fail "unwired state runbook claim" "no workflow runs the script, so the runbook must say the workflow half is not landed and give the manual command"
  fi
else
  if ! grep -q 'workflow half is not landed' "$RUNBOOK" 2>/dev/null; then
    pass "wired state: runbook no longer claims the workflow half is missing"
  else
    fail "wired state runbook claim" "a workflow now references the script (${WIRED}); flip the runbook's not-landed paragraph in the same PR"
  fi
fi

# ============================================================================
summary
