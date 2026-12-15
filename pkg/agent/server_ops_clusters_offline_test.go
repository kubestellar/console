package agent

// Offline coverage for the local-cluster and vCluster kc-agent handlers
// (issue #25872): handleLocalClusters (DELETE arm), handleLocalClusterLifecycle,
// handleVClusterList, handleVClusterCreate, handleVClusterConnect,
// handleVClusterDisconnect and handleVClusterDelete had 0% CI coverage —
// the existing tests only reach handleLocalClusters' GET arm
// (TestServer_HandleLocalClusters_List).
//
// The handlers shell out through PATH-resolved binaries (vcluster, kubectl,
// kind, k3d, minikube), so fake scripts on a temp PATH drive the full
// request path offline — the technique TestServer_HandleVClusterCheck
// established (#22615) and the gitops/helm offline suites refined (#25743).
// The DNS-1123 name/namespace validation (#7171) and the token/method/CORS
// boundary are exercised by the security-boundary tables, whose arms all
// return before any subprocess runs.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kubestellar/console/pkg/agent/kube"
)

// vclusterShimCallMarker separates recorded argv lines per invocation so a
// multi-step flow (create-then-connect, list-then-delete-context) can be
// asserted call by call instead of only through whichever call ran last.
const vclusterShimCallMarker = "__CALL__"

// vclusterShims installs fake vcluster, kubectl, kind, k3d and minikube
// scripts on a temp PATH and returns readers for their recorded argv.
//
// Every shim appends its argv (one argument per line, then the call marker)
// to <dir>/<tool>-args and exits 0, except vcluster list which prints a JSON
// instance list (so handleVClusterList parses real output and
// DisconnectVCluster can resolve the kubeconfig context from it, #7921).
func vclusterShims(t *testing.T) (readLast func(tool string) []string, readAll func(tool string) [][]string) {
	t.Helper()
	dir := t.TempDir()

	record := `printf '%s\n' "$@" >> "$(dirname "$0")/RECORD"
echo '` + vclusterShimCallMarker + `' >> "$(dirname "$0")/RECORD"
`
	record = strings.ReplaceAll(record, "RECORD", `"$(basename "$0")-args"`)

	writeTestShim(t, dir, "vcluster", "#!/bin/sh\n"+record+`if [ "$1" = "list" ]; then
  printf '[{"name":"dev-tenant","namespace":"vcluster","status":"Running","connected":true,"context":"vcluster_dev-tenant_vcluster"},{"name":"staging","namespace":"vcluster","status":"Running","connected":false,"context":""}]'
fi
exit 0
`)
	writeTestShim(t, dir, "kubectl", "#!/bin/sh\n"+record+"exit 0\n")
	writeTestShim(t, dir, "kind", "#!/bin/sh\n"+record+"exit 0\n")
	writeTestShim(t, dir, "k3d", "#!/bin/sh\n"+record+"exit 0\n")
	writeTestShim(t, dir, "minikube", "#!/bin/sh\n"+record+"exit 0\n")

	origPath := os.Getenv("PATH")
	t.Setenv("PATH", dir+string(os.PathListSeparator)+origPath)

	parseCalls := func(tool string) [][]string {
		t.Helper()
		raw, err := os.ReadFile(filepath.Join(dir, tool+"-args"))
		if err != nil {
			t.Fatalf("fake %s did not record argv: %v", tool, err)
		}
		var calls [][]string
		var current []string
		for _, line := range strings.Split(string(raw), "\n") {
			switch line {
			case vclusterShimCallMarker:
				if len(current) > 0 {
					calls = append(calls, current)
					current = nil
				}
			case "":
			default:
				current = append(current, line)
			}
		}
		if len(calls) == 0 {
			t.Fatalf("fake %s recorded no complete call: %q", tool, string(raw))
		}
		return calls
	}

	readLast = func(tool string) []string {
		t.Helper()
		calls := parseCalls(tool)
		return calls[len(calls)-1]
	}
	readAll = parseCalls
	return readLast, readAll
}

// writeTestShim writes an executable shell script named name into dir.
func writeTestShim(t *testing.T, dir, name, script string) {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatalf("failed to write shim %s: %v", name, err)
	}
}

// newVClusterTestServer builds a Server whose localClusters manager is backed
// by the PATH shims, installing the shims exactly once per test (t.Setenv
// panics on a second call in the same test). The argv readers for the
// installed shims are returned alongside the server.
func newVClusterTestServer(t *testing.T) (*Server, func(tool string) []string, func(tool string) [][]string) {
	t.Helper()
	readLast, readAll := vclusterShims(t)
	return &Server{
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
		localClusters:  kube.NewLocalClusterManager(nil),
	}, readLast, readAll
}

// callHandler invokes one of the local-cluster handlers with the given
// method, path and body, carrying the bearer token when withToken is set.
func callHandler(t *testing.T, s *Server, handler http.HandlerFunc, method, path, body string, withToken bool) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Host = "localhost"
	if withToken {
		req.Header.Set("Authorization", "Bearer test-token")
	}
	w := httptest.NewRecorder()
	handler(w, req)
	return w
}

// TestVClusterHandlers_SecurityBoundary covers the pre-subprocess request
// validation of the vCluster and lifecycle handlers: every arm returns before
// any exec, so no PATH shim is needed (pattern:
// TestGitopsHandlers_SecurityBoundary). Arms past the auth gate carry the
// valid token so the method/JSON/name validation is what is asserted.
func TestVClusterHandlers_SecurityBoundary(t *testing.T) {
	const validToken = "secret123"
	s := &Server{
		agentToken:     validToken,
		allowedOrigins: []string{"*"},
	}

	tests := []struct {
		name         string
		handler      http.HandlerFunc
		method       string
		path         string
		body         string
		token        string // "", "valid" or "wrong"
		expectedCode int
	}{
		// handleVClusterList (GET)
		{name: "list OPTIONS preflight", handler: s.handleVClusterList, method: http.MethodOptions, path: "/vcluster/list", token: "", expectedCode: http.StatusNoContent},
		{name: "list missing token", handler: s.handleVClusterList, method: http.MethodGet, path: "/vcluster/list", token: "", expectedCode: http.StatusUnauthorized},
		{name: "list wrong token", handler: s.handleVClusterList, method: http.MethodGet, path: "/vcluster/list", token: "wrong", expectedCode: http.StatusUnauthorized},

		// handleVClusterCreate (POST-only)
		{name: "create OPTIONS preflight", handler: s.handleVClusterCreate, method: http.MethodOptions, path: "/vcluster/create", token: "", expectedCode: http.StatusNoContent},
		{name: "create missing token", handler: s.handleVClusterCreate, method: http.MethodPost, path: "/vcluster/create", body: `{}`, token: "", expectedCode: http.StatusUnauthorized},
		{name: "create wrong token", handler: s.handleVClusterCreate, method: http.MethodPost, path: "/vcluster/create", body: `{}`, token: "wrong", expectedCode: http.StatusUnauthorized},
		{name: "create GET not allowed", handler: s.handleVClusterCreate, method: http.MethodGet, path: "/vcluster/create", token: "valid", expectedCode: http.StatusMethodNotAllowed},
		{name: "create invalid JSON", handler: s.handleVClusterCreate, method: http.MethodPost, path: "/vcluster/create", body: `{bad-json`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "create missing fields", handler: s.handleVClusterCreate, method: http.MethodPost, path: "/vcluster/create", body: `{}`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "create invalid vcluster name", handler: s.handleVClusterCreate, method: http.MethodPost, path: "/vcluster/create", body: `{"name":"Bad_Name","namespace":"vcluster"}`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "create flag injection in name", handler: s.handleVClusterCreate, method: http.MethodPost, path: "/vcluster/create", body: `{"name":"--kubeconfig=/etc/passwd","namespace":"vcluster"}`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "create invalid namespace", handler: s.handleVClusterCreate, method: http.MethodPost, path: "/vcluster/create", body: `{"name":"dev","namespace":"ns;rm -rf"}`, token: "valid", expectedCode: http.StatusBadRequest},

		// handleVClusterConnect (POST-only)
		{name: "connect missing token", handler: s.handleVClusterConnect, method: http.MethodPost, path: "/vcluster/connect", body: `{}`, token: "", expectedCode: http.StatusUnauthorized},
		{name: "connect GET not allowed", handler: s.handleVClusterConnect, method: http.MethodGet, path: "/vcluster/connect", token: "valid", expectedCode: http.StatusMethodNotAllowed},
		{name: "connect missing fields", handler: s.handleVClusterConnect, method: http.MethodPost, path: "/vcluster/connect", body: `{}`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "connect invalid vcluster name", handler: s.handleVClusterConnect, method: http.MethodPost, path: "/vcluster/connect", body: `{"name":"bad name","namespace":"vcluster"}`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "connect invalid namespace", handler: s.handleVClusterConnect, method: http.MethodPost, path: "/vcluster/connect", body: `{"name":"dev","namespace":"-leading"}`, token: "valid", expectedCode: http.StatusBadRequest},

		// handleVClusterDisconnect (POST-only)
		{name: "disconnect missing token", handler: s.handleVClusterDisconnect, method: http.MethodPost, path: "/vcluster/disconnect", body: `{}`, token: "", expectedCode: http.StatusUnauthorized},
		{name: "disconnect invalid JSON", handler: s.handleVClusterDisconnect, method: http.MethodPost, path: "/vcluster/disconnect", body: `{bad`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "disconnect invalid namespace", handler: s.handleVClusterDisconnect, method: http.MethodPost, path: "/vcluster/disconnect", body: `{"name":"dev","namespace":"--flag"}`, token: "valid", expectedCode: http.StatusBadRequest},

		// handleVClusterDelete (POST-only)
		{name: "delete OPTIONS preflight", handler: s.handleVClusterDelete, method: http.MethodOptions, path: "/vcluster/delete", token: "", expectedCode: http.StatusNoContent},
		{name: "delete missing token", handler: s.handleVClusterDelete, method: http.MethodPost, path: "/vcluster/delete", body: `{}`, token: "", expectedCode: http.StatusUnauthorized},
		{name: "delete GET not allowed", handler: s.handleVClusterDelete, method: http.MethodGet, path: "/vcluster/delete", token: "valid", expectedCode: http.StatusMethodNotAllowed},
		{name: "delete missing fields", handler: s.handleVClusterDelete, method: http.MethodPost, path: "/vcluster/delete", body: `{}`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "delete invalid vcluster name", handler: s.handleVClusterDelete, method: http.MethodPost, path: "/vcluster/delete", body: `{"name":"bad/name","namespace":"vcluster"}`, token: "valid", expectedCode: http.StatusBadRequest},

		// handleLocalClusterLifecycle (POST-only)
		{name: "lifecycle OPTIONS preflight", handler: s.handleLocalClusterLifecycle, method: http.MethodOptions, path: "/local-cluster-lifecycle", token: "", expectedCode: http.StatusNoContent},
		{name: "lifecycle missing token", handler: s.handleLocalClusterLifecycle, method: http.MethodPost, path: "/local-cluster-lifecycle", body: `{}`, token: "", expectedCode: http.StatusUnauthorized},
		{name: "lifecycle GET not allowed", handler: s.handleLocalClusterLifecycle, method: http.MethodGet, path: "/local-cluster-lifecycle", token: "valid", expectedCode: http.StatusMethodNotAllowed},
		{name: "lifecycle invalid JSON", handler: s.handleLocalClusterLifecycle, method: http.MethodPost, path: "/local-cluster-lifecycle", body: `{bad`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "lifecycle missing fields", handler: s.handleLocalClusterLifecycle, method: http.MethodPost, path: "/local-cluster-lifecycle", body: `{}`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "lifecycle invalid cluster name", handler: s.handleLocalClusterLifecycle, method: http.MethodPost, path: "/local-cluster-lifecycle", body: `{"tool":"kind","name":"Bad_Name","action":"start"}`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "lifecycle invalid action", handler: s.handleLocalClusterLifecycle, method: http.MethodPost, path: "/local-cluster-lifecycle", body: `{"tool":"kind","name":"dev","action":"destroy"}`, token: "valid", expectedCode: http.StatusBadRequest},

		// handleLocalClusters (POST/DELETE validation arms)
		{name: "clusters POST missing token", handler: s.handleLocalClusters, method: http.MethodPost, path: "/local-clusters", body: `{}`, token: "", expectedCode: http.StatusUnauthorized},
		{name: "clusters POST invalid JSON", handler: s.handleLocalClusters, method: http.MethodPost, path: "/local-clusters", body: `{bad`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "clusters POST missing fields", handler: s.handleLocalClusters, method: http.MethodPost, path: "/local-clusters", body: `{}`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "clusters POST invalid name", handler: s.handleLocalClusters, method: http.MethodPost, path: "/local-clusters", body: `{"tool":"kind","name":"bad name"}`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "clusters DELETE missing params", handler: s.handleLocalClusters, method: http.MethodDelete, path: "/local-clusters", token: "valid", expectedCode: http.StatusBadRequest},
		{name: "clusters DELETE invalid name", handler: s.handleLocalClusters, method: http.MethodDelete, path: "/local-clusters?tool=kind&name=-leading", token: "valid", expectedCode: http.StatusBadRequest},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, tt.path, strings.NewReader(tt.body))
			req.Host = "localhost"
			switch tt.token {
			case "valid":
				req.Header.Set("Authorization", "Bearer "+validToken)
			case "wrong":
				req.Header.Set("Authorization", "Bearer wrong-token")
			}
			w := httptest.NewRecorder()
			tt.handler(w, req)
			if w.Code != tt.expectedCode {
				t.Errorf("expected status %d, got %d. Body: %s", tt.expectedCode, w.Code, w.Body.String())
			}
		})
	}
}

// TestVClusterHandlers_OfflineList drives handleVClusterList end to end
// through the fake vcluster binary: the JSON instances the shim prints must
// reach the response as the vclusters array.
func TestVClusterHandlers_OfflineList(t *testing.T) {
	s, _, _ := newVClusterTestServer(t)

	w := callHandler(t, s, s.handleVClusterList, http.MethodGet, "/vcluster/list", "", true)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}

	var resp struct {
		VClusters []struct {
			Name      string `json:"name"`
			Namespace string `json:"namespace"`
			Status    string `json:"status"`
			Connected bool   `json:"connected"`
			Context   string `json:"context"`
		} `json:"vclusters"`
	}
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}
	if len(resp.VClusters) != 2 {
		t.Fatalf("expected 2 vcluster instances from the shim's list output, got %d", len(resp.VClusters))
	}
	first := resp.VClusters[0]
	if first.Name != "dev-tenant" || first.Namespace != "vcluster" || first.Status != "Running" {
		t.Errorf("unexpected first instance: %+v", first)
	}
	if !first.Connected || first.Context != "vcluster_dev-tenant_vcluster" {
		t.Errorf("expected first instance connected with context, got %+v", first)
	}
}

// TestVClusterHandlers_OfflineConnectAndDisconnect drives the connect and
// disconnect handlers through the fake binaries. The disconnect path is the
// #7921 fix: DisconnectVCluster lists instances to find the target's
// kubeconfig context, then runs kubectl config delete-context on that exact
// entry — the argv must carry the context resolved from the list output,
// not the vcluster name.
func TestVClusterHandlers_OfflineConnectAndDisconnect(t *testing.T) {
	s, readLast, _ := newVClusterTestServer(t)

	t.Run("connect success", func(t *testing.T) {
		w := callHandler(t, s, s.handleVClusterConnect, http.MethodPost, "/vcluster/connect",
			`{"name":"dev-tenant","namespace":"vcluster"}`, true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp map[string]interface{}
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if resp["status"] != "connected" {
			t.Errorf("expected status=connected, got %v", resp["status"])
		}
		args := readLast("vcluster")
		if len(args) < 4 || args[0] != "connect" || args[1] != "dev-tenant" {
			t.Errorf("unexpected vcluster connect argv: %v", args)
		}
		hasNamespace := false
		for i, a := range args {
			if a == "-n" && i+1 < len(args) && args[i+1] == "vcluster" {
				hasNamespace = true
			}
		}
		if !hasNamespace {
			t.Errorf("expected -n vcluster in connect argv: %v", args)
		}
	})

	t.Run("disconnect success resolves context from list output", func(t *testing.T) {
		w := callHandler(t, s, s.handleVClusterDisconnect, http.MethodPost, "/vcluster/disconnect",
			`{"name":"dev-tenant","namespace":"vcluster"}`, true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		// The kubectl argv must delete the kubeconfig context the vcluster
		// list output named, not the vcluster name (#7921).
		args := readLast("kubectl")
		found := false
		for i, a := range args {
			if a == "delete-context" && i+1 < len(args) {
				if args[i+1] != "vcluster_dev-tenant_vcluster" {
					t.Errorf("delete-context argv = %q; want the context resolved from vcluster list output", args[i+1])
				}
				found = true
			}
		}
		if !found {
			t.Errorf("no delete-context call recorded; kubectl argv: %v", args)
		}
	})
}

// TestVClusterHandlers_OfflineCreateAndDelete drives the background-async
// create/delete handlers: both return an immediate ack (200 with a status
// field), and the background goroutine runs the fake binaries. Waiting on the
// handler's clusterOpsWG keeps the argv assertions deterministic. The create
// flow must run both the create call and the follow-up connect that makes
// the instance immediately usable.
func TestVClusterHandlers_OfflineCreateAndDelete(t *testing.T) {
	s, _, readAll := newVClusterTestServer(t)

	t.Run("create returns immediate ack, creates then connects", func(t *testing.T) {
		w := callHandler(t, s, s.handleVClusterCreate, http.MethodPost, "/vcluster/create",
			`{"name":"dev-tenant","namespace":"vcluster"}`, true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp map[string]interface{}
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if resp["status"] != "creating" {
			t.Errorf("expected status=creating, got %v", resp["status"])
		}

		s.clusterOpsWG.Wait()
		calls := readAll("vcluster")
		if len(calls) < 2 {
			t.Fatalf("expected create + connect calls, got %d: %v", len(calls), calls)
		}
		create := calls[0]
		if create[0] != "create" || create[1] != "dev-tenant" {
			t.Errorf("unexpected vcluster create argv: %v", create)
		}
		connect := calls[1]
		if connect[0] != "connect" || connect[1] != "dev-tenant" {
			t.Errorf("unexpected follow-up connect argv: %v", connect)
		}
	})

	t.Run("delete returns immediate ack and runs vcluster delete", func(t *testing.T) {
		w := callHandler(t, s, s.handleVClusterDelete, http.MethodPost, "/vcluster/delete",
			`{"name":"dev-tenant","namespace":"vcluster"}`, true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp map[string]interface{}
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if resp["status"] != "deleting" {
			t.Errorf("expected status=deleting, got %v", resp["status"])
		}

		s.clusterOpsWG.Wait()
		args := readAll("vcluster")
		last := args[len(args)-1]
		if last[0] != "delete" || last[1] != "dev-tenant" {
			t.Errorf("unexpected vcluster delete argv: %v", last)
		}
	})
}

// TestLocalClusterHandlers_OfflineLifecycleAndDelete drives
// handleLocalClusterLifecycle (start/stop) and the DELETE arm of
// handleLocalClusters through the fake binaries.
func TestLocalClusterHandlers_OfflineLifecycleAndDelete(t *testing.T) {
	s, readLast, _ := newVClusterTestServer(t)

	t.Run("lifecycle start dispatches to the tool", func(t *testing.T) {
		w := callHandler(t, s, s.handleLocalClusterLifecycle, http.MethodPost, "/local-cluster-lifecycle",
			`{"tool":"k3d","name":"dev","action":"start"}`, true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		s.clusterOpsWG.Wait()
		args := readLast("k3d")
		if len(args) < 3 || args[0] != "cluster" || args[1] != "start" || args[2] != "dev" {
			t.Errorf("unexpected k3d start argv: %v", args)
		}
	})

	t.Run("lifecycle stop dispatches to the tool", func(t *testing.T) {
		w := callHandler(t, s, s.handleLocalClusterLifecycle, http.MethodPost, "/local-cluster-lifecycle",
			`{"tool":"minikube","name":"dev","action":"stop"}`, true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		s.clusterOpsWG.Wait()
		args := readLast("minikube")
		if len(args) < 3 || args[0] != "stop" || args[1] != "--profile" || args[2] != "dev" {
			t.Errorf("unexpected minikube stop argv: %v", args)
		}
	})

	t.Run("clusters DELETE runs the tool's delete", func(t *testing.T) {
		w := callHandler(t, s, s.handleLocalClusters, http.MethodDelete,
			"/local-clusters?tool=kind&name=dev", "", true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp map[string]interface{}
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if resp["status"] != "deleting" {
			t.Errorf("expected status=deleting, got %v", resp["status"])
		}
		s.clusterOpsWG.Wait()
		args := readLast("kind")
		if len(args) < 3 || args[0] != "delete" || args[1] != "cluster" {
			t.Errorf("unexpected kind delete argv: %v", args)
		}
		hasName := false
		for i, a := range args {
			if a == "--name" && i+1 < len(args) && args[i+1] == "dev" {
				hasName = true
			}
		}
		if !hasName {
			t.Errorf("expected --name dev in kind delete argv: %v", args)
		}
	})
}

// TestVClusterHandlers_ConnectFailureSurfaces500 pins the error arm of
// handleVClusterConnect: a failing binary must surface as a 500 with the
// sanitized error, not a silent success. The failing shim is the ONLY thing
// on the PATH prefix so the arm needs no other fake binary.
func TestVClusterHandlers_ConnectFailureSurfaces500(t *testing.T) {
	failDir := t.TempDir()
	writeTestShim(t, failDir, "vcluster", "#!/bin/sh\nif [ \"$1\" = \"connect\" ]; then echo 'connect refused' >&2; exit 1; fi\nexit 0\n")
	origPath := os.Getenv("PATH")
	t.Setenv("PATH", failDir+string(os.PathListSeparator)+origPath)

	s := &Server{
		agentToken:     "test-token",
		allowedOrigins: []string{"*"},
		localClusters:  kube.NewLocalClusterManager(nil),
	}

	w := callHandler(t, s, s.handleVClusterConnect, http.MethodPost, "/vcluster/connect",
		`{"name":"dev-tenant","namespace":"vcluster"}`, true)
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 for a failing vcluster binary, got %d. Body: %s", w.Code, w.Body.String())
	}
}

// TestLocalClusterBroadcast_NoClientsIsSafe pins that the broadcast calls the
// handlers make never panic when no WebSocket client is connected (the nil
// clients map is the zero-value Server state they run with here).
func TestLocalClusterBroadcast_NoClientsIsSafe(t *testing.T) {
	s, _, _ := newVClusterTestServer(t)
	s.clientsMux.Lock()
	s.clients = nil
	s.clientsMux.Unlock()

	w := callHandler(t, s, s.handleVClusterConnect, http.MethodPost, "/vcluster/connect",
		`{"name":"dev-tenant","namespace":"vcluster"}`, true)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}
}
