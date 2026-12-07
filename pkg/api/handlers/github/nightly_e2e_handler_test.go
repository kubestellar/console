package github

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNightlyE2EHandler_GetRuns_DemoMode(t *testing.T) {
	// Point at a mock server so the test never touches api.github.com. The
	// handler doesn't (yet) shortcut on X-Demo-Mode, so without this stub
	// the test hangs on the real GitHub API and app.Test times out with
	// a nil response (#22615).
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"workflow_runs":[]}`))
	}))
	defer server.Close()
	t.Setenv("GITHUB_URL", server.URL)

	app, _ := setupNightlyE2EHandler("test-token")

	req := httptest.NewRequest("GET", "/api/nightly-e2e/runs", nil)
	req.Host = "localhost"
	req.Header.Set("X-Demo-Mode", "true")

	resp, err := app.Test(req, 10000)
	require.NoError(t, err)
	require.NotNil(t, resp, "expected non-nil response")
	assert.Equal(t, http.StatusOK, resp.StatusCode)

	var result NightlyE2EResponse
	err = json.NewDecoder(resp.Body).Decode(&result)
	require.NoError(t, err)
	// The handler always enumerates the nightlyWorkflows guide list, even
	// when the upstream returns no runs — so the guides slice is populated.
	assert.NotEmpty(t, result.Guides)
}

func TestNightlyE2EHandler_GetRuns_NoToken(t *testing.T) {
	// #22615 — same fix as GetRuns_DemoMode: mock the upstream so the test
	// doesn't hang against the real GitHub API when no token is configured.
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"workflow_runs":[]}`))
	}))
	defer server.Close()
	t.Setenv("GITHUB_URL", server.URL)

	app, _ := setupNightlyE2EHandler("")

	req := httptest.NewRequest("GET", "/api/nightly-e2e/runs", nil)
	req.Host = "localhost"
	resp, err := app.Test(req, 10000)

	require.NoError(t, err)
	require.NotNil(t, resp, "expected non-nil response")
	assert.Equal(t, http.StatusOK, resp.StatusCode)
}

func TestNightlyE2EHandler_GetRunLogs_DemoMode(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if strings.Contains(r.URL.Path, "/jobs") {
			w.WriteHeader(http.StatusOK)
			w.Write([]byte(`{"jobs":[{"id":1,"name":"demo-job","conclusion":"success","steps":[]}]}`))
			return
		}
		if strings.Contains(r.URL.Path, "/logs") {
			w.WriteHeader(http.StatusOK)
			w.Write([]byte("demo log output"))
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer server.Close()

	os.Setenv("GITHUB_URL", server.URL)
	defer os.Unsetenv("GITHUB_URL")

	app, _ := setupNightlyE2EHandler("test-token")

	req := httptest.NewRequest("GET", "/api/nightly-e2e/run-logs?repo=llm-d/llm-d&runId=123", nil)
	req.Host = "localhost"

	resp, _ := app.Test(req, 5000)
	if resp == nil {
		t.Fatal("expected non-nil response")
	}
	assert.Equal(t, http.StatusOK, resp.StatusCode)

	var result RunLogsResponse
	err := json.NewDecoder(resp.Body).Decode(&result)
	require.NoError(t, err)
	assert.NotEmpty(t, result.Jobs)
}

func TestNightlyE2EHandler_Prewarm(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"workflow_runs":[]}`))
	}))
	defer server.Close()

	os.Setenv("GITHUB_URL", server.URL)
	defer os.Unsetenv("GITHUB_URL")

	handler := NewNightlyE2EHandler("test-token")

	handler.prewarm()

	handler.mu.RLock()
	hasCache := handler.cache != nil
	handler.mu.RUnlock()

	assert.True(t, hasCache, "Prewarm should populate cache")
}

func TestNightlyE2EHandler_ErrorResponse(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		w.Write([]byte("server error"))
	}))
	defer server.Close()

	os.Setenv("GITHUB_URL", server.URL)
	defer os.Unsetenv("GITHUB_URL")

	app, _ := setupNightlyE2EHandler("test-token")

	req := httptest.NewRequest("GET", "/api/nightly-e2e/runs", nil)
	req.Host = "localhost"
	resp, _ := app.Test(req, 10000)

	if resp == nil {
		t.Fatal("expected non-nil response")
	}
	assert.Equal(t, http.StatusOK, resp.StatusCode)

	var result NightlyE2EResponse
	json.NewDecoder(resp.Body).Decode(&result)
}

func TestNightlyE2EHandler_GetRunLogs_NetworkError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()

	os.Setenv("GITHUB_URL", server.URL)
	defer os.Unsetenv("GITHUB_URL")

	app, _ := setupNightlyE2EHandler("test-token")

	req := httptest.NewRequest("GET", "/api/nightly-e2e/run-logs?repo=llm-d/llm-d&runId=123", nil)
	req.Host = "localhost"
	resp, _ := app.Test(req, 5000)

	if resp == nil {
		t.Fatal("expected non-nil response")
	}
	assert.Equal(t, http.StatusBadGateway, resp.StatusCode)
}

func TestNightlyE2EHandler_GetRunLogs_CacheBehavior(t *testing.T) {
	var callCount atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		callCount.Add(1)
		w.Header().Set("Content-Type", "application/json")

		if strings.Contains(r.URL.Path, "/jobs") {
			w.WriteHeader(http.StatusOK)
			w.Write([]byte(`{"jobs":[{"id":1,"name":"test","conclusion":"success","steps":[]}]}`))
			return
		}

		if strings.Contains(r.URL.Path, "/logs") {
			w.WriteHeader(http.StatusOK)
			w.Write([]byte("log output"))
			return
		}

		w.WriteHeader(http.StatusNotFound)
	}))
	defer server.Close()

	os.Setenv("GITHUB_URL", server.URL)
	defer os.Unsetenv("GITHUB_URL")

	app, _ := setupNightlyE2EHandler("test-token")

	req1 := httptest.NewRequest("GET", "/api/nightly-e2e/run-logs?repo=llm-d/llm-d&runId=123", nil)
	req1.Host = "localhost"
	resp1, _ := app.Test(req1, 5000)
	if resp1 == nil {
		t.Fatal("expected non-nil response")
	}
	assert.Equal(t, http.StatusOK, resp1.StatusCode)

	initialCallCount := callCount.Load()

	req2 := httptest.NewRequest("GET", "/api/nightly-e2e/run-logs?repo=llm-d/llm-d&runId=123", nil)
	req2.Host = "localhost"
	resp2, _ := app.Test(req2, 5000)
	if resp2 == nil {
		t.Fatal("expected non-nil response")
	}
	assert.Equal(t, http.StatusOK, resp2.StatusCode)

	// Cache should be used, so call count should not increase
	assert.Equal(t, initialCallCount, callCount.Load(), "Second request should use cache")
}

func TestNightlyE2EHandler_EmptyJobsList(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"jobs":[]}`))
	}))
	defer server.Close()

	os.Setenv("GITHUB_URL", server.URL)
	defer os.Unsetenv("GITHUB_URL")

	app, _ := setupNightlyE2EHandler("test-token")

	req := httptest.NewRequest("GET", "/api/nightly-e2e/run-logs?repo=llm-d/llm-d&runId=123", nil)
	req.Host = "localhost"
	resp, _ := app.Test(req, 5000)

	if resp == nil {
		t.Fatal("expected non-nil response")
	}
	assert.Equal(t, http.StatusOK, resp.StatusCode)

	var result RunLogsResponse
	err := json.NewDecoder(resp.Body).Decode(&result)
	require.NoError(t, err)
	assert.Empty(t, result.Jobs)
}

func TestNightlyE2EResponse_Structure(t *testing.T) {
	conclusion := "success"
	response := NightlyE2EResponse{
		Guides: []NightlyGuideStatus{
			{
				Guide:            "Test",
				Acronym:          "T",
				Platform:         "k8s",
				Repo:             "org/repo",
				WorkflowFile:     "test.yaml",
				Runs:             []NightlyRun{{ID: 1, Conclusion: &conclusion}},
				PassRate:         100,
				Trend:            "up",
				LatestConclusion: &conclusion,
				Model:            "gpt-4",
				GPUType:          "A100",
				GPUCount:         1,
				LLMDImages:       map[string]string{},
				OtherImages:      map[string]string{},
			},
		},
		CachedAt:  "2024-01-01T00:00:00Z",
		FromCache: true,
	}

	assert.Len(t, response.Guides, 1)
	assert.Equal(t, "Test", response.Guides[0].Guide)
	assert.True(t, response.FromCache)
}

func TestRunLogsResponse_Structure(t *testing.T) {
	response := RunLogsResponse{
		Jobs: []JobLog{
			{Name: "test-job", Conclusion: "success", Log: "output"},
		},
	}

	assert.Len(t, response.Jobs, 1)
	assert.Equal(t, "test-job", response.Jobs[0].Name)
}

func TestNightlyE2EHandler_MalformedJSON(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{invalid json`))
	}))
	defer server.Close()

	os.Setenv("GITHUB_URL", server.URL)
	defer os.Unsetenv("GITHUB_URL")

	app, _ := setupNightlyE2EHandler("test-token")

	req := httptest.NewRequest("GET", "/api/nightly-e2e/runs", nil)
	req.Host = "localhost"
	resp, _ := app.Test(req, 5000)

	if resp == nil {
		t.Fatal("expected non-nil response")
	}
	body, _ := io.ReadAll(resp.Body)
	assert.NotEmpty(t, body)
}

// TestNightlyWorkflows_RefreshedFleet pins the monitored nightly E2E workflow
// files to the fleet verified against llm-d/llm-d on 2026-12-07 (issue
// #25473): the previous 13 entries were all deleted upstream, so every run
// query 404'd and the card fell back to fabricated demo history.
func TestNightlyWorkflows_RefreshedFleet(t *testing.T) {
	expected := map[string]bool{
		"nightly-e2e-optimized-baseline-gke-acc-gpu-vllm-x.yaml":             true,
		"nightly-e2e-pd-disaggregation-gke-acc-gpu-vllm-x.yaml":              true,
		"nightly-e2e-wide-ep-gke-acc-gpu-vllm-x.yaml":                        true,
		"nightly-e2e-precise-prefix-cache-routing-gke-acc-gpu-vllm-x.yaml":   true,
		"nightly-e2e-predicted-latency-routing-gke-acc-gpu-vllm-x.yaml":      true,
		"nightly-e2e-workload-autoscaling-keda-epp-gke-acc-gpu-vllm-x.yaml":  true,
		"nightly-e2e-flow-control-gke-acc-gpu-vllm-x.yaml":                   true,
		"nightly-e2e-pod-snapshot-gke-acc-gpu-vllm-x.yaml":                   true,
		"nightly-e2e-multimodal-serving-aggregation-gke-acc-gpu-vllm-x.yaml": true,
		"nightly-e2e-tiered-prefix-cache-cpu-offloading-ocp.yaml":            true,
		"nightly-e2e-optimized-baseline-cks-acc-gpu-vllm-x.yaml":             true,
		"nightly-e2e-pd-disaggregation-cks-acc-gpu-vllm-x.yaml":              true,
		"nightly-e2e-wide-ep-cks-acc-gpu-vllm-x.yaml":                        true,
		"nightly-e2e-precise-prefix-cache-routing-cks-acc-gpu-vllm-x.yaml":   true,
		"nightly-e2e-tiered-prefix-cache-cks-cpu-gpu-vllm-native.yaml":       true,
	}
	got := make(map[string]bool, len(nightlyWorkflows))
	for _, wf := range nightlyWorkflows {
		got[wf.WorkflowFile] = true
	}
	assert.Equal(t, expected, got, "nightlyWorkflows must match the fleet verified on 2026-12-07; a stale entry queries a workflow deleted upstream (issue #25473)")
}

// TestNightlyWorkflows_NoDeletedFleetNames guards against a silent revert to
// the June-2026 fleet, every entry of which is deleted upstream.
func TestNightlyWorkflows_NoDeletedFleetNames(t *testing.T) {
	dead := []string{
		"nightly-e2e-optimized-baseline-ocp.yaml",
		"nightly-e2e-pd-disaggregation-ocp.yaml",
		"nightly-e2e-precise-prefix-cache-ocp.yaml",
		"nightly-e2e-tiered-prefix-cache-ocp.yaml",
		"nightly-e2e-wide-ep-lws-ocp.yaml",
		"nightly-e2e-wva-ocp.yaml",
		"nightly-e2e-optimized-baseline-gke.yaml",
		"nightly-e2e-pd-disaggregation-gke.yaml",
		"nightly-e2e-wide-ep-lws-gke.yaml",
		"nightly-e2e-optimized-baseline-cks.yaml",
		"nightly-e2e-pd-disaggregation-cks.yaml",
		"nightly-e2e-wide-ep-lws-cks.yaml",
		"nightly-e2e-wva-cks.yaml",
	}
	for _, d := range dead {
		for _, wf := range nightlyWorkflows {
			assert.NotEqual(t, d, wf.WorkflowFile, "workflow %q was deleted upstream in June 2026; monitoring it yields no runs (issue #25473)", d)
		}
	}
}
