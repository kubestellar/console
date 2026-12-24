#!/bin/bash
# scripts/check-dual-location-tests.sh
#
# Fails when a component or hook source file has its test suite in BOTH
# locations the test-coverage gate accepts: a co-located
# <dir>/<Base>.test.ts(x) file AND a <dir>/__tests__/<Base>.test.ts(x)
# sibling (any .test. suffix spelling, matching check-test-coverage.sh's
# has_test lookup). Issue #26430's finding: both spellings are collected
# by vitest's default include, so a component holding both accumulates
# two diverging suites - 178 components reached that state, 150 of them
# with a stale twin re-asserting yesterday's contract through drifted
# mocks, ~28,000 redundant lines executed in every vitest run.
#
# This guard is the anti-regrowth half of the #26430 migration: the tree
# carries a large pre-existing backlog (see the #26430 child issues), so
# the check FAILS ONLY ON NEW PAIRS introduced by the diff being checked,
# exactly like the wiring ratchet's "fail only on increases" shape. A
# pre-existing pair is never reported. Deleting either side of a pair in
# the same PR removes it.
#
# Usage:
#   ./scripts/check-dual-location-tests.sh [BASE_REF]
#
#   BASE_REF (default origin/main): the ref the working tree is compared
#   against; a pair counts as new only when BOTH sides exist at HEAD and
#   at least one side was added by this diff (a pair whose both sides
#   predate BASE_REF is backlog, not a regression).
#
# Exit code: 0 no new pairs (or only pre-existing ones); 1 new pairs.
#
# Requirements: bash 4+, git, find. Runs from the repo root (or any
# directory inside the work tree).

set -euo pipefail

BASE_REF="${1:-origin/main}"
REPO_ROOT="$(git rev-parse --show-toplevel)"
cd "$REPO_ROOT"

# ── The two trees the test-coverage gate watches ──────────────────────────────

SCAN_DIRS=("web/src/hooks" "web/src/components")

# ── Helper: list test basenames (any .test. suffix) for <dir> in both layouts ─

flat_tests() { # co-located: <dir>/<name>.test.*
  local dir="$1"
  find "$dir" -maxdepth 1 -name '*.test.*' -type f 2>/dev/null \
    | while IFS= read -r f; do basename "$f"; done
}

nested_tests() { # sibling suite: <dir>/__tests__/<name>.test.*
  local dir="$1"
  find "$dir/__tests__" -maxdepth 1 -name '*.test.*' -type f 2>/dev/null \
    | while IFS= read -r f; do basename "$f"; done
}

# ── Helper: the source-stem of a test basename ────────────────────────────────
# 'Foo.test.tsx' -> 'Foo'; 'Foo.pure.test.ts' -> 'Foo' (any suffix before
# .test. stays part of the stem so Foo.pure.test.ts does not pair with
# Foo.test.tsx - only the exact same stem is a dual-location pair).

test_stem() {
  local name="$1"
  echo "${name%%.test.*}"
}

# ── Collect the files this diff adds/renames ─────────────────────────────────
# Three forms, mirrors check-test-coverage.sh's committed-diff lookup and adds
# the staged/worktree form so the guard also fires before the first commit:
# a contributor who stages the second spelling should learn at the gate, not
# after committing.

mapfile -t CHANGED < <({ \
  git diff --name-only --diff-filter=AR "${BASE_REF}...HEAD" 2>/dev/null \
  || git diff --name-only --diff-filter=AR "${BASE_REF}..HEAD" 2>/dev/null \
  || true; \
  git diff --name-only --diff-filter=AR --cached 2>/dev/null || true; \
  git diff --name-only --diff-filter=AR 2>/dev/null || true; \
} | sort -u)

# ── Scan each watched tree for new pairs ──────────────────────────────────────

NEW_PAIRS=()

for scan_dir in "${SCAN_DIRS[@]}"; do
  [ -d "$scan_dir" ] || continue

  # Index existing test basenames by directory (both layouts), once.
  declare -A FLAT_STEMS=()
  declare -A NESTED_STEMS=()
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    d="$(dirname "$f")"
    b="$(basename "$f")"
    if [[ "$f" == *"__tests__/"* ]]; then
      NESTED_STEMS["${d%/__tests__}|$(test_stem "$b")"]=1
    else
      FLAT_STEMS["${d}|$(test_stem "$b")"]=1
    fi
  done < <(find "$scan_dir" -type f -name '*.test.*' 2>/dev/null)

  # A new pair: a dir|stem present in both indexes where at least one side
  # is a file added by this diff.
  for key in "${!FLAT_STEMS[@]}"; do
    [ -n "${NESTED_STEMS[$key]:-}" ] || continue
    dir="${key%%|*}"; stem="${key#*|}"
    added=0
    for f in "${CHANGED[@]:-}"; do
      [ -z "$f" ] && continue
      if [[ "$f" == "$dir/${stem}.test."* ]] || [[ "$f" == "$dir/__tests__/${stem}.test."* ]]; then
        added=1
        break
      fi
    done
    if [ "$added" -eq 1 ]; then
      NEW_PAIRS+=("$dir :: $stem")
    fi
  done
  unset FLAT_STEMS NESTED_STEMS
done

# ── Report ────────────────────────────────────────────────────────────────────

if [ "${#NEW_PAIRS[@]}" -gt 0 ]; then
  echo "dual-location test suites: FAIL"
  echo ""
  echo "  The components below gained a test file in their OTHER test location"
  echo "  this diff, so they now carry their suite in BOTH a co-located"
  echo "  '<Base>.test.tsx' file and a '__tests__/<Base>.test.tsx' sibling:"
  echo ""
  for p in "${NEW_PAIRS[@]}"; do
    echo "    $p"
  done
  echo ""
  echo "  Both spellings run in vitest, so the component would hold two"
  echo "  diverging suites (console#26430). Keep one location: either delete"
  echo "  the co-located file or the __tests__/ twin, and put any describe"
  echo "  block unique to the deleted copy into the survivor first."
  echo ""
  exit 1
fi

echo "dual-location test suites: OK"
exit 0
