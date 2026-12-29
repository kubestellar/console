package agent

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kubestellar/console/pkg/k8s"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/dynamic/fake"
	fakek8s "k8s.io/client-go/kubernetes/fake"
	"k8s.io/client-go/tools/clientcmd/api"
)

// kubeedgeListKinds registers the list kind for every GVR the handler lists.
var kubeedgeListKinds = map[schema.GroupVersionResource]string{
	{Group: kubeedgeGroup, Version: kubeedgeCRDVersion, Resource: kubeedgeDevicesResource}:      "DeviceList",
	{Group: kubeedgeGroup, Version: kubeedgeCRDVersion, Resource: kubeedgeDeviceModelsResource}: "DeviceModelList",
}

func TestServer_HandleKubeEdgeStatus(t *testing.T) {
	k8sClient, _ := k8s.NewMultiClusterClient("")
	server := &Server{
		k8sClient:      k8sClient,
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}

	config := &api.Config{
		Clusters: map[string]*api.Cluster{
			"c1": {Server: "https://c1.com"},
			"c2": {Server: "https://c2.com"},
		},
		Contexts: map[string]*api.Context{
			"ctx-1": {Cluster: "c1"},
			"ctx-2": {Cluster: "c2"},
		},
	}
	k8sClient.SetRawConfig(config)

	// Cluster 1: has KubeEdge - a ready cloudcore pod, one cloud node, one
	// edge node (Ready), one online device twin, one device model.
	edgeNodeLabels := map[string]string{"node-role.kubernetes.io/edge": ""}
	fakeCS1 := fakek8s.NewSimpleClientset(
		&corev1.Pod{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "cloudcore-abc",
				Namespace: "kubeedge",
				Labels:    map[string]string{"kubeedge": "cloudcore"},
			},
			Spec: corev1.PodSpec{
				NodeName: "cloud-node-1",
				Containers: []corev1.Container{
					{Image: "kubeedge/cloudcore:v1.17.0"},
				},
			},
			Status: corev1.PodStatus{
				Conditions: []corev1.PodCondition{
					{Type: corev1.PodReady, Status: corev1.ConditionTrue},
				},
			},
		},
		&corev1.Node{
			ObjectMeta: metav1.ObjectMeta{Name: "cloud-node-1"},
			Status: corev1.NodeStatus{
				Conditions: []corev1.NodeCondition{
					{Type: corev1.NodeReady, Status: corev1.ConditionTrue},
				},
			},
		},
		&corev1.Node{
			ObjectMeta: metav1.ObjectMeta{Name: "edge-node-1", Labels: edgeNodeLabels},
			Status: corev1.NodeStatus{
				Conditions: []corev1.NodeCondition{
					{Type: corev1.NodeReady, Status: corev1.ConditionTrue},
				},
			},
		},
	)
	k8sClient.SetClient("ctx-1", fakeCS1)

	scheme := runtime.NewScheme()
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, kubeedgeListKinds,
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "kubeedge.io/v1alpha2",
				"kind":       "Device",
				"metadata": map[string]interface{}{
					"name":      "edge-thermometer",
					"namespace": "default",
				},
				"status": map[string]interface{}{
					"twins": []interface{}{
						map[string]interface{}{
							"propertyName": "temperature",
							"reported":     map[string]interface{}{"value": "29.5"},
						},
					},
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "kubeedge.io/v1alpha2",
				"kind":       "DeviceModel",
				"metadata": map[string]interface{}{
					"name":      "thermometer-model",
					"namespace": "default",
				},
			},
		},
	)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)

	// Cluster 2: no KubeEdge (no cloudcore pods).
	fakeCS2 := fakek8s.NewSimpleClientset()
	k8sClient.SetClient("ctx-2", fakeCS2)
	fakeDyn2 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, kubeedgeListKinds)
	k8sClient.SetDynamicClient("ctx-2", fakeDyn2)

	req := httptest.NewRequest("GET", "/kubeedge-status", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleKubeEdgeStatus(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}

	var resp kubeedgeStatusResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}

	// The cloudcore pod is ready and the edge node is Ready, so Healthy.
	if resp.Status != "Healthy" {
		t.Errorf("Expected status Healthy, got %s", resp.Status)
	}
	if len(resp.CloudcorePods) != 1 {
		t.Fatalf("Expected 1 cloudcore pod, got %d", len(resp.CloudcorePods))
	}
	if resp.CloudcorePods[0].Version != "1.17.0" {
		t.Errorf("Expected version 1.17.0, got %s", resp.CloudcorePods[0].Version)
	}
	if len(resp.Nodes) != 2 {
		t.Fatalf("Expected 2 nodes, got %d", len(resp.Nodes))
	}
	edgeCount := 0
	for _, node := range resp.Nodes {
		if node.IsEdge {
			edgeCount++
		}
	}
	if edgeCount != 1 {
		t.Errorf("Expected 1 edge node, got %d", edgeCount)
	}
	if len(resp.Devices) != 1 {
		t.Errorf("Expected 1 device, got %d", len(resp.Devices))
	}
	if resp.Devices[0].Status != "Online" {
		t.Errorf("Expected device status Online, got %s", resp.Devices[0].Status)
	}
	if resp.DeviceModels != 1 {
		t.Errorf("Expected 1 device model, got %d", resp.DeviceModels)
	}
}

func TestKubeEdgeAggregateStatus(t *testing.T) {
	if got := kubeedgeAggregateStatus(nil, nil); got != "NotInstalled" {
		t.Errorf("empty = %s, want NotInstalled", got)
	}
	unhealthyPod := []kubeedgePod{{Name: "cloudcore-1", Status: "Unhealthy"}}
	if got := kubeedgeAggregateStatus(unhealthyPod, nil); got != "Unhealthy" {
		t.Errorf("unhealthy pod = %s, want Unhealthy", got)
	}
	notReadyEdge := []kubeedgeNode{{Name: "edge", Status: "NotReady", IsEdge: true}}
	healthyPod := []kubeedgePod{{Name: "cloudcore-1", Status: "Healthy"}}
	if got := kubeedgeAggregateStatus(healthyPod, notReadyEdge); got != "Degraded" {
		t.Errorf("not-ready edge = %s, want Degraded", got)
	}
}

func TestKubeEdgeDeviceStatus(t *testing.T) {
	online := map[string]any{
		"status": map[string]any{
			"twins": []any{
				map[string]any{"reported": map[string]any{"value": "29.5"}},
			},
		},
	}
	if got := kubeedgeDeviceStatus(online); got != "Online" {
		t.Errorf("reported value = %s, want Online", got)
	}
	offline := map[string]any{
		"status": map[string]any{
			"twins": []any{
				map[string]any{"reported": map[string]any{"value": "OFFLINE"}},
			},
		},
	}
	if got := kubeedgeDeviceStatus(offline); got != "Offline" {
		t.Errorf("OFFLINE twin = %s, want Offline", got)
	}
	if got := kubeedgeDeviceStatus(map[string]any{}); got != "Unknown" {
		t.Errorf("no status = %s, want Unknown", got)
	}
}

func TestExtractKubeEdgeImageTag(t *testing.T) {
	tests := []struct {
		image string
		want  string
	}{
		{"kubeedge/cloudcore:v1.17.0", "1.17.0"},
		{"kubeedge/cloudcore:1.16.1", "1.16.1"},
		{"kubeedge/cloudcore", "unknown"},
	}
	for _, tt := range tests {
		containers := []corev1.Container{{Image: tt.image}}
		if got := extractKubeEdgeImageTag(containers); got != tt.want {
			t.Errorf("extractKubeEdgeImageTag(%q) = %q, want %q", tt.image, got, tt.want)
		}
	}
}
