package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/kubestellar/console/pkg/safego"
	"github.com/kubestellar/console/pkg/sanitize"
	k8serrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes"
)

// podNetworkStats constants, mirroring the backend contract
// (pkg/api/handlers/mcp/resources.go GetPodNetworkStats) that the
// tenant_topology card's useNetworkStats fetcher pins (issue #25816).
const (
	// podNetworkStatsPerClusterTimeout bounds one cluster's stats queries;
	// kept short because kubelet stats/summary can be slow on large clusters.
	podNetworkStatsPerClusterTimeout = 10 * time.Second

	// podNetworkStatsConcurrency caps the fan-out across clusters.
	podNetworkStatsConcurrency = 32

	// podNetworkStatsPollIntervalSec is the expected frontend polling
	// interval in seconds, used to estimate per-second rates from the
	// kubelet's cumulative byte counters (backend parity).
	podNetworkStatsPollIntervalSec int64 = 15
)

// multiTenancyAppLabels are the app-label values of the multi-tenancy
// infrastructure pods whose network stats are collected (KubeVirt
// virt-launcher, K3s server, OVN).
var multiTenancyAppLabels = []string{"virt-launcher", "k3s", "ovnkube-node"}

// podNetworkInterfaceStats describes byte-rate counters for one interface.
type podNetworkInterfaceStats struct {
	Name          string `json:"name"`
	RxBytes       int64  `json:"rxBytes"`
	TxBytes       int64  `json:"txBytes"`
	RxBytesPerSec int64  `json:"rxBytesPerSec"`
	TxBytesPerSec int64  `json:"txBytesPerSec"`
}

// podNetworkStats is the per-pod record of the /pod-network-stats response.
type podNetworkStats struct {
	PodName    string                     `json:"podName"`
	Namespace  string                     `json:"namespace"`
	Component  string                     `json:"component"`
	Interfaces []podNetworkInterfaceStats `json:"interfaces"`
}

// classifyNetworkStatsComponent maps a pod's app label to the topology
// component name (backend parity: kubevirt / k3s / ovn, empty when the label
// is not one of the tracked multi-tenancy components).
func classifyNetworkStatsComponent(labels map[string]string) string {
	switch labels["app"] {
	case "virt-launcher":
		return "kubevirt"
	case "k3s":
		return "k3s"
	case "ovnkube-node":
		return "ovn"
	default:
		return ""
	}
}

// handlePodNetworkStatsHTTP returns network interface stats for
// multi-tenancy-labelled pods (KubeVirt virt-launcher, K3s server, OVN) via
// the kubelet stats/summary API. It is the kc-agent side of the contract the
// backend handler GetPodNetworkStats established at /api/mcp/pod-network-stats
// (issue #25816: the tenant_topology card was migrated to the agent URL and
// the route never landed, so every connection bandwidth stat read 0 forever).
func (s *Server) handlePodNetworkStatsHTTP(w http.ResponseWriter, r *http.Request) {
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
		writeJSON(w, podNetworkStatsResponse{Stats: []podNetworkStats{}, Source: "agent"})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentExtendedTimeout)
	defer cancel()

	clusters, _, err := s.k8sClient.HealthyClusters(ctx)
	if err != nil {
		slog.Warn("pod-network-stats: HealthyClusters failed", "error", sanitize.LogString(err.Error()))
		writeJSONError(w, http.StatusServiceUnavailable, "unable to list clusters")
		return
	}

	var mu sync.Mutex
	allStats := make([]podNetworkStats, 0, len(clusters)*8)
	var wg sync.WaitGroup
	sem := make(chan struct{}, podNetworkStatsConcurrency)

	for _, cl := range clusters {
		clusterName := cl.Name
		wg.Add(1)
		safego.GoWith("pod-network-stats/"+clusterName, func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			clusterCtx, clusterCancel := context.WithTimeout(ctx, podNetworkStatsPerClusterTimeout)
			defer clusterCancel()

			clusterStats := s.queryPodNetworkStats(clusterCtx, clusterName)
			if len(clusterStats) == 0 {
				return
			}
			mu.Lock()
			allStats = append(allStats, clusterStats...)
			mu.Unlock()
		})
	}
	wg.Wait()

	writeJSON(w, podNetworkStatsResponse{Stats: allStats, Source: "agent"})
}

// podNetworkStatsResponse is the JSON response shape for
// /pod-network-stats: {"stats": [...], "source": "..."}.
type podNetworkStatsResponse struct {
	Stats  []podNetworkStats `json:"stats"`
	Source string            `json:"source"`
}

// queryPodNetworkStats collects pod network stats on one cluster: list the
// pods matching each multi-tenancy label, then read each pod's interface
// counters from the kubelet stats/summary endpoint of its node.
func (s *Server) queryPodNetworkStats(ctx context.Context, clusterName string) []podNetworkStats {
	stats := make([]podNetworkStats, 0)

	client, err := s.k8sClient.GetClient(clusterName)
	if err != nil {
		slog.Debug("pod-network-stats: cannot get client", "cluster", sanitize.LogString(clusterName), "error", sanitize.LogString(err.Error()))
		return stats
	}

	for _, label := range multiTenancyAppLabels {
		pods, listErr := client.CoreV1().Pods("").List(ctx, metav1.ListOptions{
			LabelSelector: fmt.Sprintf("app=%s", label),
		})
		if listErr != nil {
			// 401/403 — permissions issue, skip silently (backend parity).
			if statusErr, ok := listErr.(*k8serrors.StatusError); ok {
				code := statusErr.ErrStatus.Code
				if code == 401 || code == 403 {
					continue
				}
			}
			slog.Warn("pod-network-stats: list pods failed",
				"app", label, "cluster", sanitize.LogString(clusterName),
				"error", sanitize.LogString(listErr.Error()))
			continue
		}

		for _, pod := range pods.Items {
			component := classifyNetworkStatsComponent(pod.Labels)
			if component == "" {
				continue
			}
			nodeName := pod.Spec.NodeName
			if nodeName == "" {
				continue
			}

			ifaceStats := fetchPodNetworkInterfaceStats(ctx, client, nodeName, pod.Namespace, pod.Name)
			if len(ifaceStats) == 0 {
				continue
			}

			stats = append(stats, podNetworkStats{
				PodName:    pod.Name,
				Namespace:  pod.Namespace,
				Component:  component,
				Interfaces: ifaceStats,
			})
		}
	}

	return stats
}

// kubeletStatsSummary is a minimal representation of the kubelet
// /stats/summary response: only the pod-level network interface data.
type kubeletStatsSummary struct {
	Pods []kubeletPodStats `json:"pods"`
}

type kubeletPodStats struct {
	PodRef struct {
		Name      string `json:"name"`
		Namespace string `json:"namespace"`
	} `json:"podRef"`
	Network *kubeletNetworkStats `json:"network,omitempty"`
}

type kubeletNetworkStats struct {
	Interfaces []kubeletInterfaceStats `json:"interfaces"`
}

type kubeletInterfaceStats struct {
	Name    string `json:"name"`
	RxBytes *int64 `json:"rxBytes"`
	TxBytes *int64 `json:"txBytes"`
}

// fetchPodNetworkInterfaceStats reads one pod's network interface counters
// from the kubelet stats/summary API via the node proxy. Locked-down
// clusters that refuse the proxy return no stats (not an error), matching
// the backend contract of degrading to an empty list.
func fetchPodNetworkInterfaceStats(
	ctx context.Context,
	client kubernetes.Interface,
	nodeName, podNamespace, podName string,
) []podNetworkInterfaceStats {
	raw, err := client.CoreV1().RESTClient().Get().
		AbsPath(fmt.Sprintf("/api/v1/nodes/%s/proxy/stats/summary", nodeName)).
		DoRaw(ctx)
	if err != nil {
		// 401/403 on the node proxy is expected on locked-down clusters.
		return nil
	}

	var summary kubeletStatsSummary
	if jsonErr := json.Unmarshal(raw, &summary); jsonErr != nil {
		slog.Error("pod-network-stats: failed to parse kubelet summary",
			"node", sanitize.LogString(nodeName), "error", sanitize.LogString(jsonErr.Error()))
		return nil
	}

	for _, ps := range summary.Pods {
		if ps.PodRef.Name == podName && ps.PodRef.Namespace == podNamespace && ps.Network != nil {
			result := make([]podNetworkInterfaceStats, 0, len(ps.Network.Interfaces))
			for _, iface := range ps.Network.Interfaces {
				var rxBytes, txBytes int64
				if iface.RxBytes != nil {
					rxBytes = *iface.RxBytes
				}
				if iface.TxBytes != nil {
					txBytes = *iface.TxBytes
				}
				result = append(result, podNetworkInterfaceStats{
					Name:    iface.Name,
					RxBytes: rxBytes,
					TxBytes: txBytes,
					// Rate estimation from cumulative counters, mirroring
					// the backend's approach; the frontend computes deltas
					// between successive polls for the true rate.
					RxBytesPerSec: rxBytes / podNetworkStatsPollIntervalSec,
					TxBytesPerSec: txBytes / podNetworkStatsPollIntervalSec,
				})
			}
			return result
		}
	}

	return nil
}
