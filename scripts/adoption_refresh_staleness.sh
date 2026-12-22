#!/bin/bash
# scripts/adoption_refresh_staleness.sh
#
# The publish-outcome detector for the weekly Adoption Metrics GA4 Refresh
# (issue #26170): the workflow measures docs/ADOPTION-METRICS.md's GA4 and
# public-API rows every Monday 08:17 UTC and publishes through a refresh PR
# (#25879/#25880's shape - a dated adoption-metrics/refresh-* branch plus
# gh pr create, because main is protected behind the required build-gate).
# Every other detector in this repository watches a different half:
#   - workflow-failure-issue.yml fires on conclusion == 'failure', and a
#     run that opens or force-pushes a refresh PR exits 0;
#   - scheduled-workflow-liveness.yml watches the workflow TRIGGER (newest
#     run age vs cron period + 36h grace), not its publish outcome;
#   - scripts/__tests__/adoption-metrics-doc-honesty.test.sh pins the
#     publish step's SHAPE in the workflow file, not whether a PR merged.
# The workflow's own reuse arm makes the gap steady-state: an open refresh
# PR is where each new weekly snapshot force-lands (the EXISTING= probe),
# so a PR that never merges keeps collecting fresh data while the doc on
# main keeps reading _TBD_ with an old snapshot date - the exact 190-day
# runs-green-but-drops-results shape docs/runbooks/nightly-results-tracking.md
# recorded for the nightly suite, one publish layer later. The fold
# workflow's runbook documents its own class-3 instance of the same class;
# this check is the adoption refresh's.
#
# What it reports: any open, same-repository PR whose head ref starts with
# adoption-metrics/refresh- and whose created_at is older than
# STALE_LIMIT_HOURS (default 204h = one 168h weekly period + the 36h grace
# scheduled-workflow-liveness.sh's watch table already uses for this
# workflow). Fork PRs are filtered out (isCrossRepository): a fork PR's
# head ref name is attacker-chosen, and this check must never report (or
# later steer a fix onto) a spoofed branch name - the same #25996 fork
# guard the workflow's own reuse probe carries.
#
# Stdout: markdown (empty on a clean window): one header table, then one
# bullet per stalled PR:
#   - `adoption-metrics/refresh-<date>` (PR #N, open since <created_at>,
#     <age>h old, limit <limit>h): newest refresh run <runCreatedAt>;
#     doc snapshot date on main <snapshot>
# Exit codes: 0 on both clean and stalled output (stalled is this check's
# OUTPUT, the same contract scheduled_workflow_liveness.sh check carries);
# 1 on a failed or unparseable query (a dead check must never report a
# false all-clear); 2 on usage errors.
#
# Usage:
#   scripts/adoption_refresh_staleness.sh check
#
# Required environment:
#   REPOSITORY  e.g. "kubestellar/console"
# Optional:
#   GH                override the gh binary (used by tests)
#   NOW               override the current timestamp (ISO 8601, used by tests)
#   STALE_LIMIT_HOURS override the stall bound (used by tests; default 204)
#   PATROL_RUN_URL    link to the run executing this check, appended to the
#                     header when set (used by the workflow half)
#
# The doc-snapshot line reads the working tree's docs/ADOPTION-METRICS.md
# (the caller checks out the repo), extracting the `**Last updated:**`
# date. It is informational context for the issue a responder reads, not a
# gate: the stall signal is the PR age alone, so a doc reformat cannot
# break the alarm (an unparseable or missing line renders as such).
#
# Stdout-only structured output: no exporter, metrics backend, or off-box
# data flow is added.
#
# shellcheck disable=SC2016  # literal backtick/markdown strings in single quotes, not variable expansion
set -uo pipefail

mode="${1:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib_md_escape.sh
source "${SCRIPT_DIR}/lib_md_escape.sh"

REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ADOPTION_DOC="${REPO_ROOT}/docs/ADOPTION-METRICS.md"
# The refresh branch prefix the workflow's own reuse probe matches on
# (adoption-metrics-ga4.yml's EXISTING= line); kept in one place here so
# the check and the workflow cannot drift on the string.
BRANCH_PREFIX="adoption-metrics/refresh-"
# One weekly period (the workflow's cron '17 8 * * 1') plus the 36h grace
# the scheduled-workflow-liveness watch table carries for this workflow -
# the same arithmetic that table's '168:36' entry encodes.
DEFAULT_LIMIT_HOURS=204

require() {
  local var_name="$1"
  if [ -z "${!var_name:-}" ]; then
    echo "adoption_refresh_staleness.sh: missing required env var $var_name" >&2
    exit 1
  fi
}

print_header() {
  printf '## Adoption-metrics refresh PR stalled\n\n'
  printf 'The adoption-refresh staleness check found an open refresh PR older than the stall limit. The weekly Adoption Metrics GA4 Refresh measures docs/ADOPTION-METRICS.md and publishes through a refresh PR; its own reuse arm force-pushes each new snapshot onto the still-open PR, so the workflow stays green while the snapshot never lands on `main` - every other detector watches the run (failure issue, liveness) or the step shape (doc-honesty suite), none the publish outcome. Merge the stalled PR (or close it so the next weekly run opens a fresh one), then confirm the doc `Last updated` line moves.\n\n'
  printf '| Detail | Value |\n'
  printf '|--------|-------|\n'
  printf '| **Repository** | `%s` |\n' "$REPOSITORY"
  printf '| **Detected** | %s |\n' "$now_display"
  if [ -n "${PATROL_RUN_URL:-}" ]; then
    printf '| **Patrol run** | %s |\n' "$PATROL_RUN_URL"
  fi
  printf '\n'
}

# doc_snapshot_line - the doc's **Last updated:** date as context, or a
# named placeholder. Informational only (see header comment): the stall
# signal never depends on it.
doc_snapshot_line() {
  if [ ! -f "$ADOPTION_DOC" ]; then
    printf 'doc not found in checkout'
    return
  fi
  local line date
  line="$(grep -m1 '^\*\*Last updated:\*\*' "$ADOPTION_DOC" 2>/dev/null || true)"
  date="$(printf '%s' "$line" | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}' | head -1)"
  if [ -z "$date" ]; then
    printf 'unparseable'
  else
    printf '%s' "$date"
  fi
}

# newest_run_created_at - the newest adoption-metrics-ga4.yml run's
# created_at, or a named placeholder. Informational only: distinguishes
# "PR stalled while the workflow keeps running" (the steady-state gap this
# check exists for) from "workflow also stopped" (the liveness patrol's
# class, not this one). A failed query renders as such; it must not fail
# the whole check, because the stall signal is the PR age alone.
newest_run_created_at() {
  local runs_json
  if ! runs_json="$("$gh_bin" api "repos/${REPOSITORY}/actions/workflows/adoption-metrics-ga4.yml/runs?per_page=1" --jq '.workflow_runs[0].created_at // empty' 2>/dev/null)"; then
    printf 'query failed'
    return
  fi
  if [ -z "$runs_json" ]; then
    printf 'none found'
  else
    printf '%s' "$runs_json"
  fi
}

case "$mode" in
  check)
    require REPOSITORY
    gh_bin="${GH:-gh}"
    now="${NOW:-$(date -u '+%Y-%m-%dT%H:%M:%SZ')}"
    now_epoch="$(date -u -d "$now" +%s 2>/dev/null)" \
      || now_epoch="$(date -u +%s)"
    now_display="$(date -u -d "$now" '+%Y-%m-%d %H:%M UTC' 2>/dev/null)" \
      || now_display="$now"

    limit_h="${STALE_LIMIT_HOURS:-$DEFAULT_LIMIT_HOURS}"
    case "$limit_h" in
      ''|*[!0-9]*)
        echo "adoption_refresh_staleness.sh: check: STALE_LIMIT_HOURS must be a non-negative integer, got: ${limit_h}" >&2
        exit 2
        ;;
    esac

    # The open-PR probe: the same client-side list + filter shape the
    # workflow's own reuse probe uses (issue #25996's fork guard). The
    # filter runs in jq here (not --jq) so a malformed answer fails loudly
    # below instead of an empty --jq projection reading as a clean window.
    if ! prs_json="$("$gh_bin" pr list --repo "$REPOSITORY" --state open \
      --limit 100 --json number,headRefName,isCrossRepository,createdAt)"; then
      echo "adoption_refresh_staleness.sh: check: gh pr list failed" >&2
      exit 1
    fi
    if ! pr_rows="$(printf '%s' "$prs_json" | jq -r \
      '[.[] | select(.isCrossRepository == false) | select((.headRefName // "") | startswith("'"${BRANCH_PREFIX}"'"))] | sort_by(.number) | .[] | [.number, .headRefName, .createdAt] | @tsv')"; then
      echo "adoption_refresh_staleness.sh: check: jq projection failed on: ${prs_json}" >&2
      exit 1
    fi

    snapshot="$(doc_snapshot_line)"
    newest_run="$(newest_run_created_at)"
    stalled_count=0

    while IFS=$'\t' read -r number head_ref created_at; do
      [ -n "$number" ] || continue
      created_epoch="$(date -u -d "$created_at" +%s 2>/dev/null)" || {
        # An unparseable timestamp is a failed read, not a fresh PR: fail
        # loudly rather than silently skipping a possibly-stalled PR.
        echo "adoption_refresh_staleness.sh: check: unparseable createdAt for PR #${number}: ${created_at}" >&2
        exit 1
      }
      age_h=$(( (now_epoch - created_epoch) / 3600 ))
      if [ "$age_h" -ge "$limit_h" ]; then
        if [ "$stalled_count" -eq 0 ]; then
          print_header
        fi
        printf -- '- `%s` (PR #%s, open since %s, %sh old, limit %sh): newest refresh run %s; doc snapshot date on main %s\n' \
          "$(md_escape_field "$head_ref")" "$number" "$created_at" "$age_h" "$limit_h" \
          "$(md_escape_field "$newest_run")" "$(md_escape_field "$snapshot")"
        stalled_count=$((stalled_count + 1))
      fi
    done <<< "$pr_rows"
    ;;
  *)
    echo "Usage: scripts/adoption_refresh_staleness.sh check" >&2
    echo "  check  list open adoption-metrics refresh PRs older than the stall limit" >&2
    exit 2
    ;;
esac
