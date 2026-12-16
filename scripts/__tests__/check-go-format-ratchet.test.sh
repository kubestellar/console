#!/bin/bash
# scripts/__tests__/check-go-format-ratchet.test.sh
#
# Regression tests for scripts/check-go-format-ratchet.sh (issue
# #25922): the new-file-only gofmt gate that fails a PR whose own diff
# adds unformatted Go while leaving the 220-file pre-existing backlog
# (measured at filing head bb999528c) invisible to the check.
#
# Verified in a sandbox git repo (never the real tree):
#   1. Usage: no arguments exits 2.
#   2. Unknown base sha exits 2 (a shallow checkout must fail loudly,
#      never read as a clean window).
#   3. A clean window (no changed Go files) exits 0.
#   4. A changed, gofmt-clean Go file exits 0.
#   5. A changed unformatted Go file exits 1 and names the file with an
#      ::error annotation.
#   6. The ratchet scope: a changed unformatted file OUTSIDE pkg/ and
#      cmd/ (e.g. scripts/) does not fail the check.
#   7. A deleted Go file in the diff does not fail the check.
#   8. A missing gofmt binary (GOFMT_BIN pointing at nothing on PATH)
#      exits 2, never a green "0 unformatted" conclusion - the
#      fail-closed polarity the base-sha check carries for its own
#      query, extended to the gofmt invocation itself (before the fix,
#      each per-file "command not found" left UNFORMATTED empty and the
#      run concluded clean).
#   9. An unparsable HEAD sha exits 2: git diff exits 128 and prints
#      nothing, which the pre-fix `|| true` read as an empty window
#      (only the base sha was guarded).
#  10. A gofmt that itself fails on a file (exit 2 on a parse-broken
#      .go file, which real gofmt reports on stderr, not in the -l
#      list) exits 1 with an ::error naming the file, never a silent
#      pass - the file class most likely to also be badly formatted.
#
# Uses a stub gofmt (GOFMT_BIN) so no Go toolchain is required.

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

SCRIPT="$(cd "$(dirname "$0")/.." && pwd)/check-go-format-ratchet.sh"

# A stub gofmt: -l <file> prints the file when the file contains the
# UNFORMATTED marker, prints nothing otherwise (gofmt -l's contract:
# it lists files whose formatting differs from gofmt's output).
STUB_DIR="$(mktemp -d)"
cat > "$STUB_DIR/gofmt" <<'STUB'
#!/bin/sh
# gofmt -l stub: reads the file arguments; a file whose body contains
# "UNFORMATTED-MARKER" is reported as needing formatting. grep reads
# from the named file with stdin redirected from /dev/null so a
# caller that leaves stdin open (a CI step without a tty) can never
# leave the stub waiting on it.
for f in "$@"; do
  if grep -q 'UNFORMATTED-MARKER' "$f" < /dev/null 2>/dev/null; then
    echo "$f"
  fi
done
exit 0
STUB
chmod +x "$STUB_DIR/gofmt"

SANDBOX="$(mktemp -d)"
cd "$SANDBOX"
git init -q .
git config user.email t@t
git config user.name t
mkdir -p pkg/api cmd/server scripts
echo base > base.txt
git add -A
git commit -q -m base
BASE_SHA="$(git rev-parse HEAD)"

# 1. Usage
set +e
GOFMT_BIN="$STUB_DIR/gofmt" bash "$SCRIPT" > /tmp/ratchet-t1.out 2>&1
RC=$?
set -e
OUT="$(cat /tmp/ratchet-t1.out)"
if [ "$RC" -eq 2 ]; then
  pass "no arguments exits 2 (usage error)"
else
  fail "no arguments exits 2" "got exit $RC"
fi

# 2. Unknown base sha
set +e
GOFMT_BIN="$STUB_DIR/gofmt" bash "$SCRIPT" 0000000000000000000000000000000000000000 HEAD > /tmp/ratchet-t2.out 2>&1
RC=$?
set -e
OUT="$(cat /tmp/ratchet-t2.out)"
if [ "$RC" -eq 2 ]; then
  pass "unknown base sha exits 2 (shallow clone fails loudly)"
else
  fail "unknown base sha exits 2" "got exit $RC"
fi

# 3. Clean window
echo x > pkg/api/nothing.txt
git add -A
git commit -q -m txt
set +e
GOFMT_BIN="$STUB_DIR/gofmt" bash "$SCRIPT" "$BASE_SHA" HEAD > /tmp/ratchet-t3.out 2>&1
RC=$?
set -e
OUT="$(cat /tmp/ratchet-t3.out)"
if [ "$RC" -eq 0 ] && printf '%s' "$OUT" | grep -q '0 unformatted'; then
  pass "clean window (no changed Go files) exits 0"
else
  fail "clean window exits 0" "got exit $RC: $OUT"
fi

# 4. Changed, formatted Go file
printf 'package api\n' > pkg/api/clean.go
git add -A
git commit -q -m clean
set +e
GOFMT_BIN="$STUB_DIR/gofmt" bash "$SCRIPT" "$BASE_SHA" HEAD > /tmp/ratchet-t4.out 2>&1
RC=$?
set -e
OUT="$(cat /tmp/ratchet-t4.out)"
if [ "$RC" -eq 0 ]; then
  pass "changed gofmt-clean Go file exits 0"
else
  fail "changed gofmt-clean Go file exits 0" "got exit $RC: $OUT"
fi

# 5. Changed unformatted Go file
printf 'package api\n// UNFORMATTED-MARKER\n' > pkg/api/dirty.go
git add -A
git commit -q -m dirty
set +e
GOFMT_BIN="$STUB_DIR/gofmt" bash "$SCRIPT" "$BASE_SHA" HEAD > /tmp/ratchet-t5.out 2>&1
RC=$?
set -e
OUT="$(cat /tmp/ratchet-t5.out)"
if [ "$RC" -eq 1 ] && printf '%s' "$OUT" | grep -q "::error file=pkg/api/dirty.go"; then
  pass "changed unformatted Go file exits 1 with ::error annotation"
else
  fail "unformatted Go file fails" "got exit $RC: $OUT"
fi

# 6. Scope: outside pkg/ and cmd/. The in-scope dirty file from test 5
# is removed from the working set first (git rm) so the diff this
# assertion reads carries only the out-of-scope addition - the scope
# property is "an unformatted file OUTSIDE the trees does not fail",
# not "any diff containing one fails".
git rm -q pkg/api/dirty.go
printf '// UNFORMATTED-MARKER\n' > scripts/tool.go
git add -A
git commit -q -m out-of-scope
set +e
GOFMT_BIN="$STUB_DIR/gofmt" bash "$SCRIPT" "$BASE_SHA" HEAD > /tmp/ratchet-t6.out 2>&1
RC=$?
set -e
OUT="$(cat /tmp/ratchet-t6.out)"
if [ "$RC" -eq 0 ]; then
  pass "unformatted file outside pkg/ and cmd/ does not fail (scope)"
else
  fail "out-of-scope file skipped" "got exit $RC: $OUT"
fi

# 7. Deleted file: an in-scope Go file removed from the diff must be
# skipped by the -f existence test, not treated as unformatted.
git rm -q pkg/api/clean.go
git commit -q -m delete
set +e
GOFMT_BIN="$STUB_DIR/gofmt" bash "$SCRIPT" "$BASE_SHA" HEAD > /tmp/ratchet-t7.out 2>&1
RC=$?
set -e
OUT="$(cat /tmp/ratchet-t7.out)"
if [ "$RC" -eq 0 ]; then
  pass "deleted Go file in the diff does not fail the check"
else
  fail "deleted file skipped" "got exit $RC: $OUT"
fi

# 8. Missing gofmt binary: GOFMT_BIN naming a binary that does not
# exist on PATH must exit 2. Before the fix the loop ran the missing
# command once per changed file (bash printing "command not found" to
# stderr), captured an empty UNFORMATTED for each, and concluded
# "0 unformatted" with exit 0 - the gate silently not gating. This is
# the fail-open class the base-sha check's own comment names ("a dead
# query can never pass"): the same polarity now covers the gofmt
# invocation itself.
git checkout -q "$BASE_SHA" -- pkg/api/clean.go 2>/dev/null || printf 'package api\n' > pkg/api/clean.go
git add -A
git commit -q -m restore-clean
set +e
GOFMT_BIN="definitely-not-on-path-gofmt" bash "$SCRIPT" "$BASE_SHA" HEAD > "/tmp/ratchet-t8.out" 2>&1
RC=$?
set -e
OUT="$(cat "/tmp/ratchet-t8.out")"
if [ "$RC" -eq 2 ] && grep -q "not found on PATH" <<< "$OUT"; then
  pass "missing gofmt binary exits 2, never a green conclusion"
else
  fail "missing gofmt binary exits 2" "got exit $RC: $OUT"
fi

# 9. Unparsable HEAD sha: git diff exits 128 with no output, which the
# pre-fix pipeline (`... | grep ... || true`) read as an empty changed
# list and a clean window. Only the base sha was guarded; the head sha
# gets the same treatment now.
set +e
GOFMT_BIN="$STUB_DIR/gofmt" bash "$SCRIPT" "$BASE_SHA" 0000000000000000000000000000000000000000 > "/tmp/ratchet-t9.out" 2>&1
RC=$?
set -e
OUT="$(cat "/tmp/ratchet-t9.out")"
if [ "$RC" -eq 2 ] && grep -q "git diff" <<< "$OUT"; then
  pass "unparsable head sha exits 2 (dead diff query never reads as clean)"
else
  fail "unparsable head sha exits 2" "got exit $RC: $OUT"
fi

# 10. gofmt itself failing on a file: a stub that exits 2 (the code
# real gofmt returns for a parse-broken .go file, reporting the error
# on stderr while the -l list stays empty) must fail the check with an
# ::error naming the file, not pass it as clean. The loop runs under
# set -uo pipefail (no -e), so the pre-fix plain capture never saw the
# nonzero status.
FAILING_STUB="$STUB_DIR/gofmt-parse-error"
cat > "$FAILING_STUB" <<'FAILSTUB'
#!/bin/sh
echo "stub-gofmt: $1:3:14: expected ')', found '{'" >&2
exit 2
FAILSTUB
chmod +x "$FAILING_STUB"
mkdir -p cmd/server
printf 'package server\n// UNFORMATTED-MARKER\n' > cmd/server/dirty.go
git add -A
git commit -q -m parse-broken
set +e
GOFMT_BIN="$FAILING_STUB" bash "$SCRIPT" "$BASE_SHA" HEAD > "/tmp/ratchet-t10.out" 2>&1
RC=$?
set -e
OUT="$(cat "/tmp/ratchet-t10.out")"
if [ "$RC" -eq 1 ] && grep -q "::error file=cmd/server/dirty.go" <<< "$OUT" && grep -q "could not parse" <<< "$OUT"; then
  pass "a gofmt that fails on the file (parse error, exit 2) fails the check with an ::error"
else
  fail "gofmt parse-error arm fails closed" "got exit $RC: $OUT"
fi
git rm -q cmd/server/dirty.go
git commit -q -m remove-parse-broken

echo ""
echo "──────────────────────────────────────────"
echo "  ${TESTS_PASSED} passed, ${TESTS_FAILED} failed (${TESTS_RUN} total)"
echo "──────────────────────────────────────────"
rm -rf "$SANDBOX" "$STUB_DIR"
[ "$TESTS_FAILED" -eq 0 ]
