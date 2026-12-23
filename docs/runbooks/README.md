# Runbook Index — kubestellar/console

This directory holds incident-response runbooks for the console's own
operational surfaces (health endpoints, scheduled canaries/scans, and
alerting mechanics). None of these are linked from a single place elsewhere
in the repo, so this index exists purely for discoverability during an
on-call triage — start here if you don't already know which runbook applies.

See [`docs/SLO.md`](../SLO.md) for the SLIs/SLOs these runbooks support, and
[`docs/INCIDENT-RESPONSE.md`](../INCIDENT-RESPONSE.md) for the overall
incident process.

| Runbook | Applies to |
|---|---|
| [`backend-health-degraded.md`](backend-health-degraded.md) | `GET /health`, `GET /healthz`, `GET /watchdog/ready` reporting `degraded`/`not_ready` |
| [`build-deploy-crash-evidence.md`](build-deploy-crash-evidence.md) | `.github/workflows/build-deploy.yml` job `deploy-vllm-d` failing with `Deployment ... not ready / Available: 0/1` — where the crash evidence lives before the atomic uninstall deletes it, and the full-data-PVC cause (accumulated `console.db.corrupt.*` quarantines, chart-side retention to `database.quarantineRetentionCount` in #25425; settings-side `settings.json.corrupt.*` retention in #25411) behind the 2026-12-07 `disk quota exceeded` crash loop |
| [`build-deploy-metadata-retry.md`](build-deploy-metadata-retry.md) | `.github/workflows/build-deploy.yml` `Extract metadata` failing with a bare `Server Error` (GitHub API 5xx inside `docker/metadata-action`) on one matrix leg while the twin succeeds — run #48496228666 lost the 2026-12-10 main deploy 25s in; both metadata steps now retry once with a 30s backoff and fail attributably only when both attempts fail (#25659) |
| [`bot-roundtrip-failures.md`](bot-roundtrip-failures.md) | `.github/workflows/console-app-roundtrip.yml` (nightly bot-attribution check; the failure-issue reuse branch appends one dated `Still failing` comment per calendar day since #25253 - a quiet tracking issue means no failure that day) |
| [`changelog-fragment-fold.md`](changelog-fragment-fold.md) | `.github/workflows/changelog-fragment-fold.yml` (daily 06:43 UTC fold of `changelog.d/` into `[Unreleased]`, published through a fold PR since #25882, the #25805 tag-race fix): the fold-step malformed-fragment failure, the publish-step PR failure, and the silent green-run-leaves-fragments class only `assemble-changelog.mjs --check` can see |
| [`adoption-metrics-refresh.md`](adoption-metrics-refresh.md) | `.github/workflows/adoption-metrics-ga4.yml` (weekly Monday 08:17 UTC refresh of `docs/ADOPTION-METRICS.md`, the CNCF incubation adoption evidence, published through a refresh PR since #25880): the collector-step failure (measured-or-nothing contract, the #25980 dimension-registration gap that is not a failure), the publish-step PR failure, and the silent green-run-unmerged-PR class `scripts/adoption_refresh_staleness.sh check` detects (issue #26170; wired into the daily liveness patrol by its workflow half, issue #26227) |
| [`incident-response-automation-missing.md`](incident-response-automation-missing.md) | `docs/INCIDENT-RESPONSE.md` automation gaps |
| [`upgrade-smoke-no-alert.md`](upgrade-smoke-no-alert.md) | `.github/workflows/upgrade-smoke.yml` (In-Place Upgrade Smoke canary): alert wiring via the catch-all, plus the two transient-infra classes that triage out without the P1 reproduction (kind node-image pull auth blip at cluster create, image-build 429 rate limit) |
| [`console-live-promote-no-alert.md`](console-live-promote-no-alert.md) | `.github/workflows/console-live-promote.yml` |
| [`stale-workflow-no-alert.md`](stale-workflow-no-alert.md) | `.github/workflows/stale.yml` |
| [`scheduled-workflow-alert-gap-remaining.md`](scheduled-workflow-alert-gap-remaining.md) | Remaining scheduled workflows sharing the same no-failure-alert gap class |
| [`codeql-scheduled-scan-alert-gap.md`](codeql-scheduled-scan-alert-gap.md) | `.github/workflows/codeql.yml`, `.github/workflows/workflow-failure-issue.yml` |
| [`dast-scan-pipeline-failure.md`](dast-scan-pipeline-failure.md) | `.github/workflows/nightly-dast.yml` (nightly ZAP/Nuclei DAST scan) |
| [`mttr-badge-no-alert.md`](mttr-badge-no-alert.md) | `.github/workflows/mttr-badge.yml` |
| [`acmm-level-monitor-no-alert.md`](acmm-level-monitor-no-alert.md) | `.github/workflows/acmm-level-monitor.yml` |
| [`llmd-guide-e2e-silent-failure.md`](llmd-guide-e2e-silent-failure.md) | `.github/workflows/nightly-llmd-guides.yml` |
| [`ga4-http-error-monitor.md`](ga4-http-error-monitor.md) | `.github/workflows/ga4-error-monitor.yml` (`http-monitor` job, the `ksc_http_error` client-side HTTP-failure surface, issue #26412): the monitor's contract, the http_status dimension-registration caveat, manual detection fallback, and the triage guide (endpoint failure vs client retry loop) |
| [`ga4-regression-no-alert.md`](ga4-regression-no-alert.md) | `.github/workflows/ga4-error-regression.yml`, `.github/workflows/ga4-mobile-monitor.yml` |
| [`implement-fix-quota-429.md`](implement-fix-quota-429.md) | `.github/workflows/implement-fix.lock.yml` (the label-triggered auto-fix workflow) failing its `agent` job on Copilot `429 quota exhausted`: the 2026-12-19 five-run label-burst on #26120, why every harness classifier and the AIC guardrail read green through it, why `workflow-failure-issue.yml` structurally cannot watch an issues-triggered workflow, and the landed `implement-fix-quota-patrol.yml` detector (every 30 minutes, issue #26374) |
| [`deploy-checksum-no-alert.md`](deploy-checksum-no-alert.md) | `.github/workflows/deploy-checksum.yml` |
| [`pr-target-startup-failure.md`](pr-target-startup-failure.md) | every `pull_request_target` workflow (Hold Issue Guard, Tier Classifier, greetings/notice automation, forensics) concluding `startup_failure`; records the 2026-12-02..09 org-wide burst (4435 runs in this repo), its 2026-12-09 end by owner Actions-policy fix, the 2026-12-10 owner replay close of the patrol's first filed tracker ahead of any clean window, and the 2026-12-11 slot's clean-window/red-job split (the check-step `SEARCH_TITLE` env regression, issue #25697, with the pin and the workflows-lane env fix that closed it) |
| [`mc-kind-e2e-download-retry.md`](mc-kind-e2e-download-retry.md) | `.github/workflows/mission-control-kind-e2e.yml` `Install kind CLI`/`Install kubectl` failing with curl exit 35 (dropped TLS connection to a release download endpoint) |
| [`scheduled-workflow-liveness.md`](scheduled-workflow-liveness.md) | the never-started class: a scheduled workflow that stops triggering entirely (60-day inactivity auto-disable, dropped `schedule:` block, manual Actions-UI disable) is invisible to every event-driven alert layer; detected by `scheduled-workflow-liveness.yml` (daily 09:26 UTC, watches itself) and manually via `scripts/scheduled_workflow_liveness.sh check` (#25435). Also records the runs-and-fails half: the 7 watch-table workflows with no failure detector (suite case 17 pins the coverage) |
| [`coverage-suite-failure-routing.md`](coverage-suite-failure-routing.md) | `.github/workflows/coverage-hourly.yml` `Open issue for test failures` step: a red Coverage Suite run reports onto one of the step's own open reports that names the same failing test file, else files a fresh issue (#25641) - the first-open-`test-failure`-label read it replaced misrouted 31 reports onto the #24889 canary issue |
| [`nightly-results-tracking.md`](nightly-results-tracking.md) | `.github/workflows/nightly-test-suite.yml` `Commit results to repo`/`Fail on regression`: the runs-but-drops-results class - every comment green, every comparison against a frozen baseline, because `test-results/.gitignore` ignored the very JSONs the step commits (#26152, 190 days on 2026-06-12 data); the publish half's protected-main rejection (GH006, #26208); the PR-publish path's create-arm abort on its first live firing - `gh pr create` without `--head` on a runner sitting on local `main`, swallowed by the warning fallback, run green with the branch pushed and no PR (#26285, fixed the same day by the workflows lane: `checkout -b` the dated branch, push by name, pass `--head`, drop the `[skip ci]` trailer, and let a failed create redden the run); the freshness probe and the no-backfill recovery
| [`nil-safety-pr-check-exit-128.md`](nil-safety-pr-check-exit-128.md) | `.github/workflows/nil-safety.yml` `pr-check` dying with `exit code 128` at the `Check for Go file changes` step (`fatal: ambiguous argument 'origin/main...HEAD'`, no nilaway output): the 20k-line diff cap's HTTP 406 swallowed by `2>/dev/null` plus a `fetch-depth:1` checkout whose fallback cannot resolve `origin/main` - deterministic on over-cap PRs (#25999) |

## Adding a new runbook

Add the file to this directory, then add a row to the table above so it's
discoverable without a full-repo search.
