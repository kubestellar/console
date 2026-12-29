#!/bin/bash
# scripts/__tests__/theme-swatch-ratchet.test.sh
#
# Membership + behavior tests for web/scripts/theme-swatch-ratchet.mjs,
# the theme-aware inline-color ratchet (issue #26533, owner-approved
# option A — the #25695 aria-name shape applied to the theme-swatch
# class).
#
# What this pins (against a sandbox copy, so the real tree is never
# mutated):
#   1. the gate imports the SAME scanner Auto-QA runs
#      (scripts/theme-swatch-scan.mjs), so the two cannot drift apart;
#   2. the baseline parses, has a findings array whose count matches
#      its length, and every entry carries a non-empty reason;
#   3. gate mode passes on the pristine tree;
#   4. RED: a planted non-theme-aware inline color in the sandbox
#      fails gate mode naming file and line;
#   5. RED: a stale baseline entry fails gate mode;
#   6. --update rewrites the baseline from the tree; --report never
#      fails.
#
# Runner: bash, run from the repo root (the wiring ratchet requires
# every scripts/__tests__ suite to be named by a workflow; this suite
# is named in pre-merge-gate.yml beside the gate that runs it).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
GATE="$REPO_ROOT/web/scripts/theme-swatch-ratchet.mjs"
BASELINE="$REPO_ROOT/web/scripts/theme-swatch-baseline.json"

pass=0
fail=0
ok()   { echo "  PASS: $1"; pass=$((pass+1)); }
bad()  { echo "  FAIL: $1"; fail=$((fail+1)); }

echo "theme-swatch-ratchet membership tests"

# ── 1. the gate runs the repo's own scanner ──────────────────────────────────
if grep -q "theme-swatch-scan.mjs" "$GATE"; then
  ok "gate imports scripts/theme-swatch-scan.mjs (the Auto-QA detector)"
else
  bad "gate no longer imports scripts/theme-swatch-scan.mjs; it must run the same scanner Auto-QA runs (issue #26533)"
fi

# ── 2. baseline shape ────────────────────────────────────────────────────────
python3 - "$BASELINE" <<'PY'
import json, sys
try:
    with open(sys.argv[1]) as fh:
        data = json.load(fh)
except Exception as err:
    print(f"  FAIL: baseline does not parse: {err}")
    sys.exit(1)
findings = data.get("findings")
if not isinstance(findings, list):
    print("  FAIL: baseline has no findings array")
    sys.exit(1)
if data.get("count") != len(findings):
    print("  FAIL: baseline count does not match its findings length")
    sys.exit(1)
for entry in findings:
    if not entry.get("finding") or not entry.get("reason"):
        print("  FAIL: baseline entry missing finding or reason")
        sys.exit(1)
print("  PASS: baseline parses, count matches, every entry carries a reason")
PY

# ── 3. gate mode passes on the pristine tree ─────────────────────────────────
if node "$GATE" >/dev/null 2>&1; then
  ok "gate mode passes on the pristine tree"
else
  bad "gate mode fails on the pristine tree; regenerate the baseline with --update or fix the drift"
fi

# ── 4. RED: a planted non-theme-aware inline color fails gate mode ───────────
SANDBOX="$(mktemp -d)"
trap 'rm -rf "$SANDBOX"' EXIT
mkdir -p "$SANDBOX/web/scripts" "$SANDBOX/web/src/components/sandbox"
cp "$GATE" "$SANDBOX/web/scripts/theme-swatch-ratchet.mjs"
cp "$BASELINE" "$SANDBOX/web/scripts/theme-swatch-baseline.json"
mkdir -p "$SANDBOX/scripts"
cp "$REPO_ROOT/scripts/theme-swatch-scan.mjs" "$SANDBOX/scripts/theme-swatch-scan.mjs"
printf '<div className="p-2"><span style={{ color: "#ef4444" }}>3</span></div>\n' \
  > "$SANDBOX/web/src/components/sandbox/Planted.tsx"

if node "$SANDBOX/web/scripts/theme-swatch-ratchet.mjs" >"$SANDBOX/out" 2>&1; then
  bad "gate mode passed on a planted non-theme-aware inline color; the ratchet cannot detect its own class"
else
  if grep -q "components/sandbox/Planted.tsx:1:inline-color" "$SANDBOX/out"; then
    ok "RED: a planted non-theme-aware inline color fails gate mode naming file and line"
  else
    bad "RED failure output does not name the planted finding"
    sed -n '1,5p' "$SANDBOX/out" || true
  fi
fi

# ── 5. RED: a stale baseline entry fails gate mode ──────────────────────────
printf '{"count":1,"findings":[{"finding":"src/components/sandbox/Ghost.tsx:1:inline-color","reason":"stale"}]}\n' \
  > "$SANDBOX/web/scripts/theme-swatch-baseline.json"
rm -f "$SANDBOX/web/src/components/sandbox/Planted.tsx"
if node "$SANDBOX/web/scripts/theme-swatch-ratchet.mjs" >"$SANDBOX/out2" 2>&1; then
  bad "gate mode passed on a stale baseline entry; the ratchet does not tighten"
else
  if grep -q "STALE" "$SANDBOX/out2"; then
    ok "RED: a stale baseline entry fails gate mode"
  else
    bad "stale-entry failure does not say STALE"
    sed -n '1,5p' "$SANDBOX/out2" || true
  fi
fi

# ── 6. --report never fails; --update rewrites from the tree ─────────────────
cp "$BASELINE" "$SANDBOX/web/scripts/theme-swatch-baseline.json"
if node "$SANDBOX/web/scripts/theme-swatch-ratchet.mjs" --report >/dev/null 2>&1; then
  ok "--report never fails"
else
  bad "--report failed"
fi
node "$SANDBOX/web/scripts/theme-swatch-ratchet.mjs" --update >/dev/null 2>&1
if python3 -c "import json;json.load(open('$SANDBOX/web/scripts/theme-swatch-baseline.json'))" 2>/dev/null; then
  ok "--update rewrites a parseable baseline"
else
  bad "--update wrote an unparseable baseline"
fi

echo "theme-swatch-ratchet membership tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
