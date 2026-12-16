package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"sort"
	"time"

	"github.com/kubestellar/console/pkg/agent/httputil"
	"github.com/kubestellar/console/pkg/agent/kube"
	"github.com/kubestellar/console/pkg/sanitize"
)

// Drasi constants, mirroring the backend's Drasi platform proxy contract
// (pkg/api/handlers/mcp/drasi_proxy.go): drasi-platform exposes its REST API
// on the in-cluster `drasi-api` Service in `drasi-system`, reachable through
// the Kubernetes API server's built-in Service proxy (issue #25816 — the
// three Drasi read hooks were migrated to ${LOCAL_AGENT_HTTP_URL}/drasi/* as
// URL-only swaps and these routes never landed).
const (
	// drasiPlatformNamespace is where drasi-platform installs its drasi-api
	// Service, matching `drasi init` defaults.
	drasiPlatformNamespace = "drasi-system"

	// drasiPlatformServiceName is the Service exposing drasi-platform's API.
	drasiPlatformServiceName = "drasi-api"

	// drasiPlatformServicePort is the named port on the drasi-api Service.
	drasiPlatformServicePort = "8080"

	// drasiFetchTimeout bounds one Drasi platform API read.
	drasiFetchTimeout = 15 * time.Second
)

// drasiResourceKind identifies one of the three Drasi platform resource
// kinds the read endpoints aggregate.
type drasiResourceKind string

const (
	drasiKindSource   drasiResourceKind = "source"
	drasiKindQuery    drasiResourceKind = "continuousQueries"
	drasiKindReaction drasiResourceKind = "reaction"
)

// drasiPlatformResourcePath maps a kind to the platform API path the
// Service proxy forwards to.
func drasiPlatformResourcePath(kind drasiResourceKind) string {
	switch kind {
	case drasiKindSource:
		return "v1/sources"
	case drasiKindQuery:
		return "v1/continuousQueries"
	case drasiKindReaction:
		return "v1/reactions"
	default:
		return ""
	}
}

// drasiResource is the minimal shape of one Drasi platform resource the
// endpoints consume: an id plus whatever spec/status the upstream returns.
type drasiResource struct {
	ID   string                 `json:"id"`
	Spec map[string]interface{} `json:"spec,omitempty"`
}

// drasiResourceList is the platform list response shape.
type drasiResourceList struct {
	Items []drasiResource `json:"items"`
}

// fetchDrasiResources lists one Drasi resource kind from the drasi-api
// Service on the named cluster, via the Kubernetes API server's Service
// proxy (the same mechanism the backend's Drasi proxy uses for
// target=platform). A cluster without Drasi installed fails the Service
// proxy lookup and yields an error, not an empty list, so the caller can
// distinguish "not installed" from "installed and empty".
func (s *Server) fetchDrasiResources(ctx context.Context, cluster string, kind drasiResourceKind) ([]drasiResource, error) {
	client, err := s.k8sClient.GetClient(cluster)
	if err != nil {
		return nil, err
	}

	path := drasiPlatformResourcePath(kind)
	if path == "" {
		return nil, fmt.Errorf("unknown drasi resource kind %q", kind)
	}

	raw, err := client.CoreV1().
		Services(drasiPlatformNamespace).
		ProxyGet("http", drasiPlatformServiceName, drasiPlatformServicePort, path, nil).
		DoRaw(ctx)
	if err != nil {
		return nil, err
	}

	var list drasiResourceList
	if jsonErr := json.Unmarshal(raw, &list); jsonErr != nil {
		return nil, fmt.Errorf("parse drasi %s list: %w", kind, jsonErr)
	}
	return list.Items, nil
}

// drasiClusterForRequest resolves which cluster to read Drasi from: an
// explicit ?cluster=, otherwise the first healthy cluster (the three hooks
// call fixed paths with no connection parameters, so a single-cluster
// default matches how the dashboard renders without a picker selection).
// errInvalidDrasiCluster marks a ?cluster= value that failed
// kube.ValidateKubeContext: a client error answered 400, unlike a cluster
// resolution failure which keeps the not-installed contract below.
var errInvalidDrasiCluster = errors.New("invalid cluster parameter")

func (s *Server) drasiClusterForRequest(r *http.Request) (string, error) {
	if cluster := r.URL.Query().Get("cluster"); cluster != "" {
		// SECURITY: validate the caller-supplied cluster name against the
		// kubecontext-safe character set before it reaches GetClient
		// (#7171, #7175, #25916) — every sibling of the #25816 series
		// validates this parameter; the drasi read endpoints must too.
		if err := kube.ValidateKubeContext(cluster); err != nil {
			return "", fmt.Errorf("%w: %w", errInvalidDrasiCluster, err)
		}
		return cluster, nil
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentDefaultTimeout)
	defer cancel()

	clusters, _, err := s.k8sClient.HealthyClusters(ctx)
	if err != nil {
		return "", err
	}
	if len(clusters) == 0 {
		return "", fmt.Errorf("no healthy clusters")
	}

	// Deterministic choice: sort names so the default does not flap between
	// polls when HealthyClusters returns in varying order.
	names := make([]string, 0, len(clusters))
	for _, cl := range clusters {
		names = append(names, cl.Name)
	}
	sort.Strings(names)
	return names[0], nil
}

// handleDrasiReadHTTP serves the three Drasi read endpoints the frontend
// hooks pin (/drasi/topology, /drasi/health, /drasi/pipelines). kind selects
// the aggregation; each response shape matches the hook's expected
// Backend*Response interface.
func (s *Server) handleDrasiReadHTTP(kind drasiResourceKind) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !httputil.RequireJSON(s, w, r) {
			return
		}

		if s.k8sClient == nil {
			writeJSONError(w, http.StatusServiceUnavailable, "k8s client not initialized")
			return
		}

		cluster, err := s.drasiClusterForRequest(r)
		if err != nil {
			// A malformed ?cluster= is a client error: 400, the same
			// answer every #25816-series sibling gives an invalid cluster
			// name (#25916).
			if errors.Is(err, errInvalidDrasiCluster) {
				writeJSONError(w, http.StatusBadRequest, "invalid cluster parameter")
				return
			}
			// "No cluster to read from" is the not-installed answer for
			// Drasi exactly as an unreachable platform is: the three hooks
			// call fixed paths with no connection parameters, and a
			// deployment with zero healthy clusters has no Drasi to read.
			// The empty-but-OK payload keeps the cards on their empty
			// states instead of a 3-strike failure banner (the same
			// contract writeDrasiNotInstalled serves for a lookup that
			// fails on a resolvable cluster).
			slog.Warn("drasi: cluster resolution failed", "error", sanitize.LogString(err.Error()))
			s.writeDrasiNotInstalled(w, "", err)
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), drasiFetchTimeout)
		defer cancel()

		sources, err := s.fetchDrasiResources(ctx, cluster, drasiKindSource)
		if err != nil {
			s.writeDrasiNotInstalled(w, cluster, err)
			return
		}
		queries, err := s.fetchDrasiResources(ctx, cluster, drasiKindQuery)
		if err != nil {
			s.writeDrasiNotInstalled(w, cluster, err)
			return
		}
		reactions, err := s.fetchDrasiResources(ctx, cluster, drasiKindReaction)
		if err != nil {
			s.writeDrasiNotInstalled(w, cluster, err)
			return
		}

		switch kind {
		case drasiKindSource:
			writeJSON(w, s.buildDrasiTopology(sources, queries, reactions))
		case drasiKindQuery:
			writeJSON(w, s.buildDrasiHealth(sources, queries, reactions))
		case drasiKindReaction:
			writeJSON(w, s.buildDrasiPipelines(sources, queries, reactions))
		default:
			writeJSONError(w, http.StatusInternalServerError, "unknown drasi endpoint")
		}
	}
}

// writeDrasiNotInstalled answers a Drasi read whose platform lookup failed
// with the empty payload the hooks' fallback expects: they treat non-OK as
// failure and fall back to demo data, so an empty-but-OK body is the
// "installed nowhere here" answer, keeping the card on its empty state
// rather than a 3-strike failure banner.
func (s *Server) writeDrasiNotInstalled(w http.ResponseWriter, cluster string, err error) {
	slog.Debug("drasi: platform not reachable on cluster",
		"cluster", sanitize.LogString(cluster), "error", sanitize.LogString(err.Error()))
	writeJSON(w, map[string]interface{}{
		"topology":  drasiEmptyTopology(),
		"health":    drasiEmptyHealth(),
		"pipelines": []interface{}{},
	})
}

// drasiTopologyResponse is the /drasi/topology response shape the
// useCachedDrasiTopology hook pins: {"topology": DrasiTopologyData}.
type drasiTopologyResponse struct {
	Topology drasiTopologyData `json:"topology"`
}

// drasiTopologyData mirrors the frontend's DrasiTopologyData interface
// (nodes/edges plus summary counters).
type drasiTopologyData struct {
	Nodes          []drasiTopologyNode `json:"nodes"`
	Edges          []drasiTopologyEdge `json:"edges"`
	TotalSources   int                 `json:"totalSources"`
	TotalQueries   int                 `json:"totalQueries"`
	TotalReactions int                 `json:"totalReactions"`
	ConnectedPairs int                 `json:"connectedPairs"`
	OrphanedNodes  int                 `json:"orphanedNodes"`
}

type drasiTopologyNode struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Type   string `json:"type"`
	Status string `json:"status"`
	Kind   string `json:"kind"`
}

type drasiTopologyEdge struct {
	From string `json:"from"`
	To   string `json:"to"`
}

func drasiEmptyTopology() drasiTopologyData {
	return drasiTopologyData{
		Nodes: []drasiTopologyNode{},
		Edges: []drasiTopologyEdge{},
	}
}

// buildDrasiTopology aggregates the three resource lists into the topology
// shape: every resource is a node; an edge links a source to a query or a
// query to a reaction when the reaction/query spec references the other's
// id (Drasi specs reference sources by id in their `spec.sources` array).
func (s *Server) buildDrasiTopology(sources, queries, reactions []drasiResource) drasiTopologyResponse {
	data := drasiEmptyTopology()
	data.TotalSources = len(sources)
	data.TotalQueries = len(queries)
	data.TotalReactions = len(reactions)

	linked := make(map[string]bool)

	for _, src := range sources {
		data.Nodes = append(data.Nodes, drasiTopologyNode{
			ID: "src-" + src.ID, Name: src.ID, Type: "source", Status: drasiResourceStatus(src), Kind: drasiResourceKindLabel(src),
		})
	}
	for _, q := range queries {
		data.Nodes = append(data.Nodes, drasiTopologyNode{
			ID: "q-" + q.ID, Name: q.ID, Type: "query", Status: drasiResourceStatus(q), Kind: drasiResourceKindLabel(q),
		})
		// Edges: each source this query reads.
		for _, srcID := range drasiSpecReferences(q, "sources") {
			data.Edges = append(data.Edges, drasiTopologyEdge{From: "src-" + srcID, To: "q-" + q.ID})
			linked["src-"+srcID] = true
			linked["q-"+q.ID] = true
			data.ConnectedPairs++
		}
	}
	for _, re := range reactions {
		data.Nodes = append(data.Nodes, drasiTopologyNode{
			ID: "r-" + re.ID, Name: re.ID, Type: "reaction", Status: drasiResourceStatus(re), Kind: drasiResourceKindLabel(re),
		})
		for _, qID := range drasiSpecReferences(re, "queries") {
			data.Edges = append(data.Edges, drasiTopologyEdge{From: "q-" + qID, To: "r-" + re.ID})
			linked["q-"+qID] = true
			linked["r-"+re.ID] = true
			data.ConnectedPairs++
		}
	}

	for _, node := range data.Nodes {
		if !linked[node.ID] {
			data.OrphanedNodes++
		}
	}

	return drasiTopologyResponse{Topology: data}
}

// drasiHealthResponse is the /drasi/health response shape the
// useCachedDrasiHealth hook pins: {"health": DrasiHealthSummary}.
type drasiHealthResponse struct {
	Health drasiHealthSummary `json:"health"`
}

// drasiHealthSummary mirrors the frontend's DrasiHealthSummary interface.
type drasiHealthSummary struct {
	OverallHealth    string                     `json:"overallHealth"`
	Pipelines        []drasiPipelineHealthEntry `json:"pipelines"`
	TotalSources     int                        `json:"totalSources"`
	HealthySources   int                        `json:"healthySources"`
	TotalQueries     int                        `json:"totalQueries"`
	HealthyQueries   int                        `json:"healthyQueries"`
	TotalReactions   int                        `json:"totalReactions"`
	HealthyReactions int                        `json:"healthyReactions"`
}

type drasiPipelineHealthEntry struct {
	PipelineName     string  `json:"pipelineName"`
	Health           string  `json:"health"`
	SourcesTotal     int     `json:"sourcesTotal"`
	SourcesHealthy   int     `json:"sourcesHealthy"`
	QueriesTotal     int     `json:"queriesTotal"`
	QueriesHealthy   int     `json:"queriesHealthy"`
	ReactionsTotal   int     `json:"reactionsTotal"`
	ReactionsHealthy int     `json:"reactionsHealthy"`
	UptimePct        float64 `json:"uptimePct"`
	LastCheckedAt    string  `json:"lastCheckedAt"`
}

func drasiEmptyHealth() drasiHealthSummary {
	return drasiHealthSummary{
		OverallHealth: "healthy",
		Pipelines:     []drasiPipelineHealthEntry{},
	}
}

// buildDrasiHealth aggregates the three resource lists into the health
// summary shape: one pipeline entry per query (a Drasi "pipeline" spans the
// sources a query reads and the reactions it feeds), plus fleet totals.
func (s *Server) buildDrasiHealth(sources, queries, reactions []drasiResource) drasiHealthResponse {
	summary := drasiEmptyHealth()
	summary.TotalSources = len(sources)
	summary.TotalQueries = len(queries)
	summary.TotalReactions = len(reactions)
	for _, src := range sources {
		if drasiResourceHealthy(src) {
			summary.HealthySources++
		}
	}
	for _, q := range queries {
		if drasiResourceHealthy(q) {
			summary.HealthyQueries++
		}
	}
	for _, re := range reactions {
		if drasiResourceHealthy(re) {
			summary.HealthyReactions++
		}
	}

	now := time.Now().UTC().Format(time.RFC3339)
	for _, q := range queries {
		srcTotal, srcHealthy := 0, 0
		for _, srcID := range drasiSpecReferences(q, "sources") {
			srcTotal++
			for _, src := range sources {
				if src.ID == srcID && drasiResourceHealthy(src) {
					srcHealthy++
					break
				}
			}
		}
		reTotal, reHealthy := 0, 0
		for _, re := range reactions {
			for _, qID := range drasiSpecReferences(re, "queries") {
				if qID == q.ID {
					reTotal++
					if drasiResourceHealthy(re) {
						reHealthy++
					}
					break
				}
			}
		}

		entry := drasiPipelineHealthEntry{
			PipelineName:     q.ID,
			Health:           "healthy",
			SourcesTotal:     srcTotal,
			SourcesHealthy:   srcHealthy,
			QueriesTotal:     1,
			QueriesHealthy:   0,
			ReactionsTotal:   reTotal,
			ReactionsHealthy: reHealthy,
			UptimePct:        drasiResourceUptime(q),
			LastCheckedAt:    now,
		}
		if drasiResourceHealthy(q) {
			entry.QueriesHealthy = 1
		} else {
			entry.Health = "degraded"
		}
		if srcHealthy < srcTotal || reHealthy < reTotal {
			entry.Health = "degraded"
		}
		summary.Pipelines = append(summary.Pipelines, entry)
	}

	if len(queries) > 0 {
		degraded := false
		for _, p := range summary.Pipelines {
			if p.Health != "healthy" {
				degraded = true
				break
			}
		}
		if degraded {
			summary.OverallHealth = "degraded"
		}
	}

	return drasiHealthResponse{Health: summary}
}

// drasiPipelinesResponse is the /drasi/pipelines response shape the
// useCachedDrasiPipelines hook pins: {"pipelines": DrasiPipelineData[]}.
type drasiPipelinesResponse struct {
	Pipelines []drasiPipelineData `json:"pipelines"`
}

// drasiPipelineData mirrors the frontend's DrasiPipelineData interface.
type drasiPipelineData struct {
	PipelineName           string `json:"pipelineName"`
	Status                 string `json:"status"`
	ContinuousQueriesCount int    `json:"continuousQueriesCount"`
	ReactionsCount         int    `json:"reactionsCount"`
	LastEventAt            string `json:"lastEventAt"`
}

func (s *Server) buildDrasiPipelines(sources, queries, reactions []drasiResource) drasiPipelinesResponse {
	resp := drasiPipelinesResponse{Pipelines: []drasiPipelineData{}}

	for _, q := range queries {
		reCount := 0
		for _, re := range reactions {
			for _, qID := range drasiSpecReferences(re, "queries") {
				if qID == q.ID {
					reCount++
					break
				}
			}
		}

		// The card's STATUS_CONFIG (web/src/components/cards/
		// DrasiPipelines.tsx) defines only running | stopped | error with
		// no fallback lookup, so the handler must never emit a status the
		// card cannot render (a "pending" value would crash the pipelines
		// list on real data). An unhealthy query maps to the card's
		// "stopped" state; healthy maps to "running".
		status := "stopped"
		if drasiResourceHealthy(q) {
			status = "running"
		}
		resp.Pipelines = append(resp.Pipelines, drasiPipelineData{
			PipelineName:           q.ID,
			Status:                 status,
			ContinuousQueriesCount: 1,
			ReactionsCount:         reCount,
			LastEventAt:            drasiResourceLastEvent(q),
		})
	}

	return resp
}

// drasiSpecReferences reads the id list the resource's spec uses to
// reference other resources (queries list their sources; reactions list
// their queries). Returns nil when the field is absent or not a list.
func drasiSpecReferences(res drasiResource, field string) []string {
	if res.Spec == nil {
		return nil
	}
	raw, ok := res.Spec[field]
	if !ok {
		return nil
	}
	list, ok := raw.([]interface{})
	if !ok {
		return nil
	}
	refs := make([]string, 0, len(list))
	for _, item := range list {
		switch v := item.(type) {
		case string:
			refs = append(refs, v)
		case map[string]interface{}:
			if id, ok := v["id"].(string); ok {
				refs = append(refs, id)
			}
		}
	}
	return refs
}

// drasiResourceStatus maps a resource's status field onto the topology
// node status vocabulary the frontend renders (ready/error/pending).
func drasiResourceStatus(res drasiResource) string {
	if res.Spec == nil {
		return "pending"
	}
	if status, ok := res.Spec["status"].(string); ok && status != "" {
		switch status {
		case "ready", "error", "pending":
			return status
		}
	}
	return "pending"
}

// drasiResourceKindLabel extracts the resource's kind label (the platform
// reports the connector/kind in the spec).
func drasiResourceKindLabel(res drasiResource) string {
	if res.Spec == nil {
		return ""
	}
	for _, field := range []string{"kind", "connector", "type"} {
		if kind, ok := res.Spec[field].(string); ok && kind != "" {
			return kind
		}
	}
	return ""
}

// drasiResourceHealthy reports whether a resource reports a healthy state.
// Absent status information counts as healthy: Drasi resources that have
// not reported a condition are still serving, and counting them as failing
// would flip whole dashboards red on a working install.
func drasiResourceHealthy(res drasiResource) bool {
	if res.Spec == nil {
		return true
	}
	switch status := res.Spec["status"].(type) {
	case string:
		return status != "error" && status != "failed"
	case map[string]interface{}:
		if state, ok := status["state"].(string); ok {
			return state != "error" && state != "failed"
		}
	}
	return true
}

// drasiResourceUptime reports a resource's uptime percentage from its
// status block; absent data reports 100 rather than 0 (no evidence of
// downtime is not downtime).
func drasiResourceUptime(res drasiResource) float64 {
	if res.Spec != nil {
		if status, ok := res.Spec["status"].(map[string]interface{}); ok {
			if uptime, ok := status["uptimePercentage"].(float64); ok {
				return uptime
			}
		}
	}
	return 100
}

// drasiResourceLastEvent reports a resource's last-event timestamp; absent
// data reports the zero time rather than fabricating one.
func drasiResourceLastEvent(res drasiResource) string {
	if res.Spec != nil {
		if status, ok := res.Spec["status"].(map[string]interface{}); ok {
			if ts, ok := status["lastEventAt"].(string); ok {
				return ts
			}
		}
	}
	return time.Time{}.UTC().Format(time.RFC3339)
}
