#!/bin/bash
# scripts/__tests__/pip-pin-regression.test.sh
#
# Regression tests for the hashed-requirements pins on every CI-invoked
# runtime `pip install` in this repository (issue #25920, the pip arm of
# the #25319 unpinned-fetch ruling: that ruling and its standing npx gate
# cover npm `npx` fetches only, and this repository's own pip convention
# elsewhere is hashed requirements - .github/requirements-smoke.txt and
# .github/requirements-nightly.txt are --require-hashes).
#
# The class: a bare `pip install <name>` (or `<name>` without a version)
# resolves whatever PyPI serves as `latest` at run time and installs it
# into the runner's user site, where the invoking job then imports and
# executes it with the workflow's token. A maintainer-account compromise
# or dependency confusion on a future runner image where the
# preinstalled module is absent is the execution path; the runner-image
# probe (`python3 -c 'import yaml' || pip install ...`) usually skips the
# fetch, which is exactly why the unpinned arm went unnoticed.
#
# These tests pin the two main-broken.yml sites (the resolver-tests job's
# Install PyYAML step and the incident job's Resolve Build Sheriff step,
# both fixed to --require-hashes against
# .github/requirements-main-broken.txt by the PR that added this suite)
# and carry a standing scan over every workflow file for a NEW unpinned
# runtime pip install, so the next instance of the class fails CI
# instead of shipping unpinned:
#
#   1. main-broken.yml resolver-tests Install PyYAML step installs with
#      --require-hashes from .github/requirements-main-broken.txt
#   2. main-broken.yml incident Resolve Build Sheriff fallback installs
#      the same way
#   3. the incident job's sparse checkout includes the requirements
#      file (the fallback would fail on a runner without preinstalled
#      PyYAML if the file were not checked out)
#   4. the requirements file exists, names exactly pyyaml at a pinned
#      version, and every --hash line is a 64-hex sha256
#   5. standing check: no workflow under .github/workflows/ carries a
#      runtime `pip install` of a bare or unpinned package outside the
#      documented hashed-requirements convention
#
# A pip install counts as pinned when it is one of:
#   - `pip install ... --require-hashes -r <file>` (the repo convention),
#   - an exact `name==x.y.z` install,
#   - an install from a path or VCS spec (no PyPI resolution at all).
# Installs in comments are ignored (the comment text is stripped first).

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
MAIN_BROKEN="$REPO_ROOT/.github/workflows/main-broken.yml"
REQS="$REPO_ROOT/.github/requirements-main-broken.txt"

# ── Site pins: main-broken.yml ─────────────────────────────────────

RESOLVER_LINE="$(grep -c 'pip install --quiet --user --require-hashes -r .github/requirements-main-broken.txt' "$MAIN_BROKEN" || true)"
if [ "$RESOLVER_LINE" -ge 2 ]; then
  pass "main-broken.yml installs PyYAML from hashed requirements at both sites"
else
  fail "main-broken.yml hashed pip install sites" "expected 2 'pip install --quiet --user --require-hashes -r .github/requirements-main-broken.txt' lines, found $RESOLVER_LINE - an unpinned fallback would fetch PyPI latest at run time (issue #25920)"
fi

if grep -q 'pip install --quiet --user pyyaml' "$MAIN_BROKEN"; then
  fail "unpinned pyyaml install remains" "a bare 'pip install --quiet --user pyyaml' is still present in main-broken.yml (issue #25920)"
else
  pass "no unpinned pyyaml install remains in main-broken.yml"
fi

if grep -qE '^\s+\.github/requirements-main-broken\.txt$' "$MAIN_BROKEN"; then
  pass "incident job's sparse checkout includes the requirements file"
else
  fail "requirements file missing from sparse checkout" "the incident job's sparse-checkout must list .github/requirements-main-broken.txt or the hashed fallback cannot run"
fi

# Extract the incident job's sparse-checkout pattern list so a future
# edit that drops a file a later step executes fails CI instead of
# crashing at MODULE_NOT_FOUND during an outage (issue #26807).
SPARSE_PATHS="$(awk '
  /^          sparse-checkout: \|$/ { in_block=1; next }
  in_block && /^            / { sub(/^            /, ""); print; next }
  in_block { exit }
' "$MAIN_BROKEN" | tr -d '\r')"

for needed in \
  "scripts/startup-failure-patrol.mjs" \
  "scripts/lib/startup-failure-patrol*.mjs" \
  "scripts/lib/startup-failure-patrol-modes/*.mjs"; do
  if printf '%s\n' "$SPARSE_PATHS" | grep -qxF "$needed"; then
    pass "incident job's sparse checkout includes $needed"
  else
    fail "patrol file missing from sparse checkout" "the incident job's sparse-checkout must list $needed or 'node scripts/startup-failure-patrol.mjs select-tracker' crashes at MODULE_NOT_FOUND (issue #26807)"
  fi
done

# ── The requirements file itself ───────────────────────────────────

if [ -f "$REQS" ]; then
  pass ".github/requirements-main-broken.txt exists"
else
  fail ".github/requirements-main-broken.txt exists" "the hashed-requirements file the workflow installs from is missing"
fi

PINNED_NAME="$(grep -cE '^pyyaml==[0-9]+\.[0-9]+\.[0-9]+ \\' "$REQS" || true)"
if [ "$PINNED_NAME" -eq 1 ]; then
  pass "requirements file pins exactly one pyyaml==x.y.z entry"
else
  fail "requirements file pin shape" "expected exactly one 'pyyaml==x.y.z \\' pin line, found $PINNED_NAME"
fi

BAD_HASHES="$(grep -E -- '--hash=sha256:' "$REQS" | grep -vcE -- '--hash=sha256:[0-9a-f]{64}( \\)?$' || true)"
if [ "$BAD_HASHES" -eq 0 ]; then
  pass "every hash line is a 64-hex sha256"
else
  fail "malformed hash lines" "$BAD_HASHES --hash lines are not 64-hex sha256 values"
fi

HASH_COUNT="$(grep -cE -- '--hash=sha256:' "$REQS" || true)"
if [ "$HASH_COUNT" -ge 6 ]; then
  pass "hash set covers the manylinux wheel family ($HASH_COUNT hashes)"
else
  fail "hash set too thin" "only $HASH_COUNT hashes - the runner's interpreter needs a matching manylinux x86_64 wheel or pip fails the --require-hashes install"
fi

# ── Standing check: no unpinned runtime pip install anywhere ───────

NEW_UNPINNED=""
for f in "$REPO_ROOT"/.github/workflows/*.yml; do
  [ -f "$f" ] || continue
  while IFS= read -r raw; do
    # Strip YAML comments before matching.
    line="${raw%%#*}"
    # Only runtime installs matter (a `pip install` in a run: block);
    # extract the package tokens after the install verb.
    if ! printf '%s' "$line" | grep -qE 'pip3? install '; then
      continue
    fi
    # The pinned forms: --require-hashes -r <file>, name==x.y.z, or a
    # path/VCS spec (./, /, git+, -e with a path).
    if printf '%s' "$line" | grep -qE -- '--require-hashes'; then continue; fi
    if printf '%s' "$line" | grep -qE '(^| )[A-Za-z0-9_.-]+==[0-9]+\.[0-9]+\.[0-9]+([^0-9.]|$)'; then continue; fi
    if printf '%s' "$line" | grep -qE '(\./|/|git\+|-r |-e )'; then continue; fi
    # Reach here only with a bare or floating package token.
    NEW_UNPINNED="${NEW_UNPINNED}${NEW_UNPINNED:+\n  }$(basename "$f"): ${raw#"${raw%%[![:space:]]*}"}"
  done < <(grep -E 'pip3? ' "$f" || true)
done
if [ -z "$NEW_UNPINNED" ]; then
  pass "standing check: no unpinned runtime pip install remains in any workflow"
else
  fail "standing check: unpinned pip installs found" "these pip installs fetch from PyPI with no version or hash pin:\n  ${NEW_UNPINNED}"
fi

echo ""
echo "──────────────────────────────────────────"
echo "  ${TESTS_PASSED} passed, ${TESTS_FAILED} failed (${TESTS_RUN} total)"
echo "──────────────────────────────────────────"
[ "$TESTS_FAILED" -eq 0 ]
