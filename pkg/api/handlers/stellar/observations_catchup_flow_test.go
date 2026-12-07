package stellar

// Tests for pushCatchUpSummary, the flow half of the catch-up summary
// subsystem (#25394 step 3). The payload-assembly half is covered by
// observations_catchup_payload_test.go; until this file nothing pinned
// the flow itself: the user-scoped store reads, the early-return paths
// that each write a `catchup` SSE event and call SetUserLastDigest,
// and the LLM-enrichment path that replaces the payload summary with
// the provider's answer. The IDOR fix (#14371) landed inside this
// function (unfiltered GetNotificationsSince -> user-filtered
// GetUserNotificationsSince), so a regression back to a cross-user
// read has to turn a test red.
//
// The production 2s stream-establish sleep is shortened through the
// catchUpStreamDelay var seam so these tests run in milliseconds.

import (
	"bufio"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kubestellar/console/pkg/store"
)

// catchUpFlowTestHarness wires a real SQLite store and a handler whose
// provider registry points at a fake Ollama server, so the full
// pushCatchUpSummary flow (store reads, provider resolution, SSE write,
// SetUserLastDigest) runs against real implementations.
type catchUpFlowTestHarness struct {
	handler *Handler
	store   *store.SQLiteStore
	userID  string
}

func newCatchUpFlowHarness(t *testing.T, chatResponse string, chatStatus int) *catchUpFlowTestHarness {
	t.Helper()

	dbPath := t.TempDir() + "/catchup-flow.db"
	sqlStore, err := store.NewSQLiteStore(dbPath)
	require.NoError(t, err)
	t.Cleanup(func() { _ = sqlStore.Close() })

	// Pin provider resolution to the fake Ollama server. The registry
	// (built inside NewHandler below) reads these at construction:
	// clearing the cloud keys stops a CI/test environment that has one
	// set from winning the cloud-cred priority over the pinned default.
	for _, key := range []string{
		"OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GROQ_API_KEY",
		"OPENROUTER_API_KEY", "TOGETHER_API_KEY",
	} {
		t.Setenv(key, "")
	}
	t.Setenv("STELLAR_DEFAULT_PROVIDER", "ollama")
	t.Setenv("STELLAR_DEFAULT_MODEL", "llama3")
	t.Setenv("OLLAMA_BASE_URL", ollamaTestServer(t, chatResponse, chatStatus).URL)

	h := NewHandler(sqlStore, nil)
	return &catchUpFlowTestHarness{handler: h, store: sqlStore, userID: uuid.NewString()}
}

// ollamaTestServer serves the two endpoints resolveProviderAndModel's
// ollama path touches: /api/tags (model discovery) and /api/chat
// (generation).
func ollamaTestServer(t *testing.T, chatResponse string, chatStatus int) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/tags":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"models":[{"name":"llama3:latest"}]}`))
		case "/api/chat":
			w.Header().Set("Content-Type", "application/json")
			if chatStatus != http.StatusOK {
				w.WriteHeader(chatStatus)
				_, _ = w.Write([]byte(`{"error":"boom"}`))
				return
			}
			_, _ = w.Write([]byte(`{"message":{"content":` + jsonString(chatResponse) + `},"prompt_eval_count":5,"eval_count":10,"model":"llama3:latest"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func jsonString(s string) string {
	return `"` + strings.ReplaceAll(s, `"`, `\"`) + `"`
}

// runPushCatchUpSummary runs the flow with the production 2s sleep
// shortened, capturing the SSE bytes it writes.
func runPushCatchUpSummary(t *testing.T, h *catchUpFlowTestHarness, since time.Time) string {
	t.Helper()
	originalDelay := catchUpStreamDelay
	catchUpStreamDelay = time.Millisecond
	t.Cleanup(func() { catchUpStreamDelay = originalDelay })

	var sb strings.Builder
	w := bufio.NewWriter(&sb)
	h.handler.pushCatchUpSummary(context.Background(), w, h.userID, since)
	require.NoError(t, w.Flush())
	return sb.String()
}

// lastDigestAt returns the user's recorded last digest marker, or ""
// when SetUserLastDigest has never run for them. SetUserLastDigest
// upserts last_seen_at and last_digest_at together, so a non-nil
// last-seen after the flow proves the digest write happened for
// exactly this user.
func (h *catchUpFlowTestHarness) lastDigestAt(t *testing.T) string {
	t.Helper()
	seen, err := h.store.GetUserLastSeen(context.Background(), h.userID)
	require.NoError(t, err)
	if seen == nil {
		return ""
	}
	return seen.UTC().Format(time.RFC3339)
}

func TestPushCatchUpSummary_CleanFlowWritesSSEAndDigest(t *testing.T) {
	// No notifications, no watches: the clean early return must still
	// write the catchup SSE event and record the digest timestamp.
	h := newCatchUpFlowHarness(t, "", http.StatusOK)
	out := runPushCatchUpSummary(t, h, time.Now().UTC().Add(-time.Hour))

	require.Contains(t, out, "event: catchup\n")
	require.Contains(t, out, `"kind":"clean"`)
	require.NotEqual(t, "", h.lastDigestAt(t), "clean path must call SetUserLastDigest")
}

func TestPushCatchUpSummary_UserScopedReads(t *testing.T) {
	// The IDOR regression guard (#14371): a notification that belongs to
	// another user must not appear in this user's catch-up payload.
	h := newCatchUpFlowHarness(t, "", http.StatusOK)
	ctx := context.Background()
	otherUser := uuid.NewString()
	require.NoError(t, h.store.CreateStellarNotification(ctx, &store.StellarNotification{
		UserID: otherUser, Type: "event", Severity: "critical",
		Title: "other-users-alert", Body: "not yours", Cluster: "cluster-a",
	}))

	out := runPushCatchUpSummary(t, h, time.Now().UTC().Add(-time.Hour))

	require.Contains(t, out, "event: catchup\n")
	require.Contains(t, out, `"kind":"clean"`, "another user's notification must not flip the payload to summary")
	require.NotContains(t, out, "other-users-alert")
}

func TestPushCatchUpSummary_SummaryFlowWithoutProviderFallsBack(t *testing.T) {
	// With notifications present but the provider failing the flow must
	// still write the assembled (non-LLM) payload and record the digest.
	h := newCatchUpFlowHarness(t, "", http.StatusServiceUnavailable)
	ctx := context.Background()
	require.NoError(t, h.store.CreateStellarNotification(ctx, &store.StellarNotification{
		UserID: h.userID, Type: "event", Severity: "critical",
		Title: "pod-crashloop", Body: "container restarting", Cluster: "prod-a",
	}))

	out := runPushCatchUpSummary(t, h, time.Now().UTC().Add(-time.Hour))

	require.Contains(t, out, `"kind":"summary"`)
	require.Contains(t, out, "pod-crashloop")
	require.NotEqual(t, "", h.lastDigestAt(t), "provider-failure path must call SetUserLastDigest")
}

func TestPushCatchUpSummary_LLMEnrichmentReplacesSummary(t *testing.T) {
	// When the provider answers, the payload's summary is the trimmed
	// LLM content, not the assembled plain-data sentence.
	h := newCatchUpFlowHarness(t, "  Shift handoff from the AI provider.  ", http.StatusOK)
	ctx := context.Background()
	require.NoError(t, h.store.CreateStellarNotification(ctx, &store.StellarNotification{
		UserID: h.userID, Type: "event", Severity: "warning",
		Title: "node-pressure", Body: "disk pressure on node-1", Cluster: "prod-a",
	}))

	out := runPushCatchUpSummary(t, h, time.Now().UTC().Add(-time.Hour))

	require.Contains(t, out, "Shift handoff from the AI provider.", "LLM content must replace the assembled summary, trimmed")
	require.Contains(t, out, `"kind":"summary"`)
	require.NotEqual(t, "", h.lastDigestAt(t), "LLM path must call SetUserLastDigest")
}

func TestPushCatchUpSummary_CtxCancelledStillWritesPlainPayload(t *testing.T) {
	// A cancelled context fails the store reads and the provider call;
	// the flow must still write a catchup SSE event rather than skipping
	// the write. With no readable notifications the payload degrades to
	// the clean form, which is the correct degraded behavior: the client
	// gets its handoff event, not a dropped stream.
	h := newCatchUpFlowHarness(t, "unreachable", http.StatusOK)
	ctx := context.Background()
	require.NoError(t, h.store.CreateStellarNotification(ctx, &store.StellarNotification{
		UserID: h.userID, Type: "event", Severity: "warning",
		Title: "node-pressure", Body: "disk pressure on node-1", Cluster: "prod-a",
	}))

	cancelled, cancel := context.WithCancel(context.Background())
	cancel()

	originalDelay := catchUpStreamDelay
	catchUpStreamDelay = time.Millisecond
	t.Cleanup(func() { catchUpStreamDelay = originalDelay })
	var sb strings.Builder
	w := bufio.NewWriter(&sb)
	h.handler.pushCatchUpSummary(cancelled, w, h.userID, time.Now().UTC().Add(-time.Hour))
	require.NoError(t, w.Flush())

	require.Contains(t, sb.String(), "event: catchup\n", "cancelled ctx must still emit the catchup event")
	require.Contains(t, sb.String(), `"kind":"clean"`, "unreadable store degrades to the clean payload")
}
