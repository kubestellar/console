#!/bin/bash
# scripts/__tests__/knip-gate-membership.test.sh
#
# Membership + behavior tests for web/scripts/knip-gate.mjs, the dead-code
# ratchet (issue #25539, advisory phase).
#
# Why this suite exists: the gate is only as good as its own wiring. A gate
# whose devDependency floats silently changes its findings vocabulary; a gate
# whose knip.json scope shrinks stops looking at a tree; a gate whose baseline
# is a count can hide one new instance behind one fix. These tests pin all
# three the same way check-script-suite-wiring.test.sh pins its checker.
#
# What this pins (against a sandbox copy of web/, so the real tree is never
# mutated — the full knip run is expensive, so only the arms that need it
# run knip; the rest are file-shape assertions):
#   1. knip is an EXACT-pinned devDependency in web/package.json (a floating
#      bump changes what the gate says without anyone deciding it).
#   2. web/knip.json exists, keeps the adjudicated advisory scope
#      (files+dependencies rules on, export-level rules off), and keeps the
#      adjudicated project globs (src, netlify functions+edge, scripts, the
#      standalone e2e pipeline driver).
#   3. every ignoreDependencies entry names a dependency web/package.json
#      still declares (no phantom blind-spot rows).
#   4. web/scripts/knip-baseline.json parses, every entry carries a non-empty
#      finding AND reason, no duplicate findings, and the count field matches
#      the array length.
#   5. the gate itself runs green on the pristine tree (the 37-finding
#      baseline matches reality).
#   6. RED: a planted dead file fails the gate naming the file.
#   7. RED: a stale baseline entry fails the gate.
#   8. RED: a stale ignoreDependencies entry fails the gate.
#   9. RED: deleting knip.json fails the gate with exit 2.
#
# The full behavior arms (6-8) run the real knip against a sandbox copy, so
# this suite needs web/node_modules/knip present. It is wired into
# .github/workflows/pre-merge-gate.yml's "Repo scripts unit tests" step
# (bash scripts/__tests__/knip-gate-membership.test.sh), which runs after
# "Frontend install" has npm-ci'd web/ - the same review-time-runner pattern
# the script-suite-wiring ratchet (#25292) requires for every new suite.
#
# The GATE ITSELF (web/scripts/knip-gate.mjs) runs inside this suite's
# behavior arms; running it as a separate CI step is the follow-up decision
# once the baseline is empty (the advisory-to-blocking switch).
#
# Usage:
#   bash scripts/__tests__/knip-gate-membership.test.sh
#
# Requirements: bash 4+, node, python3, cp. No network beyond what knip's
# own static analysis needs (none: it reads the local tree only).

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WEB_ROOT="$REPO_ROOT/web"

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
  FAILURES="${FAILURES}
  ✗ $1
    $2"
  echo "  ✗ $1"
  echo "    $2"
}

echo "── knip-gate membership tests ──────────────────────────────"

# ── 1. knip exact-pinned ────────────────────────────────────────────────────
KNIP_SPEC="$(python3 - "$WEB_ROOT/package.json" <<'PYEOF'
import json, sys
pkg = json.load(open(sys.argv[1]))
print(pkg.get('devDependencies', {}).get('knip', ''))
PYEOF
)"
if [[ "$KNIP_SPEC" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  pass "knip is exact-pinned as a devDependency (${KNIP_SPEC})"
else
  fail "knip is exact-pinned as a devDependency" "spec reads '${KNIP_SPEC}' — a floating spec (^, ~, latest) can silently change the gate's findings vocabulary"
fi

KNIP_SCRIPT="$(python3 - "$WEB_ROOT/package.json" <<'PYEOF'
import json, sys
pkg = json.load(open(sys.argv[1]))
print(pkg.get('scripts', {}).get('knip:gate', ''))
PYEOF
)"
if [[ "$KNIP_SCRIPT" == *"knip-gate.mjs"* ]]; then
  pass "knip:gate npm script runs the gate script"
else
  fail "knip:gate npm script runs the gate script" "script reads '${KNIP_SCRIPT}'"
fi

# ── 2. knip.json keeps the adjudicated scope ────────────────────────────────
if [[ -f "$WEB_ROOT/knip.json" ]]; then
  pass "web/knip.json exists"
else
  fail "web/knip.json exists" "the gate requires the adjudicated config"
fi

SCOPE_OK="$(python3 - "$WEB_ROOT/knip.json" <<'PY'
import json, sys
try:
    cfg = json.load(open(sys.argv[1]))
except Exception as e:
    print(f"parse error: {e}"); sys.exit(0)
rules = cfg.get('rules', {})
project = cfg.get('project', [])
problems = []
# advisory phase: files + dependencies are the gated rules
if rules.get('files') not in ('warn', 'error'): problems.append("files rule off")
if rules.get('dependencies') not in ('warn', 'error'): problems.append("dependencies rule off")
# export-level findings stay scan-time
for r in ('exports', 'types', 'classMembers', 'enumMembers', 'duplicates'):
    if rules.get(r) not in ('off', None): problems.append(f"{r} rule on")
need_globs = [
    'src/**/*.{ts,tsx}',
    'netlify/functions/**/*.{ts,tsx}',
    'netlify/edge-functions/**/*.{ts,tsx}',
    'scripts/**/*.{mjs,ts}',
    # #26022: the 60 .mts function entrypoints are project files too
    # (micromatch does not match .mts under *.ts; without this glob the
    # netlify production graph is unreachable from any entry)
    'netlify/functions/**/*.mts',
]
for g in need_globs:
    if g not in project: problems.append(f"missing project glob {g}")
# #26022: the entry list must resolve the netlify production graph and
# must not carry the never-matching netlify.toml row (it sits at the
# repository root while knip runs from web/, so it matched nothing and
# knip printed a standing configuration hint about it on every run)
entry = cfg.get('entry', [])
if 'netlify/functions/*.mts' not in entry:
    problems.append("missing entry netlify/functions/*.mts")
if 'netlify.toml' in entry:
    problems.append("stale entry netlify.toml (never matched from web/ root)")
# test trees out of scope
ig = cfg.get('ignore', [])
for g in ('**/*.test.*', '**/__tests__/**', 'e2e/**'):
    if g not in ig: problems.append(f"missing ignore glob {g}")
print('; '.join(problems))
PY
)"
if [[ -z "$SCOPE_OK" ]]; then
  pass "knip.json keeps the adjudicated advisory scope (files+deps on, exports off, project globs intact)"
else
  fail "knip.json keeps the adjudicated advisory scope" "$SCOPE_OK"
fi

# ── 3. ignoreDependencies entries name declared deps ────────────────────────
STALE_IGNORES="$(python3 - "$WEB_ROOT/knip.json" "$WEB_ROOT/package.json" <<'PY'
import json, sys
cfg = json.load(open(sys.argv[1]))
pkg = json.load(open(sys.argv[2]))
declared = set(pkg.get('dependencies', {})) | set(pkg.get('devDependencies', {})) \
    | set(pkg.get('optionalDependencies', {})) | set(pkg.get('peerDependencies', {}))
print(' '.join(d for d in cfg.get('ignoreDependencies', []) if d not in declared))
PY
)"
if [[ -z "$STALE_IGNORES" ]]; then
  pass "every ignoreDependencies entry names a declared dependency"
else
  fail "every ignoreDependencies entry names a declared dependency" "stale: $STALE_IGNORES"
fi

# ── 4. baseline shape ───────────────────────────────────────────────────────
BASELINE_PROBLEMS="$(python3 - "$WEB_ROOT/scripts/knip-baseline.json" <<'PY'
import json, sys
try:
    b = json.load(open(sys.argv[1]))
except Exception as e:
    print(f"parse error: {e}"); sys.exit(0)
findings = b.get('findings', b if isinstance(b, list) else [])
problems = []
seen = set()
for e in findings:
    f = e.get('finding', '')
    r = e.get('reason', '')
    if not f: problems.append("entry with empty finding")
    if f in seen: problems.append(f"duplicate {f}")
    seen.add(f)
    if not r or r.strip() == '': problems.append(f"{f} has no reason")
    if 'TODO: record why' in r: problems.append(f"{f} carries a placeholder reason")
if b.get('count') != len(findings): problems.append("count field != array length")
print('; '.join(problems))
PY
)"
if [[ -z "$BASELINE_PROBLEMS" ]]; then
  pass "baseline entries all carry finding + reason, no duplicates, count matches"
else
  fail "baseline entries all carry finding + reason" "$BASELINE_PROBLEMS"
fi

# ── 5-9. behavior arms against a sandbox copy ───────────────────────────────
# Only run when web/node_modules/knip exists (CI has npm ci'd; a bare checkout
# still gets the file-shape arms above).
if [[ -x "$WEB_ROOT/node_modules/.bin/knip" ]]; then
  SANDBOX="$(mktemp -d)/web"
  mkdir -p "$(dirname "$SANDBOX")"
  # Copy the tree WITHOUT node_modules (symlink it instead: knip needs the
  # real modules but copying 800 packages is slow).
  cp -R "$WEB_ROOT" "$SANDBOX" 2>/dev/null
  rm -rf "$SANDBOX/node_modules"
  ln -s "$WEB_ROOT/node_modules" "$SANDBOX/node_modules"

  run_gate() { (cd "$SANDBOX" && node scripts/knip-gate.mjs "$@"); }

  # 5. pristine tree green
  OUT="$(run_gate 2>&1)"; RC=$?
  if [[ $RC -eq 0 ]]; then
    pass "gate runs green on the pristine tree"
  else
    fail "gate runs green on the pristine tree" "exit $RC: $(echo "$OUT" | head -3)"
  fi

  # 6. planted dead file fails, naming the file
  echo "export const orphanProbe = 1" > "$SANDBOX/src/lib/orphan-probe.test-not-a-test.ts"
  OUT="$(run_gate 2>&1)"; RC=$?
  if [[ $RC -ne 0 && "$OUT" == *"orphan-probe"* ]]; then
    pass "planted dead file fails the gate and names it"
  else
    fail "planted dead file fails the gate and names it" "exit $RC, output: $(echo "$OUT" | head -3)"
  fi
  rm -f "$SANDBOX/src/lib/orphan-probe.test-not-a-test.ts"

  # 7. stale baseline entry fails
  python3 - "$SANDBOX/scripts/knip-baseline.json" <<'PY'
import json, sys
p = sys.argv[1]
b = json.load(open(p))
b['findings'].append({"finding": "file:src/lib/gone-since-yesterday.ts", "reason": "fabricated stale entry (test arm)"})
b['count'] = len(b['findings'])
open(p, 'w').write(json.dumps(b, indent=2) + '\n')
PY
  OUT="$(run_gate 2>&1)"; RC=$?
  if [[ $RC -ne 0 && "$OUT" == *"gone-since-yesterday"* && "$OUT" == *"STALE"* ]]; then
    pass "stale baseline entry fails the gate"
  else
    fail "stale baseline entry fails the gate" "exit $RC, output: $(echo "$OUT" | head -3)"
  fi

  # 8. stale ignoreDependencies entry fails
  python3 - "$SANDBOX/knip.json" <<'PY'
import json, sys
p = sys.argv[1]
k = json.load(open(p))
k['ignoreDependencies'].append('a-dep-that-was-removed')
open(p, 'w').write(json.dumps(k, indent=2) + '\n')
PY
  OUT="$(run_gate 2>&1)"; RC=$?
  if [[ $RC -ne 0 && "$OUT" == *"a-dep-that-was-removed"* ]]; then
    pass "stale ignoreDependencies entry fails the gate"
  else
    fail "stale ignoreDependencies entry fails the gate" "exit $RC, output: $(echo "$OUT" | head -3)"
  fi

  # 9. deleted config fails loudly (exit 2, not a silent green)
  rm "$SANDBOX/knip.json"
  OUT="$(run_gate 2>&1)"; RC=$?
  if [[ $RC -eq 2 ]]; then
    pass "deleted knip.json fails the gate with exit 2"
  else
    fail "deleted knip.json fails the gate with exit 2" "exit $RC"
  fi

  rm -rf "$(dirname "$SANDBOX")"
else
  echo "  ⚠ web/node_modules/knip not installed — skipping behavior arms 5-9 (file-shape arms 1-4 ran)"
fi

echo ""
echo "──────────────────────────────────────────"
echo "  ${TESTS_PASSED} passed, ${TESTS_FAILED} failed (${TESTS_RUN} total)"
echo "──────────────────────────────────────────"
[ -n "$FAILURES" ] && echo "$FAILURES"
[ "$TESTS_FAILED" -eq 0 ]
