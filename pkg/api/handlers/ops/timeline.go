package ops

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/kubestellar/console/pkg/safego"

	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
	"github.com/kubestellar/console/pkg/api/handlers/internal/httputil"
	"github.com/kubestellar/console/pkg/api/handlers/stellar"
	consolemetrics "github.com/kubestellar/console/pkg/api/metrics"
	"github.com/kubestellar/console/pkg/k8s"
	"github.com/kubestellar/console/pkg/store"
)

// ---------------------------------------------------------------------------
// Named constants (no magic numbers)
// ---------------------------------------------------------------------------

// eventPollInterval is how often the collector polls clusters for events.
const eventPollInterval = 60 * time.Second

// eventRetentionSweepInterval is how often the retention sweep runs.
const eventRetentionSweepInterval = 1 * time.Hour

// defaultEventRetentionDays is the fallback when KSC_EVENT_RETENTION_DAYS is
// unset or invalid.
const defaultEventRetentionDays = 7

// clusterListTimeout caps the HealthyClusters call in the background
// collector so a hung API server cannot block the event poll loop.
const clusterListTimeout = 15 * time.Second

// eventCollectTimeout is the per-cluster fetch timeout.
const eventCollectTimeout = 15 * time.Second

// maxTimelineWorkers bounds the number of simultaneous per-cluster goroutines
// in the background collector to prevent unbounded fan-out.
const maxTimelineWorkers = 10

// eventsPerClusterLimit caps the number of events fetched per cluster per poll.
const eventsPerClusterLimit = 200

// timelineDefaultLimit is the default limit for the GET /api/timeline endpoint.
const timelineDefaultLimit = 100

// timelineMaxLimit is the hard upper bound for timeline query results.
const timelineMaxLimit = 1000

// demoTimelineSpanHours defines how far back demo events extend.
const demoTimelineSpanHours = 24

// ---------------------------------------------------------------------------
// TimelineHandler
// ---------------------------------------------------------------------------

// StellarEventSink is the minimal interface TimelineHandler uses to forward
// every collected cluster event to Stellar. Decouples timeline from the
// concrete StellarHandler type and keeps the dependency one-way.
type StellarEventSink interface {
	ProcessEvent(ctx context.Context, event stellar.IncomingEvent)
}

// timelineClient is the narrow interface TimelineHandler requires from the
// cluster layer. *k8s.MultiClusterClient satisfies it implicitly.
type timelineClient interface {
	HealthyClusters(ctx context.Context) (healthy []k8s.ClusterInfo, offline []k8s.ClusterInfo, err error)
	GetEvents(ctx context.Context, contextName, namespace string, limit int, fieldSelectors ...string) ([]k8s.Event, error)
}

// TimelineHandler serves the GET /api/timeline endpoint and owns the
// background event journal collector goroutine.
type TimelineHandler struct {
	store       store.Store
	k8sClient   timelineClient
	stellarSink StellarEventSink
}

// NewTimelineHandler creates a TimelineHandler.
// Accepts the full *k8s.MultiClusterClient at the call-site but stores it as
// the narrow timelineClient interface so tests can substitute a simple mock.
func NewTimelineHandler(s store.Store, k8sClient *k8s.MultiClusterClient) *TimelineHandler {
	h := &TimelineHandler{store: s}
	if k8sClient != nil {
		h.k8sClient = k8sClient
	}
	return h
}

// SetStellarEventSink wires Stellar's ProcessEvent into the collector loop.
// Optional — when unset (e.g. self-hosted without Stellar), event collection
// still works, it just doesn't fan out to Stellar's notification pipeline.
func (h *TimelineHandler) SetStellarEventSink(sink StellarEventSink) {
	h.stellarSink = sink
}

// HasStellarEventSink reports whether the collector currently fans out to
// Stellar. Production wiring must leave this true (#25490); a false value
// means the 60-second event journal polls never reach Stellar's pipeline.
func (h *TimelineHandler) HasStellarEventSink() bool {
	return h.stellarSink != nil
}

// GetTimeline handles GET /api/timeline.
// Query params: cluster, namespace, since, until, kind, limit.
func (h *TimelineHandler) GetTimeline(c *fiber.Ctx) error {
	if httputil.IsDemoMode(c) {
		return c.JSON(demoTimelineEvents())
	}

	filter := store.TimelineFilter{
		Cluster:   c.Query("cluster"),
		Namespace: c.Query("namespace"),
		Since:     c.Query("since"),
		Until:     c.Query("until"),
		Kind:      c.Query("kind"),
	}

	if limitStr := c.Query("limit"); limitStr != "" {
		if v, err := strconv.Atoi(limitStr); err == nil && v > 0 {
			filter.Limit = v
		}
	}
	if filter.Limit <= 0 {
		filter.Limit = timelineDefaultLimit
	}
	if filter.Limit > timelineMaxLimit {
		filter.Limit = timelineMaxLimit
	}

	events, err := h.store.QueryTimeline(c.Context(), filter)
	if err != nil {
		slog.Error("[Timeline] query failed", "error", err)
		return fiber.NewError(fiber.StatusInternalServerError, "Failed to query timeline")
	}
	return c.JSON(events)
}

// ---------------------------------------------------------------------------
// Background collector
// ---------------------------------------------------------------------------

// StartEventCollector launches the background goroutine that polls clusters
// for events and writes them to the store. It stops when done is closed.
func (h *TimelineHandler) StartEventCollector(done <-chan struct{}) {
	if h.k8sClient == nil {
		slog.Info("[Timeline] no k8s client — event collector disabled")
		return
	}
	safego.GoWith("timeline/event-collector", func() { h.runCollector(done) })
}

func (h *TimelineHandler) runCollector(done <-chan struct{}) {
	slog.Info("[Timeline] event collector started",
		"poll_interval", eventPollInterval,
		"retention_days", retentionDays())

	pollTicker := time.NewTicker(eventPollInterval)
	defer pollTicker.Stop()

	sweepTicker := time.NewTicker(eventRetentionSweepInterval)
	defer sweepTicker.Stop()

	// Run an initial collection immediately.
	h.collectAll()

	for {
		select {
		case <-done:
			slog.Info("[Timeline] event collector stopping")
			return
		case <-pollTicker.C:
			h.collectAll()
		case <-sweepTicker.C:
			h.sweepOld()
		}
	}
}

func (h *TimelineHandler) collectAll() {
	start := time.Now()
	ctx, cancel := context.WithTimeout(context.Background(), clusterListTimeout)
	defer cancel()
	healthy, _, err := h.k8sClient.HealthyClusters(ctx)
	if err != nil {
		slog.Error("[Timeline] failed to list clusters", "error", err)
		consolemetrics.RecordTimelinePollError(consolemetrics.TimelineErrorListClusters)
		return
	}

	var wg sync.WaitGroup
	var collectedMu sync.Mutex
	collected := 0
	sem := make(chan struct{}, maxTimelineWorkers)
	for _, ci := range healthy {
		sem <- struct{}{}
		wg.Add(1)
		cluster := ci
		safego.GoWith("timeline/"+cluster.Name, func() {
			defer func() { <-sem }()
			defer wg.Done()
			inserted := h.collectCluster(cluster)
			collectedMu.Lock()
			collected += inserted
			collectedMu.Unlock()
		})
	}
	wg.Wait()
	consolemetrics.RecordTimelinePollCycle(time.Since(start))
	consolemetrics.RecordTimelineEventsCollected(collected)
}

// collectCluster fetches events for one cluster, upserts them into the
// store, and fans each one out to the Stellar sink. It returns the number of
// events successfully upserted (the caller aggregates this into
// console_timeline_events_collected_total). Errors are logged per cluster
// and counted in console_timeline_poll_errors_total with bounded
// error_type values; the cluster name itself stays in logs only.
func (h *TimelineHandler) collectCluster(ci k8s.ClusterInfo) int {
	ctx, cancel := context.WithTimeout(context.Background(), eventCollectTimeout)
	defer cancel()

	events, err := h.k8sClient.GetEvents(ctx, ci.Name, "", eventsPerClusterLimit)
	if err != nil {
		slog.Warn("[Timeline] collect failed",
			"cluster", ci.Name, "error", err)
		consolemetrics.RecordTimelinePollError(consolemetrics.TimelineErrorClusterPoll)
		return 0
	}

	var inserted int
	for _, ev := range events {
		kind, name := parseObject(ev.Object)
		ce := store.ClusterEvent{
			ID:                 uuid.NewString(),
			ClusterName:        ci.Name,
			Namespace:          ev.Namespace,
			EventType:          ev.Type,
			Reason:             ev.Reason,
			Message:            ev.Message,
			InvolvedObjectKind: kind,
			InvolvedObjectName: name,
			EventUID:           fmt.Sprintf("%s/%s", ci.Name, ev.Object+"/"+ev.Reason+"/"+ev.Namespace),
			EventCount:         ev.Count,
			FirstSeen:          ev.FirstSeen,
			LastSeen:           ev.LastSeen,
		}
		if ce.FirstSeen == "" {
			ce.FirstSeen = time.Now().UTC().Format(time.RFC3339)
		}
		if ce.LastSeen == "" {
			ce.LastSeen = ce.FirstSeen
		}

		if err := h.store.InsertOrUpdateEvent(ctx, ce); err != nil {
			slog.Warn("[Timeline] upsert failed",
				"cluster", ci.Name, "error", err)
			consolemetrics.RecordTimelinePollError(consolemetrics.TimelineErrorUpsert)
			continue
		}
		inserted++

		// Fan out to Stellar so the assistant sees the same events the
		// console event-stream card surfaces. Without this hop, Stellar
		// was blind to anything except the test ingest endpoint.
		if h.stellarSink != nil {
			h.stellarSink.ProcessEvent(ctx, stellar.IncomingEvent{
				Cluster:   ci.Name,
				Namespace: ev.Namespace,
				Name:      name,
				Kind:      kind,
				Reason:    ev.Reason,
				Message:   ev.Message,
				Type:      ev.Type,
				Count:     ev.Count,
			})
		}
	}
	if inserted > 0 {
		slog.Debug("[Timeline] collected events",
			"cluster", ci.Name, "count", inserted)
	}
	return inserted
}

// parseObject splits "Kind/Name" into its parts.
func parseObject(obj string) (kind, name string) {
	idx := strings.IndexByte(obj, '/')
	if idx < 0 {
		return obj, ""
	}
	return obj[:idx], obj[idx+1:]
}

func (h *TimelineHandler) sweepOld() {
	ctx, cancel := context.WithTimeout(context.Background(), eventCollectTimeout)
	defer cancel()
	deleted, err := h.store.SweepOldEvents(ctx, retentionDays())
	if err != nil {
		slog.Error("[Timeline] sweep failed", "error", err)
		consolemetrics.RecordTimelinePollError(consolemetrics.TimelineErrorSweep)
		consolemetrics.RecordTimelineSweep(0, true)
		return
	}
	consolemetrics.RecordTimelineSweep(deleted, false)
	if deleted > 0 {
		slog.Info("[Timeline] swept old events", "deleted", deleted)
	}
}

func retentionDays() int {
	if v := os.Getenv("KSC_EVENT_RETENTION_DAYS"); v != "" {
		if days, err := strconv.Atoi(v); err == nil && days > 0 {
			return days
		}
	}
	return defaultEventRetentionDays
}

// ---------------------------------------------------------------------------
// Demo mode data
// ---------------------------------------------------------------------------

func demoTimelineEvents() []store.ClusterEvent {
	now := time.Now().UTC()
	clusters := []string{"kind-ks1", "kind-ks2", "gke-prod-us-east1"}
	reasons := []struct {
		reason  string
		evType  string
		kind    string
		name    string
		message string
	}{
		{"ScalingReplicaSet", "Normal", "Deployment", "nginx-ingress", "Scaled up replica set nginx-ingress-7f8b6c to 3"},
		{"SuccessfulCreate", "Normal", "ReplicaSet", "api-server-5d9f8a", "Created pod: api-server-5d9f8a-xk92m"},
		{"Killing", "Normal", "Pod", "worker-batch-j29sl", "Stopping container worker"},
		{"FailedScheduling", "Warning", "Pod", "gpu-train-abc12", "0/4 nodes are available: insufficient nvidia.com/gpu"},
		{"Pulling", "Normal", "Pod", "frontend-v2-lm84n", "Pulling image \"ghcr.io/kubestellar/frontend:v2.1.0\""},
		{"Pulled", "Normal", "Pod", "frontend-v2-lm84n", "Successfully pulled image in 3.2s"},
		{"Started", "Normal", "Pod", "monitoring-agent-qr7x", "Started container prometheus-exporter"},
	}

	events := make([]store.ClusterEvent, 0, len(clusters)*len(reasons))
	for ci, cluster := range clusters {
		for ri, r := range reasons {
			minutesAgo := (ci*len(reasons) + ri) * 47 // spread events over demo window
			if minutesAgo > demoTimelineSpanHours*60 {
				minutesAgo = demoTimelineSpanHours * 60
			}
			t := now.Add(-time.Duration(minutesAgo) * time.Minute)
			events = append(events, store.ClusterEvent{
				ID:                 uuid.NewString(),
				ClusterName:        cluster,
				Namespace:          "default",
				EventType:          r.evType,
				Reason:             r.reason,
				Message:            r.message,
				InvolvedObjectKind: r.kind,
				InvolvedObjectName: r.name,
				EventUID:           fmt.Sprintf("demo-%s-%s-%d", cluster, r.reason, ri),
				EventCount:         1,
				FirstSeen:          t.Format(time.RFC3339),
				LastSeen:           t.Format(time.RFC3339),
				RecordedAt:         t.Format(time.RFC3339),
			})
		}
	}
	return events
}
