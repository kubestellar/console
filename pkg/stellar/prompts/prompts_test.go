package prompts

import (
	"strings"
	"testing"
)

func TestPromptConstantsAreNonEmpty(t *testing.T) {
	prompts := map[string]string{
		"QuickAsk":           QuickAsk,
		"EventNarration":     EventNarration,
		"Digest":             Digest,
		"MissionExecution":   MissionExecution,
		"ObserverCheck":      ObserverCheck,
		"WatchFollowThrough": WatchFollowThrough,
	}

	for name, prompt := range prompts {
		if strings.TrimSpace(prompt) == "" {
			t.Fatalf("%s should not be empty", name)
		}
	}
}

func TestQuickAskIncludesWatchToken(t *testing.T) {
	if !strings.Contains(QuickAsk, "WATCH:") {
		t.Fatal("QuickAsk should contain WATCH:")
	}
}

func TestObserverCheckIncludesRequiredTokens(t *testing.T) {
	for _, token := range []string{"SURFACE:", "NOTHING", "SUGGEST:"} {
		if !strings.Contains(ObserverCheck, token) {
			t.Fatalf("ObserverCheck should contain %s", token)
		}
	}
}

// CatchUp and ProactiveNudge were the two prompt constants missing from
// TestPromptConstantsAreNonEmpty's map. Both carry structural tokens the
// runtime depends on: the observer fans a ProactiveNudge LLM response out
// as a user notification only when it is NOT the NOTHING sentinel
// (observer_nudges.go), and CatchUp is the system prompt for the
// catch-up summary (observations_catchup.go). A silent edit to either
// changes live AI behavior with no failing test.
func TestProactiveNudgeIncludesNothingSentinel(t *testing.T) {
	if !strings.Contains(ProactiveNudge, "NOTHING") {
		t.Fatal("ProactiveNudge must contain the NOTHING sentinel; observer_nudges.go suppresses the notification fan-out when the model answers with it")
	}
}

func TestProactiveNudgeBrevityRules(t *testing.T) {
	for _, token := range []string{"1-2 sentences", "actionable"} {
		if !strings.Contains(ProactiveNudge, token) {
			t.Fatalf("ProactiveNudge should contain %q", token)
		}
	}
}

func TestCatchUpPromptStructuralRules(t *testing.T) {
	for _, token := range []string{"3-4 sentences maximum", "shift handoff"} {
		if !strings.Contains(CatchUp, token) {
			t.Fatalf("CatchUp should contain %q", token)
		}
	}
}

func TestCatchUpPromptForbidsBannerOpening(t *testing.T) {
	// The localized banner title is "While you were away"
	// (web/src/locales/en/common.json, stellar.catchUp.title). The prompt
	// explicitly forbids the model from repeating it; keep that contract
	// pinned so the banner and the summary never read as one duplicated
	// sentence.
	if !strings.Contains(CatchUp, `Do not start with "While you were away"`) {
		t.Fatal(`CatchUp should keep the "While you were away" opening ban`)
	}
}
