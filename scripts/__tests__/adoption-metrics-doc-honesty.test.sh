#!/bin/bash
# scripts/__tests__/adoption-metrics-doc-honesty.test.sh
#
# Drift guard pinning docs/ADOPTION-METRICS.md's collection-status claims
# to the workflow state they describe (console#25288's doc-honesty half).
#
# Why: the document is the CNCF incubation gate's adoption evidence, and
# every reader of it (a CNCF reviewer, a maintainer sizing the v0.4
# remainder, the readiness tracker at docs/plans/CNCF-INCUBATION-READINESS.md)
# must be able to tell measured values from unmeasured ones at a glance.
# The collector scripts landed 2026-12-05/06 (#25276, #25328, #25356), but
# their scheduled trigger (adoption-metrics-monthly.yml) did not: it exists
# only as exact replacement text folded into #25288's comment trail,
# because the lane that landed the collectors cannot push workflow files.
# Before this suite, the doc's own Automation section said the GA4 arm was
# "scheduled monthly per the Update Cadence section" while no workflow of
# that name existed and no run had ever executed - a reader would conclude
# the monthly cadence was being performed. #25288 was closed twice by
# merge-timeline sweeps (reopened both times) precisely because the
# collectors' existence read as the gate's completion.
#
# What this pins (post-landing state, #25488): the scheduled trigger
# landed as .github/workflows/adoption-metrics-ga4.yml on 2026-12-08
# (weekly Monday 08:17 UTC plus workflow_dispatch), and this suite's
# landed branches flipped in the same change, exactly as the pre-landing
# comments promised:
#   1. adoption-metrics-ga4.yml exists under .github/workflows/.
#   2. The doc's Automatable-vs-owner-only split note names the landed
#      workflow and its real cadence, with no never-run caveat left.
#   3. The Update Cadence section's dated cadence-status note records the
#      workflow's schedule (the public-API arm still has no trigger).
#   4. The Automation section's GA4 bullet says Scheduled and names the
#      workflow and its cron.
#   5. The GA4 runner is the named adoption-metrics-ga4.yml; any other
#      workflow that starts invoking the collector must be named in the
#      doc instead (the gap-class guard stays armed).
#   6. The Last updated line still credits the public-API arm's snapshot
#      date; a GA4 run replaces the line wholesale (setLastUpdated), so a
#      GA4-dated line here means the first run landed and the caveats
#      above should have been dropped with it.
#
# Usage:
#   bash scripts/__tests__/adoption-metrics-doc-honesty.test.sh
#
# Requirements: bash 4+, grep. No network, no repo mutation.

set -uo pipefail

# ============================================================================
# Test harness (same shape as pr-target-startup-failure-runbook-drift.test.sh)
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
DOC="${REPO_ROOT}/docs/ADOPTION-METRICS.md"
WF_FILE="${REPO_ROOT}/.github/workflows/adoption-metrics-ga4.yml"
WF_DIR="${REPO_ROOT}/.github/workflows"

if [ ! -f "$DOC" ]; then
  echo "adoption-metrics-doc-honesty: missing file under test: $DOC" >&2
  exit 1
fi

# ============================================================================
# Tests
# ============================================================================

# --- 1. The unlanded workflow's existence state is known ---------------------

workflow_landed=0
if [ -f "$WF_FILE" ]; then
  workflow_landed=1
fi

# --- 2. The split note carries the never-run caveat ---------------------------

# While the workflow is absent, the doc's split note must say so: the
# collector scripts landing is not the cadence being performed, and a
# reader deciding what is measured must not read "collected by" as
# "being collected".
if [ "$workflow_landed" -eq 0 ]; then
  if grep -q "no workflow runs that script" "$DOC" && \
     grep -q "adoption-metrics-monthly.yml" "$DOC" && \
     grep -q "have never executed" "$DOC"; then
    pass "split note states the GA4 collector has no run trigger and names the unlanded workflow"
  else
    fail "split note states the GA4 collector has no run trigger and names the unlanded workflow" \
      "docs/ADOPTION-METRICS.md's Automatable-vs-owner-only note must keep the never-run caveat (no workflow runs that script / adoption-metrics-monthly.yml unlanded / collectors have never executed) while .github/workflows/adoption-metrics-monthly.yml does not exist - #25288 folded its exact replacement text"
  fi
else
  if grep -q "no workflow runs that script" "$DOC" || \
     grep -q "have never executed" "$DOC"; then
    fail "split note's never-run caveat is stale now the workflow landed" \
      ".github/workflows/adoption-metrics-ga4.yml exists - drop the 'no workflow runs that script' and 'have never executed' caveats from the split note and replace them with the workflow's real cadence (and update this test's landed branch to pin that cadence)"
  elif grep -q "adoption-metrics-ga4.yml" "$DOC" && \
       grep -q "weekly Monday 08:17 UTC" "$DOC"; then
    pass "split note names the landed workflow and its real cadence"
  else
    fail "split note names the landed workflow and its real cadence" \
      "the split note must name .github/workflows/adoption-metrics-ga4.yml and its weekly Monday 08:17 UTC schedule now that the workflow exists"
  fi
fi

# --- 3. The Update Cadence section carries a dated status caveat ---------------

if [ "$workflow_landed" -eq 0 ]; then
  if grep -q "Cadence status" "$DOC" && \
     grep -q "target, not a" "$DOC" && \
     grep -q "performed cadence" "$DOC" && \
     grep -q "has never run anywhere" "$DOC"; then
    pass "Update Cadence section separates the promised monthly cadence from the performed one"
  else
    fail "Update Cadence section separates the promised monthly cadence from the performed one" \
      "the Update Cadence list promises a monthly refresh nothing performs - keep the dated Cadence status caveat (target not performed / GA4 arm has never run anywhere / workflow waiting on a workflows-capable lane)"
  fi
else
  if grep -q "has never run anywhere" "$DOC" || \
     grep -q "target, not a" "$DOC"; then
    fail "Cadence status caveat is stale now the workflow landed" \
      ".github/workflows/adoption-metrics-ga4.yml exists - update the Cadence status note to record the workflow's schedule instead of the never-run caveat"
  elif grep -q "Cadence status" "$DOC" && \
       grep -q "adoption-metrics-ga4.yml" "$DOC"; then
    pass "Update Cadence section records the landed workflow's schedule"
  else
    fail "Update Cadence section records the landed workflow's schedule" \
      "the Cadence status note must name adoption-metrics-ga4.yml and its weekly cadence now that the workflow exists"
  fi
fi

# --- 4. The Automation GA4 bullet does not claim a schedule --------------------

if [ "$workflow_landed" -eq 0 ]; then
  if grep -q "Not scheduled" "$DOC"; then
    if grep -q "scheduled monthly per the Update Cadence section" "$DOC"; then
      fail "Automation GA4 bullet says Not scheduled while a stale 'scheduled monthly' claim survives" \
        "both phrasings are present - remove the leftover 'scheduled monthly per the Update Cadence section' text; the bullet must carry exactly one status"
    else
      pass "Automation GA4 bullet says Not scheduled with the run-by-hand path"
    fi
  else
    fail "Automation GA4 bullet says Not scheduled with the run-by-hand path" \
      "the Automation section's GA4 bullet must not claim a monthly schedule while no workflow performs it - restore the 'Not scheduled' status and the pointer to the Cadence status note and #25288"
  fi
else
  if grep -q "Not scheduled" "$DOC"; then
    fail "Automation GA4 bullet's Not scheduled claim is stale now the workflow landed" \
      ".github/workflows/adoption-metrics-ga4.yml exists - update the Automation GA4 bullet to name the workflow and its cron"
  elif grep -q "Scheduled" "$DOC" && \
       grep -q "adoption-metrics-ga4.yml" "$DOC"; then
    pass "Automation GA4 bullet names the workflow and its schedule"
  else
    fail "Automation GA4 bullet names the workflow and its schedule" \
      "the Automation section's GA4 bullet must name adoption-metrics-ga4.yml and its weekly Monday 08:17 UTC schedule now that the workflow exists"
  fi
fi

# --- 5. No other workflow quietly claims the monthly refresh ------------------

# The gap class this suite guards: a workflow lands under a different
# filename (say adoption-metrics-refresh.yml) and performs the cadence
# while the doc still says nothing runs it. Any workflow referencing the
# GA4 collector script counts as the trigger existing.
ga4_runner=""
for wf in "$WF_DIR"/*.yml; do
  if grep -q "collect-adoption-metrics-ga4" "$wf" 2>/dev/null; then
    ga4_runner="$(basename "$wf")"
    break
  fi
done

if [ -n "$ga4_runner" ]; then
  # Some workflow runs the collector. If it is not the named file, the
  # doc must be updated to name the real runner; if it is, the landed
  # branch of tests 2-4 already covers the doc flip.
  if [ "$ga4_runner" != "adoption-metrics-monthly.yml" ]; then
    if grep -q "$ga4_runner" "$DOC"; then
      pass "doc names the actual GA4 runner workflow (${ga4_runner})"
    else
      fail "doc names the actual GA4 runner workflow (${ga4_runner})" \
        "a workflow (${ga4_runner}) runs scripts/collect-adoption-metrics-ga4.mjs but docs/ADOPTION-METRICS.md does not name it - update the split note, the Cadence status caveat and the Automation bullet to the real runner, and drop the never-run caveats"
    fi
  else
    pass "the GA4 runner is the named adoption-metrics-ga4.yml (landed-branch tests above govern the doc text)"
  fi
else
  pass "no workflow under .github/workflows/ invokes the GA4 collector (matches the doc's Not scheduled claim)"
fi

# --- 6. The Last updated line is not GA4-dated ---------------------------------

# scripts/collect-adoption-metrics-ga4.mjs's setLastUpdated() writes
# "(automatable subset via ...; GA4 fields via ...)" the first time it
# runs. Seeing that suffix without a GA4-dated caveat flip means the doc
# was hand-edited to look collected; seeing it WITH the caveats intact
# means the first run landed and the caveats are stale (tests 2-4 own
# that). Either way the combination is wrong.
if grep -q "GA4 fields via" "$DOC" && grep -q "GA4 fields via \`scripts/collect-adoption-metrics-ga4.mjs\`" "$DOC"; then
  # setLastUpdated's own output shape (a completed GA4 run rewrote the line)
  if grep -q "no workflow runs that script" "$DOC"; then
    fail "Last updated line is GA4-rewritten while the never-run caveat stands" \
      "the Last updated line carries setLastUpdated's GA4 suffix (a GA4 collection run rewrote it) but the split note still says no workflow runs the script - one of the two is wrong; if the first run happened, drop the caveats (and update this suite); if it did not, restore the pre-run Last updated line"
  else
    pass "Last updated line is GA4-rewritten and the caveats were dropped with it"
  fi
else
  pass "Last updated line still carries only the public-API arm's attribution"
fi

# --- 7. The doc remains indexed in docs/README.md ------------------------------

if grep -q "ADOPTION-METRICS.md" "${REPO_ROOT}/docs/README.md"; then
  pass "docs/README.md indexes ADOPTION-METRICS.md"
else
  fail "docs/README.md indexes ADOPTION-METRICS.md" \
    "the adoption-metrics doc lost its index row - docs-index-drift also guards this, but the reader path to the gate's evidence runs through the index"
fi

# --- 8. The public-API arm's runner state matches its cadence claim (issue #25749) ---

# The gap class tests 2-5 guard for the GA4 arm, applied to the
# public-API arm: the doc must not claim the public collector is
# hand-run-only while a workflow invokes it, and must not claim a
# schedule while none does. The exact-script match is
# `scripts/collect-adoption-metrics.mjs` (the `-ga4` variant is a
# different script; a substring match on the bare name would fire on
# either). While the automation ask (#25749) is unlanded, the doc's
# Cadence status note must keep the hand-run caveat and name the
# tracker; once the step lands, the note must name the runner and this
# test's landed branch flips in the same change (the #25697
# recorded-broken-state convention).
public_arm_runner=""
for wf in "$WF_DIR"/*.yml; do
  # Quote the script path and require the word boundary so the -ga4
  # script does not satisfy the match.
  if grep -qE "collect-adoption-metrics\.mjs( |$)" "$wf" 2>/dev/null; then
    public_arm_runner="$(basename "$wf")"
    break
  fi
done

if [ -n "$public_arm_runner" ]; then
  # A workflow runs the public collector: the doc must name it as the
  # runner and carry no hand-run-only caveat.
  if grep -q "still has no scheduled trigger" "$DOC"; then
    fail "public-API arm's hand-run caveat is stale now a workflow runs it" \
      "${public_arm_runner} invokes scripts/collect-adoption-metrics.mjs but the Cadence status note still says the arm has no scheduled trigger - update the note to name the runner and flip this test's landed branch in the same change (issue #25749)"
  elif grep -q "$public_arm_runner" "$DOC"; then
    pass "doc names the public-API arm's runner workflow (${public_arm_runner})"
  else
    fail "doc names the public-API arm's runner workflow (${public_arm_runner})" \
      "a workflow (${public_arm_runner}) runs scripts/collect-adoption-metrics.mjs but docs/ADOPTION-METRICS.md does not name it - update the Cadence status note and the Automation section to the real runner (issue #25749)"
  fi
else
  # No workflow runs the public collector: the doc must say so and name
  # the tracker, and must not claim a schedule for the arm.
  if grep -q "still has no scheduled trigger" "$DOC" && grep -q "#25749" "$DOC"; then
    if grep -qE "collect-adoption-metrics\.mjs.*(Scheduled|scheduled)" "$DOC"; then
      fail "public-API arm claims a schedule while no workflow runs it" \
        "the Automation section must not suggest the public collector is scheduled - restore the hand-run-only status and the #25749 tracker pointer (issue #25749)"
    else
      pass "Cadence status note states the public-API arm has no trigger and names tracker #25749"
    fi
  else
    fail "Cadence status note states the public-API arm has no trigger and names tracker #25749" \
      "docs/ADOPTION-METRICS.md must keep the public-API arm's no-trigger caveat and name issue #25749 (the automation ask) while no workflow invokes scripts/collect-adoption-metrics.mjs (issue #25749)"
  fi
fi

# --- 9. The refresh publishes through a PR, never a direct main push (issue #25879) ---

# The 2026-12-15 run (49465436603) collected a real snapshot and then died
# at `git push` with GH006: Protected branch update failed - Required
# status check "build-gate" is expected. A workflow that pushes `main`
# directly can never publish while main is protected, so the refresh path
# must be PR-shaped: push a branch, open a PR, let the required checks run.
# This test pins the workflow's publish step so a future edit cannot
# quietly restore the un-mergeable direct push.
if grep -qE '^ *git push$' "$WF_FILE"; then
  fail "the refresh publishes through a PR, not a direct main push" \
    "adoption-metrics-ga4.yml pushes to the checked-out branch with a bare 'git push' - on this workflow's default checkout that targets main, which branch protection rejects (GH006, run 49465436603, issue #25879): push a dated adoption-metrics/refresh-* branch and open a PR instead, so the required build-gate check can gate the change"
elif grep -q 'gh pr create' "$WF_FILE" && grep -qE 'adoption-metrics/refresh-' "$WF_FILE"; then
  pass "the refresh publishes through a PR (gh pr create on a dated branch)"
else
  fail "the refresh publishes through a PR, not a direct main push" \
    "adoption-metrics-ga4.yml no longer opens a PR from a dated adoption-metrics/refresh-* branch - restore the PR publish path (gh pr create + branch push) or update this test with the new publish shape and the reason (issue #25879)"
fi

# --- 10. The PR publish step runs as the Console App, not GITHUB_TOKEN (issue #25879) ---

# auto-qa-tuner.yml's own comment (its three "Commit tuning config" steps)
# records why: PRs created with GITHUB_TOKEN are authored by
# github-actions[bot], and GitHub then holds every pull_request workflow on
# such PRs in action_required until a human clicks "Approve and run" - the
# required build-gate never runs and the refresh PR can never merge
# unattended. Minting the KubeStellar Console App token keeps the PR's CI
# green without a human in the loop, which is the whole point of a weekly
# cadence.
if grep -q 'create-github-app-token' "$WF_FILE" && \
   grep -q 'KUBESTELLAR_CONSOLE_APP_ID' "$WF_FILE"; then
  pass "the PR publish step mints the Console App token (unattended build-gate)"
else
  fail "the PR publish step mints the Console App token (unattended build-gate)" \
    "adoption-metrics-ga4.yml's PR step does not mint the KubeStellar Console App token - a GITHUB_TOKEN-authored PR sits in action_required and its required build-gate never runs (the auto-qa-tuner comment pins this): restore the create-github-app-token step with secrets KUBESTELLAR_CONSOLE_APP_ID / KUBESTELLAR_CONSOLE_APP_PRIVATE_KEY (issue #25879)"
fi

# --- 11. The doc describes the PR publish path, not a direct commit (issue #25879) ---

# The doc's split note, Cadence status note and Automation bullet all
# claimed the workflow "commits" the refreshed rows back to this document
# while the workflow actually failed to push at all - a reader would
# conclude the weekly cadence was being performed. The claims must name the
# PR publish path and the protection reason.
if grep -q "through a pull request" "$DOC" && \
   grep -q "#25879" "$DOC"; then
  if grep -qE "committing the refreshed rows back|in one commit" "$DOC"; then
    fail "the doc's publish-path claims are fully flipped to the PR shape" \
      "a leftover direct-commit phrasing survives in docs/ADOPTION-METRICS.md alongside the PR-path wording - flip every publish-path claim (split note, Cadence status, Automation bullets) to the pull-request shape"
  else
    pass "the doc names the PR publish path and issue #25879"
  fi
else
  fail "the doc names the PR publish path and issue #25879" \
    "docs/ADOPTION-METRICS.md must describe adoption-metrics-ga4.yml's publish path as a pull request (protected main, required build-gate, issue #25879), not a direct commit to main"
fi

summary
