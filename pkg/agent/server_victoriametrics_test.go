package agent

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kubestellar/console/pkg/k8s"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/dynamic/fake"
	"k8s.io/client-go/tools/clientcmd/api"
)

// vmListKinds registers the list kind for every GVR the handler lists,
// so the fake dynamic client can List both seeded and empty GVRs - the
// argoEventsListKinds shape.
var vmListKinds = map[schema.GroupVersionResource]string{
	{Group: vmGroup, Version: vmCRDVersion, Resource: vmSingleResource}:  "VMSingleList",
	{Group: vmGroup, Version: vmCRDVersion, Resource: vmClusterResource}: "VMClusterList",
	{Group: vmGroup, Version: vmCRDVersion, Resource: vmAlertResource}:   "VMAlertList",
}

func TestServer_HandleVictoriaMetricsStatus(t *testing.T) {
	k8sClient, _ := k8s.NewMultiClusterClient("")
	server := &Server{
		k8sClient:      k8sClient,
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}

	config := &api.Config{
		Clusters: map[string]*api.Cluster{
			"c1": {Server: "https://c1.com"},
		},
		Contexts: map[string]*api.Context{
			"ctx-1": {Cluster: "c1"},
		},
	}
	k8sClient.SetRawConfig(config)

	// Cluster 1: has VictoriaMetrics operator CRDs - an operational
	// VMSingle, a 3x2x2 VMCluster, and an operational VMAlert.
	scheme := runtime.NewScheme()
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, vmListKinds,
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "operator.victoriametrics.com/v1beta1",
				"kind":       "VMSingle",
				"metadata": map[string]interface{}{
					"name":      "vmsingle-demo",
					"namespace": "monitoring",
				},
				"spec": map[string]interface{}{
					"replicaCount":    float64(1),
					"storageDataPath": "/storage",
				},
				"status": map[string]interface{}{
					"singleStatus": "operational",
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "operator.victoriametrics.com/v1beta1",
				"kind":       "VMCluster",
				"metadata": map[string]interface{}{
					"name":      "vmcluster-demo",
					"namespace": "monitoring",
				},
				"spec": map[string]interface{}{
					"replicaCount": float64(2),
					"vmselect":     map[string]interface{}{"replicaCount": float64(2)},
					"vmstorage":    map[string]interface{}{"replicaCount": float64(3)},
					"vminsert":     map[string]interface{}{"replicaCount": float64(2)},
				},
				"status": map[string]interface{}{
					"clusterStatus": "operational",
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "operator.victoriametrics.com/v1beta1",
				"kind":       "VMAlert",
				"metadata": map[string]interface{}{
					"name":      "vmalert-demo",
					"namespace": "monitoring",
				},
				"spec": map[string]interface{}{
					"replicaCount": float64(2),
				},
				"status": map[string]interface{}{
					"alertStatus": "operational",
				},
			},
		},
	)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/victoriametrics-status", nil)
	req.Header.Set("Authorization", "Bearer test-token")
	server.handleVictoriaMetricsStatus(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp vmStatusResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("bad json: %v", err)
	}
	if resp.Status != "Healthy" {
		t.Errorf("expected Healthy, got %s", resp.Status)
	}
	if len(resp.Singles) != 1 || len(resp.Clusters) != 1 || len(resp.Alerts) != 1 {
		t.Fatalf("expected 1/1/1 CRs, got %d/%d/%d", len(resp.Singles), len(resp.Clusters), len(resp.Alerts))
	}
	if resp.Clusters[0].Selects != 2 || resp.Clusters[0].Storages != 3 || resp.Clusters[0].Inserts != 2 {
		t.Errorf("expected 2/3/2 component replicas, got %d/%d/%d", resp.Clusters[0].Selects, resp.Clusters[0].Storages, resp.Clusters[0].Inserts)
	}
	if resp.Replicas != 2 {
		t.Errorf("expected total cluster replicas 2, got %d", resp.Replicas)
	}
	if resp.Singles[0].Storage != "/storage" {
		t.Errorf("expected storage /storage, got %q", resp.Singles[0].Storage)
	}
}

func TestServer_HandleVictoriaMetricsStatusNotInstalled(t *testing.T) {
	k8sClient, _ := k8s.NewMultiClusterClient("")
	server := &Server{
		k8sClient:      k8sClient,
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}

	config := &api.Config{
		Clusters: map[string]*api.Cluster{
			"c1": {Server: "https://c1.com"},
		},
		Contexts: map[string]*api.Context{
			"ctx-1": {Cluster: "c1"},
		},
	}
	k8sClient.SetRawConfig(config)

	scheme := runtime.NewScheme()
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, vmListKinds)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/victoriametrics-status", nil)
	req.Header.Set("Authorization", "Bearer test-token")
	server.handleVictoriaMetricsStatus(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp vmStatusResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("bad json: %v", err)
	}
	if resp.Status != "NotInstalled" {
		t.Errorf("expected NotInstalled, got %s", resp.Status)
	}
}

func TestVMAggregateStatus(t *testing.T) {
	cases := []struct {
		name     string
		singles  []vmSingle
		clusters []vmCluster
		alerts   []vmAlert
		want     string
	}{
		{"empty", nil, nil, nil, "NotInstalled"},
		{"failed single", []vmSingle{{Status: "failed"}}, nil, nil, "Unhealthy"},
		{"unavailable cluster", nil, []vmCluster{{Status: "unavailable"}}, nil, "Unhealthy"},
		{"expanding", []vmSingle{{Status: "expanding"}}, nil, nil, "Degraded"},
		{"unknown", nil, nil, []vmAlert{{Status: "Unknown"}}, "Degraded"},
		{"healthy", []vmSingle{{Status: "operational"}}, []vmCluster{{Status: "operational"}}, nil, "Healthy"},
	}
	for _, tc := range cases {
		if got := vmAggregateStatus(tc.singles, tc.clusters, tc.alerts); got != tc.want {
			t.Errorf("%s: expected %s, got %s", tc.name, tc.want, got)
		}
	}
}
