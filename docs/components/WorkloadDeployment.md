# WorkloadDeployment

## Purpose

The Workload Deployment card (`workload_deployment`) lists workloads across clusters. Drag a row onto a cluster group to deploy the workload, or change the replica count in the row to scale it on its current targets ([WorkloadDeployment.tsx:286-311](../../web/src/components/cards/WorkloadDeployment.tsx#L286-L311), [WorkloadDeploymentItem.tsx:89-94](../../web/src/components/cards/WorkloadDeploymentItem.tsx#L89-L94)).

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Deployments](../../web/src/config/dashboards/deployments.ts#L18) (sixth, after HPA Status) | `workload-deployment-1` | 6 × 3 |
| [Deploy](../../web/src/config/dashboards/deploy.ts#L16) (first) | `workload-deployment-1` | 4 × 4 |

The [GitOps registry](../../web/src/components/cards/cardRegistry.gitops.ts#L28-L69) loads `WorkloadDeployment` from `deploy-bundle` and maps the type directly to that component. Although the [catalog](../../web/src/components/dashboard/shared/cardCatalog.ts#L105) lists it as a table, the card bypasses `UnifiedCard`. The [type key](../../web/src/config/cards/cardTypeKeys.ts#L82) appears at index 358 of 361 in the [manifest](../../web/src/components/cards/card-registry-manifest.json) `cardTypes` array.

## Data Sources

The [config](../../web/src/config/cards/workload-deployment.ts#L6-L21) names `useWorkloadDeployment` and `WorkloadDeploymentUI`. The [hook table](../../web/src/lib/unified/registerHooks/hookTables.ts) has no entry for that hook. [WorkloadDeployment.tsx:58-71](../../web/src/components/cards/WorkloadDeployment.tsx#L58-L71) calls `useCachedWorkloads()` for workload data, `useClusters()` for the deduplicated cluster list and `useDemoMode()` to choose which rows to display.

In demo mode, [DEMO_WORKLOADS](../../web/src/components/cards/WorkloadDeployment.utils.ts#L70-L120) includes `nginx-ingress` (Running, 3 of 3 replicas ready across three clusters), `api-gateway` (Degraded, 3 of 5 ready across two clusters) and the `postgres-primary` StatefulSet. The card adds imports to the demo list or passes them to `mapApiWorkloads` with the live data. `getWorkloadStats` computes the header counts before the card filters the rows ([WorkloadDeployment.tsx:104-122](../../web/src/components/cards/WorkloadDeployment.tsx#L104-L122)).

## Props / Configuration

The `workloads` category [config](../../web/src/config/cards/workload-deployment.ts#L7-L19) defaults to 6 × 3. The component applies type, status and cluster filters before calling [useCardData](../../web/src/components/cards/WorkloadDeployment.tsx#L119-L153) with the storage key `workload-deployment`.

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Search | Empty | Matches name, namespace, image or any target cluster name. |
| Type and status | All | [Separate dropdowns](../../web/src/components/cards/WorkloadDeployment.tsx#L262-L285) narrow the list by workload type and status. |
| Clusters | All | [usePersistedClusterFilter](../../web/src/components/cards/WorkloadDeployment.hooks.ts#L12) saves selections in local storage under [`kubestellar-card-filter:workload-deployment-clusters`](../../web/src/components/cards/WorkloadDeployment.utils.ts#L53). A workload matches if [any target cluster is selected](../../web/src/components/cards/WorkloadDeployment.utils.ts#L387-L393). |
| Sort | Status, ascending | [Status order](../../web/src/components/cards/WorkloadDeployment.utils.ts#L192-L198) puts Failed first, then Degraded, Pending, Running and Unknown. You can also sort by name or type. |
| Page size | 5 | Limits the number of rows per page. |

## UI States

- [Loading](../../web/src/components/cards/WorkloadDeployment.tsx#L83-L93): the card requests a skeleton while clusters or workloads load and no data is available. Demo mode and cached demo fallback both set `isDemoData`.
- [Empty](../../web/src/components/cards/WorkloadDeployment.tsx#L291-L301): the list says "No workloads found" when nothing matches. The [configured empty state](../../web/src/config/cards/workload-deployment.ts#L18) ("Deploy" / "Select workload to deploy") doesn't render here.
- [Loaded](../../web/src/components/cards/WorkloadDeployment.tsx#L299-L326): each `DraggableWorkloadItem` has its own [scale feedback](../../web/src/components/cards/WorkloadDeploymentItem.tsx#L325-L347). A check mark indicates success. Errors appear beside the affected workload.

## Logic & Patterns

### Scaling replicas

[The row](../../web/src/components/cards/WorkloadDeploymentItem.tsx#L139-L157) asks for confirmation through `ScaleToZeroConfirmDialog` before scaling to zero. [useScaleWorkload](../../web/src/hooks/useWorkloads.ts#L456-L488) sends `POST /scale` to the local `kc-agent`, which uses the user's kubeconfig, not the backend pod's service account. If the request throws, [the row retries each target](../../web/src/components/cards/WorkloadDeploymentItem.tsx#L88-L114) with `scaleViaAgent` and lists failures by cluster.

After success, the card [refetches workloads](../../web/src/components/cards/WorkloadDeployment.tsx#L73-L81) after 1.5 seconds. The [row clears the check mark](../../web/src/components/cards/WorkloadDeploymentItem.tsx#L56-L65) after 2 seconds. [REFETCH_AFTER_SCALE_MS and SCALE_SUCCESS_RESET_MS](../../web/src/components/cards/WorkloadDeployment.utils.ts#L50-L51) set these delays.

In [12 protected namespaces](../../web/src/components/cards/WorkloadDeployment.utils.ts#L55-L68), including `kube-system`, `cert-manager` and `argocd`, the row [replaces the scale controls](../../web/src/components/cards/WorkloadDeploymentItem.tsx#L275-L281) with the `workloads.protectedNamespace` warning. [The scale handler](../../web/src/components/cards/WorkloadDeploymentItem.tsx#L74-L82) also refuses the request.

### Importing workloads

Click [+](../../web/src/components/cards/WorkloadDeployment.tsx#L221-L231) to open [WorkloadImportDialog](../../web/src/components/cards/workload-import/WorkloadImportDialog.tsx#L4-L13). Paste YAML, specify a Helm chart, point to manifests in a GitHub repository or select a Kustomize directory. Each tab lets you preview resources before importing them. Imports stay in [component state](../../web/src/components/cards/WorkloadDeployment.tsx#L42-L43), so reloading the page clears them. To deploy an imported workload, drag its row onto Cluster Groups.

## Notes

- The [config title](../../web/src/config/cards/workload-deployment.ts#L8) is "Workload Deployment". The [dashboard title map](../../web/src/components/cards/cardTitles.ts#L20) and [English translation](../../web/src/locales/en/cards.json#L255) both say "Workloads". [Deployments](../../web/src/config/dashboards/deployments.ts#L18) uses the default title, while [Deploy](../../web/src/config/dashboards/deploy.ts#L16) explicitly sets "Workloads".
- The [Deploy page](../../web/src/components/deploy/Deploy.tsx#L37) uses [useWorkloadDeployments()](../../web/src/hooks/useConsoleCRs.ts#L378) to persist [WorkloadDeployment custom resources](../../deploy/crds/console.kubestellar.io_workloaddeployments.yaml). Those resources don't supply the card's rows.
- The [config's `isLive: true`](../../web/src/config/cards/workload-deployment.ts#L21) doesn't turn on the Live badge. [DashboardCards.tsx:63](../../web/src/components/dashboard/DashboardCards.tsx#L63) checks `LIVE_DATA_CARDS`, and the [GitOps live set](../../web/src/components/cards/cardRegistry.gitops.ts#L75-L84) omits `workload_deployment`.

## Tests

- [workload-deployment.test.ts](../../web/src/config/cards/__tests__/workload-deployment.test.ts) checks the config shape with `registerCardConfigTest`.
- [deployment-workload-cards.test.ts](../../web/src/config/cards/__tests__/deployment-workload-cards.test.ts#L355-L406) checks the type, project, hook and component names and includes the card in `ALL_WORKLOAD_CARDS`.
- [WorkloadDeployment.utils.test.ts](../../web/src/components/cards/__tests__/WorkloadDeployment.utils.test.ts) covers protected namespaces, workload types and demo data.
- [useConsoleCRs.test.ts](../../web/src/hooks/__tests__/useConsoleCRs.test.ts#L374) covers the separate custom resource hook.
