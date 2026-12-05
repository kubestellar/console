# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html) tags for stable releases.

## [Unreleased]

### Added
- **Adoption-metrics collector** - `scripts/collect-adoption-metrics.mjs` collects and dates the public-API-reachable adoption-metrics fields (#25217). Landed after the v0.4.0 tag was cut, so it rides the next release.

## [v0.4.0] - 2026-12-05

The AI-native observability milestone: the AI/ML workload visibility and operations layer for Kubernetes that shipped incrementally inside the v0.3.x line now carries its own version. Theme notes on the [v0.4.0 release page](https://github.com/kubestellar/console/releases/tag/v0.4.0).

### Added
- **llm-d stack monitoring** - first-class support for llm-d inference serving: EPP routing cards, model endpoint health, autoscaler status, and disaggregated serving topology (`web/src/components/cards/llmd/`).
- **Drasi reactive pipelines** - real-time change-feed dashboard for Drasi continuous queries, sources, and reactions across deployment modes, with a reactive-graph canvas (`web/src/components/cards/drasi/`).
- **kagent/kagenti integration** - full agent lifecycle management through MCP-compatible interfaces (`KagentAgentListCard`, `KagentStatusCard`).
- **Nightly E2E expansion** - automated end-to-end coverage across all 8 llm-d deployment guides on OpenShift (`nightly-llmd-guides.yml`).
- **i18n** - 9 locales shipped (`de`, `en`, `es`, `fr`, `hi`, `it`, `ja`, `pt`, `zh`) with lazy-loaded bundles and an i18n compliance E2E spec.
- **Saved Filter Sets** - snapshot all filters into named presets; merged Project Selector and Filter Panel into a single dropdown.
- **G204 exec-site ledger** - CI gate for subprocess exec sites across `pkg/`, `cmd/`, `internal/` (#25269).

### Fixed
- Keep namespace deletion confirmation open and prevent repeat submissions while a deletion is pending.
- Keep cluster-group creation open with a pending state until saving completes, and allow retry after a failed CR creation.
- Routed unguarded `localStorage` reads/writes through the existing safe-storage helpers so quota/private-browsing errors cannot crash components.
- Improve light and dark mode contrast for heat maps, chart legends, saved-filter colors, marketplace theme previews, and the ACMM badge preview.
- **Accessibility** - keyboard activation for card rows, drill-downs, cluster clickables, and dropdown menus.
- **Auth hardening** - JWT signature validation before request-exemption, GA4 telemetry on auth failure paths, agentFetch migration for kc-agent calls.
- Nightly releases no longer overwrite the stable Homebrew formula.

### Security
- Signed releases with SLSA provenance and scoped workflow permissions (OpenSSF Scorecard improvements).

## [v0.3.29] - 2026-05-31

### Added
- Added tests for Stellar API handlers, RBAC/client wrappers, and the Stellar SQLite store.

### Fixed
- Added retry logic to the GA4 Error Monitor for transient API failures.
- Fixed SSE `stellar/stream` demo responses to return the correct content type.
- Fixed blank pages in `LightweightShell` routes and improved unknown-route handling.
- Fixed the multi-tenancy sidebar navigation routing mismatch.
- Fixed settings toggles not persisting after navigation.

## [v0.3.28] - 2026-05-24

### Added
- Added Vitest coverage for `CardToolbar` and direct unit coverage for `CardLoadingState`.
- Upgraded `gh-aw` and refreshed compiled workflow assets.

### Changed
- Parallelized per-repository run fetching plus reward and pull-request data collection.

### Fixed
- Added a DNS lookup timeout and a kubectl request queue cap.
- Fixed kubectl proxy test failures caused by the queue-cap work.
- Fixed the pod count Playwright test to target the correct UI surface.

## [v0.3.27] - 2026-05-17

### Added
- Added new screenshots tied to recent UI issues and an E2E test for Stellar auto-start on console load.

### Changed
- Reorganized the Stellar console layout to match the UI improvement spec.
- Split several large frontend and backend modules into focused components and handlers.
- Moved additional user-facing strings to i18n.

### Fixed
- Cleared the SSE reconnect timer on unmount and wired missing `isRefreshing` state.
- Auto-started Stellar on console load and corrected the deploy project count.
- Corrected mission-control deploy-stage text and sidebar button behavior.
- Corrected mission status handling after successful rollback completion.
- Handled API 404s in the KB validation workflow.
- Prevented missions from being marked failed while waiting for user confirmation.
- Resolved stale-closure, topology cache-key, and abort-controller cleanup issues.
- Fixed i18next pluralization usage and WebSocket goroutine/write error handling.

### Security
- Added fork guards to multiple `pull_request_target` and related workflows.

[Unreleased]: https://github.com/kubestellar/console/compare/v0.4.0...HEAD
[v0.4.0]: https://github.com/kubestellar/console/releases/tag/v0.4.0
[v0.3.29]: https://github.com/kubestellar/console/releases/tag/v0.3.29
[v0.3.28]: https://github.com/kubestellar/console/releases/tag/v0.3.28
[v0.3.27]: https://github.com/kubestellar/console/releases/tag/v0.3.27
