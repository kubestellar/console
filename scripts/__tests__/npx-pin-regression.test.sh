#!/bin/bash
# scripts/__tests__/npx-pin-regression.test.sh
#
# Regression tests for the exact-version pins on every CI-invoked
# `npx --yes` fetch in this repository (issue #25319, the console half of
# the unpinned-npx gate proposal).
#
# The class: a bare `npx --yes NAME` resolves whatever the registry serves
# as `latest` at run time and executes it in CI. None of the fetched tools
# here (jscpd, license-checker) is in any lockfile this repo ships, so
# nothing else constrains what runs: the duplication gate is not
# reproducible against .jscpd.json's threshold, and a re-tagged or
# compromised upstream release would execute in the nightly license audit.
# kubestellar/console-marketplace pinned the same class in
# scripts/jscpd-ratchet.mjs (JSCPD_VERSION, issue #1084); these tests pin
# this repository's three sites so the pins cannot silently regress:
#
#   1. Makefile `duplication-check` target (run by
#      .github/workflows/duplication-check.yml via `make duplication-check`)
#   2. web/package.json `duplication-check` script (the same command from
#      the web/ tree)
#   3. scripts/license-compliance-test.sh (run by
#      .github/workflows/nightly-test-suite.yml via run-all-tests.sh)
#
# A site counts as pinned only when the fetched package carries an exact
# `@<x.y.z>` suffix, either as a literal or via a make/shell variable that
# the same file defines as an exact x.y.z literal (one bump site instead of
# two diverging literals). A range (`jscpd@^5`), a dist-tag
# (`jscpd@latest`) or a bare name all fail these assertions.

set -euo pipefail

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

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

# pinned_version <command line> <package name> <variable value or "">
# Prints the exact x.y.z the command pins NAME to, or nothing when the
# name is bare, range- or tag-pinned. A `name@$(VAR)` form is resolved
# through <variable value> when it is an exact x.y.z literal; a variable
# that is empty or non-exact leaves the site unpinned.
pinned_version() {
  local args="$1" name="$2" var_value="$3" tok pinned
  # shellcheck disable=SC2086  # word-split the argument list on purpose;
  # leading/trailing double quotes on a token are stripped so both
  # jscpd@$(JSCPD_VERSION) and "license-checker@${...}" are recognized.
  for tok in $args; do
    tok="${tok%\"}"
    tok="${tok#\"}"
    case "$tok" in
      "$name@"*) ;;
      *) continue ;;
    esac
    pinned="${tok#"${name}@"}"
    case "$pinned" in
      [0-9]*.[0-9]*.[0-9]*)
        printf '%s' "$pinned"
        return
        ;;
      *VERSION*)
        # Make/shell variable indirection (jscpd@$(JSCPD_VERSION),
        # "license-checker@${LICENSE_CHECKER_VERSION}"): exact only if
        # the defined value is an exact x.y.z literal. Quotes around the
        # token are stripped by word splitting.
        case "$var_value" in
          [0-9]*.[0-9]*.[0-9]*) printf '%s' "$var_value" ;;
        esac
        return
        ;;
    esac
  done
}

echo ""
echo "npx --yes exact-version pins (issue #25319)"
echo ""

# ── Site 1: the Makefile duplication-check target ──
MAKEFILE_LINE="$(grep -E '^[[:space:]]*npx --yes' "$REPO_ROOT/Makefile" | head -1 || true)"
MAKEFILE_VAR="$(sed -n 's/^JSCPD_VERSION := \([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)$/\1/p' "$REPO_ROOT/Makefile" | head -1)"
if [ -n "$MAKEFILE_LINE" ]; then
  V="$(pinned_version "$MAKEFILE_LINE" jscpd "$MAKEFILE_VAR")"
  if [ -n "$V" ]; then
    pass "Makefile duplication-check pins jscpd (${V})"
  else
    fail "Makefile duplication-check pins jscpd" "line reads: ${MAKEFILE_LINE}"
  fi
  # The target must reference the JSCPD_VERSION constant, so there is one
  # bump site rather than a second diverging literal.
  if grep -qE 'jscpd@\$\((JSCPD_VERSION)\)' "$REPO_ROOT/Makefile"; then
    pass "Makefile pin flows through the JSCPD_VERSION constant"
  else
    fail "Makefile pin uses JSCPD_VERSION" "the target hardcodes the version instead of \$(JSCPD_VERSION); a second literal would drift from the constant"
  fi
else
  fail "Makefile still fetches jscpd via npx --yes" "the duplication-check target is gone or no longer uses npx; update this suite to match"
fi

# ── Site 2: the web/package.json duplication-check script ──
PKG_LINE="$(grep -o '"duplication-check": "[^"]*"' "$REPO_ROOT/web/package.json" || true)"
if [ -n "$PKG_LINE" ]; then
  W="$(pinned_version "$PKG_LINE" jscpd "")"
  if [ -n "$W" ]; then
    pass "web/package.json duplication-check pins jscpd (${W})"
  else
    fail "web/package.json duplication-check pins jscpd" "script entry reads: ${PKG_LINE}"
  fi
  # The two duplication-check entry points must pin the SAME version, or
  # the gate behaves differently depending on which tree it runs from.
  if [ -n "$V" ] && [ "$V" = "$W" ]; then
    pass "both duplication-check sites pin the same jscpd version"
  else
    fail "duplication-check versions agree" "Makefile pins '${V:-nothing}' while web/package.json pins '${W:-nothing}'"
  fi
else
  fail "web/package.json still fetches jscpd via npx --yes" "the duplication-check script entry is gone or no longer uses npx; update this suite to match"
fi

# ── Site 3: scripts/license-compliance-test.sh ──
# The executable npx line, not the comment lines that quote it.
LIC_LINE="$(grep -E '^[[:space:]]*npx --yes' "$REPO_ROOT/scripts/license-compliance-test.sh" | head -1 || true)"
LIC_VAR="$(sed -n 's/^LICENSE_CHECKER_VERSION="\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)"$/\1/p' "$REPO_ROOT/scripts/license-compliance-test.sh" | head -1)"
if [ -n "$LIC_LINE" ]; then
  L="$(pinned_version "$LIC_LINE" license-checker "$LIC_VAR")"
  if [ -n "$L" ]; then
    pass "license-compliance-test.sh pins license-checker (${L})"
  else
    fail "license-compliance-test.sh pins license-checker" "line reads: ${LIC_LINE}"
  fi
else
  fail "license-compliance-test.sh still fetches license-checker via npx --yes" "the npx command line is gone; update this suite to match"
fi

# ── Negative control: ranges and dist-tags must not count as pins ──
NEG_RANGE="$(pinned_version "npx --yes jscpd@^5.4.0 --config .jscpd.json" jscpd "")"
NEG_TAG="$(pinned_version "npx --yes jscpd@latest --config .jscpd.json" jscpd "")"
NEG_BARE="$(pinned_version "npx --yes jscpd --config .jscpd.json" jscpd "")"
NEG_VAR="$(pinned_version "npx --yes jscpd@\$(JSCPD_VERSION) --config .jscpd.json" jscpd "^5.4.0")"
if [ -z "$NEG_RANGE" ] && [ -z "$NEG_TAG" ] && [ -z "$NEG_BARE" ] && [ -z "$NEG_VAR" ]; then
  pass "ranges, dist-tags, bare names and non-exact variables do not count as pins"
else
  fail "pin matcher rejects non-exact forms" "range='${NEG_RANGE}' tag='${NEG_TAG}' bare='${NEG_BARE}' var='${NEG_VAR}' — the matcher accepts a non-exact form, so the pins above are not enforced"
fi

echo ""
echo "──────────────────────────────────────────"
echo "  ${TESTS_PASSED} passed, ${TESTS_FAILED} failed (${TESTS_RUN} total)"
echo "──────────────────────────────────────────"
[ "$TESTS_FAILED" -eq 0 ]
