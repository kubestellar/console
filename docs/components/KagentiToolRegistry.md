# KagentiToolRegistry

## Purpose

Use **Kagenti Tool Registry** to inspect every MCP tool registered through the Kagenti gateway in a searchable, sortable, paginated list (name, cluster, tool prefix, target gateway, and a credential indicator). It is **card 4 of the kagenti suite** on the Kagenti tab of the AI Agents dashboard — a 157-line table card (`web/src/components/cards/kagenti/KagentiToolRegistry.tsx`) whose focus is the gateway's MCPServer registry rather than agent lifecycle or build status.

Suite-wide facts recorded in [KagentiStatus.md](KagentiStatus.md) apply here unchanged and are cited by reference: demo-until-installed via `demoWhenEmpty`, agent-only data path (no `/api/mcp/*`), third render path (`AIAgents.tsx` → `DashboardPage` → `DashboardComponents`), no per-card declarative config entry (no `cardConfigRegistry`/`UNIFIED_ENTRY_CONFIGS` entry, and [cardTypeKeys.ts](../../web/src/config/cards/cardTypeKeys.ts) has no `kagenti_tool_registry` entry; the shared [cardProjectTags.ts](../../web/src/config/cards/cardProjectTags.ts) line 29 map does name the card), membership in both badge sets (`demoDataCards` and `liveDataCards`), and the suite-wide i18n gap. Sibling card [KagentiBuildPipeline.md](KagentiBuildPipeline.md) covers card 3.

Identity anchors: zero-based `cardTypes` index **162 of 361** in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) (between `kagenti_status` at 161 and `kagenti_topology` at 163); registered in [cardRegistry.aiml.ts](../../web/src/components/cards/cardRegistry.aiml.ts) line 35 (`safeLazy` import from the `./kagenti` bundle), line 114 (`CARD_COMPONENTS`), line 160 (`demoDataCards`), line 184 (`liveDataCards`), line 220 (chunk preloader), and line 270 (`defaultWidths: 4`) — NOT in `cardRegistry.core.ts`; catalog entry in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 239 (AI Agents category, `"MCP Tool Registry"`, `"Centralized view of MCP tools registered through kagenti gateway"`, visualization `table`); titles/descriptions/icons at [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) line 174 (`'Kagenti Tool Registry'`), [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) line 143 (`"Registry of tools available to Kagenti agents."`), and [cardIcons.ts](../../web/src/components/cards/cardIcons.ts) line 225 (`Wrench`, `text-cyan-400`). Listed in [INVENTORY.md](../../INVENTORY.md) line 144.

| Dashboard | Card ID | Width × height |
| :--- | :--- | :--- |
| [AI Agents](../../web/src/config/dashboards/ai-agents.ts) (Kagenti tab, line 30) | `kagenti-tools-1` | 4 × 4 |

## Data Sources

- **Primary hook**: `useKagentiTools({ cluster: config?.cluster })` ([kagenti.ts](../../web/src/hooks/mcp/kagenti.ts) line 272, re-exported through [useMCP.ts](../../web/src/hooks/useMCP.ts) via `export * from './mcp'`), wrapping `useCache` with `demoData: getDemoTools()`, `demoWhenEmpty: true`, and `enabled: !isAgentUnavailable()` via `agentFetchAllClusters` against the local agent's Go route `/kagenti/tools` ([server_routes.go](../../pkg/agent/server_routes.go) line 224) — see [KagentiStatus.md](KagentiStatus.md) for the full agent-only data path.
- **Distinct backend CRD group**: unlike the other kagenti hooks (which read `agent.kagenti.dev/v1alpha1`), tools read **`mcp.kagenti.com/v1alpha1` `mcpservers`** (`KagentiToolGVR` in [kagent.go](../../pkg/agent/kagent/kagent.go) lines 69–71). `HandleKagentiTools` ([kagenti_handlers.go](../../pkg/agent/kagent/kagenti_handlers.go) line 258) maps each `MCPServer` CRD's `spec.toolPrefix`, `spec.targetRef`, and the presence of a `spec.credential` map into the `Tool` struct (lines 319–323: `HasCredential` is true when `spec.credential` exists — CRD-schema presence, not a live secret check).
- **Demo set**: `getDemoTools()` ([kagenti.ts](../../web/src/hooks/mcp/kagenti.ts) lines 105–112) — **6 tools** (`kubectl`, `github`, `slack`, `prometheus`, `trivy`, `helm`) across `prod-east` (3), `prod-west` (2), and `staging` (1), with `hasCredential: true` for 4 of 6.
- **Support hooks**:
  - `useCardLoadingState({ isLoading: isLoading && !hasData, isRefreshing, hasAnyData: hasData, isFailed: consecutiveFailures >= 3, consecutiveFailures, isDemoData: isDemoFallback })` ([KagentiToolRegistry.tsx](../../web/src/components/cards/kagenti/KagentiToolRegistry.tsx) lines 30–37): single-hook form with the 3-failure threshold (not the lead card's tri-fan-out).
  - `useCardData(tools, {...})` (lines 52–66): unified filtering, sorting, cluster filter, and pagination.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `{ cluster?: string }` | `undefined` | Optional cluster scope (interface at [KagentiToolRegistry.tsx](../../web/src/components/cards/kagenti/KagentiToolRegistry.tsx) line 9), forwarded directly to `useKagentiTools`. |

There is no declarative config file, no `UNIFIED_ENTRY_CONFIGS` entry, and no card-level settings modal; interactive scoping uses the inline `CardControlsRow` and `CardSearchInput`.

## UI States

- **Loading (layer 1)**: 4 uniform `Skeleton` rows (`h-10 rounded-lg`) when `showSkeleton` is true ([KagentiToolRegistry.tsx](../../web/src/components/cards/kagenti/KagentiToolRegistry.tsx) lines 68–74) — no stats strip.
- **No data at all (layer 2)**: centered `Wrench` icon with `"No MCP Tools Registered"` and `"Deploy MCPServer CRDs to register tools"` when `showEmptyState` is true (lines 76–83).
- **Filtered empty (layer 3)**: `NoMatchingItems` ([NoMatchingItems.tsx](../../web/src/lib/cards/NoMatchingItems.tsx)) rendered inside the list container when `paginatedItems.length === 0 && tools.length > 0` (line 118), keeping controls mounted so filters can be cleared.
- **Error**: no inline error toast or banner — after `consecutiveFailures >= 3`, `isFailed` is reported to `CardWrapper` via `useCardLoadingState`, while the local empty state is shown only when loading ends with no data (`showEmptyState`).

## Logic & Patterns

1. **Five search fields**: `filter.searchFields: ['name', 'namespace', 'toolPrefix', 'targetRef', 'cluster']` with `clusterField: 'cluster'` (lines 53–56) — the only suite card whose search reaches a gateway reference field (`targetRef`).
2. **Plain alphabetical sort, no severity comparator**: `SORT_OPTIONS` (lines 15–18) exposes `Name` and `Cluster` only, both using `commonComparators.string`, with `defaultField: 'name'`, `defaultDirection: 'asc'`, and `defaultLimit: 10` (the only suite card not using 8). Because `filter.storageKey` is omitted, `useCardData` does not persist page size across reloads.
3. **Boolean credential indicator**: `hasCredential` renders a green `Shield` or a muted `ShieldOff` icon (lines 138–142) — a distinct boolean pair in the suite alongside [KagentiStatus](KagentiStatus.md)'s `StatusDot` and [KagentiBuildPipeline](KagentiBuildPipeline.md)'s `BuildStatusIcon`.
4. **Row anatomy and composite key** (lines 120–145): cyan `Wrench` icon, tool name, `cluster` / `prefix: <toolPrefix>` sub-line with `Server` icon (`toolPrefix` shown when truthy), right-aligned `targetRef` truncated at `max-w-[80px]`, and credential shield. Rows are keyed by `${tool.cluster}-${tool.namespace}-${tool.name}`.
5. **Controls row and pagination footer**: uses shared `CardControlsRow`, `CardSearchInput` (`"Search tools..."`), and `CardPaginationFooter` (`typeof itemsPerPage === 'number' ? itemsPerPage : totalItems` at [KagentiToolRegistry.tsx](../../web/src/components/cards/kagenti/KagentiToolRegistry.tsx) line 151), re-exported from [CardComponents.tsx](../../web/src/lib/cards/CardComponents.tsx) (lines 5 and 12–13).

## Notes

- **Missing install-map entry**: [cardInstallMap.ts](../../web/src/lib/cards/cardInstallMap.ts) has only `kagenti_status` (line 92); no `kagenti_tool_registry` entry exists.
- **Missing `getDefaultCardSize` entry**: [dashboardUtils.ts](../../web/src/components/dashboard/dashboardUtils.ts) line 47 has no kagenti entries, so the generic add-a-card path falls back to `{ w: 4, h: 3 }` (height 3 vs the dashboard placement's `4 × 4`).
- **Title divergence**: registry title is `'Kagenti Tool Registry'` ([cardTitles.ts](../../web/src/components/cards/cardTitles.ts) line 174), while both the catalog entry ([cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 239) and dashboard placement ([ai-agents.ts](../../web/src/config/dashboards/ai-agents.ts) line 30) use `'MCP Tool Registry'`.
- **i18n and hardcoded English literals**: per #26314, the `en` `kagenti` block has 47 keys while `zh` has 25 of 47 byte-identical English keys (22 missing). This component does not call `useTranslation` at all — every visible label (`"No MCP Tools Registered"`, `"Deploy MCPServer CRDs to register tools"`, `"Search tools..."`, `"Name"`, `"Cluster"`) is a hardcoded English literal.
- **Tests to cite**: [KagentiToolRegistry.test.tsx](../../web/src/components/cards/kagenti/__tests__/KagentiToolRegistry.test.tsx) (92 lines, single `"renders without crashing"` test with mocked dependencies — search, sort, credential indicator, and composite key have no behavioral coverage). Shared hook coverage lives in [useKagenti.test.ts](../../web/src/hooks/__tests__/useKagenti.test.ts) (`useKagentiTools`, 3 tests) and [kagenti.test.ts](../../web/src/hooks/mcp/__tests__/kagenti.test.ts) (35 tests across 5 describes). E2E [ai-agents-deep.spec.ts](../../web/e2e/ai-agents-deep.spec.ts) checks Kagenti tab visibility with no card-content assertions.
- **Do not fix these divergences while documenting them** — the missing install-map entry, missing `getDefaultCardSize` entry, title divergence, i18n gap, hardcoded strings, and shallow test coverage are recorded here as findings; fixing them is separate work.
