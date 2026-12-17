package v1alpha1

import (
	"testing"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

func consoleConfigurationFixture() *ConsoleConfiguration {
	tourCompleted := true
	refresh := 30
	groupBy := true
	return &ConsoleConfiguration{
		TypeMeta:   metav1.TypeMeta{APIVersion: GroupVersion.String(), Kind: "ConsoleConfiguration"},
		ObjectMeta: metav1.ObjectMeta{Name: "console", Generation: 3},
		Spec: ConsoleConfigurationSpec{
			Dashboards: []ConsoleDashboardDefault{{
				ID:                 "gitops",
				StorageKeyOverride: "kubestellar-unified-gitops-dashboard-v3",
				Cards: []ConsoleCardPlacement{{
					ID:       "gitops-1",
					CardType: "flux_status",
					Title:    "Flux CD",
					Config:   map[string]interface{}{"refresh": true},
					Position: ConsoleCardPosition{W: 6, H: 3, X: 0, Y: 0},
				}},
			}},
			Presets: []ConsolePresetDefault{{ID: "gitops-starter", Enabled: true, Pinned: true}},
			Settings: ConsoleSettingsDefault{
				Theme:                  "dark",
				AIMode:                 "assistant",
				DefaultDashboard:       "gitops",
				TourCompleted:          &tourCompleted,
				RefreshIntervalSeconds: &refresh,
			},
			MissionControl: ConsoleMissionControlDefaults{GroupByController: &groupBy},
		},
	}
}

func TestConsoleConfigurationGVRMatchesCRD(t *testing.T) {
	if ConsoleConfigurationGVR.Group != "console.kubestellar.io" {
		t.Errorf("group=%q, want console.kubestellar.io", ConsoleConfigurationGVR.Group)
	}
	if ConsoleConfigurationGVR.Version != "v1alpha1" {
		t.Errorf("version=%q, want v1alpha1", ConsoleConfigurationGVR.Version)
	}
	if ConsoleConfigurationGVR.Resource != "consoleconfigurations" {
		t.Errorf("resource=%q, want consoleconfigurations", ConsoleConfigurationGVR.Resource)
	}
}

func TestConsoleConfigurationPhaseConstants(t *testing.T) {
	// The CRD status.phase enum is Pending, Applied, Failed; the reconciler
	// writes these constants, so a typo here surfaces as a schema violation
	// at runtime. Pin them to the enum.
	for _, tc := range []struct{ constant, want string }{
		{ConsoleConfigurationPhasePending, "Pending"},
		{ConsoleConfigurationPhaseApplied, "Applied"},
		{ConsoleConfigurationPhaseFailed, "Failed"},
	} {
		if tc.constant != tc.want {
			t.Errorf("phase constant=%q, want %q", tc.constant, tc.want)
		}
	}
}

func TestConsoleConfigurationRoundTrip(t *testing.T) {
	original := consoleConfigurationFixture()

	u, err := original.ToUnstructured()
	if err != nil {
		t.Fatalf("ToUnstructured: %v", err)
	}
	if u.GetAPIVersion() != GroupVersion.String() {
		t.Errorf("apiVersion=%q, want %q", u.GetAPIVersion(), GroupVersion.String())
	}
	if u.GetKind() != "ConsoleConfiguration" {
		t.Errorf("kind=%q, want ConsoleConfiguration", u.GetKind())
	}

	decoded, err := ConsoleConfigurationFromUnstructured(u)
	if err != nil {
		t.Fatalf("ConsoleConfigurationFromUnstructured: %v", err)
	}
	if decoded.Name != "console" {
		t.Errorf("name=%q, want console", decoded.Name)
	}
	if decoded.Generation != 3 {
		t.Errorf("generation=%d, want 3", decoded.Generation)
	}
	if len(decoded.Spec.Dashboards) != 1 || decoded.Spec.Dashboards[0].ID != "gitops" {
		t.Errorf("dashboards not round-tripped: %+v", decoded.Spec.Dashboards)
	}
	card := decoded.Spec.Dashboards[0].Cards[0]
	if card.CardType != "flux_status" || card.Position.W != 6 || card.Position.H != 3 {
		t.Errorf("card placement not round-tripped: %+v", card)
	}
	if decoded.Spec.Dashboards[0].StorageKeyOverride != "kubestellar-unified-gitops-dashboard-v3" {
		t.Errorf("storageKeyOverride not round-tripped: %+v", decoded.Spec.Dashboards[0])
	}
	if len(decoded.Spec.Presets) != 1 || !decoded.Spec.Presets[0].Pinned {
		t.Errorf("presets not round-tripped: %+v", decoded.Spec.Presets)
	}
	if decoded.Spec.Settings.Theme != "dark" || decoded.Spec.Settings.DefaultDashboard != "gitops" {
		t.Errorf("settings not round-tripped: %+v", decoded.Spec.Settings)
	}
	if decoded.Spec.Settings.TourCompleted == nil || !*decoded.Spec.Settings.TourCompleted {
		t.Error("tourCompleted pointer not round-tripped")
	}
	if decoded.Spec.Settings.RefreshIntervalSeconds == nil || *decoded.Spec.Settings.RefreshIntervalSeconds != 30 {
		t.Error("refreshIntervalSeconds pointer not round-tripped")
	}
	if decoded.Spec.MissionControl.GroupByController == nil || !*decoded.Spec.MissionControl.GroupByController {
		t.Error("missionControl not round-tripped")
	}
}

func TestConsoleConfigurationFromUnstructured_EmptyObject(t *testing.T) {
	// A ConsoleConfiguration with no spec (kubectl create with just a name)
	// must decode without error: the reconciler treats it as an empty
	// declaration, not a crash.
	u := &unstructured.Unstructured{Object: map[string]interface{}{
		"apiVersion": GroupVersion.String(),
		"kind":       "ConsoleConfiguration",
		"metadata":   map[string]interface{}{"name": "console"},
	}}
	decoded, err := ConsoleConfigurationFromUnstructured(u)
	if err != nil {
		t.Fatalf("decode empty object: %v", err)
	}
	if decoded.Spec.Dashboards != nil || decoded.Spec.Presets != nil {
		t.Errorf("empty spec decoded to non-nil collections: %+v", decoded.Spec)
	}
}

// TestConsoleConfigurationToUnstructured_MarshalError: a config value json
// cannot encode must surface the marshal error, not a half-built object.
func TestConsoleConfigurationToUnstructured_MarshalError(t *testing.T) {
	cc := consoleConfigurationFixture()
	cc.Spec.Dashboards[0].Cards[0].Config = map[string]interface{}{"bad": make(chan int)}
	if _, err := cc.ToUnstructured(); err == nil {
		t.Fatal("expected a marshal error for a non-encodable card config value")
	}
}

// TestConsoleConfigurationFromUnstructured_DecodeErrors: both conversion
// failure modes (a non-encodable unstructured value, and a spec of the wrong
// shape) must return the error rather than mis-decode.
func TestConsoleConfigurationFromUnstructured_DecodeErrors(t *testing.T) {
	u := &unstructured.Unstructured{Object: map[string]interface{}{
		"spec": make(chan int),
	}}
	if _, err := ConsoleConfigurationFromUnstructured(u); err == nil {
		t.Fatal("expected a marshal error for a non-encodable unstructured value")
	}

	u = &unstructured.Unstructured{Object: map[string]interface{}{
		"spec": "not-an-object",
	}}
	if _, err := ConsoleConfigurationFromUnstructured(u); err == nil {
		t.Fatal("expected a decode error for a non-object spec")
	}
}
