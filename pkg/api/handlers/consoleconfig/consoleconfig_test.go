package consoleconfig

import (
	"encoding/json"
	"io"
	"net/http"
	"testing"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
	"github.com/kubestellar/console/pkg/consoleconfig"
)

// fiberTestTimeout is the app.Test timeout in ms (the plain int the Fiber
// v2 test helper takes, same convention as the other handler packages).
const fiberTestTimeout = 2000

func tourCompleted(value bool) *bool { return &value }

type apiResponse struct {
	HasActiveDeclaration bool `json:"hasActiveDeclaration"`
	Dashboards           map[string]struct {
		ID    string `json:"id"`
		Cards []struct {
			ID       string `json:"id"`
			CardType string `json:"cardType"`
			Position struct {
				W int `json:"w"`
				H int `json:"h"`
				X int `json:"x"`
				Y int `json:"y"`
			} `json:"position"`
		} `json:"cards"`
	} `json:"dashboards"`
	Presets map[string]struct {
		ID      string `json:"id"`
		Enabled bool   `json:"enabled"`
		Pinned  bool   `json:"pinned"`
	} `json:"presets"`
	Settings struct {
		Theme            string `json:"theme"`
		AIMode           string `json:"aiMode"`
		DefaultDashboard string `json:"defaultDashboard"`
		TourCompleted    *bool  `json:"tourCompleted"`
	} `json:"settings"`
	MissionControl struct {
		GroupByController *bool `json:"groupByController"`
		ShowSyncState     *bool `json:"showSyncState"`
	} `json:"missionControl"`
	SourceName       string `json:"sourceName"`
	SourceGeneration int64  `json:"sourceGeneration"`
	AppliedAt        *int64 `json:"appliedAt"`
}

func serveGet(t *testing.T, handlers *ConsoleConfigHandlers) (*http.Response, apiResponse) {
	t.Helper()
	app := fiber.New()
	app.Get("/api/console-configuration", handlers.GetConsoleConfiguration)
	req, err := http.NewRequest(http.MethodGet, "/api/console-configuration", nil)
	require.NoError(t, err)
	req.Host = "localhost"
	resp, err := app.Test(req, fiberTestTimeout)
	require.NoError(t, err)
	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	var parsed apiResponse
	require.NoError(t, json.Unmarshal(body, &parsed), "body: %s", string(body))
	return resp, parsed
}

// TestGetConsoleConfiguration_NoDeclaration pins the "no active
// declaration" shape: a fresh store (or one whose declaration was deleted)
// serves hasActiveDeclaration=false with empty maps, never a 500, and the
// frontend keeps its compiled-in defaults.
func TestGetConsoleConfiguration_NoDeclaration(t *testing.T) {
	resp, body := serveGet(t, NewConsoleConfigHandlers(consoleconfig.NewSnapshotStore()))

	assert.Equal(t, http.StatusOK, resp.StatusCode)
	assert.False(t, body.HasActiveDeclaration)
	assert.Empty(t, body.Dashboards)
	assert.Empty(t, body.Presets)
	assert.Empty(t, body.SourceName)
	assert.Zero(t, body.SourceGeneration)
	assert.Nil(t, body.AppliedAt)
}

// TestGetConsoleConfiguration_NilStoreServesNoDeclaration pins the
// defensive branch: a handler built without a store (unit-test ergonomics)
// serves the no-declaration shape instead of panicking.
func TestGetConsoleConfiguration_NilStoreServesNoDeclaration(t *testing.T) {
	resp, body := serveGet(t, NewConsoleConfigHandlers(nil))

	assert.Equal(t, http.StatusOK, resp.StatusCode)
	assert.False(t, body.HasActiveDeclaration)
}

// TestGetConsoleConfiguration_ServesSnapshot pins the applied shape: every
// snapshot field the frontend merge consumes is present on the wire with
// the source attribution the issue names (source name/generation so an
// operator can see which declaration is active).
func TestGetConsoleConfiguration_ServesSnapshot(t *testing.T) {
	appliedAt := time.Date(2026, 12, 17, 0, 0, 0, 0, time.UTC)
	store := consoleconfig.NewSnapshotStore()
	store.Set(&consoleconfig.Snapshot{
		Dashboards: map[string]v1alpha1.ConsoleDashboardDefault{
			"gitops": {
				ID: "gitops",
				Cards: []v1alpha1.ConsoleCardPlacement{
					{ID: "gitops-1", CardType: "flux_status", Position: v1alpha1.ConsoleCardPosition{W: 6, H: 3, X: 0, Y: 0}},
				},
			},
		},
		Presets: map[string]v1alpha1.ConsolePresetDefault{
			"acmm": {ID: "acmm", Enabled: true, Pinned: true},
		},
		Settings: v1alpha1.ConsoleSettingsDefault{
			Theme:            "dark",
			AIMode:           "assistant",
			DefaultDashboard: "gitops",
			TourCompleted:    tourCompleted(true),
		},
		MissionControl: v1alpha1.ConsoleMissionControlDefaults{
			GroupByController: tourCompleted(true),
		},
		SourceName:       "console",
		SourceGeneration: 3,
		AppliedAt:        appliedAt,
	})

	resp, body := serveGet(t, NewConsoleConfigHandlers(store))

	assert.Equal(t, http.StatusOK, resp.StatusCode)
	assert.True(t, body.HasActiveDeclaration)
	require.Contains(t, body.Dashboards, "gitops")
	dashboard := body.Dashboards["gitops"]
	assert.Equal(t, "gitops", dashboard.ID)
	require.Len(t, dashboard.Cards, 1)
	assert.Equal(t, "flux_status", dashboard.Cards[0].CardType)
	assert.Equal(t, 6, dashboard.Cards[0].Position.W)
	require.Contains(t, body.Presets, "acmm")
	assert.True(t, body.Presets["acmm"].Enabled)
	assert.True(t, body.Presets["acmm"].Pinned)
	assert.Equal(t, "dark", body.Settings.Theme)
	assert.Equal(t, "gitops", body.Settings.DefaultDashboard)
	require.NotNil(t, body.Settings.TourCompleted)
	assert.True(t, *body.Settings.TourCompleted)
	require.NotNil(t, body.MissionControl.GroupByController)
	assert.True(t, *body.MissionControl.GroupByController)
	assert.Equal(t, "console", body.SourceName)
	assert.Equal(t, int64(3), body.SourceGeneration)
	require.NotNil(t, body.AppliedAt)
	assert.Equal(t, appliedAt.Unix(), *body.AppliedAt)
}

// TestGetConsoleConfiguration_ServesCloneOfSnapshot pins the rule-1
// hygiene at the read seam: the handler must serve a copy, so a caller
// mutating the served JSON payload cannot corrupt the reconciler's
// resolved state through the store.
func TestGetConsoleConfiguration_ServesCloneOfSnapshot(t *testing.T) {
	store := consoleconfig.NewSnapshotStore()
	store.Set(&consoleconfig.Snapshot{
		Dashboards: map[string]v1alpha1.ConsoleDashboardDefault{
			"gitops": {
				ID:    "gitops",
				Cards: []v1alpha1.ConsoleCardPlacement{{ID: "gitops-1", CardType: "flux_status"}},
			},
		},
		SourceName: "console",
	})
	handlers := NewConsoleConfigHandlers(store)

	_, first := serveGet(t, handlers)
	// Mutate whatever shared structures the response might expose.
	first.Dashboards["injected"] = struct {
		ID    string `json:"id"`
		Cards []struct {
			ID       string `json:"id"`
			CardType string `json:"cardType"`
			Position struct {
				W int `json:"w"`
				H int `json:"h"`
				X int `json:"x"`
				Y int `json:"y"`
			} `json:"position"`
		} `json:"cards"`
	}{}

	_, second := serveGet(t, handlers)
	assert.NotContains(t, second.Dashboards, "injected",
		"consumer mutation of the served payload leaked into the store snapshot")
	require.Contains(t, second.Dashboards, "gitops")
}
