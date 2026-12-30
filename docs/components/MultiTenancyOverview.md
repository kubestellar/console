# MultiTenancyOverview

## Purpose

Use **Multi-Tenancy Overview** to read the multi-tenancy architecture's isolation posture at a glance: a 2×2 grid of technology badges (OVN-K8s, KubeFlex, K3s, KubeVirt), three isolation-level rows (Control-plane, Data-plane, Network), an `X/3` isolation score, and the tenant count. It is the aggregation surface of the multi-tenancy suite: everything it renders is derived from the four sibling technology hooks, and the card itself **fetches nothing** - which makes it the cleanest first slice of the suite to read (the sibling Tenant Architecture card, `tenant_topology`, builds on the same hooks and adds its own network-stats fetch).

One-line product description lives in [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) (`multi_tenancy_overview` row, "Aggregated view of tenant isolation across OVN, KubeFlex, K3s, and KubeVirt.").

Identity anchors: zero-based `cardTypes` index **214 of 364** in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) (between `model_endpoint_health` at 213 and `namespace_events` at 215); registered in [cardRegistry.multiTenancy.ts](../../web/src/components/cards/cardRegistry.multiTenancy.ts) line 32 (`multi_tenancy_overview: MultiTenancyOverview`), lazy-imported from the shared `./multi-tenancy` bundle (line 5's `_multiTenancyBundle`), chunk preloader line 57, `defaultWidths: 6` (line 67), member of `liveDataCards` (line 48) and NOT of `demoDataCards`; catalog entry in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 412 (Multi-Tenancy category, "Aggregated tenant isolation status", visualization `status`); title `'Multi-Tenancy Overview'` in [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) line 386.

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [Multi-Tenancy](../../web/src/config/dashboards/multi-tenancy.ts) (`mt-2`, line 81, route `/multi-tenancy`, 60s auto-refresh per `AUTO_REFRESH_INTERVAL_MS`) | `mt-2` | 6 × 3 |

## Data Sources

The card makes **no fetch of its own**. All data comes from [useMultiTenancyOverview()](../../web/src/components/cards/multi-tenancy/multi-tenancy-overview/useMultiTenancyOverview.ts), a pure aggregation over the four sibling technology hooks:

- **`useOvnStatus`** ([ovn-status/useOvnStatus.ts](../../web/src/components/cards/multi-tenancy/ovn-status/useOvnStatus.ts)) - OVN-Kubernetes pod detection (labels matching `ovnkube-node`/`ovnkube-master`/`ovnkube-controller`), UDN extraction from pod annotations.
- **`useKubeFlexStatus`** ([kubeflex-status/useKubeflexStatus.ts](../../web/src/components/cards/multi-tenancy/kubeflex-status/useKubeflexStatus.ts)) - KubeFlex control-plane detection and the suite's tenant count.
- **`useK3sStatus`** ([k3s-status/useK3sStatus.ts](../../web/src/components/cards/multi-tenancy/k3s-status/useK3sStatus.ts)) - K3s server/agent pod detection.
- **`useKubevirtStatus`** ([kubevirt-status/useKubevirtStatus.ts](../../web/src/components/cards/multi-tenancy/kubevirt-status/useKubevirtStatus.ts)) - KubeVirt operator and VM detection.

Each sibling hook is a `useCache` wrapper that calls `agentFetch` against the local agent (`LOCAL_AGENT_HTTP_URL` + the suite's pod-listing endpoint) through the unified cache layer with the suite-shared **`operators` refresh category (300s)** (`OPERATOR_REFRESH_CATEGORY` in [shared.ts](../../web/src/components/cards/multi-tenancy/shared.ts)) - infrastructure components that change infrequently. One cached fetch per technology feeds both this card and the sibling per-technology status cards.

**Aggregation rules** (all in `useMultiTenancyOverview`):

- `isLoading` = ANY of the four hooks loading.
- `isRefreshing` = ANY hook refreshing (background re-fetch after initial load).
- `consecutiveFailures` = **max** across the four hooks.
- `isDemoData` = ALL FOUR hooks in demo fallback (the suite's conservative rule - three live hooks and one demo still render as live).
- `isFailed` = ANY hook errored.

**The derived model**: `components` (four `ComponentStatus` entries with detected/health/icon), `isolationLevels` (Control-plane: ready iff KubeFlex AND K3s both detected and healthy, provider "KubeFlex + K3s"; Data-plane: KubeVirt; Network: OVN-Kubernetes), `overallScore` = count of `ready` levels of `TOTAL_ISOLATION_LEVELS = 3`, and `tenantCount` from the KubeFlex hook. The isolation-level derivation is `useMemo`-guarded on the eight detected/health inputs.

**Demo mode**: when `liveData.isDemoData` is true the component swaps the whole derived object for `DEMO_MULTI_TENANCY_OVERVIEW` ([demoData.ts](../../web/src/components/cards/multi-tenancy/multi-tenancy-overview/demoData.ts): all four components detected and healthy, 3/3 score, 3 tenants) and passes `isDemoData` to `useCardLoadingState` so the shared demo badge renders.

## Props / Configuration

The component takes no props. There is no declarative config (`web/src/config/cards/` has no multi-tenancy entry, no `UNIFIED_ENTRY_CONFIGS` key), no search, no sort, and no pagination - the card renders exactly the four badges and three rows. Clicking any badge, row, or the score header opens the detail modal.

## UI States

- **Skeleton**: centered `animate-pulse` text with the `multiTenancy.loadingOverview` key ("Loading multi-tenancy overview...", via `t('cards:multiTenancy.loadingOverview', '...')`) - shown while `isLoading && !hasData`.
- **Error**: AlertTriangle icon, `multiTenancy.errorLoading` ("Failed to load data") and `multiTenancy.connectClusters` ("Connect to clusters to detect components") when `showEmptyState` and `isFailed`.
- **Empty**: `multiTenancy.noData` ("No multi-tenancy data") plus the same connect-clusters line and a Retry button (`common.retry`, the one key that does exist in the locale file).
- **Body**: the isolation-score header (`multiTenancy.isolationScore`, "X/3" in `text-lg font-bold`, tenant count with a Users icon), the 2×2 component badge grid (`COMPONENT_GRID_COLS = 2`; icon map network/layers/box/monitor; health colors green/orange/red/zinc, each badge a keyboard-focusable `role="button"`), the isolation-level rows with per-status icons (ready CheckCircle green, degraded AlertTriangle orange, missing XCircle zinc, colors from the suite's `ISOLATION_STATUS_COLORS`), and the detail modal.
- **Detail modal**: [MultiTenancyDetailModal](../../web/src/components/cards/multi-tenancy/multi-tenancy-overview/MultiTenancyDetailModal.tsx), the `BaseModal` compound pattern (`useModalState` from [lib/modals](../../web/src/lib/modals)) - score/tenant/detected summary tiles, per-component health cards, per-level readiness cards, demo ring when `isDemoData`. Opened from any badge, row, or the header.

## Logic & Patterns

- **Pure aggregation, one derivation point**: the hook is the only place the suite's cross-technology readiness is computed; the per-technology cards never re-derive it. Reading this hook plus the four siblings is the whole data story.
- **Loading-state inputs**: `useCardLoadingState({ isLoading: data.isLoading && !hasData, isRefreshing: data.isRefreshing, hasAnyData: hasData, isDemoData: data.isDemoData, isFailed, consecutiveFailures })` where `hasData` is `(data.components || []).length > 0` - the array-safety guard pattern the suite uses on every list.
- **i18n keys are inline defaults only**: the `multiTenancy` block is absent from [en/cards.json](../../web/src/locales/en/cards.json) (verified: 0 keys, so every label renders from the `t(key, 'default')` fallback). Recorded as a finding below; not fixed by this page.
- **Accessibility**: badges and rows are `role="button"` with `tabIndex={0}`, `aria-label`s naming the component and its state, and Enter/Space key handlers - the suite-wide pattern.

## Tests

- [MultiTenancyOverview.test.tsx](../../web/src/components/cards/multi-tenancy/multi-tenancy-overview/__tests__/MultiTenancyOverview.test.tsx) (230 lines, 15 `it` blocks): render, skeleton, empty, error, isolation-score header, `3/3` score, tenant count, component badges, isolation rows and providers, the section header, `useCardLoadingState` passthroughs (isLoading, isFailed), demo-data swap, and the detail-modal placeholder (mocked).
- [MultiTenancyDetailModal.test.tsx](../../web/src/components/cards/multi-tenancy/multi-tenancy-overview/__tests__/MultiTenancyDetailModal.test.tsx) (47 lines, a single renders-without-crashing block).

## Notes

- **i18n gap (finding, do not fix here)**: the `multiTenancy` block is missing from every locale file (`en` verified 0 keys; `zh` likewise), so all user-visible strings render from the inline `t(key, 'default')` fallbacks in English regardless of the selected language. Filling the locale block is separate work.
- **Modal test is shallow (finding, do not fix here)**: `MultiTenancyDetailModal.test.tsx` asserts only that the modal renders with `isOpen: false` - none of its summary tiles, health cards, or the demo ring are asserted. The overview test also mocks the modal away entirely, so the open path has no coverage beyond the placeholder check.
