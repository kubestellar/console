#!/bin/bash
# scripts/check-component-doc-coverage.sh
#
# Floor-file ratchet for the docs/components/ reference program against
# INVENTORY.md (console#26568, third-generation carrier; the criterion
# itself is #26447). The ROADMAP's "Component reference coverage" line
# pins a measured number ("N of 185"), but nothing recomputed it: the
# number moved 43 -> 46 -> 47 -> 51 across four hand re-measures in five
# days (Dec 24-27, 2026), each stale within the hour it was recorded,
# because the outreach lane merges pages daily. Existing drift gates
# measure the other directions - doc-to-index (#25311), Summary counts
# (#25685) - and none pins component-to-doc coverage.
#
# What the check enforces:
#   - The count of INVENTORY.md card components with a matching
#     docs/components/ page must be >= the floor recorded in
#     .github/component-doc-coverage-floor.txt.
#   - The floor only rises: a PR that raises the floor above the
#     measured count fails until the floor matches a real re-measure.
#   - An INVENTORY row is "documented" when a docs/components/ page
#     exists whose name equals the row's component name or file
#     basename (the ROADMAP-stated join: TEMPLATE.md and
#     component-criteria.md are not pages).
#   - An INVENTORY row deliberately not slated for a page lives in
#     .github/component-doc-coverage-allowlist.txt with a reason; an
#     allowlisted row that gains a page becomes a stale entry and FAILS
#     (the ratchet only tightens), as does an entry naming a row that
#     no longer exists in INVENTORY.md.
#
# Usage:
#   ./scripts/check-component-doc-coverage.sh
#
# Requirements: bash 4+, grep, awk. Runs from the repo root (or any
# subdir - paths are resolved from the script's own location).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INVENTORY="$REPO_ROOT/INVENTORY.md"
PAGES_DIR="$REPO_ROOT/docs/components"
FLOOR_FILE="$REPO_ROOT/.github/component-doc-coverage-floor.txt"
FLOOR_DISPLAY=".github/component-doc-coverage-floor.txt"
ALLOWLIST="$REPO_ROOT/.github/component-doc-coverage-allowlist.txt"
ALLOWLIST_DISPLAY=".github/component-doc-coverage-allowlist.txt"

[ -f "$INVENTORY" ] || { echo "INVENTORY.md not found at $INVENTORY" >&2; exit 2; }
[ -d "$PAGES_DIR" ] || { echo "docs/components/ not found at $PAGES_DIR" >&2; exit 2; }
[ -f "$FLOOR_FILE" ] || { echo "Floor file not found: $FLOOR_FILE" >&2; exit 2; }
[ -f "$ALLOWLIST" ] || { echo "Allowlist not found: $ALLOWLIST" >&2; exit 2; }

FLOOR="$(tr -d '[:space:]' < "$FLOOR_FILE")"
if ! [[ "$FLOOR" =~ ^[0-9]+$ ]]; then
  echo "component-doc-coverage: $FLOOR_DISPLAY does not contain a single integer (read: '$FLOOR')" >&2
  exit 2
fi

# Page names: docs/components/*.md minus the template and the criteria
# page (the ROADMAP line's stated exclusions).
PAGES="$(
  cd "$PAGES_DIR" && find . -maxdepth 1 -type f -name '*.md' \
    | sed 's|^\./||; s|\.md$||' \
    | grep -vxF -e 'TEMPLATE' -e 'component-criteria' \
    | sort -u
)"

# INVENTORY card rows: first cell (component name) and the basename of
# the second cell (source file). Only rows whose File cell names a path
# under web/ are card rows; the header and separator lines have no such
# cell.
ROWS="$(
  awk -F'|' '
    NF >= 3 {
      name = $2; file = $3
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", name)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", file)
      gsub(/`/, "", name)
      if (name ~ /^[A-Za-z0-9_]+$/ && file ~ /^web\//) {
        n = split(file, seg, "/")
        base = seg[n]
        sub(/\.[^.]*$/, "", base)
        print name "\t" base
      }
    }
  ' "$INVENTORY" | sort -u
)"

TOTAL_ROWS="$(printf '%s\n' "$ROWS" | grep -c . || true)"

# A row is documented when either its component name or its file
# basename equals a page name.
DOCUMENTED=""
UNDOCUMENTED=""
while IFS=$'\t' read -r name base; do
  [ -z "$name" ] && continue
  if printf '%s\n' "$PAGES" | grep -qxF -- "$name" \
     || printf '%s\n' "$PAGES" | grep -qxF -- "$base"; then
    DOCUMENTED="${DOCUMENTED}${name}"$'\n'
  else
    UNDOCUMENTED="${UNDOCUMENTED}${name}"$'\n'
  fi
done <<< "$ROWS"

DOCUMENTED_COUNT="$(printf '%s' "$DOCUMENTED" | grep -c . || true)"

# Allowlisted rows (comments and blank lines ignored; first field only,
# so entries can carry a reason).
ALLOWED="$(awk '/^[[:space:]]*($|#)/ { next } { print $1 }' "$ALLOWLIST" | sort -u)"

# Stale allowlist entries: a row that no longer exists in INVENTORY.md,
# or a row that gained a page (the ratchet only tightens).
STALE_ALLOWLIST=""
while IFS= read -r entry; do
  [ -z "$entry" ] && continue
  if ! printf '%s\n' "$ROWS" | grep -q -- "$entry"; then
    STALE_ALLOWLIST="${STALE_ALLOWLIST}${entry} (no such INVENTORY row)"$'\n'
    continue
  fi
  if printf '%s' "$DOCUMENTED" | grep -qxF -- "$entry"; then
    STALE_ALLOWLIST="${STALE_ALLOWLIST}${entry} (now documented)"$'\n'
  fi
done <<< "$ALLOWED"

RC=0

if [ "$DOCUMENTED_COUNT" -lt "$FLOOR" ]; then
  RC=1
  cat >&2 <<EOF
component-doc-coverage: documented INVENTORY card components fell below the floor.

  measured: $DOCUMENTED_COUNT of $TOTAL_ROWS INVENTORY card components have a
  docs/components/ page (by component name or file basename)
  floor:    $FLOOR ($FLOOR_DISPLAY)

  A docs/components/ page was deleted, renamed away from the INVENTORY
  row's component name or file basename, or an INVENTORY row was renamed,
  without the floor being re-measured and lowered - and the floor only
  rises by deliberate decision. Restore the page, or re-measure and
  record the new floor in $FLOOR_DISPLAY in the same PR with the
  measurement commit named in the ROADMAP line.
EOF
fi

if [ "$DOCUMENTED_COUNT" -gt "$FLOOR" ]; then
  RC=1
  cat >&2 <<EOF
component-doc-coverage: coverage rose above the floor - raise the floor in the same PR.

  measured: $DOCUMENTED_COUNT of $TOTAL_ROWS INVENTORY card components have a
  docs/components/ page
  floor:    $FLOOR ($FLOOR_DISPLAY)

  Pages were added without the floor moving (the exact drift this gate
  exists to end: the recorded number went stale within the hour of every
  hand re-measure, #26568). Update $FLOOR_DISPLAY to $DOCUMENTED_COUNT
  and the ROADMAP "Component reference coverage" line's measured number
  in this PR; the floor only rises.
EOF
fi

if [ -n "$STALE_ALLOWLIST" ]; then
  RC=1
  echo "component-doc-coverage: stale entries in $ALLOWLIST_DISPLAY (ratchet only tightens):" >&2
  # Constant format string: entries are PR-controlled text (console#25324).
  printf '%s' "$STALE_ALLOWLIST" | sed 's|^|  - |' >&2
  echo "  Remove the stale entries so the allowlist keeps tracking real deferrals." >&2
fi

if [ "$RC" -eq 0 ]; then
  echo "component-doc-coverage: $DOCUMENTED_COUNT of $TOTAL_ROWS INVENTORY card components documented (floor $FLOOR)"
fi
exit "$RC"
