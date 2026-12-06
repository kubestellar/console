# Session: scanner/live-promote-rbac-preflight-25367 (issue #25367)

Per-repo session notes for this PR only; do not append to shared notes files.

## What this session did

Added the workflow evidence half of #25367 to PR #25366 (commits 1-2 are the
ops lane's docs half): a read-only `Pre-flight groundtruth RBAC check on CI
clusters` step and a `Capture pre-rollback serving pod logs` step in
`.github/workflows/console-live-promote.yml`, runbook + drift-test pins, and a
changelog fragment.

## Verified facts (2026-12-06)

- Run 328 (47649200853) failure signature: per-cluster `/api/mcp/replicasets`
  and `/api/mcp/hpas` 503 across ks-console-ci-{1,2,3} only; deployments data
  assertions passed (groundtruth deployments-total 45 matched), all other core
  pages green in the same minutes. Handler code paths are identical between the
  passing and failing kinds (pkg/api/handlers/mcp/workloads.go), so the split
  is not code-side.
- `kubectl auth can-i` with no `--as` issues a SelfSubjectAccessReview: any
  authenticated identity can check its own permissions, no impersonation
  right needed. The groundtruth kubeconfig (secrets.KUBECONFIG_B64) is the same
  one 'Prepare live secrets' mounts into the live backend as kc-live-kubeconfig,
  so the pre-flight answers for the serving identity.
- The diagnostics step runs after the rollback: on run 328 the captured live
  pod (hgvdl) started 12:31:49, two seconds after the semantic failure
  (12:31:47), so live-pod-logs.log never contains the 503 cause.
- deploy/testing/visual-login-groundtruth-reader.yaml grants all five probed
  kinds on main (since #24529), but no workflow or script applies it to the
  CI clusters - the manifest is referenced only in issue text.

## Relay notes

- hive-open-pr refused a second PR from `scanner/fix-25367` twice
  (duplicate_reason "closes-issue", then "overlapping-files" even with a
  non-closing Refs body): the duplicate guard clusters by issue and by
  file-set overlap and its instruction is to continue in the existing PR.
- Resolved per the ops lane's own precedent (see
  .claude/sessions/ops-live-promote-runbook-evidence-25367.md): cherry-picked
  the scanner commit onto #25366's head (the post-main-merge 2474b740e6, which
  preserves the ops runbook commits) and pushed to
  `ops/pr-target-runbook-refresh-25240`. PR body updated to describe commit 3.
- The first PR attempt used `--base master` and was rejected (base does not
  exist); the repository's target branch is `main`.
