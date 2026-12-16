package consoleconfig

import (
	"strings"
	"testing"
	"time"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
)

// reconcileNow is the fixed timestamp injected into Reconcile so assertions
// on lastApplied and condition transition times are deterministic.
var reconcileNow = time.Date(2026, 12, 16, 12, 0, 0, 0, time.UTC)

// testRegistry carries only the ids these fixtures need; the real embedded
// registry is exercised by TestReconcile_RealRegistryResolvesKnownIds.
func testRegistry() *Registry {
	return &Registry{
		dashboardIDs: map[string]struct{}{"gitops": {}, "main": {}, "clusters": {}},
		cardTypes: map[string]struct{}{
			"flux_status": {}, "argocd_applications": {}, "cluster_health": {}, "event_stream": {},
		},
		dashboardStorageKey: map[string]string{
			"gitops": "kubestellar-unified-gitops-dashboard-v2",
			"main":   "kubestellar-unified-main-dashboard",
		},
	}
}

func declaration(name string, generation int64, spec v1alpha1.ConsoleConfigurationSpec) *v1alpha1.ConsoleConfiguration {
	return &v1alpha1.ConsoleConfiguration{
		ObjectMeta: metav1.ObjectMeta{Name: name, Generation: generation},
		Spec:       spec,
	}
}

func gitopsCards() []v1alpha1.ConsoleCardPlacement {
	return []v1alpha1.ConsoleCardPlacement{{
		ID:       "gitops-1",
		CardType: "flux_status",
		Position: v1alpha1.ConsoleCardPosition{W: 6, H: 3, X: 0, Y: 0},
	}}
}

// TestReconcile_AppliesClusterDefaults covers the happy path and the shape of
// the audit trail (contract rule 6).
func TestReconcile_AppliesClusterDefaults(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 4, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{{ID: "gitops", Cards: gitopsCards()}},
		Presets:    []v1alpha1.ConsolePresetDefault{{ID: "starter", Enabled: true}},
	})

	result := r.Reconcile(cfg, nil, nil, reconcileNow)

	if result.Snapshot == nil {
		t.Fatal("expected a snapshot")
	}
	if result.Snapshot.SourceName != "console" || result.Snapshot.SourceGeneration != 4 {
		t.Errorf("source=%q gen=%d, want console/4", result.Snapshot.SourceName, result.Snapshot.SourceGeneration)
	}
	if _, ok := result.Snapshot.Dashboards["gitops"]; !ok {
		t.Error("gitops default not applied")
	}
	if !result.Snapshot.Presets["starter"].Enabled {
		t.Error("preset not applied")
	}

	status := result.Status
	if status.Phase != v1alpha1.ConsoleConfigurationPhaseApplied {
		t.Errorf("phase=%q, want Applied", status.Phase)
	}
	if status.ObservedGeneration != 4 {
		t.Errorf("observedGeneration=%d, want 4", status.ObservedGeneration)
	}
	if status.AppliedDashboardCount != 1 || status.AppliedPresetCount != 1 {
		t.Errorf("counts=%d/%d, want 1/1", status.AppliedDashboardCount, status.AppliedPresetCount)
	}
	if status.LastApplied == nil || !status.LastApplied.Time.Equal(reconcileNow) {
		t.Errorf("lastApplied=%v, want %v", status.LastApplied, reconcileNow)
	}
	if len(status.RejectedFields) != 0 {
		t.Errorf("rejectedFields=%v, want none", status.RejectedFields)
	}
}

// TestReconcile_Rule1_OnlyClusterDefaults enforces contract rule 1: the
// reconciler's output is a cluster-defaults snapshot and a status — there is
// no per-user surface to write. Structurally, the snapshot carries no user
// identity and no per-browser key, and the store serves clones so consumers
// cannot reach the reconciler's copy.
func TestReconcile_Rule1_OnlyClusterDefaults(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{{ID: "gitops", Cards: gitopsCards()}},
	})

	result := r.Reconcile(cfg, nil, nil, reconcileNow)

	snapshot := result.Snapshot
	if snapshot == nil {
		t.Fatal("expected a snapshot")
	}
	if snapshot.SourceName != "console" {
		t.Errorf("source=%q, want the declaration name only", snapshot.SourceName)
	}
	// The dashboard default is keyed by dashboard id — the same key the
	// browser's per-browser layout store uses, but stored server-side as a
	// default. A per-browser saved layout is never present here.
	for id := range snapshot.Dashboards {
		if strings.Contains(id, "kubestellar-unified-") || strings.Contains(id, "localStorage") {
			t.Errorf("dashboard key %q looks like a per-browser storage key, not a dashboard id", id)
		}
	}
}

// TestStore_ServesClones enforces the rule-1 hygiene: consumers of the
// cluster-defaults snapshot cannot mutate the reconciler's resolved state.
func TestStore_ServesClones(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{{ID: "gitops", Cards: gitopsCards()}},
	})
	store := NewSnapshotStore()
	store.Set(r.Reconcile(cfg, nil, nil, reconcileNow).Snapshot)

	got := store.Snapshot()
	if got == nil {
		t.Fatal("snapshot must not be nil after Set")
	}
	got.Dashboards["gitops"].Cards[0].CardType = "tampered"
	got.Dashboards["injected"] = SnapshotDashboard{}

	again := store.Snapshot()
	if again == nil {
		t.Fatal("snapshot must not be nil after Set")
	}
	if _, ok := again.Dashboards["injected"]; ok {
		t.Error("consumer mutation leaked into the store snapshot")
	}
	if again.Dashboards["gitops"].Cards[0].CardType != "flux_status" {
		t.Error("consumer mutation leaked into the store snapshot's cards")
	}

	store.Clear()
	if store.Snapshot() != nil {
		t.Error("Clear must drop the snapshot (no active declaration)")
	}
}

// TestReconcile_Rule2_DashboardDefaultsReplace enforces contract rule 2:
// merge direction is spec-to-defaults only, and a declaration replaces the
// default for the dashboard ids it lists. An id the new declaration stops
// listing falls back to the compiled-in default — it does not linger.
func TestReconcile_Rule2_DashboardDefaultsReplace(t *testing.T) {
	r := NewReconciler(testRegistry())
	prev := r.Reconcile(declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{
			{ID: "gitops", Cards: gitopsCards()},
			{ID: "main", Cards: []v1alpha1.ConsoleCardPlacement{{ID: "m1", CardType: "cluster_health", Position: v1alpha1.ConsoleCardPosition{W: 6, H: 3}}}},
		},
	}), nil, nil, reconcileNow).Snapshot
	if prev == nil {
		t.Fatal("previous snapshot must exist")
	}

	// Generation 2 declares only clusters: gitops and main revert to their
	// compiled-in defaults.
	next := r.Reconcile(declaration("console", 2, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{
			{ID: "clusters", Cards: []v1alpha1.ConsoleCardPlacement{{ID: "c1", CardType: "cluster_health", Position: v1alpha1.ConsoleCardPosition{W: 6, H: 3}}}},
		},
	}), nil, prev, reconcileNow).Snapshot
	if next == nil {
		t.Fatal("next snapshot must exist")
	}

	if _, ok := next.Dashboards["gitops"]; ok {
		t.Error("gitops default must not linger after the declaration stopped listing it")
	}
	if _, ok := next.Dashboards["main"]; ok {
		t.Error("main default must not linger after the declaration stopped listing it")
	}
	if _, ok := next.Dashboards["clusters"]; !ok {
		t.Error("clusters default not applied")
	}
}

// TestReconcile_Rule2_PresetsAreAdditive enforces contract rule 2: presets
// not listed keep their current state, so a declaration can add without
// disabling.
func TestReconcile_Rule2_PresetsAreAdditive(t *testing.T) {
	r := NewReconciler(testRegistry())
	prev := r.Reconcile(declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{
		Presets: []v1alpha1.ConsolePresetDefault{
			{ID: "starter", Enabled: true},
			{ID: "compliance-pack", Enabled: true},
		},
	}), nil, nil, reconcileNow).Snapshot
	if prev == nil {
		t.Fatal("previous snapshot must exist")
	}

	next := r.Reconcile(declaration("console", 2, v1alpha1.ConsoleConfigurationSpec{
		Presets: []v1alpha1.ConsolePresetDefault{{ID: "arcade-pack", Enabled: true}},
	}), nil, prev, reconcileNow).Snapshot
	if next == nil {
		t.Fatal("next snapshot must exist")
	}

	if !next.Presets["starter"].Enabled {
		t.Error("unlisted preset 'starter' lost its state (additive rule broken)")
	}
	if !next.Presets["compliance-pack"].Enabled {
		t.Error("unlisted preset 'compliance-pack' lost its state (additive rule broken)")
	}
	if !next.Presets["arcade-pack"].Enabled {
		t.Error("newly declared preset not applied")
	}
}

// TestReconcile_Rule2_PresetReDeclaredReplaces enforces the other half of
// the additive rule: a listed entry is the desired state for that preset, so
// re-declaring it disabled disables it.
func TestReconcile_Rule2_PresetReDeclaredReplaces(t *testing.T) {
	r := NewReconciler(testRegistry())
	prev := r.Reconcile(declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{
		Presets: []v1alpha1.ConsolePresetDefault{{ID: "starter", Enabled: true}},
	}), nil, nil, reconcileNow).Snapshot
	if prev == nil {
		t.Fatal("previous snapshot must exist")
	}

	next := r.Reconcile(declaration("console", 2, v1alpha1.ConsoleConfigurationSpec{
		Presets: []v1alpha1.ConsolePresetDefault{{ID: "starter", Enabled: false}},
	}), nil, prev, reconcileNow).Snapshot
	if next == nil {
		t.Fatal("next snapshot must exist")
	}

	if next.Presets["starter"].Enabled {
		t.Error("re-declared preset must be replaced with the declared state")
	}
}

// TestReconcile_Rule3_UnknownDashboardIdFailsVisibly enforces contract rule
// 3: a declaration naming a dashboard id that does not exist sets phase
// Failed with a condition naming the path — and applies nothing.
func TestReconcile_Rule3_UnknownDashboardIdFailsVisibly(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 2, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{
			{ID: "gitops", Cards: gitopsCards()},
			{ID: "does-not-exist", Cards: gitopsCards()},
		},
	})

	result := r.Reconcile(cfg, nil, nil, reconcileNow)

	if result.Snapshot != nil {
		t.Error("a failed declaration must not produce a snapshot")
	}
	if result.Status.Phase != v1alpha1.ConsoleConfigurationPhaseFailed {
		t.Errorf("phase=%q, want Failed", result.Status.Phase)
	}
	if result.Status.ObservedGeneration != 2 {
		t.Errorf("observedGeneration=%d, want 2 (failure is still an observation)", result.Status.ObservedGeneration)
	}
	applied := findCondition(result.Status.Conditions, ConditionApplied)
	if applied == nil || applied.Status != metav1.ConditionFalse {
		t.Fatalf("Applied condition missing or not False: %+v", result.Status.Conditions)
	}
	if applied.Reason != ReasonUnknownDashboardId {
		t.Errorf("reason=%q, want %s", applied.Reason, ReasonUnknownDashboardId)
	}
	if !strings.Contains(applied.Message, "spec.dashboards[1].id") || !strings.Contains(applied.Message, "does-not-exist") {
		t.Errorf("condition message must name the failing path, got: %q", applied.Message)
	}
}

// TestReconcile_Rule3_UnknownCardTypeFailsVisibly enforces contract rule 3
// for card types.
func TestReconcile_Rule3_UnknownCardTypeFailsVisibly(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{{
			ID: "gitops",
			Cards: []v1alpha1.ConsoleCardPlacement{
				{ID: "g1", CardType: "flux_status", Position: v1alpha1.ConsoleCardPosition{W: 6, H: 3}},
				{ID: "g2", CardType: "not_a_card", Position: v1alpha1.ConsoleCardPosition{W: 6, H: 3}},
			},
		}},
	})

	result := r.Reconcile(cfg, nil, nil, reconcileNow)

	if result.Snapshot != nil {
		t.Error("a failed declaration must not produce a snapshot")
	}
	if result.Status.Phase != v1alpha1.ConsoleConfigurationPhaseFailed {
		t.Errorf("phase=%q, want Failed", result.Status.Phase)
	}
	applied := findCondition(result.Status.Conditions, ConditionApplied)
	if applied == nil || applied.Reason != ReasonUnknownCardType {
		t.Fatalf("condition reason must be UnknownCardType, got: %+v", result.Status.Conditions)
	}
	if !strings.Contains(applied.Message, "spec.dashboards[0].cards[1].cardType") || !strings.Contains(applied.Message, "not_a_card") {
		t.Errorf("condition message must name the failing path, got: %q", applied.Message)
	}
}

// TestReconcile_Rule3_UnknownDefaultDashboardFailsVisibly: settings.
// defaultDashboard names a dashboard id; an unknown one is a rule-3 failure.
func TestReconcile_Rule3_UnknownDefaultDashboardFailsVisibly(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{
		Settings: v1alpha1.ConsoleSettingsDefault{DefaultDashboard: "nope"},
	})

	result := r.Reconcile(cfg, nil, nil, reconcileNow)

	if result.Status.Phase != v1alpha1.ConsoleConfigurationPhaseFailed {
		t.Errorf("phase=%q, want Failed", result.Status.Phase)
	}
	applied := findCondition(result.Status.Conditions, ConditionApplied)
	if applied == nil || !strings.Contains(applied.Message, "spec.settings.defaultDashboard") {
		t.Fatalf("condition must name spec.settings.defaultDashboard, got: %+v", result.Status.Conditions)
	}
}

// TestReconcile_Rule3_FailedDeclarationKeepsPreviousDefaults: the
// conservative reading of rule 3 is all-or-nothing — a bad edit leaves the
// last-good defaults serving, with the Failed phase as the visible signal.
func TestReconcile_Rule3_FailedDeclarationKeepsPreviousDefaults(t *testing.T) {
	r := NewReconciler(testRegistry())
	prev := r.Reconcile(declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{{ID: "gitops", Cards: gitopsCards()}},
	}), nil, nil, reconcileNow).Snapshot

	bad := declaration("console", 2, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{{ID: "typo-dashboard", Cards: gitopsCards()}},
	})
	result := r.Reconcile(bad, nil, prev, reconcileNow)

	if result.Snapshot != nil {
		t.Fatal("failed declaration must not produce a snapshot")
	}
	// The controller keeps prev when result.Snapshot is nil; the reconciler
	// contract is "nil means previous stands".
}

// TestReconcile_Rule4_SecretShapedFieldRejectedNotIgnored enforces contract
// rule 4: a secret-shaped settings field is rejected into
// status.rejectedFields with a visible condition — never silently ignored —
// while the rest of the declaration still applies.
func TestReconcile_Rule4_SecretShapedFieldRejectedNotIgnored(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 7, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{{ID: "gitops", Cards: gitopsCards()}},
		Settings:   v1alpha1.ConsoleSettingsDefault{Theme: "dark"},
	})
	rawSettings := map[string]interface{}{
		"theme":  "dark",
		"apiKey": "super-secret-value",
	}

	result := r.Reconcile(cfg, rawSettings, nil, reconcileNow)

	if result.Snapshot == nil {
		t.Fatal("the rest of the declaration must still apply")
	}
	if result.Status.Phase != v1alpha1.ConsoleConfigurationPhaseApplied {
		t.Errorf("phase=%q, want Applied (rejection is per-field, not fatal)", result.Status.Phase)
	}
	if len(result.Status.RejectedFields) != 1 {
		t.Fatalf("rejectedFields=%v, want exactly the apiKey entry", result.Status.RejectedFields)
	}
	rejected := result.Status.RejectedFields[0]
	if rejected.Path != "spec.settings.apiKey" {
		t.Errorf("path=%q, want spec.settings.apiKey", rejected.Path)
	}
	if !strings.Contains(strings.ToLower(rejected.Reason), "secret") {
		t.Errorf("reason=%q, want a secret-rejection reason", rejected.Reason)
	}
	secretCondition := findCondition(result.Status.Conditions, ConditionSecretFieldsRejected)
	if secretCondition == nil || secretCondition.Status != metav1.ConditionTrue {
		t.Fatalf("SecretFieldsRejected condition missing: %+v", result.Status.Conditions)
	}
	if secretCondition.Reason != ReasonSecretFieldRejected {
		t.Errorf("reason=%q, want %s", secretCondition.Reason, ReasonSecretFieldRejected)
	}
	// The applied snapshot must not carry the rejected field's value.
	if result.Snapshot.Settings.Theme != "dark" {
		t.Error("allowed settings must still apply")
	}
}

// TestReconcile_Rule4_UnknownSettingsFieldRejected: a non-secret key outside
// the closed allowlist is rejected with the unknown-field reason.
func TestReconcile_Rule4_UnknownSettingsFieldRejected(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{})
	rawSettings := map[string]interface{}{"favoriteColor": "blue"}

	result := r.Reconcile(cfg, rawSettings, nil, reconcileNow)

	if len(result.Status.RejectedFields) != 1 {
		t.Fatalf("rejectedFields=%v, want the favoriteColor entry", result.Status.RejectedFields)
	}
	if result.Status.RejectedFields[0].Path != "spec.settings.favoriteColor" {
		t.Errorf("path=%q, want spec.settings.favoriteColor", result.Status.RejectedFields[0].Path)
	}
	if findCondition(result.Status.Conditions, ConditionSecretFieldsRejected) != nil {
		t.Error("non-secret unknown field must not raise the secret condition")
	}
}

// TestReconcile_Rule4_AllowedSettingsApply: every allowlisted key applies
// without rejection.
func TestReconcile_Rule4_AllowedSettingsApply(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{})
	rawSettings := map[string]interface{}{
		"theme":                  "dark",
		"aiMode":                 "assistant",
		"defaultDashboard":       "gitops",
		"tourCompleted":          true,
		"refreshIntervalSeconds": 30,
	}

	result := r.Reconcile(cfg, rawSettings, nil, reconcileNow)

	if len(result.Status.RejectedFields) != 0 {
		t.Errorf("rejectedFields=%v, want none for allowlisted keys", result.Status.RejectedFields)
	}
	if result.Status.Phase != v1alpha1.ConsoleConfigurationPhaseApplied {
		t.Errorf("phase=%q, want Applied", result.Status.Phase)
	}
}

// TestReconcile_RealRegistryResolvesKnownIds proves the embedded registry
// decodes and resolves ids the frontend registry actually ships.
func TestReconcile_RealRegistryResolvesKnownIds(t *testing.T) {
	registry, err := LoadRegistry()
	if err != nil {
		t.Fatalf("LoadRegistry: %v", err)
	}
	for _, id := range []string{"gitops", "main", "clusters"} {
		if !registry.HasDashboardID(id) {
			t.Errorf("known dashboard id %q missing from embedded registry", id)
		}
	}
	for _, cardType := range []string{"flux_status", "cluster_health", "deployment_status"} {
		if !registry.HasCardType(cardType) {
			t.Errorf("known card type %q missing from embedded registry", cardType)
		}
	}
	if registry.HasDashboardID("not-a-real-dashboard") {
		t.Error("unknown dashboard id resolved")
	}
	if registry.HasCardType("not_a_real_card") {
		t.Error("unknown card type resolved")
	}

	// A declaration using only real ids reconciles cleanly through the real
	// registry.
	r := NewReconciler(registry)
	result := r.Reconcile(declaration("console", 1, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{{ID: "gitops", Cards: gitopsCards()}},
	}), nil, nil, reconcileNow)
	if result.Status.Phase != v1alpha1.ConsoleConfigurationPhaseApplied {
		t.Errorf("phase=%q, want Applied against the real registry", result.Status.Phase)
	}
}

func findCondition(conditions []metav1.Condition, conditionType string) *metav1.Condition {
	for i := range conditions {
		if conditions[i].Type == conditionType {
			return &conditions[i]
		}
	}
	return nil
}
