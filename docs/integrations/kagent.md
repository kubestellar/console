# KubeStellar Console + kagent: Agent Fleet Observability

> *Partner integration guide, see issue #25351*

KubeStellar Console ships a card suite for [kagent](https://kagent.dev), the Kubernetes-native framework for building AI agents. A community member arriving from the kagent world can see, in one browser tab, what a kagent deployment is doing: which agents exist and whether they are Ready, which tool servers and remote MCP servers they call, which model configs back them, and how the fleet is distributed across clusters. This guide documents what the console shows, what it needs to connect, where the code lives, and how it differs from the separate Kagenti chat-proxy surface.

The suite is one of the three workload-visibility suites the v0.4.0 release announcement headlines, alongside the llm-d and Drasi suites (their guides: [llm-d.md](llm-d.md), [drasi.md](drasi.md)).

---

## What You Get

The kagent card suite lives under `web/src/components/cards/kagent/` and surfaces on the **AI Agents** dashboard (`/ai-agents`, tab "Kagent"):

| Card | Registry key | What It Shows |
|------|--------------|---------------|
| **Kagent Overview** | `kagent_status` | Ready-agent count, total discovered tools across tool servers, distinct model providers, runtime distribution, per-cluster agent/tool/model counts |
| **Agent Fleet** | `kagent_agent_fleet` | Searchable, sortable, paginated list of every agent: status (Ready / Accepted / Pending / Failed), agent type (Declarative / BYO), runtime (python / go), model config ref, tool count, A2A flag |
| **Tool Servers** | `kagent_tool_registry` | ToolServer and RemoteMCPServer resources with protocol (stdio / sse / streamableHTTP), URL, discovered tools, status |
| **Model Providers** | `kagent_model_providers` | ModelConfig and ModelProviderConfig resources: provider (Anthropic, OpenAI, Gemini, Ollama, AzureOpenAI, ...), model, discovered models, last discovery time |
| **Agent Discovery** | `kagent_agent_discovery` | Agents discovered across all reachable clusters, with agent-type distribution and the subset with A2A enabled |
| **Security** | `kagent_security` | Declarative-vs-BYO coverage, share of agents with tool bindings, share with a model config ref (API key configured), remote tool servers, tool-server readiness |
| **Agent Topology** | `kagent_topology` | SVG graph of the fleet: agent nodes linked to their tool servers and model configs, with a last-updated indicator |
| **Lifecycle State** | `kagent_lifecycle_state` | Counts of agents per lifecycle state (Pending, Accepted, Ready, Failed) |

Two further cards are registered but not placed on the default dashboard tab: **Kagent Agent List** (`kagent_agent_list`), a fleet health rollup backed by `GET /api/kagent/status`, and the lifecycle-state card, which any dashboard can add via **+ Add Card**. The dashboard layout is `web/src/config/dashboards/ai-agents.ts` (tabbed: Kagenti first, Kagent second); every card is individually addable to any dashboard.

---

## Prerequisites

- kagent deployed on at least one cluster in your kubeconfig, with its CRDs installed (see the CRD groups below).
- KubeStellar Console running locally (`./start.sh`) or the hosted console at [console.kubestellar.io](https://console.kubestellar.io).
- `kc-agent` running and connected to your kubeconfig: the suite fetches live data only when the local agent is available (the hooks short-circuit when `isAgentUnavailable()` is true). The hosted instance shows the same cards on built-in demo data.

No kagent-specific credentials are needed: the cards read CRDs through the local agent's cluster proxy with the same kubeconfig the rest of the console uses.

Not running kagent yet? The agent picker's **Install kagent** entry links to the guided install mission (`/missions/install-kagent`), whose recipe is maintained in the [console-kb](https://github.com/kubestellar/console-kb) repository (`fixes/cncf-install/install-kagent.json`).

---

## What the Cards Read

The suite reads the `kagent.dev` CRDs directly, through the local agent. The Go-side handlers are `pkg/agent/kagent/kagent_crd_handlers.go`, registered by `pkg/agent/server_routes.go` under `/kagent-crds/agents`, `/kagent-crds/tools`, `/kagent-crds/models`, `/kagent-crds/memories`, and `/kagent-crds/summary`. The group/version/resource pairs are defined in `pkg/agent/kagent/kagent.go`:

| CRD | Group / Version | Resource |
|-----|-----------------|----------|
| Agent | kagent.dev / v1alpha2 | `agents` |
| ModelConfig | kagent.dev / v1alpha2 | `modelconfigs` |
| ModelProviderConfig | kagent.dev / v1alpha2 | `modelproviderconfigs` |
| ToolServer | kagent.dev / v1alpha1 | `toolservers` |
| RemoteMCPServer | kagent.dev / v1alpha1 | `remotemcpservers` |
| Memory | kagent.dev / v1alpha1 | `memories` |

Agent status is derived from the resource's status conditions: `Ready` and `Accepted` conditions map to their labels, and any other status falls back to the status phase string. Each handler accepts `cluster` (required) and `namespace` (optional, empty means all namespaces) query parameters, so the cards can be scoped by cluster or namespace.

On the frontend, the hooks `useKagentCRDAgents` / `useKagentCRDTools` / `useKagentCRDModels` / `useKagentCRDMemories` (`web/src/hooks/mcp/kagent_crds.ts`) fan the fetch out across every reachable cluster in your kubeconfig (deduplicated by API server), tag each item with its cluster, and follow the console's cache-first `useCached*` contract: revisiting the dashboard shows instant data while a background refresh runs. If every cluster fetch fails, the hooks throw so the card surfaces the failure rather than silently showing demo data.

---

## Demo Mode

No kagent cluster handy? Every hook carries built-in demo data (agents, tool servers, model configs, memories in `web/src/hooks/mcp/kagent_crds.ts`), so the cards on the hosted instance render a realistic fleet without a cluster. Demo mode is visible through the card demo badges. The dashboard tab also carries the kagent repository URL as its `installUrl` (`web/src/config/dashboards/ai-agents.ts`), which the tab bar renders as an install link when the tab is disabled.

---

## kagent Versus Kagenti: Two Different Surfaces

The console integrates with two similarly named projects, and this guide is about only one of them:

- **kagent** (this guide): the **AI Agents dashboard cards** read `kagent.dev` CRDs from your clusters through `kc-agent`. This is observability of an agent fleet you already run.
- **Kagenti** (other guides): the **mission chat path** streams conversations through a Kagenti controller or agent over the console backend proxy (`/api/kagenti-provider/*`). Its cards (`kagenti_*` registry keys) read `agent.kagenti.dev` CRDs the same way this suite reads `kagent.dev` ones. See the [Kagenti tool-integration guide](kagenti-tool-integration.md) and the [Kagenti deployment guide](../kagenti-deployment-guide.md).

The two also interact through the agent chat path: the Go-side proxy for kagent's A2A protocol is exposed as `/api/kagent/status`, `/api/kagent/agents`, `/api/kagent/chat`, and `/api/kagent/tools/call` (routes in `pkg/api/routes_integrations.go`, client in `pkg/kagent/client.go`, handler in `pkg/api/handlers/proxy/kagent_proxy.go`), and the frontend `kagentChat` / `kagentCallTool` functions (`web/src/lib/kagentBackend.ts`) wrap it. The proxy talks A2A: it fetches agent cards from `/.well-known/agent.json` and sends JSON-RPC 2.0 envelopes to the A2A endpoint.

---

## How the Console Finds Your kagent Controller

The chat-path proxy (`KagentClient`) resolves its controller in one of two ways (`pkg/kagent/client.go`):

1. **Direct URL**: set `KAGENT_CONTROLLER_URL` and the client uses it as-is, skipping discovery.
2. **Auto-detection**: the client probes the kagent controller Service in-cluster at `<KAGENT_SERVICE_PROTOCOL>://<KAGENT_SERVICE_NAME>.<KAGENT_NAMESPACE>.svc:<KAGENT_SERVICE_PORT>/health`, with defaults `http`, `kagent-controller`, namespace `kagent`, port `8083`. Every component of that URL is overridable with the corresponding environment variable (documented with the rest in the root `README.md`).

The dashboard cards do not need any of this: they read CRDs per cluster through `kc-agent` and never call the controller API.

---

## What the Console Adds to a kagent Workflow

| Challenge | How the Console Helps |
|-----------|----------------------|
| Knowing what agents exist means `kubectl get agents -A` on every cluster | Agent Fleet and Agent Discovery list the whole fleet across clusters, searchable and sortable |
| Agent readiness means reading status conditions per resource | Lifecycle State and Kagent Overview roll up Ready / Accepted / Pending / Failed counts |
| Tool inventory means reading ToolServer and RemoteMCPServer YAML | Tool Servers card lists every tool server with its discovered tools and protocol |
| Model spend is invisible: which configs back which agents | Model Providers card lists ModelConfig / ModelProviderConfig resources and the fleet card shows each agent's modelConfigRef |
| Explaining the fleet to someone else means drawing it | Agent Topology renders the agent-tool-model graph, ready to screenshot |
| Sharing fleet state with non-kubectl users | Read-only console URL, no kubectl access required for observers |

---

## Architecture Notes for kagent Contributors

The card suite is one directory with one focused component per view:

```
web/src/components/cards/kagent/
├── KagentAgentFleet.tsx        # fleet list with search, sort, pagination
├── KagentToolRegistry.tsx      # ToolServer / RemoteMCPServer inventory
├── KagentModelProviders.tsx    # ModelConfig / ModelProviderConfig inventory
├── KagentAgentDiscovery.tsx    # cross-cluster discovery with type distribution
├── KagentSecurity.tsx          # coverage and posture rollups
├── KagentTopology.tsx          # SVG agent-tool-model graph
├── KagentLifecycleState.tsx    # per-state agent counts
└── index.ts                    # barrel export
```

The overview card (`web/src/components/cards/KagentStatusCard.tsx`) and the fleet-health card (`KagentAgentListCard.tsx`) live with the other card components at `web/src/components/cards/`, and the tabbed page shell that renders the dashboard is `web/src/components/aiagents/AIAgents.tsx`. Each card follows the console's `useCardData` / `useCardLoadingState` contracts for filtering, pagination, loading, empty, and failure states; a card is treated as failed only when every data hook it reads is failing, so partial failures still render a useful view.

Data flows `kc-agent` -> `/kagent-crds/*` handlers (`pkg/agent/kagent/kagent_crd_handlers.go`) -> dynamic-client CRD lists -> hooks (`web/src/hooks/mcp/kagent_crds.ts`) -> card components. Card labels use the console's i18n machinery (`useTranslation('cards')`); the `kagent*` translation keys currently exist in `web/src/locales/en/` only, so the card chrome falls back to English in the other eight languages until translations land.

**To extend the suite**: add a card component in `web/src/components/cards/kagent/`, export it from the barrel, and register it in `web/src/components/cards/cardRegistry.aiml.ts` (the `kagent_*` entries) and `web/src/config/cards/cardProjectTags.ts` (`kubestellar`, `kagent`). Follow the [console-marketplace contributing guide](https://github.com/kubestellar/console-marketplace) for shared presets.

---

## Community and Support

- **CNCF Slack**: `#kubestellar` (KubeStellar Console), kagent community channels
- **GitHub Issues**: [github.com/kubestellar/console/issues](https://github.com/kubestellar/console/issues)
- **Hosted demo**: [console.kubestellar.io](https://console.kubestellar.io)

---

*KubeStellar Console is open source under Apache 2.0. KubeStellar is a [CNCF Sandbox project](https://kubestellar.io).*
