package consoleconfig

import (
	"fmt"
	"sort"
	"time"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
)

// Condition types and reasons recorded on the status subresource. The status
// is the audit trail (contract rule 6): an operator can answer "did my
// manifest take effect" from kubectl describe.
const (
	// ConditionApplied is True when the declaration was applied and False
	// when it was rejected; the message names the rejecting spec paths.
	ConditionApplied = "Applied"

	// ConditionSecretFieldsRejected is True when secret-shaped settings
	// fields were rejected (contract rule 4).
	ConditionSecretFieldsRejected = "SecretFieldsRejected"

	// ConditionDeclarationConflict is True when more than one
	// ConsoleConfiguration exists (contract rule 7).
	ConditionDeclarationConflict = "DeclarationConflict"

	// ReasonDeclarationApplied marks a successful apply.
	ReasonDeclarationApplied = "DeclarationApplied"

	// ReasonUnknownDashboardId marks a declaration naming a dashboard id
	// that does not exist (contract rule 3).
	ReasonUnknownDashboardId = "UnknownDashboardId"

	// ReasonUnknownCardType marks a declaration naming a card type that is
	// not in the registry (contract rule 3).
	ReasonUnknownCardType = "UnknownCardType"

	// ReasonSecretFieldRejected marks a secret-shaped settings field
	// rejected into status.rejectedFields (contract rule 4).
	ReasonSecretFieldRejected = "SecretFieldRejected"

	// ReasonUnknownSettingsField marks a settings key outside the closed
	// allowlist.
	ReasonUnknownSettingsField = "UnknownSettingsField"

	// ReasonMultipleDeclarations marks the one-active-declaration conflict
	// (contract rule 7).
	ReasonMultipleDeclarations = "MultipleDeclarations"
)

// activeDeclarationName is the object name the reconciler prefers when
// several ConsoleConfigurations exist (contract rule 7: the single object
// named consoleconfigurations/console, or the oldest with a conflict
// condition).
const activeDeclarationName = "console"

// Reconciler resolves ConsoleConfiguration declarations into the
// cluster-defaults snapshot and the status the reconciler writes back.
type Reconciler struct {
	registry *Registry
}

// NewReconciler creates a reconciler that resolves ids against the given
// registry.
func NewReconciler(registry *Registry) *Reconciler {
	return &Reconciler{registry: registry}
}

// ReconcileResult is the outcome of reconciling one declaration.
type ReconcileResult struct {
	// Snapshot is the new cluster-defaults snapshot, or nil when the
	// declaration failed resolution (contract rule 3) — the previous
	// snapshot stands, so a bad edit never breaks the served defaults.
	Snapshot *Snapshot

	// Status is the status to write back to the object's status
	// subresource.
	Status *v1alpha1.ConsoleConfigurationStatus
}

// Reconcile applies a declaration per the contract's rules. It is pure: it
// touches no cluster and no per-user store — rule 1 is enforced structurally,
// since the only output is a cluster-defaults snapshot and a status.
//
// now is injected so tests get deterministic lastApplied timestamps.
func (r *Reconciler) Reconcile(cfg *v1alpha1.ConsoleConfiguration, rawSettings map[string]interface{}, prev *Snapshot, now time.Time) ReconcileResult {
	status := &v1alpha1.ConsoleConfigurationStatus{
		ObservedGeneration: cfg.Generation,
	}

	// Rule 3 — resolve or reject. Unknown dashboard ids and card types fail
	// visibly: phase Failed, condition naming the path, nothing applied (the
	// previous snapshot stands). All-or-nothing is the conservative reading:
	// a partially applied layout referencing unknown cards would render a
	// broken dashboard for every fresh browser.
	failures, failureReason := r.resolveFailures(cfg)
	if len(failures) > 0 {
		status.Phase = v1alpha1.ConsoleConfigurationPhaseFailed
		status.Conditions = []metav1.Condition{{
			Type:               ConditionApplied,
			Status:             metav1.ConditionFalse,
			Reason:             failureReason,
			Message:            joinPaths(failures),
			LastTransitionTime: metav1.NewTime(now),
			ObservedGeneration: cfg.Generation,
		}}
		return ReconcileResult{Snapshot: nil, Status: status}
	}

	// Rule 4 — reject, never ignore. Settings keys outside the closed
	// allowlist are recorded in status.rejectedFields; secret-shaped ones
	// additionally raise the SecretFieldsRejected condition. The remaining
	// declaration still applies: rejection is per-field, not fatal.
	rejected, secretRejected := rejectSettingsFields(rawSettings)
	status.RejectedFields = rejected
	if secretRejected {
		status.Conditions = append(status.Conditions, metav1.Condition{
			Type:               ConditionSecretFieldsRejected,
			Status:             metav1.ConditionTrue,
			Reason:             ReasonSecretFieldRejected,
			Message:            "secret-shaped fields are not part of the declarative surface; see status.rejectedFields",
			LastTransitionTime: metav1.NewTime(now),
			ObservedGeneration: cfg.Generation,
		})
	}

	// Rule 2 — merge direction is spec-to-defaults only. Dashboard defaults
	// replace (the declaration's set is the desired default set; ids it
	// stops listing fall back to the compiled-in default). Presets are
	// additive: entries from earlier declarations survive unless re-declared.
	snapshot := &Snapshot{
		Dashboards:       make(map[string]SnapshotDashboard, len(cfg.Spec.Dashboards)),
		Presets:          make(map[string]v1alpha1.ConsolePresetDefault),
		Settings:         cfg.Spec.Settings,
		MissionControl:   cfg.Spec.MissionControl,
		SourceName:       cfg.Name,
		SourceGeneration: cfg.Generation,
		AppliedAt:        now,
	}
	for _, dashboard := range cfg.Spec.Dashboards {
		storageKey := dashboard.StorageKeyOverride
		if storageKey == "" {
			storageKey, _ = r.registry.StorageKeyForDashboard(dashboard.ID)
		}
		snapshot.Dashboards[dashboard.ID] = SnapshotDashboard{
			ID:         dashboard.ID,
			StorageKey: storageKey,
			Cards:      dashboard.Cards,
		}
	}
	if prev != nil {
		for id, preset := range prev.Presets {
			snapshot.Presets[id] = preset
		}
	}
	for _, preset := range cfg.Spec.Presets {
		snapshot.Presets[preset.ID] = preset
	}

	status.Phase = v1alpha1.ConsoleConfigurationPhaseApplied
	status.AppliedDashboardCount = len(cfg.Spec.Dashboards)
	status.AppliedPresetCount = len(cfg.Spec.Presets)
	status.LastApplied = &metav1.Time{Time: now}
	status.Conditions = append(status.Conditions, metav1.Condition{
		Type:               ConditionApplied,
		Status:             metav1.ConditionTrue,
		Reason:             ReasonDeclarationApplied,
		Message:            fmt.Sprintf("declaration applied: %d dashboard defaults, %d presets", len(cfg.Spec.Dashboards), len(cfg.Spec.Presets)),
		LastTransitionTime: metav1.NewTime(now),
		ObservedGeneration: cfg.Generation,
	})

	return ReconcileResult{Snapshot: snapshot, Status: status}
}

// resolveFailures returns the spec paths that fail resolution (contract rule
// 3): a dashboard id that does not exist, a card type not in the registry, or
// a settings.defaultDashboard pointing at an unknown dashboard id. The
// second return value is the condition reason for the failure set.
func (r *Reconciler) resolveFailures(cfg *v1alpha1.ConsoleConfiguration) ([]string, string) {
	var failures []string
	reason := ReasonUnknownCardType
	for i, dashboard := range cfg.Spec.Dashboards {
		if !r.registry.HasDashboardID(dashboard.ID) {
			failures = append(failures, fmt.Sprintf("spec.dashboards[%d].id: unknown dashboard id %q", i, dashboard.ID))
			reason = ReasonUnknownDashboardId
			continue
		}
		for j, card := range dashboard.Cards {
			if !r.registry.HasCardType(card.CardType) {
				failures = append(failures, fmt.Sprintf("spec.dashboards[%d].cards[%d].cardType: unknown card type %q", i, j, card.CardType))
			}
		}
	}
	if id := cfg.Spec.Settings.DefaultDashboard; id != "" && !r.registry.HasDashboardID(id) {
		failures = append(failures, fmt.Sprintf("spec.settings.defaultDashboard: unknown dashboard id %q", id))
		reason = ReasonUnknownDashboardId
	}
	return failures, reason
}

// rejectSettingsFields applies rule 4 to the raw (pre-typing) spec.settings
// map: every key outside the closed allowlist is rejected with a reason;
// secret-shaped keys are marked as such. Returns the rejectedFields entries
// and whether any of them was secret-shaped.
func rejectSettingsFields(rawSettings map[string]interface{}) ([]v1alpha1.ConsoleRejectedField, bool) {
	if len(rawSettings) == 0 {
		return nil, false
	}

	keys := make([]string, 0, len(rawSettings))
	for key := range rawSettings {
		keys = append(keys, key)
	}
	sort.Strings(keys)

	var rejected []v1alpha1.ConsoleRejectedField
	secretRejected := false
	for _, key := range keys {
		if IsSettingsKeyAllowed(key) {
			continue
		}
		if IsSecretShapedKey(key) {
			secretRejected = true
			rejected = append(rejected, v1alpha1.ConsoleRejectedField{
				Path:   "spec.settings." + key,
				Reason: "secret-shaped field rejected: secrets are not part of the declarative surface",
			})
			continue
		}
		rejected = append(rejected, v1alpha1.ConsoleRejectedField{
			Path:   "spec.settings." + key,
			Reason: "unknown settings field rejected: not in the closed settings allowlist",
		})
	}
	return rejected, secretRejected
}

// RawSpecSettings extracts the raw spec.settings map from an unstructured
// ConsoleConfiguration, before typed decoding. The reconciler validates this
// raw view so a settings key the closed CRD schema would prune — or a
// secret-shaped key a future schema edit might admit — is still rejected
// visibly rather than silently dropped (contract rule 4).
func RawSpecSettings(u *unstructured.Unstructured) map[string]interface{} {
	spec, ok := u.Object["spec"].(map[string]interface{})
	if !ok {
		return nil
	}
	settings, ok := spec["settings"].(map[string]interface{})
	if !ok {
		return nil
	}
	return settings
}

// joinPaths renders failure paths deterministically for the condition
// message (sorted, semicolon-separated).
func joinPaths(paths []string) string {
	sorted := make([]string, len(paths))
	copy(sorted, paths)
	sort.Strings(sorted)
	message := "declaration rejected — unresolved references:"
	for _, path := range sorted {
		message += "\n" + path
	}
	return message
}
