package api

import (
	"github.com/gofiber/fiber/v2"

	"github.com/kubestellar/console/pkg/api/handlers/compliance"
	ghhandlers "github.com/kubestellar/console/pkg/api/handlers/github"
	"github.com/kubestellar/console/pkg/api/handlers/k8s"
	"github.com/kubestellar/console/pkg/api/handlers/missions"
	"github.com/kubestellar/console/pkg/api/handlers/ops"
	"github.com/kubestellar/console/pkg/api/handlers/proxy"
	"github.com/kubestellar/console/pkg/api/transport"
	"github.com/kubestellar/console/pkg/compliance/residency"
	"github.com/kubestellar/console/pkg/store"
)

type publicRouteGroup struct {
	app         *fiber.App
	store       store.Store
	hub         *transport.Hub
	githubToken string
}

func newPublicRouteGroup(app *fiber.App, store store.Store, hub *transport.Hub, githubToken string) *publicRouteGroup {
	return &publicRouteGroup{
		app:         app,
		store:       store,
		hub:         hub,
		githubToken: githubToken,
	}
}

func (g *publicRouteGroup) Register(publicLimiter, analyticsBodyGuard fiber.Handler, publicAPI fiber.Router) {
	g.app.Get("/api/active-users", publicLimiter, func(c *fiber.Ctx) error {
		wsUsers := g.hub.GetActiveUsersCount()
		demoSessions := g.hub.GetDemoSessionCount()
		wsTotalConns := g.hub.GetTotalConnectionsCount()

		activeUsers := wsUsers
		if demoSessions > wsUsers {
			activeUsers = demoSessions
		}
		totalConnections := wsTotalConns
		if demoSessions > wsTotalConns {
			totalConnections = demoSessions
		}

		return c.JSON(fiber.Map{
			"activeUsers":      activeUsers,
			"totalConnections": totalConnections,
		})
	})

	g.app.Post("/api/active-users", publicLimiter, func(c *fiber.Ctx) error {
		var body struct {
			SessionID string `json:"sessionId"`
		}
		if err := c.BodyParser(&body); err != nil || body.SessionID == "" {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "sessionId required"})
		}
		if !g.hub.RecordDemoSession(body.SessionID) {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"error": "session limit reached"})
		}
		demoCount := g.hub.GetDemoSessionCount()
		return c.JSON(fiber.Map{
			"activeUsers":      demoCount,
			"totalConnections": demoCount,
		})
	})

	nightlyE2EPublic := ghhandlers.NewNightlyE2EHandler(g.githubToken)
	g.app.Get("/api/public/nightly-e2e/runs", publicLimiter, nightlyE2EPublic.GetRuns)
	g.app.Get("/api/public/nightly-e2e/run-logs", publicLimiter, nightlyE2EPublic.GetRunLogs)

	g.app.All("/api/m", publicLimiter, analyticsBodyGuard, proxy.GA4CollectProxy)
	g.app.Get("/api/gtag", publicLimiter, proxy.GA4ScriptProxy)
	g.app.Get("/api/ksc", publicLimiter, proxy.UmamiScriptProxy)
	g.app.Post("/api/send", publicLimiter, analyticsBodyGuard, proxy.UmamiCollectProxy)

	// Browser CSP violation reports (issue #25824): fire-and-forget POSTs to
	// the CSP report-uri target, twin of the csp-report Netlify Function.
	// Unauthenticated by contract (browsers send no credentials), rate-limited
	// by publicLimiter, body-capped in the handler.
	g.app.Post("/api/csp-report", publicLimiter, ops.CSPReportHandler)

	// /api/ping moved to authenticated group (CWE-918 / #16948)
	g.app.Get("/api/youtube/playlist", publicLimiter, proxy.YouTubePlaylistHandler)
	g.app.Get("/api/youtube/thumbnail/:id", publicLimiter, proxy.YouTubeThumbnailProxy)
	g.app.Get("/api/medium/blog", publicLimiter, k8s.MediumBlogHandler)

	missionsHandler := missions.NewMissionsHandler().WithStore(g.store)
	missionsHandler.RegisterPublicRoutes(g.app.Group("/api/missions"))

	complianceFrameworks := compliance.NewComplianceFrameworksHandler(nil)
	complianceFrameworks.RegisterPublicRoutes(g.app.Group("/api/compliance/frameworks", publicLimiter))

	residencyEngine := residency.NewEngine()
	dataResidency := compliance.NewDataResidencyHandler(residencyEngine)
	dataResidency.RegisterPublicRoutes(g.app.Group("/api/compliance/residency", publicLimiter))

	changeControl := compliance.NewChangeControlHandler()
	changeControl.RegisterPublicRoutes(publicAPI)

	sodHandler := compliance.NewSoDHandler()
	sodHandler.RegisterPublicRoutes(publicAPI)

	baaHandler := compliance.NewBAAHandler()
	baaHandler.RegisterPublicRoutes(publicAPI)

	hipaaHandler := compliance.NewHIPAAHandler()
	hipaaHandler.RegisterPublicRoutes(publicAPI)

	gxpHandler := compliance.NewGxPHandler()
	gxpHandler.RegisterPublicRoutes(publicAPI)

	nistHandler := compliance.NewNIST80053Handler()
	nistHandler.RegisterPublicRoutes(publicAPI)

	stigHandler := compliance.NewSTIGHandler()
	stigHandler.RegisterPublicRoutes(publicAPI)

	airgapHandler := ops.NewAirGapHandler()
	airgapHandler.RegisterPublicRoutes(publicAPI)

	fedrampHandler := compliance.NewFedRAMPHandler()
	fedrampHandler.RegisterPublicRoutes(publicAPI)

	sbomHandler := compliance.NewSBOMHandler()
	sbomHandler.RegisterPublicRoutes(publicAPI)
	signingHandler := compliance.NewSigningHandler()
	signingHandler.RegisterPublicRoutes(publicAPI)
	slsaHandler := compliance.NewSLSAHandler()
	slsaHandler.RegisterPublicRoutes(publicAPI)
	licenseHandler := compliance.NewLicenseHandler()
	licenseHandler.RegisterPublicRoutes(publicAPI)
	attestationHandler := compliance.NewAttestationHandler()
	attestationHandler.RegisterPublicRoutes(publicAPI)
}
