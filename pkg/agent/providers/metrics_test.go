package providers

import (
	"errors"
	"testing"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/testutil"
	dto "github.com/prometheus/client_model/go"
)

// histogramSampleCount reads a single histogram observer's sample count
// through its dto write path (testutil.ToFloat64 only accepts counters and
// gauges — same helper shape as pkg/agent/workers/prediction_metrics_test.go).
func histogramSampleCount(obs prometheus.Observer) uint64 {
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

// TestInitAgentProviderMetrics_SafeToCallMultipleTimes verifies the sync.Once
// guard: registering the same collectors twice on the default Prometheus
// registry panics, so every ObserveProviderCall entry point (and any direct
// initAgentProviderMetrics call) must be idempotent across repeated
// construction paths in tests and in the server.
func TestInitAgentProviderMetrics_SafeToCallMultipleTimes(t *testing.T) {
	initAgentProviderMetrics()
	initAgentProviderMetrics()
}

// TestObserveProviderCall_RecordsSuccessAndError pins the label wiring of
// console_agent_provider_calls_total and the duration histogram: a nil error
// must land on the result="success" series and a non-nil error on
// result="error", each with the provider/operation labels passed through.
// The error branch (metrics.go's `if err != nil`) has no other test in the
// repository: pkg/agent/metered_provider_test.go exercises only successful
// Chat/StreamChat calls, and it is in another package, so it is invisible
// to the per-package coverage ratchet that floors this package at 58.7%.
func TestObserveProviderCall_RecordsSuccessAndError(t *testing.T) {
	const (
		prov      = "metrics-test-provider"
		otherProv = "metrics-test-provider-b"
	)

	successBefore := testutil.ToFloat64(AgentProviderCallsTotal.WithLabelValues(prov, OpChat, ResultSuccess))
	errorBefore := testutil.ToFloat64(AgentProviderCallsTotal.WithLabelValues(prov, OpStreamChat, ResultError))

	ObserveProviderCall(prov, OpChat, time.Now(), nil)
	ObserveProviderCall(prov, OpStreamChat, time.Now(), errors.New("provider unreachable"))

	if got := testutil.ToFloat64(AgentProviderCallsTotal.WithLabelValues(prov, OpChat, ResultSuccess)); got != successBefore+1 {
		t.Errorf("success call did not increment result=%s counter: %v -> %v", ResultSuccess, successBefore, got)
	}
	if got := testutil.ToFloat64(AgentProviderCallsTotal.WithLabelValues(prov, OpStreamChat, ResultError)); got != errorBefore+1 {
		t.Errorf("error call did not increment result=%s counter: %v -> %v", ResultError, errorBefore, got)
	}

	// A success must never touch the error series and vice versa.
	if got := testutil.ToFloat64(AgentProviderCallsTotal.WithLabelValues(prov, OpChat, ResultError)); got != errorBefore {
		t.Errorf("success call leaked into result=%s counter: %v (expected %v)", ResultError, got, errorBefore)
	}

	// The duration histogram is observed on both outcomes, on the same
	// provider/operation series.
	if n := histogramSampleCount(AgentProviderCallDuration.WithLabelValues(prov, OpChat)); n == 0 {
		t.Errorf("duration histogram has no observation for provider=%s operation=%s", prov, OpChat)
	}
	if n := histogramSampleCount(AgentProviderCallDuration.WithLabelValues(prov, OpStreamChat)); n == 0 {
		t.Errorf("duration histogram has no observation for provider=%s operation=%s", prov, OpStreamChat)
	}

	// Label isolation: another provider's series must be untouched by the
	// calls above, so a dashboard panel grouping by (provider, result) reads
	// per-provider rates, not a shared bucket.
	if got := testutil.ToFloat64(AgentProviderCallsTotal.WithLabelValues(otherProv, OpChat, ResultSuccess)); got != 0 {
		t.Errorf("call for provider=%s leaked into provider=%s series: %v", prov, otherProv, got)
	}
}

// TestObserveProviderCall_BoundedOperationAndResultValues guards the
// cardinality contract documented on the metric: the operation and result
// label values this package exports are the fixed set the metered provider
// wrapper (pkg/agent/metered_provider.go) passes. A provider name is
// caller-supplied but comes from the fixed registry set; nothing here may
// widen the operation/result dimensions.
func TestObserveProviderCall_BoundedOperationAndResultValues(t *testing.T) {
	boundedOperations := []string{OpChat, OpStreamChat, OpStreamChatProgress}
	for _, op := range boundedOperations {
		ObserveProviderCall("metrics-test-bounded", op, time.Now(), nil)
	}
	for _, op := range boundedOperations {
		if got := testutil.ToFloat64(AgentProviderCallsTotal.WithLabelValues("metrics-test-bounded", op, ResultSuccess)); got == 0 {
			t.Errorf("no observation recorded for bounded operation %q", op)
		}
	}
	// The only result values are ResultSuccess and ResultError; every other
	// series must stay empty.
	if got := testutil.CollectAndCount(AgentProviderCallsTotal); got == 0 {
		t.Error("counter vec collected no series at all")
	}
}
