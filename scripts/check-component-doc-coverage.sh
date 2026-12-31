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
#     exists whose name equals the row's component name, its file
#     basename, or the Pascal form of its snake type id (the join:
#     TEMPLATE.md and component-criteria.md are not pages).
#   - An INVENTORY row deliberately not slated for a page lives in
#     .github/component-doc-coverage-allowlist.txt with a reason; an
#     allowlisted row that gains a page becomes a stale entry and FAILS
#     (the ratchet only tightens), as does an entry naming a row that
#     no longer exists in INVENTORY.md.
#
# Widened arm (console#26687, sixth-generation carrier of the #26662
# spec): the INVENTORY-only join above cannot see the config-driven
# card universe - CARD_CONFIGS keys in
# web/src/config/cards/cardConfigRegistry.ts with no INVENTORY row
# (79 keys), and rows that join a key only by its snake id (37 more).
# A second floor file, .github/component-doc-coverage-widened-floor.txt,
# pins the count over the UNION of INVENTORY rows and CARD_CONFIGS
# keys, joined four ways per surface: component name, file basename
# (a directory index's parent directory when the basename is `index`),
# the row's snake type id, and the Pascal form of the config key
# (argo_events_status -> ArgoEventsStatus). A surface counts as
# documented when any of its join keys names a docs/components/ page.
# The INVENTORY-only floor above keeps working unchanged during the
# transition; the widened floor ratchets the same way (fails in both
# directions). card-registry-manifest.json is a cross-check (every
# CARD_CONFIGS key must appear in its cardTypes), never a third
# denominator.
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
WIDENED_FLOOR_FILE="$REPO_ROOT/.github/component-doc-coverage-widened-floor.txt"
WIDENED_FLOOR_DISPLAY=".github/component-doc-coverage-widened-floor.txt"
CONFIG_REGISTRY="$REPO_ROOT/web/src/config/cards/cardConfigRegistry.ts"
CONFIG_REGISTRY_DISPLAY="web/src/config/cards/cardConfigRegistry.ts"
MANIFEST="$REPO_ROOT/web/src/components/cards/card-registry-manifest.json"
MANIFEST_DISPLAY="web/src/components/cards/card-registry-manifest.json"

[ -f "$INVENTORY" ] || { echo "INVENTORY.md not found at $INVENTORY" >&2; exit 2; }
[ -d "$PAGES_DIR" ] || { echo "docs/components/ not found at $PAGES_DIR" >&2; exit 2; }
[ -f "$FLOOR_FILE" ] || { echo "Floor file not found: $FLOOR_FILE" >&2; exit 2; }
[ -f "$ALLOWLIST" ] || { echo "Allowlist not found: $ALLOWLIST" >&2; exit 2; }
[ -f "$WIDENED_FLOOR_FILE" ] || { echo "Widened floor file not found: $WIDENED_FLOOR_FILE" >&2; exit 2; }
[ -f "$CONFIG_REGISTRY" ] || { echo "Card config registry not found: $CONFIG_REGISTRY" >&2; exit 2; }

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

# The same rows with a third join key: the Pascal form of the row's snake
# type id (kagenti_status -> KagentiStatus). Page names follow the card's
# Pascal name whenever it differs from the component file's name, so this
# arm is what lets those pages count here (the widened arm already joins
# on the same form).
ROWS_JOIN="$(
  awk -F'|' '
    NF >= 4 {
      name = $2; file = $3; typ = $4
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", name)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", file)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", typ)
      gsub(/`/, "", name); gsub(/`/, "", typ)
      if (name ~ /^[A-Za-z0-9_]+$/ && file ~ /^web\//) {
        n = split(file, seg, "/")
        base = seg[n]
        sub(/\.[^.]*$/, "", base)
        pascal = ""
        m = split(typ, word, "_")
        for (i = 1; i <= m; i++) pascal = pascal toupper(substr(word[i],1,1)) substr(word[i],2)
        print name "\t" base "\t" pascal
      }
    }
  ' "$INVENTORY" | sort -u
)"

# A row is documented when its component name, its file basename, or the
# Pascal form of its type id equals a page name.
DOCUMENTED=""
UNDOCUMENTED=""
while IFS=$'\t' read -r name base pascal; do
  [ -z "$name" ] && continue
  if printf '%s\n' "$PAGES" | grep -qxF -- "$name" \
     || printf '%s\n' "$PAGES" | grep -qxF -- "$base" \
     || { [ -n "$pascal" ] && printf '%s\n' "$PAGES" | grep -qxF -- "$pascal"; }; then
    DOCUMENTED="${DOCUMENTED}${name}"$'\n'
  else
    UNDOCUMENTED="${UNDOCUMENTED}${name}"$'\n'
  fi
done <<< "$ROWS_JOIN"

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

# --- Widened arm (console#26687): union of INVENTORY rows and CARD_CONFIGS keys ---

WIDENED_FLOOR="$(tr -d '[:space:]' < "$WIDENED_FLOOR_FILE")"
if ! [[ "$WIDENED_FLOOR" =~ ^[0-9]+$ ]]; then
  echo "component-doc-coverage: $WIDENED_FLOOR_DISPLAY does not contain a single integer (read: '$WIDENED_FLOOR')" >&2
  exit 2
fi

# CARD_CONFIGS keys: the `key: value` lines of the registry object.
CONFIG_KEYS="$(
  awk '
    /^export const CARD_CONFIGS/ { inreg = 1; next }
    inreg && /^}/ { inreg = 0 }
    inreg && /^  [a-z_0-9]+:/ {
      key = $1
      sub(/:$/, "", key)
      print key
    }
  ' "$CONFIG_REGISTRY" | sort -u
)"
# Row surfaces with the four-way join keys: name, basename (parent dir
# when the basename is `index` - the flat `cards/<id>/index.tsx` shape
# shares the literal basename `index` across every such row), snake type
# id, and the Pascal form of the type id. Emitted as
# "surface-id<TAB>joinkey" pairs: the surface id is the component name
# (stable per row), the join keys feed the page match.
ROW_SURFACE_KEYS="$(
  awk -F'|' '
    NF >= 3 {
      name = $2; file = $3; typ = $4
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", name)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", file)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", typ)
      gsub(/`/, "", name); gsub(/`/, "", typ)
      if (name ~ /^[A-Za-z0-9_]+$/ && file ~ /^web\//) {
        n = split(file, seg, "/")
        base = seg[n]
        sub(/\.[^.]*$/, "", base)
        if (base == "index") base = seg[n-1]
        pascal = ""
        m = split(typ, word, "_")
        for (i = 1; i <= m; i++) pascal = pascal toupper(substr(word[i],1,1)) substr(word[i],2)
        print name "\t" name
        print name "\t" base
        print name "\t" typ
        print name "\t" pascal
      }
    }
  ' "$INVENTORY" | sort -u
)"

# A key joins a row surface when the key itself or its Pascal form is
# one of that surface's join keys. Keys matching no surface become
# their own surface (id = the key).
WIDENED_SURFACES="$(
  {
    printf '%s\n' "$ROW_SURFACE_KEYS"
    while IFS= read -r key; do
      [ -z "$key" ] && continue
      pascal=""
      rest="$key"
      while [ -n "$rest" ]; do
        word="${rest%%_*}"
        if [ "$word" = "$rest" ]; then rest=""; else rest="${rest#*_}"; fi
        pascal="${pascal}$(printf '%s' "$word" | cut -c1 | tr '[:lower:]' '[:upper:]')$(printf '%s' "$word" | cut -c2-)"
      done
      surface="$(printf '%s\n' "$ROW_SURFACE_KEYS" | awk -F'\t' -v k="$key" -v p="$pascal" '$2 == k || $2 == p { print $1; exit }')"
      if [ -n "$surface" ]; then
        printf '%s\t%s\n' "$surface" "$key"
        printf '%s\t%s\n' "$surface" "$pascal"
      else
        printf '%s\t%s\n' "$key" "$key"
        printf '%s\t%s\n' "$key" "$pascal"
      fi
    done <<< "$CONFIG_KEYS"
  } | sort -u
)"

WIDENED_TOTAL="$(printf '%s\n' "$WIDENED_SURFACES" | awk -F'\t' '{ print $1 }' | sort -u | grep -c . || true)"

WIDENED_DOCUMENTED="$(
  while IFS=$'\t' read -r surface joinkey; do
    [ -z "$surface" ] && continue
    if printf '%s\n' "$PAGES" | grep -qxF -- "$joinkey"; then
      printf '%s\n' "$surface"
    fi
  done <<< "$WIDENED_SURFACES" | sort -u
)"
WIDENED_DOCUMENTED_COUNT="$(printf '%s' "$WIDENED_DOCUMENTED" | grep -c . || true)"

# Manifest cross-check (not a denominator): every CARD_CONFIGS key must
# appear in card-registry-manifest.json cardTypes, so a registry edit
# that forgets the manifest fails here instead of silently shrinking
# the widened universe.
if [ -f "$MANIFEST" ]; then
  MANIFEST_KEYS="$(python3 -c "
import json, sys
try:
    manifest = json.load(open('$MANIFEST'))
    types = manifest.get('cardTypes', [])
    if isinstance(types, dict):
        for key in types: print(key)
    else:
        for key in types: print(key)
except Exception as exc:
    sys.exit(1)
" 2>/dev/null || true)"
  if [ -n "$MANIFEST_KEYS" ]; then
    MISSING_FROM_MANIFEST="$(comm -23 <(printf '%s\n' "$CONFIG_KEYS") <(printf '%s\n' "$MANIFEST_KEYS" | sort -u))"
    if [ -n "$MISSING_FROM_MANIFEST" ]; then
      RC=1
      echo "component-doc-coverage: CARD_CONFIGS keys missing from $MANIFEST_DISPLAY (cross-check):" >&2
      printf '%s\n' "$MISSING_FROM_MANIFEST" | sed 's|^|  - |' >&2
      echo "  The manifest is a cross-check, not a denominator; add the missing types or fix the registry." >&2
    fi
  fi
fi

if [ "$WIDENED_DOCUMENTED_COUNT" -lt "$WIDENED_FLOOR" ]; then
  RC=1
  cat >&2 <<EOF
component-doc-coverage: documented card surfaces fell below the widened floor.

  measured: $WIDENED_DOCUMENTED_COUNT of $WIDENED_TOTAL card surfaces (INVENTORY rows
  union CARD_CONFIGS keys, joined by name, basename, snake id or Pascal
  form) have a docs/components/ page
  floor:    $WIDENED_FLOOR ($WIDENED_FLOOR_DISPLAY)

  A docs/components/ page was deleted, renamed away from every join key
  of its surface, or a surface's join keys moved (INVENTORY row renamed,
  CARD_CONFIGS key renamed), without the widened floor being re-measured
  and lowered - and the floor only rises by deliberate decision.
  Restore the page, or re-measure and record the new floor in
  $WIDENED_FLOOR_DISPLAY in the same PR.
EOF
fi

if [ "$WIDENED_DOCUMENTED_COUNT" -gt "$WIDENED_FLOOR" ]; then
  RC=1
  cat >&2 <<EOF
component-doc-coverage: widened coverage rose above the floor - raise the widened floor in the same PR.

  measured: $WIDENED_DOCUMENTED_COUNT of $WIDENED_TOTAL card surfaces have a
  docs/components/ page
  floor:    $WIDENED_FLOOR ($WIDENED_FLOOR_DISPLAY)

  Pages were added, or surfaces merged (a CARD_CONFIGS key gained an
  INVENTORY row), without the widened floor moving. Update
  $WIDENED_FLOOR_DISPLAY to $WIDENED_DOCUMENTED_COUNT and the ROADMAP
  "Component reference coverage" line's widened numbers in this PR; the
  floor only rises.
EOF
fi

if [ "$RC" -eq 0 ]; then
  echo "component-doc-coverage: $DOCUMENTED_COUNT of $TOTAL_ROWS INVENTORY card components documented (floor $FLOOR)"
  echo "component-doc-coverage: widened join $WIDENED_DOCUMENTED_COUNT of $WIDENED_TOTAL card surfaces documented (widened floor $WIDENED_FLOOR)"
fi
exit "$RC"
