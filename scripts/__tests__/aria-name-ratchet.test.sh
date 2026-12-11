#!/bin/bash
# scripts/__tests__/aria-name-ratchet.test.sh
#
# Membership + behavior tests for web/scripts/aria-name-ratchet.mjs,
# the accessible-name ratchet (issue #25695, owner-approved option A).
#
# Why this suite exists: the gate is only as good as its own wiring. A
# ratchet whose baseline silently changes vocabulary, whose scanner
# import breaks, or whose modes drift is a guard that guards nothing.
# These tests pin the gate's contract the same way
# knip-gate-membership.test.sh pins its checker.
#
# What this pins (against a sandbox copy, so the real tree is never
# mutated):
#   1. the gate imports the SAME scanner Auto-QA runs
#      (scripts/aria-a11y-scan.mjs), so the two cannot drift apart;
#   2. the baseline parses, has a findings array whose count matches
#      its length, and every entry carries a non-empty reason;
#   3. gate mode passes on the pristine tree;
#   4. RED: a planted unnamed control in the sandbox fails gate mode
#      naming file and line;
#   5. RED: a stale baseline entry fails gate mode;
#   6. --update rewrites the baseline from the tree; --report never
#      fails.
#
# Runner: bash, run from the repo root (the wiring ratchet requires
# every scripts/__tests__ suite to be named by a workflow; this suite
# is named in pre-merge-gate.yml beside the gate that runs it).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
GATE="$REPO_ROOT/web/scripts/aria-name-ratchet.mjs"
BASELINE="$REPO_ROOT/web/scripts/aria-name-baseline.json"

pass=0
fail=0
ok()   { echo "  PASS: $1"; pass=$((pass+1)); }
bad()  { echo "  FAIL: $1"; fail=$((fail+1)); }

echo "aria-name-ratchet membership tests"

# ── 1. the gate runs the repo's own scanner ──────────────────────────────────
if grep -q "aria-a11y-scan.mjs" "$GATE"; then
  ok "gate imports scripts/aria-a11y-scan.mjs (the Auto-QA detector)"
else
  bad "gate no longer imports scripts/aria-a11y-scan.mjs; it must run the same scanner Auto-QA runs (issue #25695)"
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

# ── 4. RED: a planted unnamed control fails gate mode ────────────────────────
SANDBOX="$(mktemp -d)"
trap 'rm -rf "$SANDBOX"' EXIT
mkdir -p "$SANDBOX/web/scripts" "$SANDBOX/web/src/components/sandbox"
cp "$GATE" "$SANDBOX/web/scripts/aria-name-ratchet.mjs"
cp "$BASELINE" "$SANDBOX/web/scripts/aria-name-baseline.json"
mkdir -p "$SANDBOX/scripts"
cp "$REPO_ROOT/scripts/aria-a11y-scan.mjs" "$SANDBOX/scripts/aria-a11y-scan.mjs"
printf '<button type="button"><X /></button>\n' \
  > "$SANDBOX/web/src/components/sandbox/Planted.tsx"

if node "$SANDBOX/web/scripts/aria-name-ratchet.mjs" >"$SANDBOX/out" 2>&1; then
  bad "gate mode passed on a planted unnamed control; the ratchet cannot detect its own class"
else
  if grep -q "components/sandbox/Planted.tsx:1:button-name" "$SANDBOX/out"; then
    ok "RED: a planted unnamed control fails gate mode naming file and line"
  else
    bad "RED failure output does not name the planted finding"
    sed -n '1,5p' "$SANDBOX/out" || true
  fi
fi

# ── 5. RED: a stale baseline entry fails gate mode ──────────────────────────
printf '{"count":1,"findings":[{"finding":"src/components/sandbox/Ghost.tsx:1:button-name","reason":"stale"}]}\n' \
  > "$SANDBOX/web/scripts/aria-name-baseline.json"
rm -f "$SANDBOX/web/src/components/sandbox/Planted.tsx"
if node "$SANDBOX/web/scripts/aria-name-ratchet.mjs" >"$SANDBOX/out2" 2>&1; then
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
cp "$BASELINE" "$SANDBOX/web/scripts/aria-name-baseline.json"
if node "$SANDBOX/web/scripts/aria-name-ratchet.mjs" --report >/dev/null 2>&1; then
  ok "--report never fails"
else
  bad "--report failed"
fi
node "$SANDBOX/web/scripts/aria-name-ratchet.mjs" --update >/dev/null 2>&1
if python3 -c "import json;json.load(open('$SANDBOX/web/scripts/aria-name-baseline.json'))" 2>/dev/null; then
  ok "--update rewrites a parseable baseline"
else
  bad "--update wrote an unparseable baseline"
fi

echo "aria-name-ratchet membership tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
