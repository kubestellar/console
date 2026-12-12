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
	fakek8s "k8s.io/client-go/kubernetes/fake"
	"k8s.io/client-go/tools/clientcmd/api"
)

// metal3ListKinds registers the list kind for the BareMetalHost GVR the
// handler lists. The fake dynamic client panics on List of a GVR it has no
// list kind for, and an empty cluster must still list the GVR (returning an
// empty list), so the seeded and the empty cluster both need the map - the
// kagent_crds_test.go summary-test shape.
var metal3ListKinds = map[schema.GroupVersionResource]string{
	{Group: metal3Group, Version: metal3CRDVersion, Resource: metal3HostResource}: "BareMetalHostList",
}

func TestServer_HandleMetal3Status(t *testing.T) {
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

	scheme := runtime.NewScheme()
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, metal3ListKinds,
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "metal3.io/v1alpha1",
				"kind":       "BareMetalHost",
				"metadata": map[string]interface{}{
					"name":      "node-a",
					"namespace": "metal3",
				},
				"spec": map[string]interface{}{"online": true},
				"status": map[string]interface{}{
					"provisioning": map[string]interface{}{"state": "provisioned"},
					"poweredOn":    true,
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "metal3.io/v1alpha1",
				"kind":       "BareMetalHost",
				"metadata": map[string]interface{}{
					"name":      "node-b",
					"namespace": "metal3",
				},
				"spec": map[string]interface{}{"online": false},
				"status": map[string]interface{}{
					"provisioning": map[string]interface{}{"state": "available"},
					"poweredOn":    false,
				},
			},
		},
	)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)
	k8sClient.SetClient("ctx-1", fakek8s.NewSimpleClientset())

	// Cluster 2: no Metal3.
	k8sClient.SetClient("ctx-2", fakek8s.NewSimpleClientset())
	k8sClient.SetDynamicClient("ctx-2", fake.NewSimpleDynamicClientWithCustomListKinds(scheme, metal3ListKinds))

	req := httptest.NewRequest("GET", "/metal3-status", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleMetal3Status(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}

	var resp metal3StatusResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}

	if resp.Status != "Healthy" {
		t.Errorf("Expected status Healthy, got %s", resp.Status)
	}
	if len(resp.Hosts) != 2 {
		t.Fatalf("Expected 2 hosts, got %d", len(resp.Hosts))
	}
	if resp.Hosts[0].ProvisioningState != "provisioned" {
		t.Errorf("Expected provisioningState provisioned, got %s", resp.Hosts[0].ProvisioningState)
	}
	if resp.Hosts[0].BMCPowered != "true" {
		t.Errorf("Expected bmcPowered true, got %s", resp.Hosts[0].BMCPowered)
	}
	if resp.Hosts[1].Online {
		t.Errorf("Expected node-b online=false")
	}
}

func TestMetal3AggregateStatus(t *testing.T) {
	if got := metal3AggregateStatus(nil); got != "NotInstalled" {
		t.Errorf("empty = %s, want NotInstalled", got)
	}
	if got := metal3AggregateStatus([]metal3Host{{ProvisioningState: "error"}}); got != "Unhealthy" {
		t.Errorf("error state = %s, want Unhealthy", got)
	}
	if got := metal3AggregateStatus([]metal3Host{{ProvisioningState: "provisioning"}}); got != "Degraded" {
		t.Errorf("provisioning state = %s, want Degraded", got)
	}
	if got := metal3AggregateStatus([]metal3Host{{ProvisioningState: "provisioned"}}); got != "Healthy" {
		t.Errorf("provisioned state = %s, want Healthy", got)
	}
}
