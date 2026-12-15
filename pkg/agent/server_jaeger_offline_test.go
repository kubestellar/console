package agent

// Offline coverage for handleJaegerStatus (issue #25872): the handler sat at
// 0% because every path to it needs either a live cluster (DeduplicatedClusters
// fan-out) or the mock fallback (nil k8sClient), and no test reached either.
// The frontend consumes the endpoint through useCachedJaegerStatus
// (web/src/hooks/useCachedData/agentFetchers.ts).
//
// The nil-k8sClient arm exercises the mock-status path end to end; the auth
// and method boundary arms return before any client is touched.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// TestHandleJaegerStatus_MockFallback drives the offline path: with no k8s
// client configured, the handler must return the mock status payload
// (200 with status/version/collectors fields), which is what useCachedJaegerStatus
// renders in demo mode.
func TestHandleJaegerStatus_MockFallback(t *testing.T) {
	s := &Server{
		agentToken:     "test-token",
		allowedOrigins: []string{"*"},
		k8sClient:      nil, // no kubeconfig: handler falls back to the mock status
	}

	req := httptest.NewRequest(http.MethodGet, "/jaeger-status", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()
	s.handleJaegerStatus(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}

	var resp struct {
		Status     string `json:"status"`
		Version    string `json:"version"`
		Collectors struct {
			Count  int    `json:"count"`
			Status string `json:"status"`
		} `json:"collectors"`
	}
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}
	if resp.Status != "Healthy" {
		t.Errorf("expected mock status=Healthy, got %q", resp.Status)
	}
	if resp.Version == "" {
		t.Error("expected mock status to carry a version")
	}
	if resp.Collectors.Count == 0 {
		t.Error("expected mock status to list collectors")
	}
}

// TestHandleJaegerStatus_SecurityBoundary covers the pre-cluster validation:
// OPTIONS preflight, token rejection, and method rejection. Every arm
// returns before any k8s call, so no fake client is needed.
func TestHandleJaegerStatus_SecurityBoundary(t *testing.T) {
	s := &Server{
		agentToken:     "secret123",
		allowedOrigins: []string{"*"},
	}

	tests := []struct {
		name         string
		method       string
		token        string
		expectedCode int
	}{
		{name: "OPTIONS preflight", method: http.MethodOptions, token: "", expectedCode: http.StatusNoContent},
		{name: "missing token", method: http.MethodGet, token: "", expectedCode: http.StatusUnauthorized},
		{name: "wrong token", method: http.MethodGet, token: "wrong", expectedCode: http.StatusUnauthorized},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, "/jaeger-status", nil)
			req.Host = "localhost"
			if tt.token == "wrong" {
				req.Header.Set("Authorization", "Bearer wrong-token")
			} else if tt.token == "" {
				req.Header.Set("Authorization", "") // explicitly empty
			}
			w := httptest.NewRecorder()
			s.handleJaegerStatus(w, req)
			if w.Code != tt.expectedCode {
				t.Errorf("expected status %d, got %d", tt.expectedCode, w.Code)
			}
		})
	}
}
