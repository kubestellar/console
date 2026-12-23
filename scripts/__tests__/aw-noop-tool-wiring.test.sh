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

# ============================================================================
# 7. quota-429 runbook section (the 2026-12-19 buried-signal burst)
#
# On 2026-12-19 07:22 UTC a maintainer's one-pass triage of issue #26120
# fired five label events, each queueing this workflow; all five runs
# (50459435308, 50459435392, 50459435719, 50459436023, 50459436547) died
# in the agent job on Copilot `429 quota exceeded` with every harness
# error classifier false (isCAPIQuotaExceededError=false, tokenCount=0,
# source=stderr, category=unclassified) while the AIC guardrail read
# under_budget (964.8 of 5000) - the metered quota cannot see an engine
# rejection that bills nothing. The only automated record was five
# generic `detector_execution_failure` comments on the [aw] Detection
# Runs tracker (#24835). The runbook
# docs/runbooks/implement-fix-quota-429.md documents the class; these
# pins hold it to the workflow shape it rests on (the same suite is the
# natural home: it already pins this md and lock).
# ============================================================================

QUOTA_RUNBOOK="$REPO_ROOT/docs/runbooks/implement-fix-quota-429.md"
QUOTA_RB_INDEX="$REPO_ROOT/docs/runbooks/README.md"
QUOTA_DOCS_INDEX="$REPO_ROOT/docs/README.md"

if [ ! -f "$QUOTA_RUNBOOK" ]; then
  fail "quota-429 runbook exists" "docs/runbooks/implement-fix-quota-429.md is missing; the 2026-12-19 buried-signal burst had no runbook"
else
  pass "quota-429 runbook exists"

  # 7a. the runbook names the incident runs and issue
  if grep -q "26120" "$QUOTA_RUNBOOK" && grep -q "50459435308" "$QUOTA_RUNBOOK" && grep -q "50459436547" "$QUOTA_RUNBOOK"; then
    pass "quota runbook names incident issue #26120 and the burst's first/last runs"
  else
    fail "quota runbook names incident issue #26120 and the burst's first/last runs" \
      "the runbook must keep the evidence linking it to the 2026-12-19 five-run burst"
  fi

  # 7b. the runbook quotes the signature and the false-classifier markers
  if grep -q "429 quota exceeded" "$QUOTA_RUNBOOK"; then
    pass "quota runbook quotes the 429 quota exceeded signature"
  else
    fail "quota runbook quotes the 429 quota exceeded signature" \
      "the output-tail string is the class's discriminator; a triager needs it verbatim"
  fi
  if grep -q "isCAPIQuotaExceededError=false" "$QUOTA_RUNBOOK" && grep -q "tokenCount=0" "$QUOTA_RUNBOOK"; then
    pass "quota runbook states the false-classifier markers"
  else
    fail "quota runbook states the false-classifier markers" \
      "without isCAPIQuotaExceededError=false and tokenCount=0 the runbook cannot distinguish this class from an API-error 429"
  fi

  # 7c. the guardrail-blindness premise
  if grep -q "under_budget" "$QUOTA_RUNBOOK" && grep -q "different quota" "$QUOTA_RUNBOOK"; then
    pass "quota runbook states the AIC guardrail blindness"
  else
    fail "quota runbook states the AIC guardrail blindness" \
      "the under_budget reading during an engine-quota outage is why the guardrail cannot be the detector; the runbook must keep saying so"
  fi

  # 7d. the detection tracker is named as the only signal
  if grep -q "24835" "$QUOTA_RUNBOOK"; then
    pass "quota runbook names the detection tracker #24835"
  else
    fail "quota runbook names the detection tracker #24835" \
      "the [aw] Detection Runs tracker is the only automated record of this class; the runbook must point at it"
  fi

  # 7e. the runbook names its drift guard
  if grep -q "aw-noop-tool-wiring.test.sh" "$QUOTA_RUNBOOK"; then
    pass "quota runbook names its drift guard"
  else
    fail "quota runbook names its drift guard" \
      "the runbook must point at this suite (section 7) so deleting the runbook fails CI with the incident link"
  fi

  # 7f. INVERSION: the runbook's premise keys on the md's issues/labeled
  # trigger and the lock's AIC guardrail plumbing. If a future gh-aw
  # recompile changes either, the runbook's detection analysis needs
  # re-verification, not silent rot.
  MD_TRIGGER="$(sed -n '/^on:/,/^[a-z]/p' "$MD" | head -8)"
  if echo "$MD_TRIGGER" | grep -q "issues:" && echo "$MD_TRIGGER" | grep -q "labeled"; then
    pass "workflow source still triggers on issues labeled"
  else
    fail "workflow source still triggers on issues labeled" \
      "implement-fix.md's trigger is no longer issues/labeled; re-verify the runbook's detection analysis against the new shape"
  fi
  if grep -q "daily_ai_credits_guardrail_status" "$LOCK" && grep -q "GH_AW_DAILY_AI_CREDITS_THRESHOLD" "$LOCK"; then
    pass "lock still carries the AIC guardrail plumbing the runbook describes"
  else
    fail "lock still carries the AIC guardrail plumbing the runbook describes" \
      "implement-fix.lock.yml lost the daily AI-credits guardrail or its threshold env; re-verify the runbook's under_budget blindness premise"
  fi
fi

# 7g. both indexes carry the runbook row
if [ -f "$QUOTA_RB_INDEX" ] && grep -q "implement-fix-quota-429.md" "$QUOTA_RB_INDEX"; then
  pass "docs/runbooks/README.md indexes the quota runbook"
else
  fail "docs/runbooks/README.md indexes the quota runbook" \
    "an unindexed runbook is undiscoverable; add the row (docs-index-drift enforces docs/README.md, this pin enforces the runbook index)"
fi
if [ -f "$QUOTA_DOCS_INDEX" ] && grep -q "implement-fix-quota-429" "$QUOTA_DOCS_INDEX"; then
  pass "docs/README.md indexes the quota runbook"
else
  fail "docs/README.md indexes the quota runbook" \
    "docs/README.md covers the docs/ tree (enforced by docs-index-drift); add the row"
fi

# 7h. the landed prevention half (issue #26374): the runbook's
# Prevention section presents the scheduled patrol as LANDED, and the
# patrol exists and greps the signature this runbook names. A revert
# that removes the patrol while the runbook keeps its landed wording
# (or vice versa) fails here so the two cannot drift apart.
QUOTA_PATROL="$REPO_ROOT/.github/workflows/implement-fix-quota-patrol.yml"
if [ -f "$QUOTA_PATROL" ]; then
  pass "the quota-429 patrol workflow exists"
  if grep -q "quota-429-count" "$QUOTA_PATROL"; then
    pass "the patrol invokes the tested quota-429-count mode (not an inline re-implementation)"
  else
    fail "the patrol invokes the tested mode" \
      "the patrol must run scripts/startup-failure-patrol.mjs quota-429-count; an inline copy of the query cannot be regression-tested"
  fi
  if grep -q "implement-fix Copilot quota-429 burst" "$QUOTA_PATROL"; then
    pass "the patrol dedupes against the stable tracker title"
  else
    fail "the patrol carries the stable tracker title" \
      "the dedup title must stay stable or every 30-minute sighting files a fresh issue"
  fi
  if grep -q "landed" "$QUOTA_RUNBOOK" && grep -q "implement-fix-quota-patrol.yml" "$QUOTA_RUNBOOK"; then
    pass "the runbook's Prevention section names the landed patrol"
  else
    fail "the runbook's Prevention section names the landed patrol" \
      "docs/runbooks/implement-fix-quota-429.md must present the landed patrol (.github/workflows/implement-fix-quota-patrol.yml) or a reader will keep checking manually"
  fi
else
  fail "the quota-429 patrol workflow exists" \
    ".github/workflows/implement-fix-quota-patrol.yml is missing; the runbook's landed Prevention wording names it (issue #26374)"
fi

echo ""
echo "  tests: $TESTS_RUN  passed: $TESTS_PASSED  failed: $TESTS_FAILED"
if [ "$TESTS_FAILED" -gt 0 ]; then
  echo "$FAILURES"
  exit 1
fi
echo "  all noop surfaces agree (md, prompt, both configs, validation, conclusion step, manifest)"
echo "  quota-429 runbook pinned to the workflow shape it documents (section 7)"
