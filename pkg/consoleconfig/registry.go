// Package consoleconfig implements the ConsoleConfiguration reconciler and
// cluster-defaults store (GitOps Integration RFC Track 2 Phase 2, issue
// #25377). The reconciliation contract is
// docs/plans/GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md; the two contract-critical
// rules are enforced here:
//
//   - Rule 1 (defaults, never overrides): the reconciler only writes the
//     cluster-defaults snapshot served to fresh browsers. It never writes to
//     any per-user store; per-browser layouts and per-user settings keep
//     winning because the snapshot is a default, merged under local
//     preferences by the reader.
//   - Rule 4 (reject, never ignore): settings keys outside the closed
//     allowlist — secret-shaped ones in particular — are recorded in
//     status.rejectedFields with a reason, never silently dropped.
package consoleconfig

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"regexp"
)

// registryJSON carries the dashboard ids and card types extracted from the
// frontend registry (web/src/config/dashboards) by
// scripts/gen-consoleconfig-registry.mjs. The contract-suite drift test
// regenerates and compares, so the embedded sets cannot drift from the
// frontend registry (contract rule 3: unknown ids fail visibly).
//
//go:embed registry.json
var registryJSON []byte

// secretShapePattern matches settings key names that are secret-shaped. A
// key matching this pattern is rejected with the SecretFieldRejected reason
// even if a future CRD schema edit were to admit it (contract rule 4: a
// silent skip would teach declarative users that secrets "work" here).
var secretShapePattern = regexp.MustCompile(`(?i)secret|token|password|passphrase|credential|api[-_]?key`)

// allowedSettingsKeys is the closed set of settings keys the reconciler
// applies. It mirrors the CRD's closed spec.settings schema
// (x-kubernetes-preserve-unknown-fields: false); the contract-suite drift
// test compares the two so they cannot drift apart. Any other key found in a
// declaration's raw spec.settings is rejected into status.rejectedFields.
var allowedSettingsKeys = map[string]struct{}{
	"theme":                  {},
	"aiMode":                 {},
	"defaultDashboard":       {},
	"tourCompleted":          {},
	"refreshIntervalSeconds": {},
}

// Registry is the set of known dashboard ids and card types declarations are
// resolved against (contract rule 3), plus each dashboard's per-browser
// storage key (the localStorage key the browser persists layouts under — the
// read API indexes declared defaults by it so the frontend merge point, which
// only knows the storage key, can find them).
type Registry struct {
	dashboardIDs        map[string]struct{}
	cardTypes           map[string]struct{}
	dashboardStorageKey map[string]string
}

// LoadRegistry decodes the embedded registry.json.
func LoadRegistry() (*Registry, error) {
	var raw struct {
		DashboardIDs         []string          `json:"dashboardIds"`
		CardTypes            []string          `json:"cardTypes"`
		DashboardStorageKeys map[string]string `json:"dashboardStorageKeys"`
	}
	if err := json.Unmarshal(registryJSON, &raw); err != nil {
		return nil, fmt.Errorf("decode embedded consoleconfig registry: %w", err)
	}

	registry := &Registry{
		dashboardIDs:        make(map[string]struct{}, len(raw.DashboardIDs)),
		cardTypes:           make(map[string]struct{}, len(raw.CardTypes)),
		dashboardStorageKey: make(map[string]string, len(raw.DashboardStorageKeys)),
	}
	for _, id := range raw.DashboardIDs {
		registry.dashboardIDs[id] = struct{}{}
	}
	for _, t := range raw.CardTypes {
		registry.cardTypes[t] = struct{}{}
	}
	for id, key := range raw.DashboardStorageKeys {
		registry.dashboardStorageKey[id] = key
	}
	if len(registry.dashboardIDs) == 0 || len(registry.cardTypes) == 0 {
		return nil, fmt.Errorf("embedded consoleconfig registry is empty (dashboards=%d cardTypes=%d)", len(registry.dashboardIDs), len(registry.cardTypes))
	}
	return registry, nil
}

// MustLoadRegistry is LoadRegistry for package-level initialization; it
// panics only on a corrupt embedded registry, which is a build-time artifact
// guarded by the contract-suite drift test.
func MustLoadRegistry() *Registry {
	registry, err := LoadRegistry()
	if err != nil {
		panic(err)
	}
	return registry
}

// HasDashboardID reports whether the dashboard id exists in the frontend
// dashboard registry.
func (r *Registry) HasDashboardID(id string) bool {
	_, ok := r.dashboardIDs[id]
	return ok
}

// HasCardType reports whether the card type exists in the frontend card
// registry.
func (r *Registry) HasCardType(cardType string) bool {
	_, ok := r.cardTypes[cardType]
	return ok
}

// StorageKeyForDashboard returns the per-browser storage key the dashboard's
// config declares (the key the browser persists its layout under), and
// whether the dashboard id is known.
func (r *Registry) StorageKeyForDashboard(id string) (string, bool) {
	key, ok := r.dashboardStorageKey[id]
	return key, ok
}

// IsSettingsKeyAllowed reports whether the settings key is inside the closed
// allowlist the reconciler applies.
func IsSettingsKeyAllowed(key string) bool {
	_, ok := allowedSettingsKeys[key]
	return ok
}

// IsSecretShapedKey reports whether a settings key name looks secret-shaped.
func IsSecretShapedKey(key string) bool {
	return secretShapePattern.MatchString(key)
}
