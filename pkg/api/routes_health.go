package api

import (
	"strings"
	"sync/atomic"

	"github.com/gofiber/fiber/v2"

	"github.com/kubestellar/console/pkg/api/metrics"
)

// isQuantumWorkloadRunning detects if quantum-kc-demo is running in any cluster.
func (s *Server) isQuantumWorkloadRunning() bool {
	if s.quantumCache == nil {
		return false
	}
	return s.quantumCache.isRunning(s.k8sClient)
}

// storeReady pings the store with the request's context and reports whether
// it answered (issue #26904). A nil store reports healthy: the health test
// server and store-less unit servers never set one, and NewServer makes
// store initialization fatal, so a live production server always has a
// store to check. Failures are counted by PingContext itself on
// console_store_readiness_failures_total.
func (s *Server) storeReady(c *fiber.Ctx) bool {
	if s.store == nil {
		return true
	}
	return s.store.PingContext(c.Context()) == nil
}

// setupHealthRoutes registers the /healthz, /health, /health/ready, and
// /api/version endpoints. These are unauthenticated and used by load
// balancers, liveness probes, readiness probes, and the frontend boot
// sequence.
func (s *Server) setupHealthRoutes() {
	// Prometheus self-metrics — request counts/latency (bounded labels: method,
	// registered route pattern, status). Unauthenticated, matching the /health
	// and /healthz convention; pulled only by an operator's own Prometheus.
	// See pkg/api/metrics for the metric definitions and issue #23055.
	s.app.Get("/metrics", metrics.Handler())

	// Minimal probe endpoint for load balancers and k8s liveness checks.
	// Returns only status — no configuration metadata. It intentionally does
	// NOT ping the store: /healthz doubles as the liveness path when
	// watchdog.enabled=false, and a hard store failure must not crash-loop
	// the pod (the readiness contract is carried by /health/ready instead,
	// issue #26904).
	s.app.Get("/healthz", func(c *fiber.Ctx) error {
		if s.lifecycle != nil && atomic.LoadInt32(&s.lifecycle.shuttingDown) == 1 {
			// Kubernetes readiness probes gate traffic on the HTTP status code alone,
			// not the JSON body, so a draining pod must fail the probe with a non-2xx
			// status to stop receiving new requests. This matters when
			// watchdog.enabled=false, since /watchdog/ready is otherwise used as the
			// readiness path instead of /healthz.
			return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{"status": "shutting_down"})
		}
		return c.JSON(fiber.Map{"status": "ok"})
	})

	// Store readiness arm (issue #26904): the SQLite store is required to
	// serve any authenticated request (auth_user_validation re-validates via
	// store.GetUser past a 30s cache) and to persist every audit entry, so
	// readiness must fail when the store cannot answer. Both install paths
	// (Helm and kustomize) point the readinessProbe here when
	// watchdog.enabled=false, and when the watchdog is enabled its own
	// /watchdog/ready 503s on a 503 here within one poll interval.
	//
	// Registered BEFORE /health so the route table matches the path tree:
	// Fiber matches exact paths, so /health is unaffected either way.
	s.app.Get("/health/ready", func(c *fiber.Ctx) error {
		if s.lifecycle != nil && atomic.LoadInt32(&s.lifecycle.shuttingDown) == 1 {
			// Draining takes precedence over every dependency check: a pod that
			// is shutting down must stop receiving traffic regardless of store
			// state.
			return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{"status": "shutting_down"})
		}
		if !s.storeReady(c) {
			return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{"status": "store_unavailable"})
		}
		return c.JSON(fiber.Map{"status": "ready"})
	})

	// Health check — returns version and UI configuration for the frontend.
	// Build metadata (go_version, git_commit, etc.) lives in /api/version.
	s.app.Get("/health", func(c *fiber.Ctx) error {
		if s.lifecycle != nil && atomic.LoadInt32(&s.lifecycle.shuttingDown) == 1 {
			// See the /healthz handler above: the status code, not the body, is what
			// stops a draining pod from receiving new traffic.
			return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{"status": "shutting_down", "version": Version})
		}
		inCluster := s.k8sClient != nil && s.k8sClient.IsInCluster()

		healthStatus := "ok"
		if s.k8sClient != nil {
			cachedHealth := s.k8sClient.GetCachedHealth()
			if len(cachedHealth) > 0 {
				anyReachable := false
				for _, h := range cachedHealth {
					if h != nil && h.Reachable {
						anyReachable = true
						break
					}
				}
				if !anyReachable {
					healthStatus = "degraded"
				}
			}
		}

		// Store leg (issue #26904): the watchdog polls /health on the default
		// install path and reads status "ok" or "degraded" as backend-healthy,
		// so the body alone can never mark the backend down for a store
		// failure — the "store" field carries that signal without changing
		// the poll's contract, and /health/ready carries the 503.
		storeStatus := "ok"
		if !s.storeReady(c) {
			storeStatus = "unavailable"
		}

		noLocalAgent := s.config.NoLocalAgent || inCluster

		resp := fiber.Map{
			"status":                    healthStatus,
			"store":                     storeStatus,
			"version":                   Version,
			"oauth_configured":          s.oauthConfigured(),
			"in_cluster":                inCluster,
			"no_local_agent":            noLocalAgent,
			"suppress_optional_pollers": s.config.SuppressOptionalPollers,
			"install_method":            detectInstallMethod(inCluster),
			"project":                   s.config.ConsoleProject,
			"workloads": fiber.Map{
				"quantum_kc_demo_available": s.isQuantumWorkloadRunning(),
			},
			"branding": fiber.Map{
				"appName":            s.config.BrandAppName,
				"appShortName":       s.config.BrandAppShortName,
				"tagline":            s.config.BrandTagline,
				"logoUrl":            s.config.BrandLogoURL,
				"faviconUrl":         s.config.BrandFaviconURL,
				"themeColor":         s.config.BrandThemeColor,
				"docsUrl":            s.config.BrandDocsURL,
				"communityUrl":       s.config.BrandCommunityURL,
				"websiteUrl":         s.config.BrandWebsiteURL,
				"issuesUrl":          s.config.BrandIssuesURL,
				"repoUrl":            s.config.BrandRepoURL,
				"hostedDomain":       s.config.BrandHostedDomain,
				"showStarDecoration": s.config.ConsoleProject == "kubestellar",
				"showAdopterNudge":   s.config.ConsoleProject == "kubestellar",
				"showDemoToLocalCTA": s.config.ConsoleProject == "kubestellar",
				"showRewards":        s.config.ConsoleProject == "kubestellar",
				"showLinkedInShare":  s.config.ConsoleProject == "kubestellar",
			},
		}
		if s.config.EnabledDashboards != "" {
			dashboards := strings.Split(s.config.EnabledDashboards, ",")
			trimmed := make([]string, 0, len(dashboards))
			for _, d := range dashboards {
				if t := strings.TrimSpace(d); t != "" {
					trimmed = append(trimmed, t)
				}
			}
			if len(trimmed) > 0 {
				resp["enabled_dashboards"] = trimmed
			}
		} else if presetDashboards := getProjectDashboards(s.config.ConsoleProject); presetDashboards != nil {
			resp["enabled_dashboards"] = presetDashboards
		}
		return c.JSON(resp)
	})

	// Version endpoint — lightweight, returns only build metadata.
	// In dev mode (go run), VCS info from debug.ReadBuildInfo() may be empty,
	// so we fall back to git commands for commit and time.
	s.app.Get("/api/version", func(c *fiber.Ctx) error {
		gitCommit := buildInfo.VCSRevision
		gitTime := buildInfo.VCSTime
		gitDirty := buildInfo.VCSModified == "true"

		if gitCommit == "" {
			gitCommit = gitFallbackRevision()
		}
		if gitTime == "" {
			gitTime = gitFallbackTime()
		}

		return c.JSON(fiber.Map{
			"version":    Version,
			"go_version": buildInfo.GoVersion,
			"git_commit": gitCommit,
			"git_time":   gitTime,
			"git_dirty":  gitDirty,
		})
	})
}
