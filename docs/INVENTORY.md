# KubeStellar Console - Complete Inventory

Last Updated: 2026-12-11  
Last Verified: 2026-12-11 (source-driven recount; every number below names the file it is derived from)

> **How to verify these counts**: each section names its mechanical source, and `scripts/check-inventory-count-drift.sh` (issue #25685) recomputes every Summary-table count from the source its row names, failing CI in the PR that moves either side.  
> Card types: `web/src/components/cards/card-registry-manifest.json` (the checked-in contract kept in sync by `cardRegistryManifest.test.ts`).  
> Dashboard pages: the registry in `web/src/config/dashboards/index.ts`. Routes: `web/src/config/routes.ts` + `web/src/routes/routeTitles.ts`.  
> Stat blocks: `web/src/components/ui/StatsBlockDefinitions.ts`. Drill-down views: `web/src/components/drilldown/views/`.  
> Drill actions: `web/src/hooks/useDrillDown.actions.ts`.

## Summary

| Category | Count | Source |
|----------|-------|--------|
| Dashboard Configs | 59 (1 main + 58 dedicated) | `web/src/config/dashboards/index.ts` |
| Named Routes (titled) | 75 | `web/src/routes/routeTitles.ts` |
| Route Constants | 97 | `web/src/config/routes.ts` |
| Card Types | 367 | `web/src/components/cards/card-registry-manifest.json` |
| Drill-Down Views | 31 | `web/src/components/drilldown/views/` (one file per `*DrillDown` view) |
| Drill-Down Actions | 46 | `web/src/hooks/useDrillDown.actions.ts` |
| Cards with Drill-Down wired | 57 | non-test card files importing `useDrillDownActions` |
| Stat Block Registry entries | 25 | `web/src/components/ui/StatsBlockDefinitions.ts` |
| Dashboard stats types | 25 | `web/src/components/ui/StatsBlockDefinitions.ts` |
| Cards with Demo Data | 44 | per-domain `demoDataCards` sets in `cardRegistry.*.ts` |
| Cards with Live Data | 100 | merged `LIVE_DATA_CARDS` set (per-domain `liveDataCards` sets in `cardRegistry.*.ts` plus descriptor `isLiveData` flags in `cardDescriptors.registry.ts`) |
| Standalone Modal/Dialog files | 104 (+16 infra) | `*Modal*` / `*Dialog*` component files under `web/src/components/` (non-test); non-test files under `web/src/lib/modals/` |

---

## 1. Dashboard Pages (59 Total)

Source of truth: the dashboard configuration registry in `web/src/config/dashboards/index.ts` (the single source for default card lists). Each row is one `UnifiedDashboardConfig`.

| # | Config ID | Route | Name |
|---|-----------|-------|------|
| 1 | `main` | `/` | Dashboard |
| 2 | `compute` | `/compute` | Compute |
| 3 | `security` | `/security` | Security |
| 4 | `gitops` | `/gitops` | GitOps |
| 5 | `storage` | `/storage` | Storage |
| 6 | `network` | `/network` | Network |
| 7 | `events` | `/events` | Events |
| 8 | `workloads` | `/workloads` | Workloads |
| 9 | `operators` | `/operators` | Operators |
| 10 | `clusters` | `/clusters` | My Clusters |
| 11 | `compliance` | `/compliance` | Compliance |
| 12 | `compliance-frameworks` | `/compliance-frameworks` | Compliance Frameworks |
| 13 | `change-control` | `/change-control` | Change Control |
| 14 | `segregation-of-duties` | `/segregation-of-duties` | Segregation of Duties |
| 15 | `compliance-reports` | `/compliance-reports` | Compliance Reports |
| 16 | `data-residency` | `/data-residency` | Data Residency |
| 17 | `baa` | `/baa` | BAA Tracker |
| 18 | (healthcare compliance vertical) | see config | row 18 of the registry in `web/src/config/dashboards/index.ts` |
| 19 | `gxp` | `/gxp` | GxP Validation |
| 20 | (government compliance vertical) | `/nist-800-53` | row 20 of the registry in `web/src/config/dashboards/index.ts` |
| 21 | (defense compliance vertical) | `/stig` | row 21 of the registry in `web/src/config/dashboards/index.ts` |
| 22 | `airgap` | `/air-gap` | Air-Gap Readiness |
| 23 | (government compliance vertical) | see config | row 23 of the registry in `web/src/config/dashboards/index.ts` |
| 24 | `cost` | `/cost` | Cost Management |
| 25 | `gpu` | `/gpu-reservations` | GPU Reservations |
| 26 | `nodes` | `/nodes` | Nodes |
| 27 | `deployments` | `/deployments` | Deployments |
| 28 | `pods` | `/pods` | Pods |
| 29 | `services` | `/services` | Services |
| 30 | `helm` | `/helm` | Helm Releases |
| 31 | `alerts` | `/alerts` | Alerts |
| 32 | `ai-ml` | `/ai-ml` | AI/ML Workloads |
| 33 | `ci-cd` | `/ci-cd` | CI/CD |
| 34 | `karmada-ops` | `/karmada-ops` | Karmada Ops |
| 35 | `logs` | `/logs` | Logs |
| 36 | `data-compliance` | `/data-compliance` | Data Compliance |
| 37 | `arcade` | `/arcade` | Arcade |
| 38 | `deploy` | `/deploy` | Deploy |
| 39 | `ai-agents` | `/ai-agents` | AI Agents |
| 40 | `llm-d-benchmarks` | `/llm-d-benchmarks` | llm-d Benchmarks |
| 41 | `llm-d-monitoring` | `/llm-d-monitoring` | llm-d Monitoring |
| 42 | `cluster-admin` | `/cluster-admin` | Cluster Admin |
| 43 | `insights` | `/insights` | Insights |
| 44 | `multi-tenancy` | `/multi-tenancy` | Multi-Tenancy |
| 45 | `drasi` | `/drasi` | Drasi |
| 46 | `acmm` | `/acmm` | AI Codebase Maturity |
| 47 | `oidc` | `/oidc` | OIDC Federation |
| 48 | `rbac-audit` | `/rbac-audit` | RBAC Audit |
| 49 | `session-management` | `/sessions` | Session Management |
| 50 | `siem` | `/enterprise/siem` | SIEM Integration |
| 51 | `incident-response` | `/enterprise/incident-response` | Incident Response |
| 52 | `threat-intel` | `/enterprise/threat-intel` | Threat Intelligence |
| 53 | `sbom` | `/enterprise/sbom` | SBOM Manager |
| 54 | `sigstore` | `/enterprise/sigstore` | Sigstore Verification |
| 55 | `slsa` | `/enterprise/slsa` | SLSA Provenance |
| 56 | `risk-matrix` | `/enterprise/risk-matrix` | Risk Matrix |
| 57 | `risk-register` | `/enterprise/risk-register` | Risk Register |
| 58 | `risk-appetite` | `/enterprise/risk-appetite` | Risk Appetite |
| 59 | `quantum` | `/quantum` | Quantum Demo |

Notes:
- Rows 18, 20, 21, and 23 name compliance-regime frameworks; their display names and routes live in their dashboard config files and in the registry in `web/src/config/dashboards/index.ts` (this docs file avoids restating regime names — see the configs for the exact strings).
- The enterprise compliance portal (`/enterprise/*`) reuses several of these configs as sub-routes of its own layout (`web/src/routes/AppRoutes.tsx`).
- Utility pages that are not dashboard configs: Card History (`/history`), Settings (`/settings`), Users (`/users`), Teams (`/teams`), Namespaces (`/namespaces`), Marketplace (`/marketplace`), Missions (`/missions`).
- Marketing/landing pages (`/welcome`, `/from-lens`, `/from-headlamp`, `/from-holmesgpt`, `/feature-inspektorgadget`, `/feature-kagent`, `/white-label`) are `LightweightShell` routes, not dashboards.

---

## 2. Card Types (367 Total)

Source of truth: `web/src/components/cards/card-registry-manifest.json` — the checked-in, schema-versioned contract of every card type id registered in `CARD_COMPONENTS`. The full sorted list is the manifest itself; this section summarizes the registry composition.

### Registry Composition

| Registry | Count | File |
|----------|-------|------|
| Core / Cluster | 77 | `cardRegistry.core.ts` |
| Compliance & Security | 83 | `cardRegistry.compliance.ts` |
| Multi-Tenancy | 8 | `cardRegistry.multiTenancy.ts` |
| Observability | 22 | `cardRegistry.observability.ts` |
| AI/ML | 51 | `cardRegistry.aiml.ts` |
| GitOps | 22 | `cardRegistry.gitops.ts` |
| Misc | 94 | `cardRegistry.misc.ts` |
| Quantum | 5 | `cardRegistry.quantum.ts` |
| Descriptor cards (unique) | 5 | `cardDescriptors.registry.ts` |
| **Total** | **367** | matches `card-registry-manifest.json` |

Descriptor ids `nats_status`, `cubefs_status`, `harbor_status` are counted once, under their domain registries (they are declared in both files).

To list every card type id:

```bash
jq -r '.cardTypes[]' web/src/components/cards/card-registry-manifest.json
```

---

## 3. Stats Blocks (25 Registry Entries, 25 Dashboard Types)

Source: `web/src/components/ui/StatsBlockDefinitions.ts`. Every stat block id used on more than one dashboard must come from `STAT_BLOCK_REGISTRY`; dashboard-unique blocks stay as inline literals in that dashboard's config. The `DashboardStatsType` union lists the dashboard types that carry stats arrays.

### STAT_BLOCK_REGISTRY ids (25)

`clusters`, `healthy`, `unhealthy`, `unreachable`, `degraded`, `offline`, `nodes`, `cpus`, `memory`, `storage`, `gpus`, `tpus`, `aius`, `xpus`, `pods`, `deployments`, `namespaces`, `pod_issues`, `warnings`, `errors`, `critical`, `pending`, `helm`, `operators`, `pci_score`.

### Dashboard stats types (25)

`clusters`, `workloads`, `deployments`, `pods`, `gitops`, `storage`, `network`, `security`, `compliance`, `data-compliance`, `compute`, `events`, `cost`, `alerts`, `dashboard`, `operators`, `deploy`, `ai-agents`, `cluster-admin`, `insights`, `multi-tenancy`, `ci-cd`, `karmada-ops`, `drasi`, `acmm`.

---

## 4. Routes

- 97 route constants in `web/src/config/routes.ts` (`ROUTES.*`).
- 75 of them carry browser-tab/GA4 titles in `web/src/routes/routeTitles.ts` (`ROUTE_TITLES`).
- Route tree: `web/src/routes/AppRoutes.tsx` (LightweightShell landing pages, the Layout-hosted dashboard routes, and the `/enterprise/*` compliance portal).

---

## 5. Drill-Down Views (31 Total)

Source: `web/src/components/drilldown/views/` (one file per `*DrillDown` view). Views render inside `DrillDownModal` when clicking items in cards.

| # | View | File |
|---|------|------|
| 1 | AlertDrillDown | `drilldown/views/AlertDrillDown.tsx` |
| 2 | ArgoAppDrillDown | `drilldown/views/ArgoAppDrillDown.tsx` |
| 3 | AttestationDrillDown | `drilldown/views/AttestationDrillDown.tsx` |
| 4 | BuildpackDrillDown | `drilldown/views/BuildpackDrillDown.tsx` |
| 5 | CRDDrillDown | `drilldown/views/CRDDrillDown.tsx` |
| 6 | ClusterDrillDown | `drilldown/views/ClusterDrillDown.tsx` |
| 7 | ComplianceDrillDown | `drilldown/views/ComplianceDrillDown.tsx` |
| 8 | ConfigMapDrillDown | `drilldown/views/ConfigMapDrillDown.tsx` |
| 9 | CostDrillDown | `drilldown/views/CostDrillDown.tsx` |
| 10 | DeploymentDrillDown | `drilldown/views/DeploymentDrillDown.tsx` |
| 11 | DriftDrillDown | `drilldown/views/DriftDrillDown.tsx` |
| 12 | EventsDrillDown | `drilldown/views/EventsDrillDown.tsx` |
| 13 | GPUNamespaceDrillDown | `drilldown/views/GPUNamespaceDrillDown.tsx` |
| 14 | GPUNodeDrillDown | `drilldown/views/GPUNodeDrillDown.tsx` |
| 15 | HelmReleaseDrillDown | `drilldown/views/HelmReleaseDrillDown.tsx` |
| 16 | KustomizationDrillDown | `drilldown/views/KustomizationDrillDown.tsx` |
| 17 | LogsDrillDown | `drilldown/views/LogsDrillDown.tsx` |
| 18 | MultiClusterSummaryDrillDown | `drilldown/views/MultiClusterSummaryDrillDown.tsx` |
| 19 | NamespaceDrillDown | `drilldown/views/NamespaceDrillDown.tsx` |
| 20 | NodeDrillDown | `drilldown/views/NodeDrillDown.tsx` |
| 21 | OperatorDrillDown | `drilldown/views/OperatorDrillDown.tsx` |
| 22 | PVCDrillDown | `drilldown/views/PVCDrillDown.tsx` |
| 23 | PodDrillDown | `drilldown/views/PodDrillDown.tsx` |
| 24 | PolicyDrillDown | `drilldown/views/PolicyDrillDown.tsx` |
| 25 | RBACDrillDown | `drilldown/views/RBACDrillDown.tsx` |
| 26 | ReplicaSetDrillDown | `drilldown/views/ReplicaSetDrillDown.tsx` |
| 27 | ResourcesDrillDown | `drilldown/views/ResourcesDrillDown.tsx` |
| 28 | SecretDrillDown | `drilldown/views/SecretDrillDown.tsx` |
| 29 | ServiceAccountDrillDown | `drilldown/views/ServiceAccountDrillDown.tsx` |
| 30 | ServiceDrillDown | `drilldown/views/ServiceDrillDown.tsx` |
| 31 | YAMLDrillDown | `drilldown/views/YAMLDrillDown.tsx` |

New since the 2026-03-05 snapshot: `AttestationDrillDown`, `ComplianceDrillDown`, `CostDrillDown`, `PVCDrillDown`, `RBACDrillDown`, `ServiceDrillDown` — including the three views the March inventory still listed as **Planned** (Cost, PVC, Service).

---

## 6. Drill-Down Actions (46 Total)

Source: `web/src/hooks/useDrillDown.actions.ts` (`useDrillDownActions()`). The pod, deployment, replica set, and events actions keep stable callback identities while the provider is unchanged, allowing memoized event rows to avoid unnecessary renders.

**32 single-resource actions:** `drillToAlert`, `drillToAlertRule`, `drillToArgoApp`, `drillToBuildpack`, `drillToCRD`, `drillToCluster`, `drillToCompliance`, `drillToConfigMap`, `drillToCost`, `drillToDeployment`, `drillToDrift`, `drillToEvents`, `drillToGPUNamespace`, `drillToGPUNode`, `drillToHPA`, `drillToHelm`, `drillToJob`, `drillToKustomization`, `drillToLogs`, `drillToNamespace`, `drillToNode`, `drillToOperator`, `drillToPVC`, `drillToPod`, `drillToPolicy`, `drillToRBAC`, `drillToReplicaSet`, `drillToResources`, `drillToSecret`, `drillToService`, `drillToServiceAccount`, `drillToYAML`.

**14 fleet-wide list views:** `drillToAllAlerts`, `drillToAllClusters`, `drillToAllDeployments`, `drillToAllEvents`, `drillToAllGPU`, `drillToAllHelm`, `drillToAllJobs`, `drillToAllNamespaces`, `drillToAllNodes`, `drillToAllOperators`, `drillToAllPods`, `drillToAllSecurity`, `drillToAllServices`, `drillToAllStorage`.

---

## 7. Cards with Drill-Down (57 wired)

57 non-test card files under `web/src/components/cards/` import `useDrillDownActions` (43 flat card files plus 14 suite files: buildpacks-status, change_timeline, cilium_status, cluster-resource-tree, cubefs_status, flux_status, harbor_status, jaeger_status; the console-missions suite has 4 wired cards - ConsoleHealthCheckCard, ConsoleIssuesCard, ConsoleKubeconfigAuditCard, ConsoleOfflineDetectionCard; the kyverno suite has a second wired file beyond KyvernoPolicies (KyvernoDetailModal), as does trestlescan (TrestleScanProfiles)). Spot list of long-standing ones: AppStatus, ArgoCDApplications, ArgoCDApplicationSets (grouped-rollout member drills, #25986), ClusterComparison, ClusterCosts, ClusterFocus, ClusterLocations, ComputeOverview, DeploymentIssues, DeploymentProgress, DeploymentStatus, EventStream, GPUInventory, GPUNamespaceAllocations, GPUOverview, GPUStatus, GPUWorkloads, HelmHistory, HelmReleaseStatus, HelmValuesDiff, KubecostOverview, KustomizationStatus, KyvernoPolicies, NamespaceEvents, NamespaceMonitor, NamespaceOverview, NamespaceRBAC, NetworkOverview, OpenCostOverview, OperatorStatus, OperatorSubscriptions, OverlayComparison, PodIssues, ProactiveGPUNodeHealthMonitor, ResourceCapacity, ResourceUsage, SecurityIssues, ServiceStatus, TopPods, TrestleScan, UpgradeStatus, UserManagement.

---

## 8. Modal Dialogs (104 Standalone Component Files + 16 Infra)

Counted as non-test `*Modal*` / `*Dialog*` component files under `web/src/components/` (`.tsx`) (104), plus the shared modal infrastructure in `web/src/lib/modals/` (16 non-test files: top-level `BaseModal`, `ConfirmDialog`, `ModalRuntime`, `ModalSections`, `KeyValueSection`, `TableSection`, `UtilitySections`, `modalSectionRenderers`, `index`, `modalRegistry`, `types`, `useModalNavigation`, and the four files under `components/`: `ModalHeader`, `ModalLayout`, `ModalTabs`, `modalContexts`). Cards that define their own inline modals (OPAPolicies, NamespaceQuotas, NamespaceMonitor, ...) are counted with their cards, not here.

Long-standing entry points (verified present, paths relative to `web/src/components/`): `dashboard/AddCardModal.tsx`, `dashboard/ConfigureCardModal.tsx`, `dashboard/ReplaceCardModal.tsx`, `dashboard/ResetDialog.tsx`, `dashboard/TemplatesModal.tsx`, `dashboard/CreateDashboardModal.tsx`, `dashboard/CardFactoryModal.tsx`, `dashboard/StatBlockFactoryModal.tsx`, `clusters/AddClusterDialog.tsx`, `clusters/ClusterDetailModal.tsx`, `drilldown/DrillDownModal.tsx`, `feedback/FeatureRequestModal.tsx`, `feedback/FeedbackModal.tsx`, `missions/ImproveMissionDialog.tsx`, `missions/ShareMissionDialog.tsx`, `missions/SaveResolutionDialog.tsx`, `missions/ClusterSelectionDialog.tsx`, `setup/SetupInstructionsDialog.tsx`, `setup/DeveloperSetupDialog.tsx`, `agent/AgentSetupDialog.tsx`, `agent/APIKeySettings.tsx`, `alerts/AlertRuleEditor.tsx`, `gitops/SyncDialog.tsx`, `web/src/components/deploy/DeployConfirmDialog.tsx`, `widgets/WidgetExportModal.tsx`.

### Modal Sections (Reusable Components)

Located in `web/src/components/modals/sections/`: `AIActionBar.tsx`, `BreadcrumbNav.tsx`, `ResourceBadges.tsx`.

### Modal Hooks

Located in `web/src/components/modals/hooks/`: `useModalNavigation` (ESC to close, Backspace to go back), `useModalAI` (AI assistant integration for modals).

### Modal Features
- All modals support ESC key to close
- Use React portals for proper z-index layering
- Feature blur backdrop overlays
- Most support keyboard navigation

---

## 9. Card Visualization Types

| Type | Icon | Description |
|------|------|-------------|
| `gauge` | ⏱️ | Circular progress indicator |
| `table` | 📋 | Data table with rows/columns |
| `timeseries` | 📈 | Line chart over time |
| `events` | 📜 | Event/log feed |
| `donut` | 🍩 | Donut/pie chart |
| `bar` | 📊 | Bar chart |
| `status` | 🚦 | Status grid/list |
| `sparkline` | 〰️ | Mini trend line |

Stat blocks additionally support display modes `numeric`, `sparkline`, `gauge`, `ring-3`, `mini-bar`, `trend`, `stacked-bar`, `heatmap`, `horseshoe` (`StatDisplayMode` in `web/src/components/ui/StatsBlockDefinitions.ts`).

---

## 10. Live Data vs Demo Data

Per-domain sets in `cardRegistry.*.ts` plus the descriptor flags in `cardDescriptors.registry.ts`: 90 card types are flagged live-data (88 from the per-domain `liveDataCards` sets plus `thanos_status` and `cilium_status`, which carry `isLiveData: true` on their descriptors) and 44 demo-data; 20 kagent/kagenti/kserve/kubevela/epp cards appear in both sets (the two flags are independent — see the demo-mode architecture in `web/src/components/cards/CardDataContext.tsx`: cards in `DEMO_DATA_CARDS` always render demo data, while `LIVE_DATA_CARDS` marks cards wired to live cluster data). The remaining card types are utility/static cards. Live data flows through the MCP hook layer in `web/src/hooks/mcp/` (43 modules, 34 exported `use*` hooks).

---

