package consoleconfig

import (
	"github.com/gofiber/fiber/v2"

	"github.com/kubestellar/console/pkg/consoleconfig"
)

// ConsoleConfigHandlers serves the read-only ConsoleConfiguration surface
// (GitOps RFC Track 2, issue #25990): the resolved cluster-defaults
// snapshot a fresh browser consumes before it saves anything locally.
//
// The handler never writes: contract rule 1 makes the declaration
// defaults-only, and the per-user store stays untouched by this surface
// (the frontend merge in web/src/lib/consoleConfiguration.ts enforces
// browser-local-over-declaration precedence client-side).
type ConsoleConfigHandlers struct {
	// store is the SnapshotStore the reconciler seeds. Always non-nil on a
	// running server (NewServer constructs it), so the route can serve the
	// "no active declaration" shape even without a cluster.
	store *consoleconfig.SnapshotStore
}

// NewConsoleConfigHandlers builds the handler around the server's snapshot
// store.
func NewConsoleConfigHandlers(store *consoleconfig.SnapshotStore) *ConsoleConfigHandlers {
	return &ConsoleConfigHandlers{store: store}
}

// response is the GET /api/console-configuration payload: the snapshot
// fields the frontend merge consumes plus the source attribution an
// operator reads to see which declaration is active. A nil snapshot (no
// active declaration) serves hasActiveDeclaration=false with zero-valued
// defaults; the frontend then keeps its compiled-in defaults.
type response struct {
	HasActiveDeclaration bool                        `json:"hasActiveDeclaration"`
	Dashboards           map[string]consoleDashboard `json:"dashboards"`
	Presets              map[string]consolePreset    `json:"presets"`
	Settings             consoleSettings             `json:"settings"`
	MissionControl       consoleMissionControl       `json:"missionControl"`
	SourceName           string                      `json:"sourceName"`
	SourceGeneration     int64                       `json:"sourceGeneration"`
	AppliedAt            *int64                      `json:"appliedAt"`
}

// The alias types below re-declare the v1alpha1 shapes with JSON tags so
// the route owns its wire contract explicitly: camelCase keys that match
// the CRD spec's own tags, independent of any Go-side field renames.
type consoleDashboard struct {
	ID                 string        `json:"id"`
	Cards              []consoleCard `json:"cards"`
	StorageKeyOverride string        `json:"storageKeyOverride,omitempty"`
}

type consoleCard struct {
	ID       string                 `json:"id"`
	CardType string                 `json:"cardType"`
	Title    string                 `json:"title,omitempty"`
	Config   map[string]interface{} `json:"config,omitempty"`
	Position consoleCardPosition    `json:"position"`
}

type consoleCardPosition struct {
	W int `json:"w"`
	H int `json:"h"`
	X int `json:"x,omitempty"`
	Y int `json:"y,omitempty"`
}

type consolePreset struct {
	ID      string `json:"id"`
	Enabled bool   `json:"enabled"`
	Pinned  bool   `json:"pinned,omitempty"`
}

type consoleSettings struct {
	Theme                  string `json:"theme,omitempty"`
	AIMode                 string `json:"aiMode,omitempty"`
	DefaultDashboard       string `json:"defaultDashboard,omitempty"`
	TourCompleted          *bool  `json:"tourCompleted,omitempty"`
	RefreshIntervalSeconds *int   `json:"refreshIntervalSeconds,omitempty"`
}

type consoleMissionControl struct {
	GroupByController *bool `json:"groupByController,omitempty"`
	ShowSyncState     *bool `json:"showSyncState,omitempty"`
}

// GetConsoleConfiguration serves GET /api/console-configuration.
func (h *ConsoleConfigHandlers) GetConsoleConfiguration(c *fiber.Ctx) error {
	if h.store == nil {
		// Defensive: a server built without the store (unit tests) still
		// serves the no-declaration shape rather than 500ing.
		return c.JSON(noDeclarationResponse())
	}

	snapshot := h.store.Snapshot()
	if snapshot == nil {
		return c.JSON(noDeclarationResponse())
	}

	dashboards := make(map[string]consoleDashboard, len(snapshot.Dashboards))
	for id, dashboard := range snapshot.Dashboards {
		cards := make([]consoleCard, 0, len(dashboard.Cards))
		for _, card := range dashboard.Cards {
			cards = append(cards, consoleCard{
				ID:       card.ID,
				CardType: card.CardType,
				Title:    card.Title,
				Config:   card.Config,
				Position: consoleCardPosition{
					W: card.Position.W,
					H: card.Position.H,
					X: card.Position.X,
					Y: card.Position.Y,
				},
			})
		}
		dashboards[id] = consoleDashboard{
			ID:                 dashboard.ID,
			Cards:              cards,
			StorageKeyOverride: dashboard.StorageKeyOverride,
		}
	}

	presets := make(map[string]consolePreset, len(snapshot.Presets))
	for id, preset := range snapshot.Presets {
		presets[id] = consolePreset{
			ID:      preset.ID,
			Enabled: preset.Enabled,
			Pinned:  preset.Pinned,
		}
	}

	resp := response{
		HasActiveDeclaration: true,
		Dashboards:           dashboards,
		Presets:              presets,
		Settings: consoleSettings{
			Theme:                  snapshot.Settings.Theme,
			AIMode:                 snapshot.Settings.AIMode,
			DefaultDashboard:       snapshot.Settings.DefaultDashboard,
			TourCompleted:          snapshot.Settings.TourCompleted,
			RefreshIntervalSeconds: snapshot.Settings.RefreshIntervalSeconds,
		},
		MissionControl: consoleMissionControl{
			GroupByController: snapshot.MissionControl.GroupByController,
			ShowSyncState:     snapshot.MissionControl.ShowSyncState,
		},
		SourceName:       snapshot.SourceName,
		SourceGeneration: snapshot.SourceGeneration,
	}
	if !snapshot.AppliedAt.IsZero() {
		appliedAt := snapshot.AppliedAt.Unix()
		resp.AppliedAt = &appliedAt
	}
	return c.JSON(resp)
}

func noDeclarationResponse() response {
	return response{
		HasActiveDeclaration: false,
		Dashboards:           map[string]consoleDashboard{},
		Presets:              map[string]consolePreset{},
		Settings:             consoleSettings{},
		MissionControl:       consoleMissionControl{},
	}
}
