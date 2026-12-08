# Stellar Architecture v2 (As-Built)

> Status: **describes what exists** at `origin/main` `b67e3a2b1` (2026-12-07). This file is the honest map; [`architecture.md`](./architecture.md) is the original 2026-05 design sketch kept for history - where the two disagree, **this file and the code win**.
> Decision context and defect list: [`docs/plans/STELLAR-ARCHITECTURE-REVIEW.md`](../plans/STELLAR-ARCHITECTURE-REVIEW.md)

Stellar is the console's **embedded AI operations assistant**: a single-process, SQLite-backed, per-user subsystem inside the Go backend. It watches cluster events, evaluates them with the user's configured LLM, narrates an autonomous solve attempt, and can execute a narrow allowlist of remediation actions. It is not a separate service, has no CRDs applied at runtime, and runs no controller.

## 1. What is actually built

| Subsystem | Status | Code |
| --- | --- | --- |
| HTTP API (49 routes under `/api/stellar/*`) | Built | `pkg/api/route_group_stellar.go` |
| Persistence (15 `stellar_*` SQLite tables) | Built | `pkg/store/sqlite_stellar*.go`, migrations in `sqlite_migrations_core.go` / `sqlite_migrations_columns.go` |
| LLM providers (19; per-user configs, AES-256-GCM key encryption) | Built | `pkg/stellar/providers/` |
| Event evaluation (LLM + rule fallback) | Built | `pkg/stellar/evaluator.go` |
| Auto-tend + autonomous solve narrative | Built (ingress broken - §3) | `pkg/api/handlers/stellar/watches_eventprocessing.go`, `solver_autotrigger.go`, `pkg/stellar/solver/` |
| Action dispatch (5 types: Scale/RestartDeployment, DeletePod, CordonNode, DeleteCluster) | Built | `pkg/stellar/scheduler/dispatch.go` |
| Memory (SQLite FTS5 keyword search) | Built | `pkg/store/sqlite_stellar_memory.go` - no embeddings; `MemoryEntry.Embedding` is unwritten |
| Frontend (`/stellar` page, rail, SSE client, mission bridge, audit) | Built | `web/src/components/stellar/`, `web/src/hooks/useStellarSource.ts` |
| Background workers (due-task reminders, stale-approval sweep, daily digest) | Built | `pkg/api/handlers/stellar/workers.go`, `solver_workers.go` |
| Mission Operator (CRD reconciliation) | **Not built** - `crds-v1alpha1.yaml` is reference only | - |
| Event Gateway, Tool Runtime, semantic/vector memory, health-scored provider chains | **Not built** | - |

The v1 sketch's `RuntimeProvider` interface (Stream, SupportsTools) does not exist; the real contract is `providers.Provider` = `Generate` / `Name` / `Health` / `SupportsStreaming` (`pkg/stellar/providers/provider.go`).

## 2. The event pipeline (and its known break)

Intended flow:

```
K8s Warning event
  ├─ kc-agent /events/stream SSE → forwardEventToStellar → POST /api/stellar/events
  └─ timeline collector (60s poll) → SetStellarEventSink → ProcessEvent
→ ProcessEvent: evaluator (LLM, rule fallback) decides show/severity/action
→ notification row + audience-scoped SSE broadcast
→ non-critical, first occurrence, RestartDeployment → auto-execute (status "approved")
→ recurring / other types → pending_approval card
→ critical → solve narrative → safe fix (RestartDeployment) or mission trigger
   → frontend bridge runs Mission Control mission → POST /solve/:id/complete
```

**Known-broken in production (see the review, §3.1-3.2):**

- The agent posts to `/api/stellar/events/ingest`; the route is `/api/stellar/events`. Every forward 404s (logged at Debug). The forward also sends no credentials, and the route requires editor role - a path fix alone yields 401s.
- `TimelineHandler.SetStellarEventSink` is defined but never called by production wiring, so the collector path is dead too.

Until either is fixed, the only production event source is `syncTimelineNotifications` (10-minute lookback over stored timeline rows, substring severity heuristics, no LLM, no auto-tend, no solve).

## 3. Autonomy boundary (the security-relevant contract)

Two constants plus one kill switch are the entire policy surface (`solver_autotrigger.go`, `watches_eventprocessing.go`):

- `safeAutoActions` - only `RestartDeployment` may be auto-dispatched.
- `AutoSolveCooldown` - 5 minutes between solve attempts per workload.
- `STELLAR_DISABLE_AUTOFIX` - the operator kill switch (#25493): any of `1`/`true`/`yes`/`on` (case-insensitive) demotes every autonomy arm - the STEP 6 auto-execute becomes `pending_approval`, the `autoExecuteAction` autonomy arm re-checks the switch itself so no call path can dispatch past it, and the autonomous solve narrative escalates for manual resolution instead of dispatching the deterministic fix or the AI mission. Exposed in the Helm chart as `stellar.disableAutoFix`. Unset keeps autonomous behavior enabled.

Auto-execute conditions (`watches_eventprocessing.go` STEP 6): evaluator recommended an action AND event is non-critical AND first occurrence AND the kill switch unset (recurring or kill switch demotes to `pending_approval`). The stored-but-unread policy fields (`ProactiveMode`, `providerPolicy`, `memoryScope`, `executionMode`, `NextRunAt`, cron `Schedule`) were **removed** from the API and persistence in #25492: they formed a false control surface, and per-field enforcement is separable feature work to be re-added with its enforcement when wanted.

## 4. Security posture (as verified 2026-12-07)

- Prompt-injection hygiene: `sanitize.PromptString` + `sanitizeEventField` on all user/event text entering LLM prompts.
- SSE audience scoping since #16921: events resolve per-user audience; system-user events are admin-only.
- `IngestEvent` requires editor-or-admin (#16709 fix).
- Provider base URLs: https-only (cloud), CIDR allowlist (Ollama), internal-hostname blocklist, resolved-IP SSRF checks.
- API keys: AES-256-GCM at rest via `STELLAR_ENCRYPTION_KEY`; masked in responses.
- **Gap:** Stellar is absent from `docs/security/SECURITY-AI.md`'s LLM-surface table (review §3.3).

## 5. Configuration

Read at runtime: `STELLAR_DEFAULT_PROVIDER`, `STELLAR_DEFAULT_MODEL`, `STELLAR_FALLBACK_PROVIDER`, `STELLAR_ENCRYPTION_KEY`, `STELLAR_OLLAMA_ALLOWED_CIDRS`, `STELLAR_OLLAMA_SCANNER`, `STELLAR_DIGEST_HOUR`, `STELLAR_QUIET_START`, `STELLAR_QUIET_END`, `STELLAR_DISABLE_AUTOFIX`, `OLLAMA_BASE_URL`. `.env.example`'s `STELLAR_WATCHER_INTERVAL` is dead (no reader). The Helm chart sets `STELLAR_DISABLE_AUTOFIX=1` when `stellar.disableAutoFix` is true (#25493).

## 6. Roadmap note

The "Stellar subsystem GA" milestone (tracking #17757, added by #17763) was lost from `ROADMAP.md` during the June 2026 roadmap rewrites, and #17757 was closed "not planned." The GA criteria proposed in the architecture review: working production event ingress (both paths), the `SECURITY-AI.md` threat-model row, policy fields enforced or removed, and an E2E test exercising agent → backend → notification → solve without test-only injection.
