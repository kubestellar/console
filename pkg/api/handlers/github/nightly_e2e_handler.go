package github

import (
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/kubestellar/console/pkg/api/handlers/internal/httputil"
	"github.com/kubestellar/console/pkg/client"
	"github.com/kubestellar/console/pkg/safego"
	"golang.org/x/sync/singleflight"
)

// NightlyWorkflow defines a GitHub Actions workflow to monitor.
type NightlyWorkflow struct {
	Repo         string            `json:"repo"`
	WorkflowFile string            `json:"workflowFile"`
	Guide        string            `json:"guide"`
	Acronym      string            `json:"acronym"`
	Platform     string            `json:"platform"`
	Model        string            `json:"model"`
	GPUType      string            `json:"gpuType"`
	GPUCount     int               `json:"gpuCount"`
	GuidePath    string            `json:"-"`           // directory under guides/ in llm-d/llm-d repo
	LLMDImages   map[string]string `json:"llmdImages"`  // llm-d component → tag (populated dynamically)
	OtherImages  map[string]string `json:"otherImages"` // non-llm-d containers → tag
}

// NightlyRun represents a single workflow run from the GitHub Actions API.
// Per-run metadata (Model, GPUType, GPUCount) is populated from the workflow
// defaults so the UI can display infrastructure details per dot on hover.
type NightlyRun struct {
	ID            int64   `json:"id"`
	Status        string  `json:"status"`
	Conclusion    *string `json:"conclusion"`
	CreatedAt     string  `json:"createdAt"`
	UpdatedAt     string  `json:"updatedAt"`
	HTMLURL       string  `json:"htmlUrl"`
	RunNumber     int     `json:"runNumber"`
	FailureReason string  `json:"failureReason,omitempty"`
	Model         string  `json:"model"`
	GPUType       string  `json:"gpuType"`
	GPUCount      int     `json:"gpuCount"`
	Event         string  `json:"event"`
}

// NightlyGuideStatus holds runs and computed stats for a single guide.
type NightlyGuideStatus struct {
	Guide            string            `json:"guide"`
	Acronym          string            `json:"acronym"`
	Platform         string            `json:"platform"`
	Repo             string            `json:"repo"`
	WorkflowFile     string            `json:"workflowFile"`
	Runs             []NightlyRun      `json:"runs"`
	PassRate         int               `json:"passRate"`
	Trend            string            `json:"trend"`
	LatestConclusion *string           `json:"latestConclusion"`
	Model            string            `json:"model"`
	GPUType          string            `json:"gpuType"`
	GPUCount         int               `json:"gpuCount"`
	LLMDImages       map[string]string `json:"llmdImages"`  // llm-d component → tag
	OtherImages      map[string]string `json:"otherImages"` // non-llm-d containers → tag
}

// NightlyE2EResponse is the JSON response from the /api/nightly-e2e/runs endpoint.
type NightlyE2EResponse struct {
	Guides    []NightlyGuideStatus `json:"guides"`
	CachedAt  string               `json:"cachedAt"`
	FromCache bool                 `json:"fromCache"`
}

// JobLog holds the name, conclusion, and truncated log output for one job.
type JobLog struct {
	Name       string `json:"name"`
	Conclusion string `json:"conclusion"`
	Log        string `json:"log"`
}

// RunLogsResponse is the JSON response from the /api/nightly-e2e/run-logs endpoint.
type RunLogsResponse struct {
	Jobs []JobLog `json:"jobs"`
}

// NightlyE2EHandler serves nightly E2E workflow data proxied from GitHub.
type NightlyE2EHandler struct {
	githubToken string
	httpClient  *http.Client

	mu       sync.RWMutex
	cache    *NightlyE2EResponse
	cacheExp time.Time
	// #7053 — singleflight group coalesces concurrent cold-cache GetRuns
	// callers into a single fetchAllWithContext call.
	fetchGroup singleflight.Group

	logMu       sync.RWMutex
	logCache    map[string]*RunLogsResponse // key: "repo/runId"
	logCacheExp map[string]time.Time

	imgMu       sync.RWMutex
	imgCache    map[string]map[string]string // guidePath → image name → tag
	imgCacheExp time.Time
}

// nightlyWorkflows is the canonical list of nightly E2E workflows to monitor.
// GuidePath maps to the directory under guides/ in llm-d/llm-d whose YAML files
// contain the image references. LLMDImages is populated dynamically at runtime.
//
// Every entry was verified against the llm-d/llm-d repository on 2026-12-07:
// workflow state active, a run in the last 24 hours (except the OCP entry,
// whose last run is 2026-06-11 because the OCP fleet was consolidated to a
// single workflow), and the GuidePath directory exists under guides/.
// Model values come from the guide.yaml files (and, for keda-epp and the OCP
// workflow, from the workflow's own slim-transform/config), not from the
// workflow file names. GPUType and GPUCount are display-only strings; only
// Repo and WorkflowFile are used in API calls.
var nightlyWorkflows = []NightlyWorkflow{
	// GKE — vLLM variant of each guide family on the GKE GPU pool (H100 nodes,
	// gke-llm-d-e2e-us-east5-h100-pool)
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-optimized-baseline-gke-acc-gpu-vllm-x.yaml", Guide: "Optimized Baseline", Acronym: "IS", Platform: "GKE", Model: "Qwen/Qwen3-32B", GPUType: "H100", GPUCount: 4, GuidePath: "optimized-baseline"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-pd-disaggregation-gke-acc-gpu-vllm-x.yaml", Guide: "PD Disaggregation", Acronym: "PD", Platform: "GKE", Model: "openai/gpt-oss-120b", GPUType: "H200", GPUCount: 5, GuidePath: "pd-disaggregation"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-wide-ep-gke-acc-gpu-vllm-x.yaml", Guide: "Wide EP", Acronym: "WEP", Platform: "GKE", Model: "deepseek-ai/DeepSeek-R1-0528", GPUType: "H200", GPUCount: 32, GuidePath: "wide-ep"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-precise-prefix-cache-routing-gke-acc-gpu-vllm-x.yaml", Guide: "Precise Prefix Cache", Acronym: "PPC", Platform: "GKE", Model: "Qwen/Qwen3-32B", GPUType: "H100", GPUCount: 4, GuidePath: "precise-prefix-cache-routing"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-predicted-latency-routing-gke-acc-gpu-vllm-x.yaml", Guide: "Predicted Latency Routing", Acronym: "PLR", Platform: "GKE", Model: "Qwen/Qwen3-32B", GPUType: "H100", GPUCount: 4, GuidePath: "predicted-latency-routing"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-workload-autoscaling-keda-epp-gke-acc-gpu-vllm-x.yaml", Guide: "Workload Autoscaling", Acronym: "WA", Platform: "GKE", Model: "Qwen/Qwen3-32B", GPUType: "H100", GPUCount: 4, GuidePath: "workload-autoscaling/keda-epp"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-flow-control-gke-acc-gpu-vllm-x.yaml", Guide: "Flow Control", Acronym: "FC", Platform: "GKE", Model: "Qwen/Qwen3-32B", GPUType: "H100", GPUCount: 4, GuidePath: "flow-control"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-pod-snapshot-gke-acc-gpu-vllm-x.yaml", Guide: "Pod Snapshot", Acronym: "PS", Platform: "GKE", Model: "Qwen/Qwen3-32B", GPUType: "H100", GPUCount: 4, GuidePath: "pod-snapshot"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-multimodal-serving-aggregation-gke-acc-gpu-vllm-x.yaml", Guide: "Multimodal Serving", Acronym: "MM", Platform: "GKE", Model: "Qwen/Qwen3-VL-32B-Instruct", GPUType: "H200", GPUCount: 16, GuidePath: "multimodal-serving/aggregation"},
	// OCP — the only OCP nightly workflow left upstream
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-tiered-prefix-cache-cpu-offloading-ocp.yaml", Guide: "Tiered Prefix Cache", Acronym: "TPC", Platform: "OCP", Model: "Qwen3-32B", GPUType: "H100", GPUCount: 2, GuidePath: "tiered-prefix-cache"},
	// CKS — vLLM variant of each guide family on the CKS (CoreWeave) GPU cluster
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-optimized-baseline-cks-acc-gpu-vllm-x.yaml", Guide: "Optimized Baseline", Acronym: "IS", Platform: "CKS", Model: "Qwen/Qwen3-32B", GPUType: "H200", GPUCount: 4, GuidePath: "optimized-baseline"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-pd-disaggregation-cks-acc-gpu-vllm-x.yaml", Guide: "PD Disaggregation", Acronym: "PD", Platform: "CKS", Model: "openai/gpt-oss-120b", GPUType: "H200", GPUCount: 5, GuidePath: "pd-disaggregation"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-wide-ep-cks-acc-gpu-vllm-x.yaml", Guide: "Wide EP", Acronym: "WEP", Platform: "CKS", Model: "deepseek-ai/DeepSeek-R1-0528", GPUType: "H200", GPUCount: 32, GuidePath: "wide-ep"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-precise-prefix-cache-routing-cks-acc-gpu-vllm-x.yaml", Guide: "Precise Prefix Cache", Acronym: "PPC", Platform: "CKS", Model: "Qwen/Qwen3-32B", GPUType: "H200", GPUCount: 4, GuidePath: "precise-prefix-cache-routing"},
	{Repo: "llm-d/llm-d", WorkflowFile: "nightly-e2e-tiered-prefix-cache-cks-cpu-gpu-vllm-native.yaml", Guide: "Tiered Prefix Cache", Acronym: "TPC", Platform: "CKS", Model: "Qwen/Qwen3-32B", GPUType: "H200", GPUCount: 4, GuidePath: "tiered-prefix-cache"},
}

// isAllowedRepo checks if a repo is in the allowlist derived from nightlyWorkflows.
// SECURITY: Prevents arbitrary GitHub API calls via user-controlled repo parameter.
func isAllowedRepo(repo string) bool {
	for _, w := range nightlyWorkflows {
		if w.Repo == repo {
			return true
		}
	}
	return false
}

func NewNightlyE2EHandler(githubToken string) *NightlyE2EHandler {
	h := &NightlyE2EHandler{
		githubToken: githubToken,
		httpClient:  client.External,
		logCache:    make(map[string]*RunLogsResponse),
		logCacheExp: make(map[string]time.Time),
		imgCache:    make(map[string]map[string]string),
	}
	safego.GoWith("nightly-e2e/prewarm", func() { h.prewarm() })
	return h
}

// GetRuns returns aggregated nightly E2E workflow data.
// Cache TTL is 2 min when jobs are in progress, 5 min when idle.
func (h *NightlyE2EHandler) GetRuns(c *fiber.Ctx) error {
	// Check cache
	h.mu.RLock()
	if h.cache != nil && time.Now().Before(h.cacheExp) {
		resp := *h.cache
		resp.FromCache = true
		h.mu.RUnlock()
		return c.JSON(resp)
	}
	h.mu.RUnlock()

	// #7053 — Use singleflight to coalesce concurrent cold-cache fetches
	// into a single fetchAllWithContext call, preventing N × 17+ goroutine fan-out.
	v, err, _ := h.fetchGroup.Do("runs", func() (interface{}, error) {
		return h.fetchAllWithContext(c.UserContext())
	})
	if err != nil {
		slog.Error("failed to fetch nightly E2E data", "error", err)
		return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{
			"error": "failed to fetch nightly E2E data",
		})
	}
	resp := v.(*NightlyE2EResponse)

	// Use shorter cache TTL when any jobs are in progress
	ttl := nightlyCacheIdleTTL
	if hasInProgressRuns(resp.Guides) {
		ttl = nightlyCacheActiveTTL
	}

	// Update cache
	h.mu.Lock()
	h.cache = resp
	h.cacheExp = time.Now().Add(ttl)
	h.mu.Unlock()

	return c.JSON(resp)
}

// GetRunLogs fetches GitHub Actions logs for a specific workflow run.
// Query params: repo (e.g. "llm-d/llm-d"), runId (numeric).
// Returns JSON with job names and their truncated log output.
func (h *NightlyE2EHandler) GetRunLogs(c *fiber.Ctx) error {
	repo := c.Query("repo")
	runID := c.QueryInt("runId", 0)
	if repo == "" || runID == 0 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "repo and runId query params are required",
		})
	}

	// SECURITY: Validate repo against allowlist derived from nightlyWorkflows
	if !isAllowedRepo(repo) {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "repo is not in the allowed list of monitored repositories",
		})
	}

	cacheKey := fmt.Sprintf("%s/%d", repo, runID)

	// Check cache
	h.logMu.RLock()
	if cached, ok := h.logCache[cacheKey]; ok {
		if time.Now().Before(h.logCacheExp[cacheKey]) {
			h.logMu.RUnlock()
			return c.JSON(cached)
		}
	}
	h.logMu.RUnlock()

	ctx := c.UserContext()

	// Fetch jobs for this run
	jobsURL := fmt.Sprintf("%s/repos/%s/actions/runs/%d/jobs?per_page=30",
		httputil.ResolveGitHubAPIBase(), repo, runID)

	req, err := http.NewRequestWithContext(ctx, "GET", jobsURL, nil)
	if err != nil {
		slog.Warn("[NightlyE2E] internal error", "error", err)
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "internal server error"})
	}
	req.Header.Set("Accept", "application/vnd.github.v3+json")
	if h.githubToken != "" {
		req.Header.Set("Authorization", "Bearer "+h.githubToken)
	}

	resp, err := h.httpClient.Do(req)
	if err != nil {
		slog.Warn("[NightlyE2E] bad gateway", "error", err)
		return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{"error": "bad gateway"})
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		// #7055 — Use LimitReader to prevent unbounded memory on large error pages.
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, maxErrorBodyBytes))
		if readErr != nil {
			body = []byte("(failed to read response body)")
		}
		slog.Error("[NightlyE2E] GitHub API error fetching run jobs", "status", resp.StatusCode, "body", string(body))
		return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{
			"error": "upstream API error",
		})
	}

	var jobData struct {
		Jobs []struct {
			ID         int64   `json:"id"`
			Name       string  `json:"name"`
			Conclusion *string `json:"conclusion"`
		} `json:"jobs"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&jobData); err != nil {
		slog.Warn("[NightlyE2E] internal error", "error", err)
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "internal server error"})
	}

	// Fetch logs for failed jobs concurrently (limit concurrency)
	type logResult struct {
		idx int
		log JobLog
	}
	ch := make(chan logResult, len(jobData.Jobs))
	sem := make(chan struct{}, maxLogFetchJobs)

	for i, job := range jobData.Jobs {
		conclusion := ""
		if job.Conclusion != nil {
			conclusion = *job.Conclusion
		}
		// Only fetch logs for failed jobs to limit API calls and payload
		if conclusion != "failure" {
			ch <- logResult{idx: i, log: JobLog{Name: job.Name, Conclusion: conclusion}}
			continue
		}
		sem <- struct{}{}
		safego.GoWith("nightly-e2e-fetch-job-logs", func() {
			defer func() { <-sem }()
			logText := h.fetchJobLog(ctx, repo, job.ID)
			ch <- logResult{idx: i, log: JobLog{Name: job.Name, Conclusion: conclusion, Log: logText}}
		})
	}

	logs := make([]JobLog, len(jobData.Jobs))
	for range jobData.Jobs {
		r := <-ch
		logs[r.idx] = r.log
	}

	result := &RunLogsResponse{Jobs: logs}

	// Cache result, evicting expired entries first to bound map growth.
	// Without eviction, unique runId values from the public endpoint
	// (unauthenticated, rate-limited but accessible) accumulate indefinitely.
	h.logMu.Lock()
	if len(h.logCache) >= maxLogCacheEntries {
		now := time.Now()
		for k, exp := range h.logCacheExp {
			if now.After(exp) {
				delete(h.logCache, k)
				delete(h.logCacheExp, k)
			}
		}
		// If still at capacity after evicting expired entries, drop the oldest entry.
		if len(h.logCache) >= maxLogCacheEntries {
			for k := range h.logCacheExp {
				delete(h.logCache, k)
				delete(h.logCacheExp, k)
				break
			}
		}
	}
	h.logCache[cacheKey] = result
	h.logCacheExp[cacheKey] = time.Now().Add(logCacheTTL)
	h.logMu.Unlock()

	return c.JSON(result)
}

func computePassRate(runs []NightlyRun) int {
	var completed, passed int
	for _, r := range runs {
		if r.Status == "completed" {
			completed++
			if r.Conclusion != nil && *r.Conclusion == "success" {
				passed++
			}
		}
	}
	if completed == 0 {
		return 0
	}
	return int(float64(passed) / float64(completed) * 100)
}

func computeTrend(runs []NightlyRun) string {
	if len(runs) < 4 {
		return "steady"
	}
	recent := runs[:3]
	older := runs[3:]

	recentPass := successRate(recent)
	olderPass := successRate(older)

	if recentPass > olderPass+0.1 {
		return "up"
	}
	if recentPass < olderPass-0.1 {
		return "down"
	}
	return "steady"
}

func hasInProgressRuns(guides []NightlyGuideStatus) bool {
	for _, g := range guides {
		for _, r := range g.Runs {
			if r.Status == "in_progress" {
				return true
			}
		}
	}
	return false
}

func successRate(runs []NightlyRun) float64 {
	if len(runs) == 0 {
		return 0
	}
	var passed int
	for _, r := range runs {
		if r.Conclusion != nil && *r.Conclusion == "success" {
			passed++
		}
	}
	return float64(passed) / float64(len(runs))
}
