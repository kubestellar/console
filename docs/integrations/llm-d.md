# KubeStellar Console + llm-d: Inference Serving Observability

> *Partner integration guide - see issue #25282*

KubeStellar Console ships a first-class monitoring suite for [llm-d](https://llm-d.ai) inference serving. A community member arriving from the llm-d world can see, in one browser tab, what an llm-d deployment is doing: how the Endpoint Picker (EPP) routes requests, whether model endpoints are healthy, what the KV cache and autoscaler are doing, and how the serving hardware compares on published benchmarks. This guide documents what the console shows, what it needs to connect, and where the code lives.

---

## What You Get

The llm-d card suite lives under `web/src/components/cards/llmd/` and surfaces on the **AI/ML** dashboard (`/ai-ml`). Two focused dashboards complete the picture:

| Card | Registry key | What It Shows |
|------|--------------|---------------|
| **llm-d Stack** | `llmd_stack_monitor` | Full-stack health with AI diagnosis: pods, EPP, gateway, autoscaler state per stack |
| **EPP Health** | `epp_health` | Health rollup of the Endpoint Picker deployments (`healthy` / `degraded` / `unavailable`) |
| **EPP Routing** | `epp_routing` | Request routing between gateway, EPP, prefill, and decode servers with per-link RPS and latency |
| **Model Endpoint Health** | `model_endpoint_health` | Readiness and replica counts of every model-serving endpoint |
| **KV Cache Monitor** | `kvcache_monitor` | Per-pod KV-cache utilization, hit rate, and eviction rate with gauges and trend sparklines |
| **Request Flow** | `llmd_flow` | Animated request flow diagram with glowing gauges and per-server load/queue/throughput |
| **P/D Disaggregation** | `pd_disaggregation` | Split prefill/decode serving architecture with animated token transfer between stages |
| **AI Insights** | `llmd_ai_insights` | Optimization suggestions, warnings, and anomaly detection based on the selected stack's real state |
| **Configurator** | `llmd_configurator` | Interactive showcase of llm-d tuning options (scheduling, disaggregation, parallelism, autoscaling) with preset configurations |
| **Nightly E2E Status** | `nightly_e2e_status` | Pass/fail history of the nightly llm-d deployment-guide E2E runs, grouped by platform (OCP, GKE, CKS) |
| **Hardware Leaderboard** | `hardware_leaderboard` | Sortable ranked table comparing hardware/model/config combinations on throughput, TTFT, TPOT, p99 latency |
| **Latest Benchmark** | `benchmark_hero` | Headline metrics of the most recent benchmark run with deltas vs the previous run |
| **Performance Explorer** | `pareto_frontier` | Pareto frontier of benchmark configurations |
| **Latency Breakdown** | `latency_breakdown` | Latency (TTFT, TPOT, p99, ITL) vs QPS line charts |
| **Throughput Comparison** | `throughput_comparison` | Throughput scaling under increasing load, per experiment variant |
| **Performance Timeline** | `performance_timeline` | ISL x OSL performance heatmap |
| **Resource Utilization** | `resource_utilization` | Experiment comparison at a selected QPS level |

The monitoring cards (EPP health, endpoint health, stack overview, EPP routing, KV cache, request flow, AI insights) are grouped on the **llm-d Monitoring** dashboard (`/llm-d-monitoring`, in the sidebar; layout in `web/src/config/dashboards/llmd-monitoring.ts`); the benchmark cards are grouped on the **llm-d Benchmarks** dashboard (`/llm-d-benchmarks`, in the sidebar). The serving-state cards (`llm_inference`, `llm_models`, `llmd_stack_monitor`) sit in the **Workload Detection** category of the card catalog. All cards can also be added individually to any dashboard via **+ Add Card**.

---

## Prerequisites

- An llm-d deployment (or vLLM/TGI serving pods) in a cluster reachable from your kubeconfig, or the hosted demo (see below).
- KubeStellar Console running locally (`./start.sh`) or the hosted console at [console.kubestellar.io](https://console.kubestellar.io).
- `kc-agent` running and connected to your kubeconfig for live cluster data; the agent also serves the Prometheus query proxy used by the KV-cache and flow cards.

No llm-d-specific credentials are needed: the console reads cluster state through the same kubectl-proxy path as every other card.

---

## How the Console Finds Your Stack

**Stack discovery** (`web/src/hooks/useStackDiscovery.ts`) runs in two phases per connected cluster. Phase 1 fetches the fast signals in parallel:

- Pods carrying `llm-d.ai/role` labels (prefill / decode / both)
- `InferencePool` CRs
- Services and gateways (for the EPP and gateway components)
- Autoscaler objects: HPA, VPA, and `VariantAutoscaling` (the workload-variant autoscaler)

Phase 2 adds broad discovery: deployments matching llm-d name, label, or namespace patterns.

Each discovered stack is identified as `namespace@cluster`, carries its component list (prefill, decode, both, EPP, gateway), an overall `healthy` / `degraded` / `unhealthy` status, whether it is disaggregated (separate prefill and decode deployments), and the detected autoscaler. The **Stack Selector** at the top of the AI/ML and llm-d Monitoring dashboards (`web/src/components/cards/llmd/StackSelector.tsx`) picks the stack every visualization focuses on; the selection persists across sessions.

**Live metrics** (`web/src/hooks/usePrometheusMetrics.ts`) poll vLLM Prometheus metrics through the kc-agent `/prometheus/query` proxy: `vllm:kv_cache_usage_perc`, `vllm:num_requests_running`, `vllm:num_requests_waiting`, token throughput, TTFT p50, and inter-token latency p50. These feed the KV-cache gauges, the flow diagram, and the P/D disaggregation views.

**Benchmark data** (`web/src/hooks/useBenchmarkData.ts`) streams published benchmark reports over SSE from the backend, with a non-streaming REST endpoint (`/api/benchmarks/reports`) as a secondary fetch path. There is no live-to-demo fallback: in demo mode the cards render built-in demo reports, while in live mode, if both paths yield no reports, the cards show an empty/loading state rather than demo data (#3328).

---

## Demo Mode

No llm-d cluster handy? The console runs on built-in demo data (`web/src/lib/llmd/mockData.ts`): realistic stacks, KV-cache stats, EPP routing distributions, and benchmark results are generated so every card renders something meaningful. Demo mode is visible through the card demo badges. The hosted demo at [console.kubestellar.io](https://console.kubestellar.io) shows the same experience.

---

## What the Console Adds to an llm-d Workflow

| Challenge | How the Console Helps |
|-----------|----------------------|
| EPP routing behavior is opaque once requests leave the gateway | EPP Routing and Request Flow cards show per-link RPS, latency, and prefill/decode split |
| Endpoint health means `kubectl get pods` across namespaces | EPP Health and Model Endpoint Health cards roll up readiness per component |
| KV-cache pressure surfaces as latency regressions, late | KV Cache Monitor shows per-pod utilization, hit rate, and eviction rate trends |
| Autoscaler state (HPA/VPA/WVA) is invisible next to the workload | Stack view shows the detected autoscaler with replica bounds alongside serving pods |
| Comparing serving hardware requires reading raw benchmark logs | Hardware Leaderboard and benchmark cards rank configurations interactively |
| Sharing inference health with non-kubectl users | Read-only console URL, no kubectl access required for observers |

---

## The Eight Deployment Guides

The console's CI runs eight llm-d deployment guides nightly on OpenShift runners (`.github/workflows/nightly-llmd-guides.yml`, scripts under `scripts/llmd-guides/`): basic-inference, multi-model, gateway, epp-config, autoscaler, model-mesh, custom-metrics, and workload-variant-autoscaler. The **Nightly E2E Status** card surfaces the per-guide pass/fail history from the upstream `llm-d/llm-d` nightly workflows, grouped by platform (OCP, GKE, CKS), so a community member can see which guide paths are currently green before following them.

---

## Architecture Notes for llm-d Contributors

The card suite is organized as one directory per concern:

```
web/src/components/cards/llmd/
├── LLMdFlow.tsx               # Request flow diagram
├── EPPRouting.tsx + epp-routing/   # Routing visualization
├── EPPHealthCard.tsx          # EPP health rollup
├── ModelEndpointHealthCard.tsx# Endpoint readiness
├── KVCacheMonitor*.tsx        # KV cache suite (chart, gauges, header, panel)
├── PDDisaggregation.tsx       # Prefill/decode split view
├── LLMdAIInsights*.tsx        # AI-generated insights
├── LLMdConfigurator.tsx       # Tuning-option showcase
├── StackSelector.tsx          # Stack picker (shared across cards)
├── NightlyE2E*.tsx            # Nightly guide status
├── BenchmarkHero.tsx, ParetoFrontier.tsx, HardwareLeaderboard.tsx,
│   LatencyBreakdown.tsx, ThroughputComparison.tsx,
│   PerformanceTimeline.tsx, ResourceUtilization.tsx   # benchmark cards
└── shared/                    # Horseshoe gauge, tooltips, color utils
```

The stack monitor itself lives with the workload-monitor cards (`web/src/components/cards/workload-monitor/LLMdStackMonitor.tsx`) because it shares the AI diagnosis and repair-loop machinery with the other workload monitors.

Data flows `kc-agent` -> kubectl proxy / Prometheus proxy -> hooks (`useStackDiscovery`, `useCachedLLMd`, `useCachedEPPStatus`, `useCachedModelEndpointHealth`, `usePrometheusMetrics`, `useBenchmarkData`, `useNightlyE2EData`) -> card components. Cards follow the console's cache-first `useCached*` contract so revisiting the dashboard shows instant data while a background refresh runs.

**To extend the suite**: add a card component in `web/src/components/cards/llmd/`, register it in `web/src/components/cards/cardRegistry.aiml.ts`, and follow the [console-marketplace contributing guide](https://github.com/kubestellar/console-marketplace) for shared presets.

---

## Community and Support

- **CNCF Slack**: `#kubestellar` (KubeStellar Console), llm-d community channels
- **GitHub Issues**: [github.com/kubestellar/console/issues](https://github.com/kubestellar/console/issues)
- **Hosted demo**: [console.kubestellar.io](https://console.kubestellar.io)

---

*KubeStellar Console is open source under Apache 2.0. KubeStellar is a [CNCF Sandbox project](https://kubestellar.io).*
