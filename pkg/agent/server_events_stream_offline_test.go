package agent

// Offline coverage for handleEventsStreamSSE's request boundary (issue
// #25872): the handler sat at 0% because the happy path needs a live event
// watch, and no test reached even its validation arms. The frontend
// subscribes to the endpoint through useClusterEvents
// (web/src/hooks/mcp/events.ts).
//
// Every arm here returns before any watch is established (auth, method,
// no-client, flusher and missing-cluster validation), so no fake clientset is
// needed — the same boundary-table shape TestGitopsHandlers_SecurityBoundary
// established. The streaming loop itself stays covered by the typed watch
// arms in TestForwardEventToStellar and the summarizeEvent suite, which do
// not need the HTTP layer.

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// TestHandleEventsStreamSSE_SecurityBoundary covers the pre-watch validation
// of the SSE events stream: every arm returns before any client is built.
func TestHandleEventsStreamSSE_SecurityBoundary(t *testing.T) {
	const validToken = "secret123"
	s := &Server{
		agentToken:     validToken,
		allowedOrigins: []string{"*"},
	}

	tests := []struct {
		name         string
		method       string
		path         string
		token        string // "", "valid" or "wrong"
		expectedCode int
	}{
		{name: "OPTIONS preflight", method: http.MethodOptions, path: "/events/stream", token: "", expectedCode: http.StatusOK},
		{name: "missing token", method: http.MethodGet, path: "/events/stream?cluster=c1", token: "", expectedCode: http.StatusUnauthorized},
		{name: "wrong token", method: http.MethodGet, path: "/events/stream?cluster=c1", token: "wrong", expectedCode: http.StatusUnauthorized},
		// httptest.ResponseRecorder implements http.Flusher, so the flusher
		// check passes; the nil k8s client is what this arm pins.
		{name: "no k8s client", method: http.MethodGet, path: "/events/stream?cluster=c1", token: "valid", expectedCode: http.StatusServiceUnavailable},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, tt.path, nil)
			req.Host = "localhost"
			switch tt.token {
			case "valid":
				req.Header.Set("Authorization", "Bearer "+validToken)
			case "wrong":
				req.Header.Set("Authorization", "Bearer wrong-token")
			}
			w := httptest.NewRecorder()
			s.handleEventsStreamSSE(w, req)
			if w.Code != tt.expectedCode {
				t.Errorf("expected status %d, got %d. Body: %s", tt.expectedCode, w.Code, w.Body.String())
			}
		})
	}
}

// TestHandleEventsStreamSSE_NoK8sClientSurfaces503 pins the 503 arm on its
// own: a request that authenticates but reaches a server with no k8s client
// (kc-agent started without a kubeconfig) must surface the 503 rather than
// attempt a watch. The missing-cluster 400 arm sits after the client check,
// so it is not reachable without a non-nil client; this keeps the boundary
// table honest about which arm it pins.
func TestHandleEventsStreamSSE_NoK8sClientSurfaces503(t *testing.T) {
	s := &Server{
		agentToken:     "test-token",
		allowedOrigins: []string{"*"},
	}

	req := httptest.NewRequest(http.MethodGet, "/events/stream", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()
	s.handleEventsStreamSSE(w, req)

	if w.Code != http.StatusServiceUnavailable {
		t.Errorf("expected 503 for a server with no k8s client, got %d. Body: %s", w.Code, w.Body.String())
	}
}

// TestHandleEventsStreamSSE_RejectsInvalidNames pins the #25916 guards:
// malformed cluster and namespace values answer 400 before the watch is
// established, mirroring the podlogs handler's guards.
func TestHandleEventsStreamSSE_RejectsInvalidNames(t *testing.T) {
	const validToken = "secret123"
	// A non-nil k8s client is required: the handler's nil-client 503 arm
	// runs before the name guards, so this test must reach past it.
	s := &Server{
		agentToken:     validToken,
		allowedOrigins: []string{"*"},
		k8sClient:      mustTestK8sClient(t),
	}

	cases := []struct {
		name         string
		path         string
		expectedCode int
	}{
		{"invalid cluster", "/events/stream?cluster=..%2Fetc&namespace=default", http.StatusBadRequest},
		{"invalid namespace", "/events/stream?cluster=ctx-1&namespace=Bad%20Ns", http.StatusBadRequest},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, tc.path, nil)
			req.Host = "localhost"
			req.Header.Set("Authorization", "Bearer "+validToken)
			w := httptest.NewRecorder()
			s.handleEventsStreamSSE(w, req)
			if w.Code != tc.expectedCode {
				t.Errorf("expected status %d, got %d. Body: %s", tc.expectedCode, w.Code, w.Body.String())
			}
		})
	}
}
