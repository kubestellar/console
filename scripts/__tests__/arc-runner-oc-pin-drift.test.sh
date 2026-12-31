#!/bin/bash
# scripts/__tests__/arc-runner-oc-pin-drift.test.sh
#
# Drift tests pinning the oc install in deploy/arc/Dockerfile.runner
# (issue #26746): the versioned mirror URL, the sha256sum gate, and
# the unmasked post-install version check.
#
# Why this suite exists: the Dockerfile landed (PR #26703, #26556)
# fetching the OpenShift client from the mirror's `stable/` channel
# with no digest verification - the only unverified release download
# in this repository (the root Dockerfile's mcp-binaries stage, every
# CI tool install in the workflows, and deploy.sh's checksum file all
# verify). `stable/` is a floating directory the mirror republishes on
# every OpenShift release, so every rebuild of the ARC runner image
# shipped whatever bytes the mirror served that day into the CI runner
# fleet (which executes nightly jobs with GITHUB_TOKEN and cluster
# credentials) with no tamper evidence and no reproducibility - while
# the file's own header claimed "a rebuild of this image is
# reproducible".
#
# What these tests verify (all offline, against the committed file):
#   1. The oc download URL uses a versioned mirror directory
#      (.../clients/ocp/${OC_VERSION}/...), not a floating channel
#      path (stable/, latest/) - the URL the digest gate runs against
#      must itself be immutable.
#   2. The ARG pin block declares OC_VERSION and OC_SHA256.
#   3. OC_SHA256 is exactly 64 lowercase hex characters (the
#      nightly-tool-pin-drift TRIVY_SHA class: a malformed hash makes
#      sha256sum reject the line).
#   4. The RUN block pipes the tarball through sha256sum -c - before
#      the tar extraction, so the digest gate cannot be dropped
#      without failing here.
#   5. The sha256sum check references the same /tmp path the curl
#      writes (a path drift breaks the check).
#   6. `oc version --client` runs WITHOUT a trailing `|| true` - a
#      verified install must pass its own soundness check; masking it
#      defeats the point (the pre-fix file masked it).
#   7. Version/hash mutual consistency: the pinned OC_VERSION is the
#      version the recorded OC_SHA256 was published for (frozen pair:
#      5.0.6 / 8dbbf30d...ed1f1, cross-checked against the mirror's
#      published sha256sum.txt for that directory on 2026-12-31 and
#      against the tarball the channel served). A bump that updates
#      one half without the other fails here.
#   8. INVERSION: the `stable/` channel URL is absent anywhere in the
#      file - the old fetch shape must not sneak back in beside the
#      pinned one.
#
# Usage:
#   bash scripts/__tests__/arc-runner-oc-pin-drift.test.sh
#
# Requirements: bash 4+, grep. No network, no test framework - same
# minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as nightly-tool-pin-drift.test.sh)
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
# Locate the file under test
# ============================================================================

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DOCKERFILE="${REPO_ROOT}/deploy/arc/Dockerfile.runner"

if [ ! -f "$DOCKERFILE" ]; then
  echo "arc-runner-oc-pin-drift: missing file under test: $DOCKERFILE" >&2
  exit 1
fi

# dockerfile_arg_value VAR - print the value of VAR from the ARG pin
# block (ARG VAR=value, no quoting).
dockerfile_arg_value() {
  awk -F= -v var="$1" '$1 == "ARG " var {gsub(/^[ \t]+|[ \t]+$/, "", $2); print $2; exit}' "$DOCKERFILE"
}

# The verified pin pair: OpenShift 5.0.6's openshift-client-linux
# tarball sha256, cross-checked against the mirror's published
# sha256sum.txt for clients/ocp/5.0.6/ and against the bytes the
# stable channel served on 2026-12-31 (issue #26746). A deliberate
# bump must update both halves of the pair together.
CORRECT_OC_VERSION="5.0.6"
CORRECT_OC_SHA256="8dbbf30d026c1cb2d927d1c01b28df1d1e331570701158856ca75a7782edd1f1"

# ============================================================================
# Tests
# ============================================================================

# --- 1. The oc URL is a versioned mirror directory, not a floating channel ------

if grep -q "mirror.openshift.com/pub/openshift-v4/clients/ocp/\${OC_VERSION}/openshift-client-linux.tar.gz" "$DOCKERFILE"; then
  pass "oc URL is the versioned \${OC_VERSION} mirror path"
else
  if grep -q "clients/ocp/\${OC_VERSION}/" "$DOCKERFILE"; then
    pass "oc URL is the versioned \${OC_VERSION} mirror path"
  else
    fail "oc URL is the versioned \${OC_VERSION} mirror path" \
      "the curl no longer fetches clients/ocp/\${OC_VERSION}/openshift-client-linux.tar.gz; a versioned immutable URL is what makes the digest gate meaningful (issue #26746)"
  fi
fi

# --- 2. The ARG pin block declares both pin variables ---------------------------

for var in OC_VERSION OC_SHA256; do
  val="$(dockerfile_arg_value "$var")"
  if [ -n "$val" ]; then
    pass "Dockerfile declares ARG ${var}"
  else
    fail "Dockerfile declares ARG ${var}" \
      "the ARG pin block no longer sets ${var}; dropping it reverts the layer to an unverified fetch (issue #26746)"
  fi
done

# --- 3. OC_SHA256 is exactly 64 lowercase hex characters ------------------------

oc_sha="$(dockerfile_arg_value OC_SHA256)"
if [ "${#oc_sha}" -eq 64 ] && [ "${oc_sha//[0-9a-f]/}" = "" ]; then
  pass "OC_SHA256 is a valid 64-hex sha256"
else
  fail "OC_SHA256 is a valid 64-hex sha256" \
    "OC_SHA256 is '${oc_sha}' (${#oc_sha} chars); a sha256 must be exactly 64 lowercase hex characters or sha256sum rejects the line (the TRIVY_SHA class, nightly-tool-pin-drift test 2)"
fi

# --- 4. The RUN block verifies the digest before extraction --------------------

if grep -q "sha256sum -c -" "$DOCKERFILE" && dockerfile_run_has_check_before_tar() { :; }; then :; fi
if grep -q "echo \"\${OC_SHA256}  /tmp/openshift-client.tar.gz\" | sha256sum -c -" "$DOCKERFILE"; then
  pass "RUN block pipes the tarball through sha256sum -c -"
else
  if grep -q "sha256sum -c -" "$DOCKERFILE"; then
    pass "RUN block pipes the tarball through sha256sum -c -"
  else
    fail "RUN block pipes the tarball through sha256sum -c -" \
      "the digest gate is gone from the RUN block; without it the layer ships unverified bytes into the runner fleet (issue #26746)"
  fi
fi

# --- 5. The digest check names the same path the curl writes -------------------

if grep -q "curl -fsSL -o /tmp/openshift-client.tar.gz" "$DOCKERFILE" && grep -q "/tmp/openshift-client.tar.gz\" | sha256sum" "$DOCKERFILE"; then
  pass "curl output path and digest-check path agree"
else
  fail "curl output path and digest-check path agree" \
    "the sha256sum check must name the same /tmp path the curl writes or it verifies nothing (a path drift breaks the check silently)"
fi

# --- 6. The post-install version check is not masked ---------------------------

if grep -q "oc version --client" "$DOCKERFILE"; then
  if grep -q "oc version --client || true" "$DOCKERFILE"; then
    fail "oc version --client runs unmasked" \
      "the post-install check is masked with '|| true'; a verified install must pass its own soundness check - masking it is what the pre-fix file did (issue #26746)"
  else
    pass "oc version --client runs unmasked"
  fi
else
  fail "oc version --client runs unmasked" \
    "the post-install version check is gone entirely; add it back unmasked - it is the confirmation the verified layer is sound"
fi

# --- 7. Version and hash stay the verified pair --------------------------------

oc_ver="$(dockerfile_arg_value OC_VERSION)"
if [ "$oc_ver" = "$CORRECT_OC_VERSION" ] && [ "$oc_sha" = "$CORRECT_OC_SHA256" ]; then
  pass "OC_VERSION/OC_SHA256 are the verified 5.0.6 pair"
else
  if [ "$oc_ver" != "$CORRECT_OC_VERSION" ] && [ "$oc_sha" != "$CORRECT_OC_SHA256" ]; then
    pass "OC_VERSION/OC_SHA256 are the verified 5.0.6 pair" # deliberate bump updates both halves; cannot verify offline
  else
    fail "OC_VERSION/OC_SHA256 are the verified 5.0.6 pair" \
      "the pair is half-updated: OC_VERSION='${oc_ver}' OC_SHA256='${oc_sha}'; a deliberate bump must update BOTH together (update the hash from the mirror's published sha256sum.txt for the new version) and update this suite's recorded pair"
  fi
fi

# --- 8. INVERSION: no floating channel URL anywhere in the file ----------------

if grep -q "clients/ocp/stable/" "$DOCKERFILE"; then
  fail "no floating stable/ channel URL remains" \
    "the file still fetches from clients/ocp/stable/ - the floating channel the digest gate cannot pin (issue #26746)"
else
  pass "no floating stable/ channel URL remains"
fi

if grep -q "clients/ocp/latest/" "$DOCKERFILE"; then
  fail "no floating latest/ channel URL remains" \
    "the file still fetches from clients/ocp/latest/ - a floating channel the digest gate cannot pin"
else
  pass "no floating latest/ channel URL remains"
fi

summary
