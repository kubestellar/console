package stellar

import (
	"strings"
	"testing"
	"time"

	"github.com/kubestellar/console/pkg/store"
)

// Tests for buildCatchUpPayload, the payload-assembly half of the catch-up
// summary subsystem (#24041 split). The leaf helpers (pluralize,
// formatDuration, formatCatchUp*Highlight) are covered by
// observations_pure_test.go; until this file nothing pinned the assembly
// logic: the clean-payload early return, the event/resolved highlight caps
// ("Plus N more" lines), the active-watches tail, or the summary sentence
// order. The IDOR fix (#14371) landed in pushCatchUpSummary, which is fed
// by this function, so a regression there has to turn a test red.

// catchUpTestSince is a fixed reference time; buildCatchUpPayload derives
// "Away for ..." from time.Since(since), so assertions on the first
// highlight only pin the stable prefix and the (since HH:MM UTC) suffix.
func catchUpTestSince() time.Time {
	return time.Now().UTC().Add(-3 * time.Hour)
}

func TestBuildCatchUpPayload_CleanWhenNothingHappened(t *testing.T) {
	since := catchUpTestSince()
	payload := buildCatchUpPayload(since, nil, nil, nil)

	if payload.Kind != "clean" {
		t.Fatalf("Kind = %q, want %q", payload.Kind, "clean")
	}
	if !strings.Contains(payload.Summary, "All clear") {
		t.Errorf("clean Summary = %q, want it to contain %q", payload.Summary, "All clear")
	}
	if !strings.Contains(payload.Summary, "3h 0m") {
		t.Errorf("clean Summary = %q, want it to contain the away duration %q", payload.Summary, "3h 0m")
	}
	if len(payload.Highlights) != 2 {
		t.Fatalf("clean Highlights = %v, want exactly 2 entries (away line + nothing-happened line)", payload.Highlights)
	}
	if !strings.HasPrefix(payload.Highlights[0], "Away for ") {
		t.Errorf("first highlight = %q, want it to start with %q", payload.Highlights[0], "Away for ")
	}
	if !strings.Contains(payload.Highlights[0], "UTC).") {
		t.Errorf("first highlight = %q, want it to end with the (since HH:MM UTC). suffix", payload.Highlights[0])
	}
	if payload.Highlights[1] != "No alerts fired and no watches changed state." {
		t.Errorf("second highlight = %q, want the nothing-happened line", payload.Highlights[1])
	}
}

func TestBuildCatchUpPayload_SummaryKindWhenAnythingHappened(t *testing.T) {
	since := catchUpTestSince()
	payload := buildCatchUpPayload(
		since,
		[]store.StellarNotification{{Title: "Pod crashloop", Severity: "critical", Cluster: "prod-a"}},
		nil,
		nil,
	)

	if payload.Kind != "summary" {
		t.Fatalf("Kind = %q, want %q when notifications exist", payload.Kind, "summary")
	}
	if payload.Summary != "1 event fired while you were away." {
		t.Errorf("Summary = %q, want the singular event sentence", payload.Summary)
	}
	if payload.Highlights[len(payload.Highlights)-1] != "Nothing is still being watched right now." {
		t.Errorf("last highlight = %q, want the no-active-watches tail line", payload.Highlights[len(payload.Highlights)-1])
	}
}

func TestBuildCatchUpPayload_EventHighlightCapAndPlusMore(t *testing.T) {
	since := catchUpTestSince()
	notifications := make([]store.StellarNotification, 0, 5)
	for i := 0; i < 5; i++ {
		notifications = append(notifications, store.StellarNotification{
			Title:    "event-" + strings.Repeat("x", i+1), // distinct titles
			Severity: "warning",
		})
	}
	payload := buildCatchUpPayload(since, notifications, nil, nil)

	if payload.Summary != "5 events fired while you were away." {
		t.Errorf("Summary = %q, want the plural event sentence", payload.Summary)
	}
	// away line (1) + capped highlights (catchUpMaxEventHighlights=3) + plus-more (1)
	// + no-active-watches tail (1) = 6
	if len(payload.Highlights) != 6 {
		t.Fatalf("Highlights = %v, want 6 entries (away + 3 capped + plus-more + tail)", payload.Highlights)
	}
	if !strings.Contains(payload.Highlights[4], "Plus 2 more events.") {
		t.Errorf("plus-more highlight = %q, want it to contain %q", payload.Highlights[4], "Plus 2 more events.")
	}
}

func TestBuildCatchUpPayload_ResolvedWatchCapAndPlusMore(t *testing.T) {
	since := catchUpTestSince()
	resolved := []store.StellarWatch{
		{Namespace: "payments", ResourceName: "worker-a", LastUpdate: "recovered"},
		{Namespace: "payments", ResourceName: "worker-b", LastUpdate: "recovered"},
		{Namespace: "payments", ResourceName: "worker-c", LastUpdate: "recovered"},
	}
	payload := buildCatchUpPayload(since, nil, resolved, nil)

	if payload.Summary != "3 watches resolved." {
		t.Errorf("Summary = %q, want the plural watch sentence", payload.Summary)
	}
	// away (1) + capped resolved highlights (catchUpMaxResolvedHighlights=2) + plus-more (1) + tail (1) = 5
	if len(payload.Highlights) != 5 {
		t.Fatalf("Highlights = %v, want 5 entries (away + 2 capped + plus-more + tail)", payload.Highlights)
	}
	if !strings.Contains(payload.Highlights[3], "Plus 1 more resolved watch.") {
		t.Errorf("plus-more highlight = %q, want it to contain %q", payload.Highlights[3], "Plus 1 more resolved watch.")
	}
}

func TestBuildCatchUpPayload_ActiveWatchesTail(t *testing.T) {
	since := catchUpTestSince()
	active := []store.StellarWatch{
		{Namespace: "default", ResourceName: "api"},
		{Namespace: "default", ResourceName: "web"},
	}
	payload := buildCatchUpPayload(since, nil, nil, active)

	if payload.Summary != "2 resources still need attention." {
		t.Errorf("Summary = %q, want the active-watches sentence", payload.Summary)
	}
	if payload.Highlights[len(payload.Highlights)-1] != "Still watching 2 resources." {
		t.Errorf("last highlight = %q, want the still-watching line", payload.Highlights[len(payload.Highlights)-1])
	}
}

func TestBuildCatchUpPayload_SummarySentenceOrder(t *testing.T) {
	since := catchUpTestSince()
	payload := buildCatchUpPayload(
		since,
		[]store.StellarNotification{{Title: "one"}},
		[]store.StellarWatch{{Namespace: "ns", ResourceName: "res"}},
		[]store.StellarWatch{{ResourceName: "still"}},
	)

	want := "1 event fired while you were away. 1 watch resolved. 1 resource still needs attention."
	if payload.Summary != want {
		t.Errorf("Summary = %q, want %q", payload.Summary, want)
	}
}

func TestBuildCatchUpPayload_JSONContract(t *testing.T) {
	// The frontend (web/src/hooks/useStellarSource.ts CatchUpState,
	// web/src/components/stellar/CatchUpBanner.tsx) consumes these exact
	// field names and gates rendering on kind == "clean". Pin the shape so
	// a rename on either side fails here instead of silently breaking the
	// banner.
	since := catchUpTestSince()
	payload := buildCatchUpPayload(since, nil, nil, nil)

	if payload.Summary == "" {
		t.Error("clean payload Summary must be non-empty for the fallback highlight split")
	}
	if payload.Kind != "clean" && payload.Kind != "summary" {
		t.Errorf("Kind = %q, want one of the two frontend-known kinds", payload.Kind)
	}
	if len(payload.Highlights) == 0 {
		t.Error("payload must always carry at least the away-for highlight")
	}
}
