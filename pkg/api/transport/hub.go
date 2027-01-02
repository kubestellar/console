package transport

import (
	"encoding/json"
	"log/slog"
	"net"
	"os"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/kubestellar/console/pkg/safego"

	"github.com/gofiber/contrib/websocket"
	"github.com/google/uuid"
	"github.com/kubestellar/console/pkg/api/metrics"
	"github.com/kubestellar/console/pkg/api/middleware"
)

// disconnectReasonNormal and disconnectReasonSlowClient are the only two
// values ever passed to metrics.WebSocketDisconnected as the "reason" label,
// keeping that label's cardinality fixed regardless of how many clients
// disconnect or why a given client was on the slow path.
const (
	disconnectReasonNormal     = "normal"
	disconnectReasonSlowClient = "slow_client"
)

// getEnvInt reads an integer from the environment, falling back to defaultVal.
// Invalid values (non-numeric) return the default.
func getEnvInt(key string, defaultVal int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return defaultVal
}

const (
	// wsInactiveCutoff is how long a client can be idle before being considered inactive.
	wsInactiveCutoff = 60 * time.Second
	// wsReadDeadline is the read deadline for WebSocket ping/pong frames.
	wsReadDeadline = 5 * time.Second
	// wsIdleTimeout is the maximum time a connection may be idle (no message received).
	// Connections that exceed this without sending a ping are closed to prevent DoS via
	// exhausted file descriptors. Reduced for adaptive heartbeat (#14192).
	wsIdleTimeout = 20 * time.Second
	// wsMaxBroadcastBytes is the maximum serialized size of a single broadcast message.
	// Messages exceeding this limit are dropped to prevent memory spikes.
	wsMaxBroadcastBytes = 1 * 1024 * 1024 // 1 MB
	// maxDemoSessions caps unique demo session IDs to prevent inflation attacks.
	// This is unauthenticated telemetry — the cap is a reasonable upper bound.
	maxDemoSessions = 500
	// maxSessionIDLen is the maximum allowed length for a demo session ID.
	maxSessionIDLen = 128
	// defaultMaxWebSocketConnections caps total concurrent WebSocket connections to prevent
	// resource exhaustion (file descriptors, memory, goroutines). Each connection
	// consumes ~1 file descriptor, ~5KB memory, and 2 goroutines. The default of 1000
	// is a safe upper bound for a single instance; scale horizontally for higher capacity.
	// Configurable via WS_MAX_CONNECTIONS environment variable.
	defaultMaxWebSocketConnections = 1000
	// wsEvictionInterval is how often to evict stale demo sessions from the hub map.
	// Prevents unbounded memory growth in long-running servers.
	wsEvictionInterval = 5 * time.Minute
)

// Message represents a WebSocket message
type Message struct {
	Type string `json:"type"`
	Data any    `json:"data"`
}

// Client represents a WebSocket client
type Client struct {
	conn      *websocket.Conn
	netConn   net.Conn // #9736 — captured at creation to avoid racing with releaseConn
	userID    uuid.UUID
	send      chan []byte
	closeOnce sync.Once // #6584 — guard against double Close on the underlying conn
	// #7306 — writeMu serializes conn.WriteMessage and conn.Close so that
	// DisconnectUser's closeConn() cannot race with the writer goroutine's
	// WriteMessage call. gorilla/websocket documents that Close must not be
	// called concurrently with Write.
	writeMu sync.Mutex
	// disconnectReason labels the console_websocket_disconnects_total metric
	// when this client is unregistered. It defaults to "" (read as "normal")
	// and is only ever set to disconnectReasonSlowClient, from a single
	// goroutine, before the client is sent on h.unregister — the channel
	// send/receive provides the happens-before edge that makes the later
	// read in Run's unregister case safe without extra synchronization.
	disconnectReason string
}

// closeConn closes the underlying network connection exactly once (#6584).
// Safe to call from any goroutine (DisconnectUser, writer, reader defer).
//
// #9736 — Close the captured net.Conn instead of the websocket.Conn wrapper.
// The gofiber/contrib/websocket middleware's deferred releaseConn() nils the
// embedded *websocket.Conn field after the handler returns. If closeConn
// races with releaseConn (e.g. hub evicts a slow client while the handler is
// exiting), the race detector flags the concurrent read (Close) and write
// (nil assignment) on the same pointer. Closing the raw TCP socket avoids
// touching the wrapper entirely and still triggers ReadMessage errors in the
// handler's read loop, causing a clean exit.
//
// #7306 — Acquires writeMu to prevent racing with a concurrent WriteMessage.
func (cl *Client) closeConn() {
	cl.closeOnce.Do(func() {
		cl.writeMu.Lock()
		if cl.netConn != nil {
			_ = cl.netConn.Close()
		} else {
			_ = cl.conn.Close()
		}
		cl.writeMu.Unlock()
	})
}

// Hub maintains active WebSocket connections
type Hub struct {
	clients      map[*Client]bool
	userIndex    map[uuid.UUID][]*Client
	demoSessions map[string]time.Time // sessionId -> lastSeen (for demo mode heartbeats)
	broadcast    chan broadcastMessage
	register     chan *Client
	unregister   chan *Client
	mu           sync.RWMutex
	done         chan struct{}
	closeOnce    sync.Once // protects done channel from double-close panic
	// activeConns tracks the number of connections that have passed the limit
	// check but may not yet appear in h.clients (pending registration via
	// the channel). This eliminates the TOCTOU race where multiple goroutines
	// pass GetTotalConnectionsCount() simultaneously before any of them are
	// registered in the hub's Run loop (#11877).
	activeConns int64
	// #6576 — configMu guards jwtSecret and devMode so Set/Get callers
	// never race. Previously SetJWTSecret and SetDevMode wrote unguarded
	// fields that were read concurrently by incoming WebSocket handshakes
	// (HandleConnection runs on Fiber worker goroutines). -race caught the
	// write/read pair whenever config was set after the hub started.
	configMu       sync.RWMutex
	jwtSecret      string // JWT secret for WebSocket auth (guarded by configMu)
	devMode        bool   // when true, demo-token bypass is allowed (guarded by configMu)
	maxConnections int    // Maximum allowed concurrent WebSocket connections
}

// Client.closeOnce ensures the underlying WebSocket connection is closed
// exactly once (#6584). Without this, DisconnectUser (called from the logout
// handler) could close the conn while the reader or writer goroutine was
// also closing it on their own exit paths, racing with the fasthttp
// WebSocket implementation.

type broadcastMessage struct {
	userID uuid.UUID
	data   []byte
}

// NewHub creates a new Hub
func NewHub() *Hub {
	maxConnections := getEnvInt("WS_MAX_CONNECTIONS", defaultMaxWebSocketConnections)

	// Validate and clamp maxConnections to prevent zero or negative values
	if maxConnections < 1 {
		slog.Warn("[WebSocket] WS_MAX_CONNECTIONS must be >= 1, using default",
			"value", maxConnections, "default", defaultMaxWebSocketConnections)
		maxConnections = defaultMaxWebSocketConnections
	}
	slog.Info("[WebSocket] connection limit configured", "max", maxConnections)

	return &Hub{
		clients:        make(map[*Client]bool),
		userIndex:      make(map[uuid.UUID][]*Client),
		demoSessions:   make(map[string]time.Time),
		broadcast:      make(chan broadcastMessage, 256),
		register:       make(chan *Client),
		unregister:     make(chan *Client),
		done:           make(chan struct{}),
		maxConnections: maxConnections,
	}
}

// SetJWTSecret sets the JWT secret for WebSocket authentication (#6576).
func (h *Hub) SetJWTSecret(secret string) {
	h.configMu.Lock()
	h.jwtSecret = secret
	h.configMu.Unlock()
}

// SetDevMode enables or disables dev mode (controls demo-token bypass).
func (h *Hub) SetDevMode(devMode bool) {
	h.configMu.Lock()
	h.devMode = devMode
	h.configMu.Unlock()
}

// config returns a snapshot of the hub's authentication configuration.
// Read paths in HandleConnection must go through this helper so the
// race detector never sees an unguarded read (#6576).
func (h *Hub) config() (jwtSecret string, devMode bool) {
	h.configMu.RLock()
	defer h.configMu.RUnlock()
	return h.jwtSecret, h.devMode
}

// Run starts the hub
func (h *Hub) Run() {
	evictionTicker := time.NewTicker(wsEvictionInterval)
	defer evictionTicker.Stop()

	for {
		select {
		case client := <-h.register:
			h.mu.Lock()
			h.clients[client] = true
			h.userIndex[client.userID] = append(h.userIndex[client.userID], client)
			h.mu.Unlock()
			metrics.WebSocketConnected()
			slog.Info("[WebSocket] client connected", "user", client.userID)

		case client := <-h.unregister:
			h.mu.Lock()
			if _, ok := h.clients[client]; ok {
				delete(h.clients, client)
				close(client.send)
				atomic.AddInt64(&h.activeConns, -1) // #11877 — decrement atomic counter

				// Remove from user index
				clients := h.userIndex[client.userID]
				for i, c := range clients {
					if c == client {
						h.userIndex[client.userID] = append(clients[:i], clients[i+1:]...)
						break
					}
				}
				if len(h.userIndex[client.userID]) == 0 {
					delete(h.userIndex, client.userID)
				}
			}
			h.mu.Unlock()
			reason := client.disconnectReason
			if reason == "" {
				reason = disconnectReasonNormal
			}
			metrics.WebSocketDisconnected(reason)
			slog.Info("[WebSocket] client disconnected", "user", client.userID)

		case msg := <-h.broadcast:
			// Hold RLock across the non-blocking sends so concurrent
			// unregister/Close cannot close client.send mid-send (matching
			// BroadcastAll's locking pattern).
			h.mu.RLock()
			for _, client := range h.userIndex[msg.userID] {
				select {
				case client.send <- msg.data:
				default:
					// #7434 — Disconnect slow clients whose buffers are
					// full to force a reconnect and state resync.
					slog.Warn("[WebSocket] slow client buffer full, disconnecting",
						"user", client.userID)
					c := client
					c.disconnectReason = disconnectReasonSlowClient
					safego.Go(func() {
						// #11877 — Use a timeout instead of default case so
						// the unregister is never silently dropped. If the
						// unregister channel is full for >1s, forcibly close
						// the connection to prevent goroutine/FD leaks.
						select {
						case h.unregister <- c:
						case <-time.After(1 * time.Second):
							slog.Warn("[WebSocket] unregister channel full, force-closing client",
								"user", c.userID)
							c.closeConn()
						case <-h.done:
						}
					})
				}
			}
			h.mu.RUnlock()

		case <-evictionTicker.C:
			// Periodically evict stale demo sessions to prevent unbounded map growth
			h.mu.Lock()
			cutoff := time.Now().Add(-wsInactiveCutoff)
			for id, lastSeen := range h.demoSessions {
				if !lastSeen.After(cutoff) {
					delete(h.demoSessions, id)
				}
			}
			h.mu.Unlock()

		case <-h.done:
			return
		}
	}
}

// Close shuts down the hub. It is safe to call multiple times;
// only the first call actually closes the done channel.
//
// #7042 — Close every client.send channel so writer goroutines unblock
// immediately instead of waiting for TCP connections to be forcibly closed.
// Previously only Run's unregister case closed send channels, but Run exits
// as soon as h.done is closed — leaving every writer goroutine stranded.
func (h *Hub) Close() {
	h.closeOnce.Do(func() {
		close(h.done)

		h.mu.Lock()
		for client := range h.clients {
			close(client.send)
			delete(h.clients, client)
		}
		for uid := range h.userIndex {
			delete(h.userIndex, uid)
		}
		h.mu.Unlock()
	})
}

// Broadcast sends a message to all clients of a user.
// Uses non-blocking send to prevent callers from blocking indefinitely
// when the broadcast buffer is full or the hub has been shut down.
// Messages that cannot be delivered are dropped rather than stalling the sender.
func (h *Hub) Broadcast(userID uuid.UUID, msg Message) {
	data, err := json.Marshal(msg)
	if err != nil {
		slog.Error("[WebSocket] failed to marshal message", "error", err)
		return
	}

	if len(data) > wsMaxBroadcastBytes {
		slog.Warn("[WebSocket] dropping oversized broadcast message", "user", userID, "type", msg.Type, "bytes", len(data), "limit", wsMaxBroadcastBytes)
		return
	}

	select {
	case h.broadcast <- broadcastMessage{userID: userID, data: data}:
		// Message queued successfully
	case <-h.done:
		// Hub is shut down; discard the message
		slog.Info("[WebSocket] hub closed, dropping broadcast", "user", userID)
	default:
		// Broadcast buffer is full; drop the message to avoid blocking the sender
		slog.Info("[WebSocket] broadcast buffer full, dropping message", "user", userID, "type", msg.Type)
	}
}

// GetActiveUsersCount returns the number of unique users with active connections
func (h *Hub) GetActiveUsersCount() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.userIndex)
}

// GetTotalConnectionsCount returns the total number of active WebSocket connections
func (h *Hub) GetTotalConnectionsCount() int {
	// #11877 — Use atomic counter for accurate count that includes
	// connections that passed the limit check but haven't been registered
	// in the hub's Run loop yet.
	return int(atomic.LoadInt64(&h.activeConns))
}

// DisconnectUser closes all WebSocket connections belonging to the given user.
// Called by the logout handler to enforce session invalidation (#4906).
//
// #6584 — All conn.Close() calls now go through client.closeConn(), which is
// guarded by sync.Once. Previously this function called conn.Close directly
// while the writer/reader goroutines also called conn.Close on their exit
// paths, racing the underlying fasthttp WebSocket implementation. With the
// Once, whichever goroutine wins performs the close and the others no-op.
// The reader goroutine will observe the closed conn on its next read,
// unblock, and deliver the client to the unregister channel via its defer.
func (h *Hub) DisconnectUser(userID uuid.UUID) {
	// Hold RLock across the non-blocking sends so concurrent unregister/Close
	// cannot close client.send mid-send. Defer closeConn() until after unlock
	// to avoid holding h.mu while acquiring writeMu or closing sockets.
	var toClose []*Client
	h.mu.RLock()
	clients := h.userIndex[userID]
	count := len(clients)
	for _, client := range clients {
		// #7041 — Send a sentinel value through the client's send channel so the
		// writer goroutine sends the close frame itself, maintaining single-writer
		// semantics. Previously DisconnectUser called conn.WriteMessage directly,
		// racing the writer goroutine and violating gorilla/websocket's
		// one-concurrent-writer rule.
		select {
		case client.send <- nil: // nil sentinel triggers close in writer
		default:
			// Channel full — force-close the connection so the reader/writer
			// goroutines exit on their next I/O call.
			toClose = append(toClose, client)
		}
	}
	h.mu.RUnlock()

	for _, client := range toClose {
		client.closeConn()
	}
	slog.Info("[WebSocket] disconnected all connections for user", "user", userID, "count", count)
}

// RecordDemoSession records a heartbeat from a demo mode session.
// The endpoint is unauthenticated (demo mode only) so we cap the number of
// unique sessions and reject oversized IDs to limit abuse potential.
func (h *Hub) RecordDemoSession(sessionID string) bool {
	if len(sessionID) > maxSessionIDLen {
		return false
	}
	h.mu.Lock()
	defer h.mu.Unlock()

	// Allow updates to existing sessions unconditionally
	if _, exists := h.demoSessions[sessionID]; exists {
		h.demoSessions[sessionID] = time.Now()
		return true
	}

	// Evict stale sessions before checking capacity (write-path cleanup)
	cutoff := time.Now().Add(-wsInactiveCutoff)
	for id, lastSeen := range h.demoSessions {
		if lastSeen.Before(cutoff) {
			delete(h.demoSessions, id)
		}
	}

	// Reject new sessions if at capacity
	if len(h.demoSessions) >= maxDemoSessions {
		return false
	}

	h.demoSessions[sessionID] = time.Now()
	return true
}

// GetDemoSessionCount returns the number of active demo sessions (seen in last 60 seconds).
// This is a pure read — it does NOT evict stale entries to avoid mutating state
// on a read path (which would race with RecordDemoSession cap checks).
func (h *Hub) GetDemoSessionCount() int {
	h.mu.Lock()
	defer h.mu.Unlock()

	cutoff := time.Now().Add(-wsInactiveCutoff)
	count := 0
	for _, lastSeen := range h.demoSessions {
		if lastSeen.After(cutoff) {
			count++
		}
	}
	return count
}

// BroadcastAll sends a message to all connected clients.
// Checks if the hub is shut down before iterating clients, and uses
// non-blocking sends to avoid stalling on any individual client.
func (h *Hub) BroadcastAll(msg Message) {
	// Check if the hub has been shut down before doing any work
	select {
	case <-h.done:
		slog.Info("[WebSocket] hub closed, dropping broadcast-all", "type", msg.Type)
		return
	default:
	}

	data, err := json.Marshal(msg)
	if err != nil {
		slog.Error("[WebSocket] failed to marshal message", "error", err)
		return
	}

	if len(data) > wsMaxBroadcastBytes {
		slog.Warn("[WebSocket] dropping oversized broadcast-all message", "type", msg.Type, "bytes", len(data), "limit", wsMaxBroadcastBytes)
		return
	}

	h.mu.RLock()
	defer h.mu.RUnlock()

	for client := range h.clients {
		select {
		case client.send <- data:
		default:
			// #7434 — Log when a broadcast is dropped because the client's
			// send buffer is full. For reliable system events (e.g.
			// settings_updated) a silent drop causes permanent state desync.
			// Closing the client via the unregister channel forces a
			// reconnect, which re-fetches current state.
			slog.Warn("[WebSocket] slow client buffer full, disconnecting",
				"user", client.userID, "type", msg.Type)
			c := client
			c.disconnectReason = disconnectReasonSlowClient
			safego.Go(func() {
				// #12112 — Use a timeout instead of default case so
				// the unregister is never silently dropped. If the
				// unregister channel is full for >1s, forcibly close
				// the connection to prevent goroutine/FD leaks.
				// This matches the fix applied to Broadcast() in #11877.
				select {
				case h.unregister <- c:
				case <-time.After(1 * time.Second):
					slog.Warn("[WebSocket] unregister channel full, force-closing client",
						"user", c.userID, "type", msg.Type)
					c.closeConn()
				case <-h.done:
				}
			})
		}
	}
}

// HandleConnection handles a new WebSocket connection
func (h *Hub) HandleConnection(conn *websocket.Conn) {
	// SECURITY: Accept connection but wait for authentication in first message
	// This keeps tokens out of URLs and server logs

	var userID uuid.UUID
	var authenticated bool

	// #6576 — snapshot hub config under lock so subsequent reads are
	// race-free even if SetJWTSecret/SetDevMode is called concurrently.
	jwtSecret, devMode := h.config()

	// #7434 — Use a WaitGroup to ensure the writer goroutine exits before
	// HandleConnection returns. This prevents racing with the library's
	// internal connection cleanup (releaseConn).
	var wg sync.WaitGroup

	// SECURITY: cap inbound frame size to prevent memory exhaustion (#14239).
	const wsMaxIncomingBytes = 256 * 1024 // 256 KB
	conn.SetReadLimit(int64(wsMaxIncomingBytes))

	// Set read deadline for authentication message (5 seconds)
	conn.SetReadDeadline(time.Now().Add(wsReadDeadline))

	// Read first message which should contain authentication token
	var authMsg struct {
		Type  string `json:"type"`
		Token string `json:"token"`
	}

	if err := conn.ReadJSON(&authMsg); err != nil {
		slog.Error("[WebSocket] SECURITY: failed to read auth message", "error", err)
		if wErr := conn.WriteJSON(Message{Type: "error", Data: map[string]string{"message": "authentication required"}}); wErr != nil {
			slog.Error("[WebSocket] failed to send auth error", "error", wErr)
		}
		conn.Close()
		return
	}

	if authMsg.Type != "auth" || authMsg.Token == "" {
		slog.Warn("SECURITY: Invalid or missing auth message")
		if wErr := conn.WriteJSON(Message{Type: "error", Data: map[string]string{"message": "authentication required"}}); wErr != nil {
			slog.Error("[WebSocket] failed to send auth error", "error", wErr)
		}
		conn.Close()
		return
	}

	// Validate token
	if authMsg.Token == "demo-token" && devMode {
		// Demo mode: accept connection for presence tracking (count only, no user data)
		// SECURITY: Only allowed when DEV_MODE=true to prevent unauthenticated access in production
		userID = uuid.Nil
		authenticated = true
		slog.Info("Demo-mode WebSocket connection for presence tracking (dev mode)")
	} else if authMsg.Token == "demo-token" && !devMode {
		slog.Warn("SECURITY: Rejected demo-token WebSocket connection (dev mode not enabled)")
		if wErr := conn.WriteJSON(Message{Type: "error", Data: map[string]string{"message": "demo-token not allowed in production"}}); wErr != nil {
			slog.Error("[WebSocket] failed to send rejection error", "error", wErr)
		}
		conn.Close()
		return
	} else if jwtSecret != "" {
		claims, err := middleware.ValidateJWT(authMsg.Token, jwtSecret)
		if err != nil {
			slog.Warn("[WebSocket] SECURITY: rejected invalid token", "error", err)
			if wErr := conn.WriteJSON(Message{Type: "error", Data: map[string]string{"message": "invalid token"}}); wErr != nil {
				slog.Error("[WebSocket] failed to send token error", "error", wErr)
			}
			conn.Close()
			return
		}
		userID = claims.UserID
		authenticated = true
		slog.Info("[WebSocket] authenticated connection", "user", claims.GitHubLogin)
	} else {
		// SECURITY: Fail closed when no JWT secret is configured.
		// Previously this accepted any connection, which silently disabled
		// authentication in production if JWT_SECRET was unset.
		slog.Error("SECURITY: WebSocket connection rejected — JWT secret not configured")
		if wErr := conn.WriteJSON(Message{Type: "error", Data: map[string]string{"message": "server misconfigured: JWT secret not set"}}); wErr != nil {
			slog.Error("[WebSocket] failed to send misconfig error", "error", wErr)
		}
		conn.Close()
		return
	}

	if !authenticated {
		slog.Error("SECURITY: WebSocket authentication failed")
		if wErr := conn.WriteJSON(Message{Type: "error", Data: map[string]string{"message": "authentication failed"}}); wErr != nil {
			slog.Error("[WebSocket] failed to send auth failure", "error", wErr)
		}
		conn.Close()
		return
	}

	// Send authentication success message
	if err := conn.WriteJSON(Message{Type: "authenticated", Data: map[string]string{"status": "connected"}}); err != nil {
		slog.Error("[WebSocket] failed to send auth success", "error", err)
		conn.Close()
		return
	}

	// Check connection limit using atomic counter to prevent TOCTOU race (#11877).
	// Increment first, then check — if over limit, decrement and reject.
	currentConns := atomic.AddInt64(&h.activeConns, 1)
	if int(currentConns) > h.maxConnections {
		atomic.AddInt64(&h.activeConns, -1)
		metrics.WebSocketRejected()
		slog.Warn("[WebSocket] SECURITY: rejected connection - limit reached",
			"user", userID, "current", currentConns-1, "limit", h.maxConnections)
		if err := conn.WriteJSON(Message{Type: "error", Data: map[string]string{"message": "server at capacity"}}); err != nil {
			slog.Error("[WebSocket] failed to send limit error", "error", err)
		}
		conn.Close()
		return
	}

	// Set idle read deadline — reset on every received message or pong.
	// This prevents idle connections from holding OS file descriptors forever
	// (DoS via infinite idle WebSocket accumulation).
	conn.SetReadDeadline(time.Now().Add(wsIdleTimeout))

	// Register a pong handler that resets the read deadline whenever the
	// browser responds to our server-sent pings (automatic in all browsers).
	conn.SetPongHandler(func(string) error {
		conn.SetReadDeadline(time.Now().Add(wsIdleTimeout))
		return nil
	})

	client := &Client{
		conn:    conn,
		netConn: conn.NetConn(), // #9736 — capture before releaseConn can nil the wrapper
		userID:  userID,
		send:    make(chan []byte, 256),
	}

	// Register with the hub, but abort if the hub has already been shut down
	// (e.g. during server shutdown or a race between Close and a new
	// connection). A plain blocking send would leak this goroutine forever
	// because the hub Run loop has exited and is no longer draining the
	// register channel (#6479).
	select {
	case h.register <- client:
	case <-h.done:
		atomic.AddInt64(&h.activeConns, -1) // #11877 — undo pre-increment
		client.closeConn()
		return
	}

	// Start writer goroutine — also sends periodic WebSocket-level pings
	// so the browser responds with pongs and the read deadline keeps resetting.
	wg.Add(1)
	safego.Go(func() {
		defer wg.Done()
		pingTicker := time.NewTicker(30 * time.Second)
		defer func() {
			pingTicker.Stop()
			// #6584 — close exactly once across all goroutines.
			client.closeConn()
		}()

		for {
			select {
			case msg, ok := <-client.send:
				if !ok {
					return
				}
				// #7041 — nil sentinel from DisconnectUser: send a close frame
				// from the writer goroutine (single-writer semantics) and exit.
				if msg == nil {
					client.writeMu.Lock()
					if err := conn.WriteMessage(websocket.CloseMessage,
						websocket.FormatCloseMessage(websocket.CloseNormalClosure, "session invalidated")); err != nil {
						slog.Error("[WebSocket] close frame error", "error", err)
					}
					client.writeMu.Unlock()
					return
				}
				// #7306 — Hold writeMu during WriteMessage so closeConn() cannot
				// race with an in-flight write.
				client.writeMu.Lock()
				err := conn.WriteMessage(websocket.TextMessage, msg)
				client.writeMu.Unlock()
				if err != nil {
					slog.Error("[WebSocket] write error", "error", err)
					return
				}
			case <-pingTicker.C:
				client.writeMu.Lock()
				err := conn.WriteMessage(websocket.PingMessage, nil)
				client.writeMu.Unlock()
				if err != nil {
					return
				}
			}
		}
	})

	// Reader loop
	defer func() {
		// Best-effort unregister; abort if the hub has been shut down so we
		// don't leak this goroutine waiting for a dead receiver (#6479).
		select {
		case h.unregister <- client:
		case <-h.done:
		}
		// #6584 — close exactly once across all goroutines.
		client.closeConn()

		// #7434 — Wait for the writer goroutine to exit before returning.
		// Library internal cleanup happens after this handler returns.
		wg.Wait()
	}()

	for {
		_, message, err := conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				slog.Error("[WebSocket] unexpected close error", "error", err)
			}
			break
		}

		// Reset idle deadline on every received message so active connections
		// are never dropped while they are communicating.
		conn.SetReadDeadline(time.Now().Add(wsIdleTimeout))

		// Handle incoming messages (ping/pong, etc.)
		var msg Message
		if err := json.Unmarshal(message, &msg); err != nil {
			continue
		}

		switch msg.Type {
		case "ping":
			select {
			case client.send <- []byte(`{"type":"pong"}`):
			default:
				slog.Info("[WebSocket] dropping pong, send channel full", "user", client.userID)
			}
		}
	}
}
