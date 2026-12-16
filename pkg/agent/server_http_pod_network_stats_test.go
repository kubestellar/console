package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kubestellar/console/pkg/k8s"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
	"k8s.io/client-go/tools/clientcmd/api"
)

// TestClassifyNetworkStatsComponent verifies the app-label to component
// mapping the tenant_topology card's stats depend on.
func TestClassifyNetworkStatsComponent(t *testing.T) {
	cases := []struct {
		app  string
		want string
	}{
		{"virt-launcher", "kubevirt"},
		{"k3s", "k3s"},
		{"ovnkube-node", "ovn"},
		{"nginx", ""},
		{"", ""},
	}
	for _, tc := range cases {
		if got := classifyNetworkStatsComponent(map[string]string{"app": tc.app}); got != tc.want {
			t.Errorf("classifyNetworkStatsComponent(app=%q) = %q, want %q", tc.app, got, tc.want)
		}
	}
	// Missing app label yields the empty component.
	if got := classifyNetworkStatsComponent(map[string]string{}); got != "" {
		t.Errorf("Expected empty component for missing label, got %q", got)
	}
}

// podNetworkStatsFixture builds the kubelet stats/summary JSON for one pod
// with one interface carrying the given byte counters.
func podNetworkStatsFixture(podName, namespace string, rx, tx int64) []byte {
	fixture := fmt.Sprintf(`{
	  "pods": [{
	    "podRef": {"name": %q, "namespace": %q},
	    "network": {"interfaces": [{"name": "eth0", "rxBytes": %d, "txBytes": %d}]}
	  }]
	}`, podName, namespace, rx, tx)
	return []byte(fixture)
}

// podNetworkInterfaceStatsFromFixture parses a fixture through the same
// kubelet summary unmarshal path the handler uses.
func podNetworkInterfaceStatsFromFixture(rx, tx int64) []podNetworkInterfaceStats {
	var summary kubeletStatsSummary
	if err := json.Unmarshal(podNetworkStatsFixture("pod-1", "default", rx, tx), &summary); err != nil {
		return nil
	}
	for _, ps := range summary.Pods {
		if ps.PodRef.Name == "pod-1" && ps.PodRef.Namespace == "default" && ps.Network != nil {
			result := make([]podNetworkInterfaceStats, 0, len(ps.Network.Interfaces))
			for _, iface := range ps.Network.Interfaces {
				// Same nil-guarded dereference as fetchPodNetworkInterfaceStats:
				// kubelet may omit either counter, and the fixture path must
				// parse through the same *int64 fields the handler reads.
				var rxBytes, txBytes int64
				if iface.RxBytes != nil {
					rxBytes = *iface.RxBytes
				}
				if iface.TxBytes != nil {
					txBytes = *iface.TxBytes
				}
				result = append(result, podNetworkInterfaceStats{
					Name:          iface.Name,
					RxBytes:       rxBytes,
					TxBytes:       txBytes,
					RxBytesPerSec: rxBytes / podNetworkStatsPollIntervalSec,
					TxBytesPerSec: txBytes / podNetworkStatsPollIntervalSec,
				})
			}
			return result
		}
	}
	return nil
}

// TestPodNetworkInterfaceStatsFromFixture verifies the kubelet stats/summary
// parsing: interface counters map onto the response shape and per-second
// rates are estimated from the poll interval.
func TestPodNetworkInterfaceStatsFromFixture(t *testing.T) {
	rx, tx := int64(3000), int64(1500)

	stats := podNetworkInterfaceStatsFromFixture(rx, tx)
	if len(stats) != 1 {
		t.Fatalf("Expected 1 interface, got %d", len(stats))
	}
	iface := stats[0]
	if iface.RxBytes != rx || iface.TxBytes != tx {
		t.Errorf("Unexpected byte counters: %+v", iface)
	}
	if iface.RxBytesPerSec != rx/podNetworkStatsPollIntervalSec {
		t.Errorf("Expected rx rate %d, got %d", rx/podNetworkStatsPollIntervalSec, iface.RxBytesPerSec)
	}
	if iface.TxBytesPerSec != tx/podNetworkStatsPollIntervalSec {
		t.Errorf("Expected tx rate %d, got %d", tx/podNetworkStatsPollIntervalSec, iface.TxBytesPerSec)
	}
}

// ---------------------------------------------------------------------------
// Offline handler coverage (issue #25958).
//
// The tests above pin the classify helper and the struct shape, but the
// handler family itself was at 0% coverage: handlePodNetworkStatsHTTP,
// queryPodNetworkStats and fetchPodNetworkInterfaceStats were never invoked
// by any test (go-test.yml run 49701363258, main c1b325eb). The backend
// twin (GetPodNetworkStats + fetchPodInterfaceStats in
// pkg/api/handlers/mcp) got an offline suite in PR #25512 / issue #25507,
// but this agent twin written for #25816's tenant_topology card migration
// never received one, and the frontend demo fallback masks regressions as
// silently empty stats.
//
// The fan-out needs a client that serves BOTH CoreV1().Pods("").List
// (typed decode) and CoreV1().RESTClient().Get().AbsPath(...).DoRaw (raw
// kubelet proxy fetch). The fake clientset cannot do the second: its
// RESTClient() returns a nil *rest.RESTClient and DoRaw panics. So these
// tests stand up an httptest server that speaks both surfaces and inject a
// real clientset built from it, following the network_stats_k8s_test.go
// pattern (pkg/api/handlers/mcp).

// agentKubeletSummaryJSON is a minimal kubelet /stats/summary payload: two
// pods, only one of which is the virt-launcher pod the tests query. Interface
// counters are multiples of podNetworkStatsPollIntervalSec so the expected
// per-second rates are exact integers.
const agentKubeletSummaryJSON = `{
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

// agentKubeletSummaryNilCountersJSON omits rxBytes/txBytes on the interface;
// the parser must treat the absent pointers as zero instead of
// dereferencing nil.
const agentKubeletSummaryNilCountersJSON = `{
  "pods": [
    {
      "podRef": {"name": "virt-launcher-abc12", "namespace": "tenant-1-ns1"},
      "network": {"interfaces": [{"name": "eth0"}]}
    }
  ]
}`

// newAgentKubeletStatsServer returns an httptest server that answers the
// kubelet node proxy path with the given body and status. Any other path
// 404s.
func newAgentKubeletStatsServer(t *testing.T, body string, status int) *httptest.Server {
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

// newAgentRealClientset builds a clientset whose REST traffic goes to
// server. A real clientset (not the fake) is required because
// fetchPodNetworkInterfaceStats drives the raw REST client behind
// CoreV1().RESTClient().
func newAgentRealClientset(t *testing.T, server *httptest.Server) *kubernetes.Clientset {
	t.Helper()
	clientset, err := kubernetes.NewForConfig(&rest.Config{Host: server.URL})
	if err != nil {
		t.Fatalf("build clientset against test server: %v", err)
	}
	return clientset
}

// --- fetchPodNetworkInterfaceStats ---

// TestAgentFetchPodNetworkInterfaceStats_ParsesCountersAndRates verifies the
// happy path through the real function: the target pod is found among the
// summary's pods (PodRef name and namespace must both match), every
// interface's counters are copied, and the per-second rates are the counters
// divided by podNetworkStatsPollIntervalSec (15).
func TestAgentFetchPodNetworkInterfaceStats_ParsesCountersAndRates(t *testing.T) {
	server := newAgentKubeletStatsServer(t, agentKubeletSummaryJSON, http.StatusOK)
	defer server.Close()
	client := newAgentRealClientset(t, server)

	stats := fetchPodNetworkInterfaceStats(context.Background(), client, "node-1", "tenant-1-ns1", "virt-launcher-abc12")
	if len(stats) != 2 {
		t.Fatalf("both interfaces of the matching pod must be returned, got %d: %+v", len(stats), stats)
	}

	want0 := podNetworkInterfaceStats{
		Name:          "eth0",
		RxBytes:       153600,
		TxBytes:       76800,
		RxBytesPerSec: 153600 / podNetworkStatsPollIntervalSec,
		TxBytesPerSec: 76800 / podNetworkStatsPollIntervalSec,
	}
	if stats[0] != want0 {
		t.Errorf("interface 0: got %+v, want %+v", stats[0], want0)
	}
	want1 := podNetworkInterfaceStats{
		Name:          "eth1",
		RxBytes:       38400,
		TxBytes:       19200,
		RxBytesPerSec: 38400 / podNetworkStatsPollIntervalSec,
		TxBytesPerSec: 19200 / podNetworkStatsPollIntervalSec,
	}
	if stats[1] != want1 {
		t.Errorf("interface 1: got %+v, want %+v", stats[1], want1)
	}
}

// TestAgentFetchPodNetworkInterfaceStats_NamespaceMismatch verifies PodRef
// matching is name AND namespace: a pod with the right name in the wrong
// namespace is not the target, so the result is nil.
func TestAgentFetchPodNetworkInterfaceStats_NamespaceMismatch(t *testing.T) {
	server := newAgentKubeletStatsServer(t, agentKubeletSummaryJSON, http.StatusOK)
	defer server.Close()
	client := newAgentRealClientset(t, server)

	stats := fetchPodNetworkInterfaceStats(context.Background(), client, "node-1", "wrong-ns", "virt-launcher-abc12")
	if stats != nil {
		t.Errorf("a pod with the right name in the wrong namespace must not match, got %+v", stats)
	}
}

// TestAgentFetchPodNetworkInterfaceStats_MissingCountersAreZero verifies the
// nil-pointer guards in the real fetch path: kubelet may omit
// rxBytes/txBytes and the parser must emit zero counters and zero rates
// rather than dereference the absent pointers.
func TestAgentFetchPodNetworkInterfaceStats_MissingCountersAreZero(t *testing.T) {
	server := newAgentKubeletStatsServer(t, agentKubeletSummaryNilCountersJSON, http.StatusOK)
	defer server.Close()
	client := newAgentRealClientset(t, server)

	stats := fetchPodNetworkInterfaceStats(context.Background(), client, "node-1", "tenant-1-ns1", "virt-launcher-abc12")
	if len(stats) != 1 {
		t.Fatalf("absent counters must still yield the interface, got %d: %+v", len(stats), stats)
	}
	want := podNetworkInterfaceStats{Name: "eth0"}
	if stats[0] != want {
		t.Errorf("absent counters must decode to zero, got %+v want %+v", stats[0], want)
	}
}

// TestAgentFetchPodNetworkInterfaceStats_InvalidJSONReturnsNil verifies the
// decode-failure branch: an unparseable summary yields nil, not a panic.
func TestAgentFetchPodNetworkInterfaceStats_InvalidJSONReturnsNil(t *testing.T) {
	server := newAgentKubeletStatsServer(t, "{not json", http.StatusOK)
	defer server.Close()
	client := newAgentRealClientset(t, server)

	stats := fetchPodNetworkInterfaceStats(context.Background(), client, "node-1", "tenant-1-ns1", "virt-launcher-abc12")
	if stats != nil {
		t.Errorf("invalid kubelet summary JSON must yield nil, got %+v", stats)
	}
}

// TestAgentFetchPodNetworkInterfaceStats_HTTPErrorReturnsNil verifies the
// transport-error branch: when the kubelet proxy endpoint is unavailable the
// function returns nil (the collector then skips the pod instead of failing
// the request).
func TestAgentFetchPodNetworkInterfaceStats_HTTPErrorReturnsNil(t *testing.T) {
	server := newAgentKubeletStatsServer(t, "{}", http.StatusInternalServerError)
	defer server.Close()
	client := newAgentRealClientset(t, server)

	stats := fetchPodNetworkInterfaceStats(context.Background(), client, "node-1", "tenant-1-ns1", "virt-launcher-abc12")
	if stats != nil {
		t.Errorf("kubelet endpoint failure must yield nil, got %+v", stats)
	}
}

// --- queryPodNetworkStats + handlePodNetworkStatsHTTP ---

// agentPodListJSON renders a PodList carrying the given pods.
func agentPodListJSON(pods ...corev1.Pod) string {
	list := corev1.PodList{TypeMeta: metav1.TypeMeta{Kind: "PodList", APIVersion: "v1"}, Items: pods}
	encoded, err := json.Marshal(list)
	if err != nil {
		panic(err)
	}
	return string(encoded)
}

// newPodNetworkStatsAPIServer stands up the fake cluster API server: it
// answers the label-scoped pod listing and (optionally) the kubelet node
// proxy summary. podsBySelector maps labelSelector -> pod list JSON; any
// listing not in the map gets an empty list. summaryBody/summaryStatus
// control the kubelet proxy response; when summaryBody is empty the proxy
// path 404s.
func newPodNetworkStatsAPIServer(t *testing.T, podsBySelector map[string]string, summaryBody string, summaryStatus int) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/v1/pods":
			if body, ok := podsBySelector[r.URL.Query().Get("labelSelector")]; ok {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(body))
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(agentPodListJSON()))
		case r.URL.Path == "/api/v1/nodes/node-1/proxy/stats/summary":
			if summaryBody == "" {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(summaryStatus)
			_, _ = w.Write([]byte(summaryBody))
		default:
			http.NotFound(w, r)
		}
	}))
}

// agentVirtLauncherPod is the pod every happy-path listing returns: labelled
// app=virt-launcher (classifyNetworkStatsComponent -> "kubevirt") and
// scheduled on node-1.
func agentVirtLauncherPod() corev1.Pod {
	return corev1.Pod{
		TypeMeta:   metav1.TypeMeta{Kind: "Pod", APIVersion: "v1"},
		ObjectMeta: metav1.ObjectMeta{Name: "virt-launcher-abc12", Namespace: "tenant-1-ns1", Labels: map[string]string{"app": "virt-launcher"}},
		Spec:       corev1.PodSpec{NodeName: "node-1"},
	}
}

// newPodNetworkStatsTestServer builds a Server whose k8sClient has exactly
// one cluster, "c1", served entirely by the given API server (real
// clientset, so the raw kubelet proxy fetch works).
func newPodNetworkStatsTestServer(t *testing.T, apiServer *httptest.Server) *Server {
	t.Helper()
	k8sClient, _ := k8s.NewMultiClusterClient("")
	k8sClient.SetRawConfig(&api.Config{
		CurrentContext: "c1",
		Contexts:       map[string]*api.Context{"c1": {Cluster: "c1", AuthInfo: "c1"}},
		Clusters:       map[string]*api.Cluster{"c1": {Server: apiServer.URL}},
		AuthInfos:      map[string]*api.AuthInfo{"c1": {}},
	})
	k8sClient.SetClient("c1", newAgentRealClientset(t, apiServer))
	return &Server{
		k8sClient:      k8sClient,
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}
}

// agentPodNetworkStatsResponse mirrors the handler's JSON response shape.
type agentPodNetworkStatsResponse struct {
	Stats  []podNetworkStats `json:"stats"`
	Source string            `json:"source"`
}

// TestAgentHandlePodNetworkStatsHTTP_OPTIONSPreflight verifies the CORS
// preflight arm: OPTIONS must answer 204 before any auth or cluster work.
func TestAgentHandlePodNetworkStatsHTTP_OPTIONSPreflight(t *testing.T) {
	s := newTestServer(t)
	req := httptest.NewRequest(http.MethodOptions, "/pod-network-stats", nil)
	req.Host = "localhost"
	rec := serveAndRecord(s.handlePodNetworkStatsHTTP, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("OPTIONS: got %d, want 204", rec.Code)
	}
}

// TestAgentHandlePodNetworkStatsHTTP_Unauthorized verifies the token gate: a
// GET without a Bearer token is rejected with 401 before any cluster work.
func TestAgentHandlePodNetworkStatsHTTP_Unauthorized(t *testing.T) {
	s := newTestServer(t, withToken("secret"))
	req := httptest.NewRequest(http.MethodGet, "/pod-network-stats", nil)
	req.Host = "localhost"
	rec := serveAndRecord(s.handlePodNetworkStatsHTTP, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("got %d, want 401", rec.Code)
	}
}

// TestAgentHandlePodNetworkStatsHTTP_NilK8sClient verifies the degraded
// fast path: with no k8s client the handler answers 200 with an empty stats
// list and source "agent" rather than erroring.
func TestAgentHandlePodNetworkStatsHTTP_NilK8sClient(t *testing.T) {
	s := newTestServer(t)
	s.k8sClient = nil
	req := httptest.NewRequest(http.MethodGet, "/pod-network-stats", nil)
	req.Host = "localhost"
	rec := serveAndRecord(s.handlePodNetworkStatsHTTP, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("got %d, want 200", rec.Code)
	}
	var resp agentPodNetworkStatsResponse
	if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if resp.Source != "agent" {
		t.Errorf("source: got %q, want %q", resp.Source, "agent")
	}
	if len(resp.Stats) != 0 {
		t.Errorf("nil client must yield empty stats, got %+v", resp.Stats)
	}
}

// TestAgentHandlePodNetworkStatsHTTP_K8sFanOut drives the full path: the
// handler lists pods across the multi-tenancy labels, classifies the
// virt-launcher pod, fetches its kubelet summary through the node proxy,
// and returns the parsed stats with source "agent".
func TestAgentHandlePodNetworkStatsHTTP_K8sFanOut(t *testing.T) {
	apiServer := newPodNetworkStatsAPIServer(t,
		map[string]string{"app=virt-launcher": agentPodListJSON(agentVirtLauncherPod())},
		agentKubeletSummaryJSON, http.StatusOK)
	defer apiServer.Close()
	s := newPodNetworkStatsTestServer(t, apiServer)

	req := httptest.NewRequest(http.MethodGet, "/pod-network-stats", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	rec := serveAndRecord(s.handlePodNetworkStatsHTTP, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("got %d, want 200. Body: %s", rec.Code, rec.Body.String())
	}

	var resp agentPodNetworkStatsResponse
	if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
		t.Fatalf("decode response: %v. Body: %s", err, rec.Body.String())
	}
	if resp.Source != "agent" {
		t.Errorf("source: got %q, want %q", resp.Source, "agent")
	}
	if len(resp.Stats) != 1 {
		t.Fatalf("only the classified pod must appear, got %d: %+v. Body: %s", len(resp.Stats), resp.Stats, rec.Body.String())
	}
	stat := resp.Stats[0]
	if stat.PodName != "virt-launcher-abc12" || stat.Namespace != "tenant-1-ns1" {
		t.Errorf("pod identity: got %s/%s, want virt-launcher-abc12/tenant-1-ns1", stat.Namespace, stat.PodName)
	}
	if stat.Component != "kubevirt" {
		t.Errorf("classifyNetworkStatsComponent must map app=virt-launcher to kubevirt, got %q", stat.Component)
	}
	if len(stat.Interfaces) != 2 {
		t.Fatalf("both interfaces must be returned, got %d: %+v", len(stat.Interfaces), stat.Interfaces)
	}
	if got := stat.Interfaces[0].RxBytesPerSec; got != 153600/podNetworkStatsPollIntervalSec {
		t.Errorf("eth0 rx rate: got %d, want %d", got, 153600/podNetworkStatsPollIntervalSec)
	}
}

// TestAgentQueryPodNetworkStats_ListForbiddenSkipsLabel verifies the
// 401/403 branch: a permission-denied pod list is skipped silently instead
// of failing the whole collection. The collection returns nothing.
func TestAgentQueryPodNetworkStats_ListForbiddenSkipsLabel(t *testing.T) {
	forbidden := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/pods" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte(`{"kind":"Status","apiVersion":"v1","status":"Failure","message":"pods is forbidden","reason":"Forbidden","code":403}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer forbidden.Close()
	s := newPodNetworkStatsTestServer(t, forbidden)

	stats := s.queryPodNetworkStats(context.Background(), "c1")
	if len(stats) != 0 {
		t.Errorf("403 pod listing must be skipped silently, got %+v", stats)
	}
}

// TestAgentQueryPodNetworkStats_ListErrorOutsideSkipSetStillSucceeds
// verifies the non-401/403 list failure branch: a 500 from the API server is
// logged and skipped per label, and the collection still returns whatever
// the other labels produced (here: nothing).
func TestAgentQueryPodNetworkStats_ListErrorOutsideSkipSetStillSucceeds(t *testing.T) {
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
	s := newPodNetworkStatsTestServer(t, apiServer)

	stats := s.queryPodNetworkStats(context.Background(), "c1")
	if len(stats) != 0 {
		t.Errorf("a 500 pod listing must not fail the collection, got %+v", stats)
	}
}

// TestAgentQueryPodNetworkStats_PodWithoutNodeIsSkipped verifies the
// NodeName gate: an unscheduled pod (NodeName "") never reaches the kubelet
// fetch, so the collection is empty rather than erroring.
func TestAgentQueryPodNetworkStats_PodWithoutNodeIsSkipped(t *testing.T) {
	pod := agentVirtLauncherPod()
	pod.Spec.NodeName = ""
	apiServer := newPodNetworkStatsAPIServer(t,
		map[string]string{"app=virt-launcher": agentPodListJSON(pod)},
		"", http.StatusOK)
	defer apiServer.Close()
	s := newPodNetworkStatsTestServer(t, apiServer)

	stats := s.queryPodNetworkStats(context.Background(), "c1")
	if len(stats) != 0 {
		t.Errorf("a pod with no node must be skipped, not fetched, got %+v", stats)
	}
}

// TestAgentQueryPodNetworkStats_KubeletUnavailableSkipsPod verifies the
// node-proxy degradation path: a pod that is classified and scheduled but
// whose kubelet summary cannot be fetched (proxy 404) is dropped from the
// collection instead of failing it, matching the backend contract.
func TestAgentQueryPodNetworkStats_KubeletUnavailableSkipsPod(t *testing.T) {
	apiServer := newPodNetworkStatsAPIServer(t,
		map[string]string{"app=virt-launcher": agentPodListJSON(agentVirtLauncherPod())},
		"", http.StatusOK)
	defer apiServer.Close()
	s := newPodNetworkStatsTestServer(t, apiServer)

	stats := s.queryPodNetworkStats(context.Background(), "c1")
	if len(stats) != 0 {
		t.Errorf("an unavailable kubelet endpoint must drop the pod, got %+v", stats)
	}
}

// TestAgentQueryPodNetworkStats_UnknownClusterReturnsEmpty verifies the
// GetClient-failure arm: a cluster name with no injected client yields an
// empty collection (logged at debug), not an error.
func TestAgentQueryPodNetworkStats_UnknownClusterReturnsEmpty(t *testing.T) {
	apiServer := newPodNetworkStatsAPIServer(t, nil, "", http.StatusOK)
	defer apiServer.Close()
	s := newPodNetworkStatsTestServer(t, apiServer)

	stats := s.queryPodNetworkStats(context.Background(), "no-such-cluster")
	if len(stats) != 0 {
		t.Errorf("an unknown cluster must yield empty stats, got %+v", stats)
	}
}

// TestAgentHandlePodNetworkStatsHTTP_ConcurrencyCapIsBounded is a smoke
// assertion that the fan-out semaphore constant stays within a sane range:
// it must be positive (a zero cap would deadlock every request when a
// cluster is present) and small enough not to stampede kubelets.
func TestAgentHandlePodNetworkStatsHTTP_ConcurrencyCapIsBounded(t *testing.T) {
	if podNetworkStatsConcurrency <= 0 {
		t.Fatalf("podNetworkStatsConcurrency must be positive, got %d", podNetworkStatsConcurrency)
	}
	if podNetworkStatsConcurrency > 128 {
		t.Fatalf("podNetworkStatsConcurrency stampedes kubelets at %d, keep it <= 128", podNetworkStatsConcurrency)
	}
}
