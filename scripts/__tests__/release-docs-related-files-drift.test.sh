#!/bin/bash
# scripts/__tests__/release-docs-related-files-drift.test.sh
#
# Drift tests pinning docs/RELEASING.md's "Related Files" section to
# the chart path the release pipeline actually packages.
#
# Why: since the repo's second commit (697f59f56, 2026-01-24), the
# section's last bullet has cited `charts/kubestellar-console/` - Helm
# chart source. That directory has never existed: the chart has lived
# at deploy/helm/kubestellar-console/ since the initial commit
# (63331c423), and every workflow that packages it
# (helm-release.yml's "Update Chart.yaml version" / "Package Helm
# chart" steps, release.yml's helm_release job) names
# deploy/helm/kubestellar-console. A reader following the release
# doc's own map of "where the chart source is" lands on a nonexistent
# directory, 11 months and counting.
#
# No gate covered the class: doc-cited-paths-drift.test.mjs walks
# link targets and repo-rooted code-span paths that END IN A TRACKED
# FILE EXTENSION, so a directory-shaped span with a trailing slash and
# no extension (`charts/kubestellar-console/`) is invisible to both
# arms by construction - verified live: the suite passes 8/8 on a
# tree whose RELEASING.md carries the dead cite. check-docs-index-
# drift.sh checks index membership, and check-release-changelog.sh
# gates the changelog, not the doc's file map. The suite here closes
# that hole for the release doc's own section: every Related Files
# bullet must name a path that exists in the tree, and the chart
# bullet must name the path the workflows package (the same
# source-driven shape release-docs-image-name-drift.test.sh uses for
# the image repository).
#
# These tests verify:
#   1. The chart bullet names deploy/helm/kubestellar-console (the
#      path both release workflows package).
#   2. INVERSION: the workflows still package that path; if a
#      workflow ever moves the chart, the doc's bullet must move in
#      the same change.
#   3. Every Related Files bullet names a path that exists in the
#      tree (the section-level dead-cite arm the extension-keyed
#      walks cannot see: directory bullets carry no extension).
#   4. The doc names the chart source path nowhere as the dead
#      charts/ form (the correction stays corrected).
#   5. Red-first arm: a simulated dead cite in the section's bullet
#      list fails the existence walk.
#
# Usage:
#   bash scripts/__tests__/release-docs-related-files-drift.test.sh
#
# Requirements: bash 4+, grep, awk. No network, no test framework -
# same minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as release-docs-image-name-drift.test.sh)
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
RELEASING_DOC="${REPO_ROOT}/docs/RELEASING.md"
RELEASE_WORKFLOW="${REPO_ROOT}/.github/workflows/release.yml"
HELM_RELEASE_WORKFLOW="${REPO_ROOT}/.github/workflows/helm-release.yml"

for f in "$RELEASING_DOC" "$RELEASE_WORKFLOW" "$HELM_RELEASE_WORKFLOW"; do
  if [ ! -f "$f" ]; then
    echo "release-docs-related-files-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# The Related Files section of RELEASING.md: from its heading to the
# next same-level heading (or end of file).
RELATED_SECTION="$(awk '/^## Related Files$/{flag=1; next} /^## /{flag=0} flag' "$RELEASING_DOC")"

if [ -z "$RELATED_SECTION" ]; then
  echo "release-docs-related-files-drift: docs/RELEASING.md has no '## Related Files' section" >&2
  exit 1
fi

CHART_BULLET="$(printf '%s\n' "$RELATED_SECTION" | grep -E 'Helm chart source' | head -1)"

# ============================================================================
# Tests
# ============================================================================

# --- 1. The chart bullet names the packaged path ----------------------------------

if printf '%s\n' "$CHART_BULLET" | grep -qF 'deploy/helm/kubestellar-console'; then
  pass "the chart bullet names deploy/helm/kubestellar-console, the path the release pipeline packages"
else
  fail "the chart bullet names deploy/helm/kubestellar-console, the path the release pipeline packages" \
    "docs/RELEASING.md's Related Files bullet for the Helm chart source does not name deploy/helm/kubestellar-console - the directory both release workflows package (helm package deploy/helm/kubestellar-console, the sed targets in helm-release.yml's Update Chart.yaml step) - so the release doc's own file map sends a reader to a path that does not exist in the tree"
fi

# --- 2. INVERSION: the workflows still package that path --------------------------

# If a workflow ever moves the chart, the doc's bullet must move in
# the same change. Both workflows that touch the chart's version or
# package it name the path; assert at least one still does.
WORKFLOW_NAMED=0
for wf in "$RELEASE_WORKFLOW" "$HELM_RELEASE_WORKFLOW"; do
  if grep -q 'deploy/helm/kubestellar-console' "$wf"; then
    WORKFLOW_NAMED=1
  fi
done

if [ "$WORKFLOW_NAMED" -eq 1 ]; then
  pass "a release workflow still packages deploy/helm/kubestellar-console (the doc's bullet holds)"
else
  fail "a release workflow still packages deploy/helm/kubestellar-console" \
    "neither .github/workflows/release.yml nor .github/workflows/helm-release.yml references deploy/helm/kubestellar-console anymore - if the chart moved, the Related Files bullet in docs/RELEASING.md must move in the same change, or it cites the pre-move path"
fi

# --- 3. Every Related Files bullet names an existing path -------------------------

# The section-level existence arm the extension-keyed doc walks
# cannot see: a bullet's leading backtick span is the path the bullet
# names (the section's shape is "- `path` - description"), a directory
# or file, with or without a trailing slash and extension. Spans past
# the first in a bullet line are description prose (commands, the
# historical form the correction names), not navigation instructions,
# so the walk reads the leading span of each bullet only - the same
# narrowing doc-cited-paths-drift.test.mjs documents for its span
# population.
bullet_paths() {
  grep -E '^- `[^`]+`' | sed -E 's/^- `([^`]+)`.*/\1/' | sed 's:/$::' | sort -u
}

SECTION_SPANS="$(printf '%s\n' "$RELATED_SECTION" | bullet_paths)"

if [ -z "$SECTION_SPANS" ]; then
  fail "every Related Files bullet names an existing path" \
    "docs/RELEASING.md's Related Files section carries no leading backtick path spans; the section was restructured and this suite's extraction needs to move with it"
else
  DEAD_SPANS=""
  while IFS= read -r span; do
    [ -z "$span" ] && continue
    if [ ! -e "${REPO_ROOT}/${span}" ]; then
      DEAD_SPANS="${DEAD_SPANS} ${span}"
    fi
  done <<< "$SECTION_SPANS"

  if [ -z "$DEAD_SPANS" ]; then
    pass "every Related Files bullet names an existing path"
  else
    fail "every Related Files bullet names an existing path" \
      "docs/RELEASING.md's Related Files section cites paths that do not exist in the tree:${DEAD_SPANS} - a reader following the release doc's own file map cannot open what it names (the extension-keyed doc-cited-paths walks cannot see directory-shaped spans: they end in a slash and carry no tracked file extension)"
  fi
fi

# --- 4. The dead charts/ cite is gone from the bullets ----------------------------

# The correction stays corrected: no bullet's LEADING span may name
# the pre-correction directory. Prose inside a bullet may name the
# historical form the way the Docker Images correction names its old
# repository (history, not instruction), so the arm reads leading
# spans only.
if printf '%s\n' "$RELATED_SECTION" | bullet_paths | grep -qF 'charts/kubestellar-console'; then
  fail "the dead charts/kubestellar-console cite is gone from the section's bullets" \
    "docs/RELEASING.md's Related Files section leads a bullet with charts/kubestellar-console - a directory that has never existed in this repository (the chart has lived at deploy/helm/kubestellar-console/ since the initial commit); the release doc's file map must name the real path"
else
  pass "the dead charts/kubestellar-console cite is gone from the section's bullets"
fi

# --- 5. Red-first: the existence walk sees a dead cite -----------------------------

# Simulated-corruption arm: the extraction + existence walk must
# actually fail when a bullet names a path that is not in the tree.
SIM_SECTION="- \`charts/kubestellar-console/\` - Helm chart source
- \`.github/workflows/release.yml\` - Main release workflow"

SIM_SPANS="$(printf '%s\n' "$SIM_SECTION" | bullet_paths)"
SIM_DEAD=0
while IFS= read -r span; do
  [ -z "$span" ] && continue
  if [ ! -e "${REPO_ROOT}/${span}" ]; then
    SIM_DEAD=1
  fi
done <<< "$SIM_SPANS"

if [ "$SIM_DEAD" -eq 1 ]; then
  pass "red-first: a simulated dead Related Files cite fails the existence walk"
else
  fail "red-first: a simulated dead Related Files cite fails the existence walk" \
    "the extraction + existence walk did not flag a simulated bullet citing charts/kubestellar-console/, a path that does not exist - the arm is not testing what it claims"
fi

summary
