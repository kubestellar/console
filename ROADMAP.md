# KubeStellar Console Roadmap

This document outlines the planned direction for KubeStellar Console. It is a living document and will be updated as priorities evolve based on community feedback, user needs, and ecosystem changes.

**Last Updated:** 2026-12-15

## Completed Milestones

### v0.1 — Foundation (Q3 2025)
- Multi-cluster dashboard with real-time health monitoring
- Helm release tracking across clusters
- Pod, deployment, and event monitoring cards
- Demo mode with MSW mock data for offline usage
- GitHub OAuth authentication
- Dark/light theme support

### v0.2 — Intelligence Layer (Q4 2025)
- AI-powered missions system with Claude and kagent integration
- Community missions browser with console-kb knowledge base
- Contributor rewards system with leaderboard and coin economy
- 80+ dashboard cards covering CNCF ecosystem
- GPU monitoring cards (overview, inventory, utilization, reservations)
- OPA, Kyverno, Falco, and Trivy security cards
- ArgoCD application monitoring
- Drag-and-drop dashboard customization with card catalog

### v0.3 — Scale & Operations (Q1–Q2 2026)
- **Console Studio** — Visual dashboard builder with AI card generation
- **Mission Control** — Guided CNCF project deployment with Flight Plan blueprint, phased launch, and AI-assisted cluster assignment; dry-run mode and kind cluster E2E tests
- **Orbital Maintenance** — Automated cluster maintenance missions with scheduling
- **Benchmark streaming** — Real-time vLLM/llm-d performance data via Google Drive with hardware leaderboards
- **GPU namespace drill-down** — Per-GPU-type, per-node allocation views
- **Workload import dialog** — YAML, Helm, GitHub, and Kustomize import support
- **NPS survey system** — In-app Net Promoter Score feedback collection
- **VCluster and KubeVirt** cards for virtualized workloads
- **Marketplace** — Community card preset marketplace with 45+ CNCF project templates
- **OpenSSF Scorecard improvements** — Signed releases, SLSA provenance, scoped workflow permissions
- 160+ total dashboard cards
- Nightly and weekly automated releases with Helm OCI chart publishing
- Comprehensive Auto-QA workflows for code quality, governance, and UI consistency
- Contributor leaderboard with GitHub-synced rewards
- **AI Missions UX** — Message edit/resend, microphone input, scroll-to-bottom, draft click-to-open, history toggle panel, mission sort by activity, retry on failure, response cancellation
- **Auth hardening** — GA4 telemetry on auth failure paths (SSE 401, WS token missing, agent token failure, session refresh), agentFetch migration for all kc-agent calls, HS256-only JWT parsing (TAG-Security fix)
- **kc-agent API expansion** — `/nvidia-operators`, `/events/stream` SSE, `/federation/detect`, agent token bridging to frontend
- **Responsive container-query rollout** — Phase 3a/3b across 63 files: responsive skeleton grids, flex-wrap in CNCF status cards
- **Test infrastructure** — Coverage from 0% to 91%: 10,000+ unit tests, 12-shard parallel coverage, coverage regression guard with auto-issue, post-merge Playwright verification against production
- **Code quality automation** — UI/UX standards scanner with Storybook and Playwright visual regression, post-build vendor safety checks, MSW catch-all for unmocked routes
- **Backend refactoring** — Monolith splits: sqlite.go (3,321 → 8 files), server_http.go/server_ai.go/server_operations.go into domain handlers, CardWrapper.tsx into 4 sub-components; 609 fmt.Sprintf calls converted to structured slog fields
- **ArgoCD ApplicationSet** integration with security fixes
- **Saved Filter Sets** — Snapshot all filters into named presets; merged Project Selector and Filter Panel into single dropdown
- **Learn dropdown** — Auto-populated from YouTube playlist with video tutorials
- **Claude Code GitHub Action** — AI-assisted PR review and issue triage via Claude Opus 4.6

## v0.4 — AI-Native Observability (Target: Q4 2026–Q1 2027)

This milestone crystallizes the near-term roadmap items into a cohesive theme: establishing KubeStellar Console as the canonical AI/ML workload visibility and operations layer for Kubernetes.

### Core Scope — Delivered

- **llm-d stack monitoring** — First-class support for llm-d inference serving: EPP routing, model endpoint health, autoscaler status, disaggregated serving topology. Delivered: `web/src/components/cards/llmd/` with EPP routing cards and Sparkline coverage.
- **Drasi reactive pipelines** — Real-time change-feed dashboard for Drasi continuous queries, sources, and reactions across deployment modes (drasi-server, drasi-platform, CRD-based). Delivered: `web/src/components/cards/drasi/` reactive-graph canvas, pipeline modals, and 60+ unit tests for the graph utilities.
- **kagent/kagenti integration** — Full agent lifecycle management through MCP-compatible interfaces. Delivered: `kagent` and `kagenti` card suites.

### Quality & Testing

- **Nightly E2E expansion** — Nightly verification for the 8 llm-d deployment guides on OpenShift. Delivered: `nightly-llmd-guides.yml` runs the 8-guide matrix on self-hosted OpenShift runners daily with per-guide status reporting. Coverage depth is uneven and tracked honestly here: `workload-variant-autoscaler` runs end-to-end (deploy, reconciliation, scaling verification); the other 7 guides run scaffold-level checks (cluster-access validation, `scripts/llmd-guides/README.md` marks them Scaffold) pending full implementations. Green runs mean all scripts passed at their current depth, not that all 8 guides are end-to-end verified.
- **Marketplace v2** — Require live data hooks, unified controls, demo data, and install links for all card presets; community review process. Delivered: the definition of done lived where the work happened, in kubestellar/console-marketplace `docs/MARKETPLACE-V2-ACCEPTANCE.md` (tracked by console-marketplace#1079, closed 2026-12-13 with every checklist item verified on that repository's main: the unified-controls validator arm landed in console-marketplace#1123, the install-links check in #1226, and the last skip-listed card families adopted the shared controls header in #1327, leaving `UNIFIED_CONTROLS_SKIP` empty and the static validator passing clean); the preset review rubric lives in that repository's CONTRIBUTING.md. What remains of marketplace work is ordinary per-preset maintenance in that repository, not this milestone's gate.

### UX & Accessibility

- **i18n completeness** — Eliminate all hardcoded English strings; prepare for community localization contributions. Largely delivered on the source side: 9 locales shipped (`de`, `en`, `es`, `fr`, `hi`, `it`, `ja`, `pt`, `zh`) with lazy-loaded locale bundles and an i18n compliance E2E spec, and the Auto-QA findings track remaining hardcoded strings. Measured on the translation side (#25400): every non-English locale carries 55.5% of the English key set (5266 of 9492 keys present, 4226 missing, the near-identical gap in all eight, including core UI strings; re-measured 2026-12-15 by `scripts/check-locale-coverage.mjs`, which floors it), and the Crowdin sync path has been paused since March - reviving or replacing the translation channel is the open item, and with #25400 closed on its measurement deliverable it currently has no open tracker.
- **Accessibility audit** — Replace remaining `window.confirm()` dialogs, add ARIA labels, keyboard navigation for all interactive elements. In progress: keyboard activation for card rows, drilldowns, cluster clickables, and dropdown menus landed 2026-12-01, and the `window.confirm()` migration is complete (verified 2026-12-07: every remaining `window.confirm` mention in `web/src` is a comment recording a past replacement, not a live call; destructive actions use the themed `ConfirmDialog`). ARIA and modal-safety work is surfaced as per-incident Auto-QA findings; none is currently open, so there is no standing backlog to track beyond the component-consistency line below.
- **GA4 UX funnel** — Measure conversion from landing to agent install to first mission; identify and fix drop-off points. In progress: the funnel stages, per-stage GA4 query basis, and derived conversion rates are defined in `docs/ADOPTION-METRICS.md` ("UX Funnel"); the remaining work is filling the `_TBD_` values from GA4 and acting on the drop-off points they show.
- **Component consistency** — Migrate remaining raw HTML elements to shared UI components (Button, Modal, Dialog); standardize modal visibility patterns. In progress with a measurable denominator: 564 raw form-element violations sit in the lint baseline as of 2026-12-07 (354 raw `<input>`, 166 raw `<select>`, 44 raw `<textarea>`; 558 of them under `web/src/components/`), each naming the shared component to use. The lint-baseline ratchet is the convergence mechanism - entries only shrink, and a new violation fails its PR - so the number is re-derivable from `web/.eslint-baseline.json` at any time.

### Community Health

- **Adopters program** — Populate ADOPTERS.MD with confirmed production users; define maturity tiers (install-mission vs. production deployment). In progress: 13 adopter entries with sandbox/incubating maturity tiers; production-deployment adopters still needed.
- **Contributor onboarding** — Establish PR triage SLA, define `ai-needs-human` escalation path, and publish contributor guide update. In progress: the good-first-issue queue is seeded (four scoped open issues carry the label) and CONTRIBUTING.md's Where to Start section now links that label query instead of naming individual issues (#25391), so the entry point cannot go stale; the advancement-request issue template landed (#25390); the PR triage SLA's automation landed (daily `pr-sla-monitor.yml` + weekly `pr-triage-report.yml`, RFC flipped to accepted, #25234). Remaining: none — this line is delivered.
- **Adoption metrics** — Replace all `TBD` fields in `docs/ADOPTION-METRICS.md` with real measurements before any CNCF application. In progress: the public-API subset is collected and dated by `scripts/collect-adoption-metrics.mjs` (#25217, first snapshot 2026-12-05: 15 fields including stars, forks, contributors, 30-day issue/PR volumes, marketplace presets, install missions, adopter integrations), and the weekly refresh workflow `adoption-metrics-ga4.yml` now runs it ahead of the GA4 collector every Monday 08:17 UTC (#25794 landed the public-API step; #25488 the workflow). One further public source is identified and tracked: Homebrew formula install analytics (#25486, no credentials, kc-agent at 128 installs/30d in the 2026-12-08 live check). The GA4 arm's collection half is runtime-proven: after the ESM-resolution fix (#25839, Dec 14), the Dec-15 04:44 UTC run completed both arms and rendered the snapshot diff (owner-verified, tracker #25838 closed on that evidence), then failed only publishing on the protected-main rejection (#25879), whose PR-publish fix (#25880) landed the same morning; the cadence is proven by the first run green through publish (Monday 2026-12-21, or a `workflow_dispatch` dry run before it; with the tracker closed owner-verified, the readiness doc's gate-3 line carries that watch). Remaining: 69 `_TBD_` placeholder fields as of 2026-12-15, all owner-access (GA4 analytics and UX funnel, community-channel counts, telemetry-derived metrics, the Kubernetes distribution matrix, and token-gated registry pull counts). This is the hard gate for any CNCF incubation application.

## Near-Term (Q4 2026 — Q1 2027)

Focus: the `v0.4.0` minor release is cut (published 2026-12-05, #25217), `v0.4.1` (2026-12-06) recorded the 34-commit tag range its release-pipeline fixes could not, and `v0.4.2` (2026-12-13) is the first weekly stable cut with both release-pipeline fixes inside it - the weekly-baseline fix (#25243, weekly `has_changes` now measures from the last stable tag) and the floating-tag fix (#25244, `:latest` and the Helm index head gate on non-prerelease releases) - so the release channel's structural starvation is repaired. The v0.4.2 tag still lost the fold race by 4m38s (#25805), and that race's structural fix landed the following week: the scheduled daily fragment fold (`changelog-fragment-fold.yml`, #25821, first run 2026-12-15 06:43 UTC) keeps `changelog.d/` empty by construction, leaving the `[Unreleased]` → version-section promotion as the one deliberate pre-tag act per release (tracked on #25805). So close out the remaining v0.4 Quality/Testing, UX, and Community Health items above, then CNCF incubation readiness: fill the remaining `_TBD_` fields in `docs/ADOPTION-METRICS.md` (77 as of 2026-12-08, all owner-access: GA4, community channels, telemetry, and the distribution matrix - the public-API subset is scheduled weekly by `adoption-metrics-ga4.yml` since #25794 landed its public-API step, and the Homebrew arm is tracked in #25486; the GA4 arm's first scheduled run failed on module resolution, fixed by #25839, and awaits its first green run to prove the cadence), expand the adopters program beyond install-mission maturity, and establish contributor onboarding. The v0.4 core scope (llm-d, Drasi, kagent/kagenti) is delivered; the milestone now completes when its measurement and community gates do.

- **Stellar GA decision** — Decide and record the maturity position of the Stellar subsystem (~21,000 lines, 15 SQLite tables, 49 routes shipping in every build) against the four-criterion GA gate defined by the as-built review (`docs/plans/STELLAR-ARCHITECTURE-REVIEW.md` §4): (1) both event-ingress paths verifiably delivering events in a deployed environment — the code repair landed (#25499: kc-agent now posts to the real `/api/stellar/events` route with the shared agent token, and the timeline collector's Stellar sink is wired in production; #25528 repaired the missing CSRF header on the forward), the deployed-environment verification is now runnable end to end (`.github/workflows/stellar-ga-criterion1-verify.yml` + `scripts/stellar-ga-criterion1-verify.mjs`, issue #25533: the signed-admin-session arm verifies the HTTP ingress path — ingest 202, the system-user notification row, the SSE broadcast — and seeds a real cluster Warning event through the live fixture manifest for the timeline-collector arm; the agent-token Bearer arm on the live deployment waits on the owner provisioning `CONSOLE_LIVE_AGENT_TOKEN`, Option A of the #25533 decision record) but has not yet produced evidence: the workflow's only run so far (2026-12-10) failed at job setup on the action-pin typo #25649/#25650 fixed the same morning, and the first scheduled attempt against the fixed pin is Thursday 2026-12-17 03:41 UTC, with the owner dispatch (`gh workflow run stellar-ga-criterion1-verify.yml -R kubestellar/console --ref main`) the faster path, tracked on #25600; (2) the `SECURITY-AI.md` threat-model row — landed (#25498: Stellar is the sixth LLM surface with all six threat categories walked); (3) policy fields enforced or gone — landed (#25500: the unread fields are removed and the `STELLAR_DISABLE_AUTOFIX` kill switch governs the autonomy boundary); (4) an E2E test exercising agent → backend → notification → solve without test-only injection — landed (#25527: `web/e2e/stellar-solve-flow.spec.ts` drives the real agent-token ingress end to end - dev-mode login, 401/403 negative arms, ingest 202, notification and solve frames on the SSE stream - and `fullstack-e2e.yml` runs it in CI green; #25528 also fixed the CSRF header the forward was missing). When criterion 1 lands, the project records Stellar as GA or records why not; feature work (operator, vector memory, provider chains) is explicitly not part of the gate. History: the milestone line was added by #17763 tracking #17757, lost in the June 2026 roadmap churn, and #17757 closed not-planned for lack of a decision input — the review (merged as #25481) is that input. This line restores the roadmap position (tracking #25518; the two outstanding criteria were tracked and closed on #25524).

## Mid-Term (Q1–Q2 2027)

- **GitOps integration milestone** — First-class Flux + Argo CD support with observability parity, declarative Console configuration, and Mission Control deep links; see `docs/plans/GITOPS-INTEGRATION-RFC.md`. Track 1 (Flux Sources completion plus the GitOps dashboard preset) is delivered in #25340; Track 2's `ConsoleConfiguration` schema and reconciliation contract are delivered (#25370) and its implementation is tracked in #25377; Track 3 (Mission Control deep links) is tracked in #25379.
- **Multi-tenant RBAC** — Role-based access control for teams sharing a Console instance, with namespace-scoped permissions
- **Plugin architecture** — Extensible card and mission system allowing third-party developers to build custom dashboard components; see `docs/plans/PLUGIN-ARCHITECTURE-RFC.md`. Phase 0 (the `v1alpha1` manifest contract and extension-surface inventory) is delivered and tracked in #25404; Phase 1 (frontend card plugin loader) is unimplemented.
- **Helm operator** — Kubernetes operator for fleet-wide Console deployment and lifecycle management
- **Enhanced AI missions** — AI-assisted troubleshooting missions that diagnose cluster issues and suggest remediation steps
- **Offline/air-gapped mode** — Full Console functionality without internet connectivity for restricted environments
- **CNCF incubation preparation** — Governance documentation, adopters program, and community growth metrics; target application after the v0.4 adoption-metrics gate closes (see Near-Term). The criterion-by-criterion status of every incubation requirement lives in `docs/plans/CNCF-INCUBATION-READINESS.md`
- **Third-party security audit** — Engage CNCF-sponsored auditors (e.g., ADA Logics) for a formal code security audit; required gate for CNCF incubation
- **Multi-model AI backend** — Support for multiple LLM providers (OpenAI, Ollama, vLLM) behind a unified mission interface, reducing vendor lock-in
- **Webhook-driven card updates** — Push-based card refresh via Kubernetes webhooks instead of polling, reducing API server load on large clusters
- **Custom alert rules** — User-defined threshold alerts on any card metric, with notification channels (Slack, email, PagerDuty)

## Long-Term (2027+)

- **Policy engine** — Built-in policy authoring, testing, and enforcement with OPA/Gatekeeper integration
- **AI-assisted operations** — Proactive anomaly detection, capacity planning, and automated incident response via MCP
- **Federation** — Console-to-Console federation for organizations managing multiple Console instances across regions
- **Compliance dashboards** — Automated compliance reporting against CIS benchmarks, SOC 2, and HIPAA requirements
- **Collaborative dashboards** — Real-time multi-user dashboard editing with presence indicators and conflict resolution
- **Workflow automation** — Visual workflow builder for multi-step cluster operations (rolling upgrades, canary deployments, disaster recovery runbooks)
- **Embedded terminal** — In-browser kubectl/helm terminal with context-aware autocomplete, scoped to the user's RBAC permissions

## Non-Goals

KubeStellar Console intentionally does **not** aim to:

- **Replace kubectl** — Console is a visual companion, not a CLI replacement. Power users should continue using kubectl, helm, and other CLI tools directly.
- **Be a general-purpose IDE** — While Console includes AI-powered features, it is not a code editor or development environment.
- **Manage non-Kubernetes workloads** — Console focuses exclusively on Kubernetes clusters and cloud-native workloads.
- **Provide its own container runtime** — Console observes and manages existing clusters; it does not provision infrastructure.
- **Compete with commercial APM tools** — Console provides operational visibility, not deep application performance monitoring. Use Datadog, New Relic, or Grafana for APM.

## How to Influence the Roadmap

We welcome community input on priorities:

- **GitHub Issues** — Open an issue on [kubestellar/console](https://github.com/kubestellar/console/issues) with the `enhancement` label
- **Discussions** — Join [#kubestellar-dev on Slack](https://cloud-native.slack.com/channels/kubestellar-dev)
- **Mailing List** — Email [kubestellar-dev@googlegroups.com](mailto:kubestellar-dev@googlegroups.com)
