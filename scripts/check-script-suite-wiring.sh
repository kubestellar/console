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
# .github/workflows/*.yml file. Naming the suite is how every wired suite
# is invoked today (go-test.yml names the G204/ratchet suites,
# main-broken.yml the build-sheriff suite, pre-merge-gate.yml the
# adoption-metrics suite). A workflow that runs the SCRIPT a suite tests
# (scripts/lint-dashboards.sh) without running the SUITE
# (scripts/__tests__/lint-dashboards.test.sh) does not count - the suite
# guards the script's own logic, and the script running in CI says
# nothing about whether its tests do.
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
#
# Usage:
#   ./scripts/check-script-suite-wiring.sh [--strict]
#
# --strict (or STRICT=1) also fails on allowlisted-but-unwired suites, so
# the check can be tightened once the backlog is wired.
#
# Requirements: bash 4+, grep, find. Runs from the repo root (or any
# subdir - paths are resolved from the script's own location).

set -euo pipefail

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

# A suite is wired iff its own filename is quoted somewhere in a workflow.
# The find -printf above gives bare names; workflows reference suites by
# path, so match the bare name against every workflow file's text.
is_wired() {
  local suite="$1"
  grep -qF -- "$suite" "$WORKFLOWS_DIR"/*.yml 2>/dev/null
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
STALE_ALLOWED=""
STALE_ALLOWED_COUNT=0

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

if [ -n "${GITHUB_STEP_SUMMARY:-}" ] && [ "$((UNWIRED_NEW_COUNT + UNWIRED_ALLOWED_COUNT + STALE_ALLOWED_COUNT))" -gt 0 ]; then
  {
    echo "## Script-suite wiring"
    echo ""
    [ "$UNWIRED_NEW_COUNT" -gt 0 ] && { echo "**New unwired suite(s): ${UNWIRED_NEW_COUNT}**"; printf '%s' "$UNWIRED_NEW" | sed 's/^/- `/; s/$/`/'; echo ""; }
    [ "$UNWIRED_ALLOWED_COUNT" -gt 0 ] && { echo "Allowlisted but still unwired: **${UNWIRED_ALLOWED_COUNT}**"; printf '%s' "$UNWIRED_ALLOWED" | sed 's/^/- `/; s/$/`/'; echo ""; }
    [ "$STALE_ALLOWED_COUNT" -gt 0 ] && { echo "Stale allowlist entr(ies): **${STALE_ALLOWED_COUNT}**"; printf '%s' "$STALE_ALLOWED" | sort -u | sed 's/^/- `/; s/$/`/'; echo ""; }
  } >> "$GITHUB_STEP_SUMMARY"
fi

exit "$EXIT_CODE"
