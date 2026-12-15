package api

import (
	"context"
	"log/slog"

	"github.com/gofiber/fiber/v2"

	"github.com/kubestellar/console/pkg/api/handlers/benchmarks"
	"github.com/kubestellar/console/pkg/api/handlers/k8s"
	"github.com/kubestellar/console/pkg/api/handlers/mcp"
	"github.com/kubestellar/console/pkg/api/handlers/ops"
	"github.com/kubestellar/console/pkg/api/handlers/proxy"
	"github.com/kubestellar/console/pkg/kagent"
	"github.com/kubestellar/console/pkg/kagentiprovider"
)

// setupIntegrationsRoutes registers MCP, timeline, benchmark, GPU, and agent integrations.
func (s *Server) setupIntegrationsRoutes(routes *routeSetupContext) {
	api := routes.protectedAPI()

	timeline := ops.NewTimelineHandler(s.store, s.k8sClient)
	api.Get("/timeline", timeline.GetTimeline)
	timeline.StartEventCollector(s.lifecycle.done)
	// Retained on the Server so setupStellarRoutes (which runs after this)
	// can fan the collector's events into Stellar's pipeline (#25490).
	s.timeline = timeline

	mcpHandlers := mcp.NewMCPHandlers(s.bridge, s.k8sClient, s.store)
	clusterDiscoveryAuth := routes.jwtAuth
	if s.config.DevMode {
		clusterDiscoveryAuth = func(c *fiber.Ctx) error { return c.Next() }
	}
	s.app.Get("/api/mcp/clusters", routes.bodyGuard, routes.csrfGuard, clusterDiscoveryAuth, mcpHandlers.ListClusters)
	s.app.Get("/api/mcp/clusters/health", routes.bodyGuard, routes.csrfGuard, clusterDiscoveryAuth, mcpHandlers.GetAllClusterHealth)

	namespaces := routes.namespaces
	if namespaces == nil {
		namespaces = k8s.NewNamespaceHandler(s.store, s.k8sClient)
		routes.namespaces = namespaces
	}
	s.setupMCPRoutes(api, namespaces)
	s.setupGitOpsRoutes(api)
	s.setupK8sResourceRoutes(api, routes.aiLimiter)

	benchmarkHandlers := benchmarks.NewBenchmarkHandlers(s.config.BenchmarkGoogleDriveAPIKey, s.config.BenchmarkFolderID)
	api.Get("/benchmarks/reports", benchmarkHandlers.GetReports)
	api.Get("/benchmarks/reports/stream", benchmarkHandlers.StreamReports)

	gpuCapacity := k8s.ClusterCapacityProvider(func(ctx context.Context, cluster string) int {
		if s.k8sClient == nil {
			return 0
		}
		nodes, err := s.k8sClient.GetNodes(ctx, cluster)
		if err != nil {
			return 0
		}
		total := 0
		for _, n := range nodes {
			total += n.GPUCount
		}
		return total
	})
	gpuHandler := k8s.NewGPUHandler(s.store, gpuCapacity, s.k8sClient)
	api.Post("/gpu/reservations", gpuHandler.CreateReservation)
	api.Get("/gpu/reservations", gpuHandler.ListReservations)
	api.Get("/gpu/reservations/:id", gpuHandler.GetReservation)
	api.Put("/gpu/reservations/:id", gpuHandler.UpdateReservation)
	api.Delete("/gpu/reservations/:id", gpuHandler.DeleteReservation)
	api.Get("/gpu/reservations/:id/utilization", gpuHandler.GetReservationUtilization)
	api.Get("/gpu/utilizations", gpuHandler.GetBulkUtilizations)

	gadgetHandler := k8s.NewGadgetHandler(s.bridge, s.store)
	api.Get("/gadget/status", gadgetHandler.GetStatus)
	api.Get("/gadget/tools", gadgetHandler.GetTools)
	api.Post("/gadget/trace", gadgetHandler.RunTrace)

	kagentClient := kagent.NewKagentClientFromEnv()
	kagentHandler := proxy.NewKagentProxyHandler(kagentClient, s.store)
	api.Get("/kagent/status", kagentHandler.GetStatus)
	api.Get("/kagent/agents", kagentHandler.ListAgents)
	api.Post("/kagent/chat", kagentHandler.Chat)
	api.Post("/kagent/tools/call", kagentHandler.CallTool)

	kagentiProviderClient := kagentiprovider.NewKagentiClientFromEnv()
	var kagentiConfigManager kagentiprovider.ConfigManager
	if manager, err := kagentiprovider.NewKubernetesConfigManagerFromEnv(); err != nil {
		slog.Debug("kagenti config manager unavailable", "error", err)
	} else {
		kagentiConfigManager = manager
	}
	kagentiProviderHandler := proxy.NewKagentiProviderProxyHandler(kagentiProviderClient, kagentiConfigManager, s.k8sClient, s.store)
	api.Get("/kagenti-provider/status", kagentiProviderHandler.GetStatus)
	api.Get("/kagenti-provider/agents", kagentiProviderHandler.ListAgents)
	api.Get("/kagenti-provider/tools", kagentiProviderHandler.GetTools)
	api.Patch("/kagenti-provider/config", kagentiProviderHandler.UpdateConfig)
	api.Post("/kagenti-provider/chat", kagentiProviderHandler.Chat)
	api.Post("/kagenti-provider/tools/call", kagentiProviderHandler.CallTool)
	api.Post("/kagenti-provider/tools/call-direct", kagentiProviderHandler.CallToolDirect)
}
