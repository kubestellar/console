package agent

import (
	"context"
	"log/slog"
	"net/http"
	"sync"

	"github.com/kubestellar/console/pkg/agent/httputil"
	"github.com/kubestellar/console/pkg/safego"
	"github.com/kubestellar/console/pkg/sanitize"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

// VictoriaMetrics-specific constants — no magic numbers (issue
// console#26707).
const (
	// vmGroup is the API group for the VictoriaMetrics operator CRDs.
	vmGroup = "operator.victoriametrics.com"

	// vmCRDVersion is the served version of the VictoriaMetrics operator
	// CRDs.
	vmCRDVersion = "v1beta1"

	// vmSingleResource is the plural resource name for the VMSingle
	// CRD, the single-node persistent storage backend.
	vmSingleResource = "vmsingles"

	// vmClustersResource is the plural resource name for the VMCluster
	// CRD, the replicated multi-node deployment.
	vmClusterResource = "vmclusters"

	// vmAlertResource is the plural resource name for the VMAlert CRD,
	// the alerting/rule-evaluation component.
	vmAlertResource = "vmalerts"
)

// vmStatusResponse is the JSON response shape for
// /victoriametrics-status.
type vmStatusResponse struct {
	Status   string      `json:"status"`
	Singles  []vmSingle  `json:"singles"`
	Clusters []vmCluster `json:"clusters"`
	Alerts   []vmAlert   `json:"alerts"`
	Replicas int         `json:"replicas"`
}

// vmSingle represents one VMSingle CR.
type vmSingle struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Replicas  int    `json:"replicas"`
	Storage   string `json:"storage,omitempty"`
	Cluster   string `json:"cluster,omitempty"`
}

// vmCluster represents one VMCluster CR (vmselect/vmstorage/vminsert
// replica counts).
type vmCluster struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Replicas  int    `json:"replicas"`
	Selects   int    `json:"selects"`
	Storages  int    `json:"storages"`
	Inserts   int    `json:"inserts"`
	Cluster   string `json:"cluster,omitempty"`
}

// vmAlert represents one VMAlert CR.
type vmAlert struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Replicas  int    `json:"replicas"`
	Cluster   string `json:"cluster,omitempty"`
}

// handleVictoriaMetricsStatus aggregates VictoriaMetrics operator CRs
// (VMSingle, VMCluster, VMAlert) across all deduplicated clusters.
// Route: GET /victoriametrics-status
func (s *Server) handleVictoriaMetricsStatus(w http.ResponseWriter, r *http.Request) {
	if !httputil.RequireJSON(s, w, r) {
		return
	}

	if s.k8sClient == nil {
		writeJSON(w, vmStatusResponse{
			Status:   "NotInstalled",
			Singles:  []vmSingle{},
			Clusters: []vmCluster{},
			Alerts:   []vmAlert{},
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentExtendedTimeout)
	defer cancel()

	// Use DeduplicatedClusters to avoid double-counting the same physical
	// cluster reachable via multiple kubeconfig contexts.
	clusters, err := s.k8sClient.DeduplicatedClusters(ctx)
	if err != nil {
		slog.Warn("victoriametrics: failed to list clusters", "error", err)
		writeJSONError(w, http.StatusServiceUnavailable, "unable to list clusters")
		return
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	singles := make([]vmSingle, 0)
	vmclusters := make([]vmCluster, 0)
	alerts := make([]vmAlert, 0)

	for _, cl := range clusters {
		contextName := cl.Context
		wg.Add(1)
		safego.GoWith("victoriametrics/"+contextName, func() {
			defer wg.Done()
			cs, cc, ca := s.queryVictoriaMetricsCluster(ctx, contextName)
			mu.Lock()
			singles = append(singles, cs...)
			vmclusters = append(vmclusters, cc...)
			alerts = append(alerts, ca...)
			mu.Unlock()
		})
	}
	wg.Wait()

	resp := vmStatusResponse{
		Status:   vmAggregateStatus(singles, vmclusters, alerts),
		Singles:  singles,
		Clusters: vmclusters,
		Alerts:   alerts,
	}
	for _, c := range vmclusters {
		resp.Replicas += c.Replicas
	}
	writeJSON(w, resp)
}

// queryVictoriaMetricsCluster queries a single cluster for
// VictoriaMetrics operator CRDs. A cluster without the CRDs installed
// yields empty lists (VictoriaMetrics not installed there), not an
// error — mirroring how the Cilium handler tolerates a cluster without
// Cilium.
func (s *Server) queryVictoriaMetricsCluster(ctx context.Context, contextName string) ([]vmSingle, []vmCluster, []vmAlert) {
	singles := make([]vmSingle, 0)
	vmclusters := make([]vmCluster, 0)
	alerts := make([]vmAlert, 0)

	dynClient, err := s.k8sClient.GetDynamicClient(contextName)
	if err != nil {
		slog.Debug("victoriametrics: cannot get client", "cluster", sanitize.LogString(contextName), "error", err)
		return singles, vmclusters, alerts
	}

	singleGVR := schema.GroupVersionResource{
		Group:    vmGroup,
		Version:  vmCRDVersion,
		Resource: vmSingleResource,
	}
	singleList, err := dynClient.Resource(singleGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("victoriametrics: vmsingles CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range singleList.Items {
			singles = append(singles, vmSingle{
				Name:      item.GetName(),
				Namespace: item.GetNamespace(),
				Status:    vmReplicaStatus(item.Object),
				Replicas:  vmReplicaCount(item.Object),
				Storage:   vmStorageSize(item.Object),
				Cluster:   contextName,
			})
		}
	}

	clusterGVR := schema.GroupVersionResource{
		Group:    vmGroup,
		Version:  vmCRDVersion,
		Resource: vmClusterResource,
	}
	clusterList, err := dynClient.Resource(clusterGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("victoriametrics: vmclusters CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range clusterList.Items {
			vmclusters = append(vmclusters, vmCluster{
				Name:      item.GetName(),
				Namespace: item.GetNamespace(),
				Status:    vmReplicaStatus(item.Object),
				Replicas:  vmClusterReplicaCount(item.Object, "replicaCount"),
				Selects:   vmClusterReplicaCount(item.Object, "vmselect"),
				Storages:  vmClusterReplicaCount(item.Object, "vmstorage"),
				Inserts:   vmClusterReplicaCount(item.Object, "vminsert"),
				Cluster:   contextName,
			})
		}
	}

	alertGVR := schema.GroupVersionResource{
		Group:    vmGroup,
		Version:  vmCRDVersion,
		Resource: vmAlertResource,
	}
	alertList, err := dynClient.Resource(alertGVR).Namespace("").List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("victoriametrics: vmalerts CRD not available", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for _, item := range alertList.Items {
			alerts = append(alerts, vmAlert{
				Name:      item.GetName(),
				Namespace: item.GetNamespace(),
				Status:    vmReplicaStatus(item.Object),
				Replicas:  vmReplicaCount(item.Object),
				Cluster:   contextName,
			})
		}
	}

	return singles, vmclusters, alerts
}

// vmReplicaStatus derives a CR's status from its replica status fields:
// "operational" and "available" read healthy, "expanding"/"resizing"
// read degraded (in-progress lifecycle, not a fault), "failed" or
// "unavailable" read unhealthy, and anything else reads unknown.
func vmReplicaStatus(obj map[string]any) string {
	statusMap, _ := obj["status"].(map[string]any)
	if statusMap != nil {
		// The operator writes a per-kind status field; read whichever
		// this CR declares.
		for _, field := range []string{"clusterStatus", "singleStatus", "alertStatus"} {
			if v, _ := statusMap[field].(string); v != "" {
				return v
			}
		}
	}
	return "Unknown"
}

// vmReplicaCount reads spec.replicaCount.
func vmReplicaCount(obj map[string]any) int {
	specMap, _ := obj["spec"].(map[string]any)
	if specMap == nil {
		return 0
	}
	switch v := specMap["replicaCount"].(type) {
	case int:
		return v
	case int64:
		return int(v)
	case float64:
		return int(v)
	default:
		return 0
	}
}

// vmClusterReplicaCount reads one component's replicaCount from
// spec.<component>.replicaCount.
func vmClusterReplicaCount(obj map[string]any, component string) int {
	specMap, _ := obj["spec"].(map[string]any)
	if specMap == nil {
		return 0
	}
	comp, _ := specMap[component].(map[string]any)
	if comp == nil {
		return 0
	}
	switch v := comp["replicaCount"].(type) {
	case int:
		return v
	case int64:
		return int(v)
	case float64:
		return int(v)
	default:
		return 0
	}
}

// vmStorageSize reads spec.storageDataPath.
func vmStorageSize(obj map[string]any) string {
	specMap, _ := obj["spec"].(map[string]any)
	if specMap == nil {
		return ""
	}
	v, _ := specMap["storageDataPath"].(string)
	return v
}

// vmAggregateStatus derives the card's overall status from the
// collected CRs.
func vmAggregateStatus(singles []vmSingle, vmclusters []vmCluster, alerts []vmAlert) string {
	if len(singles) == 0 && len(vmclusters) == 0 && len(alerts) == 0 {
		return "NotInstalled"
	}
	all := make([]string, 0, len(singles)+len(vmclusters)+len(alerts))
	for _, s := range singles {
		all = append(all, s.Status)
	}
	for _, c := range vmclusters {
		all = append(all, c.Status)
	}
	for _, a := range alerts {
		all = append(all, a.Status)
	}
	for _, st := range all {
		if st == "failed" || st == "unavailable" {
			return "Unhealthy"
		}
	}
	for _, st := range all {
		if st == "expanding" || st == "resizing" || st == "Unknown" {
			return "Degraded"
		}
	}
	return "Healthy"
}
