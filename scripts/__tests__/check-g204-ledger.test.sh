#!/bin/bash
# scripts/__tests__/check-g204-ledger.test.sh
#
# Behavior tests for scripts/check-g204-ledger.sh — the G204 exec-site
# ledger gate (console#25269, ruling option A on
# kubestellar/kubestellar-mcp#1399; portable from kubestellar-mcp#1416).
# The ledger turns gosec's advisory G204 findings into an enforced
# invariant: every non-test exec.Command / exec.CommandContext site under
# pkg/ cmd/ internal/ must be listed in .github/gosec-g204-sites.txt with
# its validators, and a new or moved site fails CI.

set -euo pipefail

TESTS_RUN=0
TESTS_PASSED=0
TESTS_FAILED=0

pass() {
  TESTS_RUN=$((TESTS_RUN + 1))
  TESTS_PASSED=$((TESTS_PASSED + 1))
  echo "  ✓ $1"
}

fail() {
  TESTS_RUN=$((TESTS_RUN + 1))
  TESTS_FAILED=$((TESTS_FAILED + 1))
  echo "  ✗ $1"
  echo "    → $2"
}

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SUT="${SCRIPT_DIR}/check-g204-ledger.sh"

if [ ! -f "$SUT" ]; then
  echo "check-g204-ledger.test.sh: SUT not found at $SUT" >&2
  exit 2
fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# build_fixture lays out a miniature Go tree with two exec sites and a
# matching ledger, mirroring how the real tree looks to the SUT.
build_fixture() {
  local d="$1"
  mkdir -p "$d/pkg/tools" "$d/cmd/cli" "$d/pkg/tools/testdata"
  cat > "$d/pkg/tools/helm.go" <<'GO'
package tools

import "os/exec"

func runHelm() {
	// a comment mentioning exec.CommandContext must not count as a site
	cmd := exec.CommandContext(nil, "helm")
	_ = cmd
}
GO
  cat > "$d/pkg/tools/git.go" <<'GO'
package tools

import "os/exec"

func runGit() {
	cmd := exec.Command("git", "clone")
	_ = cmd
}
GO
  cat > "$d/pkg/tools/ignored_test.go" <<'GO'
package tools

import "os/exec"

func runGitTest() {
	cmd := exec.Command("kubectl", "get")
	_ = cmd
}
GO
  cat > "$d/pkg/tools/testdata/generated.go" <<'GO'
package main

import "os/exec"

func main() {
	cmd := exec.Command("generated", "x")
	_ = cmd
}
GO
  cat > "$d/cmd/cli/main.go" <<'GO'
package main

func main() {}
GO
  cat > "$d/ledger.txt" <<'LEDGER'
# comment line, ignored
pkg/tools/helm.go:7 helm validateHelmInstallParams
pkg/tools/git.go:6 git validateRepoURLWithSchemes
LEDGER
}

# run_sut runs the checker in fixture dir $1 with ledger $2 and strictness
# $3, echoing combined output and rc into globals OUT and RC.
run_sut() {
  local dir="$1" ledger="$2" strict="${3:-}"
  local args=("$ledger")
  [ -n "$strict" ] && args+=("--strict")
  OUT="$(cd "$dir" && bash "$SUT" "${args[@]}" 2>&1)" && RC=0 || RC=$?
}

echo "== check-g204-ledger.sh behavior tests =="

# --- listed sites pass ------------------------------------------------------
T="$WORK/pass"; build_fixture "$T"
run_sut "$T" ledger.txt --strict
if [ "$RC" = "0" ] && grep -q "2 site(s) found" <<< "$OUT"; then
  pass "complete ledger passes --strict and counts both sites"
else
  fail "complete ledger passes --strict" "rc=$RC out=$OUT"
fi

# --- new site fails ---------------------------------------------------------
T="$WORK/newsite"; build_fixture "$T"
cat >> "$T/pkg/tools/git.go" <<'GO'

func runGitSecond() {
	cmd := exec.Command("git", "push")
	_ = cmd
}
GO
run_sut "$T" ledger.txt --strict
if [ "$RC" != "0" ] && grep -q "pkg/tools/git.go:11" <<< "$OUT"; then
  pass "new unlisted site fails --strict naming file:line"
else
  fail "new unlisted site fails --strict" "rc=$RC out=$OUT"
fi

# without --strict the same tree only reports
run_sut "$T" ledger.txt
if [ "$RC" = "0" ] && grep -q "1 missing" <<< "$OUT"; then
  pass "advisory mode (no --strict) reports missing site without failing"
else
  fail "advisory mode reports without failing" "rc=$RC out=$OUT"
fi

# --- moved line fails -------------------------------------------------------
T="$WORK/moved"; build_fixture "$T"
# insert one line before the git exec call, moving it from 6 to 8
sed -i '5i\
var movedPad int
' "$T/pkg/tools/git.go"
run_sut "$T" ledger.txt --strict
if [ "$RC" != "0" ] && grep -q "pkg/tools/git.go:7" <<< "$OUT" && grep -q "stale" <<< "$OUT"; then
  pass "moved site (line drift) fails --strict as missing+stale"
else
  fail "moved site fails --strict" "rc=$RC out=$OUT"
fi

# --- deleted site leaves stale entry ---------------------------------------
T="$WORK/deleted"; build_fixture "$T"
rm "$T/pkg/tools/git.go"
run_sut "$T" ledger.txt --strict
if [ "$RC" != "0" ] && grep -q "stale" <<< "$OUT" && grep -q "pkg/tools/git.go:6" <<< "$OUT"; then
  pass "deleted site's stale ledger entry fails --strict"
else
  fail "deleted site's stale entry fails --strict" "rc=$RC out=$OUT"
fi

# --- tests and testdata excluded -------------------------------------------
T="$WORK/exclusions"; build_fixture "$T"
# The *_test.go file (line 7) and testdata/generated.go both carry exec
# sites the sweep must NOT count; the ledger lists only the two production
# sites, so a tree that counted either would find 3+ sites and fail.
run_sut "$T" ledger.txt --strict
if [ "$RC" = "0" ] && grep -q "2 site(s) found" <<< "$OUT"; then
  pass "_test.go and testdata exec sites are excluded from the sweep"
else
  fail "_test.go and testdata excluded" "rc=$RC out=$OUT"
fi

# --- missing ledger file is a usage error ----------------------------------
T="$WORK/usage"; build_fixture "$T"
OUT="$(cd "$T" && bash "$SUT" no-such-ledger.txt 2>&1)" && RC=0 || RC=$?
if [ "$RC" = "2" ]; then
  pass "missing ledger file exits 2 (usage error)"
else
  fail "missing ledger file exits 2" "rc=$RC out=$OUT"
fi

# --- hostile file name cannot plant live markdown in the step summary -----
# A directory name carrying backtick/bracket/paren/angle-bracket bytes is a
# legal git path, and the exec-site ledger renders file:line paths into
# $GITHUB_STEP_SUMMARY. The renderer must escape them (console#25337) so the
# run Summary page shows the literal path instead of a live link.
T="$WORK/hostile"
mkdir -p "$T/scripts" "$T/pkg"
cp "$SUT" "$T/scripts/check-g204-ledger.sh"
cp "${SCRIPT_DIR}/lib_md_escape.sh" "$T/scripts/lib_md_escape.sh"
EVIL='weird`[n](evil.example)<b>'
mkdir -p "$T/pkg/$EVIL"
printf 'package p\nimport "os/exec"\nfunc f() { exec.Command("ls") }\n' > "$T/pkg/$EVIL/exec.go"
printf '# empty ledger\n' > "$T/ledger.txt"
OUT="$(cd "$T" && GITHUB_STEP_SUMMARY="$T/summary.md" bash scripts/check-g204-ledger.sh ledger.txt pkg --strict 2>&1)" && RC=0 || RC=$?
SUMMARY="$(cat "$T/summary.md" 2>/dev/null || true)"
if [ "$RC" = "1" ] \
  && grep -q 'weird&#96;&#91;n&#93;(evil.example)&lt;b&gt;/exec.go:3' <<< "$SUMMARY" \
  && ! grep -qF '`[n]' <<< "$SUMMARY"; then
  pass "hostile directory name renders escaped (no live link syntax in the summary)"
else
  fail "hostile directory name renders escaped" "rc=$RC summary=$SUMMARY"
fi

# --- sweep is computed once, not once per ledger entry (#26307) ------------
# The stale check and the total count must reuse one captured site list:
# piping find_exec_sites into grep -q per entry re-runs the whole find
# sweep per ledger line (~64 sweeps on the real tree; the mcp sibling
# fixed the same shape in kubestellar/kubestellar-mcp#1431). A source-shape
# count of every non-comment invocation keeps the sweep pinned at exactly
# two (the missing-site loop and the single capture) so the per-entry
# re-sweep cannot be reintroduced silently, which is how the two sibling
# copies diverged in the first place.
SWEEP_CALLS="$(grep -v '^[[:space:]]*#' "$SUT" | grep -v '^find_exec_sites()' | grep -c 'find_exec_sites')"
if [ "$SWEEP_CALLS" = "2" ]; then
  pass "find_exec_sites sweep runs exactly twice (missing loop + capture), not per entry"
else
  fail "sweep count pinned at 2" "found $SWEEP_CALLS invocation(s) in $SUT"
fi

echo ""
echo "check-g204-ledger: ${TESTS_PASSED}/${TESTS_RUN} passed, ${TESTS_FAILED} failed"
if [ "$TESTS_FAILED" -gt 0 ]; then
  exit 1
fi
exit 0
