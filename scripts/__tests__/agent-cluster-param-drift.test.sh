#!/bin/bash
# scripts/__tests__/agent-cluster-param-drift.test.sh
#
# Drift test pinning the validation contract on kc-agent query-parameter
# read sites (issue #25916, owner-approved option A).
#
# Why: kube.ValidateKubeContext's own doc comment (pkg/agent/kube/
# validation.go) is repo-wide written policy - user-supplied cluster
# names MUST be validated "before they are used in exec.Command
# arguments, URL path construction, or kubeconfig context lookups
# (#7171, #7175)". The class has recurred eight times since May
# (#7171, #7175, #14238/#14259, #14471/#14473, #16162, #18337/#18341,
# #20597/#20600, the #25816 drasi series): a handler reads ?cluster=
# (or ?namespace=) straight from the query string and passes it to
# GetClient / a watch / a dynamic-client path with no named validator,
# while sibling handlers validate the identical parameter. Each fix
# landed per-site, and nothing failed CI when site N+1 appeared.
#
# The parity rule this suite enforces, the same shape as
# agent-route-parity-drift.test.sh (frontend paths vs registered
# routes) and check-g204-ledger.sh --strict (exec sites vs the G204
# ledger): every .Query().Get("cluster"|"namespace") read site in a
# non-test .go file under pkg/agent/ must sit in a function that also
# calls a named validator from the allowed set, or carry an entry in
# the exempt ledger (.github/agent-cluster-param-sites.txt) with a
# reason and a tracking issue.
#
# This catches two directions:
#   - a PR adds a NEW unvalidated query read with no ledger entry ->
#     fail at review time, before the parameter reaches GetClient
#   - a PR fixes a drifted function by ADDING the validator -> the
#     ledger entry goes stale and fails, so the ratchet only tightens
#
# Both read forms count: r.URL.Query().Get("cluster") and the aliased
# query.Get("cluster") after `query := r.URL.Query()` (the podlogs and
# custom-resources handlers use the alias).
#
# Usage:
#   bash scripts/__tests__/agent-cluster-param-drift.test.sh
#
# Requirements: bash 4+, grep, python3. No network, no Go install -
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
AGENT_DIR="${REPO_ROOT}/pkg/agent"
LEDGER="${REPO_ROOT}/.github/agent-cluster-param-sites.txt"
OUT="$(mktemp)"
trap 'rm -f "$OUT"' EXIT

echo ""
echo "kc-agent cluster/namespace query-param validation: read sites vs validators"
echo ""

# ── Case 1: the inputs exist ──
if [ -d "$AGENT_DIR" ]; then
  pass "agent tree exists: pkg/agent"
else
  fail "agent tree exists" "pkg/agent not found; update this suite's AGENT_DIR"
fi

if [ -f "$LEDGER" ]; then
  pass "exempt ledger exists: .github/agent-cluster-param-sites.txt"
else
  fail "exempt ledger exists" "ledger missing; create it (may be empty) so the parity rule has its exempt surface"
fi

# ── Cases 2-5: the parity verdict, computed in one python pass ──
# Walks every non-test .go file under pkg/agent/, splits it into
# top-level functions, records every cluster/namespace query-param read
# site per function, and classifies each function as validated (a named
# validator call in the same function) or not. Unvalidated functions
# must be ledgered; ledgered functions that gained a validator are
# stale; ledger entries naming nothing are orphans.
python3 - "$AGENT_DIR" "$LEDGER" "$OUT" <<'PYEOF'
import glob
import os
import re
import sys

agent_dir, ledger_path, out_path = sys.argv[1:4]

# Both read forms: the direct r.URL.Query().Get("cluster") and the
# aliased query.Get("cluster") after `query := r.URL.Query()`.
READ_SITE = re.compile(r'\.Get\("(?:cluster|namespace)"\)')
QUERY_BIND = re.compile(r':=\s*r\.URL\.Query\(\)')

# Named validators: the kube package's exported guards plus the
# helm-local mirror of the backend validateK8sName (server_helm.go).
VALIDATOR = re.compile(
    r'kube\.(?:ValidateKubeContext|ValidateDNS1123Label'
    r'|ValidateCRDIdentifier|ValidateCRDVersion|ValidateKubectlArgs'
    r'|ValidateSSEChannel)\('
    r'|validateHelmK8sName\('
)

COMMENT_LINE = re.compile(r'^\s*(?://|/\*|\*)')

def top_level_functions(text):
    """Yield (name, body) for each top-level func declaration."""
    lines = text.split('\n')
    i = 0
    n = len(lines)
    while i < n:
        m = re.match(r'^func\s+(?:\([^)]*\)\s+)?([A-Za-z0-9_]+)', lines[i])
        if m:
            name = m.group(1)
            body = [lines[i]]
            i += 1
            # The function ends at the first column-0 closing brace.
            while i < n and not lines[i].startswith('}'):
                body.append(lines[i])
                i += 1
            if i < n:
                body.append(lines[i])
            yield name, '\n'.join(body)
        else:
            i += 1

sites = {}      # 'file:function' -> {'file','function','reads':int,'lines':[..]}
repo_root = os.path.abspath(os.path.join(agent_dir, '..', '..'))
for path in sorted(glob.glob(os.path.join(agent_dir, '**', '*.go'), recursive=True)):
    if path.endswith('_test.go'):
        continue
    rel = os.path.relpath(path, repo_root)
    try:
        with open(path, encoding='utf-8') as fh:
            text = fh.read()
    except OSError:
        continue
    for name, body in top_level_functions(text):
        has_query_binding = bool(QUERY_BIND.search(body))
        read_lines = []
        blines = body.split('\n')
        for j, line in enumerate(blines):
            if COMMENT_LINE.match(line):
                continue
            if READ_SITE.search(line):
                # An aliased `query.Get(...)` only counts when the alias
                # was bound from r.URL.Query() in this same function.
                if '.Query().Get(' in line or has_query_binding:
                    read_lines.append(j + 1)
        if not read_lines:
            continue
        validated = bool(VALIDATOR.search(body))
        key = f'{rel}:{name}'
        sites[key] = {
            'file': rel,
            'function': name,
            'reads': len(read_lines),
            'lines': read_lines,
            'validated': validated,
        }

# Ledger: '<path:relative-to-repo>:<function> <reason...>'
ledger = {}
with open(ledger_path, encoding='utf-8') as fh:
    for line in fh:
        line = line.rstrip('\n')
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        parts = line.split(None, 1)
        ledger[parts[0]] = parts[1].strip() if len(parts) == 2 else ''

unvalidated = {k: v for k, v in sites.items() if not v['validated']}
drifted = {k: v for k, v in unvalidated.items() if k not in ledger}
exempt_ok = {k: v for k, v in unvalidated.items() if k in ledger and ledger[k]}
exempt_noreason = {k: v for k, v in unvalidated.items() if k in ledger and not ledger[k]}
stale = {k: v for k, v in sites.items() if v['validated'] and k in ledger}
orphans = {k for k in ledger if k not in sites}

report = []
report.append(f'function_count: {len(sites)}')
report.append(f'read_count: {sum(v["reads"] for v in sites.values())}')
report.append(f'validated_count: {len(sites) - len(unvalidated)}')
report.append(f'exempt_ok_count: {len(exempt_ok)}')
for section, items in (
    ('DRIFTED', drifted),
    ('EXEMPT_NOREASON', exempt_noreason),
    ('STALE', stale),
):
    for k in sorted(items):
        v = items[k]
        report.append(f'{section}\t{k}\tlines {",".join(map(str, v["lines"]))}')
for k in sorted(orphans):
    report.append(f'ORPHAN\t{k}\t(no function)')
with open(out_path, 'w', encoding='utf-8') as fh:
    fh.write('\n'.join(report) + '\n')
print(f'  extraction: {len(sites)} functions read cluster/namespace query '
      f'params ({sum(v["reads"] for v in sites.values())} reads), '
      f'{len(sites) - len(unvalidated)} validated, {len(ledger)} ledger entries')
PYEOF

FUNCTION_COUNT="$(awk -F': ' '/^function_count:/ {print $2}' "$OUT")"
READ_COUNT="$(awk -F': ' '/^read_count:/ {print $2}' "$OUT")"
VALIDATED_COUNT="$(awk -F': ' '/^validated_count:/ {print $2}' "$OUT")"
EXEMPT_OK_COUNT="$(awk -F': ' '/^exempt_ok_count:/ {print $2}' "$OUT")"

# ── Case 2: the extraction is plausible ──
if [ -n "$FUNCTION_COUNT" ] && [ "$FUNCTION_COUNT" -gt 20 ]; then
  pass "query-read function set is non-empty (${FUNCTION_COUNT} functions, ${READ_COUNT} reads)"
else
  fail "query-read function set" "extraction produced ${FUNCTION_COUNT:-nothing}; the extractor is stale"
fi

if [ -n "$VALIDATED_COUNT" ] && [ "$VALIDATED_COUNT" -ge 8 ]; then
  pass "validated function set is non-empty (${VALIDATED_COUNT} carry a named validator)"
else
  fail "validated function set" "only ${VALIDATED_COUNT:-0} functions validated; the validator matcher is stale"
fi

# ── Case 3: every query read is validated or exempt ──
DRIFTED_COUNT="$(awk -F"\t" '$1 == "DRIFTED" { n++ } END { print n+0 }' "$OUT")"
if [ "${DRIFTED_COUNT:-0}" -eq 0 ]; then
  pass "every cluster/namespace query read sits in a validated function or carries a ledger entry"
else
  DETAIL=""
  while IFS=$'\t' read -r _tag fn lines; do
    [ -z "${fn:-}" ] && continue
    DETAIL="${DETAIL}
    ${fn} (${lines})"
  done < <(awk -F"\t" '$1 == "DRIFTED" { print $1 "\t" $2 "\t" $3 }' "$OUT")
  fail "every cluster/namespace query read sits in a validated function or carries a ledger entry" \
    "function(s) read ?cluster=/?namespace= with no named validator in scope and no ledger entry:${DETAIL}
    Add kube.ValidateKubeContext (cluster) / kube.ValidateDNS1123Label (namespace) to the handler - the podlogs handler (pkg/agent/server_http_podlogs.go) is the reference pattern - or add '<file>:<function> <reason + tracking issue>' to .github/agent-cluster-param-sites.txt"
fi

# ── Case 4: ledger hygiene ──
if [ -n "$EXEMPT_OK_COUNT" ] && [ "$EXEMPT_OK_COUNT" -gt 0 ]; then
  pass "exempt ledger entries all carry a reason (${EXEMPT_OK_COUNT} known-unvalidated functions)"
else
  pass "exempt ledger is empty - every query read sits in a validated function"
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
  pass "no stale exempt entries (every ledgered function still lacks a validator)"
else
  fail "no stale exempt entries" \
    "the function(s) now carry a named validator but are still listed as exempt - remove them from the ledger: ${STALE_LIST}"
fi

ORPHAN_LIST="$(awk -F"\t" '$1 == "ORPHAN" { printf "%s ", $2 }' "$OUT")"
if [ -z "$ORPHAN_LIST" ]; then
  pass "no orphan ledger entries (every entry names a live query-read function)"
else
  fail "no orphan ledger entries" "ledger lists function(s) that no longer read cluster/namespace query params (renamed, moved or deleted): ${ORPHAN_LIST}"
fi

# ── Case 5 (self-test): the detector actually detects ──
# Run the same classifier on a synthetic module: an unvalidated read
# must be classified drifted, a validated one must not, a comment-only
# mention must be ignored, and the aliased query.Get form must count.
SELFTEST_DIR="$(mktemp -d)"
trap 'rm -rf "$SELFTEST_DIR" "$OUT"' EXIT
mkdir -p "$SELFTEST_DIR/pkg/agent"
cat > "$SELFTEST_DIR/pkg/agent/synthetic.go" <<'GOEOF'
package agent

import (
	"net/http"

	"github.com/kubestellar/console/pkg/agent/kube"
)

// A comment mentioning Query().Get("cluster") is prose, not a read.
func validatedHandler(w http.ResponseWriter, r *http.Request) {
	cluster := r.URL.Query().Get("cluster")
	if err := kube.ValidateKubeContext(cluster); err != nil {
		return
	}
	_ = cluster
}

func driftedHandler(w http.ResponseWriter, r *http.Request) {
	cluster := r.URL.Query().Get("cluster")
	_ = cluster
}

func aliasedHandler(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	namespace := query.Get("namespace")
	_ = namespace
}
GOEOF
mkdir -p "$SELFTEST_DIR/.github"
printf '# synthetic ledger\n' > "$SELFTEST_DIR/.github/agent-cluster-param-sites.txt"
SELFTEST_OUT="$(mktemp)"
python3 - "$SELFTEST_DIR/pkg/agent" "$SELFTEST_DIR/.github/agent-cluster-param-sites.txt" "$SELFTEST_OUT" <<'PYEOF'
import os
import re
import sys

agent_dir, ledger_path, out_path = sys.argv[1:4]

READ_SITE = re.compile(r'\.Get\("(?:cluster|namespace)"\)')
QUERY_BIND = re.compile(r':=\s*r\.URL\.Query\(\)')
VALIDATOR = re.compile(
    r'kube\.(?:ValidateKubeContext|ValidateDNS1123Label'
    r'|ValidateCRDIdentifier|ValidateCRDVersion|ValidateKubectlArgs'
    r'|ValidateSSEChannel)\('
    r'|validateHelmK8sName\('
)
COMMENT_LINE = re.compile(r'^\s*(?://|/\*|\*)')

def top_level_functions(text):
    lines = text.split('\n')
    i = 0
    n = len(lines)
    while i < n:
        m = re.match(r'^func\s+(?:\([^)]*\)\s+)?([A-Za-z0-9_]+)', lines[i])
        if m:
            name = m.group(1)
            body = [lines[i]]
            i += 1
            while i < n and not lines[i].startswith('}'):
                body.append(lines[i])
                i += 1
            if i < n:
                body.append(lines[i])
            yield name, '\n'.join(body)
        else:
            i += 1

results = {}
for path in sorted(os.listdir(agent_dir)):
    if not path.endswith('.go') or path.endswith('_test.go'):
        continue
    with open(os.path.join(agent_dir, path), encoding='utf-8') as fh:
        text = fh.read()
    for name, body in top_level_functions(text):
        has_query_binding = bool(QUERY_BIND.search(body))
        read = False
        for line in body.split('\n'):
            if COMMENT_LINE.match(line):
                continue
            if READ_SITE.search(line) and ('.Query().Get(' in line or has_query_binding):
                read = True
        if read:
            results[name] = bool(VALIDATOR.search(body))

print('validated_ok', results.get('validatedHandler'))
print('drifted_ok', results.get('driftedHandler'))
print('aliased_ok', results.get('aliasedHandler'))
names = {
    'validated_ok': 'validatedHandler',
    'drifted_ok': 'driftedHandler',
    'aliased_ok': 'aliasedHandler',
}
with open(out_path, 'w', encoding='utf-8') as fh:
    for key, handler in names.items():
        fh.write(f'{key} {results.get(handler)}\n')
PYEOF
if grep -q '^validated_ok True' "$SELFTEST_OUT" && grep -q '^drifted_ok False' "$SELFTEST_OUT" && grep -q '^aliased_ok False' "$SELFTEST_OUT"; then
  pass "self-test: unvalidated reads are detected, validated ones pass, comments ignored, aliased form counts"
else
  fail "self-test: unvalidated reads are detected, validated ones pass, comments ignored, aliased form counts" \
    "the classifier is vacuous; it would not catch a new unvalidated read: $(tr '\n' ' ' < "$SELFTEST_OUT")"
fi
rm -rf "$SELFTEST_DIR" "$SELFTEST_OUT"

summary
