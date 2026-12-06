#!/bin/bash
# scripts/check-script-suite-wiring.sh
#
# Reports test suites under scripts/__tests__/ that no workflow under
# .github/workflows/ references. A suite that nothing runs in CI is a
# regression guard that exists only on the machines of people who happen
# to run it by hand - the exact condition that let the 84-day
# deploy.sh.sha256 drift ship four merged drift suites (console#25284)
# while all of them stayed green and unwired.
#
# What counts as "wired": the suite's own filename appears in some
# .github/workflows/*.yml file AND that workflow can actually run when a
# PR changes only that suite. Naming the suite is how every wired suite
# is invoked today (go-test.yml names the G204/ratchet suites,
# main-broken.yml the build-sheriff suite, pre-merge-gate.yml the
# adoption-metrics suite). A workflow that runs the SCRIPT a suite tests
# (scripts/lint-dashboards.sh) without running the SUITE
# (scripts/__tests__/lint-dashboards.test.sh) does not count - the suite
# guards the script's own logic, and the script running in CI says
# nothing about whether its tests do.
#
# The reachability half exists because "filename appears in a workflow"
# alone is not enforcement. A workflow whose pull_request trigger is
# path-filtered never runs on a PR that changes only the suite unless one
# of its paths entries matches the suite's path; a workflow with no
# pull_request trigger at all (schedule / workflow_dispatch /
# workflow_run only) never runs on any PR. Either way the suite lands
# green and unexecuted - "runs on main after the bad merge" is post-hoc
# detection, not review-time coverage, the same distinction the
# deploy-checksum finding drew for if: failure() alerts (#25284). The
# first wiring spec for this ratchet (#25292 section A) had exactly this
# defect: it wired the checker into go-test.yml, whose paths match only
# the checker's own files, so a PR adding a new suite would never have
# triggered the workflow that runs the checker.
#
# The unwired set is a ratchet, not a hard gate: 16 suites were already
# unwired when this check landed, and forcing every one of them to be
# wired in the same change is not realistic. They are listed in
# .github/script-suite-wiring-allowlist.txt instead:
#
#   - A suite listed there AND unwired            → reported, exit 0
#                                                  (--strict: exit 1)
#   - A NEW suite, unlisted and unwired           → always exit 1
#     (fix: wire it into a workflow in the same PR, or add it to the
#     allowlist with a reason and wire it under the tracking issue)
#   - A suite listed there but now wired          → reported as a stale
#     allowlist entry (exit 1 even without --strict) so the ratchet only
#     tightens, mirroring check-go-ratchet-orphans.sh's orphan handling
#   - A suite REFERENCED by a workflow that cannot run on a PR changing
#     only that suite (path-filtered out, or no pull_request trigger)
#     counts as unwired, with the workflow named as the reason - naming
#     a suite in a schedule-only workflow must not satisfy the gate
#
# Usage:
#   ./scripts/check-script-suite-wiring.sh [--strict]
#
# --strict (or STRICT=1) also fails on allowlisted-but-unwired suites, so
# the check can be tightened once the backlog is wired.
#
# Requirements: bash 4+, grep, find, awk. Runs from the repo root (or any
# subdir - paths are resolved from the script's own location).

set -euo pipefail

# Shared markdown escaper for the $GITHUB_STEP_SUMMARY renderer below:
# suite filenames are PR-controlled (console#25337).
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib_md_escape.sh"

STRICT="${STRICT:-0}"
for arg in "$@"; do
  case "$arg" in
    --strict) STRICT=1 ;;
    *) echo "Usage: $0 [--strict]" >&2; exit 2 ;;
  esac
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SUITES_DIR="$REPO_ROOT/scripts/__tests__"
WORKFLOWS_DIR="$REPO_ROOT/.github/workflows"
ALLOWLIST="$REPO_ROOT/.github/script-suite-wiring-allowlist.txt"
ALLOWLIST_DISPLAY=".github/script-suite-wiring-allowlist.txt"

[ -d "$SUITES_DIR" ] || { echo "No scripts/__tests__ directory at $SUITES_DIR" >&2; exit 2; }
[ -d "$WORKFLOWS_DIR" ] || { echo "No .github/workflows directory at $WORKFLOWS_DIR" >&2; exit 2; }
[ -f "$ALLOWLIST" ] || { echo "Allowlist not found: $ALLOWLIST" >&2; exit 2; }

# All suites: every *.test.sh / *.test.mjs / *.test.py directly under
# scripts/__tests__ (the repo's only suite location today).
ALL_SUITES=$(
  find "$SUITES_DIR" -maxdepth 1 -type f \
    \( -name '*.test.sh' -o -name '*.test.mjs' -o -name '*.test.py' \) \
    -printf '%f\n' | sort -u
)

# A suite is wired iff its own filename is quoted somewhere in a workflow
# AND at least one workflow that quotes it can run when a PR changes only
# that suite. The find -printf above gives bare names; workflows reference
# suites by path, so match the bare name against every workflow file's text.

# Translate one GitHub Actions `paths:` entry into an anchored ERE.
# Semantics (doublestar, as GitHub Actions matches them):
#   '**/x' matches x in any directory (including the root)
#   'a/**' matches everything under a/
#   'a/**/b' matches a/b, a/x/b, a/x/y/b, ...
#   '*'    matches within one path segment
#   '?'    matches one character
glob_to_regex() {
  local pat="$1" out="" i=0 n=${#1} c
  while [ "$i" -lt "$n" ]; do
    c="${pat:$i:1}"
    if [ "$c" = "*" ]; then
      if [ $((i + 1)) -lt "$n" ] && [ "${pat:$((i + 1)):1}" = "*" ]; then
        if [ $((i + 2)) -lt "$n" ] && [ "${pat:$((i + 2)):1}" = "/" ]; then
          out="${out}(.*/)?"   # '**/' = zero or more whole segments
          i=$((i + 3))
        else
          out="${out}.*"       # '**' elsewhere = anything
          i=$((i + 2))
        fi
      else
        out="${out}[^/]*"      # '*' = within one segment
        i=$((i + 1))
      fi
    elif [ "$c" = "?" ]; then
      out="${out}[^/]"
      i=$((i + 1))
    else
      case "$c" in
        '.'|'\\'|'+'|'['|']'|'('|')'|'{'|'}'|'^'|'$'|'|') out="${out}\\$c" ;;
        *) out="${out}$c" ;;
      esac
      i=$((i + 1))
    fi
  done
  printf '%s' "^${out}$"
}

# A workflow can run on a PR changing only `path` if it has a pull_request
# trigger and (no paths filter, or a paths entry matching `path`).
pr_reachable() {
  local path="$1" wf="$2" entries entry re
  if ! grep -qE '^  pull_request:' "$wf"; then
    return 1
  fi
  entries="$(awk '
    /^on:/ { in_on = 1; next }
    in_on && /^[^ \t]/ { in_on = 0 }
    in_on && /^  pull_request:/ { in_pr = 1; next }
    in_pr && /^  [^ \t]/ { in_pr = 0; in_paths = 0 }
    in_pr && !in_paths && /^    paths:/ { in_paths = 1; saw_paths = 1; next }
    in_paths && /^      - / {
      line = $0
      sub(/^      - /, "", line)
      gsub(/^'"'"'|'"'"'$/, "", line)
      print line
      next
    }
    in_paths && !/^      - / && !/^[ \t]*$/ { in_paths = 0 }
    END { if (!saw_paths) print "__NO_PATHS__" }
  ' "$wf")"
  if [ "$entries" = "__NO_PATHS__" ]; then
    return 0  # pull_request trigger, no filter: runs on every PR
  fi
  [ -z "$entries" ] && return 0
  while IFS= read -r entry; do
    [ -z "$entry" ] && continue
    re="$(glob_to_regex "$entry")"
    if [[ "$path" =~ $re ]]; then
      return 0
    fi
  done <<< "$entries"
  return 1
}

# The workflows that reference a suite by filename.
referencing_workflows() {
  local suite="$1" wf
  for wf in "$WORKFLOWS_DIR"/*.yml; do
    grep -qF -- "$suite" "$wf" 2>/dev/null && printf '%s\n' "$(basename "$wf")"
  done
}

is_wired() {
  local suite="$1" wf
  for wf in "$WORKFLOWS_DIR"/*.yml; do
    grep -qF -- "$suite" "$wf" 2>/dev/null || continue
    pr_reachable "scripts/__tests__/$suite" "$wf" && return 0
  done
  return 1
}

# Allowlisted suites (comments and blank lines ignored, like the G204
# ledger and the coverage ratchet).
ALLOWED=$(awk '
  /^[[:space:]]*($|#)/ { next }
  { print $1 }
' "$ALLOWLIST" | sort -u)

UNWIRED_NEW=""
UNWIRED_NEW_COUNT=0
UNWIRED_ALLOWED=""
UNWIRED_ALLOWED_COUNT=0
UNREACHABLE=""
UNREACHABLE_COUNT=0
STALE_ALLOWED=""
STALE_ALLOWED_COUNT=0

# For a suite some workflow references but none can reach on a suite-only
# PR, name the referencing workflows and why each cannot reach it, so the
# fix is mechanical (add the suite to that workflow's paths, or move the
# step to a workflow with a pull_request trigger).
unreachable_reason() {
  local suite="$1" refs="" ref
  refs="$(referencing_workflows "$suite")"
  [ -z "$refs" ] && { echo "no workflow references it"; return; }
  while IFS= read -r ref; do
    [ -z "$ref" ] && continue
    if ! grep -qE '^  pull_request:' "$WORKFLOWS_DIR/$ref"; then
      echo "${ref} has no pull_request trigger"
    elif pr_reachable "scripts/__tests__/$suite" "$WORKFLOWS_DIR/$ref"; then
      echo "${ref} can reach it"
    else
      echo "${ref} path-filters it out"
    fi
  done <<< "$refs"
}

while IFS= read -r suite; do
  [ -z "$suite" ] && continue
  if is_wired "$suite"; then
    # Wired: an allowlist entry for it is now stale.
    if printf '%s\n' "$ALLOWED" | grep -qxF -- "$suite"; then
      STALE_ALLOWED="${STALE_ALLOWED}${suite}"$'\n'
      STALE_ALLOWED_COUNT=$((STALE_ALLOWED_COUNT + 1))
    fi
    continue
  fi
  # Referenced but unreachable counts as unwired, with the workflows named.
  # An allowlisted suite keeps backlog semantics (warning, --strict to fail);
  # an unlisted one fails outright - its author named it in a workflow, so
  # they believed it was wired, and that false belief is the defect this
  # class exists to catch (#25292 section A wired the checker into a
  # path-filtered workflow whose paths matched only the checker's own files).
  if [ -n "$(referencing_workflows "$suite")" ]; then
    if printf '%s\n' "$ALLOWED" | grep -qxF -- "$suite"; then
      UNWIRED_ALLOWED="${UNWIRED_ALLOWED}${suite}"$'\n'
      UNWIRED_ALLOWED_COUNT=$((UNWIRED_ALLOWED_COUNT + 1))
    else
      UNREACHABLE="${UNREACHABLE}${suite} ($(unreachable_reason "$suite" | paste -sd '; ' -))"$'\n'
      UNREACHABLE_COUNT=$((UNREACHABLE_COUNT + 1))
    fi
    continue
  fi
  if printf '%s\n' "$ALLOWED" | grep -qxF -- "$suite"; then
    UNWIRED_ALLOWED="${UNWIRED_ALLOWED}${suite}"$'\n'
    UNWIRED_ALLOWED_COUNT=$((UNWIRED_ALLOWED_COUNT + 1))
  else
    UNWIRED_NEW="${UNWIRED_NEW}${suite}"$'\n'
    UNWIRED_NEW_COUNT=$((UNWIRED_NEW_COUNT + 1))
  fi
done <<< "$ALL_SUITES"

EXIT_CODE=0

# Also flag allowlist entries whose suite no longer exists - an allowlist
# that keeps deleted suites is a ratchet that never forgets.
while IFS= read -r allowed_suite; do
  [ -z "$allowed_suite" ] && continue
  if ! printf '%s\n' "$ALL_SUITES" | grep -qxF -- "$allowed_suite"; then
    STALE_ALLOWED="${STALE_ALLOWED}${allowed_suite}"$'\n'
    STALE_ALLOWED_COUNT=$((STALE_ALLOWED_COUNT + 1))
  fi
done <<< "$ALLOWED"

if [ "$UNWIRED_NEW_COUNT" -gt 0 ]; then
  echo "::error::${UNWIRED_NEW_COUNT} new scripts/__tests__ suite(s) are referenced by no workflow under .github/workflows/:"
  printf '%s' "$UNWIRED_NEW" | sed 's/^/  - /'
  echo "Wire each new suite into a workflow in the same PR (path trigger + run step, the"
  echo "go-test.yml G204-suites shape), or add it to $ALLOWLIST_DISPLAY with a reason and a"
  echo "tracking issue so it lands under the wiring backlog."
  EXIT_CODE=1
fi

if [ "$UNREACHABLE_COUNT" -gt 0 ]; then
  echo "::error::${UNREACHABLE_COUNT} scripts/__tests__ suite(s) are referenced by a workflow that cannot run on a PR changing only that suite:"
  printf '%s' "$UNREACHABLE" | sed 's/^/  - /'
  echo "A workflow with a path-filtered pull_request trigger only runs when one of its"
  echo "paths entries matches the changed files, and a workflow without a pull_request"
  echo "trigger (schedule/workflow_dispatch/workflow_run) never runs on a PR at all."
  echo "Fix: add the suite's path to that workflow's pull_request paths list, or move"
  echo "the run step to a workflow that runs on every PR (the pre-merge-gate.yml shape)."
  EXIT_CODE=1
fi

if [ "$STALE_ALLOWED_COUNT" -gt 0 ]; then
  echo "::error::${STALE_ALLOWED_COUNT} stale allowlist entr(ies) in $ALLOWLIST_DISPLAY (suite now wired or deleted):"
  printf '%s' "$STALE_ALLOWED" | sort -u | sed 's/^/  - /'
  echo "Remove them in the same PR - the ratchet only tightens."
  EXIT_CODE=1
fi

if [ "$UNWIRED_ALLOWED_COUNT" -gt 0 ]; then
  echo "::warning::${UNWIRED_ALLOWED_COUNT} allowlisted suite(s) still unwired (backlog, see the allowlist reasons):"
  printf '%s' "$UNWIRED_ALLOWED" | sed 's/^/  - /'
  if [ "$STRICT" = "1" ]; then
    echo "::error::--strict: allowlisted suites are still unwired."
    EXIT_CODE=1
  fi
fi

if [ "$EXIT_CODE" -eq 0 ]; then
  echo "Every scripts/__tests__ suite is either wired in a workflow or allowlisted ($UNWIRED_ALLOWED_COUNT in the wiring backlog)."
fi

if [ -n "${GITHUB_STEP_SUMMARY:-}" ] && [ "$((UNWIRED_NEW_COUNT + UNWIRED_ALLOWED_COUNT + UNREACHABLE_COUNT + STALE_ALLOWED_COUNT))" -gt 0 ]; then
  # render_bullets <accumulated-lines> <prefix>: one escaped bullet per
  # line. Suite filenames are PR-controlled, and a name carrying a
  # backtick or bracket breaks out of the code-span wrapper the raw sed
  # form put around each entry, planting live link syntax on the run
  # Summary page (console#25337). Counts and headings stay raw: only the
  # PR-controlled fields pass through md_escape_field.
  render_bullets() {
    local lines="$1" entry
    while IFS= read -r entry; do
      [ -z "$entry" ] && continue
      printf '%s\n' "- \`$(md_escape_field "$entry")\`"
    done <<< "$lines"
  }
  {
    echo "## Script-suite wiring"
    echo ""
    [ "$UNWIRED_NEW_COUNT" -gt 0 ] && { echo "**New unwired suite(s): ${UNWIRED_NEW_COUNT}**"; render_bullets "$UNWIRED_NEW"; echo ""; }
    [ "$UNREACHABLE_COUNT" -gt 0 ] && { echo "Referenced but unreachable on a suite-only PR: **${UNREACHABLE_COUNT}**"; render_bullets "$UNREACHABLE"; echo ""; }
    [ "$UNWIRED_ALLOWED_COUNT" -gt 0 ] && { echo "Allowlisted but still unwired: **${UNWIRED_ALLOWED_COUNT}**"; render_bullets "$UNWIRED_ALLOWED"; echo ""; }
    [ "$STALE_ALLOWED_COUNT" -gt 0 ] && { echo "Stale allowlist entr(ies): **${STALE_ALLOWED_COUNT}**"; render_bullets "$(printf '%s' "$STALE_ALLOWED" | sort -u)"; echo ""; }
  } >> "$GITHUB_STEP_SUMMARY"
fi

exit "$EXIT_CODE"
