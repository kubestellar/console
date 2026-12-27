# KagentiAgentDiscovery

## Purpose

Use **Kagenti Agent Discovery** to browse the fleet's `agentcards` as a searchable, sortable, paginated list: which AgentCards exist, where they run, whether each carries an identity binding, and which skills the fleet advertises in aggregate. It is the **fifth card of the Kagenti tab** on the AI Agents dashboard and the kagenti suite's **AgentCard discovery specimen**: where [KagentiSecurity](KagentiSecurity.md) counts the same objects but renders no list, this card is the only suite member whose data is the `agentcards` GVR surfaced as a browsable table - a "Top Skills" tag summary strip derived by aggregation, then per-card rows (name, cluster/agentName, identity-binding indicator, skill count) with the full table-card machinery. For the suite-wide facts (demo-until-installed, agent-only data path, the third render path, no config file, both badge sets, the i18n gap) see [KagentiStatus](KagentiStatus.md); this page spends its budget on what is new.

Identity anchors: zero-based `cardTypes` index **155 of 361** in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) (between `kagenti_agent_fleet` at 156 and `kagenti_build_pipeline` at 157). Registered in [cardRegistry.aiml.ts](../../web/src/components/cards/cardRegistry.aiml.ts) line 29 (`safeLazy` import from the `./kagenti` bundle), line 107 (`CARD_COMPONENTS`), line 153 (demoDataCards set), line 178 (liveDataCards set - **both badge sets**, like every suite card except `kagenti_security_posture`), line 213 (chunk preloader), line 263 (`defaultWidths: 4`) - NOT in `cardRegistry.core.ts`. Catalog entry in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 240 (AI Agents category, "Agent Discovery", "AgentCard-based A2A discovery with skills, capabilities, and sync status", visualization `status`). Titles/descriptions/icons at [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) line 175 (`'Kagenti Agent Discovery'` - the dashboard placement's title is `'Agent Discovery'`, so this card carries a **title divergence**, the same class as the lead, fleet and security cards), [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) line 144, [cardIcons.ts](../../web/src/components/cards/cardIcons.ts) line 226 (Target, `text-green-400`). Dashboard placement: [ai-agents.ts](../../web/src/config/dashboards/ai-agents.ts) line 31 - `kagenti-discovery-1`, title `'Agent Discovery'`, position **4 x 4** (fifth card of the Kagenti tab). INVENTORY row at [INVENTORY.md](../../INVENTORY.md) line 145 (`KagentiAgentDiscovery`). The shared project-tag map names it ([cardProjectTags.ts](../../web/src/config/cards/cardProjectTags.ts) line 30) but there is no per-card declarative config file, no `cardConfigRegistry`/`UNIFIED_ENTRY_CONFIGS` entry and no [cardTypeKeys.ts](../../web/src/config/cards/cardTypeKeys.ts) entry (suite-wide; see the lead's page). The install map at [cardInstallMap.ts](../../web/src/lib/cards/cardInstallMap.ts) has **no `kagenti_agent_discovery` entry** (only `kagenti_status` at line 92 has one), and [dashboardUtils.ts](../../web/src/components/dashboard/dashboardUtils.ts)'s `getDefaultCardSize` (line 47) has no kagenti entries at all, so the generic add-a-card path falls to the `{ w: 4, h: 3 }` default - height 3 vs the dashboard's 4 (suite-wide).

| Dashboard | Card ID | Width x height |
| :--- | :--- | :--- |
| [AI Agents](../../web/src/config/dashboards/ai-agents.ts) (Kagenti tab, fifth card, line 31) | `kagenti-discovery-1` | 4 x 4 |

## Data Sources

- **Primary hook - `useKagentiCards({ cluster })`** (component line 28; defined in [kagenti.ts](../../web/src/hooks/mcp/kagenti.ts) line 255, re-exported through [useMCP.ts](../../web/src/hooks/useMCP.ts)): a `useCache` wrapper with `demoData: getDemoCards()` + `demoWhenEmpty: true` + `enabled: !isAgentUnavailable()`, fetcher `agentFetchAllClusters` fanning out over the local agent's `/kagenti/cards` Go route ([server_routes.go](../../pkg/agent/server_routes.go) line 223) - agent-mode only, no `/api/mcp/*`. See the lead card's page for the full mechanism.
- **The backend reads `agentcards`**: `HandleKagentiCards` ([kagenti_handlers.go](../../pkg/agent/kagent/kagenti_handlers.go) line 185) lists the `agent.kagenti.dev/v1alpha1` `agentcards` GVR ([kagent.go](../../pkg/agent/kagent/kagent.go) lines 66-68) and maps `spec.agentName`, `spec.skills`, `spec.capabilities`, `spec.syncPeriod`, `spec.identityBinding` through `nestedString`/`nestedStringSlice` (handler lines 246-250). Like [KagentiSecurity](KagentiSecurity.md): the row data is **CRD spec fields, not live attestation** - the identity-binding indicator reports what the AgentCard spec declares.
- **Demo set**: `getDemoCards()` ([kagenti.ts](../../web/src/hooks/mcp/kagenti.ts) lines 92-102) - **8 cards**, clusters prod-east 3 / prod-west 3 / staging 2, skills per card 1-3, identity binding strict 5 / permissive 2 / none 1.
- **Support hooks**: `useCardLoadingState` (component lines 21-28) **WITH `isFailed: consecutiveFailures >= 3`** - this card follows the suite's standard failure shape (unlike [KagentiSecurity](KagentiSecurity.md), which omits it): three consecutive fetch failures redden the card. Plus `useCardData` for search/sort/pagination (see Logic).

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `object` | `undefined` | Optional scoping: `{ cluster?: string }` (line 6), forwarded to the hook - the only scoping surface. |

There is no declarative config file and no settings surface (suite-wide; see the lead's page).

## UI States

- **Loading** (lines 80-87): a header `Skeleton` (`h-16`) plus three row `Skeleton`s (`h-10`) in a `space-y-2` pulse - generic, not row-mirroring.
- **Empty** (lines 89-97): "No Agent Cards" with the hint "AgentCards cache agent metadata from /.well-known/agent.json" - the suite's only empty state that names the A2A discovery document; a hard-coded English literal (see the i18n note).
- **Filtered-to-nothing** (line 150): `NoMatchingItems` when search/cluster filters hide every row while data exists - the three-layer empty-state pattern (skeleton / no-match / no-data).
- **Error**: the `isFailed` path reddens the card through `useCardLoadingState` (see Data Sources).

## Logic & Patterns

1. **Skill aggregation** (lines 41-50): a `useMemo` counting every skill across all cards, sorted by frequency descending, top 8 - the card's only derived summary and the suite's only aggregation over a list field. Rendered as the "Top Skills" tag strip (purple-tinted `Tag` chips with counts).
2. **Table-card machinery** (lines 52-77): `useCardData` with `searchFields: ['name', 'agentName', 'namespace', 'cluster']`, `clusterField: 'cluster'`, sort by `name`/`cluster` via `commonComparators.string`, `defaultLimit: 8`. Renders `CardControlsRow` (cluster filter + sort + limit), `CardSearchInput`, `CardPaginationFooter` - the same machinery as the fleet and tool-registry cards.
3. **Row rendering** (lines 152-175): `Radar` icon, name, cluster with `agentName`, a green `Shield` when `identityBinding` is truthy, and a skill count. NOTE: the truthy check treats the sentinel string `'none'` as bound - the truthiness bug class [KagentiSecurityPosture](KagentiSecurityPosture.md)'s issue-6446 comment fixed for its own count; recorded here, not fixed.
4. **No drill-down**: no `useDrillDownActions` import - rows are not clickable (contrast the suite's events cards, which drill).

## Notes

- **Missing install-map entry**: [cardInstallMap.ts](../../web/src/lib/cards/cardInstallMap.ts) has only `kagenti_status` (line 92); no `kagenti_agent_discovery` entry (suite-wide; only the lead has one).
- **Missing `getDefaultCardSize` entry**: [dashboardUtils.ts](../../web/src/components/dashboard/dashboardUtils.ts)'s `getDefaultCardSize` (line 47) has zero kagenti entries, so the generic add-a-card path falls to the `{ w: 4, h: 3 }` default - height 3 vs the dashboard's 4 (suite-wide).
- **i18n (suite-wide, unchanged from the lead's page)**: the `kagenti` block in [en/cards.json](../../web/src/locales/en/cards.json) carries **47 keys**; the [zh](../../web/src/locales/zh/cards.json) block has **25 of 47 keys, all byte-identical English** - 22 missing. Recorded per the standing #26314 channel decision; not fixed by this page. Note also that **this component renders no translated strings at all** - "Top Skills", "Search cards...", "No Agent Cards", "No ID" are hard-coded English literals (zero `useTranslation` calls); the only suite member that does use i18n is `KagentiTopology`.
- **Tests to cite**: [KagentiAgentDiscovery.test.tsx](../../web/src/components/cards/kagenti/__tests__/KagentiAgentDiscovery.test.tsx) (2 test cases - render smoke only; the skill aggregation, search fields, cluster filter and pagination have NO behavioral coverage). Hook coverage shared with the suite: [kagenti.test.ts](../../web/src/hooks/mcp/__tests__/kagenti.test.ts) (35 tests across 5 describes, including the `useKagentiCards` describe). e2e: [ai-agents-deep.spec.ts](../../web/e2e/ai-agents-deep.spec.ts) exercises the Kagenti tab visibility but asserts no card content.
- **Do not fix the divergences while documenting them** - the missing install-map and size entries, the title divergence, the truthy-`identityBinding` row indicator, the i18n gap and the shallow test coverage are recorded here as findings; fixing them is separate work (the sibling pages set this precedent).
