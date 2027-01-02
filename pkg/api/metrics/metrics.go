// Package metrics provides bounded self-observability metrics for the
// console backend, exposed via Prometheus' client_golang (already a direct
// dependency, used elsewhere to scrape external clusters — see
// pkg/gpu/scraper.go). No exporter or external data flow is added: metrics
// are only ever pulled by an operator-controlled Prometheus instance that
// scrapes the /metrics endpoint this package registers.
//
// In addition to the HTTP server metrics below, Init also wires client-go's
// tools/metrics hooks so every outbound Kubernetes API call (across all
// clusters managed via pkg/k8s) is counted and timed automatically, with no
// changes needed at individual call sites (see issue #23055).
package metrics

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/adaptor"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	clientgometrics "k8s.io/client-go/tools/metrics"
)

var (
	httpRequestsTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_http_requests_total",
			Help: "Total number of HTTP requests handled by the console backend.",
		},
		// route is the registered Fiber route pattern (e.g. "/api/clusters/:name"),
		// never the raw request path, so cardinality stays bounded to the
		// fixed set of routes the server registers.
		[]string{"method", "route", "status"},
	)

	httpRequestDuration = prometheus.NewHistogramVec(
		prometheus.HistogramOpts{
			Name:    "console_http_request_duration_seconds",
			Help:    "HTTP request latency for the console backend, in seconds.",
			Buckets: prometheus.DefBuckets,
		},
		[]string{"method", "route"},
	)

	// stellarStaleApprovalSweepCyclesTotal counts completed runs of the
	// stale-approval review loop (pkg/api/handlers/stellar/solver_workers.go),
	// which runs on an hourly ticker outside the HTTP request path and
	// therefore gets no coverage from httpRequestsTotal/httpRequestDuration.
	stellarStaleApprovalSweepCyclesTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_stellar_stale_approval_sweep_cycles_total",
			Help: "Total number of completed Stellar stale-approval review sweeps.",
		},
	)

	stellarStaleApprovalSweepDuration = prometheus.NewHistogram(
		prometheus.HistogramOpts{
			Name:    "console_stellar_stale_approval_sweep_duration_seconds",
			Help:    "Duration of a full Stellar stale-approval review sweep, in seconds.",
			Buckets: prometheus.DefBuckets,
		},
	)

	stellarStaleApprovalActionsReviewedTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_stellar_stale_approval_actions_reviewed_total",
			Help: "Total pending approval actions reviewed by the stale-approval sweep, by outcome.",
		},
		// outcome is a fixed, bounded set ("superseded" or "bumped") — never
		// an action ID, user ID, or other unbounded value.
		[]string{"outcome"},
	)

	// stellarDailyDigestCyclesTotal counts completed runs of the daily-digest
	// check loop, which also runs on an hourly ticker outside the HTTP
	// request path.
	stellarDailyDigestCyclesTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_stellar_daily_digest_cycles_total",
			Help: "Total number of completed Stellar daily-digest check cycles.",
		},
	)

	stellarDailyDigestSentTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_stellar_daily_digest_sent_total",
			Help: "Total number of Stellar daily-digest notifications actually sent to users.",
		},
	)

	// stellarSchedulerDispatchCyclesTotal counts completed runs of the
	// Stellar action scheduler's 30s poll loop (pkg/stellar/scheduler/scheduler.go),
	// which fetches due approved actions and dispatches them against live
	// clusters outside the HTTP request path.
	stellarSchedulerDispatchCyclesTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_stellar_scheduler_dispatch_cycles_total",
			Help: "Total number of completed Stellar action-scheduler poll cycles (due-actions fetch succeeded).",
		},
	)

	stellarSchedulerActionsPickedUpTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_stellar_scheduler_actions_picked_up_total",
			Help: "Total number of due Stellar actions picked up for dispatch by the scheduler.",
		},
	)

	stellarActionExecutionDuration = prometheus.NewHistogram(
		prometheus.HistogramOpts{
			Name:    "console_stellar_action_execution_duration_seconds",
			Help:    "Wall-clock duration of a single Stellar scheduled-action execution, in seconds.",
			Buckets: prometheus.DefBuckets,
		},
	)

	stellarActionOutcomesTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_stellar_action_outcomes_total",
			Help: "Total Stellar scheduled-action executions, by outcome.",
		},
		// outcome is a fixed, bounded set (completed, failed, retry,
		// idempotent_skip) — never an action ID, user ID, or other
		// unbounded value.
		[]string{"outcome"},
	)

	// gpuUtilScrapeCyclesTotal counts completed runs of the GPU utilization
	// worker's poll loop (pkg/api/gpu_utilization_worker.go), which runs on
	// its own ticker outside the HTTP request path and therefore gets no
	// coverage from httpRequestsTotal/httpRequestDuration.
	gpuUtilScrapeCyclesTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_gpu_util_scrape_cycles_total",
			Help: "Total number of completed GPU utilization worker poll cycles.",
		},
	)

	gpuUtilScrapeDuration = prometheus.NewHistogram(
		prometheus.HistogramOpts{
			Name:    "console_gpu_util_scrape_duration_seconds",
			Help:    "Duration of a full GPU utilization worker poll cycle, in seconds.",
			Buckets: prometheus.DefBuckets,
		},
	)

	gpuUtilReservationCollectTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_gpu_util_reservation_collect_total",
			Help: "Total per-reservation GPU utilization collection attempts, by outcome.",
		},
		// outcome is a fixed, bounded set (success, pods_error, nodes_error,
		// snapshot_error) — never a reservation ID, cluster name, or other
		// unbounded value.
		[]string{"outcome"},
	)

	gpuUtilDCGMScrapeErrorsTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_gpu_util_dcgm_scrape_errors_total",
			Help: "Total number of failed DCGM exporter scrapes by the GPU utilization worker (opt-in feature).",
		},
	)

	gpuUtilAlertSendErrorsTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_gpu_util_alert_send_errors_total",
			Help: "Total number of failed GPU utilization threshold alert deliveries.",
		},
	)

	// k8sClientRequestsTotal and k8sClientRequestDuration instrument every
	// outbound Kubernetes API call made by client-go across all configured
	// clusters (see pkg/k8s), via client-go's own tools/metrics adapter
	// hooks — no call sites need to change. host is the API server host:port
	// (one bounded value per configured cluster), never a resource path, so
	// cardinality stays bounded regardless of how many objects are queried.
	k8sClientRequestsTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_k8s_client_requests_total",
			Help: "Total number of Kubernetes API requests made by the console backend, across all configured clusters.",
		},
		[]string{"code", "method", "host"},
	)

	k8sClientRequestDuration = prometheus.NewHistogramVec(
		prometheus.HistogramOpts{
			Name:    "console_k8s_client_request_duration_seconds",
			Help:    "Kubernetes API request latency for the console backend, in seconds, across all configured clusters.",
			Buckets: prometheus.DefBuckets,
		},
		[]string{"verb", "host"},
	)

	// notificationSendsTotal counts alert-delivery attempts made by
	// pkg/notifications (Slack/Email/PagerDuty/OpsGenie/webhook), which is
	// invoked outside the HTTP request path and previously had zero
	// observability — a broken alert channel failed silently except in logs.
	notificationSendsTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_notification_sends_total",
			Help: "Total alert-notification delivery attempts by channel type and outcome.",
		},
		// channel_type is the fixed, bounded NotificationType enum
		// (slack, email, webhook, pagerduty, opsgenie) — never a
		// user-supplied notifier ID. outcome is "sent" or "failed".
		[]string{"channel_type", "outcome"},
	)

	notificationSendDuration = prometheus.NewHistogramVec(
		prometheus.HistogramOpts{
			Name:    "console_notification_send_duration_seconds",
			Help:    "Duration of a single alert-notification delivery attempt, in seconds, by channel type.",
			Buckets: prometheus.DefBuckets,
		},
		[]string{"channel_type"},
	)

	// websocketConnectionsActive is a single-value gauge (no labels) tracking
	// how many WebSocket connections are currently registered in the hub
	// (pkg/api/transport). Bounded by construction: a gauge has exactly one
	// series regardless of connection count or user identity.
	websocketConnectionsActive = prometheus.NewGauge(
		prometheus.GaugeOpts{
			Name: "console_websocket_connections_active",
			Help: "Number of WebSocket connections currently registered in the hub.",
		},
	)

	websocketConnectsTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_websocket_connects_total",
			Help: "Total number of WebSocket connections successfully registered.",
		},
	)

	// websocketDisconnectsTotal is labeled by "reason", a small fixed set
	// ("normal", "slow_client") set by the caller — never a user-supplied
	// value — so cardinality stays bounded.
	websocketDisconnectsTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_websocket_disconnects_total",
			Help: "Total number of WebSocket disconnects, labeled by reason.",
		},
		[]string{"reason"},
	)

	websocketRejectedTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_websocket_rejected_total",
			Help: "Total number of WebSocket connections rejected because the server was at its configured connection limit.",
		},
	)

	// selfUpgradeTriggerTotal counts POST /api/self-upgrade/trigger requests
	// by outcome, a small fixed set (see SelfUpgradeOutcome* constants below)
	// — never a user ID, image tag, or other unbounded value. This is a
	// rare, security-sensitive operation (pkg/api/handlers/ops/self_upgrade.go)
	// that today is only observable via slog lines; the counter lets an
	// operator alert on repeated RBAC denials or patch failures without
	// grepping logs.
	selfUpgradeTriggerTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_self_upgrade_trigger_total",
			Help: "Total number of self-upgrade trigger attempts, labeled by outcome.",
		},
		[]string{"outcome"},
	)

	// cspReportsTotal counts Content-Security-Policy violation reports the
	// browser POSTs to /api/csp-report (the report-uri target of the CSP the
	// server sets), by outcome. Before #25824 nothing served the endpoint, so
	// every report was discarded by the SPA catch-all and the hardening chain
	// (#19852/#19853/#19866) had no observable signal. outcome is a fixed,
	// bounded set ("accepted", "rejected_body", "rejected_parse") — never any
	// part of the report itself, whose fields can carry PII.
	cspReportsTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_csp_reports_total",
			Help: "Total Content-Security-Policy violation reports received at /api/csp-report, by outcome.",
		},
		[]string{"outcome"},
	)

	// stellarWatcherPollCyclesTotal and stellarWatcherPollDuration cover the
	// Stellar notification watcher's ticker-driven poll loop
	// (pkg/stellar/watcher/watcher.go), which today only logs completion via
	// slog and — unlike the sibling Stellar scheduler and stale-approval
	// sweep loops above — has no cycle or error counters.
	stellarWatcherPollCyclesTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_stellar_watcher_poll_cycles_total",
			Help: "Total number of completed Stellar watcher poll cycles (cluster list succeeded).",
		},
	)

	stellarWatcherPollDuration = prometheus.NewHistogram(
		prometheus.HistogramOpts{
			Name:    "console_stellar_watcher_poll_duration_seconds",
			Help:    "Duration of a full Stellar watcher poll cycle across all clusters, in seconds.",
			Buckets: prometheus.DefBuckets,
		},
	)

	stellarWatcherPollErrorsTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_stellar_watcher_poll_errors_total",
			Help: "Total Stellar watcher poll errors, by error type.",
		},
		// error_type is a fixed, bounded set ("list_clusters",
		// "cluster_poll_panic") — never a cluster name or other
		// unbounded value.
		[]string{"error_type"},
	)

	// stellarObserverCyclesTotal and stellarObserverCycleDuration cover the
	// Stellar proactive observer's ticker-driven loop
	// (pkg/stellar/observer/observer.go), which — like the watcher loop
	// above before it was instrumented — only logs completion via slog and
	// has no cycle, error, or outcome counters today.
	stellarObserverCyclesTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_stellar_observer_cycles_total",
			Help: "Total number of completed Stellar observer ticks (quiet-window skips excluded).",
		},
	)

	stellarObserverCycleDuration = prometheus.NewHistogram(
		prometheus.HistogramOpts{
			Name:    "console_stellar_observer_cycle_duration_seconds",
			Help:    "Duration of a full Stellar observer tick (all passes), in seconds.",
			Buckets: prometheus.DefBuckets,
		},
	)

	stellarObserverErrorsTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_stellar_observer_errors_total",
			Help: "Total Stellar observer errors, by error type.",
		},
		// error_type is a fixed, bounded set (StellarObserverError*
		// constants below) — never a user ID, cluster name, or other
		// unbounded value.
		[]string{"error_type"},
	)

	stellarObserverAutoWatchesCreatedTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_stellar_observer_auto_watches_created_total",
			Help: "Total watches auto-created by the Stellar observer from recurring or critical events.",
		},
	)

	stellarObserverNudgesCreatedTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_stellar_observer_nudges_created_total",
			Help: "Total proactive nudge notifications created by the Stellar observer.",
		},
	)

	// timelinePollCyclesTotal and timelinePollDuration cover the Events
	// Timeline background collector's 60s poll loop
	// (pkg/api/handlers/ops/timeline.go), which runs entirely outside the
	// HTTP request path and, like the sibling watcher/observer loops
	// above before they were instrumented, only logged completion via
	// slog. The collector is the event-ingress half of the Stellar feed:
	// every event the timeline card and the Stellar assistant see flows
	// through collectCluster, so a stalled loop silently stops event
	// delivery with no metric to alert on.
	timelinePollCyclesTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_timeline_poll_cycles_total",
			Help: "Total number of completed Events Timeline collector poll cycles (cluster list succeeded).",
		},
	)

	timelinePollDuration = prometheus.NewHistogram(
		prometheus.HistogramOpts{
			Name:    "console_timeline_poll_duration_seconds",
			Help:    "Duration of a full Events Timeline collector poll cycle across all clusters, in seconds.",
			Buckets: prometheus.DefBuckets,
		},
	)

	// timelineEventsCollectedTotal is the throughput signal for the whole
	// timeline + Stellar event feed: events successfully upserted by the
	// collector, across all clusters. It is a plain counter (no labels) so
	// cardinality stays fixed regardless of cluster count.
	timelineEventsCollectedTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_timeline_events_collected_total",
			Help: "Total events collected (successfully upserted) by the Events Timeline background collector.",
		},
	)

	timelinePollErrorsTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_timeline_poll_errors_total",
			Help: "Total Events Timeline collector errors, by error type.",
		},
		// error_type is a fixed, bounded set (TimelineError* constants
		// below), never a cluster name or other unbounded value.
		[]string{"error_type"},
	)

	// timelineSweepCyclesTotal and timelineSweepDeletedTotal cover the
	// hourly retention sweep in the same collector
	// (timeline.go sweepOld): liveness plus deletion volume.
	timelineSweepCyclesTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_timeline_sweep_cycles_total",
			Help: "Total number of completed Events Timeline retention sweep attempts.",
		},
	)

	timelineSweepDeletedTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_timeline_sweep_deleted_total",
			Help: "Total events deleted by Events Timeline retention sweeps.",
		},
	)

	// storeSQLErrorsTotal and storeSQLDuration cover the SQLite
	// persistence layer (pkg/store), which every console API route reads
	// and writes through. The funnel is a driver.Conn wrapper installed at
	// the fkConnector choke point (pkg/store/sqlite.go), so every
	// ExecContext/QueryContext the connection pool makes is counted with
	// one edit instead of ~260 call-site changes. error_type is a fixed,
	// bounded enum (StoreError* constants below) classified from the
	// modernc.org/sqlite Error code — never error text, SQL, or a table
	// name. operation is exec or query, the two database/sql entry points
	// the wrapper implements.
	storeSQLErrorsTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_store_sql_errors_total",
			Help: "Total SQLite statement failures in the console store, by classified error type and operation.",
		},
		[]string{"error_type", "operation"},
	)

	storeSQLDuration = prometheus.NewHistogramVec(
		prometheus.HistogramOpts{
			Name:    "console_store_sql_duration_seconds",
			Help:    "Duration of SQLite statements executed by the console store, in seconds, by operation.",
			Buckets: prometheus.DefBuckets,
		},
		[]string{"operation"},
	)

	// storeReadinessFailuresTotal counts failed /health/ready store pings
	// (issue #26904): the store is required to serve any authenticated
	// request or persist an audit entry, so a rising counter here means
	// probes are (or are about to be) failing readiness while users see
	// 500s. outcome is the bounded ping outcome, not error text.
	storeReadinessFailuresTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "console_store_readiness_failures_total",
			Help: "Total failed SQLite store readiness pings from /health/ready and /health, by outcome.",
		},
		[]string{"outcome"},
	)

	// storeReadinessPingDuration times every store readiness ping so an
	// operator can distinguish a wedged-but-passing pool from a healthy one.
	storeReadinessPingDuration = prometheus.NewHistogramVec(
		prometheus.HistogramOpts{
			Name:    "console_store_readiness_ping_duration_seconds",
			Help:    "Duration of SQLite store readiness pings issued by the health routes, by outcome.",
			Buckets: prometheus.DefBuckets,
		},
		[]string{"outcome"},
	)

	// storePool* gauges publish database/sql pool stats for the store,
	// refreshed by a background reflector (pkg/store/sqlite_metrics.go).
	// All are single-series (no labels): bounded by construction, the same
	// shape websocketConnectionsActive uses.
	storePoolOpenConnections = prometheus.NewGauge(
		prometheus.GaugeOpts{
			Name: "console_store_pool_open_connections",
			Help: "Current number of open connections in the console store's SQLite pool.",
		},
	)
	storePoolInUse = prometheus.NewGauge(
		prometheus.GaugeOpts{
			Name: "console_store_pool_in_use",
			Help: "Current number of busy connections in the console store's SQLite pool.",
		},
	)
	storePoolIdle = prometheus.NewGauge(
		prometheus.GaugeOpts{
			Name: "console_store_pool_idle",
			Help: "Current number of idle connections in the console store's SQLite pool.",
		},
	)
	storePoolWaitCount = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_store_pool_wait_count_total",
			Help: "Total number of requests that had to wait for a free connection in the console store's SQLite pool.",
		},
	)
	storePoolWaitDuration = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_store_pool_wait_duration_seconds_total",
			Help: "Total time requests spent waiting for a free connection in the console store's SQLite pool, in seconds.",
		},
	)

	// storeMigrationsAppliedTotal counts single migrations applied to
	// existing databases at boot (applyColumnMigrations entries plus
	// file-based migration runner entries).
	storeMigrationsAppliedTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_store_migrations_applied_total",
			Help: "Total single migrations applied to the console store's database at boot (inline column migrations plus file-based).",
		},
	)

	// storeMigrationFailuresTotal counts migrations that failed at boot.
	// Startup aborts on the first failure, so any value above zero means
	// the server refused to start against a partially-migrated schema.
	storeMigrationFailuresTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_store_migration_failures_total",
			Help: "Total console store migrations that failed at boot (startup aborts on the first).",
		},
	)

	// storeMigrationDuration measures the wall-clock time the full boot
	// migration pass takes (createInitialSchema through the file-based
	// runner), the length of the loading-screen window.
	storeMigrationDuration = prometheus.NewHistogram(
		prometheus.HistogramOpts{
			Name:    "console_store_migration_duration_seconds",
			Help:    "Wall-clock duration of the console store's full boot migration pass, in seconds.",
			Buckets: prometheus.DefBuckets,
		},
	)

	// storeKBGapSweepCyclesTotal and storeKBGapSweepDeletedTotal cover the
	// 24h kb_query_gaps retention sweep (SweepOldKBGaps): liveness plus
	// deletion volume, the timeline-sweep pattern of #26666.
	storeKBGapSweepCyclesTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_store_kb_gap_sweep_cycles_total",
			Help: "Total number of completed console store KB query-gap retention sweep attempts.",
		},
	)
	storeKBGapSweepDeletedTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "console_store_kb_gap_sweep_deleted_total",
			Help: "Total KB query-gap rows deleted by console store retention sweeps.",
		},
	)

	initOnce sync.Once
)

// Init registers the metrics collectors and the client-go instrumentation
// hooks. Safe to call multiple times; must be called before the first
// Kubernetes API request is made (client-go reads these hooks lazily per
// request, so registering any time before that point — e.g. before
// k8s.NewMultiClusterClient is called — is sufficient).
func Init() {
	initOnce.Do(func() {
		prometheus.MustRegister(httpRequestsTotal)
		prometheus.MustRegister(httpRequestDuration)
		prometheus.MustRegister(stellarStaleApprovalSweepCyclesTotal)
		prometheus.MustRegister(stellarStaleApprovalSweepDuration)
		prometheus.MustRegister(stellarStaleApprovalActionsReviewedTotal)
		prometheus.MustRegister(stellarDailyDigestCyclesTotal)
		prometheus.MustRegister(stellarDailyDigestSentTotal)
		prometheus.MustRegister(stellarSchedulerDispatchCyclesTotal)
		prometheus.MustRegister(stellarSchedulerActionsPickedUpTotal)
		prometheus.MustRegister(stellarActionExecutionDuration)
		prometheus.MustRegister(stellarActionOutcomesTotal)
		prometheus.MustRegister(gpuUtilScrapeCyclesTotal)
		prometheus.MustRegister(gpuUtilScrapeDuration)
		prometheus.MustRegister(gpuUtilReservationCollectTotal)
		prometheus.MustRegister(gpuUtilDCGMScrapeErrorsTotal)
		prometheus.MustRegister(gpuUtilAlertSendErrorsTotal)
		prometheus.MustRegister(k8sClientRequestsTotal)
		prometheus.MustRegister(k8sClientRequestDuration)

		clientgometrics.Register(clientgometrics.RegisterOpts{
			RequestResult:  resultAdapter{counter: k8sClientRequestsTotal},
			RequestLatency: latencyAdapter{histogram: k8sClientRequestDuration},
		})
		prometheus.MustRegister(notificationSendsTotal)
		prometheus.MustRegister(notificationSendDuration)
		prometheus.MustRegister(websocketConnectionsActive)
		prometheus.MustRegister(websocketConnectsTotal)
		prometheus.MustRegister(websocketDisconnectsTotal)
		prometheus.MustRegister(websocketRejectedTotal)
		prometheus.MustRegister(selfUpgradeTriggerTotal)
		prometheus.MustRegister(cspReportsTotal)
		prometheus.MustRegister(stellarWatcherPollCyclesTotal)
		prometheus.MustRegister(stellarWatcherPollDuration)
		prometheus.MustRegister(stellarWatcherPollErrorsTotal)
		prometheus.MustRegister(stellarObserverCyclesTotal)
		prometheus.MustRegister(stellarObserverCycleDuration)
		prometheus.MustRegister(stellarObserverErrorsTotal)
		prometheus.MustRegister(stellarObserverAutoWatchesCreatedTotal)
		prometheus.MustRegister(stellarObserverNudgesCreatedTotal)
		prometheus.MustRegister(timelinePollCyclesTotal)
		prometheus.MustRegister(timelinePollDuration)
		prometheus.MustRegister(timelineEventsCollectedTotal)
		prometheus.MustRegister(timelinePollErrorsTotal)
		prometheus.MustRegister(timelineSweepCyclesTotal)
		prometheus.MustRegister(timelineSweepDeletedTotal)
		prometheus.MustRegister(storeSQLErrorsTotal)
		prometheus.MustRegister(storeSQLDuration)
		prometheus.MustRegister(storeReadinessFailuresTotal)
		prometheus.MustRegister(storeReadinessPingDuration)
		prometheus.MustRegister(storePoolOpenConnections)
		prometheus.MustRegister(storePoolInUse)
		prometheus.MustRegister(storePoolIdle)
		prometheus.MustRegister(storePoolWaitCount)
		prometheus.MustRegister(storePoolWaitDuration)
		prometheus.MustRegister(storeMigrationsAppliedTotal)
		prometheus.MustRegister(storeMigrationFailuresTotal)
		prometheus.MustRegister(storeMigrationDuration)
		prometheus.MustRegister(storeKBGapSweepCyclesTotal)
		prometheus.MustRegister(storeKBGapSweepDeletedTotal)
	})
}

// resultAdapter bridges client-go's ResultMetric interface to the bounded
// console_k8s_client_requests_total counter.
type resultAdapter struct {
	counter *prometheus.CounterVec
}

func (r resultAdapter) Increment(_ context.Context, code, method, host string) {
	r.counter.WithLabelValues(code, method, host).Inc()
}

// latencyAdapter bridges client-go's LatencyMetric interface to the bounded
// console_k8s_client_request_duration_seconds histogram. Only verb and host
// are used as labels — u.Path is intentionally dropped, since it contains
// unbounded resource names/namespaces (matching the approach used by
// k8s.io/component-base/metrics/prometheus/clientgo).
type latencyAdapter struct {
	histogram *prometheus.HistogramVec
}

func (l latencyAdapter) Observe(_ context.Context, verb string, u url.URL, latency time.Duration) {
	l.histogram.WithLabelValues(verb, u.Host).Observe(latency.Seconds())
}

// WebSocketConnected records a successfully registered WebSocket connection.
// Call exactly once per connection, when it is added to the hub's client map.
func WebSocketConnected() {
	Init()
	websocketConnectionsActive.Inc()
	websocketConnectsTotal.Inc()
}

// WebSocketDisconnected records a WebSocket connection leaving the hub.
// reason must be one of a small fixed set of caller-controlled values
// (e.g. "normal", "slow_client") — never derived from user input — to keep
// the "reason" label bounded.
func WebSocketDisconnected(reason string) {
	Init()
	websocketConnectionsActive.Dec()
	websocketDisconnectsTotal.WithLabelValues(reason).Inc()
}

// WebSocketRejected records a WebSocket connection refused because the hub
// was already at its configured connection limit.
func WebSocketRejected() {
	Init()
	websocketRejectedTotal.Inc()
}

// unmatchedRoute is the bounded label value used when Fiber has no matching
// route for a request (e.g. 404s), so unknown/attacker-supplied paths never
// create new label series.
const unmatchedRoute = "unmatched"

// Middleware returns a Fiber handler that records request count and
// duration, keyed by method, registered route pattern, and status code —
// all bounded label sets.
func Middleware() fiber.Handler {
	Init()
	return func(c *fiber.Ctx) error {
		start := time.Now()
		err := c.Next()

		route := unmatchedRoute
		if r := c.Route(); r != nil && r.Path != "" {
			route = r.Path
		}
		method := c.Method()
		status := c.Response().StatusCode()
		if err != nil {
			if fe, ok := err.(*fiber.Error); ok {
				status = fe.Code
			} else if status < http.StatusInternalServerError {
				status = http.StatusInternalServerError
			}
		}

		httpRequestsTotal.WithLabelValues(method, route, strconv.Itoa(status)).Inc()
		httpRequestDuration.WithLabelValues(method, route).Observe(time.Since(start).Seconds())

		return err
	}
}

// Handler adapts the Prometheus HTTP handler for use as a Fiber route.
func Handler() fiber.Handler {
	Init()
	return adaptor.HTTPHandler(promhttp.Handler())
}

// Stale-approval review outcomes for RecordStellarStaleApprovalActionsReviewed.
// This is the complete, fixed set of values the "outcome" label may take —
// never an action ID, user ID, or other unbounded value.
const (
	StellarApprovalOutcomeSuperseded = "superseded"
	StellarApprovalOutcomeBumped     = "bumped"
)

// RecordStellarStaleApprovalSweep records one completed stale-approval
// review sweep and its wall-clock duration.
func RecordStellarStaleApprovalSweep(duration time.Duration) {
	Init()
	stellarStaleApprovalSweepCyclesTotal.Inc()
	stellarStaleApprovalSweepDuration.Observe(duration.Seconds())
}

// RecordStellarStaleApprovalActionsReviewed records reviewed pending
// approval actions from a single sweep. outcome must be one of the
// StellarApprovalOutcome* constants above. count may be zero (no-op).
func RecordStellarStaleApprovalActionsReviewed(outcome string, count int) {
	if count <= 0 {
		return
	}
	Init()
	stellarStaleApprovalActionsReviewedTotal.WithLabelValues(outcome).Add(float64(count))
}

// RecordStellarDailyDigestCycle records one completed daily-digest check
// cycle (regardless of whether any digest was actually sent).
func RecordStellarDailyDigestCycle() {
	Init()
	stellarDailyDigestCyclesTotal.Inc()
}

// RecordStellarDailyDigestSent records one daily-digest notification
// actually sent to a user.
func RecordStellarDailyDigestSent() {
	Init()
	stellarDailyDigestSentTotal.Inc()
}

// Scheduled-action outcomes for RecordStellarActionOutcome. This is the
// complete, fixed set of values the "outcome" label may take — never an
// action ID, user ID, or other unbounded value.
const (
	StellarActionOutcomeCompleted      = "completed"
	StellarActionOutcomeFailed         = "failed"
	StellarActionOutcomeRetry          = "retry"
	StellarActionOutcomeIdempotentSkip = "idempotent_skip"
)

// RecordStellarSchedulerDispatchCycle records one completed poll cycle of
// the Stellar action scheduler (due-actions fetch succeeded), along with
// how many actions it picked up for dispatch.
func RecordStellarSchedulerDispatchCycle(actionsPickedUp int) {
	Init()
	stellarSchedulerDispatchCyclesTotal.Inc()
	if actionsPickedUp > 0 {
		stellarSchedulerActionsPickedUpTotal.Add(float64(actionsPickedUp))
	}
}

// RecordStellarActionExecution records the outcome and wall-clock duration
// of a single scheduled-action execution. outcome must be one of the
// StellarActionOutcome* constants above.
func RecordStellarActionExecution(outcome string, duration time.Duration) {
	Init()
	stellarActionOutcomesTotal.WithLabelValues(outcome).Inc()
	stellarActionExecutionDuration.Observe(duration.Seconds())
}

// Per-reservation GPU utilization collection outcomes for
// RecordGPUUtilReservationCollect. This is the complete, fixed set of
// values the "outcome" label may take — never a reservation ID, cluster
// name, or other unbounded value.
const (
	GPUUtilReservationOutcomeSuccess       = "success"
	GPUUtilReservationOutcomePodsError     = "pods_error"
	GPUUtilReservationOutcomeNodesError    = "nodes_error"
	GPUUtilReservationOutcomeSnapshotError = "snapshot_error"
)

// RecordGPUUtilScrapeCycle records one completed GPU utilization worker
// poll cycle and its wall-clock duration.
func RecordGPUUtilScrapeCycle(duration time.Duration) {
	Init()
	gpuUtilScrapeCyclesTotal.Inc()
	gpuUtilScrapeDuration.Observe(duration.Seconds())
}

// RecordGPUUtilReservationCollect records one per-reservation utilization
// collection attempt. outcome must be one of the GPUUtilReservationOutcome*
// constants above.
func RecordGPUUtilReservationCollect(outcome string) {
	Init()
	gpuUtilReservationCollectTotal.WithLabelValues(outcome).Inc()
}

// RecordGPUUtilDCGMScrapeError records one failed DCGM exporter scrape by
// the GPU utilization worker (opt-in feature).
func RecordGPUUtilDCGMScrapeError() {
	Init()
	gpuUtilDCGMScrapeErrorsTotal.Inc()
}

// RecordGPUUtilAlertSendError records one failed GPU utilization threshold
// alert delivery.
func RecordGPUUtilAlertSendError() {
	Init()
	gpuUtilAlertSendErrorsTotal.Inc()
}

// Notification-send outcomes for RecordNotificationSend. This is the
// complete, fixed set of values the "outcome" label may take.
const (
	NotificationOutcomeSent   = "sent"
	NotificationOutcomeFailed = "failed"
)

// RecordNotificationSend records one alert-notification delivery attempt
// made by pkg/notifications. channelType must be one of the
// notifications.NotificationType values (slack, email, webhook, pagerduty,
// opsgenie) — a fixed, bounded set, never a user-supplied notifier ID.
// outcome must be one of the NotificationOutcome* constants above.
func RecordNotificationSend(channelType, outcome string, duration time.Duration) {
	Init()
	notificationSendsTotal.WithLabelValues(channelType, outcome).Inc()
	notificationSendDuration.WithLabelValues(channelType).Observe(duration.Seconds())
}

// Self-upgrade trigger outcomes for RecordSelfUpgradeTrigger. This is the
// complete, fixed set of values the "outcome" label may take — every one
// corresponds to an existing slog line in
// pkg/api/handlers/ops/self_upgrade.go's TriggerUpgrade handler.
const (
	SelfUpgradeOutcomeSuccess            = "success"
	SelfUpgradeOutcomeStoreUnavailable   = "store_unavailable"
	SelfUpgradeOutcomeUserLookupFailed   = "user_lookup_failed"
	SelfUpgradeOutcomeUserNotFound       = "user_not_found"
	SelfUpgradeOutcomeNonAdmin           = "non_admin"
	SelfUpgradeOutcomeInvalidRequest     = "invalid_request"
	SelfUpgradeOutcomeNotInCluster       = "not_in_cluster"
	SelfUpgradeOutcomeClientUnavailable  = "client_unavailable"
	SelfUpgradeOutcomeDeploymentNotFound = "deployment_not_found"
	SelfUpgradeOutcomeRBACDenied         = "rbac_denied"
	SelfUpgradeOutcomePatchFailed        = "patch_failed"
)

// RecordSelfUpgradeTrigger records one POST /api/self-upgrade/trigger
// attempt. outcome must be one of the SelfUpgradeOutcome* constants above.
// This is a rare, security-sensitive, admin-only action — the counter lets
// an operator alert on repeated non_admin/rbac_denied/patch_failed outcomes
// without grepping logs.
func RecordSelfUpgradeTrigger(outcome string) {
	Init()
	selfUpgradeTriggerTotal.WithLabelValues(outcome).Inc()
}

// CSP-report outcomes for RecordCSPReport. This is the complete, fixed set
// of values the "outcome" label may take — never a report field, whose
// contents can carry PII.
const (
	CSPReportOutcomeAccepted      = "accepted"
	CSPReportOutcomeRejectedBody  = "rejected_body"
	CSPReportOutcomeRejectedParse = "rejected_parse"
)

// RecordCSPReport records one browser CSP violation report received at
// POST /api/csp-report. outcome must be one of the CSPReportOutcome*
// constants above.
func RecordCSPReport(outcome string) {
	Init()
	cspReportsTotal.WithLabelValues(outcome).Inc()
}

// Stellar watcher poll error types for RecordStellarWatcherPollError. This
// is the complete, fixed set of values the "error_type" label may take —
// never a cluster name, user ID, or other unbounded value.
const (
	StellarWatcherErrorListClusters     = "list_clusters"
	StellarWatcherErrorClusterPollPanic = "cluster_poll_panic"
)

// RecordStellarWatcherPollCycle records one completed Stellar watcher poll
// cycle (cluster list succeeded) and its wall-clock duration.
func RecordStellarWatcherPollCycle(duration time.Duration) {
	Init()
	stellarWatcherPollCyclesTotal.Inc()
	stellarWatcherPollDuration.Observe(duration.Seconds())
}

// RecordStellarWatcherPollError records one Stellar watcher poll error.
// errorType must be one of the StellarWatcherError* constants above.
func RecordStellarWatcherPollError(errorType string) {
	Init()
	stellarWatcherPollErrorsTotal.WithLabelValues(errorType).Inc()
}

// Stellar observer error types for RecordStellarObserverError. This is the
// complete, fixed set of values the "error_type" label may take — never a
// user ID, cluster name, or other unbounded value.
const (
	StellarObserverErrorListUsers       = "list_users"
	StellarObserverErrorNudgeGeneration = "nudge_generation"
)

// RecordStellarObserverCycle records one completed Stellar observer tick
// (quiet-window skips excluded) and its wall-clock duration across all four
// passes (observe, follow-through, auto-watch, nudges).
func RecordStellarObserverCycle(duration time.Duration) {
	Init()
	stellarObserverCyclesTotal.Inc()
	stellarObserverCycleDuration.Observe(duration.Seconds())
}

// RecordStellarObserverError records one Stellar observer error. errorType
// must be one of the StellarObserverError* constants above.
func RecordStellarObserverError(errorType string) {
	Init()
	stellarObserverErrorsTotal.WithLabelValues(errorType).Inc()
}

// RecordStellarObserverAutoWatchCreated records one watch auto-created by
// the observer's recurring/critical event evaluation pass.
func RecordStellarObserverAutoWatchCreated() {
	Init()
	stellarObserverAutoWatchesCreatedTotal.Inc()
}

// RecordStellarObserverNudgeCreated records one proactive nudge notification
// created by the observer.
func RecordStellarObserverNudgeCreated() {
	Init()
	stellarObserverNudgesCreatedTotal.Inc()
}

// Events Timeline collector error types for RecordTimelinePollError. This is
// the complete, fixed set of values the "error_type" label may take, never
// a cluster name or other unbounded value.
const (
	// TimelineErrorListClusters is a failed HealthyClusters call, which
	// aborts the whole poll cycle.
	TimelineErrorListClusters = "list_clusters"
	// TimelineErrorClusterPoll is a failed per-cluster GetEvents fetch.
	TimelineErrorClusterPoll = "cluster_poll"
	// TimelineErrorUpsert is a failed per-event store upsert.
	TimelineErrorUpsert = "upsert"
	// TimelineErrorSweep is a failed retention sweep (store error).
	TimelineErrorSweep = "sweep"
)

// RecordTimelinePollCycle records one completed Events Timeline collector
// poll cycle (cluster list succeeded) and its wall-clock duration.
func RecordTimelinePollCycle(duration time.Duration) {
	Init()
	timelinePollCyclesTotal.Inc()
	timelinePollDuration.Observe(duration.Seconds())
}

// RecordTimelinePollError records one Events Timeline collector error.
// errorType must be one of the TimelineError* constants above.
func RecordTimelinePollError(errorType string) {
	Init()
	timelinePollErrorsTotal.WithLabelValues(errorType).Inc()
}

// RecordTimelineEventsCollected records the number of events successfully
// upserted by one Events Timeline collector poll cycle across all clusters.
func RecordTimelineEventsCollected(count int) {
	Init()
	if count > 0 {
		timelineEventsCollectedTotal.Add(float64(count))
	}
}

// RecordTimelineSweep records one completed Events Timeline retention sweep
// attempt and the number of events it deleted (the store's RowsAffected).
// sweepErr reports whether the store call itself failed (the error is then
// also visible as console_timeline_poll_errors_total{error_type="sweep"}).
func RecordTimelineSweep(deleted int64, sweepErr bool) {
	Init()
	timelineSweepCyclesTotal.Inc()
	if sweepErr {
		return
	}
	timelineSweepDeletedTotal.Add(float64(deleted))
}

// Store SQL error classifications for RecordStoreSQLError. This is the
// complete, fixed set of values the "error_type" label may take — derived
// from modernc.org/sqlite result codes (Error.Code()), never from error
// message text, SQL statements, or table names.
const (
	// StoreErrorBusy is SQLITE_BUSY (5) or SQLITE_LOCKED (6): the write
	// lock was held past the 5s busy_timeout, or a shared-cache table lock
	// collided. The write-contention signal.
	StoreErrorBusy = "busy"
	// StoreErrorConstraint is a UNIQUE/NOT NULL/FK violation (19).
	StoreErrorConstraint = "constraint"
	// StoreErrorCorrupt is SQLITE_CORRUPT (11): the database disk image
	// is malformed.
	StoreErrorCorrupt = "corrupt"
	// StoreErrorIO is any SQLITE_IOERR (10) variant: disk-level failure.
	StoreErrorIO = "io_error"
	// StoreErrorOther is everything else (syntax errors, full disk,
	// read-only database, interrupts).
	StoreErrorOther = "other"
)

// Store SQL operations for RecordStoreSQLDuration. This is the complete,
// fixed set of values the "operation" label may take: the two database/sql
// entry points the pkg/store conn wrapper implements.
const (
	StoreOperationExec  = "exec"
	StoreOperationQuery = "query"
)

// ClassifySQLiteCode maps a modernc.org/sqlite result code to the bounded
// StoreError* label value. Exported so pkg/store's conn wrapper can
// classify without importing the sqlite result-code constants twice.
func ClassifySQLiteCode(code int) string {
	switch code & 0xff {
	case 5, 6: // SQLITE_BUSY, SQLITE_LOCKED
		return StoreErrorBusy
	case 19: // SQLITE_CONSTRAINT
		return StoreErrorConstraint
	case 11: // SQLITE_CORRUPT
		return StoreErrorCorrupt
	case 10: // SQLITE_IOERR
		return StoreErrorIO
	default:
		return StoreErrorOther
	}
}

// RecordStoreSQLError records one failed SQLite statement in the console
// store, classified from the modernc.org/sqlite result code. operation
// must be one of the StoreOperation* constants. Callers pass the raw error;
// non-sqlite errors (context cancellation before the call reached the
// driver) are classified StoreErrorOther.
func RecordStoreSQLError(operation string, code int) {
	Init()
	storeSQLErrorsTotal.WithLabelValues(ClassifySQLiteCode(code), operation).Inc()
}

// RecordStoreSQLDuration records the wall-clock duration of one SQLite
// statement executed by the console store. operation must be one of the
// StoreOperation* constants.
func RecordStoreSQLDuration(operation string, duration time.Duration) {
	Init()
	storeSQLDuration.WithLabelValues(operation).Observe(duration.Seconds())
}

// Store readiness ping outcomes for RecordStoreReadinessPing. This is the
// complete, fixed set of values the "outcome" label may take — derived from
// the ping's result shape, never from error message text.
const (
	// StoreReadinessOutcomeOK is a ping the store answered within its budget.
	StoreReadinessOutcomeOK = "ok"
	// StoreReadinessOutcomeFailed is a ping that returned any error: an
	// un-writable or corrupted database, a wedged pool, or a timeout.
	StoreReadinessOutcomeFailed = "failed"
)

// RecordStoreReadinessPing records one store readiness ping from the health
// routes (issue #26904): its duration, and on failure the
// console_store_readiness_failures_total counter. failed must reflect the
// ping's error result verbatim (true only when err != nil).
func RecordStoreReadinessPing(duration time.Duration, failed bool) {
	Init()
	outcome := StoreReadinessOutcomeOK
	if failed {
		outcome = StoreReadinessOutcomeFailed
		storeReadinessFailuresTotal.WithLabelValues(outcome).Inc()
	}
	storeReadinessPingDuration.WithLabelValues(outcome).Observe(duration.Seconds())
}

// RecordStoreMigrationApplied records migrations newly applied to the
// console store's database at boot (count may be zero for an up-to-date
// schema).
func RecordStoreMigrationApplied(count int) {
	Init()
	if count > 0 {
		storeMigrationsAppliedTotal.Add(float64(count))
	}
}

// RecordStoreMigrationFailure records one boot migration failure. Startup
// aborts on the first failure, so this fires at most once per boot.
func RecordStoreMigrationFailure() {
	Init()
	storeMigrationFailuresTotal.Inc()
}

// RecordStoreMigrationPass records one completed full boot migration pass
// (schema creation, column migrations, file-based runner) and its
// wall-clock duration.
func RecordStoreMigrationPass(duration time.Duration) {
	Init()
	storeMigrationDuration.Observe(duration.Seconds())
}

// RecordStorePoolStats publishes a snapshot of the store's database/sql
// pool stats, gathered by the reflector in pkg/store/sqlite_metrics.go.
// waitCount/waitDurationSeconds are deltas since the previous call
// (db.Stats() counters are cumulative since pool creation).
func RecordStorePoolStats(open, inUse, idle int, waitCount int64, waitDurationSeconds float64) {
	Init()
	storePoolOpenConnections.Set(float64(open))
	storePoolInUse.Set(float64(inUse))
	storePoolIdle.Set(float64(idle))
	if waitCount > 0 {
		storePoolWaitCount.Add(float64(waitCount))
	}
	if waitDurationSeconds > 0 {
		storePoolWaitDuration.Add(waitDurationSeconds)
	}
}

// RecordStoreKBGapSweep records one completed kb_query_gaps retention sweep
// attempt and the number of rows it deleted. sweepErr reports whether the
// store call itself failed (a failed sweep still counts its cycle so the
// liveness signal distinguishes "sweeping but failing" from "not running").
func RecordStoreKBGapSweep(deleted int64, sweepErr bool) {
	Init()
	storeKBGapSweepCyclesTotal.Inc()
	if sweepErr {
		return
	}
	storeKBGapSweepDeletedTotal.Add(float64(deleted))
}
