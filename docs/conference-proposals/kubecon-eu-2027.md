# KubeCon + CloudNativeCon Europe 2027 — Session Proposal Draft

> *Draft for review and submission — submission tracked in issue #25315*
> *KubeCon + CloudNativeCon Europe 2027, Barcelona, 15-18 March 2027. The main-program CFP closed 11 October 2026 at 23:59 CEST (notifications 7 December 2026, schedule announcement 9 December 2026), so this draft's realistic targets are the KubeCon NA 2027 main program (CFP not yet open) or a co-located event with a live window — verified against events.linuxfoundation.org/kubecon-cloudnativecon-europe/program/cfp/ on 2026-12-06.*
> *Replaces the v0.3-era framing of `kubecon-na-2025.md`, which predates the v0.4 AI-native observability work.*

---

## Option A: 30-Minute Talk (Primary Submission)

### Title
**"AI-Native Observability: Watching LLM Serving, Change Streams, and Agents on Kubernetes"**

### Abstract (under 600 words)

AI workloads on Kubernetes have an observability problem that predates the model: inference serving stacks are multi-component (routers, endpoints, autoscalers, caches), change-data-capture pipelines fan out across sources and reactions, and the agents meant to operate all of it are themselves workloads nobody is watching. Each layer grows its own tooling, and the operator context-switches between them to answer one question: is the AI stack healthy, and why.

KubeStellar Console v0.4 (released December 2026) approaches this with an open-source, browser-based dashboard built around three card suites:

1. **llm-d inference serving** — EPP routing decisions, model endpoint health, autoscaler status, and KV-cache behavior for disaggregated serving topologies, with hardware leaderboards grounding the performance conversation in the GPUs the workloads actually run on (47 card-suite files, `web/src/components/cards/llmd/`).
2. **Drasi reactive pipelines** — continuous queries, sources, and reactions across Drasi deployment modes, drawn as a reactive-graph canvas with pipeline configuration modals (`web/src/components/cards/drasi/`).
3. **kagent/kagenti agent lifecycle** — agent inventories and status through MCP-compatible interfaces, so the console watching the workloads can also watch the agents operating on them.

In this talk, we will walk through:

- The architecture: a cache-first card system (SQLite WASM in a Web Worker plus stale-while-revalidate) that aggregates multi-cluster state without hammering cluster API servers, and a card model where every third-party integration is a self-contained React component with demo-data fallback
- The AI mission system: guided installs defined as versioned kc-mission-v1 documents that an LLM-backed local agent can execute against a real cluster, including error recovery and verification
- What "tested nightly" means for a project like this: a nightly 8-guide matrix on OpenShift with per-guide status reporting, where one guide (workload-variant-autoscaler) is exercised end-to-end and the other seven run scaffold-level checks while their full implementations mature — an honest look at incremental test coverage, not a finished matrix
- The demo: the released v0.4.0 product, evaluated zero-install at console.kubestellar.io, then connected to real clusters via the local agent

**What attendees will take away:**
- A reusable pattern for cache-first multi-cluster observability UIs that treat each data source as a composable card
- A concrete design for agent-operated installs: missions as versioned YAML, verification as part of the workflow, not an afterthought
- How a nightly E2E matrix (one guide exercised end-to-end, seven maturing at scaffold level) changes what a demo can promise, because the demo path is the tested path
- How to contribute a card for their own CNCF project through the console marketplace

### Session Format
30 minutes + 5 min Q&A

### Track
AI + Kubernetes / Observability (cross-track submission recommended)

### Speaker Bio Template

> *[Speaker Name]* is a [role] at [org] and a contributor to the KubeStellar project. They work on [relevant area] and can be reached at [contact].*

---

## Option B: Lightning Talk (5 Minutes)

### Title
**"Who Watches the AI Workloads? An Open Dashboard for LLM Serving on Kubernetes"**

### Abstract (under 200 words)

Your inference stack is five components in three namespaces, and your change-data pipeline is another four. KubeStellar Console v0.4 puts llm-d serving (routing, endpoint health, autoscaling, KV-cache, hardware leaderboards), Drasi reactive pipelines, and the kagent agents operating them into one browser view, across clusters, with demo data built in.

Five minutes, one live URL: console.kubestellar.io, zero install. Then the 60-second path to pointing it at your own clusters.

### Session Format
Lightning talk, 5 minutes

---

## Option C: Co-Presentation with llm-d or Drasi (30 Minutes)

### Title
**"From Serving to Seeing: llm-d and an Open Console for Inference Observability"** *(or the Drasi equivalent)*

### Abstract (under 600 words)

A serving project and a console project, one workflow. The serving side explains disaggregated inference and what operators need to see; the console side shows the same systems rendered as cards: EPP routing, endpoint health, autoscaler status, KV-cache behavior, hardware leaderboards. Both halves are already in a numbered release, backed by a nightly E2E matrix whose depth is reported per guide (the workload-variant-autoscaler guide end-to-end, the rest at scaffold level while they mature), so the demo claims only what the tests actually verify.

We close with the contribution path: the console marketplace accepts cards for CNCF projects, and the install-mission system gives every project a guided on-ramp.

### Session Format
30 minutes + 5 min Q&A (requires a confirmed co-presenter from the partner project; both llm-d and Drasi already appear in the console's adopters list with public engagement threads)

---

## Submission Checklist

- [x] Verify the official KubeCon Europe 2027 CFP dates and submission URL on the CNCF events page — done 2026-12-06: the main-program CFP **closed 11 October 2026** (notifications 7 December 2026, schedule 9 December 2026). The only co-located CFP still open at verification time was OpenShellCon (opened 4 December 2026, closes 4 January 2027 at 23:59 CET). Next main-program window: KubeCon NA 2027, CFP not yet open.
- [ ] Select primary abstract (Option A recommended)
- [ ] Identify and confirm speaker(s)
- [ ] Prepare demo environment (console.kubestellar.io is sufficient for Options A and B; self-hosted for agent-connected demos)
- [ ] For Option C: contact llm-d or Drasi maintainers through their public engagement threads (see ADOPTERS.md) or CNCF Slack
- [ ] Submit through the official CFP process once a window is open (see the verification note above for which windows remain)
- [ ] Share submission confirmation in issue #25315

