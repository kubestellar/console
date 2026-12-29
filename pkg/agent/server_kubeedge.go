package agent

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"sync"

	"github.com/kubestellar/console/pkg/safego"
	"github.com/kubestellar/console/pkg/sanitize"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

// KubeEdge-specific constants — no magic numbers (issue console-marketplace#1551).
const (
	// kubeedgeGroup is the API group for the KubeEdge CRDs.
	kubeedgeGroup = "kubeedge.io"

	// kubeedgeCRDVersion is the served version of the KubeEdge CRDs.
	kubeedgeCRDVersion = "v1alpha2"

	// kubeedgeDevicesResource is the plural resource name for the Device CRD
	// (edge device twins: desired and reported state per device property).
	kubeedgeDevicesResource = "devices"

	// kubeedgeDeviceModelsResource is the plural resource name for the
	// DeviceModel CRD (the property schema a Device twin references).
	kubeedgeDeviceModelsResource = "devicemodels"

	// kubeedgeNamespace is the namespace where KubeEdge cloud components run.
	kubeedgeNamespace = "kubeedge"

	// kubeedgeCloudcoreLabels selects the cloudcore controller pods.
	kubeedgeCloudcoreLabels = "kubeedge=cloudcore"

	// unknownVersion is the fallback when a container image has no parsable
	// tag (shared with the Cilium handler's convention).
	kubeedgeUnknownVersion = "unknown"
)

// kubeedgeStatusResponse is the JSON response shape for /kubeedge-status.
type kubeedgeStatusResponse struct {
	Status        string            `json:"status"`
	CloudcorePods []kubeedgePod     `json:"cloudcorePods"`
	Nodes         []kubeedgeNode    `json:"nodes"`
	Devices       []kubeedgeDevice  `json:"devices"`
	DeviceModels  int               `json:"deviceModels"`
}

// kubeedgePod represents one KubeEdge cloud component pod.
type kubeedgePod struct {
	Name    string `json:"name"`
	Status  string `json:"status"`
	Version string `json:"version"`
	Cluster string `json:"cluster,omitempty"`
}

// kubeedgeNode represents one node reported by the cloudcore controller,
// with its edge autonomy state.
type kubeedgeNode struct {
	Name        string `json:"name"`
	Status      string `json:"status"`
	IsEdge      bool   `json:"isEdge"`
	Cluster     string `json:"cluster,omitempty"`
}

// kubeedgeDevice represents one edge device twin.
type kubeedgeDevice struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Cluster   string `json:"cluster,omitempty"`
}

// handleKubeEdgeStatus aggregates KubeEdge cloudcore health, edge node
// status, and device twins across all deduplicated clusters.
// Route: GET /kubeedge-status
func (s *Server) handleKubeEdgeStatus(w http.ResponseWriter, r *http.Request) {
	s.setCORSHeaders(w, r)
	w.Header().Set("Content-Type", "application/json")

	if r.Method == "OPTIONS" {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	// SECURITY: Validate token when configured (#7000)
	if !s.validateToken(r) {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	if s.k8sClient == nil {
		writeJSON(w, kubeedgeStatusResponse{
			Status:        "NotInstalled",
			CloudcorePods: []kubeedgePod{},
			Nodes:         []kubeedgeNode{},
			Devices:       []kubeedgeDevice{},
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), agentExtendedTimeout)
	defer cancel()

	// Use DeduplicatedClusters to avoid double-counting the same physical
	// cluster reachable via multiple kubeconfig contexts.
	clusters, err := s.k8sClient.DeduplicatedClusters(ctx)
	if err != nil {
		slog.Warn("kubeedge: failed to list clusters", "error", err)
		writeJSONError(w, http.StatusServiceUnavailable, "unable to list clusters")
		return
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	cloudcorePods := make([]kubeedgePod, 0)
	nodes := make([]kubeedgeNode, 0)
	devices := make([]kubeedgeDevice, 0)
	deviceModels := 0

	for _, cl := range clusters {
		contextName := cl.Context
		wg.Add(1)
		safego.GoWith("kubeedge/"+contextName, func() {
			defer wg.Done()
			clusterPods, clusterNodes, clusterDevices, clusterModels := s.queryKubeEdgeCluster(ctx, contextName)
			mu.Lock()
			cloudcorePods = append(cloudcorePods, clusterPods...)
			nodes = append(nodes, clusterNodes...)
			devices = append(devices, clusterDevices...)
			deviceModels += clusterModels
			mu.Unlock()
		})
	}
	wg.Wait()

	status := kubeedgeAggregateStatus(cloudcorePods, nodes)
	writeJSON(w, kubeedgeStatusResponse{
		Status:        status,
		CloudcorePods: cloudcorePods,
		Nodes:         nodes,
		Devices:       devices,
		DeviceModels:  deviceModels,
	})
}

// queryKubeEdgeCluster queries a single cluster for KubeEdge components. A
// cluster without KubeEdge yields empty lists, not an error — mirroring how
// the Cilium handler tolerates a cluster without Cilium.
func (s *Server) queryKubeEdgeCluster(ctx context.Context, contextName string) ([]kubeedgePod, []kubeedgeNode, []kubeedgeDevice, int) {
	cloudcorePods := make([]kubeedgePod, 0)
	nodes := make([]kubeedgeNode, 0)
	devices := make([]kubeedgeDevice, 0)
	deviceModels := 0

	client, err := s.k8sClient.GetClient(contextName)
	if err != nil {
		slog.Debug("kubeedge: cannot get client", "cluster", sanitize.LogString(contextName), "error", err)
		return cloudcorePods, nodes, devices, deviceModels
	}

	// 1. Query the cloudcore controller pods (label-selected in kubeedge
	// namespace): their presence is what "KubeEdge installed" means here.
	pods, err := client.CoreV1().Pods(kubeedgeNamespace).List(ctx, metav1.ListOptions{
		LabelSelector: kubeedgeCloudcoreLabels,
	})
	if err != nil {
		slog.Debug("kubeedge: failed to list cloudcore pods", "cluster", sanitize.LogString(contextName), "error", err)
		return cloudcorePods, nodes, devices, deviceModels
	}
	if len(pods.Items) == 0 {
		return cloudcorePods, nodes, devices, deviceModels
	}
	for i := range pods.Items {
		pod := &pods.Items[i]
		podStatus := "Unhealthy"
		if isKubeEdgePodReady(pod) {
			podStatus = "Healthy"
		}
		cloudcorePods = append(cloudcorePods, kubeedgePod{
			Name:    pod.Name,
			Status:  podStatus,
			Version: extractKubeEdgeImageTag(pod.Spec.Containers),
			Cluster: contextName,
		})
	}

	// 2. List nodes, marking edge nodes by the KubeEdge node label.
	nodeList, err := client.CoreV1().Nodes().List(ctx, metav1.ListOptions{})
	if err != nil {
		slog.Debug("kubeedge: failed to list nodes", "cluster", sanitize.LogString(contextName), "error", err)
	} else {
		for i := range nodeList.Items {
			node := &nodeList.Items[i]
			_, isEdge := node.Labels["node-role.kubernetes.io/edge"]
			nodeStatus := "Unknown"
			for _, condition := range node.Status.Conditions {
				if condition.Type == "Ready" {
					if condition.Status == "True" {
						nodeStatus = "Ready"
					} else {
						nodeStatus = "NotReady"
					}
					break
				}
			}
			nodes = append(nodes, kubeedgeNode{
				Name:    node.Name,
				Status:  nodeStatus,
				IsEdge:  isEdge,
				Cluster: contextName,
			})
		}
	}

	// 3. Query the Device and DeviceModel CRDs (gracefully skipped when the
	// CRDs are not installed on this cluster).
	dynClient, err := s.k8sClient.GetDynamicClient(contextName)
	if err == nil {
		devicesGVR := schema.GroupVersionResource{
			Group:    kubeedgeGroup,
			Version:  kubeedgeCRDVersion,
			Resource: kubeedgeDevicesResource,
		}
		deviceList, listErr := dynClient.Resource(devicesGVR).Namespace("").List(ctx, metav1.ListOptions{})
		if listErr != nil {
			slog.Debug("kubeedge: devices CRD not available", "cluster", sanitize.LogString(contextName), "error", listErr)
		} else {
			for _, item := range deviceList.Items {
				devices = append(devices, kubeedgeDevice{
					Name:      item.GetName(),
					Namespace: item.GetNamespace(),
					Status:    kubeedgeDeviceStatus(item.Object),
					Cluster:   contextName,
				})
			}
		}

		modelsGVR := schema.GroupVersionResource{
			Group:    kubeedgeGroup,
			Version:  kubeedgeCRDVersion,
			Resource: kubeedgeDeviceModelsResource,
		}
		modelList, listErr := dynClient.Resource(modelsGVR).Namespace("").List(ctx, metav1.ListOptions{})
		if listErr != nil {
			slog.Debug("kubeedge: devicemodels CRD not available", "cluster", sanitize.LogString(contextName), "error", listErr)
		} else {
			deviceModels = len(modelList.Items)
		}
	}

	return cloudcorePods, nodes, devices, deviceModels
}

// kubeedgeDeviceStatus derives a device twin's status from its reported
// twins: a device whose twins report offline reads Offline.
func kubeedgeDeviceStatus(obj map[string]any) string {
	statusMap, _ := obj["status"].(map[string]any)
	if statusMap != nil {
		if twins, ok := statusMap["twins"].([]any); ok && len(twins) > 0 {
			for _, twinAny := range twins {
				twin, _ := twinAny.(map[string]any)
				if twin == nil {
					continue
				}
				if reported, ok := twin["reported"].(map[string]any); ok {
					if value, _ := reported["value"].(string); value == "OFFLINE" {
						return "Offline"
					}
				}
			}
			return "Online"
		}
	}
	return "Unknown"
}

// isKubeEdgePodReady reports whether a cloudcore pod's Ready condition is
// true.
func isKubeEdgePodReady(pod *corev1.Pod) bool {
	for _, cond := range pod.Status.Conditions {
		if cond.Type == corev1.PodReady {
			return cond.Status == corev1.ConditionTrue
		}
	}
	return false
}

// extractKubeEdgeImageTag returns the image tag from the first container, or
// unknown, stripping a leading "v" prefix for consistency with the Cilium
// handler's convention.
func extractKubeEdgeImageTag(containers []corev1.Container) string {
	if len(containers) == 0 {
		return kubeedgeUnknownVersion
	}
	image := containers[0].Image
	if idx := strings.LastIndex(image, ":"); idx >= 0 {
		tag := image[idx+1:]
		return strings.TrimPrefix(tag, "v")
	}
	return kubeedgeUnknownVersion
}

// kubeedgeAggregateStatus derives the card's overall status from the
// cloudcore pods and edge nodes.
func kubeedgeAggregateStatus(cloudcorePods []kubeedgePod, nodes []kubeedgeNode) string {
	if len(cloudcorePods) == 0 {
		return "NotInstalled"
	}
	for _, pod := range cloudcorePods {
		if pod.Status != "Healthy" {
			return "Unhealthy"
		}
	}
	edgeNodes := 0
	for _, node := range nodes {
		if node.IsEdge {
			edgeNodes++
			if node.Status == "NotReady" {
				return "Degraded"
			}
		}
	}
	_ = edgeNodes
	return "Healthy"
}
