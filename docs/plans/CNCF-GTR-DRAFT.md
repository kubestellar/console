# General Technical Review - KubeStellar Console / Incubation (draft)

> **Status**: DRAFT - first-pass answers assembled from existing project documents; not yet reviewed by the Maintainer Committee, not yet submitted to the CNCF. The owner step that remains is review, then requesting the GTR through the CNCF process and posting the result link.
> **Template**: [General Technical Review questions v1.0.1](https://github.com/cncf/toc/blob/main/operations/project-reviews/general-technical-questions.md) (`cncf/toc`, Day 0 + Day 1 for the incubation level; Day 2 is a graduation-level section and is out of scope here).
> **Citation convention**: per the template's tips, source documents are linked at the `v0.4.2` release tag (`e7a1c7a`) rather than `main`, so the answers stay valid as `main` moves. Questions the project cannot yet answer are marked **N/A with reason** rather than left blank - the template permits exactly this.

- **Project:** KubeStellar Console (subproject of KubeStellar, CNCF Sandbox)
- **Project Version:** v0.4.2 (latest stable release at drafting; nightly and weekly channels run ahead of it)
- **Website:** https://console.kubestellar.io (hosted deployment) / https://github.com/kubestellar/console
- **Date Updated:** 2026-12-19
- **Template Version:** v1.0.1
- **Description:** An AI-powered multi-cluster Kubernetes dashboard: cluster visibility, guided install missions for CNCF projects, AI-assisted operations over MCP, and declarative dashboard configuration - with a local agent (`kc-agent`) that keeps Kubernetes credentials on the user's machine.

---

## Day 0 - Planning Phase

### Scope

**Describe the project's vision and goals.**

Console is the operations and visibility layer of the KubeStellar family: one dashboard for many Kubernetes clusters, regardless of how they were provisioned or where they run. The vision and the milestone-by-milestone goals are stated in [`ROADMAP.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/ROADMAP.md): from multi-cluster fundamentals (v0.1), through the intelligence layer of missions, marketplace, and 160+ dashboard cards (v0.2-v0.3), to AI-native observability for llm-d, Drasi, and kagent/kagenti workloads (v0.4), with GitOps integration, multi-tenant RBAC, and a plugin architecture as mid-term direction.

**Describe the primary use cases, additional use cases, and use cases out of scope.**

Primary and additional use cases (multi-cluster dashboard, guided CNCF project installation, AI-assisted cluster operations, GPU and AI workload visibility, GitOps observability) are enumerated in [`docs/ARCHITECTURE.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/ARCHITECTURE.md) ("Overview", "Data Flow") and in [`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md) ("Overview - Background"). Out-of-scope use cases are stated explicitly in the roadmap's Non-Goals section ([`ROADMAP.md` at `v0.4.2`, "Non-Goals"](https://github.com/kubestellar/console/blob/v0.4.2/ROADMAP.md#non-goals)): Console does not replace kubectl, is not a general-purpose IDE, does not manage non-Kubernetes workloads, does not provision infrastructure or provide a container runtime, and does not compete with commercial APM tools.

**Describe the roadmap process, how scope is determined for mid to long term features, and how the roadmap maps back to contributions and the maintainer ladder.**

The roadmap is a living document updated as priorities evolve; its "How to Influence the Roadmap" section names the input channels (GitHub issues with the `enhancement` label, the `#kubestellar-dev` Slack channel, the dev mailing list). Milestone scope documents (for example [`docs/plans/V04-MILESTONE-SCOPE.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/plans/V04-MILESTONE-SCOPE.md)) tier features as milestone-blocking, important, or cross-cutting, and carry a risk register. Contribution flow and the ladder are documented in [`CONTRIBUTING.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/CONTRIBUTING.md) and [`docs/COMMUNITY.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/COMMUNITY.md) (monthly ladder review with a published record). **Gap, recorded honestly:** the mapping from roadmap items to ladder advancement is today implicit (contribution activity feeds the monthly review; the review does not yet read the roadmap as an input), and the active maintainer roster is one person - the bench-depth work is tracked as incubation critical-path gate 1 in [`docs/plans/CNCF-INCUBATION-READINESS.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/plans/CNCF-INCUBATION-READINESS.md).

**Describe the target persona or user(s) for the project.**

Platform engineers and operators responsible for multiple Kubernetes clusters who need one visual surface for fleet health, workload status, and CNCF project deployment; the secondary persona is the developer or contributor using guided missions to install and evaluate cloud-native projects on a personal or team cluster. Both personas are visible in the deployment modes table of [`docs/ARCHITECTURE.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/ARCHITECTURE.md) ("Deployment Modes": local, OAuth, container, Kubernetes, Helm, hosted).

**Describe the intended types of organizations who would benefit from adopting this project.**

Organizations running more than one Kubernetes cluster (edge and cloud fleets, multi-team platform engineering groups, evaluation labs trying CNCF projects), recorded in the adopter tiers of [`ADOPTERS.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/ADOPTERS.md). **Gap, recorded honestly:** current adopter entries are install-mission-maturity; the production/development tier tables are the incubation critical-path's adopter-depth gate.

**Please describe any completed end user research and link to any reports.**

Partially: the in-product feedback instruments are the NPS survey system (v0.3 roadmap item, delivered) and the GA4 UX funnel with its defined stages and per-stage query basis ([`docs/ADOPTION-METRICS.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/ADOPTION-METRICS.md), "UX Funnel"). A formal end-user research report does not exist; the funnel's remaining work is filling the measured values. **N/A with reason** for reports beyond these instruments: no commissioned research has been done.

### Usability

**How should the target personas interact with your project?**

Through a browser: the React dashboard is the primary surface (cards, missions, marketplace, AI chat), backed by the Go API and, in the hosted deployment, by `kc-agent` on the user's machine tunneling local cluster access ([`docs/ARCHITECTURE.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/ARCHITECTURE.md), "Data Flow"). Operators may also drive Console declaratively through the `ConsoleConfiguration` CRD ([`docs/plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md)).

**Describe the user experience (UX) and user interface (UI) of the project.**

A card-based adaptive dashboard with drag-and-drop customization, a card catalog and community preset marketplace, guided mission flows with pre-flight checks and rollback, an AI chat panel, dark/light themes, and 9-locale i18n with a measured 56% non-English key coverage ([`ROADMAP.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/ROADMAP.md), v0.2-v0.4 UX sections). Accessibility posture: keyboard activation for card rows and drilldowns is landed, the `window.confirm()` migration to themed dialogs is complete, and component-consistency work runs against a lint-baseline ratchet (same roadmap section, "UX & Accessibility").

**Describe how this project integrates with other projects in a production environment.**

Console reads from - and does not replace - the surrounding cloud-native stack: Kubernetes clusters via kubeconfig, Flux and Argo CD for GitOps observability with deep links, Helm for installations, CNCF projects as guided missions (the marketplace and mission catalog), MCP servers (`kubestellar-ops`, `kubestellar-deploy`) for AI tool integration, and llm-d, Drasi, kagent/kagenti for AI workload visibility. The integration inventory with delivery status is in [`docs/plans/GITOPS-INTEGRATION-RFC.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/plans/GITOPS-INTEGRATION-RFC.md) and the v0.4 roadmap core-scope section.

### Design

**Explain the design principles and best practices the project is following.**

Least privilege by inheritance (Console holds no Kubernetes credentials of its own and inherits the user's RBAC), credentials never leave the user's machine in the hosted mode, a card-framework architecture with a shared UI component set enforced by lint ratchets, mandatory testing (91% coverage, 12-shard CI), and a Netlify-Functions/Go-backend route-parity rule that keeps hosted and self-hosted behavior aligned. Sources: [`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md) ("Goals"), [`CLAUDE.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/CLAUDE.md) (non-negotiable rules), [`docs/ARCHITECTURE.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/ARCHITECTURE.md) ("Production Deployment Architecture").

**Outline or link to the project's architecture requirements. Describe how they differ for PoC, Development, Test and Production environments.**

The architecture document is [`docs/ARCHITECTURE.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/ARCHITECTURE.md). Environment differences are concrete and named there and in the deployment docs: a demo mode with MSW mock data serves evaluation and PoC with no cluster at all; local/OAuth/container modes run the Go backend as a single process; production splits into the Netlify-hosted frontend plus Functions (hosted) or the Helm chart with 1Gi SQLite persistence, backup CronJob, and Ingress/Route exposure (self-hosted) ([`docs/deploy.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/deploy.md), [`deploy/helm/kubestellar-console/values.yaml` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/deploy/helm/kubestellar-console/values.yaml)).

**Define any specific service dependencies the project relies on in the cluster.**

None at runtime beyond the Kubernetes API itself: Console creates no required in-cluster services. The Helm chart installs CRDs (ClusterGroups, ManagedWorkloads, WorkloadDeployments, ConsoleConfiguration) and a ServiceAccount; persistence is a PVC-backed SQLite volume with an optional backup CronJob ([`deploy/helm/kubestellar-console/` at `v0.4.2`](https://github.com/kubestellar/console/tree/v0.4.2/deploy/helm/kubestellar-console)). External dependencies are user-chosen: GitHub OAuth for authentication, an AI provider key for AI features, user-configured Drasi/kagenti endpoints ([`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md), "Actors").

**Describe how the project implements Identity and Access Management.**

GitHub OAuth 2.0 login issues JWT session tokens validated on every API request; HS256-only JWT parsing (the TAG-Security fix); all API endpoints except `/health` and demo-mode routes require a valid session. Authorization against clusters is inherited, not implemented: `kc-agent` executes with the user's own kubeconfig, so Console's effective permissions are exactly the user's RBAC, no more ([`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md), "Goals" and "Security Functions"). Multi-tenant RBAC inside Console is a mid-term roadmap item, not delivered.

**Describe how the project has addressed sovereignty.**

Self-hosting is the sovereignty answer: the full stack (frontend, Go backend, SQLite persistence, Helm chart) runs in the user's own environment with no call-home beyond optional AI provider calls the operator configures; self-hosted deployments do not report to the project's GA4 property, and the hosted deployment's analytics are opt-out with a first-party proxy ([`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md), "Analytics Privacy Stance"). Offline/air-gapped mode is a roadmap item, not delivered.

**Describe any compliance requirements addressed by the project.**

None claimed: the project holds no formal compliance certifications and says so in [`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md) ("Project Compliance"), which records what it does follow (CNCF Code of Conduct, Apache-2.0, DCO, OpenSSF Scorecard weekly). Compliance dashboards (CIS, SOC 2, HIPAA reporting) are a long-term roadmap item.

**Describe the project's High Availability requirements.**

Single-replica today, honestly: the chart defaults `replicaCount: 1` with a Recreate strategy documented as required for ReadWriteOnce PVC-backed single-replica deployments ([`deploy/helm/kubestellar-console/values.yaml` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/deploy/helm/kubestellar-console/values.yaml)). Availability in practice comes from fast recovery: automated DB-corruption quarantine with bounded retention and auto-restore from the backup CronJob (same file), health endpoints for probe-driven restart, and a canary-protected promote pipeline for the hosted deployment. **Gap, recorded honestly:** multi-replica HA (shared-state SQLite is the constraint) is not delivered and is not on the near-term roadmap; it is recorded here rather than glossed.

**Describe the project's resource requirements, including CPU, Network and Memory.**

Defaults shipped in the chart: requests 100m CPU / 256Mi memory, limits 500m CPU / 1Gi memory for the console container; the backup job requests 50m / 64Mi, limits 200m / 256Mi ([`deploy/helm/kubestellar-console/values.yaml` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/deploy/helm/kubestellar-console/values.yaml), `resources` and `backup.resources`). Network: HTTPS ingress via Ingress or OpenShift Route, one WebSocket channel per connected `kc-agent`.

**Describe the project's storage requirements, including its use of ephemeral and/or persistent storage.**

Persistent: one PVC (default 1Gi, ReadWriteMany access mode requested, storage class configurable) holding the SQLite database, with a second 1Gi volume for backups (retention 20, every 6 hours, auto-restore on empty or corrupt DB, quarantine snapshots bounded at 3) - all in [`deploy/helm/kubestellar-console/values.yaml` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/deploy/helm/kubestellar-console/values.yaml) (`persistence`, `backup`, `quarantineRetentionCount`). Ephemeral: cluster resource data is fetched on demand and cached in memory, not persisted server-side ([`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md), "Data Storage Summary").

**Please outline the project's API Design.**

- *Topology and conventions*: REST under `/api/` served by the Go backend (Fiber), with the hosted deployment mirroring supported routes in Netlify Functions and a route-parity rule keeping them aligned ([`docs/ARCHITECTURE.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/ARCHITECTURE.md), "Production Deployment Architecture"). Real-time updates travel over authenticated WebSocket channels. Kubernetes-facing extension surface: four `console.kubestellar.io` CRDs, of which `ConsoleConfiguration` is the declarative configuration API with a structural schema that rejects invalid declarations at apply time and a status subresource surfacing rejected fields ([`docs/plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md)).
- *Defaults*: chart defaults install with SQLite persistence and a created ServiceAccount; demo mode requires no cluster and no credentials.
- *Additional configuration for reasonable use*: GitHub OAuth credentials for sign-in, `CLAUDE_API_KEY` (or another AI provider) for AI features, Ingress or Route host for exposure - enumerated with flags and environment variables in [`docs/deploy.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/deploy.md).
- *New or changed API types and calls*: the CRD set above; no cloud-provider APIs are called by the project itself. User-configured external endpoints (Drasi, kagenti, AI providers) are read from or invoked by the user's own choice ([`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md), "Actors").
- *Compatibility with API servers including Kubernetes*: Console consumes the Kubernetes API through `client-go` (v0.37.x line at drafting) using the user's kubeconfig, so cluster compatibility is the client library's; the CRDs follow structural-schema requirements for admission-time validation.
- *Versioning and breaking changes*: the release process defines nightly, weekly, and production channels with semantic versioning ([`docs/RELEASING.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/RELEASING.md)); breaking changes belong to major versions by that convention, and deprecation notices ride the changelog fragments every PR must add.

**Describe the project's release processes, including major, minor and patch releases.**

Fully documented and automated: nightly builds daily at 05:00 UTC, weekly stable cuts Sundays at 08:00 UTC when changes exist, production releases manual and semver; artifacts span GoReleaser binaries, container images, the Helm OCI chart, and the Homebrew tap ([`docs/RELEASING.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/RELEASING.md)).

### Installation

**Describe how the project is installed and initialized.**

Minimal install is one command: `bash deploy.sh` (Helm under the hood, current kubectl context, namespace and defaults chosen), or `helm install` from the chart directly; a no-cluster evaluation path exists via demo mode, and `./start-dev.sh` runs locally with a mock user ([`docs/deploy.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/deploy.md), [`docs/ARCHITECTURE.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/ARCHITECTURE.md) "Deployment Modes").

**How does an adopter test and validate the installation?**

Health endpoints (`/healthz` liveness, `/health` readiness plus UI config) answer immediately after install; the chart's deployment deadline, probe, and rollback behavior is visible in the values file; `docs/deploy.md` documents port-forward access and validation. CI runs the same path continuously: an in-place upgrade smoke workflow exercises build, Helm install, and healthy-pod polling ([`docs/SLO.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/SLO.md), SLO 3).

### Security

**Please provide a link to the project's cloud native security self assessment.**

[`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md) - follows the TAG-Security template, reviewed by TAG-Security in April 2026, scope-refreshed December 2026 to cover the v0.4 actors and trust boundaries.

**Please review the Cloud Native Security Tenets. How are you satisfying them? How do you recommend users alter security defaults to "loosen" them?**

Answered in depth by the self-assessment's Goals and Security Functions sections: least privilege by RBAC inheritance, no credential storage or transmission, TLS 1.2+ with JWT-validated sessions, CSP and CORS controls, input sanitization. Loosening: authentication can be omitted entirely in local/demo modes for single-user evaluation, and the ServiceAccount automount can be disabled in favor of `kc-agent`-only operation - both are documented knob positions in the chart and startup scripts rather than code changes ([`deploy/helm/kubestellar-console/values.yaml` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/deploy/helm/kubestellar-console/values.yaml), `serviceAccount`).

**Security Hygiene - frameworks, practices and procedures.**

The development-pipeline table in the self-assessment lists them: CodeQL (Go and TypeScript) with extended queries, gosec, nilaway, ESLint strict mode, Dependabot across ecosystems, secret scanning, DCO-required signed commits, branch protection with required CI, post-merge Playwright verification against production, and post-build bundle safety checks. The OpenSSF Best Practices badge stands at Silver (100%).

**Security Hygiene - which features are a security risk if unmaintained?**

The AI-facing surface (MCP bridge, AI provider integrations, the kc-agent tunnel and its token bridging) is the fastest-moving trust boundary and is treated as such: it received the auth-hardening pass (agentFetch migration, HS256-only JWT, GA4 telemetry on auth failure paths) and the December 2026 self-assessment refresh added the new actors (Drasi, kagenti A2A, llm-d) explicitly so they stay inside the assessed surface ([`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md), assessment-scope note).

**Cloud Native Threat Modeling - least minimal privileges required and reasons for additional privileges.**

The self-assessment states the principle: Console creates no ServiceAccount, ClusterRole, or RBAC objects of its own; `kc-agent` runs with the user's kubeconfig and is exactly as privileged as that kubeconfig. The chart's ServiceAccount exists for the in-cluster deployment's own pod identity and can have automount disabled; the v0.4 declarative surface rejects secret-shaped fields by contract. (Source: [`docs/security/SELF-ASSESSMENT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/security/SELF-ASSESSMENT.md) "Goals"; [`docs/plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md).)

**Cloud Native Threat Modeling - certificate rotation and mitigation.**

Console terminates TLS at Netlify or the cluster ingress and does not manage its own certificates, so rotation is the platform's. What Console itself rotates or refreshes: JWT session tokens (refresh flow with failure telemetry) and the kc-agent WebSocket tunnel authentication; kubeconfig certificate rotation is the user's kubeconfig's own lifecycle, which Console never copies or caches. (Source: self-assessment "Goals", "Deployment Architecture".) **Gap, recorded honestly:** a written certificate-rotation runbook for self-hosted ingress is not a standalone document; the deployment docs carry the ingress setup and the incident-response doc carries the process.

**Cloud Native Threat Modeling - secure software supply chain.**

Signed releases with SLSA provenance and scoped workflow permissions are delivered v0.3 roadmap items ([`ROADMAP.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/ROADMAP.md), OpenSSF Scorecard improvements line); dependency and actions pinning run through Dependabot and nightly tool-pin drift suites; the OpenSSF Scorecard is monitored weekly. **Gap, recorded honestly:** release SBOM artifacts do not yet ship with releases and are tracked as supply-chain hardening work in the self-assessment's metadata table - stated there rather than here.

---

## Day 1 - Installation and Deployment Phase

### Project Installation and Configuration

**Describe what project installation and configuration look like.**

Day-0's Installation section carries the command-level answer: `deploy.sh` or `helm install` with OAuth/AI keys as optional configuration, demo mode for zero-cluster evaluation, and the flags/environment table in [`docs/deploy.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/deploy.md). Declarative configuration of the Console instance itself (dashboard defaults, card presets) is the `ConsoleConfiguration` CRD path.

### Project Enablement and Rollback

**How can this project be enabled or disabled in a live cluster? Any downtime required?**

Install and uninstall are Helm operations: `helm install` brings the console up in its own namespace; `deploy.sh --uninstall` removes the release and namespace. Disabling Console takes no cluster-wide action - it owns only its namespace, its CRDs, and its PVC. Downtime is Console's own availability, not the cluster's: no control-plane or node downtime is involved, and workloads Console observes keep running regardless of Console's state.

**Describe how enabling the project changes any default behavior of the cluster or running workloads.**

It does not: Console observes clusters through existing kubeconfig credentials and changes no defaults for workloads it did not itself install. The one deliberate write path - guided install missions - is user-initiated, namespace-scoped by the mission's target, and carries pre-flight checks and rollback ([`docs/ARCHITECTURE.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/ARCHITECTURE.md), "Data Flow - Guided Install Missions").

**Describe how the project tests enablement and disablement.**

CI runs the full enablement path continuously: build, Helm install, health polling (the upgrade-smoke canary, SLO 3 in [`docs/SLO.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/SLO.md)), plus the hosted pipeline's canary-protected promote with automatic Helm rollback on failed invariants (the console-live canary and its runbooks). Uninstall is exercised by the deploy script's own `--uninstall` flow; a dedicated uninstall CI job does not exist. **N/A with reason** for a fuller answer: no automated uninstall-verification job is in CI today, and this draft records that rather than implying one.

**How does the project clean up any resources created, including CRDs?**

`deploy.sh --uninstall` removes the Helm release and namespace; CRDs installed by the chart follow Helm's ownership and are removed with the release unless the operator opts out (Helm's standard `--cascade` behavior applies). Mission-installed third-party projects carry their own uninstall missions in the catalog.

### Rollout, Upgrade and Rollback Planning

**How does the project intend to provide and maintain compatibility with infrastructure and orchestration management tools like Kubernetes, and with what frequency?**

Compatibility rides `client-go` (Kubernetes 1.37-line libraries at drafting) and standard kubeconfig semantics, refreshed with weekly dependency automation (Dependabot) and validated by nightly and weekly release channels running real installs ([`docs/RELEASING.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/RELEASING.md)). A stated Kubernetes-version support matrix is not published; **gap, recorded honestly**, it belongs in the deployment docs before this questionnaire is submitted.

**Describe how the project handles rollback procedures.**

Helm-level: `helm rollback` with wait and timeout (the hosted canary runs exactly this on failed promotes). Application-level: the SQLite auto-restore path restores the latest backup when the DB is empty or corrupt, and quarantines the bad DB with bounded retention instead of losing it ([`deploy/helm/kubestellar-console/values.yaml` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/deploy/helm/kubestellar-console/values.yaml)). Mission-level: each guided mission documents rollback as part of its flow.

**How can a rollout or rollback fail? Describe any impact to already running workloads.**

Named failure modes, from the project's own canary and runbook record: image pull failures, readiness probe failures past the deployment deadline (the chart raises `progressDeadlineSeconds` to 900 specifically because the default undercut Helm's wait window - values file comment), RBAC escalation refusals on clusters that forbid the chart's ClusterRole (diagnosed and given a fail-fast pre-flight), and the single-replica RWO-volume rolling-update deadlock (documented in the values file, worked around with the Recreate strategy). Impact on observed workloads: none - Console's failure is Console's unavailability. Impact on mission-installed workloads: a failed mission leaves the cluster at its pre-flight or last successful step, with the mission's rollback path.

**Describe any specific metrics that should inform a rollback.**

The SLO document defines the indicators an operator should watch: `/healthz` liveness success, `/health` cluster-connectivity status, and the self-upgrade canary success rate ([`docs/SLO.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/SLO.md), SLOs 1-3); the hosted pipeline's rollback triggers additionally on canary invariant failures and auth-gate regressions.

**Explain how upgrades and rollbacks were tested and how the upgrade to downgrade to upgrade path was tested.**

The in-place upgrade smoke workflow (SLO 3) runs build, install, self-upgrade trigger, healthy-pod poll on every schedule, and the console-live canary exercises candidate promote with automatic rollback on failure against the hosted deployment. A full upgrade to downgrade to upgrade sequence is not an automated job; **gap, recorded honestly**, the automated coverage is upgrade (continuously) and rollback (on failed promotes), not the round trip.

**Explain how the project informs users of deprecations and removals of features and APIs.**

Every PR touching user-facing paths must add a changelog fragment (`changelog.d/`, category `removed`/`changed`/etc.), enforced by a pre-merge gate; fragments fold into the `[Unreleased]` section daily and promote into version sections at release ([`docs/RELEASING.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/RELEASING.md) and the repository's contribution rules).

**Explain how the project permits utilization of alpha and beta capabilities as part of a rollout.**

The release channels are the mechanism: nightly builds carry unreleased behavior for early adopters, weekly cuts promote tested changes to stable, and production releases are manual semver cuts ([`docs/RELEASING.md` at `v0.4.2`](https://github.com/kubestellar/console/blob/v0.4.2/docs/RELEASING.md)). The `ConsoleConfiguration` CRD tracks its own contract status in its design document (status header recording which phases are delivered), so operators can see which declarative surface is GA-hardened versus newer.

---

## Remaining owner steps (not part of this draft)

1. Review and correct these answers where the Maintainer Committee's knowledge is better than the documents'.
2. Fill or accept the gaps this draft records honestly (roadmap-to-ladder mapping, Kubernetes version support matrix, uninstall CI coverage, upgrade to downgrade to upgrade round trip, multi-replica HA posture).
3. Request the GTR through the CNCF process and record the result link here, in `docs/plans/CNCF-INCUBATION-READINESS.md`'s GTR row and critical-path gate 4.
