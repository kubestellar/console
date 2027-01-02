#!/bin/bash
# scripts/scheduled_workflow_liveness.sh
#
# The never-started-class detector for this repository's scheduled
# workflows (issue #25435): a scheduled workflow that stops triggering
# entirely produces no run, so every alerting layer in this repository -
# workflow-failure-issue.yml (workflow_run on a COMPLETED run, gated on
# conclusion == 'failure'), stuck-detection.yml (queries runs with
# status == in_progress), main-broken.yml (pull_request gates) - is
# event-driven on a run that exists and sees nothing. The three entry
# paths, none of which emit any event: GitHub's 60-day
# repository-inactivity auto-disable, a schedule: block dropped in a
# workflow refactor, and a manual disable in the Actions UI.
#
# What this script does: for every workflow in the watch table below,
# query the Actions API for that workflow's NEWEST run and compare its
# created_at age to the workflow's cron period plus a grace. A workflow
# whose newest run is older than period + grace is late: it is either
# not triggering at all (the class this detects) or running so far off
# its cron that its consumers cannot rely on the cadence (worth knowing
# for the hourly canaries either way). Prints one markdown line per
# late workflow and nothing at all on a clean window.
#
# Exit status: 0 on a successful pass whether or not any workflow is
# late (late workflows are this check's OUTPUT, not its failure - the
# workflow half in the runbook decides what to do with the output), 1
# on a failed query or a missing required environment variable, so a
# dead check can never report a false all-clear, 2 on usage errors.
#
# The watch table is workflow-file:display-name:period_hours:grace_hours
# (the runs API's workflow endpoint takes a file name or workflow ID,
# NOT the display name - a name-based path 404s, verified live in
# kubestellar/console-marketplace#1169's implementation of this same
# shape). Periods are the cron intervals on main when this landed:
# 0.5h console-app-smoke, 1h the hourly set, 2h the perf gates, 6h
# upgrade-smoke and auto-qa (4x/day), 12h the macOS canary, 24h the
# dailies, 168h the three weeklies. Graces follow the
# kubestellar/kubestellar-mcp#1432 canary constants: 36h on dailies and
# weeklies (a single missed or delayed run does not page; a stopped
# workflow pages within two periods at most), and the same two-periods
# rule scaled for sub-daily workflows - period x 2 on anything faster
# than daily, so an hourly canary pages within ~2h of stopping and the
# 30-minute smoke within ~1h. A workflow with ZERO runs ever is late
# only once its first cron slot has passed (issue #25594): every
# scheduled workflow is runless between landing and its first cron by
# construction, so the check reads the workflow's registration
# timestamp (the workflows API's created_at, one extra query per
# runless workflow) and pages a still-runless workflow only after one
# period plus grace from that instant - the landing-to-first-cron
# window stays silent.
#
# This script is the tested half of the detector; the orchestration
# (the scheduled job that runs it and files a deduplicated issue,
# watching itself) landed as .github/workflows/
# scheduled-workflow-liveness.yml (daily 09:26 UTC, PR #25436's
# follow-up ab2cb8342, 2026-12-07) - both halves are live. The
# runbook at docs/runbooks/scheduled-workflow-liveness.md documents
# the landed whole; the drift suite's case 16 pins the runbook's
# flip, and its script-header case pins this comment's.
#
# Usage:
#   scripts/scheduled_workflow_liveness.sh check
#
# Required environment:
#   REPOSITORY  e.g. "kubestellar/console"
# Optional:
#   GH               override the gh binary (used by tests)
#   NOW              override the current timestamp (ISO 8601, used by tests)
#   PATROL_RUN_URL   link to the run executing this check, appended to
#                    the header when set (used by the workflow half)
#
# Stdout-only structured output: no exporter, metrics backend, or
# off-box data flow is added.

# shellcheck disable=SC2016  # literal backtick/markdown strings in single quotes, not variable expansion
set -uo pipefail

mode="${1:-}"

# Shared markdown escaper (console#25337): the late-workflow lines
# interpolate the workflow's display name, which is repo-maintained but
# untrusted input all the same - a name carrying backtick or bracket
# bytes must not render as live link syntax in the auto-filed issue the
# workflow half builds from this output.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib_md_escape.sh
source "${SCRIPT_DIR}/lib_md_escape.sh"

REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ALLOWLIST_NOTE="docs/runbooks/scheduled-workflow-liveness.md"

require() {
  local var_name="$1"
  if [ -z "${!var_name:-}" ]; then
    echo "scheduled_workflow_liveness.sh: missing required env var $var_name" >&2
    exit 1
  fi
}

# print_header - the markdown preamble printed once, before the first
# late-workflow line. Kept as a function so the loop stays readable:
# the header belongs to the output's shape, not to any single row.
# A reader landing on the auto-filed issue needs the runbook's manual
# detection and recovery steps, not just the alarm.
print_header() {
  printf '## Scheduled workflow not running (liveness)\n\n'
  printf 'The scheduled-workflow liveness check found scheduled workflows whose newest run is older than their cron period plus grace. A workflow that stops triggering entirely (GitHub 60-day repository-inactivity auto-disable, a `schedule:` block dropped in a refactor, or a manual disable in the Actions UI) produces no run and therefore no `workflow_run` event, so the event-driven alert layers cannot see it; this check is the only detector for that class.\n\n'
  printf '| Detail | Value |\n'
  printf '|--------|-------|\n'
  printf '| **Repository** | `%s` |\n' "$REPOSITORY"
  printf '| **Detected** | %s |\n' "$now_display"
  if [ -n "${PATROL_RUN_URL:-}" ]; then
    printf '| **Patrol run** | %s |\n' "$PATROL_RUN_URL"
  fi
  printf '\n'
}

case "$mode" in
  check)
    require REPOSITORY
    gh_bin="${GH:-gh}"
    now="${NOW:-$(date -u '+%Y-%m-%d %H:%M UTC')}"
    now_epoch="$(date -u -d "$now" +%s 2>/dev/null)" \
      || now_epoch="$(date -u +%s)"
    # Display form: NOW may be a bare ISO timestamp (tests, or the
    # workflow half passing run metadata), but the header a human
    # reads wants the repo's house timestamp shape.
    now_display="$(date -u -d "$now" '+%Y-%m-%d %H:%M UTC' 2>/dev/null)" \
      || now_display="$now"

    # The watch table: workflow-file:display-name:period_h:grace_h.
    # Kept in the script (not a separate data file) so the check, its
    # table and its tests move together, the same choice the
    # console-marketplace patrol made. Adding a scheduled workflow
    # means adding its line here; the drift suite pins the table's
    # size against the workflows directory so a new schedule:-bearing
    # workflow cannot silently miss the watch.
    WATCHED_SCHED='
console-app-smoke.yml:Console App Smoke:1:1
route-smoke.yml:Route & Modal Smoke Test:1:1
stuck-detection.yml:Stuck Detection Workflow:1:1
implement-fix-quota-patrol.yml:Implement-Fix Quota 429 Patrol:1:1
auth-login-smoke.yml:Auth Login Smoke Test:1:1
mttr-badge.yml:MTTR Badge:1:1
ga4-error-monitor.yml:GA4 Error Monitor:1:1
perf-bundle-size.yml:Perf — Bundle size:2:2
perf-react-commits.yml:Perf — React commits per navigation:2:2
perf-react-commits-idle.yml:Perf — React commits per second (idle):2:2
perf-ttfi.yml:Performance TTFI Gate:2:2
upgrade-smoke.yml:In-Place Upgrade Smoke:6:6
auto-qa.yml:Auto-QA Agent:6:6
console-live-macos-canary.yml:Console Live macOS Canary:12:12
stale.yml:Stale Issues:24:36
cleanup-screenshots.yml:Cleanup Old Screenshots:24:36
card-standard-nightly.yml:Card Loading Standard:24:36
changelog-fragment-fold.yml:Changelog Fragment Fold:24:36
ui-ux-standard.yml:UI/UX Standards:24:36
auto-qa-tuner.yml:Auto-QA Tuner:24:36
kb-nightly-validation.yml:KB Nightly Validation:24:36
mission-control-kind-e2e.yml:Mission Control Kind E2E:24:36
nightly-ux-journeys.yml:Nightly UX Journey Tests:24:36
nightly-compliance.yml:Nightly Compliance & Perf:24:36
nightly-test-suite.yml:Nightly Test Suite:24:36
nightly-gh-aw-version-check.yml:Nightly gh-aw Version Check:24:36
nightly-llmd-guides.yml:Nightly llm-d Guide E2E:24:36
startup-smoke.yml:Startup Smoke Tests:24:36
nightly-dast.yml:Nightly DAST Security Scan:24:36
acmm-level-monitor.yml:ACMM Level Monitor:24:36
ga4-mobile-monitor.yml:GA4 Mobile Traffic Monitor:24:36
nil-safety.yml:Nil Safety:24:36
codeql.yml:CodeQL Security Analysis:24:36
playwright-nightly.yml:Playwright Cross-Browser (Nightly):24:36
nightly-dashboard-health.yml:Nightly Dashboard Health:24:36
console-app-roundtrip.yml:Console App Roundtrip:24:36
accm-history-update.yml:ACCM History Update:24:36
console-live-promote.yml:Console Live Promote:24:36
release.yml:Release:24:36
scheduled-workflow-liveness.yml:Scheduled Workflow Liveness:24:36
scorecard.yml:OpenSSF Scorecard:168:36
coverage-weekly-review.yml:Weekly Coverage Review:168:36
ga4-error-regression.yml:GA4 Error Rate Regression:168:36
adoption-metrics-ga4.yml:Adoption Metrics GA4 Refresh:168:36
issue-labels-allowlist-refresh.yml:Issue Labels Allowlist Refresh:168:36
startup-failure-patrol.yml:Startup Failure Patrol:24:36
pr-sla-monitor.yml:PR Triage SLA Monitor:24:36
pr-triage-report.yml:PR Triage Report:168:36
stellar-ga-criterion1-verify.yml:Stellar GA Criterion 1 Verify:168:36'

    late_count=0
    while IFS=':' read -r wf_file wf_name period_h grace_h; do
      [ -n "$wf_file" ] || continue
      # One query per watched workflow, newest-first, one run needed:
      # the newest SCHEDULE-EVENT run's created_at is the liveness
      # signal, filtered to event=schedule server-side. The filter is
      # the load-bearing half: three of the watched workflows
      # (codeql.yml, scorecard.yml, nil-safety.yml) also run on push
      # and pull_request, and a busier event stream keeps the
      # UNFILTERED newest run young - on 2027-01-02, scorecard's
      # newest run of any event was 5h old (a push run, 07:29 UTC)
      # while its newest schedule-event run was 5 days old (the
      # Monday 06:21 cron slot). An unfiltered query would read a
      # schedule that stopped triggering as alive for as long as the
      # other triggers keep firing, which on scorecard (daily pushes
      # to main) is forever - the exact never-started class this
      # patrol is the only detector for. A failed query is fatal
      # (exit 1): a dead check must never report a false all-clear,
      # and here the all-clear IS the output.
      if ! newest_json="$("$gh_bin" api \
        "repos/${REPOSITORY}/actions/workflows/${wf_file}/runs?per_page=1&event=schedule" \
        --jq '.workflow_runs[0].created_at // empty' 2>&1)"; then
        echo "scheduled_workflow_liveness.sh: check: gh api failed for workflow=${wf_file}: ${newest_json}" >&2
        exit 1
      fi
      # A workflow with zero runs ever is late only once its first
      # cron slot has come and gone (issue #25594): every scheduled
      # workflow spends a window between landing on main and its
      # first cron slot with zero runs by construction, and that
      # window is not an outage - reporting it as late filed a
      # five-workflow false positive on 2026-12-09 for workflows that
      # had merged the evening before. The workflow's registration
      # instant (the workflows API's created_at for its file, the
      # moment GitHub first saw the schedule) is the landing signal;
      # the deadline is one period (the longest gap between
      # registration and the first cron slot) plus the row's grace,
      # the same period-plus-grace math the has-runs branch applies.
      if [ -z "$newest_json" ]; then
        # registered_at - the workflow object's created_at; one query
        # per ZERO-RUNS workflow only (the rare case), so the hot path
        # (every workflow has runs) costs nothing new. A failed query
        # is fatal like the runs query above: the same
        # no-false-all-clear contract, and a zero-runs workflow must
        # not be judged on a deadline the check could not read.
        if ! registered_json="$("$gh_bin" api \
          "repos/${REPOSITORY}/actions/workflows/${wf_file}" \
          --jq '.created_at // empty' 2>&1)"; then
          echo "scheduled_workflow_liveness.sh: check: gh api failed for workflow=${wf_file} (registration): ${registered_json}" >&2
          exit 1
        fi
        if [ -z "$registered_json" ]; then
          echo "scheduled_workflow_liveness.sh: check: workflow=${wf_file} has no runs and no registration timestamp" >&2
          exit 1
        fi
        registered_epoch="$(date -u -d "$registered_json" +%s 2>/dev/null)" || {
          echo "scheduled_workflow_liveness.sh: check: unparseable registration timestamp for workflow=${wf_file}: ${registered_json}" >&2
          exit 1
        }
        # The still-runless page deadline: one full period after
        # registration (a workflow registered at any instant has its
        # first cron slot within one period; the second slot follows
        # within another, so period + grace also covers a single
        # missed first slot exactly like the has-runs grace covers a
        # single missed run).
        zero_runs_page_h=$(( period_h + grace_h ))
        registered_age_h=$(( (now_epoch - registered_epoch) / 3600 ))
        if [ "$registered_age_h" -lt "$zero_runs_page_h" ]; then
          continue
        fi
        if [ "$late_count" -eq 0 ]; then
          print_header
        fi
        printf -- '- `%s` (`%s`): **no runs found** (registered %s, %sh ago; no run through its first cron slot - limit %sh = %sh period + %sh grace)\n' \
          "$(md_escape_field "$wf_name")" "$wf_file" "$registered_json" "$registered_age_h" "$zero_runs_page_h" "$period_h" "$grace_h"
        late_count=$((late_count + 1))
        continue
      fi
      newest_epoch="$(date -u -d "$newest_json" +%s 2>/dev/null)" || continue
      age_h=$(( (now_epoch - newest_epoch) / 3600 ))
      limit_h=$(( period_h + grace_h ))
      if [ "$age_h" -ge "$limit_h" ]; then
        if [ "$late_count" -eq 0 ]; then
          print_header
        fi
        printf -- '- `%s` (`%s`): newest run %s is %sh old (limit %sh = %sh period + %sh grace)\n' \
          "$(md_escape_field "$wf_name")" "$wf_file" "$newest_json" "$age_h" "$limit_h" "$period_h" "$grace_h"
        late_count=$((late_count + 1))
      fi
    done <<EOF
$WATCHED_SCHED
EOF
    ;;
  *)
    echo "Usage: scripts/scheduled_workflow_liveness.sh check" >&2
    echo "  check  query each watched scheduled workflow's newest run and report late ones" >&2
    exit 2
    ;;
esac
