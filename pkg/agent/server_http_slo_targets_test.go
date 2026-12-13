package agent

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// TestHandleSLOTargetsHTTP_ReturnsDefaultSet verifies the response shape the
// slo_compliance card pins: {"targets": [...]} with every target carrying
// the six fields the card's SLOConfigItem expects, and the set mirroring
// docs/SLO.md's five SLOs.
func TestHandleSLOTargetsHTTP_ReturnsDefaultSet(t *testing.T) {
	server := &Server{
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}
	req := httptest.NewRequest("GET", "/slo-targets", nil)
	req.Host = "localhost"
	req.Header.Set("Authorization", "Bearer test-token")
	w := httptest.NewRecorder()

	server.handleSLOTargetsHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}
	var resp sloTargetsResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}
	if len(resp.Targets) != 5 {
		t.Fatalf("Expected 5 default targets (docs/SLO.md SLO 1-5), got %d", len(resp.Targets))
	}
	for _, target := range resp.Targets {
		if target.Name == "" || target.Metric == "" || target.Unit == "" ||
			target.Window == "" || target.Query == "" || target.Threshold <= 0 {
			t.Errorf("Target missing required fields: %+v", target)
		}
	}
}

// TestHandleSLOTargetsHTTP_Unauthorized verifies the token gate.
func TestHandleSLOTargetsHTTP_Unauthorized(t *testing.T) {
	server := &Server{
		allowedOrigins: []string{"*"},
		agentToken:     "test-token",
	}
	req := httptest.NewRequest("GET", "/slo-targets", nil)
	req.Host = "localhost"
	w := httptest.NewRecorder()

	server.handleSLOTargetsHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("Expected 401, got %d", w.Code)
	}
}
