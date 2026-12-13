package agent

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// podLogsTestServer builds a Server with no k8sClient: every test that does
// not need a live cluster exercises validation and the empty-client
// contract, which the handler must answer without panicking.
func podLogsTestServer() *Server {
	return &Server{
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}
}

func podLogsRequest(path string) (*http.Request, *httptest.ResponseRecorder) {
	req := httptest.NewRequest("GET", path, nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	return req, httptest.NewRecorder()
}

// TestHandlePodLogsHTTP_RequiresParameters verifies the backend-parity
// contract: cluster, namespace and pod are required together.
func TestHandlePodLogsHTTP_RequiresParameters(t *testing.T) {
	server := podLogsTestServer()

	for _, q := range []string{
		"/pods/logs",
		"/pods/logs?cluster=ctx-1",
		"/pods/logs?cluster=ctx-1&namespace=default",
		"/pods/logs?namespace=default&pod=p",
	} {
		req, w := podLogsRequest(q)
		server.handlePodLogsHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Errorf("Expected 400 for %q, got %d", q, w.Code)
		}
	}
}

// TestHandlePodLogsHTTP_RejectsBadParameters verifies the SSRF guards:
// malformed cluster/namespace/pod/container names never reach the API call.
func TestHandlePodLogsHTTP_RejectsBadParameters(t *testing.T) {
	server := podLogsTestServer()

	for _, q := range []string{
		"/pods/logs?cluster=..%2Fetc&namespace=default&pod=pod-1",
		"/pods/logs?cluster=ctx-1&namespace=Bad%20Ns&pod=pod-1",
		"/pods/logs?cluster=ctx-1&namespace=default&pod=..%2Fpod",
		"/pods/logs?cluster=ctx-1&namespace=default&pod=pod-1&container=Bad%20C",
	} {
		req, w := podLogsRequest(q)
		server.handlePodLogsHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Errorf("Expected 400 for %q, got %d", q, w.Code)
		}
	}
}

// TestHandlePodLogsHTTP_RejectsBadTail verifies the tail bound: 0, negative,
// non-numeric and over-cap values answer 400.
func TestHandlePodLogsHTTP_RejectsBadTail(t *testing.T) {
	server := podLogsTestServer()

	for _, tail := range []string{"0", "-1", "abc", "10001"} {
		req, w := podLogsRequest("/pods/logs?cluster=ctx-1&namespace=default&pod=pod-1&tail=" + tail)
		server.handlePodLogsHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Errorf("Expected 400 for tail=%q, got %d", tail, w.Code)
		}
	}
}

// TestHandlePodLogsHTTP_NoClientReturnsEmpty verifies the no-k8sClient
// contract: an empty logs payload with a 200, matching the shape
// usePodLogs reads (data.logs || ”).
func TestHandlePodLogsHTTP_NoClientReturnsEmpty(t *testing.T) {
	server := podLogsTestServer()
	req, w := podLogsRequest("/pods/logs?cluster=ctx-1&namespace=default&pod=pod-1&tail=100")

	server.handlePodLogsHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200 with no k8s client, got %d. Body: %s", w.Code, w.Body.String())
	}
	var resp podLogsResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}
	if resp.Logs != "" {
		t.Errorf("Expected empty logs, got %q", resp.Logs)
	}
}

// TestHandlePodLogsHTTP_Unauthorized verifies the token gate.
func TestHandlePodLogsHTTP_Unauthorized(t *testing.T) {
	server := podLogsTestServer()
	req := httptest.NewRequest("GET", "/pods/logs?cluster=ctx-1&namespace=default&pod=pod-1", nil)
	req.Host = "localhost"
	w := httptest.NewRecorder()

	server.handlePodLogsHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("Expected 401, got %d", w.Code)
	}
}
