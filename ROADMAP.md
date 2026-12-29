# KubeStellar Console Roadmap

This document outlines the planned direction for KubeStellar Console. It is a living document and will be updated as priorities evolve based on community feedback, user needs, and ecosystem changes.

**Last Updated:** 2026-12-29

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

- **Nightly E2E expansion** — Nightly verification for the 8 llm-d deployment guides on OpenShift. Delivered: `nightly-llmd-guides.yml` runs the 8-guide matrix on self-hosted OpenShift runners daily with per-guide status reporting; outage on record: the self-hosted runner lost the `oc` CLI by 2026-09-24 at the latest, every nightly run since skipped all 8 guides while the tracker reported "100% (0/8 passed)" (#26088), and the report header now labels dark runs instead of passing them. Coverage depth is uneven and tracked honestly here: `workload-variant-autoscaler` runs end-to-end (deploy, reconciliation, scaling verification); the other 7 guides run scaffold-level checks (cluster-access validation, `scripts/llmd-guides/README.md` marks them Scaffold) pending full implementations. Green runs mean all scripts passed at their current depth, not that all 8 guides are end-to-end verified.
- **Marketplace v2** — Require live data hooks, unified controls, demo data, and install links for all card presets; community review process. Delivered: the definition of done lived where the work happened, in kubestellar/console-marketplace `docs/MARKETPLACE-V2-ACCEPTANCE.md` (tracked by console-marketplace#1079, closed 2026-12-13 with every checklist item verified on that repository's main: the unified-controls validator arm landed in console-marketplace#1123, the install-links check in #1226, and the last skip-listed card families adopted the shared controls header in #1327, leaving `UNIFIED_CONTROLS_SKIP` empty and the static validator passing clean); the preset review rubric lives in that repository's CONTRIBUTING.md. What remains of marketplace work is ordinary per-preset maintenance in that repository, not this milestone's gate.

### UX & Accessibility

- **i18n completeness** — Eliminate all hardcoded English strings; prepare for community localization contributions. Largely delivered on the source side: 9 locales shipped (`de`, `en`, `es`, `fr`, `hi`, `it`, `ja`, `pt`, `zh`) with lazy-loaded locale bundles and an i18n compliance E2E spec, and the Auto-QA findings track remaining hardcoded strings. Measured on the translation side (#25400, re-measured 2026-12-19, #26145): every non-English locale carries 55.2% of the English key set (5260 of 9535 keys present, 4275 missing, the near-identical gap in all eight, including core UI strings; `scripts/check-locale-coverage.mjs` floors the present count and ratchets the value-identity side #26044), and the authenticity split matters as much as the presence count: 5059-5179 of each locale's 5260 present keys are byte-identical to the English source (placeholders the February 2026 Crowdin sync seeded before it paused in March), leaving 81-201 keys per locale with a real translation (`--json` emits the split per locale). The Crowdin sync path has been paused since March - the channel decision landed on #26314 (2026-12-28: revive Crowdin), and the revival's follow-up work (owner Crowdin access, the tier decision, the placeholder translation pass) is tracked in #26642.
- **Accessibility audit** — Replace remaining `window.confirm()` dialogs, add ARIA labels, keyboard navigation for all interactive elements. In progress: keyboard activation for card rows, drilldowns, cluster clickables, and dropdown menus landed 2026-12-01, and the `window.confirm()` migration is complete (verified 2026-12-07: every remaining `window.confirm` mention in `web/src` is a comment recording a past replacement, not a live call; destructive actions use the themed `ConfirmDialog`). ARIA and modal-safety work is surfaced as per-incident Auto-QA findings; none is currently open, so there is no standing backlog to track beyond the component-consistency line below.
- **GA4 UX funnel** — Measure conversion from landing to agent install to first mission; identify and fix drop-off points. In progress: the funnel stages, per-stage GA4 query basis, and derived conversion rates are defined in `docs/ADOPTION-METRICS.md` ("UX Funnel"), and the second green-through-publish refresh (Monday 2026-12-28, refresh PR #26618) measured all four stages: 178 landing users, 6 agent-connect users (all hostnames, the widened stage-2 query #26317), 4 first-mission users, and 0 first-mission completions - so the measured drop-off points are stage 1 to 2 (3.4% connect) and stage 3 to 4 (0% completion, zero completed missions in the window), and the end-to-end conversion is 0%. Both measurement gaps the first snapshot (2026-12-21, #26284) named were fixed in code ahead of that run: the collector records a zero-row GA4 response as a measured zero, not `_TBD_` (#26298, fixed by #26304, red-first fixture included), and the stage-2 query no longer filters to the hosted hostname (#26315, fixed by #26317), so the stage-2 count of 6 is a real measurement across both populations (stages 1/3/4 hosted-only, stage 2 all-hostnames, the two-population split the doc's caveat states per-stage). Measurement is no longer the blocker on this line: the drop-off actions the numbers name - why 96.6% of landing users never connect an agent, and why none of the 4 mission-starting users completed one - are the remaining work, tracked by the same rows.
- **Component consistency** — Migrate remaining raw HTML elements to shared UI components (Button, Modal, Dialog); standardize modal visibility patterns. In progress with a measurable denominator: 564 raw form-element violations sit in the lint baseline as of 2026-12-07 (354 raw `<input>`, 166 raw `<select>`, 44 raw `<textarea>`; 558 of them under `web/src/components/`), each naming the shared component to use. The lint-baseline ratchet is the convergence mechanism - entries only shrink, and a new violation fails its PR - so the number is re-derivable from `web/.eslint-baseline.json` at any time.
- **Component reference coverage** — Give the `docs/components/` reference program a completion criterion (issue #26447): every card component listed in `INVENTORY.md` either has a reference page matching its component name or carries a recorded deferral with a reason, so "document the cards" becomes a number a reader can check instead of an unbounded per-card queue. Re-measured 2026-12-29 after adding the LLMdConfigurator page (`b99fc21`, #26670). 55 of the 186 INVENTORY card components match a `docs/components/` page by name or file basename (131 undocumented). Earlier measurements were 43 on 2026-12-24, then 46 at `f8c706d`, 47 at `f2c2183`, 51 at `e06b915`, 54 at `6b36e7b`. Against the full registered card universe (`card-registry-manifest.json`, 364 types) the 74 existing pages cover 20.3% by the page-count ratio, and the v0.4 core suites sit at kagenti 8/9 (undocumented: KagentiStatusCard), llm-d 11/14, drasi 1 page. The measurement is a join any reader can re-run: each INVENTORY row's component name or file basename against the page names in `docs/components/` (TEMPLATE.md and the criteria page excluded). Suite order for the remaining work: v0.4 core suites first (the remaining kagenti card, the 3 undocumented llm-d rows, the drasi suite), then the remaining INVENTORY sections; the per-card outreach issues keep flowing as the mechanism, this line is the target they converge toward. The gate is now shipped: `scripts/check-component-doc-coverage.sh` recomputes the join and fails any PR where the measured count and the floor in `.github/component-doc-coverage-floor.txt` disagree, in either direction - a new page without a floor raise is the drift class this ends - with `.github/component-doc-coverage-allowlist.txt` as the recorded-deferral shape (#26568, whose merge closed it; its wiring half landed with #26609 - the gate now runs on every PR touching the join's paths, and caught three page-adding drift PRs on Dec-27/28 until #26641 raised the floor to 54). One structural gap stays open on this line: the criterion's denominator misses the config-driven card universe (the 79 `CARD_CONFIGS` types with no INVENTORY row at all, plus 37 that match a row only by its snake id, re-measured 2026-12-29), where 9 existing pages document cards the INVENTORY join cannot see - counted together the program covers 64 of 265 card surfaces (24.2%), and the denominator fix rides #26662 (script-side, any lane).

### Community Health

- **Adopters program** — Populate ADOPTERS.MD with confirmed production users; define maturity tiers (install-mission vs. production deployment). In progress: 13 adopter entries with sandbox/incubating maturity tiers; production-deployment adopters still needed.
- **Contributor onboarding** — Establish PR triage SLA, define `ai-needs-human` escalation path, and publish contributor guide update. In progress: the good-first-issue queue was seeded (four scoped open issues carried the label at the December seed) and CONTRIBUTING.md's Where to Start section now links that label query instead of naming individual issues (#25391), so the entry point cannot go stale; the advancement-request issue template landed (#25390); the PR triage SLA's automation landed (daily `pr-sla-monitor.yml` + weekly `pr-triage-report.yml`, RFC flipped to accepted, #25234). The monthly ladder review is live as a mechanism: the January 2027 review is pre-registered in `docs/COMMUNITY.md` with the current contributor cohort seeded (issue #26133), so the bench-depth half of this line has a dated record that cannot be silently skipped. One gap reopened 2026-12-26 (https://github.com/kubestellar/console/issues/26545, closed the same day on its record half) and recurred 2026-12-29 (#26663): the linked GFI query returned zero open issues again after the two demonstration seeds merged (Dec-28) and the per-card documentation series completed its arc with no successor — the December series converted seven first-time contributors (the cohort the January ladder review pre-registers), so an empty queue is a proven-conversion funnel with no supply. Remaining: keep the queue floor (3-5 open GFI-labeled issues, labeled at filing, tracked by #26663) so the entry point CONTRIBUTING names is never empty again.
- **Adoption metrics** — Replace all `TBD` fields in `docs/ADOPTION-METRICS.md` with real measurements before any CNCF application. In progress: the public-API subset is collected and dated by `scripts/collect-adoption-metrics.mjs` (#25217, first snapshot 2026-12-05: 15 fields including stars, forks, contributors, 30-day issue/PR volumes, marketplace presets, install missions, adopter integrations), and the weekly refresh workflow `adoption-metrics-ga4.yml` now runs it ahead of the GA4 collector every Monday 08:17 UTC (#25794 landed the public-API step; #25488 the workflow). One further public source is identified and tracked: Homebrew formula install analytics (#25486, no credentials, kc-agent at 128 installs/30d in the 2026-12-08 live check). The cadence is now proven end-to-end: after the ESM-resolution fix (#25839, Dec 14) and the PR-publish fix (#25880, same-day fix for the protected-main rejection #25879), the Monday 2026-12-21 08:17 UTC scheduled run completed both arms green and published through refresh PR #26284 (merged 08:49:21Z), writing 37 measured fields (4 public-API + 33 GA4: web analytics, geography, traffic sources, dashboard engagement, funnel stages 1/3, mission and fixer and nudge events). Remaining: 33 `_TBD_` table rows as of the 2026-12-28 snapshot (refresh PR #26618 filled the two funnel rows the Dec-21 snapshot left at `_TBD_`), of which four GA4 rows need owner-only custom-dimension registration (`card_count`, `title` on #25980, whose companion note adds `failure_family`, `controller_kind` on the GitOps pair), and the rest need owner access (community-channel counts, telemetry-derived metrics, the Kubernetes distribution matrix, token-gated registry pull counts). This is the hard gate for any CNCF incubation application.

## Near-Term (Q4 2026 — Q1 2027)

Focus: the `v0.4.0` minor release is cut (published 2026-12-05, #25217), `v0.4.1` (2026-12-06) recorded the 34-commit tag range its release-pipeline fixes could not, and `v0.4.2` (2026-12-13) is the first weekly stable cut with both release-pipeline fixes inside it - the weekly-baseline fix (#25243, weekly `has_changes` now measures from the last stable tag) and the floating-tag fix (#25244, `:latest` and the Helm index head gate on non-prerelease releases) - so the release channel's structural starvation is repaired. The v0.4.2 tag still lost the fold race by 4m38s (#25805), and that race's structural fix landed the following week: the scheduled daily fragment fold (`changelog-fragment-fold.yml`, #25821, first run 2026-12-15 06:43 UTC) keeps `changelog.d/` empty by construction, leaving the `[Unreleased]` → version-section promotion as the one deliberate pre-tag act per release (tracked on #25805). So close out the remaining v0.4 Quality/Testing, UX, and Community Health items above, then CNCF incubation readiness: fill the remaining `_TBD_` fields in `docs/ADOPTION-METRICS.md` (33 table rows as of the 2026-12-28 snapshot, the second green-through-publish refresh #26618: four GA4 rows on the owner-only custom-dimension registration #25980 covers with its companion pair, the rest owner-access - GA4, community channels, telemetry, and the distribution matrix - with the public-API subset scheduled weekly by `adoption-metrics-ga4.yml` since #25794 landed its public-API step, the Homebrew arm tracked in #25486, and the weekly cadence proven end-to-end by the 2026-12-21 and 2026-12-28 runs through refresh PRs #26284 and #26618), expand the adopters program beyond install-mission maturity, and establish contributor onboarding. The v0.4 core scope (llm-d, Drasi, kagent/kagenti) is delivered; the milestone completes when the exit checklist below does.

### v0.4 exit checklist

Added 2026-12-19 (issue #26134), so milestone completion is a list a reader can check rather than a judgement assembled from four prose sections. One box per gate the focus paragraph names; each carries its verifiable done condition and its current state with a date (re-date on refresh). The incubation gates that live in the criterion-level view are linked, not duplicated.

- [ ] **Adoption-metrics `_TBD_` fill** — done when the weekly refresh fills the GA4-defined rows it can measure and the remainder are either measured or carry a named owner step. Current state: the cadence is proven green-through-publish twice over (2026-12-21 refresh PR #26284, 2026-12-28 refresh PR #26618; the second filled the two funnel rows the first could not, leaving 33 `_TBD_` table rows). Four rows wait on the owner-only GA4 custom-dimension registration (#25980 plus its companion pair); the rest wait on owner-access sources (community-channel counts, telemetry-derived metrics, the distribution matrix, token-gated registry pull counts).
- [ ] **Locale translation channel** — done when a live translation channel exists and the non-English coverage floor tightens past the measured 55.2% (5260 of 9535 keys, re-measured 2026-12-19) with the authenticity split moving with it (81-201 real translations per locale today; 5059-5179 of the present keys are English placeholders, so presence alone is not localization). Current state: the channel decision landed on #26314 (2026-12-28: revive Crowdin); the revival's follow-up work - owner Crowdin access, the tier decision, and the placeholder translation pass - is tracked in #26642, which also records the measured split and the `--json` probe that reads it.
- [ ] **Adopters depth** — done when the tier tables carry production-deployment entries (the maturity tiers are defined; 13 entries today are install-mission/sandbox maturity). Current state: production-deployment adopters still needed; the outreach campaign is prepared but declined for now under the #25542 ruling's evidence bar.
- [ ] **UX funnel values** — done when no `_TBD_` remains in the funnel table in `docs/ADOPTION-METRICS.md` ("UX Funnel") and the drop-off points it shows have been acted on. Current state: the 2026-12-28 refresh (PR #26618) filled the table - all four stages measured (178 landing, 6 agent-connect, 4 first-mission, 0 first-mission-completion users), so no `_TBD_` remains in the funnel table and the first half of this box's done condition is met. The second half (drop-off points acted on) is the open work: the measured drop-offs are stage 1 to 2 (3.4% of landing users connect an agent) and stage 3 to 4 (none of the 4 mission-starting users completed a mission in the window), so the box waits on actions against those two numbers, not on more measurement.
- Incubation gates (GTR, maintainer bench, access-control evidence): see the criterion-level view in `docs/plans/CNCF-INCUBATION-READINESS.md`, which records their state and trackers; this checklist does not duplicate them.

- **Stellar GA decision — RECORDED GA (2026-12-16)** — The owner decided and recorded Stellar as GA. All four criteria of the as-built review gate (`docs/plans/STELLAR-ARCHITECTURE-REVIEW.md` §4) are met: (1) both event-ingress paths verified in a deployed environment — the criterion-1 evidence run completed green on 2026-12-16 (run 49801862578: signed-admin-session arm verified HTTP ingest 202, the system-user notification row, the SSE broadcast, and a seeded live Warning event through the timeline-collector arm; repairs #25499/#25528); (2) `SECURITY-AI.md` threat-model row landed (#25498); (3) policy fields enforced or gone (#25500); (4) agent → backend → notification → solve E2E without test-only injection (#25527). Decision tracked on #25600. Feature work (operator, vector memory, provider chains) remains roadmap work outside the gate.

## Mid-Term (Q1–Q2 2027)

- **GitOps integration milestone** — First-class Flux + Argo CD support with observability parity, declarative Console configuration, and Mission Control deep links; see `docs/plans/GITOPS-INTEGRATION-RFC.md` (status `accepted-delivered` for Tracks 1–3; Phase 4 GA hardening remains open scope). Track 1 (Flux Sources completion plus the GitOps dashboard preset) is delivered in #25340; Track 2 is complete — schema and contract in #25370, the `ConsoleConfiguration` reconciler in #25989 and the read API in #25990, both under tracker #25377; Track 3 is complete — Flux deep links in #25988, guided missions in #25992 and ApplicationSet grouped-rollout views in #25998, all under tracker #25379. What remains of the milestone is its Phase 4 (GA hardening) scope, tracked in #26059 — its operator workflow doc, upgrade notes and adoption-reporting rows landed with that issue.
- **Multi-tenant RBAC** — Role-based access control for teams sharing a Console instance, with namespace-scoped permissions
- **Plugin architecture** — Extensible card and mission system allowing third-party developers to build custom dashboard components; see `docs/plans/PLUGIN-ARCHITECTURE-RFC.md`. Phase 0 (the `v1alpha1` manifest contract and extension-surface inventory) is delivered and tracked in #25404; Phase 1 (frontend card plugin loader) is unimplemented.
- **Helm operator** — Kubernetes operator for fleet-wide Console deployment and lifecycle management
- **Enhanced AI missions** — AI-assisted troubleshooting missions that diagnose cluster issues and suggest remediation steps
- **Offline/air-gapped mode** — Full Console functionality without internet connectivity for restricted environments
- **CNCF incubation preparation** — Governance documentation, adopters program, and community growth metrics; target application after the v0.4 adoption-metrics gate closes (see Near-Term). The criterion-by-criterion status of every incubation requirement lives in `docs/plans/CNCF-INCUBATION-READINESS.md`
- **Third-party security audit** — Engage CNCF-sponsored auditors (e.g., ADA Logics) for a formal code security audit; suggested (not required) for CNCF incubation since the 2026-12-01 criteria template move (issue #26074): the current template lists the joint security assessment under Suggested, and the required security half (the self-assessment) is current. Still worth executing for signal per the option-A decision on #25297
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
