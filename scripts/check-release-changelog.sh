#!/bin/bash
# scripts/check-release-changelog.sh
#
# Release-time pre-flight for the changelog discipline (console#25389):
# fails when a release is about to be cut from a state where the
# curated changelog does not reflect the code being tagged.
#
# The failure modes this guards (both observed at v0.4.1, recorded in
# #25299 and the [v0.4.1] section of CHANGELOG.md itself):
#
#   1. UNCONSUMED FRAGMENTS - changelog.d/ carries fragment files at
#      tag time. The house style asks every PR to ship one fragment;
#      scripts/assemble-changelog.mjs folds them into CHANGELOG.md's
#      [Unreleased] section. A tag cut with fragments still on disk
#      releases work the changelog does not record.
#   2. MISSING VERSION SECTION - CHANGELOG.md has no "## [vX.Y.Z]"
#      heading for the tag being cut. The [Unreleased] promotion
#      (RELEASING.md, "Changelog") was not performed, so the release
#      ships with GitHub's auto-generated commit-subject notes instead
#      of the curated record - the exact gap that produced v0.4.1's
#      one-commit release notes for a 34-commit range.
#   3. STALE VERSION SECTION (S2, console#26866) - the tag's section
#      exists but predates the tag range it will be published against.
#      Both classes above check existence, not currency; a lost weekly
#      window whose promotion PR already merged (the Dec-27 #26602
#      shape: the promotion exists, the section exists, the tag does
#      not, and the next weekly re-uses the same version number against
#      a moved tree) recreates a section that passes both checks while
#      the [Unreleased] section below it still holds bullets the tag's
#      section does not carry - the release under-reports everything
#      merged since the promotion. The minimal currency test: when the
#      tag's section exists, the [Unreleased] section directly below
#      the promoted headings must be empty of bullets (a non-empty
#      [Unreleased] at tag time means work is in the tree that the
#      tag's section does not carry).
#
# Usage (the release runner runs this between the fold and the tag, or
# the release workflow runs it before GoReleaser; the workflow step
# spec is in #25389):
#
#   TAG=v0.4.2 bash scripts/check-release-changelog.sh
#
# Exit codes: 0 release-ready, 1 changelog drift of any class,
# 2 usage error (TAG missing or malformed).
#
# Requirements: bash 4+, grep. Offline and deterministic: no git
# network calls, no npm. Paths resolve from the script's own location.

set -uo pipefail

# ============================================================================
# Locate the repo root and the two artifacts under check
# ============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CHANGELOG="${REPO_ROOT}/CHANGELOG.md"
FRAGMENT_DIR="${REPO_ROOT}/changelog.d"

# ============================================================================
# Arguments
# ============================================================================

TAG="${TAG:-${1:-}}"

if [ -z "$TAG" ]; then
  echo "check-release-changelog: TAG is required (env or \$1), e.g. TAG=v0.4.2 bash scripts/check-release-changelog.sh" >&2
  exit 2
fi

# A tag looks like vX.Y.Z optionally followed by a channel suffix
# (-nightly.YYYYMMDD, -weekly.YYYYMMDD, or a plain suffix like -rc.1).
if ! echo "$TAG" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9.]+)?$'; then
  echo "check-release-changelog: TAG '${TAG}' does not look like a version tag (expected vX.Y.Z[...])" >&2
  exit 2
fi

if [ ! -f "$CHANGELOG" ]; then
  echo "check-release-changelog: CHANGELOG.md not found at ${CHANGELOG}" >&2
  exit 2
fi
# A missing changelog.d/ reads as zero fragments, the same verdict the
# assembler's listFragments() gives ENOENT: a fold that consumes the
# last fragment deletes the directory (git tracks no empty directory),
# and that fully-folded state is release-ready on this axis, not a
# usage error. CHANGELOG.md stays a hard requirement.
if [ ! -d "$FRAGMENT_DIR" ]; then
  FRAGMENT_COUNT=0
else
  FRAGMENT_COUNT="$(find "$FRAGMENT_DIR" -maxdepth 1 -name '*.md' ! -name 'README.md' | wc -l | tr -d ' ')"
fi

# ============================================================================
# Class S: the tag's section exists in CHANGELOG.md
# ============================================================================

# The version heading is "## [vX.Y.Z]" with the channel suffix kept
# verbatim as the section bracket (the existing sections use
# [v0.4.0], [v0.4.1]; a nightly would use [v0.4.2-nightly.20261207]).
SECTION="## [${TAG}]"
if grep -Fq "$SECTION" "$CHANGELOG"; then
  SECTION_PRESENT=1
else
  SECTION_PRESENT=0
fi

# ============================================================================
# Verdict
# ============================================================================

ERRORS=0

if [ "$FRAGMENT_COUNT" -gt 0 ]; then
  echo "check-release-changelog: ${FRAGMENT_COUNT} unconsumed fragment(s) in changelog.d/ - run 'node scripts/assemble-changelog.mjs' and commit the fold before tagging ${TAG}" >&2
  find "$FRAGMENT_DIR" -maxdepth 1 -name '*.md' ! -name 'README.md' | sort | sed 's/^/  /' >&2
  ERRORS=$((ERRORS + 1))
fi

if [ "$SECTION_PRESENT" -eq 0 ]; then
  echo "check-release-changelog: CHANGELOG.md has no '${SECTION}' section - promote [Unreleased] to the version heading before tagging ${TAG} (see docs/RELEASING.md, Changelog)" >&2
  ERRORS=$((ERRORS + 1))
else
  # Class S2 (console#26866): the section exists - verify it is
  # current, not merely present. A non-empty [Unreleased] section
  # below the promoted heading means the tree carries work the tag's
  # section does not (the lost-window shape #26602 left: the fold and
  # the promotion both ran, but the tree moved past the promotion).
  # Bullets are the markdown list items ('- ' / '* ' / '+ ') the
  # assembler emits; subsection headings and prose do not count.
  UNRELEASED_BULLETS="$(sed -n "/^## \[Unreleased\]/,/^## \[/p" "$CHANGELOG" \
    | grep -cE '^[[:space:]]*[-*+] ' || true)"
  if [ "$UNRELEASED_BULLETS" -gt 0 ]; then
    echo "check-release-changelog: the '${SECTION}' section is stale - [Unreleased] holds ${UNRELEASED_BULLETS} bullet(s) the section does not carry (the lost-window shape, #26866): fold [Unreleased] into the version section before tagging ${TAG}" >&2
    ERRORS=$((ERRORS + 1))
  fi
fi

if [ "$ERRORS" -gt 0 ]; then
  echo "check-release-changelog: ${TAG} is not release-ready (${ERRORS} drift class(es))" >&2
  exit 1
fi

echo "check-release-changelog: OK - ${TAG} is release-ready: empty changelog.d/ and a matching CHANGELOG.md section"
exit 0
