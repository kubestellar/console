package agent

import (
	"context"
	"log/slog"
	"net/http"
	"strconv"

	"github.com/kubestellar/console/pkg/agent/kube"
	"github.com/kubestellar/console/pkg/sanitize"
)

// podLogs defaults and bounds, mirroring the backend contract
// (pkg/api/handlers/mcp/resources.go GetPodLogs) so a caller that worked
// against /api/mcp/pods/logs keeps working against the agent path the
// frontend was migrated to (#7993 phase 4.5, issue #25816).
const (
	// podLogsDefaultTail is the tail line count used when the caller sends
	// no `tail` parameter.
	podLogsDefaultTail = 100

	// podLogsMaxTail is the upper bound on the tail line count; a larger
	// value is rejected rather than clamped so callers see the cap.
	podLogsMaxTail = 10000

	// podLogsFetchTimeout bounds one pod-log fetch.
	podLogsFetchTimeout = agentCommandTimeout
)

// podLogsResponse is the JSON response shape for /pods/logs, mirroring the
// backend handler's {"logs": string, "source": "k8s"} contract.
type podLogsResponse struct {
	Logs   string `json:"logs"`
	Source string `json:"source"`
}

// handlePodLogsHTTP returns logs from a single pod. It is the kc-agent side
// of the contract the backend handler GetPodLogs established at
// /api/mcp/pods/logs (issue #25816 — the frontend's usePodLogs was migrated
// to ${LOCAL_AGENT_HTTP_URL}/pods/logs and the route never landed, so the
// Logs dashboard card showed HTTP 404 on every self-hosted deployment).
func (s *Server) handlePodLogsHTTP(w http.ResponseWriter, r *http.Request) {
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

	query := r.URL.Query()
	cluster := query.Get("cluster")
	namespace := query.Get("namespace")
	pod := query.Get("pod")
	container := query.Get("container")

	if cluster == "" || namespace == "" || pod == "" {
		writeJSONError(w, http.StatusBadRequest, "cluster, namespace, and pod are required")
		return
	}

	// SECURITY: validate the cluster, namespace, pod and container names
	// against safe character sets before they reach the Kubernetes API,
	// mirroring the SSRF guards the Prometheus handler applies (#7175).
	if err := kube.ValidateKubeContext(cluster); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid cluster parameter")
		return
	}
	if err := kube.ValidateDNS1123Label("namespace", namespace); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid namespace parameter")
		return
	}
	if err := kube.ValidateDNS1123Label("pod", pod); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid pod parameter")
		return
	}
	if container != "" {
		if err := kube.ValidateDNS1123Label("container", container); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid container parameter")
			return
		}
	}

	tailLines := podLogsDefaultTail
	if raw := query.Get("tail"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > podLogsMaxTail {
			writeJSONError(w, http.StatusBadRequest, "invalid tail parameter")
			return
		}
		tailLines = parsed
	}

	// Parameter validation runs before the nil-client short-circuit so the
	// request contract (required params, name guards, tail bounds) is
	// enforced identically with and without a cluster connection - the
	// backend handler validates before any data path for the same reason.
	if s.k8sClient == nil {
		writeJSON(w, podLogsResponse{Logs: "", Source: "agent"})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), podLogsFetchTimeout)
	defer cancel()

	logs, err := s.k8sClient.GetPodLogs(ctx, cluster, namespace, pod, container, int64(tailLines))
	if err != nil {
		slog.Warn("pod logs: fetch failed",
			"cluster", sanitize.LogString(cluster),
			"namespace", sanitize.LogString(namespace),
			"pod", sanitize.LogString(pod),
			"error", sanitize.LogString(err.Error()))
		writeJSONError(w, http.StatusServiceUnavailable, "cluster temporarily unavailable")
		return
	}

	writeJSON(w, podLogsResponse{Logs: logs, Source: "agent"})
}
