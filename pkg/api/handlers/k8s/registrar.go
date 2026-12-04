package k8s

import (
	"github.com/gofiber/fiber/v2"

	"github.com/kubestellar/console/pkg/api/handlers"
)

// Register wires the MCS, Gateway API, CRD, Lima, ServiceExport,
// admission-webhook, and topology handlers onto router, using the shared
// multi-cluster client and transport hub. It preserves the exact route
// order the setupK8sResourceRoutes function registered by hand before epic
// #23685 phase 2 (#23725 slice 2b.6), so fiber's first-match semantics
// (e.g. /mcs/exports vs /mcs/exports/:cluster/:namespace/:name) are
// unchanged.
//
// Workload/cluster-group wiring is not included: those handlers own
// side-effectful startup (LoadPersistedClusterGroups, StartCacheRefresh)
// and are stored on the server's background group, which is not a concern
// this registrar carries. They stay wired directly in
// setupK8sResourceRoutes.
func Register(router fiber.Router, deps handlers.Deps) {
	mcsHandlers := NewMCSHandlers(deps.K8sClient, deps.Hub)
	router.Get("/mcs/status", mcsHandlers.GetMCSStatus)
	router.Get("/mcs/exports", mcsHandlers.ListServiceExports)
	router.Get("/mcs/exports/:cluster/:namespace/:name", mcsHandlers.GetServiceExport)
	// Create/Delete ServiceExport routes removed in #7993 Phase 1.5 PR B.
	router.Get("/mcs/imports", mcsHandlers.ListServiceImports)
	router.Get("/mcs/imports/:cluster/:namespace/:name", mcsHandlers.GetServiceImport)

	gatewayHandlers := NewGatewayHandlers(deps.K8sClient, deps.Hub)
	router.Get("/gateway/status", gatewayHandlers.GetGatewayAPIStatus)
	router.Get("/gateway/gateways", gatewayHandlers.ListGateways)
	router.Get("/gateway/gateways/:cluster/:namespace/:name", gatewayHandlers.GetGateway)
	router.Get("/gateway/httproutes", gatewayHandlers.ListHTTPRoutes)
	router.Get("/gateway/httproutes/:cluster/:namespace/:name", gatewayHandlers.GetHTTPRoute)

	crdHandlers := NewCRDHandlers(deps.K8sClient)
	router.Get("/crds", crdHandlers.ListCRDs)

	limaHandlers := NewLimaHandlers(deps.K8sClient)
	router.Get("/lima", limaHandlers.ListLima)

	svcExportHandlers := NewServiceExportHandlers(deps.K8sClient)
	router.Get("/service-exports", svcExportHandlers.ListServiceExports)

	webhookHandlers := NewWebhookHandlers(deps.K8sClient)
	router.Get("/admission-webhooks", webhookHandlers.ListWebhooks)

	topologyHandlers := NewTopologyHandlers(deps.K8sClient, deps.Hub)
	router.Get("/topology", topologyHandlers.GetTopology)
}
