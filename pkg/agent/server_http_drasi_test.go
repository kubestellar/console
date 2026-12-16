package agent

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kubestellar/console/pkg/k8s"
)

// drasiTestResources is a representative seeded set: two sources, one query
// reading both, one reaction reading the query, and one orphan reaction.
func drasiTestResources() (sources, queries, reactions []drasiResource) {
	sources = []drasiResource{
		{ID: "pg-orders", Spec: map[string]interface{}{"kind": "PostgreSQL"}},
		{ID: "cosmos-users", Spec: map[string]interface{}{"kind": "CosmosDB"}},
	}
	queries = []drasiResource{
		{ID: "fraud-detect", Spec: map[string]interface{}{
			"kind":    "Cypher",
			"sources": []interface{}{"pg-orders", "cosmos-users"},
		}},
	}
	reactions = []drasiResource{
		{ID: "sse-dashboard", Spec: map[string]interface{}{
			"kind":    "SSE",
			"queries": []interface{}{"fraud-detect"},
			"status":  "ready",
		}},
		{ID: "orphan-reaction", Spec: map[string]interface{}{
			"kind":    "Webhook",
			"queries": []interface{}{},
		}},
	}
	return sources, queries, reactions
}

// TestBuildDrasiTopology verifies the topology aggregation: node counts,
// edges from spec references, connected-pair and orphan counters.
func TestBuildDrasiTopology(t *testing.T) {
	s := &Server{}
	sources, queries, reactions := drasiTestResources()

	resp := s.buildDrasiTopology(sources, queries, reactions)
	data := resp.Topology

	if data.TotalSources != 2 || data.TotalQueries != 1 || data.TotalReactions != 2 {
		t.Fatalf("Unexpected totals: %+v", data)
	}
	// Edges: 2 source->query + 1 query->reaction = 3.
	if len(data.Edges) != 3 || data.ConnectedPairs != 3 {
		t.Fatalf("Expected 3 edges, got %d (connectedPairs=%d)", len(data.Edges), data.ConnectedPairs)
	}
	// Orphans: only the reaction with no query references.
	if data.OrphanedNodes != 1 {
		t.Fatalf("Expected 1 orphan node, got %d", data.OrphanedNodes)
	}
	// Node ids carry the type prefixes the frontend's demo data uses.
	kinds := map[string]string{}
	for _, node := range data.Nodes {
		kinds[node.ID] = node.Type
	}
	if kinds["src-pg-orders"] != "source" || kinds["q-fraud-detect"] != "query" || kinds["r-sse-dashboard"] != "reaction" {
		t.Errorf("Unexpected node typing: %+v", kinds)
	}
}

// TestBuildDrasiHealth verifies the health aggregation: fleet totals,
// per-query pipeline entries, and the degraded roll-up when a reaction is
// not healthy.
func TestBuildDrasiHealth(t *testing.T) {
	s := &Server{}
	sources, queries, reactions := drasiTestResources()
	// Make the reaction report an error state.
	reactions[0].Spec["status"] = "error"

	resp := s.buildDrasiHealth(sources, queries, reactions)
	summary := resp.Health

	if summary.TotalSources != 2 || summary.TotalQueries != 1 || summary.TotalReactions != 2 {
		t.Fatalf("Unexpected totals: %+v", summary)
	}
	if summary.HealthyReactions != 1 {
		t.Fatalf("Expected 1 healthy reaction (the erroring one excluded), got %d", summary.HealthyReactions)
	}
	if len(summary.Pipelines) != 1 {
		t.Fatalf("Expected 1 pipeline entry, got %d", len(summary.Pipelines))
	}
	pipeline := summary.Pipelines[0]
	if pipeline.PipelineName != "fraud-detect" {
		t.Errorf("Expected pipeline named fraud-detect, got %q", pipeline.PipelineName)
	}
	if pipeline.SourcesTotal != 2 || pipeline.SourcesHealthy != 2 {
		t.Errorf("Unexpected source counts: %+v", pipeline)
	}
	if pipeline.ReactionsTotal != 1 || pipeline.ReactionsHealthy != 0 {
		t.Errorf("Unexpected reaction counts: %+v", pipeline)
	}
	if pipeline.Health != "degraded" || summary.OverallHealth != "degraded" {
		t.Errorf("Expected degraded health roll-up, got pipeline=%q overall=%q", pipeline.Health, summary.OverallHealth)
	}
}

// TestBuildDrasiPipelines verifies the pipelines aggregation: one entry per
// query with its reaction count and running/stopped status. The status
// vocabulary is pinned to the card's STATUS_CONFIG keys (running | stopped |
// error, DrasiPipelines.tsx) so an unhealthy query can never emit a value
// the card's no-fallback lookup cannot render.
func TestBuildDrasiPipelines(t *testing.T) {
	s := &Server{}
	sources, queries, reactions := drasiTestResources()

	resp := s.buildDrasiPipelines(sources, queries, reactions)

	if len(resp.Pipelines) != 1 {
		t.Fatalf("Expected 1 pipeline, got %d", len(resp.Pipelines))
	}
	pipeline := resp.Pipelines[0]
	if pipeline.PipelineName != "fraud-detect" || pipeline.ReactionsCount != 1 || pipeline.ContinuousQueriesCount != 1 {
		t.Errorf("Unexpected pipeline entry: %+v", pipeline)
	}
	if pipeline.Status != "running" {
		t.Errorf("Expected running status for a healthy query, got %q", pipeline.Status)
	}

	// An unhealthy query must map to "stopped" (in STATUS_CONFIG), never
	// a value the card cannot render.
	unhealthy := []drasiResource{{ID: "fraud-detect", Spec: map[string]interface{}{
		"kind":    "Cypher",
		"sources": []interface{}{"pg-orders"},
		"status":  "error",
	}}}
	resp = s.buildDrasiPipelines(sources, unhealthy, reactions)
	if len(resp.Pipelines) != 1 || resp.Pipelines[0].Status != "stopped" {
		t.Errorf("Expected stopped status for an unhealthy query, got %+v", resp.Pipelines)
	}
}

// TestDrasiSpecReferences verifies reference extraction handles strings,
// id objects, and absent fields.
func TestDrasiSpecReferences(t *testing.T) {
	res := drasiResource{ID: "x", Spec: map[string]interface{}{
		"sources": []interface{}{"a", map[string]interface{}{"id": "b"}, 42},
		"missing": "not-a-list",
	}}
	refs := drasiSpecReferences(res, "sources")
	if len(refs) != 2 || refs[0] != "a" || refs[1] != "b" {
		t.Errorf("Expected [a b], got %v", refs)
	}
	if drasiSpecReferences(res, "missing") != nil {
		t.Errorf("Expected nil for a non-list field")
	}
	if drasiSpecReferences(drasiResource{ID: "y"}, "sources") != nil {
		t.Errorf("Expected nil for a nil spec")
	}
}

// TestDrasiResourceHealthy verifies absent status counts as healthy (no
// evidence of downtime is not downtime) and error/failed count as unhealthy.
func TestDrasiResourceHealthy(t *testing.T) {
	cases := []struct {
		spec map[string]interface{}
		want bool
	}{
		{nil, true},
		{map[string]interface{}{}, true},
		{map[string]interface{}{"status": "ready"}, true},
		{map[string]interface{}{"status": "error"}, false},
		{map[string]interface{}{"status": "failed"}, false},
		{map[string]interface{}{"status": map[string]interface{}{"state": "error"}}, false},
		{map[string]interface{}{"status": map[string]interface{}{"state": "running"}}, true},
	}
	for _, tc := range cases {
		if got := drasiResourceHealthy(drasiResource{ID: "x", Spec: tc.spec}); got != tc.want {
			t.Errorf("drasiResourceHealthy(%v) = %v, want %v", tc.spec, got, tc.want)
		}
	}
}

// TestHandleDrasiReadHTTP_NotInstalled verifies the not-installed path: a
// cluster with no Drasi Service answers 200 with the empty payloads the
// hooks' fallback expects, keeping the cards on their empty states instead
// of a failure banner.
func TestHandleDrasiReadHTTP_NotInstalled(t *testing.T) {
	server := &Server{
		k8sClient:      drasiNoClusterClient(t),
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}
	req := httptest.NewRequest("GET", "/drasi/topology", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleDrasiReadHTTP(drasiKindSource)(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200 for not-installed Drasi, got %d. Body: %s", w.Code, w.Body.String())
	}
	var body map[string]interface{}
	if err := json.NewDecoder(w.Body).Decode(&body); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}
	topology, ok := body["topology"].(map[string]interface{})
	if !ok {
		t.Fatalf("Expected a topology key in the response, got %+v", body)
	}
	if count, _ := topology["totalSources"].(float64); count != 0 {
		t.Errorf("Expected empty topology, got %+v", topology)
	}
}

// drasiNoClusterClient returns a MultiClusterClient with no reachable
// cluster, forcing the drasi cluster-resolution path to its empty outcome.
func drasiNoClusterClient(t *testing.T) *k8s.MultiClusterClient {
	t.Helper()
	client, err := k8s.NewMultiClusterClient("")
	if err != nil {
		t.Fatalf("NewMultiClusterClient: %v", err)
	}
	return client
}

// TestHandleDrasiReadHTTP_InvalidCluster pins the #25916 guard: a
// ?cluster= value that fails kube.ValidateKubeContext answers 400 (the
// same answer every #25816-series sibling gives an invalid cluster name)
// instead of the not-installed empty payload, and never reaches
// GetClient.
func TestHandleDrasiReadHTTP_InvalidCluster(t *testing.T) {
	server := &Server{
		k8sClient:      drasiNoClusterClient(t),
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}
	req := httptest.NewRequest("GET", "/drasi/topology?cluster=..%2Fetc", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleDrasiReadHTTP(drasiKindSource)(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("Expected 400 for invalid cluster, got %d. Body: %s", w.Code, w.Body.String())
	}
}
