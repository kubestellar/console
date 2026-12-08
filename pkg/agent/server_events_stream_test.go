package agent

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/watch"
)

// TestSummarizeEvent_TypedNil ensures summarizeEvent does not panic when the
// watch event carries a typed-nil *corev1.Event. A type assertion succeeds for
// typed nils (ok == true), so the nil guard must be explicit.
func TestSummarizeEvent_TypedNil(t *testing.T) {
	t.Parallel()
	var ev *corev1.Event // typed nil
	evt := watch.Event{
		Type:   watch.Modified,
		Object: ev,
	}
	// Must not panic.
	got := summarizeEvent(evt, "test-cluster")
	if got.Cluster != "test-cluster" {
		t.Errorf("expected cluster %q, got %q", "test-cluster", got.Cluster)
	}
}

// TestSummarizeEvent_WrongType ensures summarizeEvent returns a zero-valued
// summary when the watch event carries a non-Event object.
func TestSummarizeEvent_WrongType(t *testing.T) {
	t.Parallel()
	evt := watch.Event{
		Type:   watch.Added,
		Object: &corev1.Pod{},
	}
	got := summarizeEvent(evt, "test-cluster")
	if got.Cluster != "test-cluster" {
		t.Errorf("expected cluster %q, got %q", "test-cluster", got.Cluster)
	}
	if got.Type != "" || got.Reason != "" || got.Message != "" {
		t.Errorf("expected empty summary fields for wrong type, got %+v", got)
	}
}

// TestSummarizeEvent_ValidEvent ensures summarizeEvent populates all fields
// from a well-formed *corev1.Event.
func TestSummarizeEvent_ValidEvent(t *testing.T) {
	t.Parallel()
	ev := &corev1.Event{
		Type:    "Warning",
		Reason:  "BackOff",
		Message: "Back-off restarting failed container",
	}
	ev.Namespace = "default"
	ev.InvolvedObject.Kind = "Pod"
	ev.InvolvedObject.Name = "my-pod"
	evt := watch.Event{
		Type:   watch.Added,
		Object: ev,
	}
	got := summarizeEvent(evt, "prod")
	if got.Type != "Warning" {
		t.Errorf("Type: want %q got %q", "Warning", got.Type)
	}
	if got.Reason != "BackOff" {
		t.Errorf("Reason: want %q got %q", "BackOff", got.Reason)
	}
	if got.Object != "Pod/my-pod" {
		t.Errorf("Object: want %q got %q", "Pod/my-pod", got.Object)
	}
	if got.Namespace != "default" {
		t.Errorf("Namespace: want %q got %q", "default", got.Namespace)
	}
	if got.Cluster != "prod" {
		t.Errorf("Cluster: want %q got %q", "prod", got.Cluster)
	}
	if got.Message != "Back-off restarting failed container" {
		t.Errorf("Message: want %q got %q", "Back-off restarting failed container", got.Message)
	}
}

// TestForwardEventToStellar_BackendAcceptsEvent verifies that a 202 response
// from the Stellar backend is handled without error.
func TestForwardEventToStellar_BackendAcceptsEvent(t *testing.T) {
	var received map[string]interface{}
	var gotPath string
	var gotAuth string
	var gotCSRF string
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotAuth = r.Header.Get("Authorization")
		gotCSRF = r.Header.Get("X-Requested-With")
		if err := json.NewDecoder(r.Body).Decode(&received); err != nil {
			t.Errorf("backend: decode body: %v", err)
		}
		w.WriteHeader(http.StatusAccepted)
	}))
	defer backend.Close()

	t.Setenv("BACKEND_URL", backend.URL)

	s := &Server{
		stellarClient:     backend.Client(),
		stellarForwardSem: make(chan struct{}, maxConcurrentForwards),
		agentToken:        "shared-agent-secret",
	}

	event := sseEventSummary{
		Cluster:   "prod",
		Namespace: "default",
		Object:    "Pod/my-pod",
		Reason:    "BackOff",
		Message:   "container crashed",
		Type:      "Warning",
	}
	s.forwardEventToStellar(event)

	// The forward must hit the route the backend actually registers
	// (POST /api/stellar/events, #25490) - not the historical
	// "/api/stellar/events/ingest" path that 404'd for months while these
	// tests accepted any path.
	if gotPath != stellarEventsIngestPath {
		t.Errorf("request path: want %q got %q", stellarEventsIngestPath, gotPath)
	}
	// The ingest route sits behind JWT auth; the shared agent token is the
	// credential it accepts. Without the header a path fix alone would
	// trade the 404 loop for a 401 loop (#25490).
	if gotAuth != "Bearer shared-agent-secret" {
		t.Errorf("authorization: want %q got %q", "Bearer shared-agent-secret", gotAuth)
	}
	// The backend's /api group runs its CSRF guard BEFORE JWT auth
	// (routes_auth.go: app.Group("/api", ..., csrfGuard, jwtAuth)), so a
	// POST without the X-Requested-With header is rejected 403 before the
	// agent token is ever compared. The forward must carry the same header
	// the browser API client sends, or the repaired path would trade the
	// historical 404 loop for a silent 403 loop (#25524).
	if gotCSRF != "XMLHttpRequest" {
		t.Errorf("X-Requested-With: want %q got %q", "XMLHttpRequest", gotCSRF)
	}
	if received["cluster"] != "prod" {
		t.Errorf("cluster: want %q got %v", "prod", received["cluster"])
	}
	if received["namespace"] != "default" {
		t.Errorf("namespace: want %q got %v", "default", received["namespace"])
	}
	if received["kind"] != "Pod" {
		t.Errorf("kind: want %q got %v", "Pod", received["kind"])
	}
	if received["name"] != "my-pod" {
		t.Errorf("name: want %q got %v", "my-pod", received["name"])
	}
}

// TestForwardEventToStellar_NoTokenOmitsHeader verifies the forward omits the
// Authorization header when no agent token is configured rather than sending
// an empty bearer value.
func TestForwardEventToStellar_NoTokenOmitsHeader(t *testing.T) {
	var gotAuth string
	var gotAuthPresent bool
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		_, gotAuthPresent = r.Header["Authorization"]
		w.WriteHeader(http.StatusAccepted)
	}))
	defer backend.Close()

	t.Setenv("BACKEND_URL", backend.URL)

	s := &Server{
		stellarClient:     backend.Client(),
		stellarForwardSem: make(chan struct{}, maxConcurrentForwards),
	}

	s.forwardEventToStellar(sseEventSummary{Cluster: "c1", Namespace: "ns", Object: "Pod/p", Reason: "r", Type: "Warning"})

	if gotAuthPresent && gotAuth != "" {
		t.Errorf("authorization header: want absent/empty when no agent token, got %q", gotAuth)
	}
}

// TestForwardEventToStellar_BackendRejectsEvent verifies that a non-202
// response from the Stellar backend is handled gracefully (no panic).
func TestForwardEventToStellar_BackendRejectsEvent(t *testing.T) {
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer backend.Close()

	t.Setenv("BACKEND_URL", backend.URL)

	s := &Server{
		stellarClient:     backend.Client(),
		stellarForwardSem: make(chan struct{}, maxConcurrentForwards),
	}

	// Must not panic on a non-202 response.
	s.forwardEventToStellar(sseEventSummary{Cluster: "c1", Namespace: "ns", Object: "Pod/p", Reason: "r", Type: "Warning"})
}

// TestForwardEventToStellar_SemaphoreTimeout verifies that forwardEventToStellar
// drops an event (rather than blocking) when all semaphore slots are occupied.
func TestForwardEventToStellar_SemaphoreTimeout(t *testing.T) {
	// Use a semaphore of size 1 and pre-occupy it so the next call times out.
	sem := make(chan struct{}, 1)
	sem <- struct{}{} // occupy the single slot

	// Backend should never be called — the event is dropped before the request.
	called := false
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		w.WriteHeader(http.StatusAccepted)
	}))
	defer backend.Close()

	t.Setenv("BACKEND_URL", backend.URL)

	s := &Server{
		stellarClient:     backend.Client(),
		stellarForwardSem: sem,
	}

	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		s.forwardEventToStellar(sseEventSummary{Cluster: "c1", Namespace: "ns", Object: "Pod/p", Reason: "r", Type: "Warning"})
	}()

	// Must complete within semaphoreAcquireTimeout + a small buffer.
	done := make(chan struct{})
	go func() {
		wg.Wait()
		close(done)
	}()
	select {
	case <-done:
		// Good — the call returned promptly after dropping the event.
	case <-time.After(semaphoreAcquireTimeout + 2*time.Second):
		t.Fatal("forwardEventToStellar blocked longer than expected (semaphore timeout not working)")
	}

	if called {
		t.Error("backend was called despite semaphore being full — event should have been dropped")
	}
}

// TestPtrInt64 verifies the trivial int64 pointer helper: the returned
// pointer is non-nil, dereferences to the input, and successive calls return
// distinct pointers (no shared static storage).
func TestPtrInt64(t *testing.T) {
	t.Parallel()

	cases := []int64{0, 1, -1, 1 << 32, -(1 << 32)}
	for _, v := range cases {
		got := ptrInt64(v)
		if got == nil {
			t.Fatalf("ptrInt64(%d) returned nil", v)
		}
		if *got != v {
			t.Errorf("ptrInt64(%d) dereferenced to %d", v, *got)
		}
	}

	// Distinct pointers on repeat calls with the same value.
	a := ptrInt64(7)
	b := ptrInt64(7)
	if a == b {
		t.Errorf("ptrInt64 returned the same pointer for successive calls")
	}
}

// TestSseWriteError verifies the SSE error frame format matches the
// SSE specification: event: <type>\ndata: <payload>\n\n
func TestSseWriteError(t *testing.T) {
	t.Parallel()

	rec := httptest.NewRecorder()
	sseWriteError(rec, rec, "boom")

	body := rec.Body.String()

	if !strings.HasPrefix(body, "event: error\n") {
		t.Errorf("expected event line prefix, got %q", body)
	}
	if !strings.HasSuffix(body, "\n\n") {
		t.Errorf("expected trailing blank line, got %q", body)
	}

	const dataPrefix = "data: "
	idx := strings.Index(body, dataPrefix)
	if idx < 0 {
		t.Fatalf("no data line in %q", body)
	}
	dataLine := strings.TrimRight(body[idx+len(dataPrefix):], "\n")

	var payload map[string]string
	if err := json.Unmarshal([]byte(dataLine), &payload); err != nil {
		t.Fatalf("data line is not valid JSON: %v (%q)", err, dataLine)
	}
	if payload["error"] != "boom" {
		t.Errorf("expected error=%q, got %q", "boom", payload["error"])
	}
}

// TestSseWriteError_JSONEscapesSpecials verifies that special characters in
// the error message are properly JSON-escaped so the resulting SSE frame
// cannot inject additional SSE events.
func TestSseWriteError_JSONEscapesSpecials(t *testing.T) {
	t.Parallel()

	rec := httptest.NewRecorder()
	sseWriteError(rec, rec, "line1\nline2 \"quoted\"")

	body := rec.Body.String()

	const dataPrefix = "data: "
	idx := strings.Index(body, dataPrefix)
	if idx < 0 {
		t.Fatalf("no data line in %q", body)
	}
	dataLine := strings.TrimRight(body[idx+len(dataPrefix):], "\n")

	var payload map[string]string
	if err := json.Unmarshal([]byte(dataLine), &payload); err != nil {
		t.Fatalf("data line is not valid JSON: %v (%q)", err, dataLine)
	}
	if payload["error"] != "line1\nline2 \"quoted\"" {
		t.Errorf("round-trip mismatch: got %q", payload["error"])
	}

	if strings.Count(body, "\n\n") != 1 {
		t.Errorf("expected exactly one SSE frame terminator, got body %q", body)
	}
}
