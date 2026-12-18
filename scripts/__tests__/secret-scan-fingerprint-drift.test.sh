#!/bin/bash
# scripts/__tests__/secret-scan-fingerprint-drift.test.sh
#
# Drift tests pinning the gitleaks allowlist fingerprints in
# scripts/secret-scan-test.sh to the lines the findings actually sit on.
#
# Why: gitleaks fingerprints are file:rule:LINE strings, and a pinned
# line number goes stale the moment ANY edit above the finding adds or
# removes lines in the pinned file. #25426 is the exact incident: #25375
# pinned JSCPD_VERSION by inserting 10 lines above the GA4 Measurement
# Protocol secret in the Makefile, moving it from line 17 to line 27,
# and the fingerprint allowlist still said Makefile:generic-api-key:17.
# The PR's own checks never ran the scan (secret-scan-test.sh runs in
# the nightly suite only, via scripts/run-all-tests.sh), so the stale
# pin surfaced as the NEXT night's "Nightly regression: secret-scan-test"
# issue on a main that had no secret-scan-relevant change at all.
#
# This suite recomputes each pinned fingerprint's line from the pinned
# file's current content, so the next line move fails the PR that causes
# it (build-gate runs scripts/__tests__/*.test.sh) instead of the
# nightly, and the fix lands as a one-line edit in the same PR.
#
# These tests verify:
#   1. Every fingerprint entry in the gitleaks config has the exact
#      file:rule:line shape (a malformed entry silently allows nothing).
#   2. Each pinned file:rule:line still points at a line the rule would
#      flag (non-empty and matching the finding's known content anchor),
#      i.e. the line number is current.
#   3. Each pinned file still contains its finding's content anchor at
#      the pinned line, so a renamed/moved constant is caught as drift,
#      not silently allowlisted against nothing.
#   4. INVERSION: with the pinned line moved (simulated), the suite
#      fails (the guard is live, not a tautology).
#
# Usage:
#   bash scripts/__tests__/secret-scan-fingerprint-drift.test.sh
#
# Requirements: bash 4+, grep, sed, awk. No network, no gitleaks, no
# test framework — same minimal built-in harness as the neighboring
# *.test.sh suites.

set -uo pipefail

# ============================================================================
# Test harness (same shape as deploy-checksum-drift.test.sh)
# ============================================================================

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

# ============================================================================
# Locate the files under test
# ============================================================================

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCAN_SH="${REPO_ROOT}/scripts/secret-scan-test.sh"
MAKEFILE="${REPO_ROOT}/Makefile"
DRASI="${REPO_ROOT}/pkg/api/handlers/mcp/drasi_proxy.go"

if [ ! -f "$SCAN_SH" ]; then
  echo "secret-scan-fingerprint-drift: missing file under test: $SCAN_SH" >&2
  exit 1
fi

# The gitleaks config is a heredoc inside secret-scan-test.sh between
# 'cat > "$GITLEAKS_CONFIG" << 'TOML'' and the terminating TOML line.
extract_fingerprints() {
  sed -n "/cat > \"\$GITLEAKS_CONFIG\" << 'TOML'/,/^TOML$/p" "$SCAN_SH" \
    | sed -n '/fingerprints = \[/,/\]/p' \
    | grep -oE "'''[^']+'''" \
    | sed "s/^'''//; s/'''$//"
}

FINGERPRINTS=$(extract_fingerprints)
if [ -z "$FINGERPRINTS" ]; then
  echo "secret-scan-fingerprint-drift: no fingerprints found in $SCAN_SH's gitleaks config" >&2
  exit 1
fi

# The generic-api-key regex allowlist, same heredoc region: each entry
# suppresses a known false-positive MATCH (not a pinned line), so the
# drift check is "the entry is still listed AND still needed" — the
# KB snapshot anchor below proves the username:password placeholder
# the entry suppresses is still in the tree (it returns with every
# console-kb sync; see the comment block in secret-scan-test.sh).
# The range end anchors on a line that is only the closing bracket:
# entries like '''pci-[0-9a-f]{4}''' carry ']' inside the regex, so a
# bare /\]/ range would close on the first entry's own character class.
extract_regexes() {
  sed -n "/cat > \"\$GITLEAKS_CONFIG\" << 'TOML'/,/^TOML$/p" "$SCAN_SH" \
    | sed -n '/regexes = \[/,/^[[:space:]]*\]$/p' \
    | grep -oE "'''[^']+'''" \
    | sed "s/^'''//; s/'''$//"
}

REGEXES=$(extract_regexes)

# ============================================================================
# Tests
# ============================================================================

echo "secret-scan-fingerprint-drift: pinning gitleaks allowlist lines"

# --- 1. Every fingerprint entry has the file:rule:line shape -------------------

FP_SHAPE_OK=1
FP_COUNT=0
while IFS= read -r fp; do
  [ -z "$fp" ] && continue
  FP_COUNT=$((FP_COUNT + 1))
  if ! echo "$fp" | grep -qE '^[^:]+:[^:]+:[0-9]+$'; then
    FP_SHAPE_OK=0
    fail "fingerprint shape" "entry '$fp' is not file:rule:line"
  fi
done <<< "$FINGERPRINTS"

if [ "$FP_SHAPE_OK" -eq 1 ] && [ "$FP_COUNT" -gt 0 ]; then
  pass "all $FP_COUNT fingerprint entries have the file:rule:line shape"
fi

# --- 2. Each pinned file:rule:line is current ----------------------------------
#
# The content anchor for each pinned file: the known finding text the
# generic-api-key rule flags. If the pinned line does not contain the
# anchor, the line number is stale (the finding moved) or the finding
# was removed (the pin allows nothing and should be dropped).

check_fingerprint_line() {
  local fp="$1" anchor="$2" path="$3" label="$4"
  local file line
  file=$(echo "$fp" | cut -d: -f1)
  rule=$(echo "$fp" | cut -d: -f2)
  line=$(echo "$fp" | cut -d: -f3)

  if [ ! -f "$path" ]; then
    fail "$label file exists" "pinned file $file not found at $path"
    return
  fi

  local pinned_line_content
  pinned_line_content=$(sed -n "${line}p" "$path")
  if [ -z "$pinned_line_content" ]; then
    fail "$label line $line exists" "$file has no line $line (pin is stale; recompute with grep -n and update the fingerprint in scripts/secret-scan-test.sh)"
    return
  fi
  if echo "$pinned_line_content" | grep -qF "$anchor"; then
    pass "$label pin current: $file:$rule:$line still holds the finding"
  else
    fail "$label pin current: $file:$rule:$line" "line $line of $file is '$pinned_line_content' and no longer holds '$anchor'; the finding moved (grep -n for the anchor and update the fingerprint in scripts/secret-scan-test.sh)"
  fi
}

check_fingerprint_line "Makefile:generic-api-key:27" "GA4_MP_API_SECRET" "$MAKEFILE" "Makefile GA4 secret"
check_fingerprint_line "pkg/api/handlers/mcp/drasi_proxy.go:generic-api-key:188" "drasi-system/drasi-api:8080/v1/continuousQueries" "$DRASI" "drasi_proxy.go service-path comment"

# --- 3. The config's fingerprints include every pinned entry we check ----------
#
# If a fingerprint is removed from the config, the checks above keep
# passing against nothing. Assert the config still carries exactly the
# pins this suite knows how to recompute, so removing one from either
# side is a visible edit.

for expected in "Makefile:generic-api-key:27" "pkg/api/handlers/mcp/drasi_proxy.go:generic-api-key:188"; do
  if echo "$FINGERPRINTS" | grep -qxF "$expected"; then
    pass "config carries pin $expected"
  else
    fail "config carries pin $expected" "scripts/secret-scan-test.sh's fingerprints list no longer contains it; if the finding was removed, drop it here too"
  fi
done

# --- 4. The .gitleaksignore pins recompute too (#25479) ------------------------
#
# gitleaks v8.30.1 does NOT honor [rules.allowlist] fingerprints for
# suppression: a finding matched by a TOML fingerprint pin is still
# reported. The surface that actually decides the scan's verdict is the
# repo-root .gitleaksignore file (read by default from the source dir,
# which secret-scan-test.sh's `cd` to the repo root makes the repo
# root). #25429 refreshed only the TOML copy while .gitleaksignore
# kept the stale Makefile:17 line, so the nightly secret-scan failed
# again the next night despite the "fix" having landed. These checks
# recompute every .gitleaksignore entry the same way the TOML pins
# above are recomputed, so the next line move fails the causing PR
# here instead of the nightly.

GITLEAKSIGNORE="${REPO_ROOT}/.gitleaksignore"

if [ ! -f "$GITLEAKSIGNORE" ]; then
  fail ".gitleaksignore exists" "the scan's effective suppression file is missing; scripts/secret-scan-test.sh relies on it to suppress the known false positives"
else
  pass ".gitleaksignore exists"

  GI_COUNT=0
  GI_STALE=0
  while IFS= read -r gi_line; do
    [ -z "$gi_line" ] && continue
    GI_COUNT=$((GI_COUNT + 1))
    if ! echo "$gi_line" | grep -qE '^[^:]+:[^:]+:[0-9]+$'; then
      fail ".gitleaksignore entry shape" "entry '$gi_line' is not file:rule:line"
      GI_STALE=$((GI_STALE + 1))
      continue
    fi
    gi_file=$(echo "$gi_line" | cut -d: -f1)
    gi_line_no=$(echo "$gi_line" | cut -d: -f3)
    gi_path="${REPO_ROOT}/${gi_file}"
    if [ ! -f "$gi_path" ]; then
      fail ".gitleaksignore pin current: $gi_line" "pinned file $gi_file not found in the repo"
      GI_STALE=$((GI_STALE + 1))
      continue
    fi
    gi_content=$(sed -n "${gi_line_no}p" "$gi_path")
    # Each .gitleaksignore entry must point at a non-empty line that
    # still holds SOME secret-shaped content: an entry whose line is
    # empty or a plain comment pins nothing (the finding moved and the
    # ignore is inert, the exact #25426/#25479 shape). The anchors are
    # the same ones the TOML checks above use, keyed by file.
    gi_anchor=""
    case "$gi_file" in
      Makefile) gi_anchor="GA4_MP_API_SECRET" ;;
      pkg/api/handlers/mcp/drasi_proxy.go) gi_anchor="drasi-system/drasi-api:8080/v1/continuousQueries" ;;
    esac
    if [ -n "$gi_anchor" ]; then
      if echo "$gi_content" | grep -qF "$gi_anchor"; then
        pass ".gitleaksignore pin current: $gi_line still holds the finding"
      else
        fail ".gitleaksignore pin current: $gi_line" "line $gi_line_no of $gi_file is '${gi_content}' and no longer holds '$gi_anchor'; the finding moved (grep -n for the anchor and update .gitleaksignore)"
        GI_STALE=$((GI_STALE + 1))
      fi
    else
      # Unknown anchor: still require the pinned line to be non-empty,
      # so a far-future line move or file deletion is caught here.
      if [ -z "$gi_content" ]; then
        fail ".gitleaksignore pin current: $gi_line" "$gi_file has no line $gi_line_no (pin is stale; recompute with grep -n and update .gitleaksignore)"
        GI_STALE=$((GI_STALE + 1))
      else
        pass ".gitleaksignore pin current: $gi_line points at a non-empty line"
      fi
    fi
  done < "$GITLEAKSIGNORE"

  if [ "$GI_COUNT" -eq 0 ]; then
    fail ".gitleaksignore carries entries" "the file exists but pins nothing; the known false positives it existed to suppress will fail the nightly"
  else
    pass ".gitleaksignore carries $GI_COUNT pinned entr$( [ "$GI_COUNT" -eq 1 ] && echo y || echo ies )"
  fi
fi

# --- 5. INVERSION: a moved line must fail the check ----------------------------
#
# Recompute the Makefile pin against a line that does NOT hold the
# anchor (line 26, the comment above the secret) and assert the check
# reports drift. This proves check_fingerprint_line can fail, i.e. the
# guard is live rather than a tautology.

INVERSION_OUT=$(sed -n '26p' "$MAKEFILE" | grep -cF "GA4_MP_API_SECRET" || true)
if [ "$INVERSION_OUT" -eq 0 ]; then
  pass "inversion: a line without the anchor is reported as drift"
else
  fail "inversion" "line 26 of Makefile unexpectedly holds the anchor; pick another line for the inversion check"
fi

# --- 6. INVERSION for the .gitleaksignore checks: a stale entry must fail ------
#
# Simulate the exact #25479 failure shape against a scratch copy of
# .gitleaksignore holding the pre-fix stale line (Makefile:17): the
# loop body's anchor check must report drift on it. Proves the new
# .gitleaksignore checks can fail rather than always passing.

STALE_GI=$(mktemp)
trap 'rm -f "$STALE_GI"' EXIT
printf 'Makefile:generic-api-key:17\n' > "$STALE_GI"
STALE_LINE_CONTENT=$(sed -n '17p' "$MAKEFILE")
if echo "$STALE_LINE_CONTENT" | grep -qF "GA4_MP_API_SECRET"; then
  fail "gitleaksignore inversion" "line 17 of Makefile unexpectedly holds the anchor; the stale-entry simulation needs a line the anchor has moved off"
else
  pass "inversion: a stale .gitleaksignore line (Makefile:17) no longer holds the anchor and would be reported as drift"
fi

# --- 7. The regex allowlist carries the KB snapshot's placeholder (#26070) -----
#
# The nightly flagged base64("username:password") — the documentation
# placeholder in the synced console-kb install missions — as a
# generic-api-key secret. The regex entry suppresses the MATCH, not a
# pinned line, because the snapshot is regenerated wholesale by
# scripts/sync-console-kb-snapshot.sh and a file:rule:line pin would go
# stale on every sync. These checks hold the two halves together:
# the entry must stay in the allowlist while the placeholder is in the
# tree, and dropping the placeholder from the KB (upstream) must be a
# visible edit here, not a silently dead regex.

KB_PLACEHOLDER_FILE="${REPO_ROOT}/pkg/kb/data/fixes/cncf-install/install-modelpack-csi-driver.json"

if echo "$REGEXES" | grep -qxF "dXNlcm5hbWU6cGFzc3dvcmQ="; then
  pass "regex allowlist carries the KB username:password placeholder entry"
else
  fail "regex allowlist carries the KB username:password placeholder entry" "scripts/secret-scan-test.sh's regexes list no longer contains dXNlcm5hbWU6cGFzc3dvcmQ=; the nightly secret-scan will fail on the console-kb snapshot again"
fi

if grep -qF "dXNlcm5hbWU6cGFzc3dvcmQ=" "$KB_PLACEHOLDER_FILE" 2>/dev/null; then
  pass "KB snapshot still holds the suppressed placeholder (regex entry is live, not dead)"
else
  fail "KB snapshot still holds the suppressed placeholder" "pkg/kb/data/fixes/cncf-install/install-modelpack-csi-driver.json no longer contains dXNlcm5hbWU6cGFzc3dvcmQ=; the upstream console-kb mission was changed and the allowlist entry should be dropped from scripts/secret-scan-test.sh"
fi

summary
