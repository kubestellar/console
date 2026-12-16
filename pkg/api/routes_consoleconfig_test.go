package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kubestellar/console/pkg/api/transport"
	"github.com/kubestellar/console/pkg/consoleconfig"
	"github.com/kubestellar/console/pkg/k8s"
	"github.com/kubestellar/console/pkg/notifications"
	"github.com/kubestellar/console/pkg/store"
	teststore "github.com/kubestellar/console/pkg/test"
)

// newConsoleConfigRouteApp builds an app with the /api group registered the
// way setupAPICoreRoutes does, carrying the console-configuration route with
// the given snapshot store (same dependency set the route-group tests use).
func newConsoleConfigRouteApp(t *testing.T, consoleConfigStore *consoleconfig.SnapshotStore) *fiber.App {
	t.Helper()

	app := fiber.New()
	group := newAPICoreRouteGroup(
		app,
		&teststore.MockStore{},
		Config{AuthConfig: AuthConfig{JWTSecret: "test-secret", AgentToken: "test-agent-token"}},
		transport.NewHub(),
		notifications.NewService(),
		store.NewPersistenceStore("testdata/persistence-route-group-api-core.json"),
		&k8s.MultiClusterClient{},
		nil,
		make(chan struct{}),
		consoleConfigStore,
	)
	group.Register(&routeSetupContext{
		api:       app.Group("/api"),
		bodyGuard: func(c *fiber.Ctx) error { return c.Next() },
		csrfGuard: func(c *fiber.Ctx) error { return c.Next() },
		jwtAuth:   func(c *fiber.Ctx) error { return c.Next() },
	})
	return app
}

// TestConsoleConfigurationRoute_NoDeclarationServesInactive: with no active
// declaration the route serves the inactive shape so the frontend fails open
// to its compiled-in defaults.
func TestConsoleConfigurationRoute_NoDeclarationServesInactive(t *testing.T) {
	app := newConsoleConfigRouteApp(t, consoleconfig.NewSnapshotStore())

	req := httptest.NewRequest(http.MethodGet, "/api/console-configuration", nil)
	resp, err := app.Test(req)
	require.NoError(t, err)
	defer resp.Body.Close()
	require.Equal(t, http.StatusOK, resp.StatusCode)

	var body map[string]any
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
	assert.Equal(t, false, body["active"])
}

// TestConsoleConfigurationRoute_ServesResolvedSnapshot: an applied
// declaration is served in the read shape — active, with source and the
// storage-key-indexed dashboard defaults.
func TestConsoleConfigurationRoute_ServesResolvedSnapshot(t *testing.T) {
	store := consoleconfig.NewSnapshotStore()
	store.Set(&consoleconfig.Snapshot{
		Dashboards: map[string]consoleconfig.SnapshotDashboard{
			"gitops": {
				ID:         "gitops",
				StorageKey: "kubestellar-unified-gitops-dashboard-v2",
			},
		},
		SourceName:       "console",
		SourceGeneration: 3,
		AppliedAt:        time.Date(2026, 12, 16, 12, 0, 0, 0, time.UTC),
	})
	app := newConsoleConfigRouteApp(t, store)

	req := httptest.NewRequest(http.MethodGet, "/api/console-configuration", nil)
	resp, err := app.Test(req)
	require.NoError(t, err)
	defer resp.Body.Close()
	require.Equal(t, http.StatusOK, resp.StatusCode)

	var body map[string]any
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
	assert.Equal(t, true, body["active"])

	source, ok := body["source"].(map[string]any)
	require.True(t, ok, "source object present")
	assert.Equal(t, "console", source["name"])
	assert.Equal(t, float64(3), source["generation"])

	dashboards, ok := body["dashboards"].([]any)
	require.True(t, ok, "dashboards array present")
	require.Len(t, dashboards, 1)
	dashboard, ok := dashboards[0].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, "gitops", dashboard["id"])
	assert.Equal(t, "kubestellar-unified-gitops-dashboard-v2", dashboard["storageKey"])
}

// TestConsoleConfigurationRoute_NilStoreServesInactive: a group constructed
// without a store (embedded usage) still serves the inactive shape rather
// than panicking.
func TestConsoleConfigurationRoute_NilStoreServesInactive(t *testing.T) {
	app := newConsoleConfigRouteApp(t, nil)

	req := httptest.NewRequest(http.MethodGet, "/api/console-configuration", nil)
	resp, err := app.Test(req)
	require.NoError(t, err)
	defer resp.Body.Close()
	require.Equal(t, http.StatusOK, resp.StatusCode)

	var body map[string]any
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
	assert.Equal(t, false, body["active"])
}
