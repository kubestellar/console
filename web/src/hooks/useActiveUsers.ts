import { useState, useEffect } from 'react'
import { getDemoMode, isDemoModeForced } from './useDemoMode'
import { getStoredAuthToken, getStoredAuthTokenSync } from '../lib/authToken'
import { createWsStaleDetection, type WsStaleDetectionController } from '../lib/ws/useWsStaleDetection'

/**
 * Disconnect the presence WebSocket and stop the heartbeat.
 * MUST be called during logout to prevent stale auth tokens from being
 * transmitted on a persistent connection after the user signs out (#4936).
 */
export function disconnectPresence(): void {
  stopPresenceConnection()
  stopHeartbeat()
}

export interface ActiveUsersInfo {
  activeUsers: number
  totalConnections: number
}

const ACTIVE_USERS_CACHE_TTL_MS = 10_000
const POLL_INTERVAL = ACTIVE_USERS_CACHE_TTL_MS // Poll every 10 seconds
const HEARTBEAT_INTERVAL = 30_000 // Heartbeat every 30 seconds
const HEARTBEAT_JITTER = 3_000 // Jitter (0-3s) to spread heartbeats without long delays
const HEARTBEAT_REQUEST_TIMEOUT_MS = 5_000
const ACTIVE_USERS_FETCH_MIN_INTERVAL_MS = 2_000
const HEARTBEAT_MIN_INTERVAL_MS = HEARTBEAT_INTERVAL
const STALE_PRESENCE_TIMEOUT_MS = 45_000

import { MAX_WS_RECONNECT_ATTEMPTS, getWsBackoffDelay, areOptionalPollersSuppressed } from '../lib/constants/network'
import { getWsAuthParams } from '../lib/utils/wsAuth'
import { safeSessionGet, safeSessionSet } from '../lib/safeLocalStorage'

const RECOVERY_DELAY = 30_000 // Retry after circuit breaker trips
/** Timeout for fetch() call to the active-users endpoint */
const ACTIVE_USERS_FETCH_TIMEOUT_MS = 5_000

/**
 * Guard against non-JSON responses (e.g. Netlify SPA catch-all returning index.html).
 * On Netlify without a Go backend, API calls can fall through to the `/* -> /index.html`
 * redirect if MSW hasn't registered yet or the Netlify Function fails. The response
 * has status 200 but content-type text/html, causing `response.json()` to throw
 * `SyntaxError: Unexpected token '<'`. Checking content-type prevents the parse attempt.
 */
function isJsonResponse(resp: Response): boolean {
  const ct = resp.headers.get('content-type') || ''
  return ct.includes('application/json')
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

function createAbortControllerWithTimeout(timeoutMs: number): {
  controller: AbortController
  timeoutId: ReturnType<typeof setTimeout>
} {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => {
    controller.abort()
  }, timeoutMs)

  return { controller, timeoutId }
}

// Singleton state to share across all hook instances
let sharedInfo: ActiveUsersInfo = {
  activeUsers: 0,
  totalConnections: 0
}
let pollStarted = false
let pollInterval: ReturnType<typeof setInterval> | null = null
let consecutiveFailures = 0
let hasFetchedOnce = false
/** Pending recovery timer — tracked to prevent duplicate recovery loops on rapid failures */
let recoveryTimer: ReturnType<typeof setTimeout> | null = null
const MAX_FAILURES = 3
const subscribers = new Set<(info: ActiveUsersInfo) => void>()
type ActiveUsersHookState = { loading?: boolean; error?: boolean; stale?: boolean }
const stateSubscribers = new Set<(state: ActiveUsersHookState) => void>()

// Singleton presence WebSocket connection (backend mode)
let presenceWs: WebSocket | null = null
let presenceStarted = false
let presencePingInterval: ReturnType<typeof setInterval> | null = null
/** Pending reconnect timer for the presence WebSocket — prevents duplicate connections (#7784) */
let presenceReconnectTimer: ReturnType<typeof setTimeout> | null = null
/** Track current reconnect attempt number for presence WebSocket */
let presenceReconnectAttempts = 0
let presenceIsStale = false
let presenceStaleDetection: WsStaleDetectionController | null = null

// Netlify heartbeat state (serverless mode)
let heartbeatStarted = false
let heartbeatTimeoutId: ReturnType<typeof setTimeout> | null = null
let heartbeatRequestController: AbortController | null = null
let lastHeartbeatAt = 0

// Shared fetch coordination for route churn and duplicate subscribers
let activeUsersFetchPromise: Promise<void> | null = null
let activeUsersFetchController: AbortController | null = null
let activeUsersFetchTimer: ReturnType<typeof setTimeout> | null = null
let lastActiveUsersFetchAt = 0

// Smoothing for unstable Netlify Blobs counts (eventual consistency causes fluctuations)
const recentCounts: number[] = []
const SMOOTHING_WINDOW = 5 // Keep last 5 counts

/**
 * Reset all singleton state. Exported for tests only — avoids state leaking
 * between test cases when the module is shared across a test file.
 * @internal
 */
export function __resetForTest(): void {
  sharedInfo = { activeUsers: 0, totalConnections: 0 }
  if (pollInterval) { clearInterval(pollInterval); pollInterval = null }
  if (recoveryTimer) { clearTimeout(recoveryTimer); recoveryTimer = null }
  pollStarted = false
  consecutiveFailures = 0
  hasFetchedOnce = false
  subscribers.clear()
  stateSubscribers.clear()
  if (presencePingInterval) { clearInterval(presencePingInterval); presencePingInterval = null }
  if (presenceReconnectTimer) { clearTimeout(presenceReconnectTimer); presenceReconnectTimer = null }
  if (presenceWs) { presenceWs.onclose = null; presenceWs.close(); presenceWs = null }
  presenceStarted = false
  presenceReconnectAttempts = 0
  if (heartbeatTimeoutId) { clearTimeout(heartbeatTimeoutId); heartbeatTimeoutId = null }
  if (heartbeatRequestController) { heartbeatRequestController.abort(); heartbeatRequestController = null }
  heartbeatStarted = false
  lastHeartbeatAt = 0
  if (activeUsersFetchTimer) { clearTimeout(activeUsersFetchTimer); activeUsersFetchTimer = null }
  if (activeUsersFetchController) { activeUsersFetchController.abort(); activeUsersFetchController = null }
  activeUsersFetchPromise = null
  lastActiveUsersFetchAt = 0
  recentCounts.length = 0
  presenceIsStale = false
  presenceStaleDetection?.stop()
}

// Generate a unique session ID per browser tab (survives page navigation, not tab close)
function getSessionId(): string {
  let id = safeSessionGet('kc-session-id')
  if (!id) {
    // crypto.randomUUID() requires a secure context (HTTPS / localhost).
    // Fall back to crypto.getRandomValues() for HTTP contexts where randomUUID is unavailable.
    if (typeof crypto.randomUUID === 'function') {
      id = crypto.randomUUID()
    } else {
      const arr = new Uint8Array(9)
      crypto.getRandomValues(arr)
      id = `${Date.now().toString(36)}-${Array.from(arr).map(b => b.toString(36).padStart(2, '0')).join('')}`
    }
    // A denied write leaves the id in memory only (best-effort persistence).
    safeSessionSet('kc-session-id', id)
  }
  return id
}

// Send heartbeat POST to Netlify Function
async function sendHeartbeat() {
  if (areOptionalPollersSuppressed()) return
  if (heartbeatRequestController) return

  const elapsedSinceLastHeartbeat = Date.now() - lastHeartbeatAt
  if (elapsedSinceLastHeartbeat < HEARTBEAT_MIN_INTERVAL_MS) return

  lastHeartbeatAt = Date.now()
  const { controller, timeoutId } = createAbortControllerWithTimeout(HEARTBEAT_REQUEST_TIMEOUT_MS)
  heartbeatRequestController = controller

  try {
    await fetch('/api/active-users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ sessionId: getSessionId() }),
      signal: controller.signal
    })
  } catch (error) {
    if (!isAbortError(error)) {
      // Best-effort — don't block on failure
    }
  } finally {
    clearTimeout(timeoutId)
    if (heartbeatRequestController === controller) {
      heartbeatRequestController = null
    }
  }
}

// Start heartbeat for Netlify (replaces WebSocket presence)
function startHeartbeat() {
  if (heartbeatStarted) return
  heartbeatStarted = true

  // Send initial heartbeat immediately, then poll for count
  sendHeartbeat().then(() => fetchActiveUsers()).catch(() => { /* best-effort */ })

  // Subsequent heartbeats with jitter to spread them out
  function scheduleNextHeartbeat() {
    // Use crypto.getRandomValues() — Math.random() is not cryptographically secure.
    // HEARTBEAT_JITTER fits well within a Uint32.
    const arr = new Uint32Array(1)
    crypto.getRandomValues(arr)
    const jitter = (arr[0] / 0x100000000) * HEARTBEAT_JITTER
    heartbeatTimeoutId = setTimeout(() => {
      sendHeartbeat()
      scheduleNextHeartbeat()
    }, HEARTBEAT_INTERVAL + jitter)
  }
  scheduleNextHeartbeat()
}

// Stop heartbeat timer chain
function stopHeartbeat() {
  if (heartbeatTimeoutId) {
    clearTimeout(heartbeatTimeoutId)
    heartbeatTimeoutId = null
  }
  if (heartbeatRequestController) {
    heartbeatRequestController.abort()
    heartbeatRequestController = null
  }
  heartbeatStarted = false
}

// Tear down presence WebSocket connection
function stopPresenceConnection() {
  if (presenceReconnectTimer) {
    clearTimeout(presenceReconnectTimer)
    presenceReconnectTimer = null
  }
  if (presencePingInterval) {
    clearInterval(presencePingInterval)
    presencePingInterval = null
  }
  if (presenceWs) {
    presenceWs.onclose = null // Prevent reconnect from onclose handler
    presenceWs.close()
    presenceWs = null
  }
  presenceStarted = false
  presenceIsStale = false
  presenceStaleDetection?.stop()
  // Reset reconnect attempts when stopping
  presenceReconnectAttempts = 0
}

// Start WebSocket presence connection (backend mode)
async function startPresenceConnection() {
  if (areOptionalPollersSuppressed()) return
  if (presenceStarted) return

  const token = await getStoredAuthToken()
  if (!token) return

  // Set flag AFTER token check so a missing token doesn't permanently block
  presenceStarted = true

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const wsUrl = `${protocol}//${window.location.hostname}:${window.location.port || (protocol === 'wss:' ? '443' : '80')}/ws`

  async function connect() {
    try {
      const { url, protocols } = await getWsAuthParams(wsUrl)
      presenceWs = new WebSocket(url, protocols)
    } catch {
      presenceStarted = false
      return
    }

    presenceWs.onopen = () => {
      // Reset reconnect attempts on successful connection
      presenceReconnectAttempts = 0
      presenceIsStale = false
      getPresenceStaleDetection().markMessageReceived()
      getPresenceStaleDetection().start()
      notifySubscribers({ stale: false })
      // Read token fresh to avoid stale closure on reconnects
      const currentToken = getStoredAuthTokenSync()
      presenceWs?.send(JSON.stringify({ type: 'auth', token: currentToken }))
      // Clear any existing ping interval before starting a new one (prevents zombie intervals on reconnect)
      if (presencePingInterval) clearInterval(presencePingInterval)
      // Keep-alive ping every 30 seconds
      presencePingInterval = setInterval(() => {
        if (presenceWs?.readyState === WebSocket.OPEN) {
          presenceWs.send(JSON.stringify({ type: 'ping' }))
        }
      }, HEARTBEAT_INTERVAL)
    }

    presenceWs.onmessage = (event) => {
      presenceIsStale = false
      getPresenceStaleDetection().markMessageReceived()

      try {
        const msg = JSON.parse(event.data)
        if (msg.type === 'authenticated') {
          // Connection registered with hub — refetch so our own connection is counted
          fetchActiveUsers()
        }
      } catch {
        // Ignore parse errors
      }
    }

    presenceWs.onclose = () => {
      if (presencePingInterval) clearInterval(presencePingInterval)
      // Clear any pending reconnect before scheduling a new one (#7784)
      if (presenceReconnectTimer) clearTimeout(presenceReconnectTimer)

      // Check if we've exceeded max reconnect attempts
      if (presenceReconnectAttempts >= MAX_WS_RECONNECT_ATTEMPTS) {
        console.error('[ActiveUsers] Max reconnect attempts exceeded, giving up')
        return
      }

      const delay = getWsBackoffDelay(presenceReconnectAttempts)
      console.debug(`[ActiveUsers] Connection lost, reconnecting in ${Math.round(delay)}ms (attempt ${presenceReconnectAttempts + 1}/${MAX_WS_RECONNECT_ATTEMPTS})`)

      // Reconnect after exponential backoff delay
      presenceReconnectTimer = setTimeout(() => {
        presenceReconnectTimer = null
        presenceReconnectAttempts++
        if (presenceStarted && getStoredAuthTokenSync()) connect()
      }, delay)
    }

    presenceWs.onerror = () => {
      presenceWs?.close()
    }
  }

  connect()
}

// Notify all subscribers
function notifySubscribers(state?: ActiveUsersHookState) {
  subscribers.forEach(fn => fn(sharedInfo))
  if (state) {
    stateSubscribers.forEach(fn => fn(state))
  }
}

function getPresenceStaleDetection(): WsStaleDetectionController {
  if (!presenceStaleDetection) {
    presenceStaleDetection = createWsStaleDetection({
      timeoutMs: STALE_PRESENCE_TIMEOUT_MS,
      isConnected: () => Boolean(presenceWs),
      shouldCheck: () => presenceStarted,
      onStale: () => {
        presenceIsStale = true
        notifySubscribers({ stale: true })
      },
    })
  }

  return presenceStaleDetection
}

function scheduleActiveUsersFetch(delayMs: number) {
  if (activeUsersFetchTimer) return

  activeUsersFetchTimer = setTimeout(() => {
    activeUsersFetchTimer = null
    void fetchActiveUsers(true)
  }, delayMs)
}

function abortActiveUsersFetch() {
  if (activeUsersFetchTimer) {
    clearTimeout(activeUsersFetchTimer)
    activeUsersFetchTimer = null
  }
  if (activeUsersFetchController) {
    activeUsersFetchController.abort()
    activeUsersFetchController = null
  }
  activeUsersFetchPromise = null
}

// Fetch active users from API
async function fetchActiveUsers(bypassThrottle = false) {
  if (areOptionalPollersSuppressed()) {
    hasFetchedOnce = true
    notifySubscribers({ loading: false, error: false, stale: false })
    return
  }

  // Stop polling after too many consecutive failures, but schedule recovery
  if (consecutiveFailures >= MAX_FAILURES) {
    if (pollInterval) {
      clearInterval(pollInterval)
      pollInterval = null
      pollStarted = false
    }
    notifySubscribers({ error: true })
    // Schedule a single recovery attempt — clear any pending one first to prevent duplicates
    if (recoveryTimer) clearTimeout(recoveryTimer)
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null
      consecutiveFailures = 0
      startPolling()
    }, RECOVERY_DELAY)
    return
  }

  if (activeUsersFetchPromise) {
    return activeUsersFetchPromise
  }

  const elapsedSinceLastFetch = Date.now() - lastActiveUsersFetchAt
  if (!bypassThrottle && elapsedSinceLastFetch < ACTIVE_USERS_FETCH_MIN_INTERVAL_MS) {
    scheduleActiveUsersFetch(ACTIVE_USERS_FETCH_MIN_INTERVAL_MS - elapsedSinceLastFetch)
    return
  }

  lastActiveUsersFetchAt = Date.now()
  const { controller, timeoutId } = createAbortControllerWithTimeout(ACTIVE_USERS_FETCH_TIMEOUT_MS)
  activeUsersFetchController = controller

  activeUsersFetchPromise = (async () => {
    try {
      const resp = await fetch('/api/active-users', { signal: controller.signal })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      // Guard: if the response is HTML (e.g. Netlify SPA catch-all returning
      // index.html because MSW hasn't intercepted yet), skip JSON parsing
      // entirely to avoid SyntaxError: Unexpected token '<' console noise.
      if (!isJsonResponse(resp)) throw new Error('Non-JSON response (likely HTML fallback)')
      // Use .catch() on .json() to prevent Firefox from firing unhandledrejection
      // before the outer try/catch processes the rejection (microtask timing issue).
      const data = await resp.json().catch(() => null) as ActiveUsersInfo | null
      if (!data) throw new Error('Invalid JSON response')
      if (!Number.isFinite(data.activeUsers)) throw new Error('Invalid activeUsers value')
      consecutiveFailures = 0 // Reset on success

      // Smooth the count to handle Netlify Blobs eventual consistency fluctuations
      // Use the max of recent counts since undercounting is more common than overcounting
      recentCounts.push(data.activeUsers)
      if (recentCounts.length > SMOOTHING_WINDOW) recentCounts.shift()
      const smoothedCount = Math.max(...recentCounts)

      const smoothedData: ActiveUsersInfo = {
        activeUsers: smoothedCount,
        totalConnections: smoothedCount
      }

      const dataChanged = smoothedData.activeUsers !== sharedInfo.activeUsers ||
        smoothedData.totalConnections !== sharedInfo.totalConnections
      if (dataChanged) {
        sharedInfo = smoothedData
      }
      // Always notify on first success (clears loading state) or when data changes
      if (!hasFetchedOnce || dataChanged) {
        hasFetchedOnce = true
        notifySubscribers({ loading: false, error: false })
      }
    } catch (error) {
      if (isAbortError(error)) return

      consecutiveFailures++
      // API not available, keep current state
      notifySubscribers({ error: consecutiveFailures >= MAX_FAILURES })
    } finally {
      clearTimeout(timeoutId)
      if (activeUsersFetchController === controller) {
        activeUsersFetchController = null
      }
      activeUsersFetchPromise = null
    }
  })()

  return activeUsersFetchPromise
}

// Start singleton polling
function startPolling() {
  if (pollStarted) return
  pollStarted = true
  consecutiveFailures = 0 // Reset failures on new start

  // Cancel any pending recovery timer since we're starting fresh
  if (recoveryTimer) { clearTimeout(recoveryTimer); recoveryTimer = null }

  // Notify loading state
  notifySubscribers({ loading: true, error: false })

  // Initial fetch
  fetchActiveUsers()

  // Clear any orphaned interval before creating a new one (guards against zombie loops)
  if (pollInterval) clearInterval(pollInterval)
  pollInterval = setInterval(fetchActiveUsers, POLL_INTERVAL)
}

/**
 * Hook for tracking active users connected via WebSocket.
 * Returns viewerCount: totalConnections in demo mode, activeUsers in OAuth mode.
 */
export function useActiveUsers() {
  const [info, setInfo] = useState<ActiveUsersInfo>(sharedInfo)
  const [isLoading, setIsLoading] = useState(true)
  const [hasError, setHasError] = useState(false)
  const [isStale, setIsStale] = useState(presenceIsStale)
  // Tick counter to force re-render when demo mode changes (so viewerCount recalculates)
  const [, setDemoTick] = useState(0)

  useEffect(() => {
    if (areOptionalPollersSuppressed()) {
      setIsLoading(false)
      setHasError(false)
      setIsStale(false)
      return
    }

    // On Netlify (no backend): use HTTP heartbeat for presence tracking
    // With backend: use WebSocket presence connection
    if (isDemoModeForced || getDemoMode()) {
      startHeartbeat()
    } else {
      startPresenceConnection()
    }
    startPolling()

    // Subscribe to updates
    const handleUpdate = (newInfo: ActiveUsersInfo) => {
      setInfo(newInfo)
    }
    const handleStateUpdate = (state: ActiveUsersHookState) => {
      if (state.loading !== undefined) setIsLoading(state.loading)
      if (state.error !== undefined) setHasError(state.error)
      if (state.stale !== undefined) setIsStale(state.stale)
    }
    subscribers.add(handleUpdate)
    stateSubscribers.add(handleStateUpdate)

    // Sync initial state — if data was already fetched by another
    // hook instance, clear loading immediately so we don't get stuck
    setInfo(sharedInfo)
    if (hasFetchedOnce) {
      setIsLoading(false)
      setHasError(false)
    }
    setIsStale(presenceIsStale)

    // Re-render + refetch when demo mode toggles (viewerCount switches metric)
    const handleDemoChange = () => {
      setDemoTick(t => t + 1)
      fetchActiveUsers()
    }
    window.addEventListener('kc-demo-mode-change', handleDemoChange)

    // Recover polling when tab becomes visible again
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        consecutiveFailures = 0
        if (!pollStarted) startPolling()
        else fetchActiveUsers()
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      subscribers.delete(handleUpdate)
      stateSubscribers.delete(handleStateUpdate)
      window.removeEventListener('kc-demo-mode-change', handleDemoChange)
      document.removeEventListener('visibilitychange', handleVisibility)

      // Stop all singleton resources when no subscribers remain
      if (subscribers.size === 0) {
        if (pollInterval) {
          clearInterval(pollInterval)
          pollInterval = null
          pollStarted = false
        }
        if (recoveryTimer) {
          clearTimeout(recoveryTimer)
          recoveryTimer = null
        }
        abortActiveUsersFetch()
        stopHeartbeat()
        stopPresenceConnection()
      }
    }
  }, [])

  const refetch = () => {
    // Reset circuit breaker so manual refetch always works
    consecutiveFailures = 0
    if (!pollStarted) startPolling()
    else fetchActiveUsers()
  }

  // Demo mode: show total connections (sessions). OAuth mode: show unique users.
  const viewerCount = getDemoMode() ? info.totalConnections : info.activeUsers

  return {
    activeUsers: info.activeUsers,
    totalConnections: info.totalConnections,
    viewerCount,
    isLoading,
    hasError: hasError || isStale,
    isStale,
    refetch
  }
}

export const __testables = {
  isJsonResponse,
  getSessionId,
  disconnectPresence,
  ACTIVE_USERS_CACHE_TTL_MS,
  POLL_INTERVAL,
  HEARTBEAT_INTERVAL,
  MAX_FAILURES,
  RECOVERY_DELAY,
  SMOOTHING_WINDOW,
  ACTIVE_USERS_FETCH_MIN_INTERVAL_MS,
  HEARTBEAT_MIN_INTERVAL_MS,
  STALE_PRESENCE_TIMEOUT_MS,
}
