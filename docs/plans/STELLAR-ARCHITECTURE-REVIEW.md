# Stellar Architecture Review - Truth Audit and GA Decision

> Status: architecture review (documents the as-built subsystem; no code change)
> Reviewed at: `origin/main` `b67e3a2b1` (2026-12-07)
> Supersedes the status claims in [`docs/stellar/architecture.md`](../stellar/architecture.md) - that file is the 2026-05 design sketch, not the as-built system; a corrected companion lives beside it as `architecture-v2.md`
> History: the Stellar GA milestone was added to `ROADMAP.md` in #17763 (June 2026, tracking #17757), then dropped in the June 20-25 roadmap churn. #17757 was closed "not planned - requires human roadmap decision." This review supplies the missing decision input.

---

## Why this review exists

Three documents currently describe Stellar, and they disagree:

| Source | Says | Reality |
| --- | --- | --- |
| `docs/stellar/architecture.md` | "Stellar Core, Mission Operator, Event Gateway, Memory Service, Tool Runtime, Provider Router" as runtime components | No operator, no gateway, no tool runtime, no memory service exist. Two of its six components are built; four are design prose. |
| `ROADMAP.md` | (nothing - the GA milestone line was lost in the June 2026 roadmap rewrite) | A ~21,000-line subsystem with 15 SQLite tables, 49 routes, and 114 test files ships in every build with no roadmap position, no graduation criteria, and no documented decision. |
| `docs/security/SECURITY-AI.md` | Lists five LLM surfaces | Stellar is a sixth - and the largest in-process one (LLM output can auto-dispatch a `RestartDeployment` against a cluster). It is absent from the threat model. *(Addressed: the table now lists six surfaces with Stellar's categories walked; see the resolution note on §3.3.)* |

The gap is not cosmetic. An evaluator, a security reviewer, or a new contributor reading the docs concludes Stellar is either a finished multi-service runtime or a nonexistent experiment. Neither is true, and the difference between the two wrong answers hides real defects (see §3) and real strengths (see §2).

---

## 1. What Stellar actually is (as built, at `b67e3a2b1`)

A **single-process, SQLite-backed, per-user AI operations assistant** embedded in the Go backend. No separate services, no CRDs applied at runtime, no controller-runtime anywhere (`go.mod` has no such dependency; `cmd/` builds `console`, `kc-agent`, `watcher` only).

**Measured footprint** (each number names its mechanical source):

| Dimension | Count | Source |
| --- | --- | --- |
| HTTP routes under `/api/stellar/*` | 49 | `pkg/api/route_group_stellar.go` |
| SQLite tables prefixed `stellar_` | 15 | `CREATE TABLE IF NOT EXISTS stellar_*` in `pkg/store/sqlite_migrations_core.go` + `sqlite_migrations_columns.go` |
| Store interface methods | 95 | `pkg/store/store_stellar_interfaces.go` |
| Go source (non-test) | ~9,100 lines / 47 files | `pkg/stellar/**` + `pkg/api/handlers/stellar/**` |
| Go tests | ~17,200 lines / 64 files | same trees, `*_test.go` |
| Frontend components + libs | 57 non-test files, ~8,800 lines | `web/src/components/stellar/**` |
| Frontend tests | 50 files | same tree, `*.test.ts(x)` |
| Supported LLM providers | 19 (ollama, openai, anthropic, groq, openrouter, together, llamacpp, lm-studio, localai, vllm, rhaiis, ramalama, claude-desktop, google-ag, goose, codex, gemini, …) | `ProviderDefaults` in `pkg/stellar/providers/openai_compat.go` |
| Orphaned parallel layer | 508-line `pkg/services/stellar/service.go` — removed by #25494's PR | see §3.6 |

**Component map, honest version:**

| `architecture.md` name | As-built reality |
| --- | --- |
| Stellar Core | The `stellar.Handler` + background workers inside the console process (`pkg/api/handlers/stellar/`), started by `stellarRouteGroup.startWorkers` |
| Mission Operator | **Not built.** `docs/stellar/crds-v1alpha1.yaml` is a reference manifest; no code reconciles it |
| Event Gateway | **Partially, differently.** Events arrive via `POST /api/stellar/events` (editor-role gated) and via the ops timeline collector's `stellarSink` fan-out hook - but see §3.1/§3.2 for why both paths are broken/unwired in production |
| Memory Service | **SQLite FTS5 only.** `stellar_memory_entries` + `stellar_memory_fts` (keyword search, `MATCH`); the `Embedding []byte` field on the type is written by nothing - no vector path exists |
| Tool Runtime | **Not built.** `scheduler.Dispatch` supports exactly five action types: `ScaleDeployment`, `RestartDeployment`, `DeletePod`, `CordonNode`, `DeleteCluster` (`pkg/stellar/scheduler/dispatch.go`) |
| Provider Router | **Partially.** 19 providers resolve per-user with AES-256-GCM-encrypted keys (`STELLAR_ENCRYPTION_KEY`); failover is one env-var fallback (`STELLAR_FALLBACK_PROVIDER`) on the Ask path only - no health-scored chains |
| Console Integration | **Built and substantial.** `/stellar` route, 57-component frontend, SSE stream, StellarSidebar rail, mission bridge into Mission Control, activity log, audit page |

**The autonomous loop, as it actually runs** (this is the subsystem's core value and its core risk):

```
K8s Warning event
  → (intended) kc-agent forwards to backend            [BROKEN - §3.1]
  → (intended) timeline collector fans out to Stellar  [UNWIRED - §3.2]
  → ProcessEvent: evaluator asks the user's LLM "show/hide? severity? action?"
      with rule-based fallback (pkg/stellar/evaluator.go)
  → notification stored + SSE broadcast (audience-scoped since #16921)
  → non-critical + first occurrence + RestartDeployment recommended:
      AUTO-EXECUTED as status "approved", CreatedBy "stellar"
      (pkg/api/handlers/stellar/watches_eventprocessing.go autoExecuteAction)
  → recurring, or other action types: queued pending_approval
  → critical: autoTriggerSolve narrative (investigating → root_cause → solving)
      → Phase 3a: safe deterministic fix (safeAutoActions = RestartDeployment only)
      → Phase 3b: mission trigger → frontend StellarMissionBridge →
         Mission Control run → POST /solve/:id/complete closes the card
```

Two named constants govern the autonomy boundary: `safeAutoActions` (only `RestartDeployment`) and `AutoSolveCooldown` (5 minutes per workload). These are the entire policy surface - there is no per-user or per-cluster autonomy setting today (`ProactiveMode` exists on preferences but `autoTriggerSolve` does not read it; see §3.4).

---

## 2. What is genuinely good

Reviewed against the repo's own standards (`CLAUDE.md`, `docs/security/SECURITY-AI.md`, change-classification tiers), these hold up:

1. **Test density far above repo average.** 64 Go test files against 47 source files (~1.9:1), including the exact risky paths: auto-trigger solve, remediation dispatch, catch-up payload contracts, SSE audience scoping. The subsystem's test-first culture post-#18491 is real.
2. **The prompt-injection hygiene is the repo's best.** `sanitize.PromptString` neutralizes newlines/fences/role-markers before LLM interpolation; `sanitizeEventField` truncates and flattens event fields in the evaluator prompt (CWE-77 note in-source). `SECURITY-AI.md` *recommends* this pattern for the GA4 workflow; Stellar already implements it.
3. **The 2026-06 security fixes landed and stuck.** #16708 (SSE cross-user broadcast) and #16709/#16815 (event injection) are verifiably closed by code: `broadcastToClients` resolves audience per event and gates system-user events to admins; `IngestEvent` runs `RequireEditorOrAdmin`.
4. **SSRF posture on user-supplied provider URLs is defense-in-depth.** `validateStellarProviderBaseURL`: https-only for cloud providers, CIDR allowlist for Ollama, hostname blocklist (`.internal`, `.local`, `metadata.google.internal`), DNS resolution + `ssrf.IsBlockedIP` on every resolved IP.
5. **Provider keys never touch disk in plaintext.** AES-256-GCM via the shared `pkg/cryptoutil` primitive, masked in API responses.
6. **Observability was retrofitted properly.** Bounded-cardinality Prometheus metrics for provider calls, scheduler, watcher, and observer loops (#23275, #23842, #24040, #24210), with the cardinality threat from user-supplied provider names explicitly reasoned about in-source.
7. **Goroutine hygiene.** Every background loop goes through `safego.GoWith` with a name; the agent forward path is semaphore-bounded with timeout-drop.

This is not prototype code. It is production-shaped code carrying a prototype's documentation.

---

## 3. Defects found (each verified against source)

Severity follows `docs/change-classification.md` tiers. §3.1-3.2 are **functional breaks of the subsystem's headline feature**; §3.3-3.5 are governance/security gaps; §3.6-3.8 are dead weight.

### 3.1 kc-agent posts events to a route that does not exist - CRITICAL (functional)

`pkg/agent/server_events_stream.go:253` forwards every Warning event to:

```
POST {BACKEND_URL}/api/stellar/events/ingest
```

The backend registers (`route_group_stellar.go:91`):

```
api.Post("/stellar/events", …)   // mounted under app.Group("/api")
```

There is no `/api/stellar/events/ingest` route - `git grep` across `pkg/` confirms zero handlers for that path. Every forwarded event 404s. The agent logs it at Debug level (`"stellar: failed to forward event to backend"`), so nothing surfaces.

Three compounding facts: (a) the path mismatch has existed since May 2026 (#13816 era) with no issue filed - the dedupe/queue machinery downstream of it has plausibly never run in a real deployment; (b) even on the correct path, the forward sends **no Authorization header and no cookie**, and the route sits behind `jwtAuth` + `RequireEditorOrAdmin` - it would 401; (c) the tests for `IngestEvent` register the handler at the *correct* path (`/api/stellar/events`, `observations_test.go:253`), so the green suite masks the production mismatch. **Fix requires both the path and an agent-token auth story; a one-line path change alone produces a 401 loop instead of a 404 loop.**

### 3.2 The timeline→Stellar fan-out is defined but never wired - CRITICAL (functional)

`TimelineHandler.SetStellarEventSink` (`pkg/api/handlers/ops/timeline.go:97`) exists precisely so the 60-second event collector can feed Stellar - the source comment says "Without this hop, Stellar was blind to anything except the test ingest endpoint." `git grep SetStellarEventSink` across all of `pkg/api` finds the definition and its unit test, and **zero production call sites** (it has been unwired since it was extracted in #23709; it was never called before that either). `routes_integrations.go:22` constructs the timeline handler and starts the collector without setting the sink.

Net effect of §3.1 + §3.2: **both designed ingestion paths into Stellar's event pipeline are dead in production.** The only events that reach `ProcessEvent` in a real deployment come from `syncTimelineNotifications` (`workers.go:100`), a 10-minute-lookback poll that converts already-stored timeline rows into notifications using substring heuristics (`reason contains "failed" or "crash"`), bypassing the LLM evaluator, the auto-tend policy, and the solve narrative entirely. In other words: **the autonomous-remediation subsystem demonstrably cannot trigger autonomously today.** It works in demos and tests because both inject events directly through `IngestEvent`.

### 3.3 The subsystem is missing from the AI threat model - HIGH (security governance)

`docs/security/SECURITY-AI.md` declares "the console codebase touches LLM capabilities in five places. This is the complete list as of the document's last update - if you are reviewing a PR that adds a new LLM surface, please update this table." Stellar is a sixth surface and the most privileged one: its evaluator output (`recommended_action.type`) feeds a switch that can auto-execute `RestartDeployment` against a cluster with `CreatedBy: "stellar"`, and its Ask path sends cluster operational state + memory entries to the user-chosen LLM provider. None of the six documented threat categories have been walked for this surface. Given §2's findings the exposure is likely well-mitigated in code, but the threat model's own completeness contract is violated.

**Resolution status:** addressed - `SECURITY-AI.md` now lists Stellar as the sixth surface and walks all six threat categories for it, including the autonomy boundary (the two constants in `solver_autotrigger.go` and the STEP 6 auto-execute conditions). The other §3 findings stand.

### 3.4 Stored-but-unenforced policy fields present a false control surface - HIGH (governance)

The API accepts and persists, on missions and preferences: `providerPolicy` (local-only / cloud-only / hybrid), `memoryScope`, `executionMode`, `ProactiveMode`, `NextRunAt`, and cron `Schedule`. Verified consumers at runtime: **none.** `git grep` for `ProviderPolicy` outside persistence finds only the default-assignment; `ProactiveMode` is never read by `autoTriggerSolve` or the observer; `NextRunAt` is copied forward on update and never compared to a clock (there is no "scheduled mission firer" - the `workers.go` comment even reserves the slot). A user who sets `providerPolicy: local-only` reasonably believes no cloud provider will be called; the Ask path resolves providers without consulting the field. Either enforce these fields or stop persisting them - the current state is a UI promise the backend does not keep.

### 3.5 Autonomous mutation with no operator opt-out switch - MEDIUM (operational risk)

The auto-execute decision tree (`watches_eventprocessing.go` STEP 6) is: non-critical + first occurrence + evaluator recommended `RestartDeployment` → execute immediately as `approved`. Gating that does *not* exist: any env-var kill switch (no `STELLAR_DISABLE_AUTOFIX` is read anywhere), any deployment-mode check (Helm chart sets none of the nine `STELLAR_*` env vars), any per-user preference (§3.4). For a fleet operator evaluating the console, "an LLM evaluation can restart my deployments and the only brakes are an allowlist of one action type and a 5-minute cooldown" is a fact they can only learn by reading this source. It must be a documented, switchable fact.

### 3.6 A 508-line orphaned service layer - LOW (dead weight, confusion cost)

`pkg/services/stellar/service.go` (plus ~1,300 lines of tests) was extracted in #17697 "so handlers delegate to this service" - and no handler ever did. Zero non-test imports exist. Worse, it duplicates the handler layer's entire constant set (`MaxListLimit`, `AllowedTriggerTypes`, …) in parallel, so every future limit change must be made twice or the copies silently diverge. Delete it or wire it; the current state taxes every contributor who greps for a constant and finds two.

**Resolved (2026-12-08):** deleted, source and tests, in #25494's PR (`arch/remove-stellar-service-layer`) - deletion, not wiring, per the issue's decision; the ratchet line and this audit note were updated in the same change.

### 3.7 Dead documented env var - LOW

`.env.example:99` documents `STELLAR_WATCHER_INTERVAL=30s`. No code reads it (`git grep STELLAR_WATCHER_INTERVAL pkg/ cmd/` → nothing; the watcher takes a hardcoded default). An operator tuning it changes nothing.

**Resolved (2026-12-08):** the documented block was removed from `.env.example` in #25495's PR; the knob remains un-wired, which is the ingress-repair issue's territory (#25490), not a config-surface one.

### 3.8 `Embedding` field and the semantic-memory claim - LOW

`MemoryEntry.Embedding []byte` is dead (no writer). Combined with §1's table, the docs' "Semantic memory: embeddings for similarity recall" line describes hardware that does not exist. The field should be removed or the feature built; keeping it implies a data path to reviewers.

**Resolved (2026-12-08):** the field was removed from `MemoryEntry` in #25495's PR. The `embedding BLOB` SQLite column stays (dropping a column in SQLite is a table-rebuild migration not worth the churn for a BLOB nobody reads); it is now write-orphaned *and* read-orphaned, and the store's SELECT statements never referenced it.

---

## 4. Architecture assessment

**The embedded single-process design is the right one and should be kept.** The `architecture.md` sketch (operator + CRDs + separate memory service) would add three failure domains and a CRD surface to a subsystem whose entire state is per-user SQLite rows. Nothing in the as-built feature set - notifications, solves, watches, memory, actions - needs cross-process coordination. The one place the sketch is right and the code is wrong is *event ingestion* (§3.1/3.2): an embedded subsystem still needs at least one working ingress.

**Where the architecture genuinely needs work, in priority order:**

1. **Ingress repair** (§3.1, §3.2). Until an event reaches `ProcessEvent` through a production path, every downstream capability - evaluator, auto-tend, solve narrative - is unreachable code in production. This is the single highest-leverage fix in the subsystem.
2. **Policy honesty** (§3.4, §3.5). Enforce or remove the stored policy fields; add an autonomy kill switch and document the auto-execute boundary in `SECURITY-AI.md` alongside the threat-model row.
3. **Debt removal** (§3.6-3.8). Small, but each one actively misleads.

**The GA question this review was asked to inform (#17757):** the subsystem is not GA-ready, and the blocker is not feature count - it is that the headline feature has no working production ingress (§3.1/3.2) and the autonomy boundary is undocumented and unswitchable (§3.4/3.5). A credible GA gate is: both ingestion paths verifiably delivering events in a deployed environment; the threat-model row added; the policy fields enforced or gone; an E2E test that exercises agent → backend → notification → solve without test-only injection. Feature work (operator, vector memory, provider chains) is explicitly *not* required for GA and should stay out of the gate.

---

## 5. Verification appendix

Every claim above was checked against `b67e3a2b1` with the named source file. Reproduction one-liners:

```bash
# §3.1 route mismatch
git grep -n "events/ingest" -- pkg/agent            # the only hit is the writer
git grep -n '"/stellar/events"' -- pkg/api          # the only hit is the route
# §3.2 sink never wired
git grep -n "SetStellarEventSink" -- pkg/api | grep -v _test   # definition only
# §3.4 policy fields unconsumed
git grep -n "ProviderPolicy" -- pkg/ | grep -v -e _test -e sqlite -e service.go
# §3.5 no kill switch
git grep -n "STELLAR_DISABLE" -- pkg/ cmd/          # empty
# §3.7 dead env var
git grep -n "STELLAR_WATCHER_INTERVAL" -- pkg/ cmd/ # empty vs .env.example:99
# §3.6 orphaned service layer
git grep -rn "services/stellar" -- pkg/ cmd/ | grep -v _test  # empty
```

Subsystem metrics in §1 were counted mechanically (file walks + `grep -c`) on the same commit.
