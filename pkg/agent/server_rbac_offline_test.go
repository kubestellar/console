package agent

// Offline coverage for the kc-agent RBAC permissions handlers (issue #25872):
// handleCanIHTTP (17.2% — only the OPTIONS preflight arm was tested),
// handleClusterPermissionsHTTP (0%) and handlePermissionsSummaryHTTP (0%).
//
// These handlers run SelfSubjectAccessReviews through k8s.MultiClusterClient
// under the caller's kubeconfig — the #8185 fix that made displayed
// permissions reflect the caller instead of the pod ServiceAccount. The
// request validation, the SSAR allow/deny contract and the response shapes
// had no regression test.
//
// The k8s package exposes test seams (SetRawConfig, SetClient) and the fake
// clientset's PrependReactor serves SelfSubjectAccessReview responses — the
// pattern pkg/k8s/rbac_extra_test.go (TestGetAllClusterPermissions) and
// pkg/agent/server_cilium_test.go already establish.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/kubestellar/console/pkg/k8s"
	authv1 "k8s.io/api/authorization/v1"
	"k8s.io/apimachinery/pkg/runtime"
	fakek8s "k8s.io/client-go/kubernetes/fake"
	k8stesting "k8s.io/client-go/testing"
	"k8s.io/client-go/tools/clientcmd/api"
)

// newPermissionsHandlerTestServer builds a Server whose k8sClient has two kubeconfig
// contexts (c1, c2), each backed by a fake clientset that answers every
// SelfSubjectAccessReview with the given allowed flag.
func newPermissionsHandlerTestServer(t *testing.T, c1Allowed, c2Allowed bool) *Server {
	t.Helper()

	k8sClient, err := k8s.NewMultiClusterClient("")
	if err != nil {
		t.Fatalf("NewMultiClusterClient: %v", err)
	}
	k8sClient.SetRawConfig(&api.Config{
		Clusters: map[string]*api.Cluster{
			"cl1": {Server: "https://c1.example.invalid"},
			"cl2": {Server: "https://c2.example.invalid"},
		},
		Contexts: map[string]*api.Context{
			"c1": {Cluster: "cl1"},
			"c2": {Cluster: "cl2"},
		},
	})

	fakeWithSSAR := func(allowed bool) *fakek8s.Clientset {
		cs := fakek8s.NewSimpleClientset()
		cs.PrependReactor("create", "selfsubjectaccessreviews", func(action k8stesting.Action) (bool, runtime.Object, error) {
			return true, &authv1.SelfSubjectAccessReview{
				Status: authv1.SubjectAccessReviewStatus{Allowed: allowed},
			}, nil
		})
		return cs
	}
	k8sClient.SetClient("c1", fakeWithSSAR(c1Allowed))
	k8sClient.SetClient("c2", fakeWithSSAR(c2Allowed))

	return &Server{
		agentToken:     "test-token",
		allowedOrigins: []string{"*"},
		k8sClient:      k8sClient,
	}
}

// callPermissionsHandler invokes one of the RBAC handlers with the given method, path and
// body, carrying the bearer token when withToken is set.
func callPermissionsHandler(t *testing.T, s *Server, handler http.HandlerFunc, method, path, body string, withToken bool) *httptest.ResponseRecorder {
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

// TestRBACHandlers_SecurityBoundary covers the pre-SSAR validation of all
// three handlers: every arm returns before any clientset call. Two servers
// share the table: the bare one has a nil k8sClient and pins the 503
// no-client arms, and the faked one carries a client because
// handleCanIHTTP checks the nil-client guard (503) before it decodes the
// request body, so the body-validation arms need a client for the 400s to
// be reachable.
func TestRBACHandlers_SecurityBoundary(t *testing.T) {
	const validToken = "secret123"
	s := &Server{
		agentToken:     validToken,
		allowedOrigins: []string{"*"},
	}
	sWithClient := newPermissionsHandlerTestServer(t, true, false)
	sWithClient.agentToken = validToken

	tests := []struct {
		name         string
		handler      http.HandlerFunc
		method       string
		path         string
		body         string
		token        string // "", "valid" or "wrong"
		expectedCode int
	}{
		// handleCanIHTTP (POST)
		{name: "can-i OPTIONS preflight", handler: s.handleCanIHTTP, method: http.MethodOptions, path: "/rbac/can-i", token: "", expectedCode: http.StatusOK},
		{name: "can-i missing token", handler: s.handleCanIHTTP, method: http.MethodPost, path: "/rbac/can-i", body: `{}`, token: "", expectedCode: http.StatusUnauthorized},
		{name: "can-i GET not allowed", handler: s.handleCanIHTTP, method: http.MethodGet, path: "/rbac/can-i", token: "valid", expectedCode: http.StatusMethodNotAllowed},
		{name: "can-i invalid JSON", handler: sWithClient.handleCanIHTTP, method: http.MethodPost, path: "/rbac/can-i", body: `{bad`, token: "valid", expectedCode: http.StatusBadRequest},
		{name: "can-i missing required fields", handler: sWithClient.handleCanIHTTP, method: http.MethodPost, path: "/rbac/can-i", body: `{}`, token: "valid", expectedCode: http.StatusBadRequest},

		// handleClusterPermissionsHTTP (GET)
		{name: "permissions OPTIONS preflight", handler: s.handleClusterPermissionsHTTP, method: http.MethodOptions, path: "/rbac/permissions", token: "", expectedCode: http.StatusOK},
		{name: "permissions missing token", handler: s.handleClusterPermissionsHTTP, method: http.MethodGet, path: "/rbac/permissions", token: "", expectedCode: http.StatusUnauthorized},
		{name: "permissions POST not allowed", handler: s.handleClusterPermissionsHTTP, method: http.MethodPost, path: "/rbac/permissions", token: "valid", expectedCode: http.StatusMethodNotAllowed},
		{name: "permissions no k8s client", handler: s.handleClusterPermissionsHTTP, method: http.MethodGet, path: "/rbac/permissions", token: "valid", expectedCode: http.StatusServiceUnavailable},

		// handlePermissionsSummaryHTTP (GET)
		{name: "summary OPTIONS preflight", handler: s.handlePermissionsSummaryHTTP, method: http.MethodOptions, path: "/permissions/summary", token: "", expectedCode: http.StatusOK},
		{name: "summary missing token", handler: s.handlePermissionsSummaryHTTP, method: http.MethodGet, path: "/permissions/summary", token: "", expectedCode: http.StatusUnauthorized},
		{name: "summary POST not allowed", handler: s.handlePermissionsSummaryHTTP, method: http.MethodPost, path: "/permissions/summary", token: "valid", expectedCode: http.StatusMethodNotAllowed},
		{name: "summary no k8s client", handler: s.handlePermissionsSummaryHTTP, method: http.MethodGet, path: "/permissions/summary", token: "valid", expectedCode: http.StatusServiceUnavailable},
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

// TestHandleCanIHTTP_SSARContract drives handleCanIHTTP end to end against a
// fake clientset: the SelfSubjectAccessReview verdict must reach the response
// as allowed=true/false — the contract useCanI() in the frontend gates on.
func TestHandleCanIHTTP_SSARContract(t *testing.T) {
	t.Run("allowed review returns allowed=true", func(t *testing.T) {
		s := newPermissionsHandlerTestServer(t, true, false)
		w := callPermissionsHandler(t, s, s.handleCanIHTTP, http.MethodPost, "/rbac/can-i",
			`{"cluster":"c1","verb":"get","resource":"pods","namespace":"default"}`, true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp struct {
			Allowed bool `json:"allowed"`
		}
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if !resp.Allowed {
			t.Error("expected allowed=true when the SSAR allows the verb")
		}
	})

	t.Run("denied review returns allowed=false", func(t *testing.T) {
		s := newPermissionsHandlerTestServer(t, true, false)
		w := callPermissionsHandler(t, s, s.handleCanIHTTP, http.MethodPost, "/rbac/can-i",
			`{"cluster":"c2","verb":"delete","resource":"deployments"}`, true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp struct {
			Allowed bool `json:"allowed"`
		}
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if resp.Allowed {
			t.Error("expected allowed=false when the SSAR denies the verb")
		}
	})

	t.Run("unknown cluster surfaces 500", func(t *testing.T) {
		s := newPermissionsHandlerTestServer(t, true, false)
		w := callPermissionsHandler(t, s, s.handleCanIHTTP, http.MethodPost, "/rbac/can-i",
			`{"cluster":"no-such-context","verb":"get","resource":"pods"}`, true)
		if w.Code != http.StatusInternalServerError {
			t.Fatalf("expected 500 for an unresolvable cluster context, got %d. Body: %s", w.Code, w.Body.String())
		}
	})
}

// TestHandleClusterPermissionsHTTP drives both arms of the permissions
// handler: the single-cluster arm (?cluster=c1) and the all-clusters fan-out.
// The per-cluster permissions come from SSAR verdicts, so an allowed fake
// reports the admin-ish flags true and a denied fake reports them false.
func TestHandleClusterPermissionsHTTP(t *testing.T) {
	t.Run("single cluster arm", func(t *testing.T) {
		s := newPermissionsHandlerTestServer(t, true, false)
		w := callPermissionsHandler(t, s, s.handleClusterPermissionsHTTP, http.MethodGet, "/rbac/permissions?cluster=c1", "", true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp struct {
			Cluster        string `json:"cluster"`
			IsClusterAdmin bool   `json:"isClusterAdmin"`
			CanViewSecrets bool   `json:"canViewSecrets"`
		}
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if resp.Cluster != "c1" {
			t.Errorf("expected cluster=c1, got %q", resp.Cluster)
		}
		if !resp.IsClusterAdmin || !resp.CanViewSecrets {
			t.Errorf("expected allowed SSAR to set admin flags true, got %+v", resp)
		}
	})

	t.Run("all clusters arm", func(t *testing.T) {
		s := newPermissionsHandlerTestServer(t, true, false)
		w := callPermissionsHandler(t, s, s.handleClusterPermissionsHTTP, http.MethodGet, "/rbac/permissions", "", true)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
		}
		var resp []struct {
			Cluster        string `json:"cluster"`
			IsClusterAdmin bool   `json:"isClusterAdmin"`
		}
		if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}
		if len(resp) != 2 {
			t.Fatalf("expected 2 cluster permission entries, got %d: %+v", len(resp), resp)
		}
		byCluster := map[string]bool{}
		for _, c := range resp {
			byCluster[c.Cluster] = c.IsClusterAdmin
		}
		// c1's fake allows every review, c2's denies them.
		if !byCluster["c1"] {
			t.Errorf("expected c1 isClusterAdmin=true (allowed fake), got %+v", byCluster)
		}
		if byCluster["c2"] {
			t.Errorf("expected c2 isClusterAdmin=false (denied fake), got %+v", byCluster)
		}
	})
}

// TestHandlePermissionsSummaryHTTP drives the cross-cluster summary handler
// that usePermissions() builds the frontend RBAC gates from: the response
// must be a clusters map keyed by context name carrying the summary fields.
func TestHandlePermissionsSummaryHTTP(t *testing.T) {
	s := newPermissionsHandlerTestServer(t, true, false)

	w := callPermissionsHandler(t, s, s.handlePermissionsSummaryHTTP, http.MethodGet, "/permissions/summary", "", true)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}

	var resp struct {
		Clusters map[string]struct {
			IsClusterAdmin bool `json:"isClusterAdmin"`
			CanListNodes   bool `json:"canListNodes"`
			CanManageRBAC  bool `json:"canManageRBAC"`
			CanViewSecrets bool `json:"canViewSecrets"`
			CanCreateNS    bool `json:"canCreateNamespaces"`
		} `json:"clusters"`
	}
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}
	if len(resp.Clusters) != 2 {
		t.Fatalf("expected 2 clusters in the summary map, got %d: %+v", len(resp.Clusters), resp.Clusters)
	}
	c1, ok := resp.Clusters["c1"]
	if !ok {
		t.Fatalf("expected a c1 entry, got %+v", resp.Clusters)
	}
	if !c1.IsClusterAdmin || !c1.CanListNodes || !c1.CanManageRBAC {
		t.Errorf("expected c1 (allowed fake) to carry true summary flags, got %+v", c1)
	}
	c2, ok := resp.Clusters["c2"]
	if !ok {
		t.Fatalf("expected a c2 entry, got %+v", resp.Clusters)
	}
	if c2.IsClusterAdmin || c2.CanViewSecrets {
		t.Errorf("expected c2 (denied fake) to carry false summary flags, got %+v", c2)
	}
}

// TestHandleCanIHTTP_SSARCarriesRequestFields pins that the SSAR the handler
// creates carries the verb/resource/namespace from the request — the fields
// the apiserver actually authorizes. A reactor that echoes back the review
// lets the test assert them.
func TestHandleCanIHTTP_SSARCarriesRequestFields(t *testing.T) {
	s := newPermissionsHandlerTestServer(t, true, false)

	var seen *authv1.SelfSubjectAccessReview
	cs := fakek8s.NewSimpleClientset()
	cs.PrependReactor("create", "selfsubjectaccessreviews", func(action k8stesting.Action) (bool, runtime.Object, error) {
		createAction := action.(k8stesting.CreateAction)
		review := createAction.GetObject().(*authv1.SelfSubjectAccessReview)
		seen = review
		return true, &authv1.SelfSubjectAccessReview{
			Status: authv1.SubjectAccessReviewStatus{Allowed: true},
		}, nil
	})
	s.k8sClient.SetClient("c1", cs)

	w := callPermissionsHandler(t, s, s.handleCanIHTTP, http.MethodPost, "/rbac/can-i",
		`{"cluster":"c1","verb":"list","resource":"secrets","namespace":"kube-system"}`, true)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}
	if seen == nil || seen.Spec.ResourceAttributes == nil {
		t.Fatal("no SelfSubjectAccessReview reached the fake clientset")
	}
	attrs := seen.Spec.ResourceAttributes
	if attrs.Verb != "list" || attrs.Resource != "secrets" || attrs.Namespace != "kube-system" {
		t.Errorf("SSAR carried wrong attributes: %+v", attrs)
	}
}
