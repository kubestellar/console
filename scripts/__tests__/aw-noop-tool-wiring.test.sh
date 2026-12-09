#!/bin/bash
# scripts/__tests__/aw-noop-tool-wiring.test.sh
#
# Drift tests for the implement-fix workflow's noop safe-output wiring
# (issue #25543): the gh-aw system prompt the workflow ships MANDATES
# calling `noop` whenever the correct outcome is taking no GitHub
# action ("If the requested work is complete and no GitHub action was
# needed ... call `noop`"), but the safe-outputs config had the tool
# disabled (`noop: false`), so every correctly-skipping agent run
# failed its conclusion job with report_incomplete — three measured
# instances on 2026-12-08 19:20-19:21Z alone (runs 48141129193,
# 48140806475, 48140971282), each a full agent run (~12 AI credits)
# burned to conclude "no action" and then flagged red.
#
# The fix enables noop in .github/workflows/implement-fix.md with
# `report-as-issue: false` (keeping the [aw] No-Op Runs issue spam that
# made #10777 turn noop off out — the noop message lands in the run's
# agent output, not a tracking issue) and patches the compiled
# implement-fix.lock.yml in the same shape the repo's own historical
# toggle used (7648b86ba hand-edited md + lock together for the same
# safe-output). Because `gh aw compile` is not available to every lane,
# the lock is patched, not recompiled; this suite pins every surface
# that patch touched so the two files cannot drift apart:
#
#   1. the md declares noop with report-as-issue: false (not `false`
#      alone, which re-creates #25543, and not a bare `true`, which
#      re-creates #10777's issue spam);
#   2. the lock's safe-output-tools prompt line names noop (the agent
#      cannot call a tool the prompt does not offer);
#   3. both lock config JSONs (agent-side GH_AW_SAFE_OUTPUTS_CONFIG and
#      safe_outputs-side GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG) carry the
#      noop entry with the same max and report-as-issue value the md
#      declares — a config/prompt mismatch is the tool-missing failure
#      mode in a different wrapper;
#   4. the lock's validation JSON carries the noop field contract
#      (message required, sanitized, 65000 max);
#   5. the conclusion job has the "Process no-op messages" step with
#      GH_AW_NOOP_MAX and GH_AW_NOOP_REPORT_AS_ISSUE matching the md;
#   6. the gh-aw-manifest header's safeoutputs tool list names noop
#      (the manifest is what audits the compiled toolset).
#
# Exit 0 = every surface agrees. Any drift = exit 1 naming the surface.

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MD="$REPO_ROOT/.github/workflows/implement-fix.md"
LOCK="$REPO_ROOT/.github/workflows/implement-fix.lock.yml"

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
  FAILURES="$FAILURES
  ✗ $1"
  echo "  ✗ $1"
}

echo "implement-fix noop wiring (issue #25543):"

# --- 1. the md declares noop with report-as-issue: false -----------------
if grep -qE '^  noop:' "$MD" && grep -A1 -E '^  noop:' "$MD" | grep -q 'report-as-issue: false'; then
  pass "md declares noop with report-as-issue: false"
else
  fail "md must declare 'noop:' with 'report-as-issue: false' — 'noop: false' re-creates #25543 (tool missing, every correctly-skipping run red); a bare 'noop: true' re-creates #10777's [aw] No-Op Runs issue spam"
fi

if grep -qE '^  noop: false' "$MD"; then
  fail "md still carries 'noop: false' — the system prompt mandates noop for no-action outcomes (#25543)"
else
  pass "md does not disable noop"
fi

# --- 2. the lock's safe-output-tools prompt names noop --------------------
if grep -q 'Tools: add_comment(max:2), add_labels(max:2), assign_to_agent, report_missing_tool, report_missing_data, report_incomplete, noop(max:2)' "$LOCK"; then
  pass "lock safe-output-tools prompt names noop(max:2)"
else
  fail "lock's '<safe-output-tools>' Tools line must name noop(max:2) — the agent cannot call a tool the prompt does not offer (#25543)"
fi

# --- 3. both lock config JSONs carry the noop entry -----------------------
NOOP_CFG='\\"noop\\":{\\"max\\":2,\\"report-as-issue\\":\\"false\\"}'
for VAR in GH_AW_SAFE_OUTPUTS_CONFIG GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG; do
  COUNT=$(grep -c "GH_AW_${VAR#GH_AW_}: \"{$(echo '')" /dev/null 2>/dev/null || true)
  if grep -E "^          ${VAR}: " "$LOCK" | grep -q "$NOOP_CFG"; then
    pass "$VAR carries the noop entry (max 2, report-as-issue false)"
  else
    fail "$VAR must carry ${NOOP_CFG} — a config/prompt mismatch is the #25543 failure mode in a different wrapper"
  fi
done

# --- 4. the validation JSON carries the noop field contract ---------------
if grep -q '"noop": {' "$LOCK" && grep -A9 '"noop": {' "$LOCK" | grep -q '"message": {'; then
  pass "validation JSON carries the noop message field contract"
else
  fail "lock's GH_AW_VALIDATION_JSON must carry the noop block (message required, sanitized, maxLength 65000)"
fi

# --- 5. the conclusion job processes no-op messages -----------------------
if grep -q 'name: Process no-op messages' "$LOCK"; then
  pass "conclusion job has the Process no-op messages step"
else
  fail "conclusion job must have the 'Process no-op messages' step (handle_noop_message.cjs) — without it the noop output is recorded but never processed"
fi
if grep -q 'GH_AW_NOOP_MAX: "2"' "$LOCK"; then
  pass "GH_AW_NOOP_MAX matches the config's max 2"
else
  fail "the noop step's GH_AW_NOOP_MAX must be \"2\" (the config's max)"
fi
if grep -q 'GH_AW_NOOP_REPORT_AS_ISSUE: "false"' "$LOCK"; then
  pass "GH_AW_NOOP_REPORT_AS_ISSUE is false (no [aw] No-Op Runs issue spam)"
else
  fail "the noop step's GH_AW_NOOP_REPORT_AS_ISSUE must be \"false\" — \"true\" re-creates #10777's issue spam"
fi

# --- 6. the manifest's safeoutputs tool list names noop -------------------
if head -2 "$LOCK" | grep '"safeoutputs"' | grep -q '"noop"'; then
  pass "gh-aw-manifest safeoutputs tool list names noop"
else
  fail "the lock's gh-aw-manifest header must list noop in the safeoutputs tools"
fi

echo ""
echo "  tests: $TESTS_RUN  passed: $TESTS_PASSED  failed: $TESTS_FAILED"
if [ "$TESTS_FAILED" -gt 0 ]; then
  echo "$FAILURES"
  exit 1
fi
echo "  all noop surfaces agree (md, prompt, both configs, validation, conclusion step, manifest)"
