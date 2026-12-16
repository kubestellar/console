# telemetry session 2026-12-16: console #25985 (kc prediction metrics dead instrumentation)

Repo: kubestellar/console (rotation: console was telemetry's least
recently covered repo, last telemetry filing Dec 15 #25924; docs got
the Dec 16 18:23Z filing #8037, console-marketplace Dec 16 13:04).

## The finding

The kc-agent's prediction metrics family in
pkg/agent/workers/prediction_metrics.go (kc_predictions_total,
kc_predictions_active, kc_prediction_feedback_total,
kc_ai_analysis_duration_seconds, kc_ai_analysis_errors_total) has been
registered and served at the agent's /metrics endpoint since Feb 2026
(PR #537), but NO production code ever called its recorders.
Verified: RecordPrediction/RecordFeedback/RecordAnalysisDuration/
RecordAnalysisError/SetActivePredictions have zero non-test callers;
runAnalysis only slog-logs; the /predictions/feedback handler 200s
without recording. Every series read zero since landing.

Second defect in the same file: allowedCategories
(performance/cost/reliability/...) and allowedSeverities
(critical/high/medium/low/info) match NOTHING the analysis prompt can
emit (prompt asks pod-crash|resource-trend|capacity-risk|anomaly and
warning|critical) - so even wired, every prediction collapsed onto
"other". RecordPrediction/RecordAnalysisError accepted fully
unsanitized strings (unbounded cardinality risk).

## The fix (PR #25985, branch telemetry/kc-prediction-metrics-live-wiring)

- runAnalysis records filtered predictions on the counter + gauge,
  times each provider call, classifies failures into a CLOSED error
  kind enum (provider/parse/timeout/unknown) via an analysisParseError
  sentinel and errors.Is ordering (timeout first) - the shape
  kubestellar-mcp's metrics.ErrorKind uses. Never message-text.
- parseAIPredictions returns &analysisParseError{cause} instead of
  fmt.Errorf (nil-JSON and decode arms).
- /predictions/feedback records PredictionFeedbackTotal (exported,
  matching pkg/agent/providers/metrics.go's exported-counter pattern)
  with FeedbackProviderUnspecified ("unspecified") as provider label.
- Label sets fixed to the prompt taxonomy, the registry's provider
  names (InitializeProviders + ProviderKey* constants), the handler's
  accurate|inaccurate. All recorders sanitize at the boundary +
  recordInit() so first event can't precede registration.

## CI gotchas (three pushes, all green at the end)

1. First push: 3 test failures. (a) RecordFeedback sanitized
   "unspecified" to "other" (not in allowedProviders) - fixed by
   special-casing the constant; it is deliberately not a registry
   name. (b) The workers package shares ONE global Prometheus registry
   across tests, so before/after deltas on series other tests touched
   were order-dependent; gauge is SET not incremented; histogram
   series pre-existed from TestPredictionMetrics. Fixed with unique
   label sets (gemini-cli provider, anomaly|critical taxonomy), an
   absolute gauge assertion, and histogramObservationsFor reading
   SampleCount through the dto write path (ToFloat64 only accepts
   counters/gauges - CollectAndCount counts SERIES not observations).
2. Second push: go test itself green, but the G204 exec-site ledger
   (.github/gosec-g204-sites.txt) is LINE-ANCHORED: my 7 added lines
   in server_ops_predictions.go shifted terminal-notifier 362->369
   and osascript 388->395. check-g204-ledger.sh --strict fails on
   moved sites. Renumbered the two entries.
3. Any PR adding lines above an exec site in a ledgered file must
   renumber. Run `bash scripts/check-g204-ledger.sh
   .github/gosec-g204-sites.txt --strict` before pushing.

Local verification without go test/vet (both blocked in-pod): built
the packages with go build, and type-checked test files by copying the
pkg tree to /tmp, renaming _test.go to _testx.go (they become regular
files in the package) and go build-ing there. That overlay caught the
ToFloat64-on-Observer error before CI did.

## Status

PR #25985 green: go test ./... SUCCESS, build-gate SUCCESS, 33 checks
0 failures, only tide (merge queue) pending. NOT merged (hold-gated
lane; never merge own PRs).

## Watch list / next rotation

- docs #8037 (previous session) still awaits a workflows-capable lane;
  next Monday Dec 21 08:17 UTC adoption refresh will exercise the
  PR-publish path fixed by #25908 (first clean run expected).
- console-marketplace and homebrew-tap are next least-recently
  covered by telemetry after this console visit.

-- hive: agent=telemetry backend=litellm model=rits/zai-org/glm-5-3 claude=2.1.337 hive_version=6.241.3-5-gd3be627fb
