#!/bin/bash
# scripts/check-docs-index-drift.sh
#
# Fails when a Markdown or YAML file under docs/ has no reference in
# docs/README.md (the index that claims to cover them) and no allowlist
# entry. Source-driven: the docs/ tree itself is the inventory, so a new
# doc that lands without an index row fails CI in the same PR instead of
# sitting undiscoverable until a human notices (#25311; prior instances
# #16407, #16296, #23165, #23322, #24260, #25289, #25308, #25309).
#
# What counts as "indexed": the file's path relative to docs/ (e.g.
# integrations/flux.md) appears in docs/README.md as a token. Full-path
# matching, deliberately not basename: a row for flux-status-progress.md
# must not count as coverage of integrations/flux.md, and a doc in a
# subdirectory needs its own row naming the subdirectory.
#
# Deliberate exceptions live in .github/docs-index-drift-allowlist.txt
# (same review model as check-root-files.sh's ALLOWED_ROOT_FILES): the
# docs/ci/fix-*.md postmortems and hive advisories are issue artifacts
# cited from their issues, not index material. Keep the list short.
#
#   - A doc unindexed and unlisted            → exit 1 (add a row in the
#                                                same PR, or an allowlist
#                                                entry with a reason)
#   - An allowlist entry whose file vanished  → exit 1 (stale entry)
#   - An allowlisted doc that got indexed     → exit 1 (stale entry — the
#                                                ratchet only tightens)
#
# Usage:
#   ./scripts/check-docs-index-drift.sh
#
# Requirements: bash 4+, grep, find. Runs from the repo root (or any
# subdir — paths are resolved from the script's own location).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DOCS_DIR="$REPO_ROOT/docs"
INDEX="$DOCS_DIR/README.md"
ALLOWLIST="$REPO_ROOT/.github/docs-index-drift-allowlist.txt"
ALLOWLIST_DISPLAY=".github/docs-index-drift-allowlist.txt"

[ -d "$DOCS_DIR" ] || { echo "No docs/ directory at $DOCS_DIR" >&2; exit 2; }
[ -f "$INDEX" ] || { echo "Index not found: $INDEX" >&2; exit 2; }
[ -f "$ALLOWLIST" ] || { echo "Allowlist not found: $ALLOWLIST" >&2; exit 2; }

# Every Markdown and YAML doc under docs/, as paths relative to docs/.
# docs/README.md is the index itself, not a member.
ALL_DOCS=$(
  cd "$DOCS_DIR" && find . -type f \
    \( -name '*.md' -o -name '*.yaml' -o -name '*.yml' \) \
    | sed 's|^\./||' | sort -u
)

# Allowlisted docs (comments and blank lines ignored; first field only,
# so entries can carry a reason).
ALLOWED="$(awk '/^[[:space:]]*($|#)/ { next } { print $1 }' "$ALLOWLIST" | sort -u)"

UNINDEXED=""
while IFS= read -r doc; do
  [ -z "$doc" ] && continue
  [ "$doc" = "README.md" ] && continue
  grep -qF -- "$doc" "$INDEX" && continue
  # Not indexed; allowed?
  if printf '%s\n' "$ALLOWED" | grep -qxF -- "$doc"; then
    continue
  fi
  UNINDEXED="${UNINDEXED}${doc}"$'\n'
done <<< "$ALL_DOCS"

STALE_ALLOWLIST=""
while IFS= read -r entry; do
  [ -z "$entry" ] && continue
  if [ ! -f "$DOCS_DIR/$entry" ]; then
    STALE_ALLOWLIST="${STALE_ALLOWLIST}${entry} (file deleted)"$'\n'
    continue
  fi
  if grep -qF -- "$entry" "$INDEX"; then
    STALE_ALLOWLIST="${STALE_ALLOWLIST}${entry} (now indexed)"$'\n'
  fi
done <<< "$ALLOWED"

RC=0
if [ -n "$UNINDEXED" ]; then
  RC=1
  echo "docs-index-drift: files under docs/ with no docs/README.md index row:" >&2
  # Constant format string: $UNINDEXED accumulates docs/ filenames, which a
  # PR controls, and a '%' in a filename is a printf directive in the
  # format position (console#25324). '%s' passes the accumulated lines
  # through verbatim, the same form check-script-suite-wiring.sh uses.
  printf '%s' "$UNINDEXED" | sed 's|^|  - docs/|' >&2
  cat >&2 <<EOF

  docs/README.md says it covers the Markdown and YAML documentation files
  in docs/. Add a row for each file above to docs/README.md in the same PR
  that adds the file, or — if it is deliberately not index material (issue
  artifact, advisory) — add it to $ALLOWLIST_DISPLAY with a reason.
EOF
fi

if [ -n "$STALE_ALLOWLIST" ]; then
  RC=1
  echo "docs-index-drift: stale entries in $ALLOWLIST_DISPLAY (ratchet only tightens):" >&2
  # Constant format string for the same reason as $UNINDEXED above: allowlist
  # entries are PR-controlled text (console#25324).
  printf '%s' "$STALE_ALLOWLIST" | sed 's|^|  - |' >&2
  echo "  Remove the stale entries so the allowlist keeps tracking real gaps." >&2
fi

if [ "$RC" -eq 0 ]; then
  echo "docs-index-drift: every doc under docs/ is indexed or allowlisted"
fi
exit "$RC"
