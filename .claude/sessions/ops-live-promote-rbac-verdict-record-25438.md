# Session: ops/live-promote-rbac-verdict-record-25438 (issue #25438)

Per-repo session note for this PR only; do not append to shared notes files.

## What this session did

Recorded the settled cause of the advisory semantic-gate failures (runs 329
and 330) in docs/runbooks/console-live-promote-no-alert.md, added the
operator-fix section (re-apply commands + by-hand verification loop), recorded
the services-grant caveat, and pinned all of it with eight new red-first drift
tests in scripts/__tests__/console-live-promote-runbook-drift.test.sh.

## Verified facts (2026-12-09, from the run 330 evidence artifact)

- Run 330 (48059889759, 2026-12-08 12:27:53Z, conclusion success): the
  deployments semantic test failed on 26 GET 503s, all
  /api/mcp/{replicasets,hpas} across ks-console-ci-{1,2,3}; clusters, nodes,
  pods, namespaces, alerts pages passed in the same run (5 passed, 1
  unexpected, 4 skipped by --max-failures=1).
- Pre-flight: `rbac-gaps (groundtruth RBAC pre-flight: 12 of 15 list probes
  denied)`, identical table on run 329 (47820521250, 2026-12-07):
  deployments allowed on all three contexts; replicasets, statefulsets,
  daemonsets, horizontalpodautoscalers denied on all three.
- Pre-rollback pod log (380 lines, captured while the candidate pod still
  served): the apiserver's own line for each denied kind - `replicasets.apps
  is forbidden: User "system:serviceaccount:default:visual-login-groundtruth-
  reader" cannot list resource "replicasets" in API group "apps" at the
  cluster scope` - 12 replicasets + 12 hpas occurrences, plus 12
  `services is forbidden` WARN lines (a separate gap: the manifest has no
  services rule; /api/mcp/services still 200s because the MCP handler
  treats per-cluster list failure as zero services).
- Why the 503 body said "auth": classifyError (pkg/k8s/client_health.go)
  maps any message containing `forbidden` (or 403) to `auth`; HandleK8sError
  (pkg/api/handlers/internal/httputil/k8s_errors.go) then answers 503 with
  the sanitized "Authentication to cluster failed - check credentials". The
  auth-classified body was never evidence of a credential failure.
- Recovery probes: all 18 attempts 503 with rate-limit headers near-full
  (1929-1934 of 2000 remaining at probe time) - capacity ruled out, again.
- The denied set is exactly the #24529 rules (2026-10-24); deployments is
  the one rule applied since the harness landed (#20026). The CI clusters
  are running the pre-#24529 reader.
- Production rolled back to Helm revision 1271; rollback succeeded.

## What is NOT in this PR (owner-only)

The fix itself is three kubectl applies against live CI clusters - owner
infrastructure, exactly what issue #25438's scanner comment and the runbook's
new operator section record. The delegated decision on #25438 (2026-12-08
15:34Z, "go with the recommendation") approved the direction; the applies
remain a human step or a delegated credential.

## Red-first verification

Eight new tests against the pristine runbook: 41 passed / 8 failed (the eight
new ones, each naming its missing runbook content). With the runbook change:
49/49. Sibling suites green: adoption-metrics-doc-honesty 6,
bot-roundtrip-failure-issue-drift 13, deploy-checksum-drift 14,
docs-index-drift 9, issue-labels 14, kb-query-gap-tracker 13,
pr-target-startup-failure-runbook-drift 24, dashboard-alert-coverage-drift 42,
check-release-changelog 13. check-script-suite-wiring --strict: 0 backlog
(the new cases live in the already-wired console-live-promote drift suite).
Changelog fragment fixed-live-promote-rbac-verdict-record.md parses under
assemble-changelog --dry-run.
