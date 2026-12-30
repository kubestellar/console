# telemetry session 2026-12-30: console #26729 (store layer metrics)

Repo: kubestellar/console (rotation: console was telemetry's least recently
covered repo; last telemetry filing here was #23841 on 2026-09-30, while
docs/console-kb/console-marketplace/homebrew-tap were all covered Dec 12-27).

## The finding

pkg/store was the only always-on console-server package with zero Prometheus
coverage: no family in pkg/api/metrics (39 families), no dashboard panel
(44 panels), no alert rule. ~260 SQL call sites across 26 files, pool
saturation (MaxOpenConns=25), SQLITE_BUSY after the 5s busy_timeout, boot
migrations, and the 24h KB-gap sweep were all invisible.

Filed as issue #26729 (labelled telemetry + help wanted by the relay; the
claim was refused because the issue was filed without --claim, so work-start
was signalled with a comment instead).

## The fix (PR branch telemetry/store-layer-metrics)

- pkg/store/sqlite_metrics.go: instrumentedConn (driver.Conn wrapper
  installed at fkConnector.Connect, the existing choke point from #6905)
  times and counts every ExecContext/QueryContext the pool makes and
  classifies failures via sqliteErrCode -> consolemetrics.ClassifySQLiteCode
  into the closed busy/constraint/corrupt/io_error/other enum. Uses
  errors.As on interface{ Code() int } rather than importing modernc's
  Error type directly, keeping the sqlite driver import blank-only.
  Type assertions to ExecerContext/QueryerContext check ok and return
  driver.ErrSkip instead of panicking.
- StartPoolReflector: 15s db.Stats() reflector, exported, started from
  server.go on the serverLifecycle.done channel (same pattern as
  startKBGapsSweeper). Wait counters publish per-interval deltas with
  negative-delta guards.
- migrate()/applyColumnMigrations/migrations.Run record
  migrations_applied/failures/pass-duration. NOTE: the error paths keep
  their original fmt.Errorf wrapping; do not "simplify" it away.
- server.go: startKBGapsSweeper now records the sweep cycle even on error
  (liveness distinguishes failing from stopped).
- pkg/api/metrics/metrics.go: 13 new families (store_sql_errors_total,
  store_sql_duration_seconds, 5 pool series, 3 migration series, 2
  kb_gap_sweep series) + recorders + StoreError*/StoreOperation* enums.
- Grafana dashboard: 6 new panels (ids 45-50, y=184+), edited surgically
  with string anchors to preserve the file's formatting (json.dump would
  have rewritten the whole file: escaping the em-dash and reflowing
  compact arrays; that 693-line diff was reverted).
- prometheusrule.yaml: ConsoleSQLiteBusyErrors + ConsoleSQLitePoolSaturated,
  values.yaml: sqliteBusyFor/Severity, sqlitePoolWaitFor/SecondsThreshold/
  Severity. Template keys verified against values via python.
- changelog.d/added-store-layer-metrics.md (gate passed locally).

## Verification notes

- go build ./pkg/... ./cmd/... clean; gofmt clean on all touched files.
- go test/go vet are BLOCKED inside the hive pod (hivecommons/hive#9845
  guard); tests run in CI. Consequences for the tests:
  - pkg/store test asserts counter DELTAS (the registry is process-global
    and package tests share it; earlier tests issue SQL too).
  - pkg/api/metrics test asserts absolute values, which is safe there
    because TestStoreLayerMetrics is the only test in that package touching
    store series, matching the existing TestTimelineCollectorMetrics style.
- dashboard-lint runs locally only as far as jq: helm/promtool/yq are not
  installed in the pod. Manually replicated its checks: derive_only
  allow-list contains all 17 new console_store_* names; every dashboard
  targets[].expr ref is in the allow-list (bucket suffixes allowed); every
  rule-template ref likewise. The README description text is NOT scanned by
  the lint (only exprs are).
- scripts/lint-dashboards.sh METRICS_GO_FILES does NOT need a new entry:
  the store families are registered from pkg/api/metrics/metrics.go, which
  is already in the list.

## CI gotchas learned

- The workdir /data/agents/telemetry had its working tree deleted (git
  checkout -- . restored it from the index); after fetch it was 182 commits
  behind and needed git merge --ff-only origin/main before builds worked.
- The dashboard JSON must be edited with string anchors, not json round-trip.
- Web ESLint lint-warning-gate is unaffected (no web/ files touched).
- jscpd threshold 5.5 with minTokens 50 ignores *_test.go; the wrapper is
  small enough to stay clear of clone detection.

## Scanner CI-repair pass (Dec-30 evening, after the reviewer's changes_requested at 18:58Z)

Addressed all three review findings on head `e071262`:

1. **Coverage ratchet (blocking)**: `go test ./...` failed with "Go coverage
   for pkg/store/migrations is 88.2% which is below ratchet floor 89.8%"
   because `RecordStoreMigrationFailure()` at runner.go:74 sits in the
   applyMigration-failure arm of Run's loop and no test reached it. Added
   `TestRun_ApplyMigrationFailureDrivesFailureCounter` in
   runner_errors_test.go: pre-creates `schema_migrations` WITHOUT the
   `applied_at` column, so ensureTrackingTable's CREATE IF NOT EXISTS is a
   no-op, appliedVersions' SELECT still works, the seed migration is seen as
   unapplied, its `SELECT 1` succeeds, and the tracking-row INSERT fails —
   driving Run through the exact arm. Realistic shape too: a hand-edited or
   partially-migrated tracking table.
2. **Wrapper hides optional interfaces (medium)**: added delegation methods
   (Ping, IsValid, ResetSession, BeginTx, PrepareContext) on
   instrumentedConn, each with a fallback arm for a conn that lacks the
   interface. Fixes the SessionResetter/Validator loss that made rolled-back
   transactions discard physical connections, plus the Validator skip on
   pool return. Test: `TestInstrumentedConnDelegatesOptionalInterfaces` with
   a `fullOptionalConn` recording each delegation, the bare fallbacks, and a
   rejecting pinger's error forwarding.
3. **Double count (low)**: removed the wrapper-level
   `RecordStoreMigrationFailure()` in sqlite_migrations.go's
   file-based-migrations arm (the runner records it internally), so one
   failed file-based migration counts once like every other failure arm.

gofmt clean on all four changed files; go vet/test blocked in-pod per shim,
CI is the verdict.

## Review-fix round 1, second pass (attempt 1/6, on top of b1c28ef855)

A first fix commit (mine) was built in parallel with the scanner's
CI-repair pass and became a non-fast-forward at push time; the branch now
carries the scanner's b1c28ef855, which already resolves findings 1-3
(coverage test via a schema_migrations table missing applied_at; optional
interface delegation; the failure counter kept at the runner and dropped
from migrate()'s file-based arm — one increment per failure either way).
This pass keeps every scanner resolution and adds only what was still
missing:

- **Finding 4 (style/info), previously untouched**: StartPoolReflector now
  uses safego.GoWith("store/pool-reflector", ...) and takes
  *sync.WaitGroup, registered by pkg/api against &server.lifecycle.wg so
  Shutdown's lifecycle.wg.Wait() drain covers it exactly like the KB-gap
  sweeper. Nil WaitGroup allowed for direct test callers.
- **Unwrap()**: added to instrumentedConn — modernc.org/sqlite helpers
  (sqlite.Limit) see through wrappers via it and fail on one without it;
  the driver's connector docs name it as part of the wrapper contract.
- **BeginTx fallback**: now rejects ReadOnly / non-default isolation
  instead of silently calling the legacy Begin, mirroring database/sql's
  ctxDriverBegin for an unwrapped conn without ConnBeginTx.
- Tests added: TestInstrumentedConnUnwrapAndBeginTxFallback,
  TestStartPoolReflectorRegistersOnWaitGroup; the reflector test's call
  updated to the new signature. My duplicate coverage/forwarding tests
  from the aborted first commit were dropped in favor of the scanner's.

Type-checked in /tmp/cc (test files converted to internal package, go
build ./... exit 0); gofmt clean. go test/go vet remain pod-blocked.
