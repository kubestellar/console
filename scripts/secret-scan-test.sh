#!/bin/bash
# Secret scanning — detects leaked secrets, API keys, tokens, and credentials
# in source code using gitleaks.
#
# Usage:
#   ./scripts/secret-scan-test.sh              # Scan working tree
#   ./scripts/secret-scan-test.sh --git        # Scan full git history
#
# Prerequisites:
#   - gitleaks will be auto-installed if missing (brew install gitleaks)
#
# Output:
#   /tmp/secret-scan-report.json               — full JSON findings
#   /tmp/secret-scan-summary.md                — human-readable summary
#
# Exit code:
#   0 — no secrets found
#   1 — secrets detected
#   2+ — scanner execution error (missing binary, crash, bad config, etc.)

set -euo pipefail

cd "$(dirname "$0")/.."

# ============================================================================
# Colors & argument parsing
# ============================================================================

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m'

SCAN_GIT_HISTORY=""
for arg in "$@"; do
  case "$arg" in
    --git) SCAN_GIT_HISTORY="1" ;;
  esac
done

REPORT_JSON="/tmp/secret-scan-report.json"
REPORT_MD="/tmp/secret-scan-summary.md"

echo -e "${BOLD}═══════════════════════════════════════════════════${NC}"
echo -e "${BOLD}  Secret Scanning (gitleaks)${NC}"
echo -e "${BOLD}═══════════════════════════════════════════════════${NC}"
echo ""

# ============================================================================
# Prerequisites
# ============================================================================

if ! command -v gitleaks &>/dev/null; then
  echo -e "${YELLOW}Installing gitleaks...${NC}"
  if command -v brew &>/dev/null; then
    brew install gitleaks
  elif command -v go &>/dev/null; then
    go install github.com/zricethezav/gitleaks/v8@v8.30.1
    # go install places binaries in GOPATH/bin which may not be on PATH
    export PATH="$(go env GOPATH)/bin:$PATH"
  else
    echo -e "${RED}ERROR: Cannot install gitleaks — install manually: brew install gitleaks${NC}"
    exit 1
  fi
  if ! command -v gitleaks &>/dev/null; then
    echo -e "${RED}ERROR: gitleaks installation failed — binary not found after install${NC}"
    exit 1
  fi
fi

# ============================================================================
# Create custom config to reduce false positives
# ============================================================================

GITLEAKS_CONFIG=$(mktemp)
GITLEAKS_STDERR=$(mktemp)
trap 'rm -f "$GITLEAKS_CONFIG" "$GITLEAKS_STDERR"' EXIT

cat > "$GITLEAKS_CONFIG" << 'TOML'
title = "KubeStellar Console gitleaks config"

# Extend the default ruleset
[extend]
useDefault = true

# Allowlist paths that are expected to contain example/test secrets
[allowlist]
  paths = [
    '''\.env$''',
    '''\.env\.local$''',
    '''\.env\.example$''',
    '''\.env\.template$''',
    '''\.env\.\w+\.local$''',
    '''web/e2e/''',
    '''pkg/test/''',
    '''vendor/''',
    '''node_modules/''',
    '''test-results/''',
    '''web/dist/''',
    '''\.github/''',
    '''_test\.go$''',
    '''_fuzz_test\.go$''',
    '''__tests__/''',
    '''\.test\.(ts|tsx)$''',
    '''\.spec\.(ts|tsx)$''',
    # Generated vitest logs from unit-test.sh (web/vitest-output.log and the
    # per-shard web/vitest-shard-output.log) are gitignored via *.log but present
    # in the working tree during the nightly run; they echo fake JWT fixtures
    # from test output (#24652). Scoped to these files so SCAN_GIT_HISTORY still
    # covers any .log committed to history.
    '''web/vitest(-shard)?-output\.log$''',
  ]
  description = "Ignore test fixtures, examples, vendor, and CI docs"

# PCI vendor IDs (15b3=Mellanox, 10de=NVIDIA) flagged as generic-api-key
# Port numbers and URL paths in comments flagged as generic-api-key
# GA4 Measurement Protocol API secret (non-sensitive, client-side analytics)
# Base64("username:password") — the canonical Docker registry-auth
# documentation placeholder. The committed console-kb snapshot ships install
# missions whose YAML examples show how to format registryAuths entries
# (pkg/kb/data/fixes/cncf-install/install-modelpack-csi-driver.json:15,
# synced from kubestellar/console-kb by scripts/sync-console-kb-snapshot.sh;
# gitleaks flags the base64 of the literal username:password documentation
# string as generic-api-key). Suppressed by regex, not a fingerprint: the
# snapshot is regenerated wholesale by the sync script, so a pinned
# file:rule:line would go stale on every sync.
# The fingerprints pin file:rule:LINE and go stale when a pinned file
# gains or loses lines above a finding (#25426: pinning JSCPD_VERSION in
# #25375 moved the GA4 secret from Makefile line 17 to 27 and the next
# nightly failed). scripts/__tests__/secret-scan-fingerprint-drift.test.sh
# recomputes each line on every run, so the next move fails the PR that
# causes it instead of the nightly.
[[rules]]
  id = "generic-api-key"
  description = "Generic API Key"
  [rules.allowlist]
    regexTarget = "match"
    regexes = [
      '''pci-[0-9a-f]{4}''',
      '''8080/v1/continuousQueries''',
      '''dXNlcm5hbWU6cGFzc3dvcmQ=''',
    ]
    fingerprints = [
      '''Makefile:generic-api-key:27''',
      '''pkg/api/handlers/mcp/drasi_proxy.go:generic-api-key:188''',
    ]
TOML

# ============================================================================
# Run gitleaks
# ============================================================================

GITLEAKS_EXIT=0

if [ -n "$SCAN_GIT_HISTORY" ]; then
  echo -e "${DIM}Scanning full git history (this may take a while)...${NC}"
  gitleaks detect \
    --config="$GITLEAKS_CONFIG" \
    --report-format=json \
    --report-path="$REPORT_JSON" \
    --verbose 2>"$GITLEAKS_STDERR" || GITLEAKS_EXIT=$?
else
  echo -e "${DIM}Scanning working tree...${NC}"
  gitleaks detect \
    --config="$GITLEAKS_CONFIG" \
    --report-format=json \
    --report-path="$REPORT_JSON" \
    --no-git \
    --verbose 2>"$GITLEAKS_STDERR" || GITLEAKS_EXIT=$?
fi

# Exit code 1 means leaks were found (expected); exit code >1 means execution error
if [ "$GITLEAKS_EXIT" -gt 1 ]; then
  echo -e "${RED}ERROR: gitleaks failed to execute (exit code ${GITLEAKS_EXIT})${NC}"
  if [ -s "$GITLEAKS_STDERR" ]; then
    echo -e "${RED}Scanner output:${NC}"
    cat "$GITLEAKS_STDERR" >&2
  fi
  exit "$GITLEAKS_EXIT"
fi

echo ""

# ============================================================================
# Parse results
# ============================================================================

FINDING_COUNT=0

if [ -f "$REPORT_JSON" ]; then
  FINDING_COUNT=$(python3 -c "
import json
try:
    with open('$REPORT_JSON') as f:
        data = json.load(f)
    print(len(data) if isinstance(data, list) else 0)
except Exception:
    print(0)
" 2>/dev/null || echo "0")
fi

# ============================================================================
# Print results
# ============================================================================

if [ "$FINDING_COUNT" -eq 0 ]; then
  echo -e "  ${GREEN}✓ No secrets detected${NC}"
else
  echo -e "  ${RED}❌ ${FINDING_COUNT} potential secret(s) found${NC}"
  echo ""

  # Show details of each finding
  python3 -c "
import json
with open('$REPORT_JSON') as f:
    data = json.load(f)
if not isinstance(data, list):
    data = []
for i, finding in enumerate(data[:15]):
    rule = finding.get('RuleID', 'unknown')
    fpath = finding.get('File', '?')
    line = finding.get('StartLine', '?')
    desc = finding.get('Description', rule)
    print(f'  ❌ {fpath}:{line}  {desc} ({rule})')
if len(data) > 15:
    print(f'  ... and {len(data) - 15} more (see full report)')
" 2>/dev/null || true
fi

echo ""

# ============================================================================
# Generate Markdown summary
# ============================================================================

cat > "$REPORT_MD" << EOF
# Secret Scanning Report (gitleaks)

**Date:** $(date -u +%Y-%m-%dT%H:%M:%SZ)
**Mode:** $([ -n "$SCAN_GIT_HISTORY" ] && echo "Git history" || echo "Working tree")

## Summary

| Metric | Count |
|--------|-------|
| Secrets found | ${FINDING_COUNT} |

**Status:** $([ "$FINDING_COUNT" -eq 0 ] && echo "PASS" || echo "FAIL")
EOF

if [ -f "$REPORT_JSON" ] && [ "$FINDING_COUNT" -gt 0 ]; then
  python3 -c "
import json
with open('$REPORT_JSON') as f:
    data = json.load(f)
if not isinstance(data, list):
    data = []
print()
print('### Findings')
print()
for finding in data:
    rule = finding.get('RuleID', 'unknown')
    fpath = finding.get('File', '?')
    line = finding.get('StartLine', '?')
    desc = finding.get('Description', rule)
    print(f'- \`{fpath}:{line}\` — {desc} ({rule})')
" >> "$REPORT_MD" 2>/dev/null || true
fi

# ============================================================================
# Report locations & exit
# ============================================================================

echo "Reports:"
echo "  JSON:     $REPORT_JSON"
echo "  Summary:  $REPORT_MD"

if [ "$FINDING_COUNT" -gt 0 ]; then
  exit 1
fi
exit 0
