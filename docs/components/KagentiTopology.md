# KagentiTopology

## Purpose

Use **Kagenti Topology** to see the fleet's agent-to-tool relationships as a two-column SVG graph: agents as circles on the left, MCP tools as squares on the right, dashed edges between every co-located agent-tool pair, grouped by cluster and stacked vertically in a scrollable viewport. It is the **seventh and last card of the Kagenti tab** on the AI Agents dashboard, the kagenti suite's **visualization specimen** (the only suite card that renders an SVG graph) and its **only i18n-using component** - every other suite member renders hard-coded English. For the suite-wide facts (demo-until-installed, agent-only data path, the third render path, no config file, both badge sets) see [KagentiStatus](KagentiStatus.md); this page spends its budget on what is new.

Identity anchors: zero-based `cardTypes` index **163 of 361** in the checked-in [manifest](../../web/src/components/cards/card-registry-manifest.json) (between `kagenti_tool_registry` at 162 and `karmada_status` at 164). Registered in [cardRegistry.aiml.ts](../../web/src/components/cards/cardRegistry.aiml.ts) line 36 (`safeLazy` import from the `./kagenti` bundle), line 115 (`CARD_COMPONENTS`), line 161 (demoDataCards set), line 185 (liveDataCards set - **both badge sets**, like every suite card except `kagenti_security_posture`), line 221 (chunk preloader), line 271 (`defaultWidths: 8` - the suite's two 8-wide cards are this and the fleet) - NOT in `cardRegistry.core.ts`. Catalog entry in [cardCatalog.ts](../../web/src/components/dashboard/shared/cardCatalog.ts) line 242 (AI Agents category, title "Agent Topology", description "Visual graph of agent-to-agent and agent-to-tool relationships" - NOTE: the catalog description says agent-to-agent AND agent-to-tool, but the component renders only agent-to-tool edges; there are no agent-agent edges. Record the description divergence). Titles/descriptions/icons at [cardTitles.ts](../../web/src/components/cards/cardTitles.ts) line 178 (`'Kagenti Topology'` - the dashboard placement's title is `'Agent Topology'`, a **title divergence**, the same class as the lead, fleet, discovery and security cards), [cardDescriptions.ts](../../web/src/components/cards/cardDescriptions.ts) line 147, [cardIcons.ts](../../web/src/components/cards/cardIcons.ts) line 229 (Network, `text-blue-400`). Dashboard placement: [ai-agents.ts](../../web/src/config/dashboards/ai-agents.ts) line 33 - `kagenti-topology-1`, title `'Agent Topology'`, position **6 x 4** (seventh and last card of the Kagenti tab, sharing the 6-wide row with the security card). INVENTORY row at [INVENTORY.md](../../INVENTORY.md) line 148 (`KagentiTopology`). Project tag: [cardProjectTags.ts](../../web/src/config/cards/cardProjectTags.ts) line 33 (`['kubestellar', 'kagenti']`). No per-card declarative config file, no `cardConfigRegistry`/`UNIFIED_ENTRY_CONFIGS` entry, no [cardTypeKeys.ts](../../web/src/config/cards/cardTypeKeys.ts) entry (suite-wide). The install map at [cardInstallMap.ts](../../web/src/lib/cards/cardInstallMap.ts) has no entry for this card, and [dashboardUtils.ts](../../web/src/components/dashboard/dashboardUtils.ts)'s `getDefaultCardSize` (line 47) has zero kagenti entries, so the generic add-a-card path falls to the `{ w: 4, h: 3 }` default - width 4 vs both the registry's 8 and the dashboard's 6 (a double width divergence; the suite's widest gap).

| Dashboard | Card ID | Width x height |
| :--- | :--- | :--- |
| [AI Agents](../../web/src/config/dashboards/ai-agents.ts) (Kagenti tab, seventh card, line 33) | `kagenti-topology-1` | 6 x 4 |

## Data Sources

- **Primary hooks - two, one per node type** (component lines 39-40): `useKagentiAgents({ cluster })` and `useKagentiTools({ cluster })` (defined in [kagenti.ts](../../web/src/hooks/mcp/kagenti.ts) lines 221/272, imported DIRECTLY from `'../../../hooks/mcp/kagenti'` - line 3 - not through the [useMCP.ts](../../web/src/hooks/useMCP.ts) barrel like the sibling cards; a one-line import divergence worth recording). Each is a `useCache` wrapper with demo data + `demoWhenEmpty: true`, fetcher `agentFetchAllClusters` over the local agent's `/kagenti/agents` and `/kagenti/tools` Go routes ([server_routes.go](../../pkg/agent/server_routes.go) lines 221/224). See the lead card's page for the full mechanism.
- **The backend maps** (same handlers the sibling pages cite): agents from the `agent.kagenti.dev/v1alpha1` `agents` GVR with `spec.framework` ([kagenti_handlers.go](../../pkg/agent/kagent/kagenti_handlers.go) line 83); tools from the `mcp.kagenti.com/v1alpha1` `mcpservers` GVR with `spec.toolPrefix` (line 319). The graph's node colors key off `framework`; the tool node labels key off `toolPrefix || name`.
- **Demo sets**: `getDemoAgents()` ([kagenti.ts](../../web/src/hooks/mcp/kagenti.ts) line 70: 8 agents - langgraph 4, crewai 2, ag2 2 - across prod-east 3 / prod-west 3 / staging 2) and `getDemoTools()` (line 105: 6 tools - kubectl, github, slack, prometheus, trivy, helm - across the same three clusters; 4 credentialed / 2 not). The demo graph therefore renders 3 cluster groups with 8 agent nodes and 6 tool nodes.
- **Support hooks**: `useCardLoadingState` (component lines 43-51) in the **two-hook form WITHOUT `isFailed`/`consecutiveFailures`** (like [KagentiSecurity](KagentiSecurity.md), unlike the fleet/build/tool cards) - a failing fetch never reddens this card.

## Props / Configuration

| Prop | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `config` | `object` | `undefined` | Optional scoping: reads only `config?.cluster` (typed as an optional record of unknown values, inline at line 36) - the only scoping surface. |

There is no declarative config file and no settings surface (suite-wide; see the lead's page).

## UI States

- **Loading** (lines 104-110): a single full-card pulse block - the suite's plainest skeleton, not a graph-mirroring one.
- **Empty** (lines 112-116): the i18n key `kagentiTopology.noAgentsOrTools` ("No agents or tools to visualize") - the suite's ONLY translated empty state.
- **Error**: none - no `isFailed` wiring (see Data Sources); a failed fetch leaves the card on its last data or the empty state.
- **Legend** (lines 124-137): three entries - agent (blue circle), MCP tool (muted square), connection (dashed line) - all through i18n keys `kagentiTopology.agent`, `kagentiTopology.mcpTool`, `kagentiTopology.connection`.

## Logic & Patterns

1. **The layout algorithm** (lines 58-100): a `useMemo` grouping nodes by cluster (`leftX = 80`, `rightX = 320`, `rowHeight = 50`, per-cluster `yOffset` advancing by `max(agents, tools) * rowHeight + 30`); agents left, tools right, one column pair per cluster, stacked vertically.
2. **Edge generation is full bipartite per cluster** (lines 80-83): every agent connects to EVERY co-located tool - the comment says "simplified topology"; the edges are co-location, not observed calls. There are no agent-agent edges despite the catalog description claiming them.
3. **Framework colors** (lines 12-17): `langgraph` blue `#60a5fa`, `crewai` green `#34d399`, `ag2` orange `#fb923c`, fallback gray `#9ca3af` - raw hex values carrying `ai-quality-ignore` comments (SVG cannot resolve Tailwind classes); the tool node color is `hsl(var(--muted-foreground))` (line 20), which DOES resolve the CSS variable live and follows theme switches - a mixed color strategy (raw hex for framework rings, live token for tools).
4. **Label truncation** (lines 9-10, 174-178): node labels truncate at `MAX_NODE_LABEL_DISPLAY = 16` chars to `TRUNCATED_NODE_LABEL = 14` + `...`.
5. **Viewport sizing** (lines 120, 142): `svgHeight = max(200, maxY + 40)` with a fixed `viewBox` width of 420 and a scrollable container - the graph grows vertically, never horizontally.
6. **The SVG text uses `var(--font-family)`** (line 7) so node labels follow the app font, not the SVG default.

## Notes

- **Missing install-map entry**: [cardInstallMap.ts](../../web/src/lib/cards/cardInstallMap.ts) has only `kagenti_status` (line 92); no `kagenti_topology` entry (suite-wide).
- **Missing `getDefaultCardSize` entry**: [dashboardUtils.ts](../../web/src/components/dashboard/dashboardUtils.ts)'s `getDefaultCardSize` (line 47) has zero kagenti entries, so the generic add-a-card path falls to the `{ w: 4, h: 3 }` default - width 4 vs both the registry's 8 and the dashboard's 6 (a double width divergence; the suite's widest gap).
- **i18n**: the suite's ONLY component using `useTranslation` (line 37, namespace `cards`), through the `kagentiTopology` block ([en/cards.json](../../web/src/locales/en/cards.json): 4 keys - noAgentsOrTools, mcpTool, agent, connection). The [zh](../../web/src/locales/zh/cards.json) locale has NO `kagentiTopology` block at all (zh's `kagenti` block carries 25 of the en block's 47 keys, all byte-identical English; per the standing #26314 channel decision, recorded not fixed) - so this card's four keys are en-only today.
- **Catalog description divergence**: "agent-to-agent and agent-to-tool relationships" vs the component's agent-to-tool-only edges (see Logic 2).
- **Import-path divergence**: hooks imported directly from `../../../hooks/mcp/kagenti`, not through the `useMCP.ts` barrel the sibling cards use.
- **Tests to cite**: [KagentiTopology.test.tsx](../../web/src/components/cards/kagenti/__tests__/KagentiTopology.test.tsx) (2 test cases - render smoke only; the layout algorithm, the bipartite edges, the framework colors and the truncation have NO behavioral coverage). Hook coverage shared with the suite: [kagenti.test.ts](../../web/src/hooks/mcp/__tests__/kagenti.test.ts) (35 tests across 5 describes, including `useKagentiAgents` and `useKagentiTools` describes). e2e: [ai-agents-deep.spec.ts](../../web/e2e/ai-agents-deep.spec.ts) exercises the Kagenti tab visibility but asserts no card content.
- **Do not fix the divergences while documenting them** - the missing install-map and size entries, the title divergence, the catalog description divergence, the import-path divergence, the absent `isFailed` wiring, the missing zh block and the shallow test coverage are recorded here as findings; fixing them is separate work (the sibling pages set this precedent).
