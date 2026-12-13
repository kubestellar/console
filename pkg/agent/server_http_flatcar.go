package agent

import (
	"context"
	"log/slog"
	"net/http"
	"strings"

	"github.com/kubestellar/console/pkg/agent/kube"
	"github.com/kubestellar/console/pkg/k8s"
	"github.com/kubestellar/console/pkg/sanitize"
)

// flatcarNodesFetchTimeout bounds the /flatcar/nodes fan-out. Node lists are
// small and fast on every cluster, so the default command timeout is plenty;
// the named constant keeps the intent readable where it is used.
const flatcarNodesFetchTimeout = agentCommandTimeout

// handleFlatcarNodesHTTP returns nodes running Flatcar Container Linux across
// all clusters. It is the kc-agent side of the contract the backend handler
// GetFlatcarNodes (pkg/api/handlers/mcp/resources.go) established at
// /api/mcp/flatcar/nodes: { nodes: FlatcarNodeInfo[], source } with the server
// filtering to nodes whose OSImage contains "flatcar" (issue #25816 — the
// frontend was migrated to this agent path in #7993 phase 4.5 and the route
// never landed).
func (s *Server) handleFlatcarNodesHTTP(w http.ResponseWriter, r *http.Request) {
	s.setCORSHeaders(w, r)
	w.Header().Set("Content-Type", "application/json")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	if !s.validateToken(r) {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	if s.k8sClient == nil {
		writeJSON(w, flatcarNodesResponse{Nodes: []k8s.FlatcarNodeInfo{}, Source: "agent"})
		return
	}

	// Optional single-cluster filter; empty lists every deduplicated cluster,
	// matching the backend handler's fan-out contract.
	cluster := r.URL.Query().Get("cluster")
	if cluster != "" {
		if err := kube.ValidateKubeContext(cluster); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid cluster parameter")
			return
		}
	}

	ctx, cancel := context.WithTimeout(r.Context(), flatcarNodesFetchTimeout)
	defer cancel()

	clusters, err := s.listClustersForFlatcar(ctx, cluster)
	if err != nil {
		slog.Warn("flatcar: failed to list clusters", "error", sanitize.LogString(err.Error()))
		writeJSONError(w, http.StatusServiceUnavailable, "cluster temporarily unavailable")
		return
	}

	nodes := fanOutClusters(s, ctx, "flatcar-nodes", clusters, func(clusterCtx context.Context, clusterName string) ([]k8s.FlatcarNodeInfo, error) {
		return s.k8sClient.GetFlatcarNodes(clusterCtx, clusterName)
	})

	writeJSON(w, flatcarNodesResponse{Nodes: nodes, Source: "agent"})
}

// flatcarNodesResponse is the JSON response shape for /flatcar/nodes,
// mirroring the backend handler's {"nodes": [...], "source": "..."} contract.
type flatcarNodesResponse struct {
	Nodes  []k8s.FlatcarNodeInfo `json:"nodes"`
	Source string                `json:"source"`
}

// listClustersForFlatcar resolves the cluster set for a /flatcar/nodes
// request: the named cluster when one is filtered, otherwise every
// deduplicated cluster (so the same physical cluster reachable via two
// kubeconfig contexts is not double-counted).
func (s *Server) listClustersForFlatcar(ctx context.Context, cluster string) ([]k8s.ClusterInfo, error) {
	if cluster != "" {
		return []k8s.ClusterInfo{{Name: cluster, Context: cluster}}, nil
	}
	return s.k8sClient.DeduplicatedClusters(ctx)
}

// handleClusterHealthByPathHTTP serves /clusters/<name>/health — the
// last-resort fallback fetchSingleClusterHealth tries after
// /cluster-health?cluster=<name> (#25816 addendum: the branch was swapped
// to the agent URL as a URL-only change and no prefix route ever existed,
// so the branch could only ever fall through to the next fallback). The
// response is the same ClusterHealth payload /cluster-health returns; the
// path parameter simply replaces the query parameter.
func (s *Server) handleClusterHealthByPathHTTP(w http.ResponseWriter, r *http.Request) {
	s.setCORSHeaders(w, r)
	w.Header().Set("Content-Type", "application/json")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	if !s.validateToken(r) {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	if s.k8sClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, "k8s client not initialized")
		return
	}

	cluster := strings.TrimPrefix(r.URL.Path, "/clusters/")
	cluster = strings.TrimSuffix(cluster, "/health")
	if cluster == "" {
		writeJSONError(w, http.StatusBadRequest, "cluster name required")
		return
	}
	if err := kube.ValidateKubeContext(cluster); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid cluster parameter")
		return
	}

	// Background context like handleClusterHealthHTTP: the health check
	// continues even if the frontend disconnects, and results are cached
	// for subsequent requests.
	ctx, cancel := context.WithTimeout(context.Background(), agentExtendedTimeout)
	defer cancel()

	health, err := s.k8sClient.GetClusterHealth(ctx, cluster)
	if err != nil {
		slog.Error("cluster health by path: request error", "error", sanitize.LogString(err.Error()))
		writeJSONError(w, http.StatusInternalServerError, "internal server error")
		return
	}

	writeJSON(w, health)
}
