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

// customResourcesListKinds registers the list kind for the Karmada Cluster
// GVR the handler lists (the fake dynamic client panics on List of a GVR
// with no list kind - the kagent_crds_test.go shape).
var customResourcesListKinds = map[schema.GroupVersionResource]string{
	{Group: "policy.karmada.io", Version: "v1alpha1", Resource: "clusters"}: "ClusterList",
}

func customResourcesTestServer(t *testing.T) *Server {
	t.Helper()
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
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, customResourcesListKinds,
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "policy.karmada.io/v1alpha1",
				"kind":       "Cluster",
				"metadata": map[string]interface{}{
					"name":   "cluster-a",
					"labels": map[string]interface{}{"zone": "us-east"},
				},
				"status": map[string]interface{}{"conditions": []interface{}{
					map[string]interface{}{"type": "Ready", "status": "True"},
				}},
			},
		},
	)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)
	k8sClient.SetClient("ctx-1", fakek8s.NewSimpleClientset())

	// Cluster 2: Karmada CRD not installed (empty dynamic client).
	k8sClient.SetDynamicClient("ctx-2", fake.NewSimpleDynamicClientWithCustomListKinds(scheme, customResourcesListKinds))
	k8sClient.SetClient("ctx-2", fakek8s.NewSimpleClientset())

	return server
}

func customResourcesRequest(path string) (*http.Request, *httptest.ResponseRecorder) {
	req := httptest.NewRequest("GET", path, nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	return req, httptest.NewRecorder()
}

// TestHandleCustomResourcesHTTP_SingleCluster verifies the single-cluster
// path returns the seeded CRD item with the frontend-pinned item shape.
func TestHandleCustomResourcesHTTP_SingleCluster(t *testing.T) {
	server := customResourcesTestServer(t)
	req, w := customResourcesRequest("/custom-resources?group=policy.karmada.io&version=v1alpha1&resource=clusters&cluster=ctx-1")

	server.handleCustomResourcesHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}
	var resp customResourcesResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}
	if len(resp.Items) != 1 {
		t.Fatalf("Expected 1 item, got %d", len(resp.Items))
	}
	item := resp.Items[0]
	if item.Name != "cluster-a" || item.Cluster != "ctx-1" || item.Kind != "Cluster" {
		t.Errorf("Unexpected item: %+v", item)
	}
	if item.Labels["zone"] != "us-east" {
		t.Errorf("Expected labels to carry zone=us-east, got %+v", item.Labels)
	}
	if resp.IsDemoData {
		t.Errorf("Expected isDemoData=false on the live path")
	}
}

// TestHandleCustomResourcesHTTP_MissingGVRReturnsEmpty verifies the
// backend-parity contract: an incomplete GVR returns an empty 200 list
// (callers may query before their data context has hydrated), never a 400.
func TestHandleCustomResourcesHTTP_MissingGVRReturnsEmpty(t *testing.T) {
	server := customResourcesTestServer(t)
	req, w := customResourcesRequest("/custom-resources")

	server.handleCustomResourcesHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200 for missing GVR, got %d. Body: %s", w.Code, w.Body.String())
	}
	var resp customResourcesResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}
	if len(resp.Items) != 0 {
		t.Errorf("Expected empty items, got %d", len(resp.Items))
	}
}

// TestHandleCustomResourcesHTTP_RejectsBadGVR verifies malformed GVR
// parameters are rejected with 400 before reaching the API server.
func TestHandleCustomResourcesHTTP_RejectsBadGVR(t *testing.T) {
	server := customResourcesTestServer(t)

	for _, q := range []string{
		"group=..evil&version=v1&resource=clusters",
		"group=policy.karmada.io&version=not-a-version&resource=clusters",
		"group=policy.karmada.io&version=v1&resource=../secrets",
		"group=policy.karmada.io&version=v1&resource=clusters&cluster=..%2Fetc",
	} {
		req, w := customResourcesRequest("/custom-resources?" + q)
		server.handleCustomResourcesHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Errorf("Expected 400 for %q, got %d", q, w.Code)
		}
	}
}

// TestHandleCustomResourcesHTTP_Unauthorized verifies the token gate.
func TestHandleCustomResourcesHTTP_Unauthorized(t *testing.T) {
	server := customResourcesTestServer(t)
	req := httptest.NewRequest("GET", "/custom-resources?group=g&version=v1&resource=r", nil)
	req.Host = "localhost"
	w := httptest.NewRecorder()

	server.handleCustomResourcesHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("Expected 401, got %d", w.Code)
	}
}

// TestAtoiBounded verifies the limit parser bounds.
func TestAtoiBounded(t *testing.T) {
	cases := []struct {
		raw  string
		want int
		ok   bool
	}{
		{"1", 1, true},
		{"500", 500, true},
		{"2000", 2000, true},
		{"2001", 0, false},
		{"0", 0, false},
		{"abc", 0, false},
		{"-5", 0, false},
		{"", 0, false},
	}
	for _, tc := range cases {
		got, ok := atoiBounded(tc.raw, 1, 2000)
		if ok != tc.ok || got != tc.want {
			t.Errorf("atoiBounded(%q) = (%d, %v), want (%d, %v)", tc.raw, got, ok, tc.want, tc.ok)
		}
	}
}

// TestParseCustomResourceItem verifies the unstructured-to-item mapping.
func TestParseCustomResourceItem(t *testing.T) {
	item := parseCustomResourceItem(map[string]interface{}{
		"kind": "Cluster",
		"metadata": map[string]interface{}{
			"name":      "n",
			"namespace": "ns",
			"labels":    map[string]interface{}{"a": "1", "b": 2},
		},
		"spec":   map[string]interface{}{"syncMode": "Push"},
		"status": map[string]interface{}{"phase": "Ready"},
	}, "ctx-9")

	if item.Name != "n" || item.Namespace != "ns" || item.Cluster != "ctx-9" || item.Kind != "Cluster" {
		t.Errorf("Unexpected identity fields: %+v", item)
	}
	if item.Spec["syncMode"] != "Push" || item.Status["phase"] != "Ready" {
		t.Errorf("Unexpected spec/status: %+v", item)
	}
	if len(item.Labels) != 1 || item.Labels["a"] != "1" {
		t.Errorf("Expected non-string labels dropped, got %+v", item.Labels)
	}
}
