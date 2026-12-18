# WarningEvents

## Purpose

Shows fleet-wide Kubernetes warning events that may need attention. The card lists each warning with its reason, object, repeat count, message, namespace, cluster and relative last-seen time, and offers diagnose-only AI actions per row. It is the widest-reach card in the Pods suite: it appears on Pods, Events, Alerts, SIEM, Risk Register, Change Control, Incident Response and Cluster Admin.

Registration: card type `warning_events` maps to the `WarningEvents` component in `web/src/components/cards/cardRegistry.core.ts` (lazy entry via `safeLazy` at line 69, registry map at line 173, `liveDataCards` set member at line 232, chunk preloader at line 281, default width 6 in the width table at line 337). It also appears in `web/src/components/cards/card-registry-manifest.json` (`cardTypes` index 354 of 361).

Dashboard placements:
- Pods (`web/src/config/dashboards/pods.ts`): `warning-events-1`, 6x3, after `top-pods-1`.
- Events (`events.ts`): `events-2`, 6x4 at x=6, y=0.
- Alerts (`alerts.ts`): `warning-events-1`, 6x3.
- SIEM (`siem.ts`): `siem-warning-events`, 4x3.
- Risk Register (`risk-register.ts`): `rr-warning-events`, 4x3.
- Change Control (`change-control.ts`): `cc-warning-events`, 4x3.
- Incident Response (`incident-response.ts`): `ir-warning-events`, 4x3.
- Cluster Admin (`cluster-admin.ts`): `ca-warnings-1`, 4x3 at x=8, y=10.

Files:
- `web/src/components/cards/WarningEvents.tsx`: the card implementation (253 lines, exported function component `WarningEvents({ config })`, not memoized and not wrapped in `DynamicCardErrorBoundary`).
- `web/src/config/cards/warning-events.ts`: declarative card configuration (see Notes on its divergence from the rendered component).

## Data Sources

- **Primary hook**: `useCachedWarningEvents(undefined, undefined, { limit: apiFetchLimit, category: 'realtime' })`, imported from `web/src/hooks/useCachedData` and defined in `web/src/hooks/useCachedGPU.ts` (line 419). The cache key shape is `warningEvents:<cluster|all>:<namespace|all>:<limit>`; the hook's default limit is 50 while the component's `DEFAULT_API_FETCH_LIMIT` is 100.
- **Provider priority** for the `events/warnings` endpoint (backend-only, #9996): with a cluster it calls `fetchBackendAPI('events/warnings', { cluster, namespace, limit })`; without one it fans out via `fetchFromAllClustersViaBackend` and progressively streams partial results with `fetchViaBackendSSE`.
- **Demo data**: `getDemoCachedWarningEvents()` (`web/src/hooks/useCachedData/demoData.ts` line 322) seeds three events - FailedScheduling / BackOff / FailedCreate - across `prod-east` and `vllm-d`.
- **Event type**: `ClusterEvent` (`web/src/hooks/mcp/types.ts` line 123) carries `type`, `reason`, `message`, `object`, `namespace`, optional `cluster`, `count`, optional `firstSeen` and `lastSeen`.
- **Loading state**: `useCardLoadingState` reports loading, refreshing, demo, fallback and failure state to `CardWrapper`.

## Props / Configuration

The component accepts a card-level `config` object (`WarningEventsConfig`):

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config.limit` | `number` | `undefined` | Sets both the API fetch limit and the display/page-size limit. Must be a positive number to take effect. |
| `config.maxItems` | `number` | `undefined` | Legacy alias for `limit`; a positive `limit` wins when both are set. |
| API fetch limit | `number` | `100` (`DEFAULT_API_FETCH_LIMIT`) | Default passed to `useCachedWarningEvents` when no configured limit is set. |
| Display limit | `number` | `5` (`DEFAULT_DISPLAY_LIMIT`) | Default rows shown per page. A `useEffect` enforces this default to prevent a persisted `unlimited` choice from showing every event (#12604). |

## UI States

- **Loading**: list `CardSkeleton` rendered when `showSkeleton` is true; existing cached data stays visible during refresh.
- **Empty (no warning events at all)**: a dedicated clean empty state with a green `CheckCircle2` icon and `warningEvents.noWarnings` / `warningEvents.noWarningsHint`, rendered without filters when there are no warning events.
- **Empty (filtered to zero)**: `warningEvents.noMatchingWarnings` inside the filtered list area.
- **Error**: an inline red error banner when `isFailed`, showing `warningEvents.errorLoading` and `warningEvents.errorFetchAttempts` with the attempt count.
- **Loaded**: each row is a yellow-tinted card with an `AlertTriangle` icon, a `StatusBadge` for `event.reason`, the object name, a repeat-count chip (`warningEvents.repeatCount`, `x N`) when `count > 1`, the message line, namespace plus `ClusterBadge` (showing the last path segment of `cluster`), and a relative timestamp via `formatTimeAgo(event.lastSeen ?? '', { invalidLabel: 'Unknown' })`.

## Logic & Patterns

- **Sorting**: `SORT_OPTIONS` offers time (default, descending over `lastSeen` timestamps), count (`commonComparators.number`) and reason (`commonComparators.string`).
- **Filtering and pagination**: `useCardData<ClusterEvent, SortByOption>` provides search across `reason`, `message`, `object` and `namespace`, a card-local cluster filter using the `cluster` field, storage key `warning-events`, default display limit 5 and pagination footer. The search input uses `CardSearchInput` with placeholder `t('common.searchWarnings')`.
- **Warning-only filtering**: the component passes only warning events into `useCardData` before sorting, filtering and pagination.
- **AI integration**: `CardAIActions` is rendered on every row with `resource: { kind: 'Event', name: event.object, namespace, cluster, status: 'Warning' }`, `issues: [{ name: reason, message }]` and `showRepair: false` - diagnose-only.
- **No drill-down**: rows are not clickable; the component does not use `useDrillDownActions`.

## Notes

- **Declarative config divergence**: `web/src/config/cards/warning-events.ts` declares `dataSource.hook: 'useWarningEvents'` plus its own filters and storage keys, but the rendered component calls `useCachedWarningEvents` directly. This page documents the shipped component and notes the divergence.
- **Translations**: the card title "Warning Events" and description live in `web/src/locales/en/cards.json`; the `warningEvents.*` string family lives in `web/src/locales/en/common.json` (line 2198: `noWarnings`, `noWarningsHint`, `noMatchingWarnings`, plural `count_one` / `count_other`, `errorLoading`, `errorFetchAttempts`, `repeatCount`) and the search placeholder `common.searchWarnings` is at line ~3571. The strings are i18n-aware and fully translated (including plural forms, #9043, and the repeat symbol, #9044) - a good positive example in the suite.
- **Tests to read for behavior**: `web/src/components/cards/__tests__/WarningEvents.test.tsx` has 12 tests: render, loading-state reporting, skeleton, empty, demo/non-demo modes, fetch failure, background refresh, demo fallback, and three limit/pagination-override tests covering configured `limit`, persisted `itemsPerPage` override and legacy `maxItems`.
