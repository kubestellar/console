# Documentation Index

This index covers the Markdown and YAML documentation files in `docs/` and groups them by their primary audience.

## Key entry points

- [Repository README](../README.md) — product overview, install paths, and environment setup
- [Developer guide](../CLAUDE.md) — canonical repo guide for coding agents and contributors
- [Contribution guide](../CONTRIBUTING.md) — contribution workflow, review expectations, and repo conventions
- [Architecture overview](ARCHITECTURE.md) — console architecture summary
- [Deployment guide](deploy.md) — `deploy.sh` reference and deployment flags
- [Troubleshooting](troubleshooting.md) — operational troubleshooting reference
- [Release process](RELEASING.md) — release workflow and packaging notes
- [Console marketplace](https://github.com/kubestellar/console-marketplace) — community dashboards, card presets, and themes

## For developers

| File | Description |
| --- | --- |
| [AI-QUALITY-ASSURANCE.md](AI-QUALITY-ASSURANCE.md) | Explains the layered QA model used for AI-assisted development and CI feedback loops. |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Summarizes the console architecture, major subsystems, and design direction. |
| [INVENTORY.md](INVENTORY.md) | Tracks the docs-area inventory of cards, dashboards, modals, and related UI surfaces. |
| [GPU-RESERVATIONS.md](GPU-RESERVATIONS.md) | User-facing guide to the GPU Reservations page: scheduling, capacity checks, provisioning, and utilization alerts. |
| [TEST-COVERAGE-ARCHITECTURE.md](TEST-COVERAGE-ARCHITECTURE.md) | Documents the project's test coverage strategy and architecture. |
| [ai-mission-proposals.md](ai-mission-proposals.md) | Research and ideation notes for possible future AI mission types. |
| [flux-status-progress.md](flux-status-progress.md) | Implementation progress notes for the Flux status card and related validation. |
| [ai/RETAINEDKNOWLEDGE.md](ai/RETAINEDKNOWLEDGE.md) | Describes the retained knowledge and resolution-memory system. |
| [ai/work.md](ai/work.md) | Captures AI-related work items and planning notes. |
| [components/ActiveAlerts.md](components/ActiveAlerts.md) | Component reference for the Active Alerts dashboard card. |
| [components/AppStatus.md](components/AppStatus.md) | Component reference for the Workload Status dashboard card (cross-cluster grouping specimen with ghost config). |
| [components/ArgoCDApplications.md](components/ArgoCDApplications.md) | Component reference for the ArgoCD Applications (GitOps) dashboard card. |
| [components/ArgoCDApplicationSets.md](components/ArgoCDApplicationSets.md) | Component reference for the ArgoCD ApplicationSets (GitOps) dashboard card and its grouped-rollout view. |
| [components/AlertRules.md](components/AlertRules.md) | Component reference for the Alert Rules dashboard card (Alerts suite configuration surface). |
| [components/BenchmarkHero.md](components/BenchmarkHero.md) | Component reference for the Latest Benchmark (llm-d Benchmarks) dashboard card. |
| [components/ClusterDeltaDetector.md](components/ClusterDeltaDetector.md) | Component reference for the Cluster Delta Detector (Insights suite) dashboard card. |
| [components/ClusterGroups.md](components/ClusterGroups.md) | Component reference for the Cluster Groups dashboard card (drag-to-deploy, federation groups, and AI query builder). |
| [components/ClusterHealth.md](components/ClusterHealth.md) | Component reference for the Cluster Health dashboard card. |
| [components/ClusterComparison.md](components/ClusterComparison.md) | Component reference for the Cluster Comparison dashboard card (multi-select specimen with companion page). |
| [components/ClusterMetrics.md](components/ClusterMetrics.md) | Component reference for the Cluster Metrics dashboard card (Clusters suite time-series specimen with ghost config). |
| [components/ComplianceScore.md](components/ComplianceScore.md) | Component reference for the Compliance Score dashboard card (compliance surface). |
| [components/ConfigDriftHeatmap.md](components/ConfigDriftHeatmap.md) | Component reference for the Config Drift Heatmap (Insights suite) dashboard card. |
| [components/CascadeImpactMap.md](components/CascadeImpactMap.md) | Component reference for the Cascade Impact Map (Insights suite) dashboard card. |
| [components/CronJobStatus.md](components/CronJobStatus.md) | Component reference for the CronJob Status dashboard card (Workloads suite, config-driven via UnifiedCard). |
| [components/CrossClusterEventCorrelation.md](components/CrossClusterEventCorrelation.md) | Component reference for the Cross-Cluster Event Correlation (Insights suite, lead card) dashboard card. |
| [components/DaemonSetStatus.md](components/DaemonSetStatus.md) | Component reference for the DaemonSet Status dashboard card (Workloads suite, config-driven via UnifiedCard). |
| [components/DeploymentIssues.md](components/DeploymentIssues.md) | Component reference for the Deployment Issues dashboard card (Deployments suite). |
| [components/DeploymentStatus.md](components/DeploymentStatus.md) | Component reference for the Deployment Status dashboard card (Deployments suite). |
| [components/DeploymentProgress.md](components/DeploymentProgress.md) | Component reference for the Deployment Progress dashboard card (Deployments suite). |
| [components/DeploymentRolloutTracker.md](components/DeploymentRolloutTracker.md) | Component reference for the Deployment Rollout Tracker (Insights suite) dashboard card. |
| [components/DrasiPipelineHealth.md](components/DrasiPipelineHealth.md) | Component reference for the Drasi Pipeline Health (Drasi suite, agent-served read path) dashboard card. |
| [components/DrasiPipelines.md](components/DrasiPipelines.md) | Component reference for the Drasi Pipelines (Drasi suite, Pipeline Status) dashboard card. |
| [components/DrasiReactiveGraph.md](components/DrasiReactiveGraph.md) | Component reference for the Drasi Reactive Graph (Drasi suite) dashboard card. |
| [components/DrasiTopology.md](components/DrasiTopology.md) | Component reference for the Drasi Topology (Drasi suite, server-side graph aggregation) dashboard card. |
| [components/EPPRouting.md](components/EPPRouting.md) | Component reference for the EPP Routing card. |
| [components/EventsTimeline.md](components/EventsTimeline.md) | Component reference for the Events Timeline (Events suite) dashboard card, hybrid config-plus-bespoke with a ghost data hook. |
| [components/EventSummary.md](components/EventSummary.md) | Component reference for the Event Summary (Alerts suite) dashboard card, hybrid config-plus-bespoke with a ghost `useEventSummary` hook. |
| [components/EventStream.md](components/EventStream.md) | Component reference for the Event Stream (Events suite) lead dashboard card, hybrid config-plus-bespoke with dead `involvedObject.*` config fields. |
| [components/FalcoAlerts.md](components/FalcoAlerts.md) | Component reference for the Falco Alerts (Alerts suite) dashboard card, install-mission surface with a phantom hook. |
| [components/FluxStatus.md](components/FluxStatus.md) | Component reference for the Flux Status (Flux CD GitOps suite) dashboard card. |
| [components/GITHUB_ACTIVITY_CARD.md](components/GITHUB_ACTIVITY_CARD.md) | Design and implementation notes for the GitHub Activity card. |
| [components/GPUInventory.md](components/GPUInventory.md) | Component reference for the GPU Inventory (GPU Reservations suite) dashboard card. |
| [components/GPUInventoryHistory.md](components/GPUInventoryHistory.md) | Component reference for the GPU Inventory History (GPU Reservations suite) dashboard card. |
| [components/GPUNamespaceAllocations.md](components/GPUNamespaceAllocations.md) | Component reference for the GPU Namespace Allocations (GPU Reservations suite) dashboard card. |
| [components/GPUNodeHealth.md](components/GPUNodeHealth.md) | Component reference for the GPU Node Health (GPU Reservations suite) dashboard card. |
| [components/GPUOverview.md](components/GPUOverview.md) | Component reference for the GPU Overview (GPU Reservations suite) dashboard card. |
| [components/GPUStatus.md](components/GPUStatus.md) | Component reference for the GPU Status (GPU Reservations suite) dashboard card. |
| [components/GPUUsageTrend.md](components/GPUUsageTrend.md) | Component reference for the GPU Usage Trend (GPU Reservations suite) dashboard card. |
| [components/GPUUtilization.md](components/GPUUtilization.md) | Component reference for the GPU Utilization (GPU Reservations suite) dashboard card. |
| [components/GPUWorkloads.md](components/GPUWorkloads.md) | Component reference for the GPU Workloads (GPU Reservations suite) dashboard card. |
| [components/GatewayStatus.md](components/GatewayStatus.md) | Component reference for the Gateway Status (Services suite, demo-first bespoke card) dashboard card. |
| [components/GitOpsDrift.md](components/GitOpsDrift.md) | Component reference for the GitOps Drift (Deploy suite, modal-carrying drift detection card) dashboard card. |
| [components/HPAStatus.md](components/HPAStatus.md) | Component reference for the HPA Status dashboard card (Deployments suite, config-driven via UnifiedCard). |
| [components/HardwareHealth.md](components/HardwareHealth.md) | Component reference for the Hardware Health dashboard card. |
| [components/HardwareLeaderboard.md](components/HardwareLeaderboard.md) | Component reference for the Hardware Leaderboard (llm-d Benchmarks) dashboard card. |
| [components/IngressStatus.md](components/IngressStatus.md) | Component reference for the Ingress Status (Services suite, config-driven via UnifiedCard) dashboard card. |
| [components/JobStatus.md](components/JobStatus.md) | Component reference for the Job Status (Workloads suite) dashboard card. |
| [components/KagentiAgentDiscovery.md](components/KagentiAgentDiscovery.md) | Component reference for the Kagenti Agent Discovery (kagenti suite) dashboard card, the AgentCard-list specimen with the Top Skills aggregation strip. |
| [components/KagentiAgentFleet.md](components/KagentiAgentFleet.md) | Component reference for the Kagenti Agent Fleet (kagenti suite) dashboard card, the suite's table-card specimen. |
| [components/KagentiBuildPipeline.md](components/KagentiBuildPipeline.md) | Component reference for the Kagenti Build Pipeline (kagenti suite) dashboard card, the live-status specimen with the status-first sort. |
| [components/KagentiLifecycleManager.md](components/KagentiLifecycleManager.md) | Component reference for the Kagenti Lifecycle Manager (kagenti suite) dashboard card, the state-machine specimen with the dual lifecycle pipelines. |
| [components/KagentiSecurity.md](components/KagentiSecurity.md) | Component reference for the Kagenti Security (kagenti suite) dashboard card, the identity-binding specimen with the threshold-colored SPIFFE coverage bar. |
| [components/KagentiSecurityPosture.md](components/KagentiSecurityPosture.md) | Component reference for the Kagenti Security Posture (kagenti suite) dashboard card, the cross-domain score specimen absent from the Add-a-card catalog. |
| [components/KagentiStatus.md](components/KagentiStatus.md) | Component reference for the Kagenti Status (kagenti suite lead) dashboard card, the demo-until-installed specimen. |
| [components/KagentiToolRegistry.md](components/KagentiToolRegistry.md) | Component reference for the Kagenti Tool Registry (kagenti suite) dashboard card, the MCPServer registry specimen. |
| [components/KagentiTopology.md](components/KagentiTopology.md) | Component reference for the Kagenti Topology (kagenti suite) dashboard card, the SVG-graph specimen and the suite's only i18n user. |
| [components/KVCacheMonitor.md](components/KVCacheMonitor.md) | Component reference for the KV Cache Monitor (llm-d) dashboard card. |
| [components/LatencyBreakdown.md](components/LatencyBreakdown.md) | Component reference for the Latency Breakdown (llm-d Benchmarks) dashboard card. |
| [components/LLMdAIInsights.md](components/LLMdAIInsights.md) | Component reference for the llm-d AI Insights (llm-d Monitoring) dashboard card. |
| [components/LLMdConfigurator.md](components/LLMdConfigurator.md) | Component reference for the llm-d Configurator (AI/ML Workloads) dashboard card. |
| [components/LLMdFlow.md](components/LLMdFlow.md) | Component reference for the llm-d Request Flow (llm-d Monitoring) dashboard card. |
| [components/LLMdStackMonitor.md](components/LLMdStackMonitor.md) | Component reference for the llm-d Stack Monitor (llm-d Monitoring suite, cluster-discovery and AI-diagnosis specimen) dashboard card. |
| [components/MultiTenancyOverview.md](components/MultiTenancyOverview.md) | Component reference for the Multi-Tenancy Overview (Multi-Tenancy suite) dashboard card. |
| [components/NetworkOverview.md](components/NetworkOverview.md) | Component reference for the Network Overview (Network dashboard lead, two-feed freshness specimen) dashboard card. |
| [components/NightlyE2EStatus.md](components/NightlyE2EStatus.md) | Component reference for the Nightly E2E Status (llm-d Benchmarks) dashboard card. |
| [components/NodeStatus.md](components/NodeStatus.md) | Component reference for the Node Status (Nodes) dashboard card. |
| [components/NamespaceOverview.md](components/NamespaceOverview.md) | Component reference for the Namespace Overview (Pods suite) dashboard card. |
| [components/NamespaceQuotas.md](components/NamespaceQuotas.md) | Component reference for the Namespace Quotas dashboard card, the quota family's write-back specimen with its phantom-hook config. |
| [components/PDDisaggregation.md](components/PDDisaggregation.md) | Component reference for the Prefill/Decode Disaggregation (llm-d) dashboard card. |
| [components/ParetoFrontier.md](components/ParetoFrontier.md) | Component reference for the Performance Explorer / Pareto Frontier (llm-d Benchmarks) dashboard card. |
| [components/PerformanceTimeline.md](components/PerformanceTimeline.md) | Component reference for the Performance Timeline (llm-d Benchmarks) dashboard card. |
| [components/PodHealthTrend.md](components/PodHealthTrend.md) | Component reference for the Pod Health Trend dashboard card (self-accumulating stacked area chart). |
| [components/PodIssues.md](components/PodIssues.md) | Component reference for the Pod Issues dashboard card, including filters, status indicators and pod drill-down. |
| [components/PVStatus.md](components/PVStatus.md) | Component reference for the Persistent Volumes (Storage suite) dashboard card, the pure config-driven unified-entry specimen. |
| [components/ProviderHealth.md](components/ProviderHealth.md) | Component reference for the Provider Health (Clusters / Cluster Admin) dashboard card. |
| [components/PVCStatus.md](components/PVCStatus.md) | Component reference for the PVC Status (Storage suite) dashboard card, the live-hook-bypassed list card with the broad failure bucket. |
| [components/RecentEvents.md](components/RecentEvents.md) | Component reference for the Recent Events (Events suite) dashboard card, hybrid config-plus-bespoke with two one-hour cutoffs. |
| [components/ReplicaSetStatus.md](components/ReplicaSetStatus.md) | Component reference for the ReplicaSet Status dashboard card (Deployments suite, config-driven via UnifiedCard). |
| [components/StatefulSetStatus.md](components/StatefulSetStatus.md) | Component reference for the StatefulSet Status dashboard card (Workloads suite, config-driven via UnifiedCard). |
| [components/ResourceQuotaStatus.md](components/ResourceQuotaStatus.md) | Component reference for the Resource Quotas (Storage suite) dashboard card. |
| [components/ResourceImbalanceDetector.md](components/ResourceImbalanceDetector.md) | Component reference for the Resource Imbalance Detector (Insights suite) dashboard card. |
| [components/ResourceCapacity.md](components/ResourceCapacity.md) | Component reference for the Resource Capacity (Nodes suite) dashboard card. |
| [components/ResourceUtilization.md](components/ResourceUtilization.md) | Component reference for the Resource Utilization (llm-d Benchmarks) dashboard card. |
| [components/SecurityIssues.md](components/SecurityIssues.md) | Component reference for the Security Issues (Security suite, agent-served pod misconfiguration scanner) dashboard card. |
| [components/ResourceUsage.md](components/ResourceUsage.md) | Component reference for the Resource Usage (Resource Allocation) dashboard card. |
| [components/ResourceTrend.md](components/ResourceTrend.md) | Component reference for the Resource Trend (Cost suite, persisted-history trend card) dashboard card. |
| [components/RestartCorrelationMatrix.md](components/RestartCorrelationMatrix.md) | Component reference for the Restart Correlation Matrix (Insights suite) dashboard card. |
| [components/ServiceExports.md](components/ServiceExports.md) | Component reference for the Service Exports (Services suite, MCS export card) dashboard card. |
| [components/ServiceImports.md](components/ServiceImports.md) | Component reference for the Service Imports (Services suite, MCS import card) dashboard card. |
| [components/ServiceStatus.md](components/ServiceStatus.md) | Component reference for the Service Status (Services suite, lead card) dashboard card, hybrid config-plus-bespoke with centralized derived health and hard-TTL freshness. |
| [components/ServiceTopology.md](components/ServiceTopology.md) | Component reference for the Service Topology (Services suite, SVG graph card) dashboard card. |
| [components/StorageOverview.md](components/StorageOverview.md) | Component reference for the Storage Overview (Storage suite, lead card) dashboard card, hybrid config-plus-bespoke with a phantom `useStorageOverview` hook and a data-gated capacity tile. |
| [components/TEMPLATE.md](components/TEMPLATE.md) | Template for writing new component documentation pages. |
| [components/TenantTopology.md](components/TenantTopology.md) | Component reference for the Tenant Architecture (Multi-Tenancy suite) SVG topology dashboard card. |
| [components/ThroughputComparison.md](components/ThroughputComparison.md) | Component reference for the Throughput Comparison (llm-d Benchmarks) dashboard card. |
| [components/TopPods.md](components/TopPods.md) | Component reference for the Top Pods (Nodes suite) dashboard card. |
| [components/UpgradeStatus.md](components/UpgradeStatus.md) | Component reference for the Cluster Upgrade Status (Nodes suite) dashboard card. |
| [components/WorkloadDeployment.md](components/WorkloadDeployment.md) | Component reference for importing, deploying and scaling workloads across clusters. |
| [components/WarningEvents.md](components/WarningEvents.md) | Component reference for filtering, sorting and diagnosing Kubernetes warning events. |
| [components/component-criteria.md](components/component-criteria.md) | Defines the criteria and review checklist for dashboard components. |
| [change-classification.md](change-classification.md) | Defines risk tiers for console changes to guide autonomous agent operations and governance boundaries. |
| [CENTRALIZATION_GUIDE.md](CENTRALIZATION_GUIDE.md) | Patterns for using centralized utilities instead of repeating common code patterns. |
| [plans/PLUGIN-ARCHITECTURE-RFC.md](plans/PLUGIN-ARCHITECTURE-RFC.md) | RFC defining plugin scope, extension points, security constraints, and phased rollout. |
| [plans/PLUGIN-V1ALPHA1-MANIFEST-CONTRACT.md](plans/PLUGIN-V1ALPHA1-MANIFEST-CONTRACT.md) | Phase 0 plugin manifest schema: the extension-surface inventory (marketplace presets, dynamic cards, mission packages), the `v1alpha1` field-by-field contract, and the Phase 1 decision points with defaults. |
| [plans/GITOPS-INTEGRATION-RFC.md](plans/GITOPS-INTEGRATION-RFC.md) | Concrete mid-term RFC for Flux + Argo CD integration, declarative Console config, and Mission Control deep links. |
| [plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md](plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md) | Track 2's `ConsoleConfiguration` CRD schema decision and reconciliation contract (precedence, secret rejection, read RBAC). |
| [plans/PR-TRIAGE-SLA.md](plans/PR-TRIAGE-SLA.md) | Accepted review and Auto-QA triage SLA for `ai-needs-human` PRs and issues, enforced by the daily `pr-sla-monitor.yml` and reported weekly by `pr-triage-report.yml`. |
| [plans/UNIFIED-DEMO-SKELETON-PLAN.md](plans/UNIFIED-DEMO-SKELETON-PLAN.md) | Implementation plan for the unified demo-data and loading-skeleton system. |
| [plans/CNCF-INCUBATION-READINESS.md](plans/CNCF-INCUBATION-READINESS.md) | Criterion-by-criterion checklist of CNCF Incubating requirements with current status and trackers. |
| [plans/CNCF-GTR-DRAFT.md](plans/CNCF-GTR-DRAFT.md) | First-pass draft of the CNCF General Technical Review questionnaire (Day 0 + Day 1, incubation level), answered from citable project documents with gaps recorded honestly; the owner's review-then-request input. |
| [plans/V04-MILESTONE-SCOPE.md](plans/V04-MILESTONE-SCOPE.md) | Closed-out v0.4 milestone scope and close-out notes; read before reusing its tier table. |
| [plans/planjan21.md](plans/planjan21.md) | Closed-out January 2026 filtering and data-consistency plan; five of seven items verified shipped, the two partial items re-scoped to their own tracker. |
| [qa/AI-UX-ISSUE-AGENT-BRIEF.md](qa/AI-UX-ISSUE-AGENT-BRIEF.md) | Operating brief for the agent that turns Playwright UX findings into issues. |
| [qa/CONSOLE_TESTING_REPORT.md](qa/CONSOLE_TESTING_REPORT.md) | UI testing and consistency audit report for the console. |
| [qa/EFFICIENCY_IMPROVEMENTS.md](qa/EFFICIENCY_IMPROVEMENTS.md) | Summary of React efficiency changes made in response to Auto-QA findings. |
| [qa/consistency.md](qa/consistency.md) | Consistency test results and follow-up notes for the console. |
| [security/HARDCODED_URLS.md](security/HARDCODED_URLS.md) | Reviews hardcoded URLs and API endpoint configuration from a security perspective. |
| [security/SECURITY-AI.md](security/SECURITY-AI.md) | Threat model and audit checklist for AI and LLM automation surfaces. |

## For operators

| File | Description |
| --- | --- |
| [INCIDENT-RESPONSE.md](INCIDENT-RESPONSE.md) | Incident-response playbook for a red main branch: 4-hour recovery SLA, the weekly build-sheriff rotation, and the detection-to-verification workflow. |
| [ALERT_NOTIFICATIONS.md](ALERT_NOTIFICATIONS.md) | Configures alert notification channels and delivery behavior. |
| [SLO.md](SLO.md) | Defines SLIs and proposed SLOs for the console's health/readiness endpoints and scheduled canaries. |
| [SUPPORT.md](SUPPORT.md) | Defines support expectations, maintenance policy, and support channels. |
| [deploy.md](deploy.md) | Full `deploy.sh` reference with flags, environment variables, and examples. |
| [integrations/argocd.md](integrations/argocd.md) | Integration guide for running the console with Argo CD workflows. |
| [integrations/drasi.md](integrations/drasi.md) | Integration guide for the Drasi reactive-pipeline card suite, connection modes, and code pointers. |
| [integrations/flux.md](integrations/flux.md) | Partner-facing integration guide for the console's Flux GitOps observability coverage (#18689). |
| [integrations/gitops-workflows.md](integrations/gitops-workflows.md) | Operator guide for the GitOps workflows: connecting clusters, guided missions, grouped rollouts, drift analysis and ConsoleConfiguration (RFC Phase 4, #26059). |
| [integrations/kagent.md](integrations/kagent.md) | Partner-facing integration guide for the kagent agent-fleet card suite, the kagent.dev CRDs it reads, and code pointers. |
| [integrations/kagenti-tool-integration.md](integrations/kagenti-tool-integration.md) | Explains Kagenti tool integration and cluster context injection. |
| [integrations/kyverno.md](integrations/kyverno.md) | Partner-facing integration guide for the console's Kyverno policy integration: the Kyverno Policies card, detection, drill-down modal, and AI install missions. |
| [integrations/llm-d.md](integrations/llm-d.md) | Integration guide for the llm-d inference-serving monitoring suite, data sources, and code pointers. |
| [kagenti-deployment-guide.md](kagenti-deployment-guide.md) | Deployment guide for Kagenti controller and agent topologies. |
| [kagenti-tools.md](kagenti-tools.md) | Overview of Kagenti tool integration and supported tooling. |
| [runbooks/acmm-level-monitor-no-alert.md](runbooks/acmm-level-monitor-no-alert.md) | Runbook for the ACMM Level Monitor's two gaps: badge-endpoint outages misreported as false code regressions, and no failure alert if the job itself errors. |
| [runbooks/backend-health-degraded.md](runbooks/backend-health-degraded.md) | Runbook for triaging a `/health` "degraded" status or `/watchdog/ready` "not_ready" response. |
| [runbooks/build-deploy-crash-evidence.md](runbooks/build-deploy-crash-evidence.md) | Runbook for extracting the real crash cause when the Build and Deploy KC `deploy-vllm-d` job fails with `Deployment ... not ready` and the atomic rollback has deleted the pods; includes the 2026-12-07 full-data-PVC incident (unpruned `console.db.corrupt.*` quarantines, #25411) and its two-half retention remedy (chart side #25425, settings side #25411). |
| [runbooks/build-deploy-metadata-retry.md](runbooks/build-deploy-metadata-retry.md) | Runbook for the Build and Deploy KC `Extract metadata` step failing with a bare `Server Error` (GitHub API 5xx inside `docker/metadata-action`) on one matrix leg: why the retry ladder exists, and when a red metadata step is a real outage rather than a transient (#25659). |
| [runbooks/bot-roundtrip-failures.md](runbooks/bot-roundtrip-failures.md) | Runbook for diagnosing `kubestellar-console-bot` roundtrip failures. |
| [runbooks/changelog-fragment-fold.md](runbooks/changelog-fragment-fold.md) | Runbook for triaging the daily scheduled changelog fragment fold (`changelog-fragment-fold.yml`): the three failure classes (fold-step malformed fragment, publish-step PR failure, green run leaving fragments unconsumed), their discriminating reads, and the manual `--check` fallback. |
| [runbooks/adoption-metrics-refresh.md](runbooks/adoption-metrics-refresh.md) | Runbook for triaging the weekly adoption-metrics refresh (`adoption-metrics-ga4.yml`, the CNCF incubation evidence in `docs/ADOPTION-METRICS.md`): the collector-step failure (measured-or-nothing contract; the #25980 GA4 dimension-registration gap that is not a failure), the publish-step PR failure, and the silent green-run-unmerged-PR class `scripts/adoption_refresh_staleness.sh check` detects (issue #26170). |
| [runbooks/coverage-suite-failure-routing.md](runbooks/coverage-suite-failure-routing.md) | Runbook for the Coverage Suite failure-report routing (resolved): a red run reports onto the workflow's own open report naming the same failing test file, else files a fresh issue (#25641). |
| [runbooks/coverage-weekly-review-trend.md](runbooks/coverage-weekly-review-trend.md) | Runbook for the weekly coverage review's open reporting defects (issue #26620): resolved failures counted like open ones, the calendar-day window floor, the label-wide dedup that suppressed the Nov 23/Nov 30 50%-failure filings, and the attribution triage that reads a `[Coverage]` tracker correctly until the fix lands. |
| [runbooks/codeql-scheduled-scan-alert-gap.md](runbooks/codeql-scheduled-scan-alert-gap.md) | Runbook for detecting a silently-failing nightly CodeQL Security Analysis scheduled scan — no alert on scheduled failure. |
| [runbooks/console-live-promote-no-alert.md](runbooks/console-live-promote-no-alert.md) | Runbook for the Console Live Promote canary: red runs have a dedicated `workflow_run` failure issue and rollback on all four failure classes (#23336 fixed), while the live semantic gate is advisory since #24963 (green run, own deduplicated tracking issue, rollback still fires). |
| [runbooks/dast-scan-pipeline-failure.md](runbooks/dast-scan-pipeline-failure.md) | Runbook for detecting/triaging a silently-failing nightly DAST (ZAP/Nuclei) scan. |
| [runbooks/deploy-checksum-no-alert.md](runbooks/deploy-checksum-no-alert.md) | Runbook for the `deploy.sh.sha256` checksum update job (resolved): how the self-contained failure alert works and what to check if it regresses. |
| [runbooks/ga4-regression-no-alert.md](runbooks/ga4-regression-no-alert.md) | Runbook for the GA4 Error Rate Regression / Mobile Traffic Monitor workflows: how the `workflow-failure-issue.yml` catch-all alert works for red runs, and the mobile monitor's inert-green half - fixed by issue #26882's two-arm contract (count arm in the 50-199 sessions/day band, `GA4_MOBILE_SUMMARY` record, `[GA4-Mobile-Skipped]` tracker on a fully skipped window), which ended 8+ months of every day skipped below the old 200-session floor. |
| [runbooks/implement-fix-quota-429.md](runbooks/implement-fix-quota-429.md) | Runbook for the label-triggered implement-fix workflow failing its agent job on Copilot `429 quota exceeded` (the 2026-12-19 five-run burst): the buried-signal shape, why no event-driven detector can see the class, the landed scheduled patrol (issue #26374), and the between-runs manual check. |
| [runbooks/incident-response-automation-missing.md](runbooks/incident-response-automation-missing.md) | Runbook for `docs/INCIDENT-RESPONSE.md`'s automated detection (`main-broken.yml`, on-call schedule, optional Slack): how to verify it fires and what to do when it does not. |
| [runbooks/llmd-guide-e2e-silent-failure.md](runbooks/llmd-guide-e2e-silent-failure.md) | Runbook for detecting/triaging masked guide failures in the nightly llm-d Guide E2E workflow. |
| [runbooks/mc-kind-e2e-download-retry.md](runbooks/mc-kind-e2e-download-retry.md) | Runbook for the Mission Control Kind E2E `kind`/`kubectl` download steps failing with curl exit 35 (dropped TLS connection): why the retry loops exist and when a red download is a real outage. |
| [runbooks/mttr-badge-no-alert.md](runbooks/mttr-badge-no-alert.md) | Runbook for detecting a silently-failing (or silently-skipped) hourly MTTR Badge workflow — no alert on scheduled failure. |
| [runbooks/nightly-results-tracking.md](runbooks/nightly-results-tracking.md) | Runbook for the nightly test suite's runs-but-drops-results class: `test-results/.gitignore` ignoring the dated JSONs the commit step adds (190 days on 2026-06-12 data, #26152), plus the publish half the fix exposed - the push rejected by protected main (GH006, #26208) and, one fix later, the PR-publish path's create-arm abort: `gh pr create` without `--head` on a runner sitting on local `main`, swallowed by the warning fallback (#26285, fixed the same day by the workflows lane: `checkout -b` the dated branch, push by name, pass `--head`, drop the `[skip ci]` trailer, and let a failed create redden the run). The frozen-baseline symptoms, the freshness probe, and why the missing days cannot be backfilled. |
| [runbooks/nil-safety-pr-check-exit-128.md](runbooks/nil-safety-pr-check-exit-128.md) | Runbook for the Nil Safety `pr-check` job dying with exit 128 before nilaway runs on PRs over GitHub's 20,000-line diff cap (HTTP 406 swallowed, git fallback without `origin/main`): the log signature, the two reads, and the by-hand nilaway fallback (#25999). |
| [runbooks/pr-target-startup-failure.md](runbooks/pr-target-startup-failure.md) | Runbook for the `pull_request_target` `startup_failure` incident class (runs created with zero jobs, 404 logs): why `workflow_run` cannot see it, the only viable detector, and the dark hold-label guard audit. |
| [runbooks/scheduled-workflow-alert-gap-remaining.md](runbooks/scheduled-workflow-alert-gap-remaining.md) | Runbook for detecting silent failures in the 12 remaining scheduled workflows with no failure alert (perf gates, UX/e2e canaries, hygiene jobs). |
| [runbooks/scheduled-workflow-liveness.md](runbooks/scheduled-workflow-liveness.md) | Runbook for the never-started class: a scheduled workflow that stops triggering entirely (60-day inactivity auto-disable, dropped `schedule:` block, manual disable) is invisible to every event-driven alert layer; detected by the scheduled `scheduled-workflow-liveness.yml` patrol and the manual check command (issue #25435). |
| [runbooks/stale-workflow-no-alert.md](runbooks/stale-workflow-no-alert.md) | Runbook for detecting a silently-failing daily Stale Issues workflow (no alert on scheduled failure). |
| [runbooks/upgrade-smoke-no-alert.md](runbooks/upgrade-smoke-no-alert.md) | Runbook for detecting a silently-failing In-Place Upgrade Smoke canary (no alert on scheduled failure). |
| [../.github/ISSUE_TEMPLATE/postmortem.yaml](../.github/ISSUE_TEMPLATE/postmortem.yaml) | Incident postmortem template for user-impacting production incidents (outages, degraded health, failed rollouts). |
| [security/SECURITY-MODEL.md](security/SECURITY-MODEL.md) | Explains the security model, air-gapped deployment posture, and local/self-hosted LLM paths. |
| [stellar/architecture.md](stellar/architecture.md) | Original 2026-05 design sketch for the Stellar persistent AI operations assistant (kept for history; superseded by architecture-v2.md). |
| [stellar/architecture-v2.md](stellar/architecture-v2.md) | As-built architecture of the Stellar subsystem: what exists, the event pipeline and its known breaks, the autonomy boundary, and security posture. |
| [plans/STELLAR-ARCHITECTURE-REVIEW.md](plans/STELLAR-ARCHITECTURE-REVIEW.md) | Truth audit of the Stellar subsystem against its design sketch: measured footprint, verified defects (dead event ingress, threat-model gap, unenforced policy fields), strengths, and the proposed #17757 GA gate. |
| [stellar/crds-v1alpha1.yaml](stellar/crds-v1alpha1.yaml) | Reference CRD manifest for Stellar v1alpha1 resources. |
| [testing/console-live-canary.md](testing/console-live-canary.md) | Operating guide for the console-live regression target: required GitHub environment, secrets, and vars; OAuth and canary-account setup; issue loop. |
| [troubleshooting.md](troubleshooting.md) | Common troubleshooting steps for install, auth, and runtime issues. |

## For contributors

| File | Description |
| --- | --- |
| [README.md](README.md) | This index for the `docs/` tree and its primary entry points. |
| [ACCESSIBILITY-AUDIT.md](ACCESSIBILITY-AUDIT.md) | Accessibility audit findings and recommendations for the console UI. |
| [ADOPTION-METRICS.md](ADOPTION-METRICS.md) | Tracks adoption metrics and evidence used for CNCF incubation due diligence. |
| [COMMUNITY.md](COMMUNITY.md) | Community channels, engagement guidance, and project participation information. |
| [HOMEBREW.md](HOMEBREW.md) | Explains Homebrew support status for the console and kc-agent. |
| [RELEASING.md](RELEASING.md) | Release-process reference for maintainers packaging and publishing releases. |
| [blog/ai-powered-multi-cluster-dashboard.md](blog/ai-powered-multi-cluster-dashboard.md) | Draft CNCF-blog article on the multi-cluster dashboard and its CNCF integrations (#18651). |
| [blog/v040-release-announcement.md](blog/v040-release-announcement.md) | Draft release announcement for v0.4.0, the AI-native observability milestone. |
| [cncf-insights/2026-05-27.md](cncf-insights/2026-05-27.md) | Snapshot report of CNCF landscape intelligence from 2026-05-27. |
| [conference-proposals/kubecon-eu-2027.md](conference-proposals/kubecon-eu-2027.md) | Session-proposal draft for KubeCon + CloudNativeCon Europe 2027 (#25281). |
| [conference-proposals/kubecon-na-2025.md](conference-proposals/kubecon-na-2025.md) | Session-proposal drafts for KubeCon + CloudNativeCon NA 2025 (#18649). |
| [outreach/README.md](outreach/README.md) | Index of ready-to-paste outreach campaign templates and who may send them. |
| [outreach/adopter-tier-followup-template.md](outreach/adopter-tier-followup-template.md) | Message template for the adopter depth-tier follow-up campaign (#25542). |
| [outreach/campaign-25476-messages.md](outreach/campaign-25476-messages.md) | The 12 rendered per-thread messages of the adopter depth-tier follow-up campaign (outcome tracked by #25542), re-verified against each thread. |
| [outreach/discussions-seed-template.md](outreach/discussions-seed-template.md) | Seed posts for the GitHub Discussions channel decision (#25417): the pinned welcome thread and the scope-clarifier thread. |
| [console-marketplace](https://github.com/kubestellar/console-marketplace) | Community contribution hub for dashboard exports, card presets, and themes. |
| [security/SELF-ASSESSMENT.md](security/SELF-ASSESSMENT.md) | Project security self-assessment and related review notes. |
