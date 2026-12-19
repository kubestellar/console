# UpgradeStatus

## Purpose
Lists connected clusters with their current Kubernetes version, a computed recommended target version, and a per-cluster **Start Upgrade** button that launches an AI-driven upgrade mission via a prompt-confirmation dialog. It is the only card in the console that launches a stateful mission (`ConfirmMissionPromptDialog`) and implements a version-derivation algorithm with a three-tier cache that survives page refreshes.

Registration: card type `upgrade_status` maps to `UpgradeStatus` component in `web/src/components/cards/cardRegistry.core.ts` (lazy entry at line 68, registry map at line 172, chunk preloader at line 280, default width 4 at line 336). Not in the `liveDataCards` or `demoDataCards` sets. Present in the checked-in manifest `web/src/components/cards/card-registry-manifest.json`.

Dashboard placements:
- Nodes (`web/src/config/dashboards/nodes.ts`): `upgrade-status-1`, 6×3, second card in the row.
- Cluster Admin (`web/src/config/dashboards/cluster-admin.ts`): `ca-upgrade-1`, 6×3 at x:6, y:13.

Files:
- `UpgradeStatus.tsx`: component composition, mission dialog, data assembly, and list rendering.
- `UpgradeStatus.row.tsx`: presentational row with keyboard-navigable drill-down, status icon, current/target versions, Start Upgrade button, and AI actions.
- `upgradeHelpers.ts`: pure functions for `deriveLatestMinor`, `getRecommendedUpgrade`, sort comparators, status icons, demo versions, and mission prompt builder.

## Data Sources

Four hooks provide data to the card:

1. **`useClusters()`** (`web/src/hooks/useMCP`) — cluster list with `nodeCount`, `reachable`, `healthy`. The card derives reachability: a cluster is unreachable when `reachable === false` or when it has no nodes and `healthy === false`.
2. **`useLocalAgent()`** (`web/src/hooks/useLocalAgent`) — whether the local agent is connected; gates real version fetching.
3. **`useDemoMode()`** (`web/src/hooks/useDemoMode`) — explicit demo mode flag.
4. **`useDrillDownWebSocket(defaultCluster)`** (`web/src/hooks/useDrillDownWebSocket`) — provides `openTrackedWs` and `parseWsMessage` that feed **`useUpgradeStateMachine`** (`web/src/hooks/useUpgradeStateMachine.ts`, 192 lines). The state machine requests each cluster's Kubernetes version over a managed WebSocket, tracks fetched/failed clusters, clears its cache on agent reconnect, and populates demo versions in demo mode.

### The Three-Tier Version Cache (`web/src/hooks/useUpgradeWebSocket.ts`)

- Module-level `versionCache` persisted to `localStorage` key `kc-cluster-versions` (debounced 500 ms).
- `getCachedVersion(name)` — returns version if fresher than `VERSION_CACHE_TTL` = 5 minutes.
- `getStaleCachedVersion(name)` — returns version regardless of TTL (stale-while-revalidate on page refresh).
- Resolution order in `UpgradeStatus.tsx:173-178`:
  1. State-machine value (`clusterVersions[cluster.name]`)
  2. Fresh cache (`getCachedVersion`)
  3. Stale cache (`getStaleCachedVersion`)
  4. Placeholder: `'-'` for unreachable, `'loading...'` while still loading and agent connected, `'-'` otherwise.

### Version Derivation (`web/src/components/cards/upgradeHelpers.ts`)

- `deriveLatestMinor(versions)`: parses `v?X.Y.Z` from observed versions, returns highest observed minor + 1. Falls back to `FALLBACK_LATEST_MINOR = 33` when nothing parses.
- `getRecommendedUpgrade(current, latestMinor)`: returns `null` when up to date; `v1.<minor+1>.0` when more than 2 minors behind; `v1.<minor>.<patch+1>` when behind on minor and patch < 10.
- Cluster status derives from this: `available` / `current` / `unreachable` / `loading`.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `object` | `undefined` | Optional scoping (named `_config` in the component; ignored). |

Registration defaults in `cardRegistry.core.ts`: default width 4, chunk preloader registered.

Card-local defaults (from `useCardData` in `UpgradeStatus.tsx`):

| Setting | Default |
| :--- | :--- |
| Search | Empty string (searches `name` and `currentVersion`) |
| Cluster filter | Empty array (all clusters) |
| Sort field | `'status'` (ascending) |
| Sort direction | `'asc'` |
| Items per page | 5 (storage key `upgrade-status`) |

### Sort Options (`SORT_OPTIONS`)

| Value | Label |
| :--- | :--- |
| `status` | Status |
| `version` | Version |
| `cluster` | Cluster |

Status comparator orders: `available` (0) → `loading` (1) → `unreachable` (2) → `current` (3) via `STATUS_ORDER`. Version compares number by number (`v1.9` before `v1.30`), and cluster uses a string comparator.

## UI States

- **Loading**: centered spinner (`<div className="spinner w-8 h-8" />`) when `isLoadingHook && allClusters.length === 0` (only on initial mount before any cluster data arrives).
- **Empty/Error**: `CardEmptyState` with `AlertTriangle` icon (red), message `t('common.fetchFailed', 'Failed to fetch upgrade status')`, and a ghost Retry button that calls `refetch()`. Triggered by `showEmptyState` from `useCardLoadingState` when no data and not loading.
- **No match**: "No clusters match the current filter" when the search or cluster filter hides every cluster.
- **Populated**: list of cluster rows via `UpgradeClusterRow`. A yellow `StatusBadge` in the header shows "`N` upgrades available" when any cluster has `status === 'available'`.
- **Demo and refresh**: `useCardLoadingState` reports demo state when `isDemoMode && !isLoadingHook`. Refresh indicator handled by the card wrapper framework.
- **Mission confirmation dialog**: `ConfirmMissionPromptDialog` appears when `pendingUpgrade` is set. Shows editable upgrade prompt with cluster name, current/target versions. Cancel dismisses; Confirm launches `useMissions().startMission({ type: 'upgrade', ... })` with a synchronous double-click guard (`startingMissionRef`).

### Row Rendering (`UpgradeStatus.row.tsx`)

Each row shows:
- Cluster name + `getStatusIcon(status)` status icon (green `CheckCircle` for current, yellow `ArrowUp` for available, yellow `WifiOff` for unreachable, spinning `Loader2` for loading).
- Current version (font-mono) with `ArrowUp` + green target version when `status === 'available'`.
- Keyboard-navigable drill-down (`role="button"`, `tabIndex={0}`, Enter/Space) to the cluster's upgrade tab via `drillToCluster(name, { tab: 'upgrade', version, targetVersion })`.
- **Start Upgrade** button (`Rocket` icon, accent variant, full-width) only when `status === 'available'`, calls `handleStartUpgrade` which stages a `PendingUpgrade` with `buildUpgradePrompt`.
- `CardAIActions` for `unreachable` (issue: "Cluster unreachable") and `available` (issue: "Upgrade available") statuses.

## Logic & Patterns

- **Global filters first**: `useGlobalFilters` applies custom filter (name/context) and selected clusters before card-local filtering/sorting.
- **Card-local filtering & pagination**: `useCardData` with `storageKey: 'upgrade-status'`, search across `name` and `currentVersion`, cluster filter via `name` field, default limit 5.
- **Version derivation**: `deriveLatestMinor` runs on every render over `clusterVersions` (state machine + cache). `getRecommendedUpgrade` determines `targetVersion` and `hasUpgrade` boolean.
- **Mission flow** (distinguishing feature): clicking Start Upgrade → `handleStartUpgrade` stages `PendingUpgrade` with `buildUpgradePrompt` (step-by-step with backup/rollback/confirmation) → `ConfirmMissionPromptDialog` shows editable prompt → `confirmStartUpgrade` calls `useMissions().startMission({ type: 'upgrade', ... })` with synchronous double-click guard (`startingMissionRef`).
- **Cache refresh**: state machine clears `fetchedClustersRef` and calls `clearCachedVersions` on `VERSION_CACHE_TTL` (5 min) so upgraded clusters reflect new versions without navigation. Retries failed clusters every 15 seconds.
- **Demo mode**: `useUpgradeStateMachine` populates `getDemoVersionForCluster` versions for all clusters when `isDemoMode`, marks `fetchCompleted: true`.

## Notes (Optional)

- **Declarative config divergence**: `web/src/config/cards/upgrade-status.ts` declares a list card with columns cluster/current/available/status fed by `{ type: 'hook', hook: 'useUpgradeStatus' }`, but **no `useUpgradeStatus` hook exists** (hook registry `web/src/lib/unified/registerHooks/hookTables.ts` has no such entry). The rendered component ignores the config entirely (`config` prop named `_config`), reading `useClusters` + the upgrade state machine instead. The config's `emptyState` ("All Current") also differs from the rendered error empty state ("Failed to fetch upgrade status"). Document what ships.
- **Hardcoded English strings**: the search placeholder is i18n (`common.searchClusters`), but the empty/error state strings ("Failed to fetch upgrade status", "Retry"), sort labels ("Status", "Version", "Cluster"), status badge text ("N upgrades available"), and dialog strings are hardcoded English. The Node Status and Resource Capacity pages set the precedent for calling these out.
- **i18n**: title "Cluster Upgrade Status" at `web/src/locales/en/cards.json` line 344, description "Kubernetes version upgrade status and available upgrades." at line 529.
- **Tests to read for behavior**:
  - `web/src/components/cards/__tests__/UpgradeStatus.test.tsx` (5 tests: render, `useCardLoadingState` integration, demo mode, non-demo mode, cluster data available).
  - `web/src/components/cards/__tests__/upgradeHelpers.test.ts` (38 tests: sort comparators, `deriveLatestMinor`, `getRecommendedUpgrade` edge cases, `getStatusIcon`, `getDemoVersionForCluster`, `buildUpgradePrompt`).
  - `web/src/config/cards/__tests__/upgrade-status.test.ts` (declarative config suite).
- **No e2e spec**: no `web/e2e/UpgradeStatus.spec.ts` exists.
- **This is the fifth and final seed of the Nodes-suite docs funnel** (the Nodes dashboard's five cards: `node_status`, `resource_usage`, `resource_capacity`, `top_pods`, `upgrade_status`).