package workers

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

var (
	// Prediction counters
	predictionsTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "kc_predictions_total",
			Help: "Total number of predictions generated",
		},
		[]string{"type", "severity", "source", "provider"},
	)

	// Current predictions gauge
	predictionsActive = prometheus.NewGaugeVec(
		prometheus.GaugeOpts{
			Name: "kc_predictions_active",
			Help: "Current number of active predictions",
		},
		[]string{"type", "severity", "source"},
	)

	// Prediction feedback
	PredictionFeedbackTotal = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "kc_prediction_feedback_total",
			Help: "Total feedback received on predictions",
		},
		[]string{"feedback", "provider"},
	)

	// AI analysis timing
	aiAnalysisDuration = prometheus.NewHistogramVec(
		prometheus.HistogramOpts{
			Name:    "kc_ai_analysis_duration_seconds",
			Help:    "Duration of AI prediction analysis",
			Buckets: prometheus.ExponentialBuckets(1, 2, 8), // 1, 2, 4, 8, 16, 32, 64, 128 seconds
		},
		[]string{"provider"},
	)

	// AI analysis errors
	aiAnalysisErrors = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "kc_ai_analysis_errors_total",
			Help: "Total AI analysis errors",
		},
		[]string{"provider", "error_type"},
	)

	// Metrics history snapshots
	metricsSnapshotsTotal = prometheus.NewCounter(
		prometheus.CounterOpts{
			Name: "kc_metrics_snapshots_total",
			Help: "Total metrics snapshots captured",
		},
	)

	metricsInit sync.Once
)

// InitPredictionMetrics registers all prediction-related Prometheus metrics
func InitPredictionMetrics() {
	metricsInit.Do(func() {
		prometheus.MustRegister(predictionsTotal)
		prometheus.MustRegister(predictionsActive)
		prometheus.MustRegister(PredictionFeedbackTotal)
		prometheus.MustRegister(aiAnalysisDuration)
		prometheus.MustRegister(aiAnalysisErrors)
		prometheus.MustRegister(metricsSnapshotsTotal)
		prometheus.MustRegister(deviceTrackerScanCyclesTotal)
		prometheus.MustRegister(deviceTrackerScanDuration)
		prometheus.MustRegister(deviceTrackerScanErrorsTotal)
	})
}

// recordInit is called by every recorder below so the family's series exist
// on the default registry before the first scrape, the same contract
// GetMetricsHandler relies on. The recorders previously trusted the caller to
// have initialized the family; now that the analysis loop itself records, no
// such ordering guarantee exists for the first event after process start.
func recordInit() {
	InitPredictionMetrics()
}

// allowedCategories is the set of valid prediction categories for Prometheus
// labels. It mirrors the taxonomy the analysis prompt requests
// (buildAnalysisPrompt's category enum) plus "other" as the fallback. Values
// outside this set are mapped to "other" to prevent unbounded cardinality: the
// model's response is not trusted input, and a misbehaving provider returning
// free-form categories must not create a new series per prediction.
var allowedCategories = map[string]bool{
	"pod-crash":      true,
	"resource-trend": true,
	"capacity-risk":  true,
	"anomaly":        true,
	"other":          true,
}

// allowedSeverities is the set of valid prediction severities for Prometheus
// labels, mirroring buildAnalysisPrompt's severity enum plus "other".
var allowedSeverities = map[string]bool{
	"warning":  true,
	"critical": true,
	"other":    true,
}

// allowedProviders is the set of provider names the agent registry can resolve
// (pkg/agent/registry.go's InitializeProviders registers exactly these; the
// local OpenAI-compatible runners carry the ProviderKey* constants in
// pkg/agent/providers/provider_local_openai_compat.go). "other" is the
// fallback for a name outside the set, so a future registration path cannot
// grow the label set without also updating this map.
var allowedProviders = map[string]bool{
	"claude-code": true,
	"bob":         true,
	"kagenti":     true,
	"codex":       true,
	"gemini-cli":  true,
	"antigravity": true,
	"goose":       true,
	"copilot-cli": true,
	"ollama":      true,
	"llamacpp":    true,
	"localai":     true,
	"vllm":        true,
	"lm-studio":   true,
	"rhaiis":      true,
	"ramalama":    true,
	"groq":        true,
	"openrouter":  true,
	"open-webui":  true,
	"other":       true,
}

// sanitizeLabel returns the label value if it is in the allowed set, otherwise "other".
func sanitizeLabel(value string, allowed map[string]bool) string {
	if allowed[value] {
		return value
	}
	return "other"
}

// RecordPrediction records a new prediction in metrics. Every label is
// sanitized to its bounded set; source is always the analysis path ("ai"),
// kept as a parameter for parity with the gauge's "source" label.
func RecordPrediction(predType, severity, source, provider string) {
	recordInit()
	predictionsTotal.WithLabelValues(
		sanitizeLabel(predType, allowedCategories),
		sanitizeLabel(severity, allowedSeverities),
		source,
		sanitizeLabel(provider, allowedProviders),
	).Inc()
}

// SetActivePredictions updates the gauge of active predictions.
// Instead of Reset() + repopulate (which creates a window where all values
// are zero, causing false alerts on Prometheus scrape), we compute the new
// label set, delete stale labels, and set updated values atomically (#7025).
func SetActivePredictions(predictions []AIPrediction) {
	recordInit()
	// Count by type, severity, source — sanitize labels to prevent unbounded cardinality
	newCounts := make(map[string]float64)
	for _, p := range predictions {
		category := sanitizeLabel(p.Category, allowedCategories)
		severity := sanitizeLabel(p.Severity, allowedSeverities)
		key := category + "|" + severity + "|ai"
		newCounts[key]++
	}

	// Set or update values for current predictions first (before deleting stale).
	// This ensures a scrape never sees all-zero.
	for key, count := range newCounts {
		parts := splitKey(key)
		if len(parts) == 3 {
			predictionsActive.WithLabelValues(parts[0], parts[1], parts[2]).Set(count)
		}
	}

	// Delete label sets that are no longer present.
	// Track which label sets existed previously so we can remove stale ones.
	activePredictionsMu.Lock()
	previousKeys := activePredictionsKeys
	activePredictionsKeys = make(map[string]bool, len(newCounts))
	for key := range newCounts {
		activePredictionsKeys[key] = true
	}
	activePredictionsMu.Unlock()

	for key := range previousKeys {
		if _, exists := newCounts[key]; !exists {
			// Remove stale label set
			parts := splitKey(key)
			if len(parts) == 3 {
				predictionsActive.DeleteLabelValues(parts[0], parts[1], parts[2])
			}
		}
	}
}

// activePredictionsMu protects activePredictionsKeys.
var activePredictionsMu sync.Mutex

// activePredictionsKeys tracks the label-set keys from the last SetActivePredictions
// call so stale series can be deleted without a full Reset (#7025).
var activePredictionsKeys = make(map[string]bool)

// allowedFeedback is the set of feedback values the HTTP handler accepts
// (handlePredictionsFeedback rejects anything else with a 400 before this
// recorder runs, but the boundary is kept here too so the label cannot grow
// even if a second caller appears).
var allowedFeedback = map[string]bool{
	"accurate":    true,
	"inaccurate":  true,
	"unspecified": true,
}

// FeedbackProviderUnspecified is the bounded provider label recorded for
// feedback submitted through the HTTP handler, whose request body carries no
// provider field. It is deliberately not a registry provider name: the
// prediction a user rates is not attributable to one provider once consensus
// merging has run.
const FeedbackProviderUnspecified = "unspecified"

// RecordFeedback records prediction feedback in metrics. feedback is bounded
// to the handler's accepted set. provider is sanitized against the registry's
// provider names, except FeedbackProviderUnspecified which records as itself:
// the HTTP handler passes exactly that constant, and it is not a registry
// name by design (the rated prediction is post-consensus, unattributable).
func RecordFeedback(feedback, provider string) {
	recordInit()
	if provider != FeedbackProviderUnspecified {
		provider = sanitizeLabel(provider, allowedProviders)
	}
	PredictionFeedbackTotal.WithLabelValues(
		sanitizeLabel(feedback, allowedFeedback),
		provider,
	).Inc()
}

// RecordAnalysisDuration records the time taken for AI analysis
func RecordAnalysisDuration(provider string, duration time.Duration) {
	recordInit()
	aiAnalysisDuration.WithLabelValues(sanitizeLabel(provider, allowedProviders)).Observe(duration.Seconds())
}

// AnalysisErrorKind is a closed enum classifying an analysis failure without
// leaking raw error text into the error_type label (the same shape
// kubestellar-mcp's metrics.ErrorKind uses for its tool-call counter). Never
// derive a kind from an error's message string.
type AnalysisErrorKind string

const (
	// AnalysisErrorProvider is a provider call that returned an error
	// (transport failure, provider unavailable, nil response).
	AnalysisErrorProvider AnalysisErrorKind = "provider"
	// AnalysisErrorParse is a provider response that could not be parsed
	// into predictions (missing JSON, decode failure).
	AnalysisErrorParse AnalysisErrorKind = "parse"
	// AnalysisErrorTimeout is the analysis context expiring mid-call.
	AnalysisErrorTimeout AnalysisErrorKind = "timeout"
	// AnalysisErrorUnknown classifies anything else.
	AnalysisErrorUnknown AnalysisErrorKind = "unknown"
)

// allowedErrorKinds bounds the error_type label to the enum above.
var allowedErrorKinds = map[string]bool{
	"provider": true,
	"parse":    true,
	"timeout":  true,
	"unknown":  true,
}

// RecordAnalysisError records an AI analysis error. errorType must be an
// AnalysisErrorKind value; an unrecognized value records as "unknown" so the
// label set stays closed.
func RecordAnalysisError(provider, errorType string) {
	recordInit()
	if !allowedErrorKinds[errorType] {
		errorType = string(AnalysisErrorUnknown)
	}
	aiAnalysisErrors.WithLabelValues(sanitizeLabel(provider, allowedProviders), errorType).Inc()
}

// RecordMetricsSnapshot records a metrics snapshot capture
func RecordMetricsSnapshot() {
	recordInit()
	metricsSnapshotsTotal.Inc()
}

// recordAnalysisError classifies an analysis-loop failure into the closed
// AnalysisErrorKind enum and records it. It never puts the raw error text in a
// label; the classifier below is the only mapping from err to a kind.
func recordAnalysisError(provider string, err error) {
	kind := AnalysisErrorUnknown
	if err == nil {
		return
	}
	var parseErr *analysisParseError
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		kind = AnalysisErrorTimeout
	} else if errors.As(err, &parseErr) {
		kind = AnalysisErrorParse
	} else {
		kind = AnalysisErrorProvider
	}
	RecordAnalysisError(provider, string(kind))
}

// analysisParseError marks a failure to turn a provider's response into
// predictions, so the error_type classifier can tell a bad response
// (parse) from a failed call (provider) without matching message text.
type analysisParseError struct{ cause error }

func (e *analysisParseError) Error() string {
	if e.cause == nil {
		return "failed to parse AI response"
	}
	return "failed to parse AI response: " + e.cause.Error()
}

func (e *analysisParseError) Unwrap() error { return e.cause }

// GetMetricsHandler returns the Prometheus HTTP handler
func GetMetricsHandler() http.Handler {
	InitPredictionMetrics()
	return promhttp.Handler()
}

// Helper function to split a pipe-delimited key
func splitKey(key string) []string {
	var parts []string
	var current []rune
	for _, r := range key {
		if r == '|' {
			parts = append(parts, string(current))
			current = nil
		} else {
			current = append(current, r)
		}
	}
	parts = append(parts, string(current))
	return parts
}
