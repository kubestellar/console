# HPAStatus

## Purpose

Use **HPA Status** to inspect HorizontalPodAutoscalers across clusters: current, minimum and maximum replica counts, plus the target workload. The Deployments dashboard places it fifth, after ReplicaSet Status and before Workload Deployment. Like its sibling status cards, it has no bespoke component; the card renders from its declarative config through the shared [UnifiedCard](../../web/src/lib/unified/card/UnifiedCard.tsx) adapter.

The [core registry](../../web/src/components/cards/cardRegistry.core.ts) creates the `hpa_status` entry with `makeUnifiedEntry` (lines 184-185), and [unifiedEntryConfigs.ts](../../web/src/components/cards/unifiedEntryConfigs.ts) maps it to `hpaStatusConfig` (line 38). The checked-in [registry manifest](../../web/src/components/cards/card-registry-manifest.json) lists it at zero-based `cardTypes` index 136 of 361.

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Deployments](../../web/src/config/dashboards/deployments.ts) (fifth card) | `hpa-status-1` | 6 × 3 |

The Workloads dashboard's available-card list also includes HPA Status ([workloads.ts](../../web/src/config/dashboards/workloads.ts), line 107).

## Data Sources

- **Primary hook**: [`useCachedHPAs(cluster?, namespace?)`](../../web/src/hooks/useCachedK8sResources.ts) (line 130) - factory-generated for `HPA` with cache key `hpas:<cluster|all>:<namespace|all>`, endpoint `hpas`, response key `hpas`, and demo function `getDemoHPAs`. The config declares no `dataSource.params`, so the hook receives no cluster or namespace and loads fleet-wide results. Cluster-scoped requests use `getClusterFetcher()`; unscoped requests fan out across clusters and progressively render results.
- **Hook registration**: [`hookTables.ts`](../../web/src/lib/unified/registerHooks/hookTables.ts) registers `useCachedHPAs` in `RESOURCE_HOOKS` (line 81) with `cluster+namespace` arity. Its `extra` propagates `isDemoFallback` as `isDemoData`, so the wrapper can reflect whether the hook returned fallback data.
- **Type and API shape**: [`HPA`](../../web/src/hooks/mcp/types.workloads.ts) (line 88) has a `reference` field. The Go [HPA type](../../pkg/k8s/client_workloads.go) serializes that field as JSON `reference`; `GetHPAs` builds it from the scale target kind and name, and the [handler](../../pkg/api/handlers/mcp/workloads.go) returns records under `hpas`. The Go demo fallback also uses `reference`. No HPA-specific Netlify function or frontend field conversion was found.
- **Frontend demo data**: [`getDemoHPAs`](../../web/src/hooks/useCachedData/demoData.ts) (line 413) returns two production records on `eks-prod-us-east-1`: `web-frontend` targets `Deployment/web-frontend` (2 min, 10 max, 4 current; target CPU 70%, current CPU 55%, age 30d), and `api-gateway` targets `Deployment/api-gateway` (3 min, 20 max, 8 current; target CPU 60%, current CPU 78%, age 14d). Both expose `reference`, not `targetRef`.

## Props / Configuration

`UnifiedCard` takes the config object, with optional `instanceConfig` overrides for a placement. The [HPA config](../../web/src/config/cards/hpa-status.ts) sets type `hpa_status`, category `workloads`, title `Autoscalers`, icon `TrendingUp`, and default size 6 × 3.

| Setting | Default | Behavior |
| :--- | :--- | :--- |
| Search | (empty) | Text input (`Search HPAs...`) matching `name`, `namespace`, `cluster`, and `targetRef` by case-insensitive substring. The `targetRef` field mismatch is described below. |
| Cluster filter | all | Exact match on `cluster`. Config provides no options or options source, so the selector offers `All` unless an instance config adds options. |
| Sort | (none) | Config sets no `sortable`; rows remain in data order. |
| Page size | 10 | Pagination footer appears only when multiple pages exist. Filtering does not reset the page; the list clamps stale pages when results shrink. |
| Row click | none | No `itemClick` or `drillDown` is configured, so rows are not clickable. |

Filter state stays in component state. The config declares storage keys, but search and cluster selections do not persist across remounts.

## UI States

- **Loading** - shared list skeleton with a search-bar placeholder and 5 row placeholders (`rows: 5`, `showSearch: true`).
- **Error** - shared error view with “Error loading data”, the hook error message, and Retry. Existing rows remain visible during background refresh.
- **Empty** - configured `info` state shows “No Autoscalers” and “No HPAs found in the selected clusters”. These strings are inline config text, not i18n keys. The same state appears when the filtered list has no matches.
- **Loaded** - seven columns: Cluster badge, Namespace badge, Name (primary, truncated), Target, Current, Min, and Max. Numeric replica columns are right-aligned. Undefined text cells render as a muted dash; the Target column currently receives an undefined value because of the `reference` / `targetRef` mismatch.

## Logic & Patterns

1. **Config-driven list.** `content.type: 'list'` dispatches to `ListVisualization`; `useCardFiltering` applies configured search and cluster filters, and built-in cell renderers handle badges, truncation, text, and numbers. There is no bespoke component for this card.
2. **Target field mismatch.** The frontend [`HPA` type](../../web/src/hooks/mcp/types.workloads.ts) and both frontend demo records use `reference`; the Go JSON type and response records also use `reference`. The HPA hook adds cluster metadata but does not rename `reference` to `targetRef`, and no HPA-specific Netlify response adapter was found. Configured Target column and search both read `targetRef` directly, so Target renders a muted dash and target-workload text cannot match search. Search by name, namespace, or cluster remains available.
3. **Demo pin history (#6654).** The config now sets `isDemoData: false`; its inline history comment records that `true` pinned demo rendering even when live HPA data existed. Registered hook state supplies the actual `isDemoData` value through `isDemoFallback`.
4. **Live marker uses registry membership.** Config sets `isLive: true`, but the dashboard header's live indicator is based on `LIVE_DATA_CARDS` membership. `hpa_status` is absent from that set, and this config flag has no consumer on the header rendering path.

## Notes

- **Title divergence**: config title is `Autoscalers`; English i18n title and Add Card catalog label are `HPA Status` ([cards.json](../../web/src/locales/en/cards.json), title line 265; [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts), line 115). The Deployments placement has no per-card title, so `getDefaultCards` leaves it unset and `SortableDashboardCard` falls back to `formatCardTitle('hpa_status')`, which currently yields `Hpa Status` because `hpa` is not in its acronym list. That header fallback is `formatCardTitle`, not an i18n lookup; the translated `HPA Status` title is resolved separately by the Add Card browse panel (`tCard` with key `cards:titles.${card.type}`; [AddCardBrowsePanel.tsx](../../web/src/components/dashboard/AddCardBrowsePanel.tsx), line 201). The config's `title` is not used for the header.
- **Tests**: [`hpa-status.test.ts`](../../web/src/config/cards/__tests__/hpa-status.test.ts) registers the config with the shared card-config suite. [`deployment-workload-cards.test.ts`](../../web/src/config/cards/__tests__/deployment-workload-cards.test.ts) includes HPA Status in the K8s status-card checks (line 59) and workload-card list (line 416), covering category, hook, live metadata, and registration invariants.
