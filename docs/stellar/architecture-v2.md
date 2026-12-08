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
| Auto-tend + autonomous solve narrative | Built (ingress repaired - §2, #25490) | `pkg/api/handlers/stellar/watches_eventprocessing.go`, `solver_autotrigger.go`, `pkg/stellar/solver/` |
| Action dispatch (5 types: Scale/RestartDeployment, DeletePod, CordonNode, DeleteCluster) | Built | `pkg/stellar/scheduler/dispatch.go` |
| Memory (SQLite FTS5 keyword search) | Built | `pkg/store/sqlite_stellar_memory.go` - no embeddings (the unwritten `MemoryEntry.Embedding` field was removed, #25495; the orphaned `embedding BLOB` column remains, read by no SELECT) |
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

**Event ingress (both designed paths repaired in #25490):**

- The agent now posts to the route the backend registers (`POST /api/stellar/events`) and authenticates with the shared `KC_AGENT_TOKEN` as a Bearer credential. The backend's auth middleware accepts that token on exactly this POST path, mapping it to the `kc-agent-service` service identity (constant-time compare, exact-path allow-list, POST-only), and the editor gate admits that identity explicitly - `IngestEvent` stores events under the `system` user either way, and system-user SSE events are already admin-only-audience, so no audience model changed. The 404/401 forward log level is Warn, not Debug, so the next route drift surfaces.
- `TimelineHandler.SetStellarEventSink` is called by production wiring (`setupStellarRoutes`): the 60-second collector now fans every collected event into `ProcessEvent`, so the LLM evaluator and auto-tend see the same events the timeline card surfaces.

Before #25490, the agent posted to a nonexistent `/api/stellar/events/ingest` (every forward 404'd at Debug level since May 2026), the forward sent no credentials, and the sink setter had zero production call sites - the only production event source was `syncTimelineNotifications` (10-minute lookback over stored timeline rows, substring severity heuristics, no LLM, no auto-tend, no solve).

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
- Threat-model row landed: Stellar is the sixth surface in `docs/security/SECURITY-AI.md`'s LLM-surface table, with the six threat categories walked for it and the autonomy boundary stated in place (closes review §3.3's finding; the GA-gate item itself stays open with the others below).

## 5. Configuration

Read at runtime: `STELLAR_DEFAULT_PROVIDER`, `STELLAR_DEFAULT_MODEL`, `STELLAR_FALLBACK_PROVIDER`, `STELLAR_ENCRYPTION_KEY`, `STELLAR_OLLAMA_ALLOWED_CIDRS`, `STELLAR_OLLAMA_SCANNER`, `STELLAR_DIGEST_HOUR`, `STELLAR_QUIET_START`, `STELLAR_QUIET_END`, `STELLAR_DISABLE_AUTOFIX`, `OLLAMA_BASE_URL`. `.env.example`'s `STELLAR_WATCHER_INTERVAL` was dead (no reader) and was removed from `.env.example` and this README table on 2026-12-08 (#25495's PR). The Helm chart sets `STELLAR_DISABLE_AUTOFIX=1` when `stellar.disableAutoFix` is true (#25493).

## 6. Roadmap note

The "Stellar subsystem GA" milestone (tracking #17757, added by #17763) was lost from `ROADMAP.md` during the June 2026 roadmap rewrites, and #17757 was closed "not planned." The GA criteria proposed in the architecture review: working production event ingress (both paths), the `SECURITY-AI.md` threat-model row, policy fields enforced or removed, and an E2E test exercising agent → backend → notification → solve without test-only injection.
