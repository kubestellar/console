package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/gofiber/fiber/v2"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kubestellar/console/pkg/store"
)

// pingStore adapts a fixed ping result onto the store.Store interface for the
// health-route tests (issue #26904): a store whose database is un-writable
// must fail /health/ready and surface "store":"unavailable" on /health while
// /healthz keeps answering ok.
type pingStore struct {
	store.Store
	pingErr error
}

func (p *pingStore) PingContext(ctx context.Context) error { return p.pingErr }

func newHealthTestServer(t *testing.T, cfg Config) *Server {
	t.Helper()

	s := &Server{
		app:       fiber.New(fiber.Config{ErrorHandler: customErrorHandler}),
		config:    cfg,
		auth:      newAuthRuntime(),
		lifecycle: newServerLifecycle(nil),
	}
	s.setupHealthRoutes()
	return s
}

func TestHealthRoutes_StatusEndpoints(t *testing.T) {
	server := newHealthTestServer(t, Config{
		ServerConfig: ServerConfig{
			ConsoleProject:    "kubestellar",
			EnabledDashboards: "overview, usage , , cost",
		},
		BrandConfig: BrandConfig{
			BrandAppName:      "KubeStellar Console",
			BrandAppShortName: "KubeStellar",
			BrandTagline:      "multi-cluster first",
		},
	})

	tests := []struct {
		name string
		path string
		want map[string]any
	}{
		{
			name: "healthz returns ok status",
			path: "/healthz",
			want: map[string]any{"status": "ok"},
		},
		{
			name: "health returns version info",
			path: "/health",
			want: map[string]any{
				"status":                    "ok",
				"version":                   Version,
				"oauth_configured":          false,
				"in_cluster":                false,
				"no_local_agent":            false,
				"suppress_optional_pollers": false,
				"install_method":            detectInstallMethod(false),
				"project":                   "kubestellar",
			},
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, tt.path, nil)
			req.Host = "localhost"
			resp, err := server.app.Test(req)
			require.NoError(t, err)
			defer resp.Body.Close()

			require.Equal(t, http.StatusOK, resp.StatusCode)

			var body map[string]any
			require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
			for key, want := range tt.want {
				assert.Equal(t, want, body[key])
			}

			if tt.path == "/health" {
				assert.Equal(t, []any{"overview", "usage", "cost"}, body["enabled_dashboards"])

				workloads, ok := body["workloads"].(map[string]any)
				require.True(t, ok)
				assert.Equal(t, false, workloads["quantum_kc_demo_available"])

				branding, ok := body["branding"].(map[string]any)
				require.True(t, ok)
				assert.Equal(t, "KubeStellar Console", branding["appName"])
				assert.Equal(t, "KubeStellar", branding["appShortName"])
				assert.Equal(t, "multi-cluster first", branding["tagline"])
				assert.Equal(t, true, branding["showStarDecoration"])
			}
		})
	}
}

func TestHealthRoutes_ShuttingDownFailsReadinessProbe(t *testing.T) {
	// Kubernetes readiness/liveness probes only look at the HTTP status code, so a
	// draining pod (watchdog.enabled=false, using /healthz as the readiness path)
	// must return a non-2xx status once shutdown has started — the JSON body alone
	// is not enough to stop traffic from being routed to it.
	server := newHealthTestServer(t, Config{})
	atomic.StoreInt32(&server.lifecycle.shuttingDown, 1)

	tests := []struct {
		name       string
		path       string
		wantStatus string
	}{
		{name: "healthz fails readiness while shutting down", path: "/healthz", wantStatus: "shutting_down"},
		{name: "health fails readiness while shutting down", path: "/health", wantStatus: "shutting_down"},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, tt.path, nil)
			req.Host = "localhost"
			resp, err := server.app.Test(req)
			require.NoError(t, err)
			defer resp.Body.Close()

			require.Equal(t, http.StatusServiceUnavailable, resp.StatusCode)

			var body map[string]any
			require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
			assert.Equal(t, tt.wantStatus, body["status"])
		})
	}
}

func TestHealthRoutes_VersionEndpoint(t *testing.T) {
	originalBuildInfo := buildInfo
	buildInfo = BuildInfo{
		GoVersion:   "go1.test",
		VCSRevision: "abc123",
		VCSTime:     "2026-06-09T00:00:00Z",
		VCSModified: "true",
	}
	t.Cleanup(func() {
		buildInfo = originalBuildInfo
	})

	server := newHealthTestServer(t, Config{})

	req := httptest.NewRequest(http.MethodGet, "/api/version", nil)
	req.Host = "localhost"
	resp, err := server.app.Test(req)
	require.NoError(t, err)
	defer resp.Body.Close()

	require.Equal(t, http.StatusOK, resp.StatusCode)

	var body map[string]any
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
	assert.Equal(t, Version, body["version"])
	assert.Equal(t, "go1.test", body["go_version"])
	assert.Equal(t, "abc123", body["git_commit"])
	assert.Equal(t, "2026-06-09T00:00:00Z", body["git_time"])
	assert.Equal(t, true, body["git_dirty"])
}

// TestHealthRoutes_StoreReadinessArm is the regression test for issue
// #26904: no probe on any deployment path checked the SQLite store, so a
// console with an un-writable database (full disk, lost PVC, read-only or
// corrupted file) served 200 ok on every health surface while every
// authenticated request returned 500 within the 30s user-validation cache.
// The readiness arm must fail closed on a dead store while the liveness
// path (/healthz) stays green so the pod is not crash-looped.
func TestHealthRoutes_StoreReadinessArm(t *testing.T) {
	newServerWithStore := func(pingErr error) *Server {
		s := newHealthTestServer(t, Config{})
		s.store = &pingStore{pingErr: pingErr}
		return s
	}

	t.Run("healthy store passes readiness and reports ok", func(t *testing.T) {
		server := newServerWithStore(nil)

		req := httptest.NewRequest(http.MethodGet, "/health/ready", nil)
		req.Host = "localhost"
		resp, err := server.app.Test(req)
		require.NoError(t, err)
		defer resp.Body.Close()
		require.Equal(t, http.StatusOK, resp.StatusCode)

		var body map[string]any
		require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
		assert.Equal(t, "ready", body["status"])

		req = httptest.NewRequest(http.MethodGet, "/health", nil)
		req.Host = "localhost"
		resp, err = server.app.Test(req)
		require.NoError(t, err)
		defer resp.Body.Close()
		require.Equal(t, http.StatusOK, resp.StatusCode)

		body = map[string]any{}
		require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
		assert.Equal(t, "ok", body["status"])
		assert.Equal(t, "ok", body["store"])
	})

	t.Run("dead store fails readiness with 503 store_unavailable", func(t *testing.T) {
		server := newServerWithStore(assert.AnError)

		req := httptest.NewRequest(http.MethodGet, "/health/ready", nil)
		req.Host = "localhost"
		resp, err := server.app.Test(req)
		require.NoError(t, err)
		defer resp.Body.Close()
		require.Equal(t, http.StatusServiceUnavailable, resp.StatusCode)

		var body map[string]any
		require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
		assert.Equal(t, "store_unavailable", body["status"])
	})

	t.Run("dead store surfaces unavailable on /health body but keeps 200", func(t *testing.T) {
		// The watchdog's poll reads status "ok" or "degraded" as
		// backend-healthy; the store leg must therefore travel as a body
		// field, not as a status change, and /health/ready carries the 503.
		server := newServerWithStore(assert.AnError)

		req := httptest.NewRequest(http.MethodGet, "/health", nil)
		req.Host = "localhost"
		resp, err := server.app.Test(req)
		require.NoError(t, err)
		defer resp.Body.Close()
		require.Equal(t, http.StatusOK, resp.StatusCode)

		var body map[string]any
		require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
		assert.Equal(t, "ok", body["status"])
		assert.Equal(t, "unavailable", body["store"])
	})

	t.Run("dead store keeps /healthz liveness green", func(t *testing.T) {
		// A store failure must not crash-loop the pod: /healthz is the
		// liveness path when watchdog.enabled=false.
		server := newServerWithStore(assert.AnError)

		req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
		req.Host = "localhost"
		resp, err := server.app.Test(req)
		require.NoError(t, err)
		defer resp.Body.Close()
		require.Equal(t, http.StatusOK, resp.StatusCode)
	})

	t.Run("draining takes precedence over store state on readiness", func(t *testing.T) {
		server := newServerWithStore(nil)
		atomic.StoreInt32(&server.lifecycle.shuttingDown, 1)

		req := httptest.NewRequest(http.MethodGet, "/health/ready", nil)
		req.Host = "localhost"
		resp, err := server.app.Test(req)
		require.NoError(t, err)
		defer resp.Body.Close()
		require.Equal(t, http.StatusServiceUnavailable, resp.StatusCode)

		var body map[string]any
		require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
		assert.Equal(t, "shutting_down", body["status"])
	})
}
