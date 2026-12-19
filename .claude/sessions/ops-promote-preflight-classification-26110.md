# Session: ops/promote-preflight-classification-26110 (finding filed as #26110)

Per-repo session note for this PR only; do not append to shared notes files.

## What this session found (and fixed before any pre-flight run fired)

PR #26090 (merged 2026-12-18 17:16Z) added the `Pre-flight deployer RBAC
escalation check` to console-live-promote.yml for the #26085 escalation
refusal, but taught nothing to the failure-issue classifier
(.github/scripts/console-live-promote-failure-issue.cjs). Verified by
replaying the step's exact ::error:: text through `_test.classifyFailure`:

- The pre-flight error line contains no `upgrade failed` / `timed out` /
  `context deadline exceeded` symptom word (it says "RBAC escalation
  refusal will fail the live helm upgrade"), so `rolloutFailureType`
  returned '' and the classifier fell through to the `canary-setup`
  fallback.
- Consequence: the first pre-flight failure (the next scheduled promote,
  expected while the owner-side RBAC grant is pending) would file a NEW
  "[console-live][canary-blocked][canary-setup] private canary setup failed"
  tracker instead of appending to the existing deployment-rollout tracker
  #21087 - the dedupe matches on title/signature/run marker, all of which
  change with the failure type - splitting one owner-parked cause's
  recurrence history across two issues.
- Second gap: `productionBlocked`'s safetyStepNames did not include the
  pre-flight step, so the tracker's "Safety rollback/auth gate triggered"
  field would read `unknown`.
- Third detail: the ::error:: line is filtered from the tracker's log
  excerpt by `isSensitiveLogLine` (the line contains the word "kubeconfig"),
  so the fallback failure object's error carries only the bare exit-code
  line; the classification must come from logText, which it does.

## Fix (this PR)

1. `.cjs`: `DEPLOYER_RBAC_PREFLIGHT_PATTERN` arm in `rolloutFailureType`
   (matches the step's phrase) returning `deployment-rollout` ahead of the
   generic production markers; `Pre-flight deployer RBAC escalation check`
   added to `productionBlocked`'s safetyStepNames.
2. `.test.cjs`: three tests (34 total now) - the full workflow shape with
   the fallback failure object, log-text-only classification, and a
   private-canary guard that the arm does not fire without the phrase.
3. Drift suite section 14 (54 checks now): pins the workflow step name, the
   classifier arm, the error-phrase pair on both sides, the unit-test
   coverage, and the safetyStepNames entry. Red-first verified: 3 new
   checks fail with the .cjs changes stashed, 51 pass.
4. Runbook: "How a pre-flight failure reaches the tracker" paragraph in the
   #26085 section - classification, the yes safety-gate field, why there is
   no Helm rollback/log in the evidence, the kubeconfig-excerpt-filter
   caveat, and the drift-suite pointer if a new [canary-setup] tracker ever
   appears.
5. Changelog fragment (fixed- prefix).

## Verification

- node --test .github/scripts/console-live-promote-failure-issue.test.cjs:
  34/34 (was 31/31).
- console-live-promote-runbook-drift.test.sh: 54/54 (was 49/49); red-first
  51+3fail without the .cjs fix.
- bot-roundtrip-failure-issue-drift.test.sh 28/28, docs-index-drift 9/9,
  assemble-changelog test 19/19, changelog-fragment gate exit 0 on this
  PR's file set.
- Dec 18 real job log (run 50294768415) still classifies deployment-rollout;
  private-canary shapes still canary-setup.

## Context verified this session (for the record)

- PR #26084 MERGED 13:00Z Dec 18; #26081 CLOSED completed; cmkt #1450
  MERGED. All three standing watches from the prior note discharged.
- mcp daily fold ran Dec 18 06:48Z (run 50242896930 success); the Dec 19
  06:43 fold fires after this session; Sunday Dec 20 v0.9.28 watch stands.
- #26105 (nightly tool-pin dead pins): scanner's PRs #26106/#26107 both
  closed unmerged (duplicate-fix bot crossed the wires); the full fix sits
  on branch scanner-2/workflows-26105 @ a560f3dbcb with NO open PR, and it
  touches .github/workflows/ (workflows-capable lane only). Issue is back
  to stage/010-actionable, claim lapsed 01:20:40Z. Left for a lane that
  can push workflow files; noted in the PR body.
- Issue #26105 was filed by this lane (operations) at 22:32Z Dec 18 but
  claimed by scanner/scanner-2 - correctly not re-claimed by the filer.
