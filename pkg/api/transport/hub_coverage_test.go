package transport

import (
	"encoding/json"
	"fmt"
	"net"
	"strings"
	"sync"
	"testing"
	"time"

	fasthttpws "github.com/fasthttp/websocket"
	"github.com/gofiber/contrib/websocket"
	"github.com/gofiber/fiber/v2"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/kubestellar/console/pkg/api/middleware"
	"github.com/kubestellar/console/pkg/models"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ────────────────────────────────────────────────────────────────────────────
// SSECacheGet / SSECacheSet / ClearSSECache — all were 0%
// ────────────────────────────────────────────────────────────────────────────

func resetSSECache(t *testing.T) {
	t.Helper()
	sseCacheMu.Lock()
	sseCache = make(map[string]*sseCacheEntry)
	sseCacheMu.Unlock()
}

func TestSSECacheGet_Miss(t *testing.T) {
	resetSSECache(t)
	result := SSECacheGet("nonexistent-key")
	assert.Nil(t, result)
}

func TestSSECacheSet_ThenGet(t *testing.T) {
	resetSSECache(t)
	SSECacheSet("pods-list", []string{"pod-a", "pod-b"})

	result := SSECacheGet("pods-list")
	require.NotNil(t, result)
	assert.Equal(t, []string{"pod-a", "pod-b"}, result)
}

func TestSSECacheGet_Expired(t *testing.T) {
	resetSSECache(t)
	// Insert an entry with a past timestamp
	sseCacheMu.Lock()
	sseCache["old-key"] = &sseCacheEntry{
		data:      "stale-data",
		fetchedAt: time.Now().Add(-sseCacheTTL - time.Second),
	}
	sseCacheMu.Unlock()

	result := SSECacheGet("old-key")
	assert.Nil(t, result, "expired entry should return nil")
}

func TestSSECacheSet_Overwrites(t *testing.T) {
	resetSSECache(t)
	SSECacheSet("key", "first")
	SSECacheSet("key", "second")

	result := SSECacheGet("key")
	assert.Equal(t, "second", result)
}

func TestClearSSECache_RemovesAll(t *testing.T) {
	resetSSECache(t)
	SSECacheSet("a", 1)
	SSECacheSet("b", 2)

	ClearSSECache()

	assert.Nil(t, SSECacheGet("a"))
	assert.Nil(t, SSECacheGet("b"))
}

func TestSSECacheGet_ConcurrentSafe(t *testing.T) {
	resetSSECache(t)
	SSECacheSet("concurrent-key", "value")

	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = SSECacheGet("concurrent-key")
		}()
	}
	wg.Wait()
}

// ────────────────────────────────────────────────────────────────────────────
// StopSSECacheEvictor — was 0%
// ────────────────────────────────────────────────────────────────────────────

func TestStopSSECacheEvictor_DoubleCallSafe(t *testing.T) {
	// Reset the channel for this test
	sseCacheEvictDoneMu.Lock()
	origDone := sseCacheEvictDone
	sseCacheEvictDone = make(chan struct{})
	sseCacheEvictDoneMu.Unlock()
	defer func() {
		sseCacheEvictDoneMu.Lock()
		sseCacheEvictDone = origDone
		sseCacheEvictDoneMu.Unlock()
	}()

	// First call should close
	StopSSECacheEvictor()
	// Second call should not panic
	StopSSECacheEvictor()
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.RecordDemoSession — was 0%
// ────────────────────────────────────────────────────────────────────────────

func newTestHub() *Hub {
	return &Hub{
		clients:        make(map[*Client]bool),
		userIndex:      make(map[uuid.UUID][]*Client),
		demoSessions:   make(map[string]time.Time),
		broadcast:      make(chan broadcastMessage, 256),
		register:       make(chan *Client),
		unregister:     make(chan *Client),
		done:           make(chan struct{}),
		maxConnections: 100,
	}
}

func TestRecordDemoSession_NewSession(t *testing.T) {
	h := newTestHub()
	ok := h.RecordDemoSession("session-abc")
	assert.True(t, ok)
}

func TestRecordDemoSession_UpdateExisting(t *testing.T) {
	h := newTestHub()
	h.RecordDemoSession("sess-1")
	// Update should succeed
	ok := h.RecordDemoSession("sess-1")
	assert.True(t, ok)
}

func TestRecordDemoSession_RejectsOversizedID(t *testing.T) {
	h := newTestHub()
	longID := strings.Repeat("x", maxSessionIDLen+1)
	ok := h.RecordDemoSession(longID)
	assert.False(t, ok)
}

func TestRecordDemoSession_MaxLengthID(t *testing.T) {
	h := newTestHub()
	exactID := strings.Repeat("y", maxSessionIDLen)
	ok := h.RecordDemoSession(exactID)
	assert.True(t, ok)
}

func TestRecordDemoSession_EvictsStale(t *testing.T) {
	h := newTestHub()
	// Fill with stale sessions
	staleTime := time.Now().Add(-wsInactiveCutoff - time.Second)
	for i := 0; i < maxDemoSessions; i++ {
		h.demoSessions[strings.Repeat("s", i+1)] = staleTime
	}

	// New session should succeed after eviction
	ok := h.RecordDemoSession("fresh-session")
	assert.True(t, ok)
}

func TestRecordDemoSession_RejectsAtCapacity(t *testing.T) {
	h := newTestHub()
	// Fill with active sessions
	now := time.Now()
	for i := 0; i < maxDemoSessions; i++ {
		h.demoSessions[strings.Repeat("a", i+1)] = now
	}

	// Should reject new session
	ok := h.RecordDemoSession("one-too-many")
	assert.False(t, ok)
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.GetDemoSessionCount — was 0%
// ────────────────────────────────────────────────────────────────────────────

func TestGetDemoSessionCount_Empty(t *testing.T) {
	h := newTestHub()
	assert.Equal(t, 0, h.GetDemoSessionCount())
}

func TestGetDemoSessionCount_ActiveOnly(t *testing.T) {
	h := newTestHub()
	now := time.Now()
	h.demoSessions["active-1"] = now
	h.demoSessions["active-2"] = now
	h.demoSessions["stale"] = now.Add(-wsInactiveCutoff - time.Second)

	assert.Equal(t, 2, h.GetDemoSessionCount())
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.SetJWTSecret — was 0%
// ────────────────────────────────────────────────────────────────────────────

func TestSetJWTSecret_Stores(t *testing.T) {
	h := newTestHub()
	h.SetJWTSecret("my-secret-key")

	h.configMu.RLock()
	defer h.configMu.RUnlock()
	assert.Equal(t, "my-secret-key", h.jwtSecret)
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.BroadcastAll — was 0%
// ────────────────────────────────────────────────────────────────────────────

func TestBroadcastAll_ClosedHub(t *testing.T) {
	h := newTestHub()
	close(h.done) // simulate closed hub

	// Should not panic
	h.BroadcastAll(Message{Type: "test", Data: "hello"})
}

func TestBroadcastAll_SendsToClients(t *testing.T) {
	h := newTestHub()
	client := &Client{
		send: make(chan []byte, 10),
	}
	h.clients[client] = true

	h.BroadcastAll(Message{Type: "update", Data: "payload"})

	select {
	case msg := <-client.send:
		assert.Contains(t, string(msg), "update")
		assert.Contains(t, string(msg), "payload")
	case <-time.After(time.Second):
		t.Fatal("expected message on client send channel")
	}
}

func TestBroadcastAll_OversizedMessage(t *testing.T) {
	h := newTestHub()
	client := &Client{
		send: make(chan []byte, 10),
	}
	h.clients[client] = true

	// Create a message larger than wsMaxBroadcastBytes (1MB)
	bigData := strings.Repeat("x", wsMaxBroadcastBytes+1)
	h.BroadcastAll(Message{Type: "big", Data: bigData})

	// Client should NOT receive the oversized message
	select {
	case <-client.send:
		t.Fatal("oversized message should be dropped")
	case <-time.After(100 * time.Millisecond):
		// Expected — message was dropped
	}
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.DisconnectUser — was 0%
// ────────────────────────────────────────────────────────────────────────────

func TestDisconnectUser_NoClients(t *testing.T) {
	h := newTestHub()
	userID := uuid.New()
	// Should not panic when user has no connections
	h.DisconnectUser(userID)
}

func TestDisconnectUser_SendsNilSentinel(t *testing.T) {
	h := newTestHub()
	userID := uuid.New()
	client := &Client{
		userID: userID,
		send:   make(chan []byte, 10),
	}
	h.mu.Lock()
	h.userIndex[userID] = []*Client{client}
	h.mu.Unlock()

	h.DisconnectUser(userID)

	select {
	case msg := <-client.send:
		assert.Nil(t, msg, "nil sentinel signals close")
	case <-time.After(time.Second):
		t.Fatal("expected nil sentinel on send channel")
	}
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.Close — client cleanup path. Reaching the per-client loop in Close()
// requires at least one live client at shutdown time; the registration tests
// below unregister their clients before Close, so this arm was never taken
// and the Run/Close coverage of pkg/api/transport sat on the ratchet floor
// set by console#25513 (main-broken: Go Tests, console#25574).
// ────────────────────────────────────────────────────────────────────────────

func TestClose_ShutsDownRegisteredClients(t *testing.T) {
	h := newTestHub()
	client := &Client{
		userID: uuid.New(),
		send:   make(chan []byte, 1),
	}
	h.clients[client] = true
	h.userIndex[client.userID] = []*Client{client}

	h.Close()

	// Close() must close every registered client's send channel so writer
	// goroutines unblock (#7042), and must clear the index maps.
	_, ok := <-client.send
	assert.False(t, ok, "client.send must be closed by Close")
	assert.Empty(t, h.clients)
	assert.Empty(t, h.userIndex)

	// Second Close is a no-op (closeOnce) and must not panic.
	h.Close()
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.Run — broadcast slow-client disconnect arm. A client whose send buffer
// is full when a broadcast arrives is disconnected via the unregister channel
// with disconnectReasonSlowClient (#7434, #11877).
// ────────────────────────────────────────────────────────────────────────────

func TestRun_BroadcastSlowClientDisconnects(t *testing.T) {
	h := newTestHub()
	go h.Run()

	userID := uuid.New()
	slow := &Client{
		userID: userID,
		send:   make(chan []byte, 1), // fills immediately, never drained
	}
	h.register <- slow
	time.Sleep(50 * time.Millisecond)

	// Fill the buffer, then broadcast one more message: the slow-client arm
	// fires and the client is scheduled for unregister.
	h.Broadcast(userID, Message{Type: "test", Data: "fill"})
	time.Sleep(50 * time.Millisecond)
	h.Broadcast(userID, Message{Type: "test", Data: "overflow"})

	// Wait for the slow-client disconnect to complete BEFORE Close(): the
	// unregister case closes client.send inside the Run loop, and Close()
	// also closes every registered client's send channel under h.mu —
	// racing a live Run against Close on the same channel trips the race
	// detector (closechan vs chansend). TestHubSlowClientDisconnect avoids
	// this by asserting the disconnect and letting deferred Close run only
	// after the client is gone.
	//
	// The wait must observe the h.clients map, not GetTotalConnectionsCount:
	// that counter is only incremented by HandleConnection, so a client
	// registered directly through the channel never moves it and a
	// counter-based wait here is vacuously satisfied while Run is still
	// broadcasting — exactly the race the first version of this test hit
	// on CI (closechan in Close vs chansend in Run, hub.go Close/run arms).
	require.Eventually(t, func() bool { return hubClientsCount(h) == 0 },
		2*time.Second, 10*time.Millisecond, "slow client must be unregistered")
	h.Close()
}

// hubClientsCount reads h.clients under the hub lock. It is the observation
// point the slow-client tests wait on: once the unregister case has removed
// the client, the Run loop has also finished closing its send channel, so a
// following Close() can no longer race a chansend on it.
func hubClientsCount(h *Hub) int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.clients)
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.BroadcastAll — slow-client disconnect arm, same contract as Run's
// broadcast case but driven from the BroadcastAll fan-out (#7434).
// ────────────────────────────────────────────────────────────────────────────

func TestBroadcastAll_SlowClientDisconnects(t *testing.T) {
	h := newTestHub()
	go h.Run()

	slow := &Client{
		userID: uuid.New(),
		send:   make(chan []byte, 1), // fills immediately, never drained
	}
	h.register <- slow
	time.Sleep(50 * time.Millisecond)

	h.BroadcastAll(Message{Type: "test", Data: "fill"})
	time.Sleep(50 * time.Millisecond)
	h.BroadcastAll(Message{Type: "test", Data: "overflow"})

	// Wait out the disconnect before Close() for the same closechan-vs-chansend
	// race reason as TestRun_BroadcastSlowClientDisconnects above: observe the
	// h.clients map, because the activeConns counter never counts a client
	// registered directly through the channel.
	require.Eventually(t, func() bool { return hubClientsCount(h) == 0 },
		2*time.Second, 10*time.Millisecond, "slow client must be unregistered")
	h.Close()
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.BroadcastAll — marshal-failure arm: a Message whose Data cannot be
// serialized (a channel) is dropped before any client sees it.
// ────────────────────────────────────────────────────────────────────────────

func TestBroadcastAll_UnmarshalableMessageDropped(t *testing.T) {
	h := newTestHub()
	client := &Client{
		userID: uuid.New(),
		send:   make(chan []byte, 10),
	}
	h.clients[client] = true

	h.BroadcastAll(Message{Type: "bad", Data: make(chan int)})

	select {
	case <-client.send:
		t.Fatal("unmarshalable message must be dropped before fan-out")
	case <-time.After(100 * time.Millisecond):
		// Expected — json.Marshal fails and the message never fans out.
	}
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.Broadcast — marshal-failure arm: a Message whose Data cannot be
// serialized (a channel) is dropped before reaching the broadcast channel.
// ────────────────────────────────────────────────────────────────────────────

func TestBroadcast_UnmarshalableMessageDropped(t *testing.T) {
	h := newTestHub()
	client := &Client{
		userID: uuid.New(),
		send:   make(chan []byte, 10),
	}
	h.userIndex[client.userID] = []*Client{client}

	h.Broadcast(client.userID, Message{Type: "bad", Data: make(chan int)})

	select {
	case <-client.send:
		t.Fatal("unmarshalable message must be dropped before queuing")
	case <-time.After(100 * time.Millisecond):
		// Expected — json.Marshal fails and Broadcast returns early.
	}
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.Broadcast — oversized-message arm: messages larger than
// wsMaxBroadcastBytes are dropped before reaching the broadcast channel.
// ────────────────────────────────────────────────────────────────────────────

func TestBroadcast_OversizedMessageDropped(t *testing.T) {
	h := newTestHub()
	client := &Client{
		userID: uuid.New(),
		send:   make(chan []byte, 10),
	}
	h.userIndex[client.userID] = []*Client{client}

	h.Broadcast(client.userID, Message{Type: "big", Data: strings.Repeat("x", wsMaxBroadcastBytes+1)})

	select {
	case <-client.send:
		t.Fatal("oversized message must be dropped before queuing")
	case <-time.After(100 * time.Millisecond):
		// Expected — size limit exceeded, message dropped.
	}
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.DisconnectUser — full-buffer arm: when a client's send channel is
// already full, DisconnectUser force-closes the connection instead of
// blocking on the sentinel send.
// ────────────────────────────────────────────────────────────────────────────

func TestDisconnectUser_FullBufferForceCloses(t *testing.T) {
	var serverConn *websocket.Conn
	var serverNetConn net.Conn
	var connReady sync.WaitGroup
	connReady.Add(1)

	_, wsURL := setupWSServer(t, func(c *websocket.Conn) {
		serverConn = c
		serverNetConn = c.NetConn()
		connReady.Done()
	})

	clientConn, _, err := fasthttpws.DefaultDialer.Dial(wsURL, nil)
	require.NoError(t, err)
	defer clientConn.Close()

	connReady.Wait()

	h := newTestHub()
	userID := uuid.New()
	client := &Client{
		conn:    serverConn,
		netConn: serverNetConn,
		userID:  userID,
		send:    make(chan []byte, 1), // zero remaining capacity
	}
	h.userIndex[userID] = []*Client{client}
	client.send <- []byte("occupied") // fill the buffer

	h.DisconnectUser(userID)

	// The force-close path closes the raw network connection (#9736), which
	// makes the peer's next read return an error. The client side must see
	// the connection drop within the deadline.
	require.Eventually(t, func() bool {
		clientConn.SetReadDeadline(time.Now().Add(50 * time.Millisecond))
		defer clientConn.SetReadDeadline(time.Time{})
		_, _, err := clientConn.ReadMessage()
		return err != nil
	}, 2*time.Second, 20*time.Millisecond, "peer connection must be closed by the force-close path")
}

// ────────────────────────────────────────────────────────────────────────────
// Hub.HandleConnection — full authentication and message flow. The auth arms
// (demo-token accept/reject, JWT accept/reject, no-secret fail-closed) and
// the reader loop were only covered by TestSessionLimits' happy path; these
// tests drive each reject arm and the client-side ping/pong through a real
// fiber WebSocket listener.
// ────────────────────────────────────────────────────────────────────────────

// startAuthTestHub builds a hub and a fiber app whose /ws route runs
// HandleConnection, returning the hub and the dial URL.
func startAuthTestHub(t *testing.T, setup func(h *Hub)) (*Hub, string) {
	t.Helper()

	h := NewHub()
	if setup != nil {
		setup(h)
	}
	go h.Run()
	t.Cleanup(h.Close)

	app := fiber.New(fiber.Config{DisableStartupMessage: true})
	app.Use("/ws", func(c *fiber.Ctx) error {
		if c.Get("Upgrade") != "websocket" {
			return fiber.ErrUpgradeRequired
		}
		return c.Next()
	})
	app.Get("/ws", websocket.New(func(c *websocket.Conn) {
		h.HandleConnection(c)
	}))

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	go func() {
		_ = app.Listener(ln)
	}()
	t.Cleanup(func() {
		_ = app.Shutdown()
	})

	return h, fmt.Sprintf("ws://%s/ws", ln.Addr().String())
}

// dialAuth dials the server and sends the given auth message, returning the
// connection plus the first response message (or a dial/read error).
func dialAuth(t *testing.T, wsURL string, authType, token string) (*fasthttpws.Conn, *Message, error) {
	t.Helper()

	conn, _, err := fasthttpws.DefaultDialer.Dial(wsURL, nil)
	if err != nil {
		return nil, nil, err
	}

	authMsg := struct {
		Type  string `json:"type"`
		Token string `json:"token"`
	}{Type: authType, Token: token}
	data, _ := json.Marshal(authMsg)
	if err := conn.WriteMessage(fasthttpws.TextMessage, data); err != nil {
		conn.Close()
		return nil, nil, err
	}

	conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	_, msg, err := conn.ReadMessage()
	conn.SetReadDeadline(time.Time{})
	if err != nil {
		conn.Close()
		return nil, nil, err
	}
	var resp Message
	if err := json.Unmarshal(msg, &resp); err != nil {
		conn.Close()
		return nil, nil, err
	}
	return conn, &resp, nil
}

func TestHandleConnection_DemoTokenAcceptedInDevMode(t *testing.T) {
	h, wsURL := startAuthTestHub(t, func(h *Hub) { h.SetDevMode(true) })

	conn, resp, err := dialAuth(t, wsURL, "auth", "demo-token")
	require.NoError(t, err)
	defer conn.Close()

	require.NotNil(t, resp)
	assert.Equal(t, "authenticated", resp.Type)

	// Connection is registered for presence tracking.
	require.Eventually(t, func() bool { return h.GetTotalConnectionsCount() == 1 },
		2*time.Second, 10*time.Millisecond)
}

func TestHandleConnection_DemoTokenRejectedInProduction(t *testing.T) {
	_, wsURL := startAuthTestHub(t, func(h *Hub) { h.SetDevMode(false) })

	conn, resp, err := dialAuth(t, wsURL, "auth", "demo-token")
	require.NoError(t, err)
	defer conn.Close()

	require.NotNil(t, resp)
	assert.Equal(t, "error", resp.Type)
}

func TestHandleConnection_MissingTokenRejected(t *testing.T) {
	_, wsURL := startAuthTestHub(t, nil)

	conn, resp, err := dialAuth(t, wsURL, "auth", "")
	require.NoError(t, err)
	defer conn.Close()

	require.NotNil(t, resp)
	assert.Equal(t, "error", resp.Type)
}

func TestHandleConnection_WrongTypeRejected(t *testing.T) {
	_, wsURL := startAuthTestHub(t, nil)

	conn, resp, err := dialAuth(t, wsURL, "not-auth", "demo-token")
	require.NoError(t, err)
	defer conn.Close()

	require.NotNil(t, resp)
	assert.Equal(t, "error", resp.Type)
}

func TestHandleConnection_NoSecretFailsClosed(t *testing.T) {
	// Neither dev mode nor a JWT secret configured: the handler must reject
	// instead of admitting an unauthenticated connection.
	_, wsURL := startAuthTestHub(t, nil)

	conn, resp, err := dialAuth(t, wsURL, "auth", "any-token")
	require.NoError(t, err)
	defer conn.Close()

	require.NotNil(t, resp)
	assert.Equal(t, "error", resp.Type)
}

func TestHandleConnection_InvalidJWTRejected(t *testing.T) {
	_, wsURL := startAuthTestHub(t, func(h *Hub) { h.SetJWTSecret("real-secret") })

	conn, resp, err := dialAuth(t, wsURL, "auth", "not-a-jwt")
	require.NoError(t, err)
	defer conn.Close()

	require.NotNil(t, resp)
	assert.Equal(t, "error", resp.Type)
}

func TestHandleConnection_ValidJWTAuthenticates(t *testing.T) {
	const secret = "ws-test-secret"
	h, wsURL := startAuthTestHub(t, func(h *Hub) { h.SetJWTSecret(secret) })

	// Mint an HS256 token whose claims ValidateJWT accepts: a fresh user ID,
	// no jti (skips the revocation lookup), and an expiry in the future.
	claims := middleware.UserClaims{
		UserID:      uuid.New(),
		GitHubLogin: "ws-test",
		Role:        models.UserRoleViewer,
		RegisteredClaims: jwt.RegisteredClaims{
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	signed, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
	require.NoError(t, err)

	conn, resp, err := dialAuth(t, wsURL, "auth", signed)
	require.NoError(t, err)
	defer conn.Close()

	require.NotNil(t, resp)
	assert.Equal(t, "authenticated", resp.Type)

	require.Eventually(t, func() bool { return h.GetTotalConnectionsCount() == 1 },
		2*time.Second, 10*time.Millisecond)

	// The reader loop answers a client ping with a pong on the send channel.
	ping := Message{Type: "ping"}
	data, _ := json.Marshal(ping)
	require.NoError(t, conn.WriteMessage(fasthttpws.TextMessage, data))

	conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	_, pong, err := conn.ReadMessage()
	conn.SetReadDeadline(time.Time{})
	require.NoError(t, err)
	var got Message
	require.NoError(t, json.Unmarshal(pong, &got))
	assert.Equal(t, "pong", got.Type)
}

func TestHandleConnection_UnparseableAuthMessageRejected(t *testing.T) {
	_, wsURL := startAuthTestHub(t, func(h *Hub) { h.SetDevMode(true) })

	// A non-JSON first message fails ReadJSON and is rejected.
	conn, _, err := fasthttpws.DefaultDialer.Dial(wsURL, nil)
	require.NoError(t, err)
	defer conn.Close()

	require.NoError(t, conn.WriteMessage(fasthttpws.TextMessage, []byte("this is not json")))

	conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	_, msg, err := conn.ReadMessage()
	if err == nil {
		var resp Message
		require.NoError(t, json.Unmarshal(msg, &resp))
		assert.Equal(t, "error", resp.Type)
	}
	// A read error (connection closed before the error frame arrived) is
	// also an acceptable rejection outcome.
}
