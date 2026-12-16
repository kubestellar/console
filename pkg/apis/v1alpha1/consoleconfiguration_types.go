package v1alpha1

import (
	"encoding/json"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

// ConsoleConfigurationGVR is the GroupVersionResource for ConsoleConfiguration
// objects (cluster-scoped; deploy/crds/console.kubestellar.io_consoleconfigurations.yaml).
var ConsoleConfigurationGVR = schema.GroupVersionResource{
	Group:    Group,
	Version:  Version,
	Resource: "consoleconfigurations",
}

// ConsoleConfiguration phases (status.phase).
const (
	// ConsoleConfigurationPhasePending is the phase of an object the
	// reconciler has not reconciled yet (the zero value).
	ConsoleConfigurationPhasePending = "Pending"
	// ConsoleConfigurationPhaseApplied means the declaration was applied.
	ConsoleConfigurationPhaseApplied = "Applied"
	// ConsoleConfigurationPhaseFailed means the declaration was rejected
	// (contract rule 3: unknown dashboard ids / card types fail visibly).
	ConsoleConfigurationPhaseFailed = "Failed"
)

// ConsoleConfiguration declares cluster-wide Console defaults managed through
// GitOps (RFC Track 2). Every spec field is a DEFAULT: a value a user chose
// locally (browser layout, per-user setting) always wins over it — the
// reconciler seeds the stock defaults served to fresh browsers, it never
// writes to any per-user store.
type ConsoleConfiguration struct {
	metav1.TypeMeta   `json:",inline"`
	metav1.ObjectMeta `json:"metadata,omitempty"`

	Spec   ConsoleConfigurationSpec   `json:"spec,omitempty"`
	Status ConsoleConfigurationStatus `json:"status,omitempty"`
}

// ConsoleConfigurationSpec is the desired cluster-wide Console configuration.
type ConsoleConfigurationSpec struct {
	// Dashboards are per-dashboard default card layouts, keyed by the
	// dashboard id the frontend registry uses. A declaration replaces the
	// compiled-in default for that id; per-browser layouts saved against the
	// older default keep working.
	Dashboards []ConsoleDashboardDefault `json:"dashboards,omitempty"`

	// Presets gate marketplace preset availability. Additive: presets not
	// listed keep the instance's current enablement state.
	Presets []ConsolePresetDefault `json:"presets,omitempty"`

	// Settings are safe (non-secret) global defaults. The CRD schema is
	// closed; the reconciler rejects any settings key outside the closed
	// set into status.rejectedFields rather than ignoring it.
	Settings ConsoleSettingsDefault `json:"settings,omitempty"`

	// MissionControl carries read-only GitOps navigation display defaults.
	MissionControl ConsoleMissionControlDefaults `json:"missionControl,omitempty"`
}

// ConsoleDashboardDefault is a declared default layout for one dashboard.
type ConsoleDashboardDefault struct {
	// ID is the dashboard id (web/src/config/dashboards), e.g. "gitops".
	ID string `json:"id"`

	// Cards are the default card placements for this dashboard, in the same
	// shape the per-browser localStorage layout persists.
	Cards []ConsoleCardPlacement `json:"cards"`

	// StorageKeyOverride optionally retargets the per-browser storage key
	// this default applies to (the "-v2" bump pattern).
	StorageKeyOverride string `json:"storageKeyOverride,omitempty"`
}

// ConsoleCardPlacement is one card placement in a declared dashboard default.
type ConsoleCardPlacement struct {
	// ID is the unique placement id within the dashboard.
	ID string `json:"id"`

	// CardType references a card type in the frontend card registry.
	CardType string `json:"cardType"`

	// Title optionally overrides the placement's title.
	Title string `json:"title,omitempty"`

	// Config carries optional instance-specific card config overrides.
	Config map[string]interface{} `json:"config,omitempty"`

	// Position is the grid placement.
	Position ConsoleCardPosition `json:"position"`
}

// ConsoleCardPosition is the grid position of a card placement.
type ConsoleCardPosition struct {
	// W is the width in grid columns (3-12).
	W int `json:"w"`

	// H is the height in grid rows (1-12).
	H int `json:"h"`

	// X is the optional grid column coordinate.
	X int `json:"x,omitempty"`

	// Y is the optional grid row coordinate.
	Y int `json:"y,omitempty"`
}

// ConsolePresetDefault gates one marketplace preset.
type ConsolePresetDefault struct {
	// ID is the marketplace preset id.
	ID string `json:"id"`

	// Enabled reports whether the preset is available to users.
	Enabled bool `json:"enabled"`

	// Pinned marks the preset as a default dashboard template for users
	// who have not chosen one yet.
	Pinned bool `json:"pinned,omitempty"`
}

// ConsoleSettingsDefault is the closed set of safe global setting defaults.
// Per-user values (~/.kc/settings.json) always win.
type ConsoleSettingsDefault struct {
	// Theme is the default UI theme id.
	Theme string `json:"theme,omitempty"`

	// AIMode is the default AI assistant mode.
	AIMode string `json:"aiMode,omitempty"`

	// DefaultDashboard is the dashboard id a first-visit user lands on.
	DefaultDashboard string `json:"defaultDashboard,omitempty"`

	// TourCompleted skips the first-visit tour by default.
	TourCompleted *bool `json:"tourCompleted,omitempty"`

	// RefreshIntervalSeconds is the default card refresh interval.
	RefreshIntervalSeconds *int `json:"refreshIntervalSeconds,omitempty"`
}

// ConsoleMissionControlDefaults are read-only Mission Control navigation
// display defaults.
type ConsoleMissionControlDefaults struct {
	// GroupByController groups mission targets by their GitOps controller.
	GroupByController *bool `json:"groupByController,omitempty"`

	// ShowSyncState shows GitOps sync state badges on target lists.
	ShowSyncState *bool `json:"showSyncState,omitempty"`
}

// ConsoleConfigurationStatus is the observed state the reconciler writes
// through the status subresource — the audit trail for "did my manifest take
// effect" (contract rule 6).
type ConsoleConfigurationStatus struct {
	// Phase is Pending, Applied or Failed.
	Phase string `json:"phase,omitempty"`

	// Conditions record why a declaration was rejected or partially applied.
	Conditions []metav1.Condition `json:"conditions,omitempty"`

	// AppliedDashboardCount is the number of dashboard defaults last applied.
	AppliedDashboardCount int `json:"appliedDashboardCount,omitempty"`

	// AppliedPresetCount is the number of preset entries last applied.
	AppliedPresetCount int `json:"appliedPresetCount,omitempty"`

	// RejectedFields are the spec paths the reconciler rejected (secret-shaped
	// fields, unknown settings keys) with the reason — rejects are visible,
	// never silent (contract rule 4).
	RejectedFields []ConsoleRejectedField `json:"rejectedFields,omitempty"`

	// LastApplied is the last time the declaration was applied.
	LastApplied *metav1.Time `json:"lastApplied,omitempty"`

	// ObservedGeneration is the generation the reconciler observed.
	ObservedGeneration int64 `json:"observedGeneration,omitempty"`
}

// ConsoleRejectedField is one rejected spec path with its reason.
type ConsoleRejectedField struct {
	// Path is the spec path that was rejected, e.g. "spec.settings.apiKey".
	Path string `json:"path"`

	// Reason explains the rejection.
	Reason string `json:"reason"`
}

// ToUnstructured converts a ConsoleConfiguration to unstructured.Unstructured.
func (cc *ConsoleConfiguration) ToUnstructured() (*unstructured.Unstructured, error) {
	data, err := json.Marshal(cc)
	if err != nil {
		return nil, err
	}

	u := &unstructured.Unstructured{}
	if err := json.Unmarshal(data, u); err != nil {
		return nil, err
	}

	u.SetAPIVersion(GroupVersion.String())
	u.SetKind("ConsoleConfiguration")
	return u, nil
}

// ConsoleConfigurationFromUnstructured converts unstructured.Unstructured to
// ConsoleConfiguration.
func ConsoleConfigurationFromUnstructured(u *unstructured.Unstructured) (*ConsoleConfiguration, error) {
	data, err := json.Marshal(u.Object)
	if err != nil {
		return nil, err
	}

	cc := &ConsoleConfiguration{}
	if err := json.Unmarshal(data, cc); err != nil {
		return nil, err
	}
	return cc, nil
}
