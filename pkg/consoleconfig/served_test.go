package consoleconfig

import (
	"testing"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
)

// specWithStorageOverride declares two dashboards: gitops (no override — the
// registry key applies) and clusters (overridden).
func specWithStorageOverride() v1alpha1.ConsoleConfigurationSpec {
	return v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{
			{
				ID:    "gitops",
				Cards: gitopsCards(),
			},
			{
				ID:                 "clusters",
				StorageKeyOverride: "custom-clusters-key",
				Cards: []v1alpha1.ConsoleCardPlacement{
					{ID: "c1", CardType: "cluster_health", Position: v1alpha1.ConsoleCardPosition{W: 6, H: 3}},
				},
			},
		},
	}
}

// TestSnapshot_ToAPI covers the served read shape: the frontend merge point
// consumes exactly these fields, indexed by the per-browser storage key.
func TestSnapshot_ToAPI(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 4, specWithStorageOverride())
	snapshot := r.Reconcile(cfg, nil, nil, reconcileNow).Snapshot
	if snapshot == nil {
		t.Fatal("expected a snapshot")
	}

	api := snapshot.ToAPI()
	if !api.Active {
		t.Fatal("an applied snapshot must serve active=true")
	}
	if api.Source.Name != "console" || api.Source.Generation != 4 {
		t.Errorf("source=%+v, want console/4", api.Source)
	}
	if api.Source.AppliedAt == "" {
		t.Error("source.appliedAt must be set (audit trail)")
	}
	if len(api.Dashboards) != 2 {
		t.Fatalf("dashboards=%d, want 2", len(api.Dashboards))
	}
	// Sorted by id for a stable body.
	if api.Dashboards[0].ID != "clusters" || api.Dashboards[1].ID != "gitops" {
		t.Errorf("dashboards not sorted by id: %+v", api.Dashboards)
	}
	gitops := api.Dashboards[1]
	if gitops.StorageKey != "kubestellar-unified-gitops-dashboard-v2" {
		t.Errorf("gitops storageKey=%q, want the registry key when no override is declared", gitops.StorageKey)
	}
	if len(gitops.Cards) != 1 || gitops.Cards[0].CardType != "flux_status" {
		t.Errorf("gitops cards not served: %+v", gitops.Cards)
	}
	clusters := api.Dashboards[0]
	if clusters.StorageKey != "custom-clusters-key" {
		t.Errorf("clusters storageKey=%q, want the declared override", clusters.StorageKey)
	}
}

// TestSnapshot_ToAPI_EmptyAndInactive: a nil snapshot (no active declaration)
// serves the inactive shape so the frontend fails open to compiled-in
// defaults.
func TestSnapshot_ToAPI_EmptyAndInactive(t *testing.T) {
	var snapshot *Snapshot
	api := snapshot.ToAPI()
	if api.Active {
		t.Error("nil snapshot must serve active=false")
	}
	if len(api.Dashboards) != 0 {
		t.Errorf("dashboards=%d, want 0", len(api.Dashboards))
	}

	if inactive := InactiveAPISnapshot(); inactive.Active {
		t.Error("InactiveAPISnapshot must serve active=false")
	}
}

// TestReconcile_ResolvesStorageKeys pins the storage-key resolution: the
// declaration's storageKeyOverride wins; otherwise the registry's
// compiled-in key for the dashboard id is used.
func TestReconcile_ResolvesStorageKeys(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 1, specWithStorageOverride())
	snapshot := r.Reconcile(cfg, nil, nil, reconcileNow).Snapshot
	if snapshot == nil {
		t.Fatal("expected a snapshot")
	}

	if snapshot.Dashboards["gitops"].StorageKey != "kubestellar-unified-gitops-dashboard-v2" {
		t.Errorf("gitops storageKey=%q, want the registry key", snapshot.Dashboards["gitops"].StorageKey)
	}
	if snapshot.Dashboards["clusters"].StorageKey != "custom-clusters-key" {
		t.Errorf("clusters storageKey=%q, want the declared override", snapshot.Dashboards["clusters"].StorageKey)
	}
}
