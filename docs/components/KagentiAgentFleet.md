# KagentiAgentFleet

## Purpose

Use **Kagenti Agent Fleet** to inspect and manage every deployed Kagenti AI agent in a sortable, searchable, paginated table (name, cluster, framework, ready/total replicas, and status). It is **card 2 of the kagenti suite** on the Kagenti tab of the AI Agents dashboard and the suite's only **table card** — where the suite lead ([KagentiStatus](KagentiStatus.md)) renders three metric tiles, this card renders the full `useCardData` table machinery (five-field search, cluster filter, four-field sort with a bespoke severity-order status comparator, 8-per-page pagination with persisted page size, and a `NoMatchingItems` state distinct from the empty state). It is also the first suite card with a **partial-install story**: in the demo set, seven agents are `Running` and one (`log-analyzer`) is `Pending`, and the default sort (`Failed` → `Pending` → `Running` → `Ready`) surfaces the unhealthy agent first.

Suite-wide facts recorded in [KagentiStatus.md](KagentiStatus.md) apply here unchanged and are cited by reference: demo-until-installed via `demoWhenEmpty`, agent-only data path (no `/api/mcp/*`), third render path (`AIAgents.tsx` → `DashboardPage` → `DashboardComponents`), no declarative config file (`web/src/config/cards/` and [cardTypeKeys.ts](../../web/src/config/cards/cardTypeKeys.ts) have no `kagenti_agent_fleet` entry), membership in both badge sets (`DEMO_DATA_CARDS` and `LIVE_DATA_CARDS`), and the suite-wide i18n gap.

Identity anchors: zero-based `cardTypes` index **156 of 361** in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) (between `kagenti_agent_discovery` at 155 and `kagenti_build_pipeline` at 157); registered in [cardRegistry.aiml.ts](../../web/src/components/cards/cardRegistry.aiml.ts) line 30 (`safeLazy` import from the `./kagenti` bundle), line 108 (`CARD_COMPONENTS`), line 154 (`demoDataCards`), line 179 (`liveDataCards`), line 214 (chunk preloader), and line 264 (`defaultWidths: 8`) — NOT in `cardRegistry.core.ts`; catalog entry in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 237 (AI Agents category, `"Agent Fleet"`, `"Full agent management table with status, framework, and replicas"`, visualization `table`, distinct from the lead's `status` and consumed by the add-a-card `visualizationToType` mapping); titles/descriptions/icons at [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) line 171 (`'Kagenti Agent Fleet'`), [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) line 140, and [cardIcons.ts](../../web/src/components/cards/cardIcons.ts) line 223 (`Users`, purple — distinct from the lead's `Activity`).

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [AI Agents](../../web/src/config/dashboards/ai-agents.ts) (Kagenti tab, second card, line 28) | `kagenti-fleet-1` | 8 × 5 |

## Data Sources

- **Primary hook**: `useKagentiAgents({ cluster: config?.cluster })` ([kagenti.ts](../../web/src/hooks/mcp/kagenti.ts) line 221, re-exported through [useMCP.ts](../../web/src/hooks/useMCP.ts) via `export * from './mcp'`), wrapping `useCache` with `demoData: getDemoAgents()`, `demoWhenEmpty: true`, and `enabled: !isAgentUnavailable()` via `agentFetchAllClusters` (line 175) against the local agent's Go route `/kagenti/agents` ([server_routes.go](../../pkg/agent/server_routes.go) line 221) — see [KagentiStatus.md](KagentiStatus.md) for the full agent-only data path and `cacheFallback.ts` demo-until-installed mechanism.
- **Shared-cache relationship (one fetch, two views)**: `getDemoAgents()` (kagenti.ts lines 70–80: 8 agents across `prod-east`/`prod-west`/`staging`, namespaces `kagenti-system`/`kagenti-ops`, frameworks `langgraph`/`crewai`/`ag2`, protocols `a2a`/`mcp`, `replicas`/`readyReplicas` pairs) is the exact same 8-agent set that [KagentiStatus](KagentiStatus.md)'s tiles summarize. Both cards share one cache key (`kagenti-agents:...`) and one fetch: the lead counts them, this card lists them.
- **Support hooks**:
  - `useCardData(agents, {...})` ([cardSort.ts](../../web/src/lib/cards/cardSort.ts) line 132, re-exported through [cardHooks.ts](../../web/src/lib/cards/cardHooks.ts)): unified filtering, sorting, cluster filter, and pagination.
  - `useCardLoadingState({ isLoading: isLoading && !hasAnyData, isRefreshing, hasAnyData, isFailed: consecutiveFailures >= 3, consecutiveFailures, isDemoData: isDemoFallback })` ([KagentiAgentFleet.tsx](../../web/src/components/cards/kagenti/KagentiAgentFleet.tsx) lines 48–55): same 3-failure threshold the lead card applies across three hooks, applied here to the single agents hook.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `{ cluster?: string }` | `undefined` | Optional cluster scope (interface at [KagentiAgentFleet.tsx](../../web/src/components/cards/kagenti/KagentiAgentFleet.tsx) line 9), forwarded directly to `useKagentiAgents`. |

There is no declarative config file, no `UNIFIED_ENTRY_CONFIGS` entry, and no card-level settings modal; interactive scoping happens through the inline `CardControlsRow` and `CardSearchInput`.

## UI States

- **Loading (layer 1)**: 4 stacked `Skeleton` rows (`h-12 rounded-lg`) when `showSkeleton` is true ([KagentiAgentFleet.tsx](../../web/src/components/cards/kagenti/KagentiAgentFleet.tsx) lines 90–96).
- **No data at all (layer 2)**: centered `Bot` icon with `"No Agents Deployed"` and `"Deploy kagenti agents to see them here"` when `showEmptyState` is true (lines 98–106).
- **Filtered empty (layer 3)**: `NoMatchingItems` ([NoMatchingItems.tsx](../../web/src/lib/cards/NoMatchingItems.tsx) line 4) rendered inside the list container when `paginatedItems.length === 0 && agents.length > 0` (line 138), keeping the controls row mounted so users can clear filters.
- **Error**: no inline error toast or banner — after `consecutiveFailures >= 3`, `useCardLoadingState`'s `isFailed` transitions the card to the empty state.

## Logic & Patterns

- **Table-card configuration (`useCardData`, lines 57–88)**:
  - `filter`: `searchFields: ['name', 'namespace', 'framework', 'cluster', 'status']`, `clusterField: 'cluster'`.
  - `sort`: `defaultField: 'status'`, `defaultDirection: 'asc'`. `status` uses a bespoke severity-order comparator (`{ Failed: 0, Pending: 1, Running: 2, Ready: 3 }`, unknown statuses sort last at `99`); `name`, `framework`, and `cluster` use `commonComparators.string` ([cardSort.ts](../../web/src/lib/cards/cardSort.ts) line 250).
  - `defaultLimit: 8` (matches the 8-agent demo set so all demo rows fit on page 1 at default settings).
  - `useCardData` persists each card's chosen page size (#6070) and resets to page 1 on filter changes but not on background data updates (#5664).
- **Controls row and footer**: `CardControlsRow` and `CardSearchInput` (re-exported via [CardComponents.tsx](../../web/src/lib/cards/CardComponents.tsx) line 12) render the cluster indicator and multi-select filter (`minClusters: 1`), page-size selector, sort dropdown (`Name`, `Status`, `Framework`, `Cluster`) with direction toggle, and search input (`"Search agents..."`). `CardPaginationFooter` receives `currentPage`, `totalPages`, `totalItems`, and `itemsPerPage` — when `'unlimited'` is selected, `typeof itemsPerPage === 'number' ? itemsPerPage : totalItems` passes `totalItems` (lines 166–173).
- **Row rendering and composite key** (lines 139–161): each row renders a purple `Bot` icon (`text-purple-400`), agent name, `cluster / framework` sub-line with a `Server` icon (framework shown only when truthy), `readyReplicas/replicas` (rendered as `'N/A'` when either is nullish), `StatusBadge`, and a `ChevronRight` that brightens on hover. Rows are keyed by `${agent.cluster}-${agent.namespace}-${agent.name}` because agent names are unique per namespace per cluster rather than globally.
- **Third status-indicator shape — local `StatusBadge`** (lines 13–28): renders `Running`/`Ready` green, `Pending` yellow, `Failed` red, and falls back to semantic theme tokens (`bg-muted text-muted-foreground border-border`, citing issue #9071) for unknown statuses so light/dark themes remain legible. This is a third distinct status-indicator shape in the suite alongside [KagentiStatus](KagentiStatus.md)'s exported `StatusDot` and `KagentiLifecycleManager.tsx`'s private color-taking `StatusDot`.

## Notes

- **Missing install-map entry**: [cardInstallMap.ts](../../web/src/lib/cards/cardInstallMap.ts) has no `kagenti_agent_fleet` entry (only `kagenti_status` at line 92), so the add-a-card/install-map path does not recognize this card.
- **Missing `getDefaultCardSize` entry**: registry `defaultWidths` is `8` (aiml line 264) and the dashboard placement pins `8 × 5`, agreeing on size, but [dashboardUtils.ts](../../web/src/components/dashboard/dashboardUtils.ts)'s `getDefaultCardSize` (line 47) has no kagenti entries at all, so the generic add-a-card path falls back to `{ w: 4, h: 3 }`.
- **Title divergence**: the registry title is `'Kagenti Agent Fleet'` ([cardTitles.ts](../../web/src/components/cards/cardTitles.ts) line 171), whereas the dashboard placement pins `'Agent Fleet'` ([ai-agents.ts](../../web/src/config/dashboards/ai-agents.ts) line 28), matching the catalog entry.
- **i18n and hardcoded English literals**: the shared `kagenti` block in [en/cards.json](../../web/src/locales/en/cards.json) (line 1507) has **47 keys**, while [zh/cards.json](../../web/src/locales/zh/cards.json) (line 1210) has **25 of 47 keys, all byte-identical English** (22 missing, zero translated), recorded per #26314. On this card specifically, the component renders **no translated strings at all** — every visible label (`"No Agents Deployed"`, `"Deploy kagenti agents to see them here"`, `"Search agents..."`, `"N/A"`, and the sort labels `Name`/`Status`/`Framework`/`Cluster`) is a hardcoded English literal.
- **Tests to cite**: [__tests__/KagentiAgentFleet.test.tsx](../../web/src/components/cards/kagenti/__tests__/KagentiAgentFleet.test.tsx) (92 lines) contains a **single `it` block** (`"renders without crashing"`, line 88) with all dependencies mocked out at module level — including `useCardData`'s entire return shape. By contrast with [KagentiStatusCard.test.tsx](../../web/src/components/cards/__tests__/KagentiStatusCard.test.tsx) (287 lines, 19 tests), the table machinery (search, sort, severity-order comparator, pagination, composite key) has no behavioral unit test coverage. Hook coverage is shared via [kagenti.test.ts](../../web/src/hooks/mcp/__tests__/kagenti.test.ts) (35 tests across 5 describes, including `useKagentiAgents`), and [ai-agents-deep.spec.ts](../../web/e2e/ai-agents-deep.spec.ts) only verifies Kagenti tab visibility with no card-content assertions.
- **Do not fix these divergences while documenting them** — the missing install-map entry, missing `getDefaultCardSize` entry, title divergence, i18n gap, hardcoded literals, and shallow test coverage are recorded here as findings; fixing them is separate work.
