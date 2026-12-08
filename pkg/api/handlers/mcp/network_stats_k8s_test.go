package mcp

// network_stats_k8s_test.go covers the k8s source path of the multi-tenancy
// network-stats feature: GetPodNetworkStats' cluster fan-out (resources.go)
// and the kubelet stats/summary parsing in fetchPodInterfaceStats.
//
// The only prior coverage of GetPodNetworkStats was the X-Demo-Mode fast path
// and the nil-k8sClient 503 (sse_stream_handlers_test.go); the k8s body -
// HealthyClusters fan-out, multiTenancyLabels pod listing, the
// classifyComponent/NodeName gates, and all of fetchPodInterfaceStats - was
// unreached (issue #25507).
//
// The fan-out needs a client that serves BOTH CoreV1().Pods("").List (typed
// decode) and CoreV1().RESTClient().Get().AbsPath(...).DoRaw (raw kubelet
// proxy fetch). The fake clientset cannot do the second: its RESTClient()
// returns a nil *rest.RESTClient, and DoRaw on the resulting request panics.
// So these tests stand up an httptest server that speaks both surfaces and
// inject a real clientset built from it, following the drasi_proxy_test.go
// pattern (a raw RESTConfig{Host} with no TLS against httptest's HTTP
// listener).

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v2"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
)

// kubeletSummaryJSON is a minimal kubelet /stats/summary payload: two pods,
// only one of which is the virt-launcher pod the tests query. Interface
// counters are multiples of NetworkStatsPollIntervalSec so the expected
// per-second rates are exact integers.
const kubeletSummaryJSON = `{
  "pods": [
    {
      "podRef": {"name": "other-pod", "namespace": "other-ns"},
      "network": {"interfaces": [{"name": "eth0", "rxBytes": 999, "txBytes": 999}]}
    },
    {
      "podRef": {"name": "virt-launcher-abc12", "namespace": "tenant-1-ns1"},
      "network": {
        "interfaces": [
          {"name": "eth0", "rxBytes": 153600, "txBytes": 76800},
          {"name": "eth1", "rxBytes": 38400, "txBytes": 19200}
        ]
      }
    }
  ]
}`

// kubeletSummaryNilCountersJSON omits rxBytes/txBytes on the interface; the
// parser must treat the absent pointers as zero instead of dereferencing nil.
const kubeletSummaryNilCountersJSON = `{
  "pods": [
    {
      "podRef": {"name": "virt-launcher-abc12", "namespace": "tenant-1-ns1"},
      "network": {"interfaces": [{"name": "eth0"}]}
    }
  ]
}`

// newKubeletStatsServer returns an httptest server that answers the kubelet
// node proxy path with the given body and status. Any other path 404s.
func newKubeletStatsServer(t *testing.T, body string, status int) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/nodes/node-1/proxy/stats/summary" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
}

// newRealClientset builds a clientset whose REST traffic goes to server.
// A real clientset (not the fake) is required because fetchPodInterfaceStats
// drives the raw REST client behind CoreV1().RESTClient().
func newRealClientset(t *testing.T, server *httptest.Server) *kubernetes.Clientset {
	t.Helper()
	clientset, err := kubernetes.NewForConfig(&rest.Config{Host: server.URL})
	require.NoError(t, err, "build clientset against test server")
	return clientset
}

// TestFetchPodInterfaceStats_ParsesCountersAndRates verifies the happy path:
// the target pod is found among the summary's pods (PodRef name and namespace
// must both match), every interface's counters are copied, and the per-second
// rates are the counters divided by NetworkStatsPollIntervalSec (15).
func TestFetchPodInterfaceStats_ParsesCountersAndRates(t *testing.T) {
	server := newKubeletStatsServer(t, kubeletSummaryJSON, http.StatusOK)
	defer server.Close()
	client := newRealClientset(t, server)

	stats := fetchPodInterfaceStats(context.Background(), client, "node-1", "tenant-1-ns1", "virt-launcher-abc12")
	require.Len(t, stats, 2, "both interfaces of the matching pod must be returned")

	assert.Equal(t, InterfaceStats{
		Name:          "eth0",
		RxBytes:       153600,
		TxBytes:       76800,
		RxBytesPerSec: 153600 / NetworkStatsPollIntervalSec,
		TxBytesPerSec: 76800 / NetworkStatsPollIntervalSec,
	}, stats[0])
	assert.Equal(t, InterfaceStats{
		Name:          "eth1",
		RxBytes:       38400,
		TxBytes:       19200,
		RxBytesPerSec: 38400 / NetworkStatsPollIntervalSec,
		TxBytesPerSec: 19200 / NetworkStatsPollIntervalSec,
	}, stats[1])
}

// TestFetchPodInterfaceStats_NamespaceMismatch verifies PodRef matching is
// name AND namespace: a pod with the right name in the wrong namespace is
// not the target, so the result is nil.
func TestFetchPodInterfaceStats_NamespaceMismatch(t *testing.T) {
	server := newKubeletStatsServer(t, kubeletSummaryJSON, http.StatusOK)
	defer server.Close()
	client := newRealClientset(t, server)

	stats := fetchPodInterfaceStats(context.Background(), client, "node-1", "wrong-ns", "virt-launcher-abc12")
	assert.Nil(t, stats, "a pod with the right name in the wrong namespace must not match")
}

// TestFetchPodInterfaceStats_MissingCountersAreZero verifies the nil-pointer
// guards: kubelet may omit rxBytes/txBytes and the parser must emit zero
// counters and zero rates rather than dereference the absent pointers.
func TestFetchPodInterfaceStats_MissingCountersAreZero(t *testing.T) {
	server := newKubeletStatsServer(t, kubeletSummaryNilCountersJSON, http.StatusOK)
	defer server.Close()
	client := newRealClientset(t, server)

	stats := fetchPodInterfaceStats(context.Background(), client, "node-1", "tenant-1-ns1", "virt-launcher-abc12")
	require.Len(t, stats, 1)
	assert.Equal(t, InterfaceStats{Name: "eth0"}, stats[0], "absent counters must decode to zero, not panic")
}

// TestFetchPodInterfaceStats_InvalidJSONReturnsNil verifies the decode-failure
// branch: an unparseable summary yields nil, not an error panic.
func TestFetchPodInterfaceStats_InvalidJSONReturnsNil(t *testing.T) {
	server := newKubeletStatsServer(t, "{not json", http.StatusOK)
	defer server.Close()
	client := newRealClientset(t, server)

	stats := fetchPodInterfaceStats(context.Background(), client, "node-1", "tenant-1-ns1", "virt-launcher-abc12")
	assert.Nil(t, stats, "invalid kubelet summary JSON must yield nil")
}

// TestFetchPodInterfaceStats_HTTPErrorReturnsNil verifies the transport-error
// branch: when the kubelet proxy endpoint is unavailable the function returns
// nil (the handler then skips the pod instead of failing the request).
func TestFetchPodInterfaceStats_HTTPErrorReturnsNil(t *testing.T) {
	server := newKubeletStatsServer(t, "{}", http.StatusInternalServerError)
	defer server.Close()
	client := newRealClientset(t, server)

	stats := fetchPodInterfaceStats(context.Background(), client, "node-1", "tenant-1-ns1", "virt-launcher-abc12")
	assert.Nil(t, stats, "kubelet endpoint failure must yield nil")
}

// networkStatsResponse is the JSON shape GetPodNetworkStats returns on the
// k8s path. Only the fields the tests assert on are declared.
type networkStatsResponse struct {
	Stats  []PodNetworkStats `json:"stats"`
	Source string            `json:"source"`
}

// multiTenancyPodListJSON renders a PodList carrying one pod per entry.
func multiTenancyPodListJSON(pods ...corev1.Pod) string {
	list := corev1.PodList{TypeMeta: metav1.TypeMeta{Kind: "PodList", APIVersion: "v1"}, Items: pods}
	encoded, err := json.Marshal(list)
	if err != nil {
		panic(err)
	}
	return string(encoded)
}

// newNetworkStatsApp wires a fiber app whose single route is
// GetPodNetworkStats, backed by env's k8s client.
func newNetworkStatsApp(env *testEnv) *fiber.App {
	app := newErrorApp()
	h := NewMCPHandlers(nil, env.K8sClient, env.Store)
	app.Get("/network-stats", h.GetPodNetworkStats)
	return app
}

// TestGetPodNetworkStats_K8sSourcePath drives the full fan-out: the handler
// lists pods across the multi-tenancy labels, classifies the virt-launcher
// pod, fetches its kubelet summary through the node proxy, and returns the
// parsed stats with source "k8s".
func TestGetPodNetworkStats_K8sSourcePath(t *testing.T) {
	env := setupTestEnv(t)

	pod := corev1.Pod{
		TypeMeta:   metav1.TypeMeta{Kind: "Pod", APIVersion: "v1"},
		ObjectMeta: metav1.ObjectMeta{Name: "virt-launcher-abc12", Namespace: "tenant-1-ns1", Labels: map[string]string{"app": "virt-launcher"}},
		Spec:       corev1.PodSpec{NodeName: "node-1"},
	}

	apiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/v1/pods":
			// The fan-out lists pods per multi-tenancy label; only the
			// matching label query returns the pod, the others return
			// an empty list.
			if r.URL.Query().Get("labelSelector") == "app=virt-launcher" {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(multiTenancyPodListJSON(pod)))
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(multiTenancyPodListJSON()))
		case r.URL.Path == "/api/v1/nodes/node-1/proxy/stats/summary":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(kubeletSummaryJSON))
		default:
			http.NotFound(w, r)
		}
	}))
	defer apiServer.Close()

	// Replace setupTestEnv's fake clientset with a real one backed by the
	// test API server: the fake cannot serve RESTClient().AbsPath DoRaw.
	env.K8sClient.InjectClient("test-cluster", newRealClientset(t, apiServer))

	app := newNetworkStatsApp(env)
	req := httptest.NewRequest(http.MethodGet, "/network-stats", nil)
	resp, err := app.Test(req, 30_000)
	require.NoError(t, err)
	require.Equal(t, fiber.StatusOK, resp.StatusCode)

	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	var parsed networkStatsResponse
	require.NoError(t, json.Unmarshal(body, &parsed), "body: %s", body)

	assert.Equal(t, "k8s", parsed.Source, "live data must be marked source=k8s, not demo")
	require.Len(t, parsed.Stats, 1, "only the classified pod must appear, body: %s", body)
	stat := parsed.Stats[0]
	assert.Equal(t, "virt-launcher-abc12", stat.PodName)
	assert.Equal(t, "tenant-1-ns1", stat.Namespace)
	assert.Equal(t, "kubevirt", stat.Component, "classifyComponent must map app=virt-launcher to kubevirt")
	require.Len(t, stat.Interfaces, 2)
	assert.Equal(t, "eth0", stat.Interfaces[0].Name)
	assert.Equal(t, int64(153600/NetworkStatsPollIntervalSec), stat.Interfaces[0].RxBytesPerSec)
}

// TestGetPodNetworkStats_PodWithoutNodeIsSkipped verifies the NodeName gate:
// a scheduled-less pod (NodeName "") never reaches the kubelet fetch, so the
// response is an empty stats list rather than an error.
func TestGetPodNetworkStats_PodWithoutNodeIsSkipped(t *testing.T) {
	env := setupTestEnv(t)

	pod := corev1.Pod{
		TypeMeta:   metav1.TypeMeta{Kind: "Pod", APIVersion: "v1"},
		ObjectMeta: metav1.ObjectMeta{Name: "pending-launcher", Namespace: "tenant-1-ns1", Labels: map[string]string{"app": "virt-launcher"}},
		Spec:       corev1.PodSpec{NodeName: ""},
	}

	apiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/pods" && r.URL.Query().Get("labelSelector") == "app=virt-launcher" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(multiTenancyPodListJSON(pod)))
			return
		}
		http.NotFound(w, r)
	}))
	defer apiServer.Close()
	env.K8sClient.InjectClient("test-cluster", newRealClientset(t, apiServer))

	app := newNetworkStatsApp(env)
	req := httptest.NewRequest(http.MethodGet, "/network-stats", nil)
	resp, err := app.Test(req, 30_000)
	require.NoError(t, err)
	require.Equal(t, fiber.StatusOK, resp.StatusCode)

	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	var parsed networkStatsResponse
	require.NoError(t, json.Unmarshal(body, &parsed), "body: %s", body)
	assert.Equal(t, "k8s", parsed.Source)
	assert.Empty(t, parsed.Stats, "a pod with no node must be skipped, not fetched")
}

// TestGetPodNetworkStats_ListForbiddenSkipsLabel verifies the 401/403 branch:
// a permission-denied pod list for one label is skipped silently (the other
// labels still run) instead of failing the whole request. The final response
// stays 200 with an empty stats list.
func TestGetPodNetworkStats_ListForbiddenSkipsLabel(t *testing.T) {
	env := setupTestEnv(t)

	apiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/pods" {
			// Forbidden on every label query, as a locked-down cluster
			// would be for all of them.
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte(`{"kind":"Status","apiVersion":"v1","status":"Failure","message":"pods is forbidden","reason":"Forbidden","code":403}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer apiServer.Close()
	env.K8sClient.InjectClient("test-cluster", newRealClientset(t, apiServer))

	app := newNetworkStatsApp(env)
	req := httptest.NewRequest(http.MethodGet, "/network-stats", nil)
	resp, err := app.Test(req, 30_000)
	require.NoError(t, err)
	require.Equal(t, fiber.StatusOK, resp.StatusCode, "403 pod listing must not fail the request")

	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	var parsed networkStatsResponse
	require.NoError(t, json.Unmarshal(body, &parsed), "body: %s", body)
	assert.Equal(t, "k8s", parsed.Source)
	assert.Empty(t, parsed.Stats)
}

// TestGetPodNetworkStats_ListErrorOutsideSkipSetStillSucceeds verifies the
// non-401/403 list failure branch: a 500 from the API server is logged and
// skipped per label, and the handler still returns 200 with empty stats (the
// demo fallback is the frontend's concern, not the handler's).
func TestGetPodNetworkStats_ListErrorOutsideSkipSetStillSucceeds(t *testing.T) {
	env := setupTestEnv(t)

	apiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/pods" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte(`{"kind":"Status","apiVersion":"v1","status":"Failure","message":"boom","reason":"InternalError","code":500}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer apiServer.Close()
	env.K8sClient.InjectClient("test-cluster", newRealClientset(t, apiServer))

	app := newNetworkStatsApp(env)
	req := httptest.NewRequest(http.MethodGet, "/network-stats", nil)
	resp, err := app.Test(req, 30_000)
	require.NoError(t, err)
	require.Equal(t, fiber.StatusOK, resp.StatusCode)

	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	var parsed networkStatsResponse
	require.NoError(t, json.Unmarshal(body, &parsed), "body: %s", body)
	assert.Equal(t, "k8s", parsed.Source)
	assert.Empty(t, parsed.Stats)
}

// TestGetPodNetworkStats_ClassificationGate verifies the classifyComponent
// gate from the handler side: a pod whose app label is not one of the
// multi-tenancy components is listed by no label query, so it never appears.
// This pins the fan-out's dependence on multiTenancyLabels.
func TestGetPodNetworkStats_ClassificationGate(t *testing.T) {
	env := setupTestEnv(t)

	// An nginx pod that a broad (label-less) listing would return; the
	// handler only ever queries app=<multi-tenancy label>, so it must be
	// invisible to the fan-out.
	nginx := corev1.Pod{
		TypeMeta:   metav1.TypeMeta{Kind: "Pod", APIVersion: "v1"},
		ObjectMeta: metav1.ObjectMeta{Name: "web-1", Namespace: "default", Labels: map[string]string{"app": "nginx"}},
		Spec:       corev1.PodSpec{NodeName: "node-1"},
	}

	apiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/pods" {
			selector := r.URL.Query().Get("labelSelector")
			if selector == "app=nginx" {
				// Defensive: the handler must never ask for this.
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(multiTenancyPodListJSON(nginx)))
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(multiTenancyPodListJSON()))
			return
		}
		http.NotFound(w, r)
	}))
	defer apiServer.Close()
	env.K8sClient.InjectClient("test-cluster", newRealClientset(t, apiServer))

	app := newNetworkStatsApp(env)
	req := httptest.NewRequest(http.MethodGet, "/network-stats", nil)
	resp, err := app.Test(req, 30_000)
	require.NoError(t, err)
	require.Equal(t, fiber.StatusOK, resp.StatusCode)

	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	var parsed networkStatsResponse
	require.NoError(t, json.Unmarshal(body, &parsed), "body: %s", body)
	assert.Empty(t, parsed.Stats, "non-multi-tenancy pods must never appear in the stats")
}
