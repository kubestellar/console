package consoleconfig

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	dynamicfake "k8s.io/client-go/dynamic/fake"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
)

var consoleConfigListKinds = map[schema.GroupVersionResource]string{
	{Group: "console.kubestellar.io", Version: "v1alpha1", Resource: "consoleconfigurations"}: "ConsoleConfigurationList",
}

func newFakeClient(objects ...runtime.Object) *dynamicfake.FakeDynamicClient {
	return dynamicfake.NewSimpleDynamicClientWithCustomListKinds(runtime.NewScheme(), consoleConfigListKinds, objects...)
}

// listItems lists ConsoleConfigurations through the fake client, failing the
// test on error (the SUT's error path is exercised separately).
func listItems(t *testing.T, ctx context.Context, client *dynamicfake.FakeDynamicClient) []unstructured.Unstructured {
	t.Helper()
	list, err := client.Resource(v1alpha1.ConsoleConfigurationGVR).List(ctx, metav1.ListOptions{})
	if err != nil {
		t.Fatalf("list consoleconfigurations: %v", err)
	}
	return list.Items
}

// countUpdateActions counts update actions recorded by the fake client.
func countUpdateActions(client *dynamicfake.FakeDynamicClient) int {
	count := 0
	for _, action := range client.Actions() {
		if action.GetVerb() == "update" {
			count++
		}
	}
	return count
}

func unstructuredDeclaration(name string, creation time.Time, spec map[string]interface{}) *unstructured.Unstructured {
	return &unstructured.Unstructured{Object: map[string]interface{}{
		"apiVersion": v1alpha1.GroupVersion.String(),
		"kind":       "ConsoleConfiguration",
		"metadata": map[string]interface{}{
			"name":              name,
			"creationTimestamp": creation.UTC().Format(time.RFC3339),
			"generation":        int64(1),
		},
		"spec": spec,
	}}
}

func gitopsSpec() map[string]interface{} {
	return map[string]interface{}{
		"dashboards": []interface{}{map[string]interface{}{
			"id": "gitops",
			"cards": []interface{}{map[string]interface{}{
				"id":       "gitops-1",
				"cardType": "flux_status",
				// int64, not int: the fake client's tracker deep-copies stored
				// objects through runtime.DeepCopyJSONValue, which panics on
				// plain int (a real API server round-trip only ever produces
				// int64/float64 in unstructured maps).
				"position": map[string]interface{}{"w": int64(6), "h": int64(3), "x": int64(0), "y": int64(0)},
			}},
		}},
	}
}

func newTestController(client *dynamicfake.FakeDynamicClient) (*Controller, *SnapshotStore) {
	store := NewSnapshotStore()
	return NewController(client, store, testRegistry()), store
}

func statusJSON(t *testing.T, object *unstructured.Unstructured) string {
	t.Helper()
	data, err := json.Marshal(object.Object["status"])
	if err != nil {
		t.Fatalf("marshal status: %v", err)
	}
	return string(data)
}

func TestController_SingleDeclarationAppliesAndWritesStatus(t *testing.T) {
	ctx := context.Background()
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, store := newTestController(client)

	if err := controller.reconcileList(ctx, listItems(t, ctx, client), reconcileNow); err != nil {
		t.Fatalf("reconcileList: %v", err)
	}

	snapshot := store.Snapshot()
	if snapshot == nil {
		t.Fatal("declaration not applied to the store")
	}
	if _, ok := snapshot.Dashboards["gitops"]; !ok {
		t.Error("gitops default not in the store snapshot")
	}

	updated, err := client.Resource(v1alpha1.ConsoleConfigurationGVR).Get(ctx, "console", metav1.GetOptions{})
	if err != nil {
		t.Fatalf("get updated object: %v", err)
	}
	status := statusJSON(t, updated)
	if !strings.Contains(status, `"phase":"Applied"`) {
		t.Errorf("phase not Applied in status: %s", status)
	}
	if !strings.Contains(status, `"observedGeneration":1`) {
		t.Errorf("observedGeneration not 1 in status: %s", status)
	}
}

// TestController_StatusWriteIsIdempotent guards the reconcile loop: the
// controller's own UpdateStatus bumps the resourceVersion and re-fires the
// watch, so an unchanged status must not be written twice.
func TestController_StatusWriteIsIdempotent(t *testing.T) {
	ctx := context.Background()
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, _ := newTestController(client)

	if err := controller.reconcileList(ctx, listItems(t, ctx, client), reconcileNow); err != nil {
		t.Fatalf("first reconcileList: %v", err)
	}
	updates := countUpdateActions(client)

	if err := controller.reconcileList(ctx, listItems(t, ctx, client), reconcileNow); err != nil {
		t.Fatalf("second reconcileList: %v", err)
	}
	if got := countUpdateActions(client); got != updates {
		t.Errorf("second reconcile performed %d status writes (want 0): status writes must be skipped when unchanged", got-updates)
	}
}

// TestController_EmptyListClearsStore: with no declaration the console serves
// its compiled-in defaults (the store must not serve a stale snapshot).
func TestController_EmptyListClearsStore(t *testing.T) {
	ctx := context.Background()
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, store := newTestController(client)

	if err := controller.reconcileList(ctx, listItems(t, ctx, client), reconcileNow); err != nil {
		t.Fatalf("reconcileList: %v", err)
	}
	if store.Snapshot() == nil {
		t.Fatal("declaration not applied")
	}

	if err := controller.reconcileList(ctx, nil, reconcileNow); err != nil {
		t.Fatalf("reconcileList with no objects: %v", err)
	}
	if store.Snapshot() != nil {
		t.Error("store must be cleared when no declaration exists")
	}
}

// TestController_Rule7_PrefersNamedConsole enforces contract rule 7: the
// reconciler reads the single object named consoleconfigurations/console.
func TestController_Rule7_PrefersNamedConsole(t *testing.T) {
	ctx := context.Background()
	older := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	newer := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	client := newFakeClient(
		unstructuredDeclaration("team-defaults", older, gitopsSpec()),
		unstructuredDeclaration("console", newer, gitopsSpec()),
	)
	controller, store := newTestController(client)

	if err := controller.reconcileList(ctx, listItems(t, ctx, client), reconcileNow); err != nil {
		t.Fatalf("reconcileList: %v", err)
	}

	snapshot := store.Snapshot()
	if snapshot == nil {
		t.Fatal("declaration not applied to the store")
	}
	if snapshot.SourceName != "console" {
		t.Errorf("active declaration=%q, want the object named console even though it is newer", snapshot.SourceName)
	}

	// The conflict is surfaced on the active object (rule 7: surfaced, not
	// merged).
	updated, err := client.Resource(v1alpha1.ConsoleConfigurationGVR).Get(ctx, "console", metav1.GetOptions{})
	if err != nil {
		t.Fatalf("get console: %v", err)
	}
	status := statusJSON(t, updated)
	if !strings.Contains(status, ConditionDeclarationConflict) {
		t.Errorf("status must carry the DeclarationConflict condition, got: %s", status)
	}
	if !strings.Contains(status, "team-defaults") {
		t.Errorf("conflict condition must name the other declaration, got: %s", status)
	}
}

// TestController_Rule7_OldestWinsWhenUnnamed: with no object named "console",
// the oldest declaration is active and the conflict is surfaced.
func TestController_Rule7_OldestWinsWhenUnnamed(t *testing.T) {
	ctx := context.Background()
	older := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	newer := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	client := newFakeClient(
		unstructuredDeclaration("beta", newer, gitopsSpec()),
		unstructuredDeclaration("alpha", older, gitopsSpec()),
	)
	controller, store := newTestController(client)

	if err := controller.reconcileList(ctx, listItems(t, ctx, client), reconcileNow); err != nil {
		t.Fatalf("reconcileList: %v", err)
	}

	snapshot := store.Snapshot()
	if snapshot == nil {
		t.Fatal("declaration not applied to the store")
	}
	if snapshot.SourceName != "alpha" {
		t.Errorf("active declaration=%q, want the oldest (alpha)", snapshot.SourceName)
	}
}

// TestController_FailedDeclarationKeepsLastGoodDefaults: a declaration that
// fails resolution (rule 3) leaves the previously applied defaults serving.
func TestController_FailedDeclarationKeepsLastGoodDefaults(t *testing.T) {
	ctx := context.Background()
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, store := newTestController(client)

	if err := controller.reconcileList(ctx, listItems(t, ctx, client), reconcileNow); err != nil {
		t.Fatalf("reconcileList: %v", err)
	}
	if store.Snapshot() == nil {
		t.Fatal("declaration not applied")
	}

	// Replace the object with a declaration naming an unknown dashboard id.
	badSpec := gitopsSpec()
	badSpec["dashboards"].([]interface{})[0].(map[string]interface{})["id"] = "typo-dashboard"
	existing, err := client.Resource(v1alpha1.ConsoleConfigurationGVR).Get(ctx, "console", metav1.GetOptions{})
	if err != nil {
		t.Fatalf("get console: %v", err)
	}
	existing.Object["spec"] = badSpec
	if _, err := client.Resource(v1alpha1.ConsoleConfigurationGVR).Update(ctx, existing, metav1.UpdateOptions{}); err != nil {
		t.Fatalf("update console with bad declaration: %v", err)
	}

	if err := controller.reconcileList(ctx, listItems(t, ctx, client), reconcileNow); err != nil {
		t.Fatalf("reconcileList with bad declaration: %v", err)
	}

	snapshot := store.Snapshot()
	if snapshot == nil {
		t.Fatal("last-good defaults must keep serving when a declaration fails")
	}
	if _, ok := snapshot.Dashboards["gitops"]; !ok {
		t.Error("last-good gitops default lost")
	}

	updated, err := client.Resource(v1alpha1.ConsoleConfigurationGVR).Get(ctx, "console", metav1.GetOptions{})
	if err != nil {
		t.Fatalf("get console: %v", err)
	}
	if status := statusJSON(t, updated); !strings.Contains(status, v1alpha1.ConsoleConfigurationPhaseFailed) {
		t.Errorf("phase must be Failed, got: %s", status)
	}
}

// TestController_Lifecycle: Start launches the loop, Stop terminates it, and
// Start/Stop can be issued in that order without panicking or deadlocking.
func TestController_Lifecycle(t *testing.T) {
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, _ := newTestController(client)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := controller.Start(ctx); err != nil {
		t.Fatalf("Start: %v", err)
	}
	if err := controller.Start(ctx); err == nil {
		t.Error("double Start must be an error")
	}
	controller.Stop()
	controller.Stop() // double Stop is a no-op
}

// twoDashboardSpec is gitopsSpec plus a second dashboard the controller must
// apply when it observes the change through the watch.
func twoDashboardSpec() map[string]interface{} {
	spec := gitopsSpec()
	spec["dashboards"] = append(spec["dashboards"].([]interface{}), map[string]interface{}{
		"id": "main",
		"cards": []interface{}{map[string]interface{}{
			"id":       "main-1",
			"cardType": "cluster_health",
			"position": map[string]interface{}{"w": int64(6), "h": int64(3), "x": int64(0), "y": int64(0)},
		}},
	})
	return spec
}

// waitForSnapshot polls the store until cond accepts the snapshot, or the
// timeout elapses. Returns whether cond was met.
func waitForSnapshot(store *SnapshotStore, cond func(*Snapshot) bool, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if snapshot := store.Snapshot(); snapshot != nil && cond(snapshot) {
			return true
		}
		time.Sleep(10 * time.Millisecond)
	}
	return false
}

// TestController_WatchAppliesChangesFromEvents: the started controller
// reconciles the initial list, and a later spec change observed through the
// watch re-reconciles without a restart — the loop the status audit trail
// (rule 6) and the replace semantics (rule 2) both ride on.
func TestController_WatchAppliesChangesFromEvents(t *testing.T) {
	ctx := context.Background()
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, store := newTestController(client)

	if err := controller.Start(ctx); err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer controller.Stop()

	if !waitForSnapshot(store, func(snapshot *Snapshot) bool {
		_, ok := snapshot.Dashboards["gitops"]
		return ok
	}, 5*time.Second) {
		t.Fatal("controller did not reconcile the initial list")
	}

	// Change the active declaration through the same tracker the controller
	// watches. The write can race the watch establishment, so retry it (each
	// write fires a fresh event) until the reconcile lands.
	deadline := time.Now().Add(10 * time.Second)
	for {
		existing, err := client.Resource(v1alpha1.ConsoleConfigurationGVR).Get(ctx, "console", metav1.GetOptions{})
		if err != nil {
			t.Fatalf("get console: %v", err)
		}
		existing.Object["spec"] = twoDashboardSpec()
		if _, err := client.Resource(v1alpha1.ConsoleConfigurationGVR).Update(ctx, existing, metav1.UpdateOptions{}); err != nil {
			t.Fatalf("update console: %v", err)
		}
		if waitForSnapshot(store, func(snapshot *Snapshot) bool {
			_, ok := snapshot.Dashboards["main"]
			return ok
		}, time.Second) {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("watch event did not re-reconcile the updated declaration")
		}
	}
}

// TestController_StatusEquivalent pins the loop-guard comparison.
func TestController_StatusEquivalent(t *testing.T) {
	r := NewReconciler(testRegistry())
	cfg := declaration("console", 5, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{{ID: "gitops", Cards: gitopsCards()}},
	})
	status := r.Reconcile(cfg, nil, nil, reconcileNow).Status

	encoded := map[string]interface{}{}
	data, err := json.Marshal(status)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if err := json.Unmarshal(data, &encoded); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}

	if !statusEquivalent(encoded, status) {
		t.Error("a status re-encoded through unstructured must compare equivalent (ignoring timestamps)")
	}

	// A different generation is a semantic change.
	changed := r.Reconcile(declaration("console", 6, v1alpha1.ConsoleConfigurationSpec{
		Dashboards: []v1alpha1.ConsoleDashboardDefault{{ID: "gitops", Cards: gitopsCards()}},
	}), nil, nil, reconcileNow).Status
	if statusEquivalent(encoded, changed) {
		t.Error("a generation bump must not compare equivalent")
	}
	if statusEquivalent(nil, status) {
		t.Error("nil existing status must not compare equivalent to a non-nil one")
	}
}
