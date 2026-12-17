package consoleconfig

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"sort"
	"sync"
	"time"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/watch"
	"k8s.io/client-go/dynamic"

	"github.com/kubestellar/console/pkg/apis/v1alpha1"
	"github.com/kubestellar/console/pkg/safego"
)

// watchRetryBackoff is the initial delay before re-establishing a failed
// ConsoleConfiguration watch.
const watchRetryBackoff = time.Second

// watchRetryMaxBackoff caps the watch retry backoff.
const watchRetryMaxBackoff = time.Minute

// Controller watches cluster-scoped ConsoleConfiguration objects, applies the
// active declaration through the cluster-defaults store, and writes the
// status subresource (contract rules 5-7: read-only watch, status as the
// audit trail, one active declaration).
type Controller struct {
	client     dynamic.Interface
	store      *SnapshotStore
	reconciler *Reconciler

	stopCh  chan struct{}
	mu      sync.Mutex
	started bool
}

// NewController creates a ConsoleConfiguration controller. The client needs
// only the read verbs plus status update on consoleconfigurations (the RBAC
// rule the Helm chart grants); the reconciler observes declarations, it never
// authors them.
func NewController(client dynamic.Interface, store *SnapshotStore, registry *Registry) *Controller {
	return &Controller{
		client:     client,
		store:      store,
		reconciler: NewReconciler(registry),
		stopCh:     make(chan struct{}),
	}
}

// Start launches the watch loop in the background. Safe to call once; a
// second call is an error (same contract as k8s.ConsoleWatcher).
func (c *Controller) Start(ctx context.Context) error {
	c.mu.Lock()
	if c.started {
		c.mu.Unlock()
		return fmt.Errorf("consoleconfig controller already started")
	}
	c.stopCh = make(chan struct{})
	c.started = true
	stopCh := c.stopCh
	c.mu.Unlock()

	safego.GoWith("consoleconfig-controller", func() { c.run(ctx, stopCh) })
	return nil
}

// Stop terminates the watch loop.
func (c *Controller) Stop() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.started {
		return
	}
	close(c.stopCh)
	c.started = false
}

// run is the retry wrapper around the list+watch cycle. The stopCh is passed
// explicitly (same race-avoidance pattern as k8s.ConsoleWatcher.watchResource).
func (c *Controller) run(ctx context.Context, stopCh <-chan struct{}) {
	backoff := watchRetryBackoff
	for {
		select {
		case <-stopCh:
			return
		case <-ctx.Done():
			return
		default:
		}

		if err := c.listAndWatch(ctx, stopCh); err != nil {
			slog.Warn("[ConsoleConfig] watch error, retrying", "error", err, "retryIn", backoff)
			timer := time.NewTimer(backoff)
			select {
			case <-stopCh:
				timer.Stop()
				return
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
			backoff *= 2
			if backoff > watchRetryMaxBackoff {
				backoff = watchRetryMaxBackoff
			}
			continue
		}
		backoff = watchRetryBackoff
	}
}

// listAndWatch lists ConsoleConfigurations (reconciling whatever it finds),
// then watches from the listed ResourceVersion. List-first gives
// deterministic semantics (same rationale as k8s.ConsoleWatcher.doWatch,
// #6686): every event delivered is strictly newer than the reconciled state.
// A 410 Gone on the watch means the RV was compacted away; returning it makes
// the retry loop re-list (#6687 pattern).
func (c *Controller) listAndWatch(ctx context.Context, stopCh <-chan struct{}) error {
	list, err := c.client.Resource(v1alpha1.ConsoleConfigurationGVR).List(ctx, metav1.ListOptions{})
	if err != nil {
		return fmt.Errorf("list consoleconfigurations: %w", err)
	}
	if err := c.reconcileList(ctx, list.Items, time.Now()); err != nil {
		return err
	}

	watcher, err := c.client.Resource(v1alpha1.ConsoleConfigurationGVR).Watch(ctx, metav1.ListOptions{
		ResourceVersion: list.GetResourceVersion(),
	})
	if err != nil {
		return fmt.Errorf("watch consoleconfigurations: %w", err)
	}
	defer watcher.Stop()

	for {
		select {
		case <-stopCh:
			return nil
		case <-ctx.Done():
			return nil
		case event, ok := <-watcher.ResultChan():
			if !ok {
				return fmt.Errorf("consoleconfiguration watch channel closed")
			}
			if event.Type == watch.Error {
				if status, ok := event.Object.(*metav1.Status); ok && status.Code == 410 {
					return fmt.Errorf("watch expired (410 Gone) — must re-list")
				}
				return fmt.Errorf("watch error event: %v", event.Object)
			}
			// Every event triggers a fresh list+reconcile: the active
			// declaration is a function of the whole object set (rule 7
			// arbitration), so handling an event in isolation could apply a
			// declaration that is no longer the active one.
			items, err := c.list(ctx)
			if err != nil {
				return err
			}
			if err := c.reconcileList(ctx, items, time.Now()); err != nil {
				return err
			}
		}
	}
}

// list lists all ConsoleConfigurations (cluster-scoped).
func (c *Controller) list(ctx context.Context) ([]unstructured.Unstructured, error) {
	list, err := c.client.Resource(v1alpha1.ConsoleConfigurationGVR).List(ctx, metav1.ListOptions{})
	if err != nil {
		return nil, fmt.Errorf("list consoleconfigurations: %w", err)
	}
	return list.Items, nil
}

// reconcileList applies rule 7 (one active declaration) and reconciles the
// active object. An empty set clears the snapshot: with no declaration the
// console serves its compiled-in defaults.
func (c *Controller) reconcileList(ctx context.Context, items []unstructured.Unstructured, now time.Time) error {
	if len(items) == 0 {
		c.store.Clear()
		return nil
	}

	active, conflictNames := selectActiveDeclaration(items)
	cfg, err := v1alpha1.ConsoleConfigurationFromUnstructured(active)
	if err != nil {
		return fmt.Errorf("decode ConsoleConfiguration %q: %w", active.GetName(), err)
	}

	result := c.reconciler.Reconcile(cfg, RawSpecSettings(active), c.store.Snapshot(), now)
	if result.Snapshot != nil {
		c.store.Set(result.Snapshot)
	}
	// A Failed declaration leaves the previous snapshot standing: a bad edit
	// must not break the defaults fresh browsers see (noted in the PR body;
	// the Failed phase and its condition are the visible signal).

	if len(conflictNames) > 0 {
		addConflictCondition(result.Status, conflictNames, cfg.Generation, now)
	}

	return c.writeStatus(ctx, active, result.Status)
}

// selectActiveDeclaration implements rule 7: prefer the object named
// "console"; otherwise take the oldest by creationTimestamp (ties broken by
// name for determinism). When several objects exist it also returns their
// names so the reconciler can surface the conflict instead of merging.
func selectActiveDeclaration(items []unstructured.Unstructured) (*unstructured.Unstructured, []string) {
	names := make([]string, 0, len(items))
	for i := range items {
		names = append(names, items[i].GetName())
	}

	for i := range items {
		if items[i].GetName() == activeDeclarationName {
			return &items[i], conflictNamesExcluding(names, activeDeclarationName)
		}
	}

	sort.Slice(items, func(i, j int) bool {
		a, b := items[i].GetCreationTimestamp(), items[j].GetCreationTimestamp()
		if a.Equal(&b) {
			return items[i].GetName() < items[j].GetName()
		}
		return a.Before(&b)
	})
	active := &items[0]
	return active, conflictNamesExcluding(names, active.GetName())
}

// conflictNamesExcluding returns the sorted declaration names other than the
// active one, or nil when there is no conflict.
func conflictNamesExcluding(names []string, active string) []string {
	var others []string
	for _, name := range names {
		if name != active {
			others = append(others, name)
		}
	}
	sort.Strings(others)
	return others
}

// addConflictCondition records the rule-7 conflict on the active object's
// status: multiple declarations are a declaration error, surfaced, not
// merged.
func addConflictCondition(status *v1alpha1.ConsoleConfigurationStatus, conflictNames []string, generation int64, now time.Time) {
	status.Conditions = append(status.Conditions, metav1.Condition{
		Type:               ConditionDeclarationConflict,
		Status:             metav1.ConditionTrue,
		Reason:             ReasonMultipleDeclarations,
		Message:            fmt.Sprintf("multiple ConsoleConfiguration objects exist (%s); %q is active and the others are ignored — delete the extras", joinNames(conflictNames), activeDeclarationName),
		LastTransitionTime: metav1.NewTime(now),
		ObservedGeneration: generation,
	})
}

// writeStatus persists the reconciled status through the status subresource.
// It is skipped when nothing changed, so the controller's own status writes
// do not feed back into an infinite reconcile loop (each UpdateStatus bumps
// the resourceVersion and re-fires the watch).
//
// The update is built from the full observed object (spec preserved, status
// replaced), not a bare metadata+status skeleton: a real API server applies
// a status-subresource write to the stored object, and building on the full
// object matches that contract wherever the client backend stores the write
// as a whole-object replace (the fake dynamic client's tracker does).
func (c *Controller) writeStatus(ctx context.Context, active *unstructured.Unstructured, status *v1alpha1.ConsoleConfigurationStatus) error {
	if statusEquivalent(active.Object["status"], status) {
		return nil
	}

	data, err := json.Marshal(status)
	if err != nil {
		return fmt.Errorf("marshal status: %w", err)
	}
	statusMap := map[string]interface{}{}
	if err := json.Unmarshal(data, &statusMap); err != nil {
		return fmt.Errorf("unmarshal status map: %w", err)
	}

	update := active.DeepCopy()
	update.Object["status"] = statusMap
	_, err = c.client.Resource(v1alpha1.ConsoleConfigurationGVR).UpdateStatus(ctx, update, metav1.UpdateOptions{})
	if apierrors.IsConflict(err) {
		// Lost a race with another writer; the next watch event re-reconciles.
		slog.Debug("[ConsoleConfig] status update conflict, will retry on next event", "name", active.GetName())
		return nil
	}
	if err != nil {
		return fmt.Errorf("update status for %q: %w", active.GetName(), err)
	}
	slog.Info("[ConsoleConfig] declaration reconciled",
		"name", active.GetName(),
		"phase", status.Phase,
		"generation", status.ObservedGeneration)
	return nil
}

// statusEquivalent compares the status already on the object with the
// newly reconciled one, ignoring fields that change on every reconcile
// (lastApplied, lastTransitionTime): only a semantic change triggers a
// status write.
func statusEquivalent(existing interface{}, next *v1alpha1.ConsoleConfigurationStatus) bool {
	if existing == nil {
		return next == nil
	}
	existingMap, ok := existing.(map[string]interface{})
	if !ok || next == nil {
		return false
	}

	var current v1alpha1.ConsoleConfigurationStatus
	data, err := json.Marshal(existingMap)
	if err != nil {
		return false
	}
	if err := json.Unmarshal(data, &current); err != nil {
		return false
	}

	if current.Phase != next.Phase ||
		current.ObservedGeneration != next.ObservedGeneration ||
		current.AppliedDashboardCount != next.AppliedDashboardCount ||
		current.AppliedPresetCount != next.AppliedPresetCount ||
		len(current.RejectedFields) != len(next.RejectedFields) ||
		len(current.Conditions) != len(next.Conditions) {
		return false
	}
	for i := range current.RejectedFields {
		if current.RejectedFields[i] != next.RejectedFields[i] {
			return false
		}
	}
	for i := range current.Conditions {
		a, b := current.Conditions[i], next.Conditions[i]
		if a.Type != b.Type || a.Status != b.Status || a.Reason != b.Reason || a.Message != b.Message {
			return false
		}
	}
	return true
}

// joinNames renders declaration names for the conflict message.
func joinNames(names []string) string {
	message := ""
	for i, name := range names {
		if i > 0 {
			message += ", "
		}
		message += name
	}
	return message
}
