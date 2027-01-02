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
#   6. A workflow with ZERO runs ever PAST its first cron slot is
#      reported as no-runs-found with the registration note.
#   6a. A workflow with zero runs BETWEEN its landing and its first
#      cron slot is silent (issue #25594: the 2026-12-09 five-workflow
#      false positive).
#   6b. The zero-runs boundary is inclusive: registered exactly
#      period+grace ago pages, one hour less does not.
#   6c. A failed registration query exits 1 (no false all-clear
#      extends to the workflows-API read).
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
#  16b. INVERSION (runbook count): the runbook states the
#      watched-workflow count as bare integers in two places; both
#      must equal the WATCHED_SCHED table's own line count, so the
#      prose cannot fall behind the table (the #25983/#26816 class).
#  17. INVERSION (failure-alert coverage): every watch-table workflow
#      must have a detector for its own SCHEDULED FAILURE - an entry in
#      workflow-failure-issue.yml's workflow_run catch-all (or
#      console-live-promote-failure-issue.yml), or its own
#      `if: failure()` issue step - or carry an exemption below with a
#      reason and a tracker. The liveness patrol this suite pins only
#      detects a workflow that stops TRIGGERING; a workflow that runs
#      and fails every time is invisible to it by construction, and
#      six of the seven uncovered workflows landed in the two days
#      after #25435 closed (Dec 7-8) with nothing failing their PRs.
#  20. INVERSION (pr-triage-report response shape): the weekly report
#      workflow's octokit calls must read counts off the destructured
#      response body (breachPrs.total_count), never off a second .data
#      hop, and the SLA plan must carry the #25842 crash record while
#      either state holds. The first scheduled run (49274654849,
#      2026-12-14) threw TypeError reading total_count off undefined
#      because the script destructured { data: breachPrs } and then
#      read breachPrs.data.total_count; the report never posted. The
#      workflow half needs a workflows-capable lane (PR #25843), so
#      the double-.data regression guard engages only once the fix is
#      live, while the crash-record requirement holds in both states.
# 20a. The case-20 guard's comment-strip must never blunt the guard:
#      the guard greps comment-stripped source, so a real double deref
#      beside the quoted comment spelling must still be caught - a
#      sandboxed copy with the fixed read reverted to the crash shape
#      must fail while the landed comment text is present, and the arm
#      runs the same strip function the live guard runs (one site, no
#      drift).
#  21. INVERSION (pr-triage-report job-token PR scope): the report
#      job's permissions: block must carry a pull-requests scope,
#      because a job-level block replaces the workflow-level read-all
#      and the search API silently filters is:pr queries to the PRs
#      the token can see - both 2026-12 weekly runs posted "PRs merged
#      in window: 0" while 290 merged (issue #26290). The guard
#      engages only once the workflow half lands, same race tolerance
#      as case 20.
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
ADOPTION_RUNBOOK="${REPO_ROOT}/docs/runbooks/adoption-metrics-refresh.md"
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
# REGISTRY: the workflow-object registration table the fake gh answers
# the .created_at query from (one "<file>=<registered-at>" line per
# workflow; refresh_registry and registered_hours below build it). The
# real check queries the workflows API for a runless workflow only
# (issue #25594), so only the zero-runs cases read this table.
REGISTRY="$(mktemp)"
FAKE_GH="$(mktemp -d)/gh"
mkdir -p "$(dirname "$FAKE_GH")"
cat > "$FAKE_GH" << 'FAKE'
#!/bin/bash
# Fake gh for the liveness suite: parses the workflow file out of the
# API path and answers from $FIXTURE. Any other invocation fails so a
# query-shape change in the script is caught as a failed query, not
# silently satisfied.
FIXTURE="${FIXTURE:?}"
REGISTRY="${REGISTRY:?}"
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/workflows/*/runs*)
      file="${arg#*actions/workflows/}"
      file="${file%%/*}"
      # The event-filter pin (case 22): the real check queries the
      # runs endpoint with &event=schedule so the newest-run age is
      # the schedule stream's age, never a busier push/PR stream's
      # (the masking defect case 22 records). A query without the
      # filter is refused here - a query-shape change in the script
      # is caught as a failed query, not silently satisfied.
      case "$arg" in
        *"&event=schedule"*) ;;
        *)
          echo "fake gh: runs query for $file missing the &event=schedule filter: $arg" >&2
          exit 1
          ;;
      esac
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
    # The workflow-object query (no /runs suffix): answers .created_at
    # from the REGISTRY fixture, one "<file>=<registered-at>" line per
    # workflow - the registration timestamp the zero-runs branch reads
    # (issue #25594). A runless workflow with no REGISTRY line fails
    # the query, the same loud failure shape as the runs fixture.
    repos/*/actions/workflows/*)
      file="${arg#*actions/workflows/}"
      if [ ! -f "$REGISTRY" ]; then
        echo "fake gh: registry fixture missing" >&2
        exit 1
      fi
      val="$(grep "^${file}=" "$REGISTRY" | tail -1 | cut -d= -f2-)"
      if [ -z "$val" ]; then
        echo "fake gh: no registry entry for $file" >&2
        exit 1
      fi
      echo "$val"
      exit 0
      ;;
    # The adoption-refresh staleness check's open-PR probe (issue
    # #26170): answers `gh pr list` from the PRS fixture, one JSON
    # array per invocation. An unset PRS fixture fails the query so a
    # query-shape change in the script is caught as a failed query,
    # never silently satisfied with an empty list (the false
    # all-clear shape the suite exists to prevent).
    pr)
      if [ -z "${PRS:-}" ] || [ ! -f "$PRS" ]; then
        echo "fake gh: PRS fixture missing" >&2
        exit 1
      fi
      cat "$PRS"
      exit 0
      ;;
    api)
      # The staleness check's newest-run query rides the same
      # runs-fixture table as the liveness loop above (it reads
      # adoption-metrics-ga4.yml's newest run as context, not as a
      # gate), so it falls through to the repos/*/actions/... arms.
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
      GH="$FAKE_GH" FIXTURE="$FIXTURE" REGISTRY="$REGISTRY" NOW="$NOW" \
      bash scripts/scheduled_workflow_liveness.sh check 2>&1 )
}

# registered_hours <n> - the registration timestamp exactly <n> hours
# before NOW, written into $REGISTRY for the zero-runs cases.
registered_hours() {
  date -u -d "$NOW -${1} hours" '+%Y-%m-%dT%H:%M:%SZ'
}

# refresh_registry - rebuild $REGISTRY so every watched workflow is
# registered long before NOW (1000h: past every period+grace in the
# table), the clean-slate default. Cases that age one workflow's
# registration specifically append after a refresh.
refresh_registry() {
  : > "$REGISTRY"
  while IFS=':' read -r wf_file wf_name period_h grace_h; do
    [ -n "$wf_file" ] || continue
    printf '%s=%s\n' "$wf_file" "$(registered_hours 1000)" >> "$REGISTRY"
  done < <(sed -n '/^[[:space:]]*WATCHED_SCHED=/,/^EOF$/p' "$CHECK" \
    | grep -E '^[a-z0-9][a-z0-9-]*\.yml:' )
}
refresh_registry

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
trap 'rm -f "$FIXTURE" "$REGISTRY"; rm -rf "$(dirname "$FAKE_GH")"' EXIT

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

# --- 6. Zero runs ever past the first cron slot: late with the note -------------------

# scorecard.yml: 168h period + 36h grace = 204h page deadline. The
# registry default registers it 1000h before NOW, so a runless
# scorecard is long past its first cron slot and pages.
refresh_registry
printf 'scorecard.yml=EMPTY\n' >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] \
  && echo "$OUT" | grep -qF '`OpenSSF Scorecard` (`scorecard.yml`): **no runs found**' \
  && echo "$OUT" | grep -qF 'no run through its first cron slot - limit 204h = 168h period + 36h grace'; then
  pass "zero-runs workflow past its first cron slot pages with the registration note"
else
  fail "zero-runs reporting" "rc=$RC, output: $(echo "$OUT" | grep scorecard | head -1)"
fi
refresh_fixture

# --- 6a. Zero runs BETWEEN landing and first cron: silent (issue #25594) --------------

# The 2026-12-09 false positive: five workflows landed the evening
# before the patrol ran and were reported late with zero runs before
# their first cron slot arrived. A workflow registered 5h before NOW
# with a 24h+36h page deadline stays silent.
refresh_registry
printf 'scorecard.yml=%s\n' "$(registered_hours 5)" >> "$REGISTRY"
printf 'scorecard.yml=EMPTY\n' >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && ! echo "$OUT" | grep -q 'scorecard'; then
  pass "runless workflow inside its landing-to-first-cron window is silent"
else
  fail "landing-window silence" "rc=$RC, a workflow registered 5h ago (limit 204h) must not page: $(echo "$OUT" | grep scorecard | head -1)"
fi
refresh_fixture; refresh_registry

# Same shape on the sub-daily end: an hourly workflow registered 1h
# ago (limit 1h period + 1h grace = 2h) stays silent - the patrol that
# filed the false positive ran 25 minutes before the daily monitor's
# first cron slot, the exact same shape one scale down.
refresh_registry
printf 'route-smoke.yml=%s\n' "$(registered_hours 1)" >> "$REGISTRY"
printf 'route-smoke.yml=EMPTY\n' >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && ! echo "$OUT" | grep -q 'route-smoke'; then
  pass "runless hourly workflow registered inside its 2h window is silent"
else
  fail "hourly landing-window silence" "rc=$RC, output: $(echo "$OUT" | grep route-smoke | head -1)"
fi
refresh_fixture; refresh_registry

# --- 6b. Zero runs past the window boundary: pages (the inclusive edge) ---------------

# Registered exactly 204h ago (168h + 36h): the boundary is inclusive,
# the same edge the has-runs branch draws.
refresh_registry
printf 'scorecard.yml=%s\n' "$(registered_hours 204)" >> "$REGISTRY"
printf 'scorecard.yml=EMPTY\n' >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'no run through its first cron slot - limit 204h'; then
  pass "runless workflow at exactly period+grace after registration pages"
else
  fail "zero-runs boundary inclusive" "rc=$RC, expected scorecard page at 204h, got: $(echo "$OUT" | grep scorecard | head -1)"
fi
refresh_fixture; refresh_registry

# Registered 203h ago (limit 204h): below the boundary, silent.
refresh_registry
printf 'scorecard.yml=%s\n' "$(registered_hours 203)" >> "$REGISTRY"
printf 'scorecard.yml=EMPTY\n' >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 0 ] && ! echo "$OUT" | grep -q 'scorecard'; then
  pass "runless workflow at limit-1 after registration is silent"
else
  fail "zero-runs boundary exclusive below" "rc=$RC, scorecard must not page at 203h: $(echo "$OUT" | grep scorecard | head -1)"
fi
refresh_fixture; refresh_registry

# --- 6c. A runless workflow whose registration query fails: exit 1, no all-clear -------

# Point REGISTRY at a table with no entry for the runless workflow:
# the fake gh exits 1 on the workflow-object query, which the script
# must treat as fatal (the no-false-all-clear contract extends to the
# registration read).
: > "$REGISTRY"
printf 'stale.yml=%s\n' "$(registered_hours 1)" > "$REGISTRY"
printf 'scorecard.yml=EMPTY\n' >> "$FIXTURE"
OUT="$(run_check)"; RC=$?
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'gh api failed for workflow=scorecard.yml (registration)'; then
  pass "failed registration query exits 1 and names the workflow"
else
  fail "failed registration query handling" "rc=$RC, output: $(echo "$OUT" | head -2 | tr '\n' ' ')"
fi
refresh_fixture; refresh_registry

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

OUT="$( cd "$REPO_ROOT" && GH="$FAKE_GH" FIXTURE="$FIXTURE" REGISTRY="$REGISTRY" NOW="$NOW" \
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
OUT="$( cd "$HOSTILE" && REPOSITORY="kubestellar/console" GH="$FAKE_GH" FIXTURE="$FIXTURE" REGISTRY="$REGISTRY" NOW="$NOW" \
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
      # every hour: minute fixed, hour wildcard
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

# --- 16b. INVERSION: the runbook's stated count matches the watch table ------------------

# The runbook states the watched-workflow count as a bare integer in
# two places (its "Applies to" line and the gh-query paragraph). The
# integer is hand-maintained, so it drifts the moment a scheduled
# workflow lands with its watch-table line but no runbook edit - the
# #25983 shape (fixed then by #25984) and again by #26816: the count
# read 48 for nine days while the table held 49. This arm derives the
# count from the WATCHED_SCHED table itself and asserts every stated
# integer in the runbook matches it, so the prose cannot fall behind
# the table again.
TABLE_COUNT="$(sed -n '/^[[:space:]]*WATCHED_SCHED=/,/^EOF$/p' "$CHECK" \
  | grep -cE '^[a-z0-9][a-z0-9-]*\.yml:' || true)"
RUNBOOK_TODAY="$(grep -oE '[0-9]+ today' "$RUNBOOK" 2>/dev/null | head -1 | grep -oE '^[0-9]+' || true)"
if [ -n "$RUNBOOK_TODAY" ] && [ "$RUNBOOK_TODAY" = "$TABLE_COUNT" ]; then
  pass "runbook 'Applies to' count ($RUNBOOK_TODAY) matches the watch table"
else
  fail "runbook 'Applies to' count" "docs/runbooks/scheduled-workflow-liveness.md states the watched-workflow count as ${RUNBOOK_TODAY:-none} while the WATCHED_SCHED table holds $TABLE_COUNT - update the runbook's integers in the same PR that adds a scheduled workflow's watch-table line (the #26816 drift class)"
fi
RUNBOOK_QUERIED="$(grep -oE 'each of the [0-9]+ watched workflows' "$RUNBOOK" 2>/dev/null | head -1 | grep -oE '[0-9]+' || true)"
if [ -n "$RUNBOOK_QUERIED" ] && [ "$RUNBOOK_QUERIED" = "$TABLE_COUNT" ]; then
  pass "runbook query-paragraph count ($RUNBOOK_QUERIED) matches the watch table"
else
  fail "runbook query-paragraph count" "docs/runbooks/scheduled-workflow-liveness.md says the check queries 'each of the ${RUNBOOK_QUERIED:-no} watched workflows' while the WATCHED_SCHED table holds $TABLE_COUNT - both stated integers must move with the table"
fi

# --- 17. INVERSION: every watched workflow has a failure-alert detector ----------------

# The liveness patrol detects a scheduled workflow that stops
# TRIGGERING (no run at all). It cannot see a workflow that runs and
# FAILS: its only signal is the newest run's created_at, and a failing
# run updates that timestamp exactly like a passing one. The failure
# half needs its own detector, which this repository already has two
# shapes of: the workflow-failure-issue.yml workflow_run catch-all
# (plus the console-live-promote-failure-issue.yml special case) and
# the workflows that file their own issues on failure from inside
# their flow (nightly-test-suite's standing tracking issue,
# kb-nightly-validation's `if: failure()` step). This case pins that
# every watch-table workflow has one of the three, or an exemption
# below with a reason and a tracker - the same exemption-with-reason
# shape dashboard-alert-coverage-drift.test.sh uses for metrics. The
# 2026-12-09 baseline: 7 of 47 watch-table workflows have none, 6 of
# them landed Dec 7-8 (the two days after #25435 closed), and two had
# already failed their only scheduled runs with no issue filed
# anywhere (pr-sla-monitor run 48284338828, startup-failure-patrol run
# 48261073240). Filing tracker: the issue this suite's runbook names
# in the Failure-alert coverage section.
ALERT_CATCH_ALL="${REPO_ROOT}/.github/workflows/workflow-failure-issue.yml"
PROMOTE_CATCH_ALL="${REPO_ROOT}/.github/workflows/console-live-promote-failure-issue.yml"
# The workflow_run watch lists of both catch-alls, one entry per line,
# quotes stripped: workflow-failure-issue.yml quotes its entries
# ("- Release"), console-live-promote-failure-issue.yml does not
# (- Console Live Promote). Matching the LIST ENTRIES (not the whole
# file) keeps a workflow named only in a comment - workflow-failure-
# issue.yml's "Nightly Test Suite excluded" NOTE - from counting as
# covered.
CATCH_ALL_ENTRIES="$(sed -n '/^  workflow_run:/,/^    types:/p' "$ALERT_CATCH_ALL" "$PROMOTE_CATCH_ALL" 2>/dev/null \
  | grep -E '^      - ' | sed 's/^      - *//; s/^"//; s/"$//' | sort -u)"

# workflow_files_own_failure <workflow-file> - true when the workflow
# carries a step that creates or comments on an issue specifically
# when the workflow itself fails. Two shapes, both landed:
#   a) `if: failure()` on a step that also calls gh issue create /
#      issues.create / createComment (kb-nightly-validation's "File
#      issue on failure", console-app-roundtrip's "Create issue on
#      failure", console-app-smoke and auth-login-smoke's failure
#      steps).
#   b) an issue-creation step gated on a FAILED-COUNT output from a
#      prior step (nightly-test-suite's "Create issues for failing
#      suites", `if: always() && steps.tests.outputs.failed != '0'`).
# Deliberately NOT counting: issue creation in the workflow's normal
# flow (the patrols' burst trackers, pr-triage-report's report
# thread) - that fires on the output the workflow exists to produce,
# and a workflow whose job step dies before reaching it stays silent.
workflow_files_own_failure() {
  local wf="$1"
  # Shape (a): an `if: failure()` line and an issue call in the same
  # file. The gate and the call live in the same step in every landed
  # instance; a file-scope co-presence check is the honest bash-scale
  # approximation (a workflow whose only issue call is NOT under a
  # failure gate also carries no `if: failure()` at all today - the
  # two landed shapes coincide).
  if grep -q 'if: failure()' "$wf" 2>/dev/null \
    && grep -qE 'gh issue create|issues\.create\(|createIssue' "$wf"; then
    return 0
  fi
  # Shape (b): an issue-creation step gated on a failed-count output
  # (steps.<id>.outputs.failed != '0').
  if grep -qE "outputs\.failed != '0'|outputs\.failed != \"0\"" "$wf" 2>/dev/null \
    && grep -qE 'gh issue create|issues\.create\(|createIssue' "$wf"; then
    return 0
  fi
  return 1
}

# Exemptions: "<workflow-file>|<reason and tracker>". An entry whose
# workflow later gains coverage becomes stale and fails the stale-entry
# check below, so the list only shrinks. Every entry must carry the
# tracker an owner or workflows lane lands the coverage under.
# The seven entries filed under console#25602 were removed when the
# workflows lane added the seven names to workflow-failure-issue.yml's
# catch-all (the same PR); the ratchet keeps them out.
FAILURE_ALERT_EXEMPT=(
  # Self-alarming patrol (#26534): its red conclusion IS its alarm -
  # it exits 1 by design after filing/commenting on its own
  # evidence-bearing tracker (the burst class #26441 records), so a
  # catch-all entry beside it files a generic duplicate once per
  # 30-minute slot of a live burst. The catch-all exclusion and this
  # exemption are the same change; the alert-watch-overlap drift
  # suite pins both directions.
  "implement-fix-quota-patrol.yml|self-alarming patrol whose red IS the alarm (files its own tracker, #26441-class); catch-all entry double-files per slot (#26534)"
)

uncovered=""
while IFS=':' read -r wf_file wf_name period_h grace_h; do
  [ -n "$wf_file" ] || continue
  wf_path="$WORKFLOWS_DIR/$wf_file"
  [ -f "$wf_path" ] || continue
  # Covered shape 1: the display name is a workflow_run catch-all entry.
  wf_display_name="$(grep -m1 '^name:' "$wf_path" | sed 's/^name:[[:space:]]*//; s/^"//; s/"$//')"
  if [ -n "$wf_display_name" ] && grep -qxF "$wf_display_name" <<<"$CATCH_ALL_ENTRIES"; then
    continue
  fi
  # Covered shape 2: the workflow itself files an issue when IT fails
  # - a step gated on failure that creates or comments on an issue.
  # Three landed shapes count: `if: failure()` over a
  # gh-issue/github-script issues.create call (kb-nightly-validation,
  # console-app-roundtrip, console-app-smoke, auth-login-smoke), and
  # nightly-test-suite's per-failing-suite issue step gated on a
  # failed-count output. An issue created in the workflow's NORMAL
  # flow (the patrols' burst trackers, pr-triage-report's report
  # thread) does NOT count: it fires on the output the workflow
  # exists to produce, not on the workflow's own failure.
  if workflow_files_own_failure "$wf_path"; then
    continue
  fi
  # Covered shape 3: an exemption entry with a reason and a tracker.
  exempt=""
  for e in "${FAILURE_ALERT_EXEMPT[@]}"; do
    [ "${e%%|*}" = "$wf_file" ] && exempt="$e"
  done
  if [ -n "$exempt" ]; then
    reason="${exempt#*|}"
    if [ -n "$reason" ] && [ "$reason" != "$exempt" ]; then
      pass "failure-alert exemption carries a reason: ${wf_file}"
    else
      fail "failure-alert exemption carries a reason: ${wf_file}" "entry has no reason text; an exemption without a verifiable reason rots the suite"
    fi
    continue
  fi
  uncovered="${uncovered} ${wf_file}"
done < <(sed -n '/^[[:space:]]*WATCHED_SCHED=/,/^EOF$/p' "$CHECK" | grep -E '^[a-z0-9][a-z0-9-]*\.yml:')

if [ -z "$uncovered" ]; then
  pass "every watch-table workflow has a failure-alert detector or a reasoned exemption"
else
  fail "failure-alert coverage" "scheduled workflows with no failure detector and no exemption:${uncovered} - add the workflow's name to workflow-failure-issue.yml's catch-all (workflows-capable lane) or an exemption with a tracker"
fi

# Stale-exemption inversion: an entry whose workflow no longer exists,
# or that has since gained coverage, fails here so the list cannot
# grow a backlog the way the wiring allowlist once did.
for e in "${FAILURE_ALERT_EXEMPT[@]}"; do
  ex_file="${e%%|*}"
  ex_path="$WORKFLOWS_DIR/$ex_file"
  if [ ! -f "$ex_path" ]; then
    fail "failure-alert exemption is live: ${ex_file}" "workflow file no longer exists; remove the stale exemption entry"
    continue
  fi
  if workflow_files_own_failure "$ex_path"; then
    fail "failure-alert exemption is live: ${ex_file}" "workflow now files its own issues on failure; remove the stale exemption entry"
    continue
  fi
  ex_name="$(grep -m1 '^name:' "$ex_path" | sed 's/^name:[[:space:]]*//; s/^"//; s/"$//')"
  if [ -n "$ex_name" ] && grep -qxF "$ex_name" <<<"$CATCH_ALL_ENTRIES"; then
    fail "failure-alert exemption is live: ${ex_file}" "workflow is now in a catch-all watch list; remove the stale exemption entry"
    continue
  fi
  pass "failure-alert exemption is live: ${ex_file}"
done

# --- 18. INVERSION: the octokit remedy's landed state is recorded -------------

# The #25602 octokit remedy (issues.list -> issues.listForRepo in
# pr-sla-monitor.yml / pr-triage-report.yml) landed 2026-12-09 as
# #25604, and the runbook paragraph that had said the remedy was
# "specced ... for a workflows-capable lane" survived four merges
# unflipped (nothing read it). This case couples the runbook's claim
# to the workflow files' actual state, the same state-coupled shape
# case 16 uses: while pr-sla-monitor.yml carries the correct
# listForRepo call, the runbook must NOT still present the remedy as
# specced-and-waiting, and must not predict pr-triage-report's first
# cron will fail on the old bug.
SLA_YML="${WORKFLOWS_DIR}/pr-sla-monitor.yml"
REPORT_YML="${WORKFLOWS_DIR}/pr-triage-report.yml"
if grep -q 'issues.listForRepo' "$SLA_YML" 2>/dev/null; then
  if grep -q 'specced on' "$RUNBOOK" 2>/dev/null; then
    fail "octokit remedy landed-state record" "pr-sla-monitor.yml carries listForRepo (the #25604 correction) but the runbook still says the remedy is 'specced on' #25602 - flip the paragraph to the landed record in the same PR that changes either side"
  else
    pass "octokit remedy landed-state record: no specced-on claim while listForRepo is live"
  fi
  if grep -q 'first scheduled run is scheduled to fail' "$RUNBOOK" 2>/dev/null; then
    fail "pr-triage-report first-cron prediction" "pr-triage-report.yml's call sites carry the #25604 correction, so the runbook must not keep the 'first scheduled run is scheduled to fail' prediction from the pre-fix state"
  else
    pass "pr-triage-report first-cron prediction is the post-fix one"
  fi
else
  # The remedy is genuinely absent again (reverted or regressed): the
  # runbook MUST carry the specced-on wording so the state and the
  # record agree in this direction too.
  if grep -q 'specced on' "$RUNBOOK" 2>/dev/null; then
    pass "octokit remedy absent: runbook records it as specced"
  else
    fail "octokit remedy absent-state record" "pr-sla-monitor.yml no longer carries listForRepo - the runbook must say the remedy is specced, not landed"
  fi
fi

# --- 19. INVERSION: the script header records the landed workflow half ---------

# The script's own header comment claimed the workflow half "needs a
# workflows-capable lane to land" for three days after that half
# landed (2026-12-07, ab2cb8342): the landing PR flipped the runbook
# (case 16 forced that) but not the script comment, because no test
# read it. This case reads it.
if [ -n "$WIRED" ]; then
  if grep -q 'needs a' "$CHECK" 2>/dev/null && \
     grep -q 'workflows-capable lane to land' "$CHECK" 2>/dev/null; then
    fail "script-header landed-state record" "a workflow references this script (${WIRED}) but the script's own header still says the workflow half needs a workflows-capable lane to land - flip the header comment in the same PR"
  else
    pass "script-header landed-state record: no needs-a-lane claim while the workflow half is wired"
  fi
else
  if grep -q 'workflows-capable lane to land' "$CHECK" 2>/dev/null; then
    pass "script-header unwired state: header says the workflow half needs a lane"
  else
    fail "script-header unwired-state record" "no workflow references this script, so the script header must say the workflow half needs a workflows-capable lane"
  fi
fi


# --- 20. INVERSION: pr-triage-report's octokit response shape ------------------

# The weekly PR Triage Report's first scheduled run (49274654849,
# 2026-12-14, the cron slot landed with #25234) crashed with
# "TypeError: Cannot read properties of undefined (reading
# 'total_count')" after "Merged PRs in window: 0": the breach-PR
# search destructured the octokit response as { data: breachPrs } and
# then read breachPrs.data.total_count - a double .data deref, since
# breachPrs is already the response body. The workflow never reached
# the tracking-issue create/comment, so the weekly SLA report
# produced no artifact at all (a run summary alone scrolls off the
# Actions page - the very reason the workflow posts a comment).
# GitHub's own failure monitor filed #25842; the workflow-file half
# of the fix needs a workflows-capable lane (PR #25843).
#
# The race this design avoids: the workflow half and this test half
# land as separate PRs, and whichever merges first must leave main
# green. So the crash-record requirement on the SLA plan holds in
# BOTH states (the plan must name #25842 whether or not the workflow
# fix has landed yet - a landed-state note that omits the crash
# claims a healthy weekly report the workflow did not deliver), while
# the double-.data regression guard engages only once the fix is
# live: with the fix present, any double deref at any destructured
# search call site fails, and the fix absent, the guard stays quiet
# rather than reddening main ahead of #25843.
TRIAGE_REPORT_YML="${WORKFLOWS_DIR}/pr-triage-report.yml"
TRIAGE_PLAN="${REPO_ROOT}/docs/plans/PR-TRIAGE-SLA.md"

if grep -q 'breachPrs\.total_count' "$TRIAGE_REPORT_YML" 2>/dev/null; then
  pass "pr-triage-report breach count reads the destructured body (breachPrs.total_count)"
  # The same bug shape can be reintroduced at any other search call
  # site: after { data: VAR } = ...search..., VAR IS the body, so any
  # later VAR.data read is a latent TypeError.
  #
  # The grep runs against comment-stripped source: the landed fix's own
  # explanatory comment quotes the crashed spelling (`breachPrs.data`
  # .total_count, the #25843 word-swap the architect remedy on that PR
  # suggested), and a whole-file grep fails on that comment text alone -
  # the exact cross-PR race that armed on main when #25843 merged after
  # #25844 (liveness 34 passed, 1 failed, build-gate red on every new
  # PR). Stripping // lines keeps the guard on code only; a real double
  # deref is a statement, never a comment. Same comment-skip shape
  # scripts/check-g204-ledger.sh applies to its exec-site discovery.
  #
  # One strip function, two call sites: the case-20 guard here and the
  # 20a sandbox arm below both call strip_workflow_comments(), so the
  # sandbox arm exercises the shipped strip itself. A single-site edit
  # that blunts the strip (dropping code lines, or reading the raw
  # file) now fails the suite at both arms instead of silently passing
  # one of them - the single-site-drift gap the #25869 review flagged.
  strip_workflow_comments() {
    sed -E 's|^[[:space:]]*//.*$||' "$1" 2>/dev/null
  }
  TRIAGE_YML_CODE="$(strip_workflow_comments "$TRIAGE_REPORT_YML")"
  TRIAGE_SEARCH_VARS=$(grep -oE 'const \{ data: [a-zA-Z]+ \} = await github\.rest\.search\.[a-zA-Z]+\(' "$TRIAGE_REPORT_YML" 2>/dev/null | sed -E 's/.*data: ([a-zA-Z]+) \}.*/\1/' | sort -u)
  TRIAGE_DOUBLE_DATA=0
  for v in $TRIAGE_SEARCH_VARS; do
    if printf '%s\n' "$TRIAGE_YML_CODE" | grep -qE "\b${v}\.data\b"; then
      TRIAGE_DOUBLE_DATA=1
      fail "pr-triage-report no double-.data deref on \${v}" "the script reads ${v}.data but ${v} is already the destructured response body - remove the extra .data hop (#25842 crash shape)"
    fi
  done
  if [ "$TRIAGE_DOUBLE_DATA" -eq 0 ]; then
    pass "pr-triage-report: no double-.data deref on any destructured search body"
  fi
  # 20a. The comment-strip must not blunt the guard: a real double deref
  # in code must still fail even when the same file also carries the
  # crashed spelling inside a // comment (the landed state). Sandboxed
  # copy of the workflow: line 146's fixed read reverted to the #25842
  # crash shape, with the landed comment text left in place. The arm
  # runs the SAME strip_workflow_comments() the live guard runs, so a
  # strip edit that swallows code lines fails here too.
  GUARD_SANDBOX="$(mktemp -d)"
  mkdir -p "$GUARD_SANDBOX/.github/workflows"
  cp "$TRIAGE_REPORT_YML" "$GUARD_SANDBOX/.github/workflows/pr-triage-report.yml"
  sed -i 's|const breachTotal = breachCount + breachPrs\.total_count;|const breachTotal = breachCount + breachPrs.data.total_count;|' \
    "$GUARD_SANDBOX/.github/workflows/pr-triage-report.yml"
  GUARD_VARS=$(grep -oE 'const \{ data: [a-zA-Z]+ \} = await github\.rest\.search\.[a-zA-Z]+\(' \
    "$GUARD_SANDBOX/.github/workflows/pr-triage-report.yml" 2>/dev/null | sed -E 's/.*data: ([a-zA-Z]+) \}.*/\1/' | sort -u)
  GUARD_CODE="$(strip_workflow_comments "$GUARD_SANDBOX/.github/workflows/pr-triage-report.yml")"
  GUARD_CAUGHT=0
  for v in $GUARD_VARS; do
    if printf '%s\n' "$GUARD_CODE" | grep -qE "\b${v}\.data\b"; then
      GUARD_CAUGHT=1
    fi
  done
  if [ "$GUARD_CAUGHT" -eq 1 ]; then
    pass "double-.data guard still catches a code deref beside the quoted comment"
  else
    fail "double-.data guard catches a code deref beside the quoted comment" \
      "the comment-stripped grep did not flag the reintroduced breachPrs.data read in the sandbox copy - the strip must remove // lines only, never blunt the guard"
  fi
  rm -rf "$GUARD_SANDBOX"
else
  # Fix not landed yet (#25843 still open): the regression guard
  # stays quiet so this half lands green ahead of the workflow half;
  # the crash record below is what carries the finding until then.
  pass "pr-triage-report response-shape fix not landed yet (#25843 open): guard waits, crash record carries"
fi

# The crash record itself is state-neutral (both directions): the SLA
# plan's landed-state note must name #25842 in either state, so the
# doc cannot claim a healthy weekly report while the crash is
# unfixed, and the fix cannot land without its incident record.
if grep -q '25842' "$TRIAGE_PLAN" 2>/dev/null; then
  pass "SLA plan carries the #25842 crash record"
else
  fail "SLA plan crash record" "docs/plans/PR-TRIAGE-SLA.md carries the workflow's landed-state note but not the #25842 first-run crash - record it there (the note must not describe a healthy weekly report the workflow did not deliver)"
fi

# --- 21. INVERSION (pr-triage-report job-token PR scope) --------------------
#
# The weekly report's 2026-12-14 and 2026-12-21 runs both posted
# "PRs merged in window: 0" while 290 PRs merged in the Dec 21 week
# (issue #26290). The report job's permissions: block named only
# issues: write; a job-level permissions: block REPLACES the
# workflow-level read-all, so the GITHUB_TOKEN carried no
# pull-requests scope at all, and the search API silently filters an
# is:pr query to the PRs the token can see: 0 items, no error, and a
# green run posting a confident zero. The same-day MTTR Badge run
# (workflow-level read-all, PullRequests: read on its token) found
# 100 merged PRs on the same endpoint three minutes later, which
# rules out index lag. The guard: the report job's permissions block
# must name pull-requests: before any is:pr search call site can
# redden a future report - the same one-file pin shape case 20 holds
# for the octokit response depth. Engages only once the fix lands,
# same two-half race tolerance as case 20.
if grep -qE 'pull-requests: (read|write)' "$TRIAGE_REPORT_YML" 2>/dev/null; then
  pass "pr-triage-report job token carries a pull-requests scope"
  # The scope must sit in the report JOB's permissions block, not only
  # at workflow level: a workflow-level read-all is exactly what the
  # job-level block replaces. The job block is the lines from the
  # 2-space "report:" key to the next 2-space key (or EOF), and a
  # 6-space "pull-requests:" line inside it can only be a permissions
  # entry (the script body indents 12+, the step list 6 with "-").
  TRIAGE_JOB_PERMS="$(sed -n '/^  report:/,/^  [a-z][a-z-]*:$/p' "$TRIAGE_REPORT_YML" \
    | grep -E '^      pull-requests: (read|write)')"
  if [ -n "$TRIAGE_JOB_PERMS" ]; then
    pass "pr-triage-report pull-requests scope is inside the report job's permissions block"
  else
    fail "pr-triage-report pull-requests scope is inside the report job's permissions block" \
      "the workflow names a pull-requests scope but the report job's own permissions: block does not carry it - a job-level block replaces the workflow-level read-all, so the job token still filters is:pr searches to zero (#26290)"
  fi
  # And the script's is:pr searches must not silently post a zero the
  # workflow cannot distinguish from "nothing merged": a sanity guard
  # in the script itself would be the full fix; the pin here holds the
  # permission half only, so the guard checks what this case can hold.
  if grep -q 'is:pr' "$TRIAGE_REPORT_YML" 2>/dev/null; then
    pass "pr-triage-report still queries is:pr (the scope exists for those call sites)"
  else
    fail "pr-triage-report queries is:pr" \
      "the is:pr search call sites disappeared from the script - if the query shape changed, re-check the permission guard above against the new call sites (#26290)"
  fi
else
  # Fix not landed yet (#26290 open): the guard stays quiet so the
  # script-side half lands green ahead of the workflow half.
  pass "pr-triage-report pull-requests scope not landed yet (#26290 open): guard waits, issue carries"
fi

# ============================================================================
# Adoption-refresh staleness check (issue #26170): the publish-outcome
# detector for adoption-metrics-ga4.yml's refresh PR. Cases below use the
# suite's own fake gh (the `pr` arm reads the PRS fixture) and the same
# fixed NOW, so each case is hermetic. The wiring half (a step in
# scheduled-workflow-liveness.yml, which also needs pull-requests: read on
# the job token) is specced in issue #26170 and needs a workflows-capable
# lane; these cases pin the script's contract so that wiring lands against
# a tested check, the same two-half order the liveness check itself
# followed (#25435).
# ============================================================================

STALENESS="${REPO_ROOT}/scripts/adoption_refresh_staleness.sh"
PRS="$(mktemp)"

run_staleness() {
  ( cd "$REPO_ROOT" && REPOSITORY="kubestellar/console" \
      GH="$FAKE_GH" PRS="$PRS" FIXTURE="$FIXTURE" REGISTRY="$REGISTRY" NOW="$NOW" \
      bash scripts/adoption_refresh_staleness.sh check 2>&1 )
}

if [ -f "$STALENESS" ]; then
  # --- S1. Clean window: no open refresh PR prints nothing, exits 0 ----
  echo '[]' > "$PRS"
  out="$(run_staleness)"; rc=$?
  if [ "$rc" -eq 0 ] && [ -z "$out" ]; then
    pass "staleness: clean window (no open refresh PR) is silent, exit 0"
  else
    fail "staleness: clean window (no open refresh PR) is silent, exit 0" \
      "got exit ${rc} and output: ${out}"
  fi

  # --- S2. A fresh refresh PR (under the limit) is silent ----------------
  cat > "$PRS" << JSON
[
  {"number": 300, "headRefName": "adoption-metrics/refresh-20261207-081700", "isCrossRepository": false, "createdAt": "$(age_hours 100)"}
]
JSON
  out="$(run_staleness)"; rc=$?
  if [ "$rc" -eq 0 ] && [ -z "$out" ]; then
    pass "staleness: a refresh PR under the limit is silent (100h < 204h)"
  else
    fail "staleness: a refresh PR under the limit is silent (100h < 204h)" \
      "got exit ${rc} and output: ${out}"
  fi

  # --- S3. A stalled refresh PR (at/over the limit) pages ----------------
  cat > "$PRS" << JSON
[
  {"number": 301, "headRefName": "adoption-metrics/refresh-20261130-081700", "isCrossRepository": false, "createdAt": "$(age_hours 204)"}
]
JSON
  out="$(run_staleness)"; rc=$?
  if [ "$rc" -eq 0 ] && \
     printf '%s' "$out" | grep -q 'adoption-metrics/refresh-20261130-081700' && \
     printf '%s' "$out" | grep -q 'PR #301' && \
     printf '%s' "$out" | grep -q '204h old, limit 204h'; then
    pass "staleness: a 204h-old refresh PR pages with number, age, and limit"
  else
    fail "staleness: a 204h-old refresh PR pages with number, age, and limit" \
      "got exit ${rc} and output: ${out}"
  fi

  # --- S4. The boundary is inclusive and one hour under is silent --------
  cat > "$PRS" << JSON
[
  {"number": 302, "headRefName": "adoption-metrics/refresh-20261130-091700", "isCrossRepository": false, "createdAt": "$(age_hours 203)"}
]
JSON
  out="$(run_staleness)"; rc=$?
  if [ "$rc" -eq 0 ] && [ -z "$out" ]; then
    pass "staleness: 203h is silent (the boundary is inclusive at 204h)"
  else
    fail "staleness: 203h is silent (the boundary is inclusive at 204h)" \
      "got exit ${rc} and output: ${out}"
  fi

  # --- S5. Fork PRs never count (the #25996 fork guard) ------------------
  cat > "$PRS" << JSON
[
  {"number": 303, "headRefName": "adoption-metrics/refresh-20260101-000000", "isCrossRepository": true, "createdAt": "$(age_hours 400)"}
]
JSON
  out="$(run_staleness)"; rc=$?
  if [ "$rc" -eq 0 ] && [ -z "$out" ]; then
    pass "staleness: a cross-repository PR with a refresh-prefixed head ref is ignored"
  else
    fail "staleness: a cross-repository PR with a refresh-prefixed head ref is ignored" \
      "got exit ${rc} and output: ${out}"
  fi

  # --- S6. A non-refresh branch never counts -----------------------------
  cat > "$PRS" << JSON
[
  {"number": 304, "headRefName": "changelog/fold-20261130-064300", "isCrossRepository": false, "createdAt": "$(age_hours 400)"}
]
JSON
  out="$(run_staleness)"; rc=$?
  if [ "$rc" -eq 0 ] && [ -z "$out" ]; then
    pass "staleness: an old PR on a non-refresh branch is ignored"
  else
    fail "staleness: an old PR on a non-refresh branch is ignored" \
      "got exit ${rc} and output: ${out}"
  fi

  # --- S7. A failed pr-list query exits 1 (no false all-clear) -----------
  out="$( cd "$REPO_ROOT" && REPOSITORY="kubestellar/console" \
      GH="$FAKE_GH" PRS="/nonexistent-mps-fixture" NOW="$NOW" \
      bash scripts/adoption_refresh_staleness.sh check 2>&1 )"; rc=$?
  if [ "$rc" -eq 1 ]; then
    pass "staleness: a failed open-PR query exits 1, never a clean report"
  else
    fail "staleness: a failed open-PR query exits 1, never a clean report" \
      "got exit ${rc} and output: ${out}"
  fi

  # --- S8. Missing REPOSITORY exits 1 ------------------------------------
  out="$( cd "$REPO_ROOT" && GH="$FAKE_GH" PRS="$PRS" FIXTURE="$FIXTURE" REGISTRY="$REGISTRY" NOW="$NOW" \
      bash scripts/adoption_refresh_staleness.sh check 2>&1 )"; rc=$?
  if [ "$rc" -eq 1 ] && printf '%s' "$out" | grep -q "REPOSITORY"; then
    pass "staleness: missing REPOSITORY exits 1 naming the env var"
  else
    fail "staleness: missing REPOSITORY exits 1 naming the env var" \
      "got exit ${rc} and output: ${out}"
  fi

  # --- S9. Unknown mode exits 2 -------------------------------------------
  out="$( cd "$REPO_ROOT" && REPOSITORY="kubestellar/console" \
      bash scripts/adoption_refresh_staleness.sh frobnicate 2>&1 )"; rc=$?
  if [ "$rc" -eq 2 ]; then
    pass "staleness: unknown mode exits 2 with usage"
  else
    fail "staleness: unknown mode exits 2 with usage" \
      "got exit ${rc} and output: ${out}"
  fi

  # --- S10. The output carries the runbook's discriminating context ------
  # The header names the class (the reuse arm's green steady state) and
  # the bullet carries the newest-run and doc-snapshot context lines, so
  # an issue built from this output is actionable without a re-query.
  cat > "$PRS" << JSON
[
  {"number": 305, "headRefName": "adoption-metrics/refresh-20261123-081700", "isCrossRepository": false, "createdAt": "$(age_hours 300)"}
]
JSON
  out="$(run_staleness)"; rc=$?
  if [ "$rc" -eq 0 ] && \
     printf '%s' "$out" | grep -q 'Adoption-metrics refresh PR stalled' && \
     printf '%s' "$out" | grep -q 'newest refresh run' && \
     printf '%s' "$out" | grep -q 'doc snapshot date on main'; then
    pass "staleness: the stall bullet carries the newest-run and doc-snapshot context"
  else
    fail "staleness: the stall bullet carries the newest-run and doc-snapshot context" \
      "got exit ${rc} and output: ${out}"
  fi

  # --- S11. The default limit matches the liveness table's arithmetic ----
  # 216h = the workflow's 168h weekly period + the 36h grace the
  # scheduled-workflow-liveness watch table carries for
  # adoption-metrics-ga4.yml; a drift between the two bounds would make
  # one check page while the other stays silent on the same workflow.
  limit_in_script="$(grep -oE 'DEFAULT_LIMIT_HOURS=[0-9]+' "$STALENESS" | head -1 | cut -d= -f2)"
  table_row="$(sed -n '/^[[:space:]]*WATCHED_SCHED=/,/^EOF$/p' "$CHECK" \
    | grep 'adoption-metrics-ga4.yml' | head -1)"
  table_period="$(printf '%s' "$table_row" | cut -d: -f3)"
  table_grace="$(printf '%s' "$table_row" | cut -d: -f4)"
  if [ "$limit_in_script" = "$(( table_period + table_grace ))" ]; then
    pass "staleness: default limit ${limit_in_script}h = watch table's ${table_period}h + ${table_grace}h"
  else
    fail "staleness: default limit matches the watch table's period+grace" \
      "script default is ${limit_in_script}h but the watch table's row for adoption-metrics-ga4.yml encodes $(( table_period + table_grace ))h (${table_period}h + ${table_grace}h) - keep the two bounds in the same PR when either changes"
  fi

  # --- S12. The runbook exists and documents the by-hand check ------------
  if grep -q 'adoption_refresh_staleness.sh check' "$ADOPTION_RUNBOOK" 2>/dev/null && \
     grep -q 'Adoption-metrics refresh PR stalled' "$ADOPTION_RUNBOOK" 2>/dev/null; then
    pass "staleness: the adoption-refresh runbook documents the by-hand check and the stall class"
  else
    fail "staleness: the adoption-refresh runbook documents the by-hand check and the stall class" \
      "docs/runbooks/adoption-metrics-refresh.md must name scripts/adoption_refresh_staleness.sh check as the standing detection command and describe the green-run-unmerged-PR class it detects (issue #26170)"
  fi

  # --- S13. The runbooks README index row ---------------------------------
  if grep -q 'adoption-metrics-refresh.md' "$RUNBOOK_INDEX" 2>/dev/null; then
    pass "staleness: runbooks README index row exists for the adoption-refresh runbook"
  else
    fail "staleness: runbooks README index row exists for the adoption-refresh runbook" \
      "add a row to docs/runbooks/README.md for docs/runbooks/adoption-metrics-refresh.md (the index is the on-call discovery path)"
  fi
else
  fail "staleness: scripts/adoption_refresh_staleness.sh exists" \
    "the issue #26170 script half is missing - restore it or drop these cases with it"
fi
rm -f "$PRS"

# --- 22. The liveness query is event-filtered (the dual-trigger masking defect) --------
#
# Three watched workflows (codeql.yml, scorecard.yml, nil-safety.yml)
# also run on push and pull_request. The check's newest-run query
# without an event filter reads the newest run of ANY event, so a
# schedule that stops triggering stays "alive" for as long as the
# other triggers keep firing: measured 2027-01-02, scorecard's newest
# run of any event was 5h old (a push run at 07:29 UTC) while its
# newest schedule-event run was 5 days old (the Monday 06:21 cron
# slot) - and scorecard gets daily pushes to main, so the mask is
# permanent. The fix routes the query through
# ?per_page=1&event=schedule, and the fake gh above refuses a runs
# query without the filter, so this case pins the script side (the
# query line itself) plus the runbook's detection prose naming the
# filtered semantics, the same two-sided pin shape cases 12-14 hold
# for the watch table.
if grep -qF 'runs?per_page=1&event=schedule' "$CHECK"; then
  pass "the check queries the newest schedule-event run, not the newest run of any event"
else
  fail "liveness query event filter" \
    "scripts/scheduled_workflow_liveness.sh's newest-run query must carry &event=schedule (case 22): three watched workflows (codeql, scorecard, nil-safety) also run on push/pull_request, and the unfiltered newest run reads a stopped schedule as alive while those triggers keep firing - on scorecard (daily pushes to main) the mask is permanent"
fi
# The inverse direction: the runbook's by-hand paragraph must teach
# the filtered query, or an operator re-running the check by hand
# reads the same masked all-clear the fixed script no longer
# produces.
if grep -qF 'event=schedule' "$RUNBOOK" 2>/dev/null; then
  pass "runbook detection section names the event-filtered query shape"
else
  fail "runbook event-filter prose" \
    "docs/runbooks/scheduled-workflow-liveness.md's by-hand check paragraph must name the &event=schedule filter (case 22): the unfiltered by-hand query reproduces the masking defect the script fixed"
fi

# ============================================================================
summary
