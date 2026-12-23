#!/bin/bash
# scripts/promote_failure_streak.sh
#
# The streak reader for SLO 7's escalation rule (issue #26350): the
# Console Live Promote release channel's objective names "a failure
# streak of 3 or more consecutive days escalated to the owner as a
# release-channel outage" (docs/SLO.md, SLO 7, merged #26344), and
# until this check nothing enforced it. Every alert layer in this
# repository is per-run: console-live-promote-failure-issue.yml fires
# on each completed failure and files-or-appends one comment;
# scheduled_workflow_liveness.sh detects workflows that stop
# TRIGGERING (it explicitly does not look at consecutive failures of
# a workflow that keeps running - the Dec 18-22 promote outage read
# as a perfectly alive daily workflow while the channel was dark 5
# days). No script or workflow read the Actions run history to count
# consecutive conclusions; this one does.
#
# What it reports: for each watched canary workflow, the count of
# consecutive non-success conclusions at the HEAD of its run history
# (newest run backwards; the first success, cancelled-by-a-human
# dispatch excluded, or the end of the window ends the streak). When
# that count crosses STREAK_THRESHOLD_DAYS, stdout carries the
# escalation markdown naming the streak length, the run list and the
# workflow; below the threshold (or a clean channel) stdout is empty.
# A workflow with zero runs is the liveness patrol's class, not this
# one's, and reports nothing here.
#
# Manual (workflow_dispatch) runs never count, in either direction:
# a human retrying a failed promote by hand resets nothing (the Dec
# 18-22 class is "every scheduled run fails while an owner grant is
# pending" - a manual green retry mid-streak must not silently read
# as a recovered channel), and a manual failure mid-clean-window is
# not a scheduled outage either. Only `schedule` events count.
#
# Stdout: markdown (empty below the threshold): one header table,
# then one bullet per escalating workflow:
#   - `Console Live Promote` (`console-live-promote.yml`): release
#     channel dark for N consecutive scheduled runs (threshold 3) -
#     runs: [run list]
# Exit codes: 0 on both below-threshold and escalating output (a
# streak is this check's OUTPUT, not its failure - the same contract
# scheduled_workflow_liveness.sh check and adoption_refresh_staleness.sh
# check carry, so the wiring half decides what to do with the alarm);
# 1 on a failed or unparseable query (a dead check must never report a
# false all-clear, the same no-false-all-clear rule); 2 on usage
# errors.
#
# Usage:
#   scripts/promote_failure_streak.sh check
#
# Required environment:
#   REPOSITORY  e.g. "kubestellar/console"
# Optional:
#   GH                 override the gh binary (used by tests)
#   NOW                override the current timestamp (ISO 8601, used by tests)
#   STREAK_THRESHOLD_DAYS  override the escalation threshold (default 3,
#                      the SLO 7 objective's named constant; used by tests)
#   PATROL_RUN_URL     link to the run executing this check, appended to
#                      the header when set (used by the workflow half)
#
# The watch table is workflow-file:display-name (the runs API's
# workflow endpoint takes a file name or workflow ID, NOT the display
# name - a name-based path 404s, verified live in
# kubestellar/console-marketplace#1169's implementation of this same
# shape). The macOS canary rides the same SLO 7 release-channel
# family; adding a canary means adding its line here, the same
# maintenance shape the liveness watch table carries.
#
# Stdout-only structured output: no exporter, metrics backend, or
# off-box data flow is added.
#
# shellcheck disable=SC2016  # literal backtick/markdown strings in single quotes, not variable expansion
set -uo pipefail

mode="${1:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib_md_escape.sh
source "${SCRIPT_DIR}/lib_md_escape.sh"

# SLO 7's objective names "3 or more consecutive days" as the
# escalation threshold (docs/SLO.md); the promote's daily cron makes
# one run per day, so the streak length in runs equals the streak
# length in days. Hardcoded as a named constant per the issue's
# decision record: no config surface.
DEFAULT_STREAK_THRESHOLD_DAYS=3

WATCHED_CANARYS='
console-live-promote.yml:Console Live Promote
console-live-macos-canary.yml:Console Live macOS Canary'

require() {
  local var_name="$1"
  if [ -z "${!var_name:-}" ]; then
    echo "promote_failure_streak.sh: missing required env var $var_name" >&2
    exit 1
  fi
}

print_header() {
  printf '## Console live promote failure streak\n\n'
  printf 'The promote-failure streak check found scheduled canary workflows whose trailing run history is a consecutive-failure streak at or past the SLO 7 escalation threshold (a release-channel outage: production keeps serving the last green promote, so nothing user-visible breaks while every daily candidate is discarded). The per-run alert layers each filed or appended to their own tracker per failure; this check reads the streak so the channel being dark for N consecutive days is said out loud instead of reading as one ordinary recurring issue.\n\n'
  printf '| Detail | Value |\n'
  printf '|--------|-------|\n'
  # Every interpolated table cell goes through md_escape_field (the
  # renderer boundary rule, console#25337): a value carrying a pipe
  # splits the row into a forged extra column and one carrying link
  # or HTML syntax plants it on the page a maintainer reads while
  # triaging. The threshold needs no escaping: the case guard above
  # has already restricted it to digits.
  printf '| **Repository** | `%s` |\n' "$(md_escape_field "$REPOSITORY")"
  printf '| **Detected** | %s |\n' "$(md_escape_field "$now_display")"
  printf '| **SLO 7 threshold** | %s consecutive scheduled runs |\n' "$threshold"
  if [ -n "${PATROL_RUN_URL:-}" ]; then
    printf '| **Patrol run** | %s |\n' "$(md_escape_field "$PATROL_RUN_URL")"
  fi
  printf '\n'
}

case "$mode" in
  check)
    require REPOSITORY
    gh_bin="${GH:-gh}"
    now="${NOW:-$(date -u '+%Y-%m-%dT%H:%M:%SZ')}"
    now_display="$(date -u -d "$now" '+%Y-%m-%d %H:%M UTC' 2>/dev/null)" \
      || now_display="$now"

    threshold="${STREAK_THRESHOLD_DAYS:-$DEFAULT_STREAK_THRESHOLD_DAYS}"
    case "$threshold" in
      ''|*[!0-9]*)
        echo "promote_failure_streak.sh: check: STREAK_THRESHOLD_DAYS must be a non-negative integer, got: ${threshold}" >&2
        exit 2
        ;;
    esac

    escalated_count=0
    while IFS=':' read -r wf_file wf_name; do
      [ -n "$wf_file" ] || continue
      # One query per watched canary, newest-first. The consecutive
      # run count the walk needs is bounded by the threshold plus
      # headroom for any interleaved manual runs the walk skips
      # (excluded below without ending the streak), so per_page
      # threshold+20 covers every streak this check can report
      # without paging. The query projects conclusion, event and id
      # per run as one JSON array so a malformed answer fails loudly
      # below instead of an empty --jq projection reading as a clean
      # window.
      if ! runs_json="$("$gh_bin" api \
        "repos/${REPOSITORY}/actions/workflows/${wf_file}/runs?per_page=$(( threshold + 20 ))" \
        --jq '[.workflow_runs[] | [.conclusion, .event, (.id // 0)]] | @json' 2>&1)"; then
        echo "promote_failure_streak.sh: check: gh api failed for workflow=${wf_file}: ${runs_json}" >&2
        exit 1
      fi
      if ! pairs="$(printf '%s' "$runs_json" | jq -r '.[] | @tsv' 2>/dev/null)"; then
        echo "promote_failure_streak.sh: check: jq projection failed on: ${runs_json}" >&2
        exit 1
      fi
      # The streak walk: newest run first, counting consecutive
      # non-success SCHEDULED conclusions. A success ends the streak
      # (clean channel). A non-schedule event (workflow_dispatch -
      # a human retry) is skipped without ending the streak: a manual
      # green retry mid-streak must not read as a recovered channel,
      # the same exclusion the Dec 18-22 outage class needs (every
      # scheduled run failing while the owner grant pends). A null
      # conclusion (a run still in progress) is skipped the same way:
      # it has not concluded anything yet. The run IDs of the streak
      # are collected as the walk goes (the count alone decides
      # escalation; the list is the bullet's evidence).
      streak=0
      run_list=""
      while IFS=$'\t' read -r conclusion event run_id; do
        [ -n "${conclusion:-}" ] || continue
        if [ "$event" != "schedule" ]; then
          continue
        fi
        case "$conclusion" in
          success) break ;;
          *)
            streak=$((streak + 1))
            run_list="${run_list}${run_list:+, }${run_id}"
            ;;
        esac
      done <<< "$pairs"
      if [ "$streak" -ge "$threshold" ]; then
        if [ "$escalated_count" -eq 0 ]; then
          print_header
        fi
        printf -- '- `%s` (`%s`): release channel dark for %s consecutive scheduled runs (threshold %s) - runs: %s\n' \
          "$(md_escape_field "$wf_name")" "$wf_file" "$streak" "$threshold" "$(md_escape_field "$run_list")"
        escalated_count=$((escalated_count + 1))
      fi
    done <<EOF
$WATCHED_CANARYS
EOF
    ;;
  *)
    echo "Usage: scripts/promote_failure_streak.sh check" >&2
    echo "  check  count consecutive scheduled-run failures per watched canary and escalate at the SLO 7 threshold" >&2
    exit 2
    ;;
esac
