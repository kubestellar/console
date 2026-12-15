package api

import (
	"log/slog"

	"github.com/kubestellar/console/pkg/api/handlers/stellar"
)

// setupStellarRoutes registers all Stellar AI agent endpoints through a focused
// route group so the server only orchestrates wiring.
func (s *Server) setupStellarRoutes(routes *routeSetupContext) {
	stelStore, ok := s.store.(stellar.Store)
	if !ok {
		slog.Warn("[Server] store does not implement stellar.Store — stellar routes will not be registered")
		return
	}

	group := newStellarRouteGroup(stelStore, s.k8sClient, s.lifecycle.done, s.store)
	group.Register(routes.protectedAPI())

	// Fan the timeline collector's events into Stellar's pipeline (#25490).
	// SetStellarEventSink existed for exactly this hop but had no production
	// call site, so the collector path was dead: the 60-second journal poll
	// stored events but never reached ProcessEvent, leaving the LLM evaluator
	// and auto-tend blind to everything except direct test injection. The
	// sink is optional by design, so a missing timeline handler (nil in
	// reduced test wiring) is a no-op, not an error.
	if s.timeline != nil {
		s.timeline.SetStellarEventSink(group.handler)
	}
}
