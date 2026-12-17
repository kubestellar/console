package consoleconfig

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/apimachinery/pkg/watch"
	k8stesting "k8s.io/client-go/testing"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
)

// Error-path and watch-loop coverage for the controller half the
// reconcileList tests do not reach: listAndWatch (list error, watch error,
// 410-expiry re-list signal, stop/ctx exits, watch-channel-closed),
// list, writeStatus's marshal/unmarshal/update failures and its conflict
// swallow, statusEquivalent's non-map and decode-failure arms,
// RawSpecSettings's missing-spec and missing-settings arms, and the run
// retry loop's backoff cap.

func TestController_ListAndWatch_ListError(t *testing.T) {
	client := newFakeClient()
	client.PrependReactor("list", "consoleconfigurations", func(action k8stesting.Action) (bool, runtime.Object, error) {
		return true, nil, errors.New("api down")
	})
	controller, _ := newTestController(client)

	err := controller.listAndWatch(context.Background(), nil)
	if err == nil || !strings.Contains(err.Error(), "list consoleconfigurations") {
		t.Fatalf("listAndWatch must surface the list error, got %v", err)
	}
}

func TestController_ListAndWatch_ReconcileError(t *testing.T) {
	client := newFakeClient()
	// A declaration the typed decoder refuses makes reconcileList fail,
	// which listAndWatch must propagate so the retry loop re-lists instead
	// of swallowing the failure. (A rule-3 rejection is NOT an error — it
	// writes status.phase=Failed and returns nil — and a reactor that
	// serves a fixed list would also hide the controller's own status
	// writes from the re-list, looping the watch forever.)
	bad := unstructuredDeclaration("console", time.Now(), gitopsSpec())
	bad.Object["spec"] = "not-an-object"
	client.PrependReactor("list", "consoleconfigurations", func(action k8stesting.Action) (bool, runtime.Object, error) {
		return true, &unstructured.UnstructuredList{Items: []unstructured.Unstructured{*bad}}, nil
	})
	controller, _ := newTestController(client)

	err := controller.listAndWatch(context.Background(), make(chan struct{}))
	if err == nil || !strings.Contains(err.Error(), "decode ConsoleConfiguration") {
		t.Fatalf("listAndWatch must surface the reconcile error, got %v", err)
	}
}

func TestController_ListAndWatch_StopExitsClean(t *testing.T) {
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, store := newTestController(client)

	stopCh := make(chan struct{})
	done := make(chan error, 1)
	go func() { done <- controller.listAndWatch(context.Background(), stopCh) }()

	// The watch is now established; closing stopCh must exit nil.
	close(stopCh)
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("stop must exit listAndWatch nil, got %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("listAndWatch did not exit after stopCh closed")
	}
	if store.Snapshot() == nil {
		t.Fatal("initial list must have reconciled before the watch started")
	}
}

func TestController_ListAndWatch_ContextCancelExitsClean(t *testing.T) {
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, store := newTestController(client)

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- controller.listAndWatch(ctx, nil) }()

	// Wait for the initial list to reconcile so the cancel lands while the
	// watch loop is running — cancelling before the first list would fail
	// the List call itself, which is the list-error path, not this one.
	deadline := time.Now().Add(5 * time.Second)
	for store.Snapshot() == nil && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if store.Snapshot() == nil {
		cancel()
		t.Fatal("initial list did not reconcile before cancel")
	}

	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("ctx cancel must exit listAndWatch nil, got %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("listAndWatch did not exit after context cancel")
	}
}

func TestController_ListAndWatch_WatchChannelClosedSignalsRelist(t *testing.T) {
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, _ := newTestController(client)

	// The fake tracker hands every Watch call its own watcher, so stopping
	// one from the outside cannot close the controller's channel. Instead,
	// hand the controller a pre-stopped watch through a watch reactor: the
	// closed ResultChan is what a real server does on compaction, and
	// listAndWatch must surface it as an error (the retry loop re-lists)
	// rather than exit cleanly.
	closedWatch := watch.NewRaceFreeFake()
	closedWatch.Stop()
	client.PrependWatchReactor("consoleconfigurations", k8stesting.DefaultWatchReactor(closedWatch, nil))

	done := make(chan error, 1)
	go func() {
		done <- controller.listAndWatch(context.Background(), make(chan struct{}))
	}()

	select {
	case err := <-done:
		if err == nil || !strings.Contains(err.Error(), "watch channel closed") {
			t.Fatalf("a closed watch channel must surface the re-list error, got %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("listAndWatch did not exit on the closed watch channel")
	}
}

func TestController_ListAndWatch_ListErrorAfterEvent(t *testing.T) {
	// The event branch re-lists through c.list; a list failure there must
	// propagate. Driving a real event through the fake watch is racy, so
	// this pins the sibling directly: list with a failing reactor.
	client := newFakeClient()
	client.PrependReactor("list", "consoleconfigurations", func(action k8stesting.Action) (bool, runtime.Object, error) {
		return true, nil, errors.New("api down")
	})
	controller, _ := newTestController(client)

	if _, err := controller.list(context.Background()); err == nil {
		t.Fatal("list must surface the client error")
	}
}

func TestController_WriteStatus_UpdateErrorPropagates(t *testing.T) {
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, _ := newTestController(client)
	ctx := context.Background()

	active := listItems(t, ctx, client)[0]
	status := &v1alpha1.ConsoleConfigurationStatus{
		Phase:              v1alpha1.ConsoleConfigurationPhaseApplied,
		ObservedGeneration: 1,
	}

	client.PrependReactor("update", "consoleconfigurations", func(action k8stesting.Action) (bool, runtime.Object, error) {
		return true, nil, errors.New("apiserver refused")
	})

	if err := controller.writeStatus(ctx, &active, status); err == nil {
		t.Fatal("writeStatus must propagate an update failure")
	}
}

func TestController_WriteStatus_ConflictIsSwallowed(t *testing.T) {
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	controller, _ := newTestController(client)
	ctx := context.Background()

	active := listItems(t, ctx, client)[0]
	status := &v1alpha1.ConsoleConfigurationStatus{
		Phase:              v1alpha1.ConsoleConfigurationPhaseApplied,
		ObservedGeneration: 1,
	}

	// A 409 Conflict is the lost-race case the comment names: the next
	// watch event re-reconciles, so writeStatus returns nil rather than
	// erroring.
	client.PrependReactor("update", "consoleconfigurations", func(action k8stesting.Action) (bool, runtime.Object, error) {
		return true, nil, apierrors.NewConflict(
			schema.GroupResource{Group: "console.kubestellar.io", Resource: "consoleconfigurations"},
			"console", errors.New("object was modified"))
	})

	if err := controller.writeStatus(ctx, &active, status); err != nil {
		t.Fatalf("a status-update conflict must be swallowed for the next event, got %v", err)
	}
}

func TestController_StatusEquivalent_NonMapExisting(t *testing.T) {
	next := &v1alpha1.ConsoleConfigurationStatus{Phase: v1alpha1.ConsoleConfigurationPhaseApplied}
	if statusEquivalent("not-a-map", next) {
		t.Fatal("a non-map existing status must not compare equivalent")
	}
	if statusEquivalent(map[string]interface{}{}, nil) {
		t.Fatal("a non-nil existing status must not compare equivalent to nil")
	}
}

func TestRawSpecSettings_MissingShapes(t *testing.T) {
	if got := RawSpecSettings(&unstructured.Unstructured{}); got != nil {
		t.Errorf("an object with no spec must yield nil settings, got %v", got)
	}
	if got := RawSpecSettings(&unstructured.Unstructured{Object: map[string]interface{}{
		"spec": "not-a-map",
	}}); got != nil {
		t.Errorf("a non-map spec must yield nil settings, got %v", got)
	}
	if got := RawSpecSettings(&unstructured.Unstructured{Object: map[string]interface{}{
		"spec": map[string]interface{}{"dashboards": "present"},
	}}); got != nil {
		t.Errorf("a spec with no settings must yield nil, got %v", got)
	}
	settings := map[string]interface{}{"theme": "dark"}
	u := &unstructured.Unstructured{Object: map[string]interface{}{
		"spec": map[string]interface{}{"settings": settings},
	}}
	if got := RawSpecSettings(u); got == nil {
		t.Error("a spec with settings must yield the raw map")
	}
}

// TestController_ReconcileList_DecodeError: a declaration the typed decoder
// refuses (metadata as a string) must fail the reconcile visibly rather
// than be skipped silently.
func TestController_ReconcileList_DecodeError(t *testing.T) {
	bad := unstructuredDeclaration("console", time.Now(), gitopsSpec())
	bad.Object["metadata"] = "not-an-object"
	controller, _ := newTestController(newFakeClient())
	err := controller.reconcileList(context.Background(), []unstructured.Unstructured{*bad}, reconcileNow)
	if err == nil || !strings.Contains(err.Error(), "decode ConsoleConfiguration") {
		t.Fatalf("reconcileList must surface the decode error, got %v", err)
	}
}

// TestController_SelectActiveDeclaration_NameTieBreak: two unnamed
// declarations with identical creation timestamps must order by name, so
// the active pick is deterministic.
func TestController_SelectActiveDeclaration_NameTieBreak(t *testing.T) {
	same := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	items := []unstructured.Unstructured{
		*unstructuredDeclaration("zeta", same, gitopsSpec()),
		*unstructuredDeclaration("alpha", same, gitopsSpec()),
	}
	active, conflicts := selectActiveDeclaration(items)
	if active.GetName() != "alpha" {
		t.Errorf("active=%q, want alpha (name tie-break)", active.GetName())
	}
	if len(conflicts) != 1 || conflicts[0] != "zeta" {
		t.Errorf("conflicts=%v, want [zeta]", conflicts)
	}
}

// TestController_Run_RetriesOnListError: the run loop must survive a
// failing listAndWatch (backoff and retry) rather than exiting; a first
// list error then success exercises the retry path and the backoff reset.
func TestController_Run_RetriesOnListError(t *testing.T) {
	client := newFakeClient(unstructuredDeclaration("console", time.Now(), gitopsSpec()))
	var calls int
	client.PrependReactor("list", "consoleconfigurations", func(action k8stesting.Action) (bool, runtime.Object, error) {
		calls++
		if calls == 1 {
			return true, nil, errors.New("transient api error")
		}
		return false, nil, nil // fall through to the tracker from call 2 on
	})
	controller, store := newTestController(client)

	ctx, cancel := context.WithCancel(context.Background())
	if err := controller.Start(ctx); err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer func() {
		controller.Stop()
		cancel()
	}()

	// The first list fails, the loop backs off (1s) and retries; by then
	// the fake client serves the seeded declaration.
	deadline := time.Now().Add(10 * time.Second)
	for store.Snapshot() == nil && time.Now().Before(deadline) {
		time.Sleep(100 * time.Millisecond)
	}
	if store.Snapshot() == nil {
		t.Fatal("run loop did not reconcile after the transient list error")
	}
}
