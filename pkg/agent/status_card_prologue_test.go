package agent

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// The three #26651 status-card handlers must keep answering the CORS
// preflight with 204 and the tokenless call with 401 after the migration
// to httputil.RequireJSON: these two behaviors are the prologue the
// helper owns, so a regression here is the helper being bypassed again.
func TestStatusCardHandlers_PrologueContract(t *testing.T) {
	cases := []struct {
		name    string
		handler func(http.ResponseWriter, *http.Request)
		route   string
	}{
		{"argo-events", (*Server).handleArgoEventsStatus, "/argo-events-status"},
		{"argo-rollouts", (*Server).handleArgoRolloutsStatus, "/argo-rollouts-status"},
		{"kubeedge", (*Server).handleKubeEdgeStatus, "/kubeedge-status"},
	}
	for _, tc := range cases {
		t.Run(tc.name+"/preflight", func(t *testing.T) {
			server := &Server{allowedOrigins: []string{"*"}, agentToken: "test-token"}
			req := httptest.NewRequest(http.MethodOptions, tc.route, nil)
			req.Host = "localhost"
			w := httptest.NewRecorder()
			tc.handler(w, req)
			if w.Code != http.StatusNoContent {
				t.Fatalf("expected preflight 204, got %d. Body: %s", w.Code, w.Body.String())
			}
		})
		t.Run(tc.name+"/unauthorized", func(t *testing.T) {
			server := &Server{allowedOrigins: []string{"*"}, agentToken: "test-token"}
			req := httptest.NewRequest(http.MethodGet, tc.route, nil)
			req.Host = "localhost"
			w := httptest.NewRecorder()
			tc.handler(w, req)
			if w.Code != http.StatusUnauthorized {
				t.Fatalf("expected 401 without bearer token, got %d. Body: %s", w.Code, w.Body.String())
			}
		})
	}
}
