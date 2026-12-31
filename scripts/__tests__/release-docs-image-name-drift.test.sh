#!/bin/bash
# scripts/__tests__/release-docs-image-name-drift.test.sh
#
# Drift tests pinning docs/RELEASING.md's Docker Images section to the
# image reference the release pipeline actually pushes.
#
# Why: from 2026-01-28 (the Klaude/KKC rebrand, #163) to 2026-12-31, the
# section taught four pull strings under
# ghcr.io/kubestellar/kubestellar-console, a repository that does not
# exist on the registry: .github/workflows/release.yml tags
# ghcr.io/${{ github.repository }} (its IMAGE_NAME env), which resolves
# to kubestellar/console. The registry answers the documented name with
# "pull access denied" (the ghcr token service denies the
# kubestellar/kubestellar-console scope outright, while the same request
# under kubestellar/console returns a token and every documented tag -
# latest, nightly, weekly, the version tags - resolves 200), so a
# reader following the release doc's image block got a failing pull for
# every string in it. The block is also the only doc that names the
# image repository: the Helm chart's README documents
# image.repository=ghcr.io/kubestellar/console, the v0.4.0 blog
# announcement teaches docker pull ghcr.io/kubestellar/console:v0.4.0,
# and the deploy runbooks use the real name - RELEASING.md was the one
# surface still carrying the pre-rebrand string.
#
# No gate covered the class: doc-cited-paths-drift.test.mjs checks that
# cited repository PATHS exist in the tree (a registry reference is not
# a tree path), check-docs-index-drift.sh checks index membership, and
# check-release-changelog.sh gates the changelog, not the doc's image
# block. The suite here compares the doc against the workflow's own
# IMAGE_NAME definition, the same source-driven shape the other
# runbook/doc drift suites use.
#
# These tests verify:
#   1. The doc's image block names the repository the workflow pushes:
#      ghcr.io/kubestellar/console (the IMAGE_NAME resolution).
#   2. The pre-rebrand ghcr.io/kubestellar/kubestellar-console string is
#      gone from the block's pull examples (the correction).
#   3. The doc records WHY the name is what it is (the workflow's
#      IMAGE_NAME = github.repository resolution), so the next rename
#      question is answered by the record instead of re-derived.
#   4. The workflow still derives IMAGE_NAME from github.repository; if
#      the workflow ever pins a literal name, the doc's derivation
#      sentence must move in the same change (INVERSION: both halves
#      move together).
#   5. The version-tag example in the block names a real released
#      version, proven by the CHANGELOG.md "## [vX.Y.Z]" heading the
#      release workflow's own pre-tag gate requires (checkout-
#      independent: holds in the tagless shallow checkout CI uses);
#      where the local clone has tags, the git tag is reported too.
#   6. The doc's channel-tag claims (latest/weekly/nightly) match the
#      tags the workflow's manifest step actually creates (TAG_ARGS).
#
# Usage:
#   bash scripts/__tests__/release-docs-image-name-drift.test.sh
#
# Requirements: bash 4+, grep. No network, no test framework - same
# minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as deploy-checksum-drift.test.sh)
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
CHANGELOG="${REPO_ROOT}/CHANGELOG.md"

for f in "$RELEASING_DOC" "$RELEASE_WORKFLOW" "$CHANGELOG"; do
  if [ ! -f "$f" ]; then
    echo "release-docs-image-name-drift: missing file under test: $f" >&2
    exit 1
  fi
done

# The Docker Images section of RELEASING.md: from its heading to the
# next same-level heading.
IMAGE_SECTION="$(awk '/^### Docker Images$/{flag=1; next} /^### /{flag=0} flag' "$RELEASING_DOC")"

if [ -z "$IMAGE_SECTION" ]; then
  echo "release-docs-image-name-drift: docs/RELEASING.md has no '### Docker Images' section" >&2
  exit 1
fi

# ============================================================================
# Tests
# ============================================================================

# --- 1. The doc's pull examples name the real repository -------------------------

if echo "$IMAGE_SECTION" | grep -qF 'ghcr.io/kubestellar/console:'; then
  pass "the Docker Images section teaches ghcr.io/kubestellar/console references"
else
  fail "the Docker Images section teaches ghcr.io/kubestellar/console references" \
    "docs/RELEASING.md's Docker Images block names no ghcr.io/kubestellar/console pull string; the release workflow pushes ghcr.io/\${{ github.repository }} which resolves to kubestellar/console, so the doc's examples must use that repository or the pulls they teach fail with pull access denied"
fi

# --- 2. The pre-rebrand repository is gone from the pull examples ----------------

# The check reads the block's fenced example lines (the pull strings a
# reader copies), not the correction sentence that names the old form
# while explaining why it is wrong: strip fenced blocks first, so the
# prose may cite the superseded name as history while no example pull
# carries it.
EXAMPLE_LINES="$(printf '%s\n' "$IMAGE_SECTION" | awk '/^```/{fence=!fence; next} !fence {next} {print}')"

if printf '%s\n' "$EXAMPLE_LINES" | grep -qF 'ghcr.io/kubestellar/kubestellar-console:'; then
  fail "the pre-rebrand kubestellar/kubestellar-console repository is gone from the pull examples" \
    "docs/RELEASING.md's Docker Images block still teaches a pull under ghcr.io/kubestellar/kubestellar-console, a repository that does not exist on the registry (the ghcr token service denies its scope; the same tags resolve under kubestellar/console, the workflow's actual IMAGE_NAME) - every example pull in the block fails with pull access denied"
else
  pass "the pre-rebrand kubestellar/kubestellar-console repository is gone from the pull examples"
fi

# --- 3. The doc records the derivation -------------------------------------------

if echo "$IMAGE_SECTION" | grep -q 'IMAGE_NAME' \
  && echo "$IMAGE_SECTION" | grep -qF 'kubestellar/console'; then
  pass "the section records the IMAGE_NAME derivation behind the repository it names"
else
  fail "the section records the IMAGE_NAME derivation behind the repository it names" \
    "docs/RELEASING.md's Docker Images block must state where the name comes from (release.yml tags ghcr.io/\${{ github.repository }}, resolving to kubestellar/console) so the next rename question is answered by the record instead of re-derived from a failing pull"
fi

# --- 4. INVERSION: the workflow still derives IMAGE_NAME from github.repository ---

if grep -q 'IMAGE_NAME: \${{ github\.repository }}' "$RELEASE_WORKFLOW"; then
  pass "release.yml still derives IMAGE_NAME from github.repository (the doc's derivation sentence holds)"
else
  fail "release.yml still derives IMAGE_NAME from github.repository" \
    ".github/workflows/release.yml no longer sets IMAGE_NAME from \${{ github.repository }}; if the image repository was pinned, renamed, or restructured, the Docker Images section of docs/RELEASING.md must move in the same change - its pull examples and derivation sentence name the old resolution"
fi

# --- 5. The version-tag example names a tag the pipeline can produce --------------

# The example version tag must name a version the pipeline actually
# released. Two proofs, in the order the release itself produces them:
#
#   a. CHANGELOG.md carries the "## [vX.Y.Z]" heading. The release
#      workflow's own "Changelog pre-flight" step
#      (scripts/check-release-changelog.sh, run before "Create and push
#      tag") refuses to cut a stable tag whose heading is missing, so a
#      heading in the tree is the checkout-independent record that the
#      version shipped. This is the proof the suite asserts: it reads a
#      tracked file, so it holds in any checkout, including the
#      tagless shallow checkout actions/checkout produces in build-gate
#      (fetch-depth 1, no tags fetched - `git tag -l` is empty there,
#      which is exactly how this arm first went red in CI while passing
#      in a full clone).
#   b. Where the local clone did fetch tags, `git rev-parse
#      refs/tags/<TAG>` is checked as well and reported, never as the
#      sole gate: a local clone with a stale tag namespace must not be
#      able to make the arm pass without the changelog heading.
EXAMPLE_TAG="$(printf '%s\n' "$IMAGE_SECTION" | grep -oE 'ghcr\.io/kubestellar/console:v[0-9]+\.[0-9]+\.[0-9]+' | head -1 | sed 's/.*://')"

if [ -z "$EXAMPLE_TAG" ]; then
  fail "the block's version-tag example names a released version" \
    "docs/RELEASING.md's Docker Images block carries no ghcr.io/kubestellar/console:vX.Y.Z example; a version-less image block teaches pulls the reader cannot complete for a pinned install (the chart README's own example is image.tag pinned to a released version)"
else
  if grep -Fq "## [${EXAMPLE_TAG}]" "$CHANGELOG"; then
    if git -C "$REPO_ROOT" rev-parse -q --verify "refs/tags/${EXAMPLE_TAG}" >/dev/null 2>&1; then
      pass "the block's version-tag example (${EXAMPLE_TAG}) is a released version (changelog heading + git tag)"
    else
      pass "the block's version-tag example (${EXAMPLE_TAG}) is a released version (changelog heading; shallow checkout carries no tags)"
    fi
  else
    fail "the block's version-tag example (${EXAMPLE_TAG}) is a released version" \
      "docs/RELEASING.md's Docker Images block uses ${EXAMPLE_TAG} as its versioned pull example, but CHANGELOG.md carries no '## [${EXAMPLE_TAG}]' heading - the release workflow's changelog pre-flight refuses to cut a stable tag without one, so the example names a version that was never released and the pull it teaches fails"
  fi
fi

# --- 6. The channel tags the doc names match the workflow's TAG_ARGS --------------

# The workflow creates: :<VERSION>, :<RELEASE_TYPE> (nightly/weekly),
# and :latest on stable. The doc must not teach a channel tag the
# workflow never creates.
for channel in latest nightly weekly; do
  if echo "$IMAGE_SECTION" | grep -qF "ghcr.io/kubestellar/console:${channel}"; then
    if grep -q -- "--tag \"\${IMAGE}:\${RELEASE_TYPE}\"" "$RELEASE_WORKFLOW" \
      && grep -q -- "--tag \"\${IMAGE}:latest\"" "$RELEASE_WORKFLOW"; then
      pass "the doc's :${channel} example matches a tag the manifest step creates"
    else
      fail "the doc's :${channel} example matches a tag the manifest step creates" \
        "docs/RELEASING.md teaches ghcr.io/kubestellar/console:${channel} but .github/workflows/release.yml's TAG_ARGS block no longer creates that tag shape - move the doc's example set in the same change that changes the manifest step's tags"
    fi
  fi
done

summary
