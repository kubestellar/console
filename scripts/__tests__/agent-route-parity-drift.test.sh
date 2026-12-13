#!/bin/bash
# scripts/__tests__/agent-route-parity-drift.test.sh
#
# Drift test pinning route parity between the frontend's kc-agent call
# sites and the routes pkg/agent actually serves.
#
# Why: the pod-SA -> kc-agent migration (#7993 phases 4.5a/4.5b, PRs
# #8171 and #8173) swapped dozens of frontend fetch URLs from
# /api/mcp/* to ${LOCAL_AGENT_HTTP_URL}/* as "a pure frontend URL swap
# - no backend handler is deleted in this PR". The agent-side half
# never landed for eight of those paths: built from main, kc-agent
# answers 404 for /custom-resources, /slo-targets, /flatcar/nodes,
# /pod-network-stats, /pods/logs, /drasi/topology, /drasi/health and
# /drasi/pipelines, and git log -S finds no commit that ever
# registered any of them. Sixteen dashboard cards sit on those paths;
# two thirds of their fetchers treat the 404 as an empty list, so the
# cache records a SUCCESS and the card shows its "not installed"
# empty state on clusters where the software runs (issue #25816 has
# the full matrix and the live probe).
#
# The parity rule this suite enforces: every literal path the frontend
# appends to ${LOCAL_AGENT_HTTP_URL} must be a path pkg/agent/
# server_routes.go registers with mux.HandleFunc, or carry an entry in
# the exempt ledger (.github/agent-route-parity-exempt.txt) with a
# reason and a tracking issue. Prefix call sites (/clusters/${x}/health,
# /console-cr/${endpoint}) are matched by their literal head segment.
#
# This catches two directions:
#   - a PR adds a NEW agent call path with no agent route and no ledger
#     entry -> fail at review time, before it ships a dead card
#   - a PR fixes a drifted path by ADDING the agent route -> the ledger
#     entry goes stale and fails, so the ratchet only tightens
#
# The extractor skips comment-only lines (a doc comment mentioning
# ${LOCAL_AGENT_HTTP_URL}/ops/call in web/src/lib/runbooks/executor.ts
# is prose, not a call), and skips tests: only live call sites count.
#
# Usage:
#   bash scripts/__tests__/agent-route-parity-drift.test.sh
#
# Requirements: bash 4+, grep, python3. No network, no web/ install -
# same minimal built-in harness as the neighboring *.test.sh suites.

set -uo pipefail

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

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ROUTES_GO="${REPO_ROOT}/pkg/agent/server_routes.go"
WEB_SRC="${REPO_ROOT}/web/src"
LEDGER="${REPO_ROOT}/.github/agent-route-parity-exempt.txt"
OUT="$(mktemp)"
trap 'rm -f "$OUT"' EXIT

echo ""
echo "kc-agent route parity: frontend agent call paths vs server_routes.go"
echo ""

# ── Case 1: the inputs exist ──
if [ -f "$ROUTES_GO" ]; then
  pass "route table exists: pkg/agent/server_routes.go"
else
  fail "route table exists" "pkg/agent/server_routes.go moved or renamed; update this suite's ROUTES_GO"
fi

if [ -d "$WEB_SRC" ]; then
  pass "frontend tree exists: web/src"
else
  fail "frontend tree exists" "web/src not found; update this suite's WEB_SRC"
fi

if [ -f "$LEDGER" ]; then
  pass "exempt ledger exists: .github/agent-route-parity-exempt.txt"
else
  fail "exempt ledger exists" "ledger missing; create it (may be empty) so the parity rule has its exempt surface"
fi

# ── Case 2: the registered-route set is non-empty and includes controls ──
REGISTERED="$(grep -oP 'mux\.HandleFunc\("\K[^"]+' "$ROUTES_GO" 2>/dev/null | sort -u)"
if [ -n "$REGISTERED" ] && grep -qx "/pods" <<<"$REGISTERED"; then
  pass "registered route set is non-empty and includes /pods"
else
  fail "registered route set" "derivation produced nothing or lost /pods; the mux.HandleFunc grep pattern is stale"
fi

if grep -qx "/cilium-status" <<<"$REGISTERED"; then
  pass "registered route set includes a known status route (/cilium-status)"
else
  fail "registered route set" "lost /cilium-status; extraction is undercounting"
fi

# ── Cases 3-6: the parity verdict, computed in one python pass ──
# Extracts every ${LOCAL_AGENT_HTTP_URL}/<path> literal in live (non-
# comment, non-test) web/src code, then classifies each against the
# registered routes and the ledger. Output is a small human-readable
# report on stdout plus a machine-readable verdict file for the shell
# cases below (the shell never embeds the JSON in a string).
python3 - "$WEB_SRC" "$ROUTES_GO" "$LEDGER" "$OUT" <<'PYEOF'
import glob
import json
import re
import sys

web, routes_go, ledger_path, out_path = sys.argv[1:5]

# -- frontend call-path extraction ------------------------------------
AGENT_PATH = re.compile(r'LOCAL_AGENT_HTTP_URL\}/([a-zA-Z0-9/_-]+)')
COMMENT_LINE = re.compile(r'^\s*(\*|//|#)')

paths = {}
files = (
    glob.glob(f'{web}/**/*.ts', recursive=True)
    + glob.glob(f'{web}/**/*.tsx', recursive=True)
)
for f in sorted(files):
    if '/__tests__/' in f or '.test.' in f:
        continue
    try:
        with open(f, encoding='utf-8') as fh:
            lines = fh.readlines()
    except OSError:
        continue
    for i, line in enumerate(lines):
        if COMMENT_LINE.match(line):
            continue
        for m in AGENT_PATH.finditer(line):
            paths.setdefault('/' + m.group(1), set()).add(
                f.replace(web + '/', '') + ':' + str(i + 1)
            )

# -- registered-route extraction --------------------------------------
# The bare "/" catch-all (CORS preflight + http.NotFound for everything
# else) is deliberately dropped: counting it would mark every path
# "served" and make this suite vacuous. A path only counts as served
# when a real route (or a real prefix route) matches it.
registered = set()
with open(routes_go, encoding='utf-8') as fh:
    for m in re.finditer(r'mux\.HandleFunc\("([^"]+)"', fh.read()):
        if m.group(1) != '/':
            registered.add(m.group(1))

# -- ledger ------------------------------------------------------------
ledger = {}
with open(ledger_path, encoding='utf-8') as fh:
    for line in fh:
        line = line.rstrip('\n')
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        parts = line.split(None, 1)
        ledger[parts[0]] = parts[1].strip() if len(parts) == 2 else ''


def covered(path):
    """True when pkg/agent serves this path.

    Prefix call sites (a path ending in /, e.g. /console-cr/ when the
    code composes /console-cr/${segment}) count as served when some
    registered route extends the prefix with a literal segment
    (/console-cr/workloads). Go's ServeMux only dispatches subpaths to
    a handler when a trailing-slash subtree pattern is registered, so
    a prefix with no route beneath it is a dead call path.
    """
    if path in registered:
        return True
    if path.endswith('/'):
        return any(r.startswith(path) for r in registered)
    return any(r.endswith('/') and path.startswith(r) for r in registered)


drifted = sorted(p for p in paths if not covered(p) and p not in ledger)
exempt_ok = sorted(p for p in paths if not covered(p) and p in ledger and ledger[p])
exempt_noreason = sorted(p for p in paths if not covered(p) and p in ledger and not ledger[p])
stale = sorted(p for p in ledger if covered(p))
orphans = sorted(p for p in ledger if p not in paths)

report = []
report.append(f'frontend_count: {len(paths)}')
report.append(f'registered_count: {len(registered)}')
report.append(f'exempt_ok_count: {len(exempt_ok)}')
for section, items in (
    ('DRIFTED', drifted),
    ('EXEMPT_NOREASON', exempt_noreason),
    ('STALE', stale),
    ('ORPHAN', orphans),
):
    for p in items:
        callers = ', '.join(sorted(paths.get(p, ['(no frontend caller)'])))
        report.append(f'{section}\t{p}\t{callers}')
with open(out_path, 'w', encoding='utf-8') as fh:
    fh.write('\n'.join(report) + '\n')
print(f'  extraction: {len(paths)} frontend agent paths, '
      f'{len(registered)} registered routes, {len(ledger)} ledger entries')
PYEOF

FRONTEND_COUNT="$(awk -F': ' '/^frontend_count:/ {print $2}' "$OUT")"
EXEMPT_OK_COUNT="$(awk -F': ' '/^exempt_ok_count:/ {print $2}' "$OUT")"

# ── Case 3: the extraction is plausible ──
if [ -n "$FRONTEND_COUNT" ] && [ "$FRONTEND_COUNT" -gt 50 ]; then
  pass "frontend agent-path set is non-empty (${FRONTEND_COUNT} distinct paths)"
else
  fail "frontend agent-path set" "extraction produced ${FRONTEND_COUNT:-nothing}; the extractor is stale"
fi

# ── Case 4: every frontend agent path is registered or exempt ──
DRIFTED_COUNT="$(awk -F"\t" '$1 == "DRIFTED" { n++ } END { print n+0 }' "$OUT")"
if [ "${DRIFTED_COUNT:-0}" -eq 0 ]; then
  pass "every frontend agent path is registered or exempt"
else
  DETAIL=""
  while IFS=$'\t' read -r _tag p callers; do
    [ -z "${p:-}" ] && continue
    DETAIL="${DETAIL}
    ${p} <- ${callers}"
  done < <(awk -F"\t" '$1 == "DRIFTED" { print $1 "\t" $2 "\t" $3 }' "$OUT")
  fail "every frontend agent path is registered or exempt" \
    "frontend calls agent path(s) that pkg/agent/server_routes.go does not register and the exempt ledger does not list:${DETAIL}
    Add the route to pkg/agent/server_routes.go, or add '<path> <reason + tracking issue>' to .github/agent-route-parity-exempt.txt"
fi

# ── Case 5: ledger hygiene ──
# The ledger may legitimately be EMPTY (every known-drifted path of
# issue #25816 was registered in pkg/agent/server_routes.go, closing the
# issue): an empty ledger is the goal state, not a parser failure. What
# must never happen is an entry WITHOUT reason text - that fails below.
if [ -n "$EXEMPT_OK_COUNT" ] && [ "$EXEMPT_OK_COUNT" -gt 0 ]; then
  pass "exempt ledger entries all carry a reason (${EXEMPT_OK_COUNT} known-drifted paths)"
else
  pass "exempt ledger is empty - every frontend agent path is registered (issue #25816 goal state)"
fi

NOREASON_COUNT="$(awk -F"\t" '$1 == "EXEMPT_NOREASON" { n++ } END { print n+0 }' "$OUT")"
if [ "${NOREASON_COUNT:-0}" -eq 0 ]; then
  pass "no exempt entry lacks a reason"
else
  fail "no exempt entry lacks a reason" \
    "entry(ies) without reason text: $(awk -F"\t" '$1 == "EXEMPT_NOREASON" { printf "%s ", $2 }' "$OUT")"
fi

STALE_LIST="$(awk -F"\t" '$1 == "STALE" { printf "%s ", $2 }' "$OUT")"
if [ -z "$STALE_LIST" ]; then
  pass "no stale exempt entries (every ledger path is still unregistered)"
else
  fail "no stale exempt entries" \
    "the agent now registers path(s) still listed as exempt - remove them from the ledger: ${STALE_LIST}"
fi

ORPHAN_LIST="$(awk -F"\t" '$1 == "ORPHAN" { printf "%s ", $2 }' "$OUT")"
if [ -z "$ORPHAN_LIST" ]; then
  pass "no orphan ledger entries (every ledger path has a frontend caller)"
else
  fail "no orphan ledger entries" "ledger lists path(s) no live frontend code calls: ${ORPHAN_LIST}"
fi

# ── Case 6 (self-test): the detector actually detects ──
# Run the same coverage logic on a synthetic registry: an unregistered,
# unlisted path must be classified as drifted, a registered one must
# not, and a comment-only mention must be ignored.
SELFTEST="$(python3 - <<'PYEOF'
import json

registered = {'/pods', '/prefix/'}
lines = [
    'fetch(`${LOCAL_AGENT_HTTP_URL}/pods?x=1`)',          # registered
    'fetch(`${LOCAL_AGENT_HTTP_URL}/brand-new-endpoint`)',  # drifted
    ' * prose about `${LOCAL_AGENT_HTTP_URL}/ops/call`',    # comment: ignored
    'fetch(`${LOCAL_AGENT_HTTP_URL}/prefix/thing`)',        # prefix-served
]
import re
AGENT_PATH = re.compile(r'LOCAL_AGENT_HTTP_URL\}/([a-zA-Z0-9/_-]+)')
COMMENT_LINE = re.compile(r'^\s*(\*|//|#)')


def covered(path, registered):
    if path in registered:
        return True
    if path.endswith('/'):
        return any(r.startswith(path) for r in registered)
    return any(r.endswith('/') and path.startswith(r) for r in registered)


found = set()
for line in lines:
    if COMMENT_LINE.match(line):
        continue
    for m in AGENT_PATH.finditer(line):
        found.add('/' + m.group(1))
drifted = sorted(p for p in found if not covered(p, registered))
print(json.dumps({
    'drift_ok': drifted == ['/brand-new-endpoint'],
    'comment_ignored': '/ops/call' not in found,
    'prefix_ok': '/prefix/thing' in found and '/prefix/thing' not in drifted,
}))
PYEOF
)"
SELF_OK="$(python3 -c "import json,sys; d=json.loads(sys.argv[1]); print('yes' if d['drift_ok'] and d['comment_ignored'] and d['prefix_ok'] else 'no')" "$SELFTEST")"
if [ "$SELF_OK" = "yes" ]; then
  pass "self-test: unregistered paths are detected, comments ignored, prefixes served"
else
  fail "self-test: unregistered paths are detected, comments ignored, prefixes served" "the matcher is vacuous; it would not catch a new drifted path"
fi

summary
