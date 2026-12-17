package api

import (
	"context"
	"log/slog"

	"k8s.io/client-go/dynamic"

	"github.com/kubestellar/console/pkg/consoleconfig"
)

// dynamicClientProvider is the slice of *k8s.MultiClusterClient the
// ConsoleConfiguration controller wiring needs. Declared as an interface so
// the wiring is unit-testable without a live cluster (the same seam
// admission_webhooks.go uses for its client factory).
type dynamicClientProvider interface {
	IsInCluster() bool
	GetDynamicClient(contextName string) (dynamic.Interface, error)
}

// startConsoleConfigurationController starts the ConsoleConfiguration
// reconciler (GitOps RFC Track 2, issue #25377) against the cluster that
// hosts the console CRDs: the in-cluster context when running in a pod, the
// kubeconfig's current context otherwise. Failures are logged, never fatal —
// a cluster without the CRD simply keeps the compiled-in defaults (the
// controller's list errors retry with backoff and succeed once the CRD is
// installed).
func (s *Server) startConsoleConfigurationController(provider dynamicClientProvider) *consoleconfig.Controller {
	if provider == nil {
		slog.Info("[Server] ConsoleConfiguration controller skipped — no Kubernetes client available")
		return nil
	}

	contextName := ""
	if provider.IsInCluster() {
		contextName = "in-cluster"
	}
	client, err := provider.GetDynamicClient(contextName)
	if err != nil {
		slog.Warn("[Server] ConsoleConfiguration controller skipped — no dynamic client", "error", err)
		return nil
	}

	registry, err := consoleconfig.LoadRegistry()
	if err != nil {
		slog.Error("[Server] ConsoleConfiguration controller skipped — registry failed to load", "error", err)
		return nil
	}

	controller := consoleconfig.NewController(client, s.consoleConfigStore, registry)
	if err := controller.Start(context.Background()); err != nil {
		slog.Error("[Server] ConsoleConfiguration controller failed to start", "error", err)
		return nil
	}
	slog.Info("[Server] ConsoleConfiguration controller started", "context", contextName)
	return controller
}
