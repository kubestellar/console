# KubeStellar Console + Drasi: Reactive Pipeline Observability

> *Partner integration guide - see issue #25282*

KubeStellar Console ships a reactive-pipeline suite for [Drasi](https://drasi.io) change data capture: continuous queries, sources, and reactions, visualized as a live reactive graph. A community member arriving from the Drasi world can see their pipelines' topology, per-query live results, and stream consumption samples, in one browser tab, without writing a line of `drasi` CLI. This guide documents what the console shows, which Drasi deployment modes it supports, what it needs to connect, and where the code lives.

Drasi adoption is tracked in the console's adopters list: the install mission was verified end-to-end by a Drasi maintainer, with the engagement thread at [drasi-project/drasi-platform#400](https://github.com/drasi-project/drasi-platform/issues/400).

---

## What You Get

The Drasi card suite lives under `web/src/components/cards/drasi/` and on the **Drasi** dashboard (`/drasi`):

| Card | Registry key | What It Shows |
|------|--------------|---------------|
| **Pipeline Health** | `drasi_pipeline_health` | Aggregate health summary across all Drasi pipelines with per-pipeline source/query/reaction ratios and uptime |
| **Pipeline Status** | `drasi_pipelines` | Searchable list of Drasi pipelines with operational status, query and reaction counts, last-event timestamps |
| **Drasi Reactive Graph** | `drasi_reactive_graph` | The flagship view: an animated canvas of sources, continuous queries, and reactions with live results, KPI strip, and per-node controls |
| **Topology** | `drasi_topology` | Source -> query -> reaction connection topology with status indicators and orphan detection |

The Reactive Graph card is the deepest view. It renders your pipeline as a three-column canvas (sources, queries, reactions) with animated flow lines carrying events, a KPI strip (events/s, result rows, source and reaction counts), a per-query live results table that derives its columns dynamically from each query's own schema, and a stream-samples drawer with copy-ready code snippets (JavaScript, Node.js, Python, curl, Go, C#) for consuming a Drasi SSE reaction stream from your own application. Each node has working Stop / Expand / Pin / Configure controls; source, query, and reaction create/delete operations proxy through to the live Drasi API when connected.

---

## Deployment Modes Covered

Drasi ships in three deployment modes and the dashboard supports all three with the same code path (`web/src/hooks/useDrasiResources.ts`):

1. **drasi-lib** - the Rust library embedded in another program. No wire protocol on its own; embedders expose it via the drasi-server REST API, so it is covered transitively by mode 2.
2. **drasi-server** - the standalone REST server (default port 8080, routes under `/api/v1/*`, responses use a `{success, data, error}` wrapper).
3. **drasi-platform** - the Kubernetes operator. The `drasi-api` Service in `drasi-system` exposes a REST API at `/v1/*` (different prefix from drasi-server; raw arrays/objects, no wrapper). drasi-platform has no Kubernetes CRDs, so the listing path is HTTP through the cluster's API-server service proxy, not `kubectl get`.

Both adapters normalize to the same `DrasiResourceData` shape (sources, queries, reactions, live results), so the card is oblivious to which mode is active.

---

## Prerequisites

- A Drasi installation reachable in one of the modes above, or the hosted demo (see below).
- KubeStellar Console running locally (`./start.sh`) or self-hosted.
- For **drasi-server** mode: the server URL. For **drasi-platform** mode: a connected cluster whose `drasi-system` namespace runs the `drasi-api` Service.

---

## Connecting Your Drasi Installation

Which install the card talks to is driven by the **active connection** (`web/src/hooks/useDrasiResources.ts` resolves it, `web/src/hooks/useDrasiConnections.ts` stores it):

1. **Connection picker** (recommended): the Drasi card header opens a connections modal where you add, edit, delete, and select named connections of either mode - `(name, mode, url|cluster)` tuples kept in localStorage. Flip between multiple Drasi installs without rebuilding.
2. **Build-time env vars**: `VITE_DRASI_SERVER_URL` (drasi-server URL) and `VITE_DRASI_PLATFORM_CLUSTER` (kubeconfig context name hosting drasi-platform). These seed the connection list on first use so existing deployments keep working.
3. **No live connection**: the card runs on themed demo data (`DrasiDemoData.ts`), showing a realistic retail/IoT-style pipeline. Fresh installs see clearly-marked "(demo)" seed connections in the modal.

All traffic to drasi-server or drasi-platform goes through the console backend's reverse proxy (`/api/drasi/proxy/*`, implemented in `pkg/api/handlers/mcp/drasi_proxy.go`). For drasi-server mode the proxy validates the target host: loopback/private targets are always refused — the hardened dialer checks every resolved IP against blocked ranges before connecting (#16843) — and `KC_DRASI_SERVER_ALLOWED_HOSTS` only exempts a host from the hostname pre-check, not that resolved-IP check, so a drasi-server co-located with the console on loopback or a private address cannot be reached through the proxy; it must be reachable at a public address. Routing through the proxy keeps the client code path identical for both modes and leaves room for auth/audit later. The proxy streams upstream responses directly, so Drasi SSE endpoints (`/api/v1/instances/.../events/stream` on drasi-server, `/v1/queries/.../events/stream` on drasi-platform) work through it unchanged.

---

## Demo Mode

No Drasi install handy? The card runs on generated demo pipelines with themed connections (retail analytics, IoT telemetry) seeded into the connections modal, animated flow, and a live-updating results table. Demo mode is visible through the card demo badge. When no live Drasi is detected, the card also shows an **Install Drasi** banner that deep-links to the guided install mission (`/missions/install-drasi`).

---

## What the Console Adds to a Drasi Workflow

| Challenge | How the Console Helps |
|-----------|----------------------|
| Pipeline state means `drasi` CLI calls or raw REST | Pipeline Health and Pipeline Status cards summarize it live |
| Explaining a pipeline to someone else means drawing it | Reactive Graph renders the topology with animated flows, ready to screenshot |
| Checking what a query currently returns means a curl + jq dance | The per-query results table derives columns from each query's own schema and refreshes live |
| Wiring a new consumer to a reaction stream means reading Drasi docs | The stream-samples drawer shows copy-ready SSE consumers in six languages |
| Comparing drasi-server and drasi-platform installs | The connection picker switches between installs of either mode in one click |

---

## Architecture Notes for Drasi Contributors

The Reactive Graph card is deliberately split into focused sub-modules (see the header of `web/src/components/cards/drasi/DrasiReactiveGraph.tsx`):

```
web/src/components/cards/drasi/
├── DrasiReactiveGraph.tsx            # top-level card
├── DrasiReactiveGraph.state.ts       # connection/demo merge, flow filter, CRUD handlers
├── DrasiReactiveGraph.geometry.ts    # node measurement, flow paths, hover lookups
├── DrasiReactiveGraphSections.tsx    # header controls, install banner, KPI strip, canvas
├── DrasiPipelineCanvas.tsx           # three-column pipeline canvas
├── DrasiNodeCard.tsx                 # node cards with Stop/Expand/Pin/Configure controls
├── DrasiFlowLine.tsx + DrasiFlowUtils.ts   # animated SVG flow lines, union-find flow discovery
├── DrasiResultsTable.tsx             # dynamic-schema live results table and KPI boxes
├── DrasiStreamSamples.tsx            # per-language SSE consumer snippets
├── DrasiConnectionsModal.tsx + DrasiConfigModals.tsx + DrasiModals.tsx   # connection and config UI
├── DrasiTypes.ts / DrasiConstants.ts # shared types and named constants
└── DrasiDemoData.ts                  # themed demo pipelines
```

The supporting cards (`DrasiPipelineHealth.tsx`, `DrasiPipelines.tsx`, `DrasiTopology.tsx`, at `web/src/components/cards/`) each follow the `useCached*` contract with their own kc-agent endpoints (`/drasi/health`, `/drasi/pipelines`, `/drasi/topology`) and demo-data fallbacks. The dashboard layout is `web/src/config/dashboards/drasi.ts`; the Go-side proxy is `pkg/api/handlers/mcp/drasi_proxy.go` (with SSRF host validation from `pkg/ssrf`).

**To extend the suite**: add a card component in `web/src/components/cards/`, register it in `web/src/components/cards/cardRegistry.misc.ts`, and follow the [console-marketplace contributing guide](https://github.com/kubestellar/console-marketplace) for shared presets.

---

## Community and Support

- **CNCF Slack**: `#kubestellar` (KubeStellar Console), Drasi community channels
- **GitHub Issues**: [github.com/kubestellar/console/issues](https://github.com/kubestellar/console/issues)
- **Drasi engagement**: [drasi-project/drasi-platform#400](https://github.com/drasi-project/drasi-platform/issues/400)
- **Hosted demo**: [console.kubestellar.io](https://console.kubestellar.io)

---

*KubeStellar Console is open source under Apache 2.0. KubeStellar is a [CNCF Sandbox project](https://kubestellar.io). Drasi is a [CNCF Sandbox project](https://drasi.io).*
