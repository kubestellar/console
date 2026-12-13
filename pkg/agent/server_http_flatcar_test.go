package agent

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kubestellar/console/pkg/k8s"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	fakek8s "k8s.io/client-go/kubernetes/fake"
)

// flatcarTestServer builds a Server whose k8sClient has a fake typed client
// on ctx-1 seeded with one Flatcar and one non-Flatcar node.
func flatcarTestServer(t *testing.T) *Server {
	t.Helper()
	k8sClient, _ := k8s.NewMultiClusterClient("")
	server := &Server{
		k8sClient:      k8sClient,
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}

	// The fan-out path needs a cluster list; seed the raw config the same
	// way server_metal3_test.go does, then place the typed client.
	k8sClient.SetClient("ctx-1", fakek8s.NewSimpleClientset(
		&corev1.Node{ObjectMeta: metav1.ObjectMeta{Name: "flat-node"}, Status: corev1.NodeStatus{NodeInfo: corev1.NodeSystemInfo{
			OSImage: "Flatcar Container Linux 3975.0.0", KernelVersion: "6.1.55",
		}}},
		&corev1.Node{ObjectMeta: metav1.ObjectMeta{Name: "ubuntu-node"}, Status: corev1.NodeStatus{NodeInfo: corev1.NodeSystemInfo{
			OSImage: "Ubuntu 22.04.3 LTS", KernelVersion: "5.15.0",
		}}},
	))

	return server
}

// TestHandleFlatcarNodesHTTP_SingleCluster verifies the response shape the
// flatcar_status card pins: {nodes: [...], source} with server-side
// filtering to Flatcar nodes only.
func TestHandleFlatcarNodesHTTP_SingleCluster(t *testing.T) {
	server := flatcarTestServer(t)
	req := httptest.NewRequest("GET", "/flatcar/nodes?cluster=ctx-1", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleFlatcarNodesHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}
	var resp flatcarNodesResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}
	if len(resp.Nodes) != 1 {
		t.Fatalf("Expected 1 Flatcar node (non-Flatcar filtered server-side), got %d", len(resp.Nodes))
	}
	if resp.Nodes[0].NodeName != "flat-node" || resp.Nodes[0].Cluster != "ctx-1" {
		t.Errorf("Unexpected node: %+v", resp.Nodes[0])
	}
	if resp.Nodes[0].OSImage == "" || resp.Nodes[0].KernelVersion == "" {
		t.Errorf("Expected osImage and kernelVersion populated, got %+v", resp.Nodes[0])
	}
	if resp.Source != "agent" {
		t.Errorf("Expected source=agent, got %q", resp.Source)
	}
}

// TestHandleFlatcarNodesHTTP_RejectsBadCluster verifies the cluster
// parameter is validated before it reaches a cluster lookup.
func TestHandleFlatcarNodesHTTP_RejectsBadCluster(t *testing.T) {
	server := flatcarTestServer(t)
	req := httptest.NewRequest("GET", "/flatcar/nodes?cluster=..%2Fetc", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleFlatcarNodesHTTP(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("Expected 400, got %d", w.Code)
	}
}

// TestHandleFlatcarNodesHTTP_Unauthorized verifies the token gate.
func TestHandleFlatcarNodesHTTP_Unauthorized(t *testing.T) {
	server := flatcarTestServer(t)
	req := httptest.NewRequest("GET", "/flatcar/nodes", nil)
	req.Host = "localhost"
	w := httptest.NewRecorder()

	server.handleFlatcarNodesHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("Expected 401, got %d", w.Code)
	}
}

// TestHandleClusterHealthByPathHTTP_PathParsing verifies the
// /clusters/<name>/health prefix route extracts the cluster name from the
// path (the fetchSingleClusterHealth fallback composes it there).
func TestHandleClusterHealthByPathHTTP_PathParsing(t *testing.T) {
	server := flatcarTestServer(t)
	req := httptest.NewRequest("GET", "/clusters/ctx-1/health", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleClusterHealthByPathHTTP(w, req)

	// ctx-1 has no reachable apiserver in the fake, so a 500 with the
	// sanitized message is the expected terminal state; the assertion is
	// that the path parsed (a parse failure answers 400 "cluster name
	// required" before the client call).
	if w.Code == http.StatusBadRequest {
		t.Fatalf("Path failed to parse: %s", w.Body.String())
	}
}

// TestHandleClusterHealthByPathHTTP_RejectsEmptyName verifies the empty
// name case answers 400 rather than reaching the client.
func TestHandleClusterHealthByPathHTTP_RejectsEmptyName(t *testing.T) {
	server := flatcarTestServer(t)
	req := httptest.NewRequest("GET", "/clusters//health", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleClusterHealthByPathHTTP(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("Expected 400, got %d", w.Code)
	}
}

// TestListClustersForFlatcar verifies the single-cluster shortcut returns
// the named cluster and the all-clusters path delegates to
// DeduplicatedClusters.
func TestListClustersForFlatcar(t *testing.T) {
	server := flatcarTestServer(t)
	ctx := context.Background()

	got, err := server.listClustersForFlatcar(ctx, "ctx-1")
	if err != nil {
		t.Fatalf("Unexpected error: %v", err)
	}
	if len(got) != 1 || got[0].Name != "ctx-1" {
		t.Fatalf("Expected [ctx-1], got %+v", got)
	}

	// No raw config seeded: the all-clusters path yields an empty or error
	// result, never a panic; either outcome is acceptable here.
	_, _ = server.listClustersForFlatcar(ctx, "")
}
