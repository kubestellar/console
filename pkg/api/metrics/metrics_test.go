package metrics

import (
	"context"
	"io"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v2"
)

// TestMiddlewareAndHandler verifies that the middleware records a request
// against the registered route pattern (not the raw path) and that the
// resulting series show up when /metrics is scraped.
func TestMiddlewareAndHandler(t *testing.T) {
	app := fiber.New()
	app.Use(Middleware())
	app.Get("/widgets/:id", func(c *fiber.Ctx) error {
		return c.SendStatus(fiber.StatusOK)
	})
	app.Get("/metrics", Handler())

	req := httptest.NewRequest("GET", "/widgets/abc123", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("request failed: %v", err)
	}
	if resp.StatusCode != fiber.StatusOK {
		t.Fatalf("expected 200, got %d", resp.StatusCode)
	}

	metricsReq := httptest.NewRequest("GET", "/metrics", nil)
	metricsResp, err := app.Test(metricsReq)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}
	if metricsResp.StatusCode != fiber.StatusOK {
		t.Fatalf("expected 200 from /metrics, got %d", metricsResp.StatusCode)
	}

	buf := make([]byte, 64*1024)
	n, _ := metricsResp.Body.Read(buf)
	body := string(buf[:n])

	// The route label must be the registered pattern, not the raw path with
	// the "abc123" ID interpolated — otherwise cardinality is unbounded.
	if !strings.Contains(body, `route="/widgets/:id"`) {
		t.Errorf("expected bounded route label /widgets/:id in metrics output, got:\n%s", body)
	}
	if strings.Contains(body, "abc123") {
		t.Errorf("raw path value leaked into metrics labels (unbounded cardinality):\n%s", body)
	}
}

// TestStellarSchedulerMetrics verifies that recording a dispatch cycle and
// action executions increments the expected bounded series without
// introducing unbounded label values.
func TestStellarSchedulerMetrics(t *testing.T) {
	RecordStellarSchedulerDispatchCycle(2)
	RecordStellarActionExecution(StellarActionOutcomeCompleted, 0)
	RecordStellarActionExecution(StellarActionOutcomeFailed, 0)
	RecordStellarActionExecution(StellarActionOutcomeRetry, 0)
	RecordStellarActionExecution(StellarActionOutcomeIdempotentSkip, 0)

	app := fiber.New()
	app.Get("/metrics", Handler())

	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("failed to read metrics body: %v", err)
	}
	body := string(bodyBytes)

	for _, want := range []string{
		"console_stellar_scheduler_dispatch_cycles_total",
		"console_stellar_scheduler_actions_picked_up_total",
		"console_stellar_action_execution_duration_seconds",
		`console_stellar_action_outcomes_total{outcome="completed"}`,
		`console_stellar_action_outcomes_total{outcome="failed"}`,
		`console_stellar_action_outcomes_total{outcome="retry"}`,
		`console_stellar_action_outcomes_total{outcome="idempotent_skip"}`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("expected metrics output to contain %q, got:\n%s", want, body)
		}
	}
}

// TestStellarWatcherMetrics verifies that recording watcher poll cycles and
// errors increments the expected bounded series without introducing
// unbounded label values (e.g. no cluster name).
func TestStellarWatcherMetrics(t *testing.T) {
	RecordStellarWatcherPollCycle(0)
	RecordStellarWatcherPollError(StellarWatcherErrorListClusters)
	RecordStellarWatcherPollError(StellarWatcherErrorClusterPollPanic)

	app := fiber.New()
	app.Get("/metrics", Handler())

	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("failed to read metrics body: %v", err)
	}
	body := string(bodyBytes)

	for _, want := range []string{
		"console_stellar_watcher_poll_cycles_total",
		"console_stellar_watcher_poll_duration_seconds",
		`console_stellar_watcher_poll_errors_total{error_type="list_clusters"}`,
		`console_stellar_watcher_poll_errors_total{error_type="cluster_poll_panic"}`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("expected metrics output to contain %q, got:\n%s", want, body)
		}
	}
}

// TestStellarObserverMetrics verifies that recording observer tick cycles,
// errors, auto-watch creations, and nudge creations increments the expected
// bounded series without introducing unbounded label values (e.g. no user
// ID or cluster name).
func TestStellarObserverMetrics(t *testing.T) {
	RecordStellarObserverCycle(0)
	RecordStellarObserverError(StellarObserverErrorListUsers)
	RecordStellarObserverError(StellarObserverErrorNudgeGeneration)
	RecordStellarObserverAutoWatchCreated()
	RecordStellarObserverNudgeCreated()

	app := fiber.New()
	app.Get("/metrics", Handler())

	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("failed to read metrics body: %v", err)
	}
	body := string(bodyBytes)

	for _, want := range []string{
		"console_stellar_observer_cycles_total",
		"console_stellar_observer_cycle_duration_seconds",
		`console_stellar_observer_errors_total{error_type="list_users"}`,
		`console_stellar_observer_errors_total{error_type="nudge_generation"}`,
		"console_stellar_observer_auto_watches_created_total",
		"console_stellar_observer_nudges_created_total",
	} {
		if !strings.Contains(body, want) {
			t.Errorf("expected metrics output to contain %q, got:\n%s", want, body)
		}
	}
}

// TestGPUUtilizationWorkerMetrics verifies that recording GPU utilization
// worker scrape cycles, per-reservation outcomes, DCGM scrape errors, and
// alert send errors increments the expected bounded series.
func TestGPUUtilizationWorkerMetrics(t *testing.T) {
	RecordGPUUtilScrapeCycle(0)
	RecordGPUUtilReservationCollect(GPUUtilReservationOutcomeSuccess)
	RecordGPUUtilReservationCollect(GPUUtilReservationOutcomePodsError)
	RecordGPUUtilReservationCollect(GPUUtilReservationOutcomeNodesError)
	RecordGPUUtilReservationCollect(GPUUtilReservationOutcomeSnapshotError)
	RecordGPUUtilDCGMScrapeError()
	RecordGPUUtilAlertSendError()

	app := fiber.New()
	app.Get("/metrics", Handler())

	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("failed to read metrics body: %v", err)
	}
	body := string(bodyBytes)

	for _, want := range []string{
		"console_gpu_util_scrape_cycles_total",
		"console_gpu_util_scrape_duration_seconds",
		`console_gpu_util_reservation_collect_total{outcome="success"}`,
		`console_gpu_util_reservation_collect_total{outcome="pods_error"}`,
		`console_gpu_util_reservation_collect_total{outcome="nodes_error"}`,
		`console_gpu_util_reservation_collect_total{outcome="snapshot_error"}`,
		"console_gpu_util_dcgm_scrape_errors_total",
		"console_gpu_util_alert_send_errors_total",
	} {
		if !strings.Contains(body, want) {
			t.Errorf("expected metrics output to contain %q, got:\n%s", want, body)
		}
	}
}

// TestK8sClientAdapters verifies that the client-go instrumentation hooks
// wired up in Init record against the bounded console_k8s_client_* series,
// and that the observed labels never include the request path (only verb,
// host, method, code) so cardinality stays bounded across clusters.
func TestK8sClientAdapters(t *testing.T) {
	Init()

	resultAdapter{counter: k8sClientRequestsTotal}.Increment(context.Background(), "200", "GET", "cluster-a.example.com:6443")
	latencyAdapter{histogram: k8sClientRequestDuration}.Observe(context.Background(), "GET", url.URL{
		Host: "cluster-a.example.com:6443",
		Path: "/api/v1/namespaces/some-unbounded-namespace/pods/some-unbounded-pod",
	}, 42*time.Millisecond)

	app := fiber.New()
	app.Get("/metrics", Handler())
	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("reading metrics body: %v", err)
	}

	if !strings.Contains(string(body), `console_k8s_client_requests_total{code="200",host="cluster-a.example.com:6443",method="GET"}`) {
		t.Errorf("expected bounded console_k8s_client_requests_total series, got:\n%s", body)
	}
	if !strings.Contains(string(body), `console_k8s_client_request_duration_seconds_bucket{host="cluster-a.example.com:6443",verb="GET"`) {
		t.Errorf("expected bounded console_k8s_client_request_duration_seconds series, got:\n%s", body)
	}
	if strings.Contains(string(body), "some-unbounded-namespace") || strings.Contains(string(body), "some-unbounded-pod") {
		t.Errorf("raw request path leaked into k8s client metrics labels (unbounded cardinality):\n%s", body)
	}
}

// TestRecordNotificationSend verifies that alert-delivery attempts are
// recorded per bounded channel_type/outcome pair, and that the duration
// histogram series is populated without leaking a notifier ID into any
// label value.
func TestRecordNotificationSend(t *testing.T) {
	RecordNotificationSend("slack", NotificationOutcomeSent, 0)
	RecordNotificationSend("email", NotificationOutcomeFailed, 0)
	RecordNotificationSend("unknown", NotificationOutcomeFailed, 0)

	app := fiber.New()
	app.Get("/metrics", Handler())

	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("failed to read metrics body: %v", err)
	}
	body := string(bodyBytes)

	for _, want := range []string{
		"console_notification_send_duration_seconds",
		`console_notification_sends_total{channel_type="slack",outcome="sent"}`,
		`console_notification_sends_total{channel_type="email",outcome="failed"}`,
		`console_notification_sends_total{channel_type="unknown",outcome="failed"}`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("expected metrics output to contain %q, got:\n%s", want, body)
		}
	}
}

// TestRecordCSPReport verifies the CSP violation-report counter records
// each bounded outcome value, and that no report field (which can carry
// PII) ever reaches a label.
func TestRecordCSPReport(t *testing.T) {
	RecordCSPReport(CSPReportOutcomeAccepted)
	RecordCSPReport(CSPReportOutcomeAccepted)
	RecordCSPReport(CSPReportOutcomeRejectedBody)
	RecordCSPReport(CSPReportOutcomeRejectedParse)

	app := fiber.New()
	app.Get("/metrics", Handler())

	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("failed to read metrics body: %v", err)
	}
	body := string(bodyBytes)

	if !strings.Contains(body, "console_csp_reports_total") {
		t.Fatalf("expected metrics output to contain the CSP counter, got:\n%s", body)
	}
	// The counter is cumulative on the shared default registry (other tests
	// in this package also call Init), so assert presence of each outcome
	// series rather than exact values.
	for _, outcome := range []string{
		CSPReportOutcomeAccepted,
		CSPReportOutcomeRejectedBody,
		CSPReportOutcomeRejectedParse,
	} {
		want := `console_csp_reports_total{outcome="` + outcome + `"}`
		if !strings.Contains(body, want) {
			t.Errorf("expected metrics output to contain %q, got:\n%s", want, body)
		}
	}
}

// TestWebSocketMetrics verifies the connect/disconnect/reject counters and
// the active-connections gauge move as expected, and that the "reason"
// label on disconnects only ever takes the two fixed values callers pass.
func TestWebSocketMetrics(t *testing.T) {
	app := fiber.New()
	app.Get("/metrics", Handler())

	WebSocketConnected()
	WebSocketConnected()
	WebSocketDisconnected("normal")
	WebSocketDisconnected("slow_client")
	WebSocketRejected()

	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("failed to read metrics body: %v", err)
	}
	body := string(bodyBytes)

	if !strings.Contains(body, "console_websocket_connects_total 2") {
		t.Errorf("expected 2 recorded connects, got:\n%s", body)
	}
	if !strings.Contains(body, "console_websocket_connections_active 0") {
		t.Errorf("expected active gauge to net back to 0 after 2 connects + 2 disconnects, got:\n%s", body)
	}
	if !strings.Contains(body, `console_websocket_disconnects_total{reason="normal"} 1`) {
		t.Errorf("expected one 'normal' disconnect, got:\n%s", body)
	}
	if !strings.Contains(body, `console_websocket_disconnects_total{reason="slow_client"} 1`) {
		t.Errorf("expected one 'slow_client' disconnect, got:\n%s", body)
	}
	if !strings.Contains(body, "console_websocket_rejected_total 1") {
		t.Errorf("expected 1 recorded rejection, got:\n%s", body)
	}
}

// TestRecordSelfUpgradeTrigger verifies the self-upgrade trigger counter
// tracks outcomes by label, including a couple of the security-relevant
// rejection outcomes alongside success.
func TestRecordSelfUpgradeTrigger(t *testing.T) {
	RecordSelfUpgradeTrigger(SelfUpgradeOutcomeSuccess)
	RecordSelfUpgradeTrigger(SelfUpgradeOutcomeNonAdmin)
	RecordSelfUpgradeTrigger(SelfUpgradeOutcomeNonAdmin)
	RecordSelfUpgradeTrigger(SelfUpgradeOutcomeRBACDenied)
	RecordSelfUpgradeTrigger(SelfUpgradeOutcomePatchFailed)

	app := fiber.New()
	app.Get("/metrics", Handler())

	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("failed to read metrics body: %v", err)
	}
	body := string(bodyBytes)

	for _, want := range []string{
		`console_self_upgrade_trigger_total{outcome="success"} 1`,
		`console_self_upgrade_trigger_total{outcome="non_admin"} 2`,
		`console_self_upgrade_trigger_total{outcome="rbac_denied"} 1`,
		`console_self_upgrade_trigger_total{outcome="patch_failed"} 1`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("expected metrics output to contain %q, got:\n%s", want, body)
		}
	}
}

// TestTimelineCollectorMetrics verifies that recording Events Timeline
// collector poll cycles, errors, collected-event counts, and retention-sweep
// outcomes increments the expected bounded series without introducing
// unbounded label values (e.g. no cluster name).
func TestTimelineCollectorMetrics(t *testing.T) {
	RecordTimelinePollCycle(0)
	RecordTimelinePollError(TimelineErrorListClusters)
	RecordTimelinePollError(TimelineErrorClusterPoll)
	RecordTimelinePollError(TimelineErrorUpsert)
	RecordTimelinePollError(TimelineErrorSweep)
	RecordTimelineEventsCollected(3)
	RecordTimelineEventsCollected(0)
	RecordTimelineSweep(7, false)
	RecordTimelineSweep(0, true)
	// sweep with a store-reported row count (int64, matching
	// store.SweepOldEvents' RowsAffected return)
	RecordTimelineSweep(int64(2), false)

	app := fiber.New()
	app.Get("/metrics", Handler())

	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("failed to read metrics body: %v", err)
	}
	body := string(bodyBytes)

	for _, want := range []string{
		"console_timeline_poll_cycles_total",
		"console_timeline_poll_duration_seconds",
		"console_timeline_events_collected_total 3",
		`console_timeline_poll_errors_total{error_type="list_clusters"}`,
		`console_timeline_poll_errors_total{error_type="cluster_poll"}`,
		`console_timeline_poll_errors_total{error_type="upsert"}`,
		`console_timeline_poll_errors_total{error_type="sweep"}`,
		"console_timeline_sweep_cycles_total 3",
		"console_timeline_sweep_deleted_total 9",
	} {
		if !strings.Contains(body, want) {
			t.Errorf("expected metrics output to contain %q, got:\n%s", want, body)
		}
	}
}

// TestStoreLayerMetrics verifies the store-layer families record against
// the bounded console_store_* series and appear on the scraped /metrics
// output, and that ClassifySQLiteCode maps modernc.org/sqlite result codes
// onto the closed StoreError* enum without leaking error text.
func TestStoreLayerMetrics(t *testing.T) {
	RecordStoreSQLDuration(StoreOperationExec, 5*time.Millisecond)
	RecordStoreSQLDuration(StoreOperationQuery, 3*time.Millisecond)
	RecordStoreSQLError(StoreOperationExec, 5)  // SQLITE_BUSY
	RecordStoreSQLError(StoreOperationQuery, 6) // SQLITE_LOCKED
	RecordStoreSQLError(StoreOperationExec, 19) // SQLITE_CONSTRAINT
	RecordStoreSQLError(StoreOperationQuery, 11)
	RecordStoreSQLError(StoreOperationExec, 10)
	RecordStoreSQLError(StoreOperationQuery, 1) // generic -> other
	RecordStoreSQLError(StoreOperationExec, -1) // non-driver -> other
	RecordStoreMigrationApplied(4)
	RecordStoreMigrationApplied(0)
	RecordStoreMigrationFailure()
	RecordStoreMigrationPass(150 * time.Millisecond)
	RecordStorePoolStats(25, 3, 22, 7, 2.5)
	RecordStorePoolStats(25, 3, 22, 0, 0)
	RecordStoreKBGapSweep(12, false)
	RecordStoreKBGapSweep(0, true)
	RecordStoreReadinessPing(12*time.Millisecond, false)
	RecordStoreReadinessPing(2*time.Second, true)
	RecordStoreReadinessPing(3*time.Second, true)

	app := fiber.New()
	app.Get("/metrics", Handler())

	req := httptest.NewRequest("GET", "/metrics", nil)
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("metrics scrape failed: %v", err)
	}

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("failed to read metrics body: %v", err)
	}
	body := string(bodyBytes)

	for _, want := range []string{
		"console_store_sql_duration_seconds",
		`console_store_sql_errors_total{error_type="busy",operation="exec"} 1`,
		`console_store_sql_errors_total{error_type="busy",operation="query"} 1`,
		`console_store_sql_errors_total{error_type="constraint",operation="exec"} 1`,
		`console_store_sql_errors_total{error_type="corrupt",operation="query"} 1`,
		`console_store_sql_errors_total{error_type="io_error",operation="exec"} 1`,
		`console_store_sql_errors_total{error_type="other",operation="query"} 1`,
		`console_store_sql_errors_total{error_type="other",operation="exec"} 1`,
		"console_store_migrations_applied_total 4",
		"console_store_migration_failures_total 1",
		"console_store_migration_duration_seconds",
		"console_store_pool_open_connections 25",
		"console_store_pool_in_use 3",
		"console_store_pool_idle 22",
		"console_store_pool_wait_count_total 7",
		"console_store_pool_wait_duration_seconds_total 2.5",
		"console_store_kb_gap_sweep_cycles_total 2",
		"console_store_kb_gap_sweep_deleted_total 12",
		`console_store_readiness_failures_total{outcome="failed"} 2`,
		"console_store_readiness_ping_duration_seconds",
	} {
		if !strings.Contains(body, want) {
			t.Errorf("expected metrics output to contain %q, got:\n%s", want, body)
		}
	}

	// The classification map must be total over the enum: every code maps
	// to exactly one declared constant.
	classifications := map[string]bool{
		StoreErrorBusy: false, StoreErrorConstraint: false,
		StoreErrorCorrupt: false, StoreErrorIO: false, StoreErrorOther: false,
	}
	for _, code := range []int{5, 6, 19, 11, 10, 10 | (1 << 8), 1, 7, -1, 0} {
		classifications[ClassifySQLiteCode(code)] = true
	}
	for label, seen := range classifications {
		if !seen {
			t.Errorf("ClassifySQLiteCode never produced declared label %q in the sample set", label)
		}
	}
}
