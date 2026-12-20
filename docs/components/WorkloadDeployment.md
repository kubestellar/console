# WorkloadDeployment

## Purpose

Use **Workload Deployment** to see every workload across the fleet, scale any of its rows to a new replica count, import workloads from YAML/Helm/GitHub/Kustomize, and drag a row onto a cluster target to deploy it there. For example, open the Deployments dashboard (or the Deploy dashboard, where the same card is titled **Workloads**), search for a workload by name, image or target cluster, and read the per-row replica stepper to rescale it. The card is the Deployments suite's sixth and last card, and it is the suite's - and the workloads family's - only **bespoke interactive component**: every other card in the suite renders from a declarative config through the shared [UnifiedCard](../../web/src/lib/unified/card/UnifiedCard.tsx) adapter, while this one maps straight to the [WorkloadDeployment](../../web/src/components/cards/WorkloadDeployment.tsx) component with drag-and-drop, scaling and import machinery no config-driven card has.

| Dashboard | Card ID | Width × height | Title override |
| :--- | :--- | :--- | :--- |
| [Deployments](../../web/src/config/dashboards/deployments.ts) (sixth card) | `workload-deployment-1` | 6 × 3 | (none) |
| [Deploy](../../web/src/config/dashboards/deploy.ts) (first card) | `workload-deployment-1` | 4 × 4 | `Workloads` |

The card is also in the discover catalog ([cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 105, title "Workloads", visualization `table`).

## Registration

The [gitops domain registry](../../web/src/components/cards/cardRegistry.gitops.ts) maps `workload_deployment` **directly to the component** (line 69) - not via `makeUnifiedEntry` like the suite's config-driven cards. The component is lazy-loaded through the `deploy-bundle` chunk (line 28: `safeLazy(() => _deployBundle, 'WorkloadDeployment')`, with its chunk preloader at line 106 and default width 6 at line 130). The checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) lists the type at zero-based `cardTypes` index 358 of 361. The type key sits at [cardTypeKeys.ts](../../web/src/config/cards/cardTypeKeys.ts) line 82.

The config itself ([workload-deployment.ts](../../web/src/config/cards/workload-deployment.ts)) declares `type: 'workload_deployment'`, `title: 'Workload Deployment'`, `category: 'workloads'`, `projects: ['kubestellar']`, `dataSource: { type: 'hook', hook: 'useWorkloadDeployment' }`, `content: { type: 'custom', component: 'WorkloadDeploymentUI' }`, an inline `emptyState` (`title: 'Deploy'`, `message: 'Select workload to deploy'`), `loadingState: { type: 'custom' }`, `isDemoData: false` and `isLive: true`.

## Data Sources

The card is the suite's data-path opposite end as well: it does **not** go through the config's `dataSource.hook` - the component fetches its own data.

- **Config's hook is inert at render time**: `dataSource.hook: 'useWorkloadDeployment'` names a hook that does not exist - `hookTables.ts` ([registerHooks](../../web/src/lib/unified/registerHooks/hookTables.ts)) has no `useWorkloadDeployment` registration, and no hook of that name is exported anywhere in `web/src/`. The config field survives because `content.type: 'custom'` bypasses the unified data-source machinery entirely; the component never resolves it. (Compare [HPAStatus.md](HPAStatus.md) and [JobStatus.md](JobStatus.md), whose truth rules pin the same class of divergence.)
- **What actually runs**: the component calls [`useCachedWorkloads()`](../../web/src/hooks/useCachedData/coreResourceHooks.ts) (line 278; cache key `workloads:all:all`, refresh category `deployments`, agent-first fetcher, demo data `getDemoWorkloads`) and `useClusters()` itself (line 57, [WorkloadDeployment.tsx](../../web/src/components/cards/WorkloadDeployment.tsx)), plus `useDemoMode()` (line 59) for the demo/live switch. In live mode rows come from `mapApiWorkloads(realWorkloads, importedWorkloads)`; in demo mode from `[...DEMO_WORKLOADS, ...importedWorkloads]` (line 110) - imported workloads merge with the demo set in component state only.
- **Scaling runs through the local kc-agent, not the backend**: each row scales via `useScaleWorkload` ([useWorkloads.ts](../../web/src/hooks/useWorkloads.ts) line 456) - a POST to the local agent's `/scale` endpoint with the user's kubeconfig (`agentFetch` on `requireLocalAgentHttp`, the #7993 Phase 1 shape; the comment at line 478 cites it). Scale-to-zero asks for confirmation (`ScaleToZeroConfirmDialog`, [WorkloadDeploymentItem.tsx](../../web/src/components/cards/WorkloadDeploymentItem.tsx) line 344), success feedback resets after `SCALE_SUCCESS_RESET_MS` (2s, line 63), and the card refetches `REFETCH_AFTER_SCALE_MS` (1.5s) after a scale ([WorkloadDeployment.tsx](../../web/src/components/cards/WorkloadDeployment.tsx) line 80).
- **Protected namespaces**: scaling is refused in 12 namespaces (`PROTECTED_NAMESPACES`, [WorkloadDeployment.utils.ts](../../web/src/components/cards/WorkloadDeployment.utils.ts) line 55 - `argocd`, `calico-system`, `cert-manager`, `flux-system`, `gatekeeper-system`, `ingress-nginx`, `kube-node-lease`, `kube-public`, `kube-system`, `kubescape`, `metallb-system`, `tigera-operator`); the row shows a `workloads.protectedNamespace` warning in place of the scale control (WorkloadDeploymentItem.tsx lines 76 and 278).

## Props / Configuration

The component reads its placement through the card config (width/height, title override per dashboard). Sorting, filtering and pagination come from `useCardData<Workload, SortByOption>` ([WorkloadDeployment.tsx](../../web/src/components/cards/WorkloadDeployment.tsx) line 136), not from a config `filters` block:

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Search | (empty) | Matches `name`, `namespace`, `image`, plus a custom predicate over `targetClusters` (a query matches a workload when any target cluster name contains it), `storageKey: 'workload-deployment'`. |
| Cluster filter | (unset) | Persisted in `localStorage` under `kubestellar-card-filter:workload-deployment-clusters` (`CLUSTER_FILTER_STORAGE_KEY`, utils line 53) via [usePersistedClusterFilter](../../web/src/components/cards/WorkloadDeployment.hooks.ts) - unlike the suite's config-driven cards, this filter **survives remount**. |
| Sort | `status` asc | Fields `name`, `status`, `type`; `status` orders Failed > Degraded > Pending > Running > Unknown (`workloadStatusOrder`, [WorkloadDeployment.utils.ts](../../web/src/components/cards/WorkloadDeployment.utils.ts) line 192). |
| Page size | 5 | `defaultLimit: 5` - the suite's config-driven cards default to 10. |
| Import | (closed) | The `+` button opens [WorkloadImportDialog](../../web/src/components/cards/workload-import/WorkloadImportDialog.tsx) with four tabs - YAML paste, Helm chart, GitHub repo path, Kustomize directory - each with Preview + Import. Imported workloads live in component state only. |
| Drag | (always on) | Rows render as `DraggableWorkloadItem` (line 301) and can be dropped on cluster targets to deploy. |

## UI States

- **Loading** - `loadingState: { type: 'custom' }`: the component renders its own skeleton driven by `workloadsLoading`/`clustersLoading`, not the shared `LoadingState`.
- **Error** - `isFailed` after three consecutive fetch failures (the hook's failure gate), with `consecutiveFailures` surfaced by the component.
- **Empty** - the inline `emptyState` (`Deploy` / `Select workload to deploy`, `info` variant) - note it names the deploy action, not a "no workloads" fact, matching the card's purpose as an input surface.
- **Loaded** - one row per workload: type icon, status icon, name/namespace/image, per-cluster deployment chips, target clusters, and the replica stepper (or the protected-namespace warning). The header carries per-status counts computed by `getWorkloadStats` (utils line 349).

## Logic & Patterns

1. **The component is the card.** Drag-and-drop deploy, per-row scaling, import and the persisted cluster filter are all component code - a behavior change here is a component edit, not a config edit (the inverse of every other card in the Deployments suite).
2. **Demo merge.** In demo mode the row set is `[...DEMO_WORKLOADS, ...importedWorkloads]` - three seed workloads (`nginx-ingress` Running 3/3 across 3 clusters, `api-gateway` Degraded 5/3 across 2, `postgres-primary` a 1/1 StatefulSet; utils line 70) plus anything imported in the session. `getAvailableClusters` derives the cluster targets from the same set in demo mode.
3. **The config's `content.component: 'WorkloadDeploymentUI'` is a label, not a lookup.** The registry maps the type directly to the `WorkloadDeployment` component; no `WorkloadDeploymentUI` export exists. The config field documents intent for readers of the config file.

## Notes

- **Three titles for one card**: the config says `Workload Deployment`, the i18n title is **Workloads** ([cards.json](../../web/src/locales/en/cards.json) titles line 255, descriptions line 437: "Deploy workloads to clusters using drag-and-drop."), and the Deploy dashboard's placement overrides the title to `Workloads` explicitly ([deploy.ts](../../web/src/config/dashboards/deploy.ts) line 16). The rendered title is the placement/i18n one; on the Deployments dashboard the card reads "Workload Deployment" only where the placement does not override.
- **The CR with the same name is a different thing**: `useWorkloadDeployments()` in [useConsoleCRs.ts](../../web/src/hooks/useConsoleCRs.ts) (line 378) manages `WorkloadDeployment` **Custom Resources** (CRD `console.kubestellar.io/workloaddeployments`) - that is the `/deploy` page's Deploy.tsx persistence path, not this card's data path. The card never reads or writes those CRs; conflating the two is easy because both sit in the workloads family.
- **`isLive: true` in the config is a no-op**: the live badge is computed from `LIVE_DATA_CARDS.has(card_type)` ([DashboardCards.tsx](../../web/src/components/dashboard/DashboardCards.tsx) line 63), and `workload_deployment` is not in that set (the gitops domain's `liveDataCards` lists 7 other types; registry line 75). The same no-op shape the HPA Status and Job Status pages document.
- **Tests**: [workload-deployment.test.ts](../../web/src/config/cards/__tests__/workload-deployment.test.ts) registers the config with the shared `card-config-test-helpers.ts` suite; [deployment-workload-cards.test.ts](../../web/src/config/cards/__tests__/deployment-workload-cards.test.ts) pins the config invariants at lines 355-364 (type, projects, `hook: 'useWorkloadDeployment'`, `component: 'WorkloadDeploymentUI'`) and includes the card in the `ALL_WORKLOAD_CARDS` table (line 406); [WorkloadDeployment.utils.test.ts](../../web/src/components/cards/__tests__/WorkloadDeployment.utils.test.ts) covers the constants and demo-data shape (`PROTECTED_NAMESPACES`, `WORKLOAD_TYPES`, `DEMO_WORKLOADS`); [useConsoleCRs.test.ts](../../web/src/hooks/__tests__/useConsoleCRs.test.ts) covers the CR-side hook (line 372), the one this page's CR-vs-card distinction is about.
