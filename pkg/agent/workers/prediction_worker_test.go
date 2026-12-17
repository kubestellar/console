package workers

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/kubestellar/console/pkg/ai"
	"github.com/kubestellar/console/pkg/k8s"
	"github.com/prometheus/client_golang/prometheus/testutil"
	k8sfake "k8s.io/client-go/kubernetes/fake"
	"k8s.io/client-go/tools/clientcmd/api"
)

type WorkerMockProvider struct {
	name string
}

func (m *WorkerMockProvider) Name() string                        { return m.name }
func (m *WorkerMockProvider) DisplayName() string                 { return m.name }
func (m *WorkerMockProvider) Description() string                 { return m.name }
func (m *WorkerMockProvider) Provider() string                    { return "mock" }
func (m *WorkerMockProvider) IsAvailable() bool                   { return true }
func (m *WorkerMockProvider) Capabilities() ai.ProviderCapability { return ai.CapabilityChat }
func (m *WorkerMockProvider) Chat(ctx context.Context, req *ai.ChatRequest) (*ai.ChatResponse, error) {
	// Return a JSON that looks like predictions
	result := struct {
		Predictions []map[string]interface{} `json:"predictions"`
	}{
		Predictions: []map[string]interface{}{
			{
				"category":       "anomaly",
				"severity":       "critical",
				"name":           "pod1",
				"cluster":        "c1",
				"namespace":      "default",
				"reason":         "Too many restarts",
				"reasonDetailed": "Pod pod1 has restarted 5 times in the last hour",
				"confidence":     90,
			},
		},
	}
	data, _ := json.Marshal(result)
	return &ai.ChatResponse{
		Content: string(data),
		Agent:   m.name,
		Done:    true,
	}, nil
}

func (m *WorkerMockProvider) StreamChat(ctx context.Context, req *ai.ChatRequest, onChunk func(string)) (*ai.ChatResponse, error) {
	resp, err := m.Chat(ctx, req)
	if err == nil && onChunk != nil {
		onChunk(resp.Content)
	}
	return resp, err
}

func TestPredictionWorker(t *testing.T) {
	// 1. Setup mock k8s client
	m, _ := k8s.NewMultiClusterClient("")
	m.SetRawConfig(&api.Config{
		Contexts: map[string]*api.Context{"c1": {Cluster: "cl1"}},
		Clusters: map[string]*api.Cluster{"cl1": {Server: "s1"}},
	})
	m.InjectClient("c1", k8sfake.NewSimpleClientset())

	// 2. Setup mock registry
	reg := newMockProviderRegistry()
	mockP := &WorkerMockProvider{name: "mock-ai"}
	reg.Register(mockP)
	reg.defName = "mock-ai"

	var broadcastedMsg string
	broadcast := func(msg string, payload interface{}) {
		broadcastedMsg = msg
	}

	trackTokens := func(usage *ai.ProviderTokenUsage) {}

	worker := NewPredictionWorker(m, reg, broadcast, trackTokens)

	// 3. Test UpdateSettings
	settings := DefaultPredictionSettings()
	settings.AIEnabled = true
	worker.UpdateSettings(settings)

	if worker.GetSettings().AIEnabled != true {
		t.Error("Settings not updated")
	}

	// 4. Test runAnalysis (synchronously)
	worker.runAnalysis([]string{"mock-ai"})

	resp := worker.GetPredictions()
	if len(resp.Predictions) != 1 {
		t.Errorf("Expected 1 prediction, got %d", len(resp.Predictions))
	}
	if resp.Predictions[0].Name != "pod1" {
		t.Errorf("Expected pod1, got %s", resp.Predictions[0].Name)
	}
	if broadcastedMsg != "ai_predictions_updated" {
		t.Errorf("Expected broadcast 'ai_predictions_updated', got %q", broadcastedMsg)
	}

	// 5. Test TriggerAnalysis (asynchronously)
	err := worker.TriggerAnalysis([]string{"mock-ai"})
	if err != nil {
		t.Fatalf("TriggerAnalysis failed: %v", err)
	}

	// Wait for async analysis
	time.Sleep(100 * time.Millisecond)
	if worker.IsAnalyzing() {
		time.Sleep(200 * time.Millisecond)
	}

	if worker.IsAnalyzing() {
		t.Error("Worker still running analysis")
	}
}

// TestRunAnalysis_RecordsPredictionMetrics pins the wiring between the
// analysis loop and the kc_* prediction metrics family: runAnalysis must
// record the cycle's predictions on kc_predictions_total, publish them on
// kc_predictions_active, and time the provider call on
// kc_ai_analysis_duration_seconds. Before this wiring landed, the family's
// recorders had no production caller at all (registered, served at /metrics,
// always zero).
func TestRunAnalysis_RecordsPredictionMetrics(t *testing.T) {
	InitPredictionMetrics()

	m, _ := k8s.NewMultiClusterClient("")
	m.SetRawConfig(&api.Config{
		Contexts: map[string]*api.Context{"c1": {Cluster: "cl1"}},
		Clusters: map[string]*api.Cluster{"cl1": {Server: "s1"}},
	})
	m.InjectClient("c1", k8sfake.NewSimpleClientset())

	reg := newMockProviderRegistry()
	// "gemini-cli" is a registry-resolvable name that no other test in this
	// package records against, so this test's series are order-independent
	// against the package's shared global registry.
	reg.Register(&WorkerMockProvider{name: "gemini-cli"})
	reg.defName = "gemini-cli"

	worker := NewPredictionWorker(m, reg, func(string, interface{}) {}, func(*ai.ProviderTokenUsage) {})

	// The mock's response carries category "anomaly" / severity "critical"
	// (inside the prompt's taxonomy), so the sanitized labels are exactly
	// anomaly|critical|ai|gemini-cli.
	totalBefore := testutil.ToFloat64(predictionsTotal.WithLabelValues("anomaly", "critical", "ai", "gemini-cli"))
	activeBefore := testutil.ToFloat64(predictionsActive.WithLabelValues("anomaly", "critical", "ai"))
	durBefore := histogramObservationsFor(aiAnalysisDuration.WithLabelValues("gemini-cli"))

	worker.runAnalysis([]string{"gemini-cli"})

	totalAfter := testutil.ToFloat64(predictionsTotal.WithLabelValues("anomaly", "critical", "ai", "gemini-cli"))
	if totalAfter != totalBefore+1 {
		t.Errorf("expected kc_predictions_total to count the cycle's prediction, got %v -> %v", totalBefore, totalAfter)
	}
	// The gauge is SET to the cycle's filtered list (one anomaly|critical
	// prediction), not incremented.
	activeAfter := testutil.ToFloat64(predictionsActive.WithLabelValues("anomaly", "critical", "ai"))
	if activeAfter != 1 && activeAfter != activeBefore+1 {
		t.Errorf("expected kc_predictions_active to hold the cycle's prediction, got %v (was %v)", activeAfter, activeBefore)
	}
	// The duration histogram observed the provider call on its gemini-cli
	// series (testutil.ToFloat64 cannot read histograms, so the observation
	// count comes from the dto write path).
	if n := histogramObservationsFor(aiAnalysisDuration.WithLabelValues("gemini-cli")); n != durBefore+1 {
		t.Errorf("expected kc_ai_analysis_duration_seconds to observe the provider call, got %d -> %d observations", durBefore, n)
	}
}

// failingChatProvider lets a test drive the analysis loop's error arm: its
// Chat returns a transport-style error, which the loop must classify as the
// "provider" error kind on kc_ai_analysis_errors_total.
type failingChatProvider struct{ WorkerMockProvider }

func (m *failingChatProvider) Chat(ctx context.Context, req *ai.ChatRequest) (*ai.ChatResponse, error) {
	return nil, errors.New("connection refused")
}

func TestRunAnalysis_RecordsProviderErrors(t *testing.T) {
	InitPredictionMetrics()

	m, _ := k8s.NewMultiClusterClient("")
	m.SetRawConfig(&api.Config{
		Contexts: map[string]*api.Context{"c1": {Cluster: "cl1"}},
		Clusters: map[string]*api.Cluster{"cl1": {Server: "s1"}},
	})
	m.InjectClient("c1", k8sfake.NewSimpleClientset())

	reg := newMockProviderRegistry()
	reg.Register(&failingChatProvider{WorkerMockProvider{name: "claude-code"}})
	reg.defName = "claude-code"

	worker := NewPredictionWorker(m, reg, func(string, interface{}) {}, func(*ai.ProviderTokenUsage) {})

	before := testutil.ToFloat64(aiAnalysisErrors.WithLabelValues("claude-code", string(AnalysisErrorProvider)))
	worker.runAnalysis([]string{"claude-code"})
	after := testutil.ToFloat64(aiAnalysisErrors.WithLabelValues("claude-code", string(AnalysisErrorProvider)))
	if after != before+1 {
		t.Errorf("expected kc_ai_analysis_errors_total to count the failed provider call as kind=provider, got %v -> %v", before, after)
	}
}
