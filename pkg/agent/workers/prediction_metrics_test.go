package workers

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/testutil"
	dto "github.com/prometheus/client_model/go"
)

// histogramObservationsFor reads a single histogram observer's sample count
// through its dto write path (testutil.ToFloat64 only accepts counters and
// gauges).
func histogramObservationsFor(obs prometheus.Observer) uint64 {
	h, ok := obs.(prometheus.Histogram)
	if !ok {
		return 0
	}
	var m dto.Metric
	if err := h.Write(&m); err != nil {
		return 0
	}
	return m.GetHistogram().GetSampleCount()
}

func TestPredictionMetrics(t *testing.T) {
	// Call init
	InitPredictionMetrics()

	// Record some metrics
	RecordPrediction("pod-crash", "critical", "ai", "claude-code")
	RecordFeedback("accurate", FeedbackProviderUnspecified)
	RecordAnalysisDuration("claude-code", 2*time.Second)
	RecordAnalysisError("gemini", "timeout")
	RecordMetricsSnapshot()

	// Test SetActivePredictions
	preds := []AIPrediction{
		{Category: "pod-crash", Severity: "critical"},
		{Category: "resource-trend", Severity: "warning"},
	}
	SetActivePredictions(preds)

	// Get handler (should not panic)
	handler := GetMetricsHandler()
	if handler == nil {
		t.Error("Metrics handler is nil")
	}
}

// The prediction family's recorders sanitize every label to a bounded set, so
// a model response or request body carrying free-form values cannot grow the
// label set (one series per distinct string).
func TestPredictionRecorders_SanitizeUnboundedLabels(t *testing.T) {
	InitPredictionMetrics()

	// "restart" is not in the prompt's category taxonomy; "high" is not in
	// its severity enum; the provider name is not one the registry can
	// resolve. All three must collapse to "other" rather than creating new
	// series.
	before := testutil.ToFloat64(predictionsTotal.WithLabelValues("other", "other", "ai", "other"))
	RecordPrediction("restart", "high", "ai", "definitely-not-a-provider")
	after := testutil.ToFloat64(predictionsTotal.WithLabelValues("other", "other", "ai", "other"))
	if after != before+1 {
		t.Errorf("expected unbounded labels to collapse onto other|other|ai|other, got %v -> %v", before, after)
	}

	// Feedback values outside the handler's accepted set collapse too.
	fbBefore := testutil.ToFloat64(PredictionFeedbackTotal.WithLabelValues("other", "other"))
	RecordFeedback("definitely-not-feedback", "definitely-not-a-provider")
	fbAfter := testutil.ToFloat64(PredictionFeedbackTotal.WithLabelValues("other", "other"))
	if fbAfter != fbBefore+1 {
		t.Errorf("expected unbounded feedback labels to collapse onto other|other, got %v -> %v", fbBefore, fbAfter)
	}

	// Duration and error recorders sanitize the provider label the same way:
	// an unresolvable provider name must record on the "other" series only,
	// never on a series named after the raw string. CollectAndCount compares
	// the series total, so a raw-named series would show up as +2. This test
	// uses a provider string unique to it, so the count is order-independent.
	durBefore := testutil.CollectAndCount(aiAnalysisDuration, "kc_ai_analysis_duration_seconds")
	RecordAnalysisDuration("definitely-not-a-provider", time.Second)
	durAfter := testutil.CollectAndCount(aiAnalysisDuration, "kc_ai_analysis_duration_seconds")
	if durAfter != durBefore+1 {
		t.Errorf("expected exactly one sanitized other series added, got %v -> %v", durBefore, durAfter)
	}
	if n := histogramObservationsFor(aiAnalysisDuration.WithLabelValues("other")); n == 0 {
		t.Error("expected the sanitized other duration series to exist")
	}

	errBefore := testutil.ToFloat64(aiAnalysisErrors.WithLabelValues("other", "unknown"))
	RecordAnalysisError("definitely-not-a-provider", "definitely-not-a-kind")
	errAfter := testutil.ToFloat64(aiAnalysisErrors.WithLabelValues("other", "unknown"))
	if errAfter != errBefore+1 {
		t.Errorf("expected unrecognized error kind to record as other|unknown, got %v -> %v", errBefore, errAfter)
	}
}

// SetActivePredictions must record the same sanitized taxonomy as the counter,
// so the gauge's label sets cannot diverge from the taxonomy the prompt asks
// for.
func TestSetActivePredictions_UsesPromptTaxonomy(t *testing.T) {
	InitPredictionMetrics()

	preds := []AIPrediction{
		{Category: "anomaly", Severity: "warning"},
		{Category: "capacity-risk", Severity: "critical"},
	}
	SetActivePredictions(preds)

	if v := testutil.ToFloat64(predictionsActive.WithLabelValues("anomaly", "warning", "ai")); v != 1 {
		t.Errorf("expected anomaly|warning|ai gauge = 1, got %v", v)
	}
	if v := testutil.ToFloat64(predictionsActive.WithLabelValues("capacity-risk", "critical", "ai")); v != 1 {
		t.Errorf("expected capacity-risk|critical|ai gauge = 1, got %v", v)
	}

	// A prediction whose category/severity fall outside the taxonomy maps to
	// other rather than creating a new series.
	SetActivePredictions([]AIPrediction{{Category: "restart", Severity: "high"}})
	if v := testutil.ToFloat64(predictionsActive.WithLabelValues("other", "other", "ai")); v != 1 {
		t.Errorf("expected out-of-taxonomy prediction to map onto other|other|ai, got %v", v)
	}
	// The stale-series cleanup removed the previous two label sets.
	if v := testutil.ToFloat64(predictionsActive.WithLabelValues("anomaly", "warning", "ai")); v != 0 {
		t.Errorf("expected stale anomaly series removed, got %v", v)
	}
}

// recordAnalysisError classifies analysis failures into the closed
// AnalysisErrorKind enum. The mapping must be by error type, never by message
// text, and the timeout arm must win over the parse arm when both apply.
func TestRecordAnalysisError_ClassifiesClosedKinds(t *testing.T) {
	InitPredictionMetrics()

	cases := []struct {
		name     string
		err      error
		provider string
		kind     string
	}{
		{"context deadline is a timeout", context.DeadlineExceeded, "claude-code", string(AnalysisErrorTimeout)},
		{"context cancel is a timeout", context.Canceled, "claude-code", string(AnalysisErrorTimeout)},
		{"parse sentinel is a parse error", &analysisParseError{cause: errors.New("bad json")}, "claude-code", string(AnalysisErrorParse)},
		{"wrapped parse sentinel is a parse error", &analysisParseError{cause: context.DeadlineExceeded}, "claude-code", string(AnalysisErrorTimeout)},
		{"plain provider error is provider", errors.New("connection refused"), "claude-code", string(AnalysisErrorProvider)},
		{"nil records nothing", nil, "claude-code", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			before := testutil.ToFloat64(aiAnalysisErrors.WithLabelValues(tc.provider, tc.kind))
			recordAnalysisError(tc.provider, tc.err)
			after := testutil.ToFloat64(aiAnalysisErrors.WithLabelValues(tc.provider, tc.kind))
			want := before
			if tc.err != nil {
				want++
			}
			if after != want {
				t.Errorf("expected %s counter %v -> %v", tc.kind, before, after)
			}
		})
	}
}

// RecordFeedback must accept the handler's FeedbackProviderUnspecified
// constant as a provider label, since the HTTP request carries no provider.
func TestRecordFeedback_AcceptsUnspecifiedProvider(t *testing.T) {
	InitPredictionMetrics()

	before := testutil.ToFloat64(PredictionFeedbackTotal.WithLabelValues("accurate", FeedbackProviderUnspecified))
	RecordFeedback("accurate", FeedbackProviderUnspecified)
	after := testutil.ToFloat64(PredictionFeedbackTotal.WithLabelValues("accurate", FeedbackProviderUnspecified))
	if after != before+1 {
		t.Errorf("expected accurate|unspecified feedback counter to increment, got %v -> %v", before, after)
	}
}
