package consoleconfig

import (
	"sort"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
)

// APISnapshot is the read-only shape served by GET /api/console-configuration
// (GitOps RFC Track 2, issue #25377): the resolved cluster defaults the
// frontend merges UNDER browser-local preferences at load time (contract
// rule 1 — the browser never receives anything user-scoped, and nothing here
// is ever written to a per-user store).
type APISnapshot struct {
	// Active reports whether a declaration is currently applied.
	Active bool `json:"active"`

	// Source identifies the active declaration (audit trail, contract
	// rule 6).
	Source APISource `json:"source"`

	// Dashboards carries the declared default layouts, indexed by the
	// per-browser storage key each default targets (the only key the
	// frontend merge point has).
	Dashboards []APIDashboard `json:"dashboards"`

	// Presets is the instance's preset enablement state (additive, rule 2).
	Presets map[string]v1alpha1.ConsolePresetDefault `json:"presets,omitempty"`

	// Settings is the declared safe-defaults subset; per-user values win.
	Settings v1alpha1.ConsoleSettingsDefault `json:"settings"`

	// MissionControl is the declared navigation display defaults.
	MissionControl v1alpha1.ConsoleMissionControlDefaults `json:"missionControl"`
}

// APISource identifies the declaration a snapshot came from.
type APISource struct {
	Name       string `json:"name,omitempty"`
	Generation int64  `json:"generation,omitempty"`
	AppliedAt  string `json:"appliedAt,omitempty"`
}

// APIDashboard is one declared dashboard default in the served shape.
type APIDashboard struct {
	// ID is the dashboard id.
	ID string `json:"id"`

	// StorageKey is the per-browser localStorage key this default targets.
	StorageKey string `json:"storageKey"`

	// Cards is the declared default card placements (CRD shape; the
	// frontend converts cardType to its placement type at the merge
	// point).
	Cards []v1alpha1.ConsoleCardPlacement `json:"cards"`
}

// InactiveAPISnapshot is served when no declaration is active, so the
// frontend fails open to its compiled-in defaults.
func InactiveAPISnapshot() APISnapshot {
	return APISnapshot{Active: false}
}

// ToAPI renders the snapshot in the served shape. Dashboards are sorted by
// id for a stable response body.
func (s *Snapshot) ToAPI() APISnapshot {
	if s == nil {
		return InactiveAPISnapshot()
	}
	snapshot := APISnapshot{
		Active:         true,
		Source:         APISource{Name: s.SourceName, Generation: s.SourceGeneration, AppliedAt: s.AppliedAt.UTC().Format("2006-01-02T15:04:05Z07:00")},
		Presets:        s.Presets,
		Settings:       s.Settings,
		MissionControl: s.MissionControl,
	}
	for _, dashboard := range s.Dashboards {
		snapshot.Dashboards = append(snapshot.Dashboards, APIDashboard{
			ID:         dashboard.ID,
			StorageKey: dashboard.StorageKey,
			Cards:      dashboard.Cards,
		})
	}
	sortAPIDashboards(snapshot.Dashboards)
	return snapshot
}

// sortAPIDashboards orders the served dashboard defaults by id for a stable
// response body.
func sortAPIDashboards(dashboards []APIDashboard) {
	sort.Slice(dashboards, func(i, j int) bool { return dashboards[i].ID < dashboards[j].ID })
}
