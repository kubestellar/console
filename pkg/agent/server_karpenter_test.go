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

// karpenterListKinds registers the list kind for every GVR the handler
// lists, so the fake dynamic client can List both seeded and empty GVRs -
// the argoEventsListKinds shape.
var karpenterListKinds = map[schema.GroupVersionResource]string{
	{Group: karpenterGroup, Version: karpenterCRDVersion, Resource: karpenterNodePoolsResource}:  "NodePoolList",
	{Group: karpenterGroup, Version: karpenterCRDVersion, Resource: karpenterNodeClaimsResource}: "NodeClaimList",
}

func TestServer_HandleKarpenterStatus(t *testing.T) {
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

	// Cluster 1: has Karpenter CRDs - one ready NodePool with a
	// disruption budget, one launched NodeClaim and one pending
	// NodeClaim attributed to it by label.
	scheme := runtime.NewScheme()
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, karpenterListKinds,
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "karpenter.sh/v1",
				"kind":       "NodePool",
				"metadata": map[string]interface{}{
					"name": "default",
				},
				"spec": map[string]interface{}{
					"disruptionBudgets": []interface{}{
						map[string]interface{}{"value": float64(10)},
					},
				},
				"status": map[string]interface{}{
					"conditions": []interface{}{
						map[string]interface{}{"type": "Ready", "status": "True"},
					},
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "karpenter.sh/v1",
				"kind":       "NodeClaim",
				"metadata": map[string]interface{}{
					"name": "default-abc12",
					"labels": map[string]interface{}{
						"karpenter.sh/nodepool":            "default",
						"node.kubernetes.io/instance-type": "m5.large",
						"topology.kubernetes.io/zone":      "us-east-1a",
					},
				},
				"spec": map[string]interface{}{
					"nodeName": "ip-10-0-1-42",
				},
				"status": map[string]interface{}{
					"phase": "Launched",
				},
			},
		},
		&unstructured.Unstructured{
			Object: map[string]interface{}{
				"apiVersion": "karpenter.sh/v1",
				"kind":       "NodeClaim",
				"metadata": map[string]interface{}{
					"name": "default-def34",
					"labels": map[string]interface{}{
						"karpenter.sh/nodepool": "default",
					},
				},
				"status": map[string]interface{}{
					"phase": "Pending",
				},
			},
		},
	)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/karpenter-status", nil)
	req.Header.Set("Authorization", "Bearer test-token")
	server.handleKarpenterStatus(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp karpenterStatusResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("bad json: %v", err)
	}
	if resp.Status != "Degraded" {
		t.Errorf("expected Degraded (pending claim present), got %s", resp.Status)
	}
	if len(resp.NodePools) != 1 {
		t.Fatalf("expected 1 nodepool, got %d", len(resp.NodePools))
	}
	if resp.NodePools[0].NodeClaims != 2 {
		t.Errorf("expected pool to attribute 2 claims, got %d", resp.NodePools[0].NodeClaims)
	}
	if resp.NodePools[0].DisruptionBudget != "10%" {
		t.Errorf("expected disruption budget 10%%, got %q", resp.NodePools[0].DisruptionBudget)
	}
	if len(resp.NodeClaims) != 2 {
		t.Fatalf("expected 2 nodeclaims, got %d", len(resp.NodeClaims))
	}
	if resp.PendingCount != 1 || resp.LaunchedCount != 1 {
		t.Errorf("expected 1 pending / 1 launched, got %d/%d", resp.PendingCount, resp.LaunchedCount)
	}
	if resp.NodeClaims[0].NodeName != "ip-10-0-1-42" {
		t.Errorf("expected nodeName ip-10-0-1-42, got %q", resp.NodeClaims[0].NodeName)
	}
}

func TestServer_HandleKarpenterStatusNotInstalled(t *testing.T) {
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
	fakeDyn1 := fake.NewSimpleDynamicClientWithCustomListKinds(scheme, karpenterListKinds)
	k8sClient.SetDynamicClient("ctx-1", fakeDyn1)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/karpenter-status", nil)
	req.Header.Set("Authorization", "Bearer test-token")
	server.handleKarpenterStatus(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp karpenterStatusResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("bad json: %v", err)
	}
	if resp.Status != "NotInstalled" {
		t.Errorf("expected NotInstalled, got %s", resp.Status)
	}
}

func TestKarpenterAggregateStatus(t *testing.T) {
	cases := []struct {
		name   string
		pools  []karpenterPool
		claims []karpenterClaim
		want   string
	}{
		{"empty", nil, nil, "NotInstalled"},
		{"pending claim", nil, []karpenterClaim{{Status: "Pending"}}, "Degraded"},
		{"pool not ready", []karpenterPool{{Status: "False"}}, nil, "Unhealthy"},
		{"terminating is healthy", nil, []karpenterClaim{{Status: "Terminating"}, {Status: "Launched"}}, "Healthy"},
		{"healthy", []karpenterPool{{Status: "True"}}, []karpenterClaim{{Status: "Launched"}}, "Healthy"},
	}
	for _, tc := range cases {
		if got := karpenterAggregateStatus(tc.pools, tc.claims); got != tc.want {
			t.Errorf("%s: expected %s, got %s", tc.name, tc.want, got)
		}
	}
}

func TestKarpenterClaimStatus(t *testing.T) {
	cases := []struct {
		name string
		obj  map[string]any
		want string
	}{
		{"no phase", map[string]any{}, "Pending"},
		{"launched", map[string]any{"status": map[string]any{"phase": "Launched"}}, "Launched"},
		{"raw phase kept", map[string]any{"status": map[string]any{"phase": "Banned"}}, "Banned"},
	}
	for _, tc := range cases {
		if got := karpenterClaimStatus(tc.obj); got != tc.want {
			t.Errorf("%s: expected %s, got %s", tc.name, tc.want, got)
		}
	}
}
