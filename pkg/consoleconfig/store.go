package consoleconfig

import (
	"sync"
	"time"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
)

// Snapshot is the resolved cluster-defaults state the reconciler seeds —
// everything a fresh browser sees before it saves anything locally. It
// contains only cluster-wide defaults (contract rule 1): no user ids, no
// per-browser keys, nothing derived from a per-user store.
// SnapshotDashboard is one resolved dashboard default: the declared layout
// plus the per-browser storage key it targets (the declaration's
// storageKeyOverride when set, otherwise the dashboard's compiled-in storage
// key from the registry). The read API indexes by storage key because that
// is the only key the frontend merge point has.
type SnapshotDashboard struct {
	// ID is the dashboard id.
	ID string

	// StorageKey is the per-browser localStorage key this default targets.
	StorageKey string

	// Cards is the declared default card placements.
	Cards []v1alpha1.ConsoleCardPlacement
}

type Snapshot struct {
	// Dashboards maps dashboard id to the declared default layout. An id
	// absent from the map falls back to the compiled-in frontend default
	// (contract rule 2: the declaration replaces the compiled-in default
	// for the ids it lists).
	Dashboards map[string]SnapshotDashboard

	// Presets carries the instance's preset enablement state. Entries are
	// additive (contract rule 2): unlisted presets keep the state recorded
	// here from earlier declarations.
	Presets map[string]v1alpha1.ConsolePresetDefault

	// Settings is the declared safe-defaults subset; per-user values win.
	Settings v1alpha1.ConsoleSettingsDefault

	// MissionControl is the declared navigation display defaults.
	MissionControl v1alpha1.ConsoleMissionControlDefaults

	// SourceName is the name of the ConsoleConfiguration this snapshot came
	// from (the read API surfaces it so an operator can see which
	// declaration is active).
	SourceName string

	// SourceGeneration is that object's generation.
	SourceGeneration int64

	// AppliedAt is when the snapshot was applied.
	AppliedAt time.Time
}

// Clone returns a deep copy. The store hands out clones so no consumer can
// mutate the reconciler's resolved state (rule 1 hygiene: the snapshot is
// shared read-only state).
func (s *Snapshot) Clone() *Snapshot {
	if s == nil {
		return nil
	}
	clone := &Snapshot{
		Settings:         s.Settings,
		MissionControl:   s.MissionControl,
		SourceName:       s.SourceName,
		SourceGeneration: s.SourceGeneration,
		AppliedAt:        s.AppliedAt,
	}
	if s.Dashboards != nil {
		clone.Dashboards = make(map[string]SnapshotDashboard, len(s.Dashboards))
		for id, dashboard := range s.Dashboards {
			copied := dashboard
			copied.Cards = make([]v1alpha1.ConsoleCardPlacement, len(dashboard.Cards))
			copy(copied.Cards, dashboard.Cards)
			clone.Dashboards[id] = copied
		}
	}
	if s.Presets != nil {
		clone.Presets = make(map[string]v1alpha1.ConsolePresetDefault, len(s.Presets))
		for id, preset := range s.Presets {
			clone.Presets[id] = preset
		}
	}
	return clone
}

// SnapshotStore holds the current cluster-defaults snapshot. It is written
// only by the reconciler and read by the API surface that serves defaults to
// fresh browsers. A nil snapshot means "no active declaration" — the console
// serves its compiled-in defaults.
type SnapshotStore struct {
	mu       sync.RWMutex
	snapshot *Snapshot
}

// NewSnapshotStore creates an empty (no active declaration) store.
func NewSnapshotStore() *SnapshotStore {
	return &SnapshotStore{}
}

// Set stores the resolved snapshot.
func (s *SnapshotStore) Set(snapshot *Snapshot) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.snapshot = snapshot
}

// Snapshot returns a clone of the current snapshot, or nil when no
// declaration is active.
func (s *SnapshotStore) Snapshot() *Snapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.snapshot.Clone()
}

// Clear drops the snapshot (no active declaration: the console falls back to
// its compiled-in defaults).
func (s *SnapshotStore) Clear() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.snapshot = nil
}
