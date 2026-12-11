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
# this repository's four sites so the pins cannot silently regress:
#
#   1. Makefile `duplication-check` target (run by
#      .github/workflows/duplication-check.yml via `make duplication-check`)
#   2. web/package.json `duplication-check` script (the same command from
#      the web/ tree)
#   3. scripts/license-compliance-test.sh (run by
#      .github/workflows/nightly-test-suite.yml via run-all-tests.sh)
#   4. .github/workflows/coverage-hourly.yml merge job (nyc, run twice)
#
# Site 4 and the standing check below are the option-A remainder the
# #25319 owner ruling accepted: beyond pinning the known sites, the suite
# also scans every CI-invoked entry point (workflows, Makefile, package
# scripts, scripts/*.sh) for a NEW bare or floating `npx ... NAME` fetch
# of a tool absent from web/package-lock.json, so the next instance of
# the class fails CI instead of shipping unpinned. Tools present in the
# lockfile are exempt: `npx vitest` / `npx playwright` resolve to the
# committed npm ci tree, which is the stronger lockfile pin the proposal
# itself names.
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


# ── Site 4: coverage-hourly.yml merge job (nyc, run twice) ──
# nyc is not a devDependency of web/ (only its @istanbuljs/* support
# libs are transitive), so a bare `npx nyc` resolved registry-latest.
NYC_SITES="$(grep -cE 'npx --yes nyc@\$\{NYC_VERSION\}' "$REPO_ROOT/.github/workflows/coverage-hourly.yml" || true)"
NYC_PIN="$(grep -E "^\s+NYC_VERSION: '[0-9]+\.[0-9]+\.[0-9]+'$" "$REPO_ROOT/.github/workflows/coverage-hourly.yml" | grep -oE "[0-9]+\.[0-9]+\.[0-9]+" | head -1 || true)"
if [ "$NYC_SITES" -eq 2 ] && [ -n "$NYC_PIN" ]; then
  pass "coverage-hourly.yml pins both nyc fetches at ${NYC_PIN}"
else
  fail "coverage-hourly.yml pins both nyc fetches" "expected two 'npx --yes nyc@\${NYC_VERSION}' sites and an exact NYC_VERSION constant; found ${NYC_SITES} sites, pin '${NYC_PIN:-unset}'"
fi

# ── Standing check (the #25319 option-A remainder): no NEW unpinned fetch ──
# Scan every CI-invoked entry point for an `npx ... NAME` fetch whose NAME
# is bare, a range or a dist-tag AND is absent from web/package-lock.json
# (a lockfile-present tool resolves to the npm ci tree, the stronger pin
# the proposal itself names). Exact x.y.z suffixes and the constant
# indirections this suite pins above are clean; comments are stripped
# before matching so a doc line quoting a bare form cannot false-fire.
NEW_UNPINNED=""
for f in "$REPO_ROOT"/.github/workflows/*.yml "$REPO_ROOT/Makefile" "$REPO_ROOT/web/package.json" "$REPO_ROOT"/scripts/*.sh; do
  [ -f "$f" ] || continue
  while IFS= read -r raw; do
    # Strip comments (YAML #, shell #, Makefile #) before matching.
    line="${raw%%#*}"
    tool="$(printf '%s' "$line" | grep -oE 'npx( --yes|-y)? [a-z@][a-zA-Z0-9@/._{}$()-]*' | awk '{print $NF}' || true)"
    # A prose mention ("npx not found") extracts the word after npx as the
    # tool; require the extracted token to contain no whitespace-words like
    # not/no (a real package name never is).
    case "$tool" in
      not|no|is|the|to|and) tool="" ;;
    esac
    [ -n "$tool" ] || continue
    case "$tool" in
      # Exact x.y.z pin: clean.
      *[0-9].[0-9].[0-9]*) continue ;;
      # Constant indirection (jscpd@$(JSCPD_VERSION), nyc@${NYC_VERSION},
      # license-checker@${LICENSE_CHECKER_VERSION}): the constants are
      # pinned by the site assertions above.
      *VERSION*|*'{'*|*'$'*) continue ;;
      # Bare name or floating tag: check the lockfile exemption.
    esac
    name="${tool%%@*}"
    [ -n "$name" ] || continue
    if grep -q "\"node_modules/${name}\"" "$REPO_ROOT/web/package-lock.json" 2>/dev/null; then
      continue
    fi
    NEW_UNPINNED="${NEW_UNPINNED:+$NEW_UNPINNED\n  }$(basename "$f"): ${raw#"${raw%%[![:space:]]*}"}"
  done < <(grep -E 'npx( --yes|-y)? ' "$f" || true)
done
if [ -z "$NEW_UNPINNED" ]; then
  pass "standing check: no unpinned npx tool fetch remains in any CI-invoked entry point"
else
  fail "standing check: unpinned npx fetches found" "these npx calls fetch a tool absent from web/package-lock.json with no exact pin:\n  ${NEW_UNPINNED}"
fi

echo ""
echo "──────────────────────────────────────────"
echo "  ${TESTS_PASSED} passed, ${TESTS_FAILED} failed (${TESTS_RUN} total)"
echo "──────────────────────────────────────────"
[ "$TESTS_FAILED" -eq 0 ]
