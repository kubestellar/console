package agent

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kubestellar/console/pkg/agent/workers"
	"github.com/prometheus/client_golang/prometheus/testutil"
)

func TestServer_HandlePredictionsAI(t *testing.T) {
	worker := NewPredictionWorker(nil, &Registry{}, nil, nil)
	s := &Server{
		predictionWorker: worker,
		allowedOrigins:   []string{"*"},
	}

	req := httptest.NewRequest("GET", "/predictions/ai", nil)
	req.Host = "localhost"
	w := httptest.NewRecorder()

	s.handlePredictionsAI(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("Expected 200, got %d", w.Code)
	}

	var resp AIPredictionsResponse
	if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
		t.Fatalf("Failed to decode response: %v", err)
	}
	// Initially empty
	if len(resp.Predictions) != 0 {
		t.Errorf("Expected 0 predictions, got %d", len(resp.Predictions))
	}
}

func TestServer_HandlePredictionsFeedback(t *testing.T) {
	s := &Server{
		allowedOrigins: []string{"*"},
	}

	// The handler must record the feedback on the kc-agent's
	// kc_prediction_feedback_total counter (labels bounded: the handler
	// rejects values outside accurate|inaccurate with a 400 before the
	// recorder runs, and the request carries no provider so the provider
	// label records the bounded "unspecified" value).
	workers.InitPredictionMetrics()
	fbBefore := testutil.ToFloat64(workers.PredictionFeedbackTotal.WithLabelValues("accurate", workers.FeedbackProviderUnspecified))

	reqBody := PredictionFeedbackRequest{
		PredictionID: "p1",
		Feedback:     "accurate",
	}
	body, _ := json.Marshal(reqBody)
	req := httptest.NewRequest("POST", "/predictions/feedback", bytes.NewReader(body))
	req.Host = "localhost"
	w := httptest.NewRecorder()

	s.handlePredictionsFeedback(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("Expected 200, got %d", w.Code)
	}

	var resp map[string]string
	json.NewDecoder(w.Body).Decode(&resp)
	if resp["status"] != "recorded" {
		t.Errorf("Expected status recorded, got %s", resp["status"])
	}

	fbAfter := testutil.ToFloat64(workers.PredictionFeedbackTotal.WithLabelValues("accurate", workers.FeedbackProviderUnspecified))
	if fbAfter != fbBefore+1 {
		t.Errorf("Expected kc_prediction_feedback_total to count the accepted feedback, got %v -> %v", fbBefore, fbAfter)
	}
}

func TestServer_HandleMetricsHistory(t *testing.T) {
	// Pass a temp directory so NewMetricsHistory doesn't default to ~/.kc and
	// call loadFromDisk() with real user data during the test.
	worker := NewMetricsHistory(nil, t.TempDir())
	s := &Server{
		metricsHistory: worker,
		allowedOrigins: []string{"*"},
	}

	req := httptest.NewRequest("GET", "/metrics/history", nil)
	req.Host = "localhost"
	w := httptest.NewRecorder()

	s.handleMetricsHistory(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("Expected 200, got %d", w.Code)
	}
}
