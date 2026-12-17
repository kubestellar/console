package consoleconfig

import (
	"testing"
)

func TestLoadRegistry_DecodesEmbeddedSets(t *testing.T) {
	registry, err := LoadRegistry()
	if err != nil {
		t.Fatalf("LoadRegistry: %v", err)
	}
	if len(registry.dashboardIDs) == 0 || len(registry.cardTypes) == 0 {
		t.Fatalf("embedded registry empty: dashboards=%d cardTypes=%d", len(registry.dashboardIDs), len(registry.cardTypes))
	}
}

func TestMustLoadRegistry(t *testing.T) {
	// Panics only on a corrupt build-time artifact; the happy path must not.
	if MustLoadRegistry() == nil {
		t.Fatal("MustLoadRegistry returned nil")
	}
}

func TestSettingsKeyAllowlist(t *testing.T) {
	// The allowlist mirrors the CRD's closed spec.settings schema; the
	// contract-suite drift test compares the two, this test pins the
	// behavior of the helpers.
	allowed := []string{"theme", "aiMode", "defaultDashboard", "tourCompleted", "refreshIntervalSeconds"}
	for _, key := range allowed {
		if !IsSettingsKeyAllowed(key) {
			t.Errorf("key %q must be allowed", key)
		}
		if IsSecretShapedKey(key) {
			t.Errorf("allowlisted key %q must not be secret-shaped", key)
		}
	}
	for _, key := range []string{"apiKey", "slackWebhookUrl", "password", "pagerdutyRoutingKey", "opsgenieApiKey", "feedbackToken", "credentials"} {
		if IsSettingsKeyAllowed(key) {
			t.Errorf("key %q must not be allowed", key)
		}
		if !IsSecretShapedKey(key) {
			t.Errorf("key %q must be detected as secret-shaped", key)
		}
	}
	if !IsSecretShapedKey("NotificationSecret") {
		t.Error("secret detection must be case-insensitive")
	}
}
