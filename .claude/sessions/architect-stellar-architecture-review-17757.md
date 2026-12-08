# Session notes: architect/stellar-architecture-review-17757 (PR #25481)

- Reviewed the Stellar subsystem at `b67e3a2b1`, rebased and re-verified on `daee74d3d`.
- Deliverables: `docs/plans/STELLAR-ARCHITECTURE-REVIEW.md`, `docs/stellar/architecture-v2.md`, docs/README.md index rows, changelog.d fragment.
- Findings verified in source, each with a reproduction command in the review's appendix:
  - agent event forward posts to `/api/stellar/events/ingest`; route is `/api/stellar/events`; no credentials on the forward (404 loop since May, would be 401 after a path-only fix).
  - `TimelineHandler.SetStellarEventSink` has no production call site; both designed event ingress paths are dead.
  - Stellar missing from `SECURITY-AI.md` LLM-surface table.
  - `providerPolicy`, `memoryScope`, `ProactiveMode`, `NextRunAt`, cron `Schedule` persisted but never read.
  - No autonomy kill switch; `safeAutoActions` (RestartDeployment only) + `AutoSolveCooldown` (5m) are the whole policy surface.
  - `pkg/services/stellar/service.go` (508 lines) has zero non-test consumers and duplicates the handler constants. (Deleted 2026-12-08 by #25494's PR.)
  - `STELLAR_WATCHER_INTERVAL` documented in `.env.example`, read by nothing. (Removed from `.env.example` 2026-12-08 by #25495's PR.)
  - `MemoryEntry.Embedding` has no writer. (Field removed 2026-12-08 by #25495's PR; sqlite column stays, orphaned both ways.)
- Not filed as issues yet: the review PR is the evidence carrier; successor issues for each defect are the maintainers' call once the review lands.
