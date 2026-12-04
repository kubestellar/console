/**
 * Tests for useLocalAgent hook and the AgentManager singleton.
 *
 * Part 1 of the split (lifecycle core): initial state, transitions to
 * connected, failure threshold and disconnection, reconnection
 * hysteresis, analytics emissions, and non-hook utility functions.
 *
 * The hook uses a singleton AgentManager with subscribe/unsubscribe.
 * We re-import the module for each test to get a fresh singleton.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// ---------------------------------------------------------------------------
// Mocks -- declared before module import
// ---------------------------------------------------------------------------

// Loading the MCP barrel here recreates the cycle through sharedImpl.fetching
// and useLocalAgent. The manager must work with only the agentFetch leaf.
vi.mock('../mcp/shared', () => {
  throw new Error('AgentManager must not load the MCP shared barrel')
})

vi.mock('../mcp/agentFetch', () => ({
  agentFetch: (...args: unknown[]) => globalThis.fetch(...(args as [RequestInfo, RequestInit?])),
}))

vi.mock('../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useDemoMode')>()),
  isDemoModeForced: false,
  getDemoMode: vi.fn(() => false),
}
))

vi.mock('../../lib/demoMode', () => ({
  isDemoMode: () => false,
  isNetlifyDeployment: false,
  isDemoModeForced: false,
}))

const mockEmitAgentConnected = vi.fn()
const mockEmitAgentDisconnected = vi.fn()
const mockEmitAgentProvidersDetected = vi.fn()
const mockEmitConversionStep = vi.fn()

vi.mock('../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/analytics')>()),
  emitAgentConnected: (...args: unknown[]) => mockEmitAgentConnected(...args),
  emitAgentDisconnected: (...args: unknown[]) => mockEmitAgentDisconnected(...args),
  emitAgentProvidersDetected: (...args: unknown[]) => mockEmitAgentProvidersDetected(...args),
  emitConversionStep: (...args: unknown[]) => mockEmitConversionStep(...args),
}
))

const mockSafeGetItem = vi.fn(() => null)
const mockSafeSetItem = vi.fn()

vi.mock('../../lib/utils/localStorage', () => ({
  safeGetItem: (...args: unknown[]) => mockSafeGetItem(...args),
  safeSetItem: (...args: unknown[]) => mockSafeSetItem(...args),
}))

const mockTriggerAllRefetches = vi.fn()

vi.mock('../../lib/modeTransition', () => ({
  triggerAllRefetches: (...args: unknown[]) => mockTriggerAllRefetches(...args),
}))

// Dynamically imported after each module reset
let useLocalAgent: typeof import('../useLocalAgent').useLocalAgent
let reportAgentDataError: typeof import('../useLocalAgent').reportAgentDataError
let reportAgentDataSuccess: typeof import('../useLocalAgent').reportAgentDataSuccess
let isAgentConnected: typeof import('../useLocalAgent').isAgentConnected
let isAgentUnavailable: typeof import('../useLocalAgent').isAgentUnavailable
let triggerAggressiveDetection: typeof import('../useLocalAgent').triggerAggressiveDetection

const POLL_INTERVAL = 5_000
const DISCONNECTED_POLL_INTERVAL = 60_000
const FAILURE_THRESHOLD = 2
const _SUCCESS_THRESHOLD = 2
const UNAUTHORIZED_STATUS = 401

/** Standard health response from a running agent. */
const healthData = {
  status: 'ok',
  version: '1.2.3',
  clusters: 2,
  hasClaude: true,
  availableProviders: [{ name: 'claude', displayName: 'Claude', capabilities: 3 }],
}

/** Flush microtask queue so async handlers (fetch, promises) settle. */
async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

/** Helper: mock fetch to return a successful agent health response. */
function mockFetchOk(data = healthData) {
  ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
    ok: true,
    json: () => Promise.resolve(data),
  })
}

/** Helper: mock fetch to reject (agent unreachable). */
function mockFetchReject(msg = 'Connection refused') {
  ;(global.fetch as ReturnType<typeof vi.fn>).mockRejectedValue(new Error(msg))
}

/** Helper: mock fetch to hang forever (never resolves). */
function mockFetchHang() {
  ;(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
    () => new Promise(() => {})
  )
}

/** Helper: mock fetch to return a non-ok HTTP status. */
function mockFetchStatus(status: number) {
  ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
    ok: false,
    status,
    json: () => Promise.resolve({}),
  })
}

function mockFetchAuthError(status = UNAUTHORIZED_STATUS, data = healthData) {
  ;(global.fetch as ReturnType<typeof vi.fn>)
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve(data),
    })
    .mockResolvedValueOnce({
      ok: false,
      status,
      json: () => Promise.resolve({}),
    })
}

/** Run enough failure cycles to cross the FAILURE_THRESHOLD and reach disconnected. */
async function driveToDisconnected() {
  mockFetchReject()
  // First check fires immediately on subscribe/start
  await flushMicrotasks()
  for (let i = 1; i < FAILURE_THRESHOLD; i++) {
    await act(async () => { vi.advanceTimersByTime(POLL_INTERVAL) })
    await flushMicrotasks()
  }
}

describe('useLocalAgent', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    vi.resetModules()
    mockEmitAgentConnected.mockClear()
    mockEmitAgentDisconnected.mockClear()
    mockEmitAgentProvidersDetected.mockClear()
    mockEmitConversionStep.mockClear()
    mockSafeGetItem.mockClear()
    mockSafeSetItem.mockClear()
    mockTriggerAllRefetches.mockClear()

    vi.stubGlobal('fetch', vi.fn())

    const mod = await import('../useLocalAgent')
    useLocalAgent = mod.useLocalAgent
    reportAgentDataError = mod.reportAgentDataError
    reportAgentDataSuccess = mod.reportAgentDataSuccess
    isAgentConnected = mod.isAgentConnected
    isAgentUnavailable = mod.isAgentUnavailable
    triggerAggressiveDetection = mod.triggerAggressiveDetection
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  // =========================================================================
  // 1. Initial state
  // =========================================================================

  it('returns connecting status initially before any health check resolves', () => {
    mockFetchHang()
    const { result } = renderHook(() => useLocalAgent())

    expect(result.current.status).toBe('connecting')
    expect(result.current.isConnected).toBe(false)
    expect(result.current.isDemoMode).toBe(false)
    expect(result.current.health).toBeNull()
  })

  it('returns the expected API shape', () => {
    mockFetchHang()
    const { result } = renderHook(() => useLocalAgent())

    expect(result.current).toHaveProperty('status')
    expect(result.current).toHaveProperty('health')
    expect(result.current).toHaveProperty('error')
    expect(result.current).toHaveProperty('connectionEvents')
    expect(result.current).toHaveProperty('dataErrorCount')
    expect(result.current).toHaveProperty('lastDataError')
    expect(result.current).toHaveProperty('isConnected')
    expect(result.current).toHaveProperty('isDegraded')
    expect(result.current).toHaveProperty('isAuthError')
    expect(result.current).toHaveProperty('isDemoMode')
    expect(result.current).toHaveProperty('installInstructions')
    expect(result.current).toHaveProperty('refresh')
    expect(result.current).toHaveProperty('reportDataError')
    expect(result.current).toHaveProperty('reportDataSuccess')
    expect(typeof result.current.refresh).toBe('function')
    expect(typeof result.current.reportDataError).toBe('function')
    expect(typeof result.current.reportDataSuccess).toBe('function')
  })

  // =========================================================================
  // 2. Transitions to connected
  // =========================================================================

  it('transitions to connected on successful health check', async () => {
    mockFetchOk()
    const { result } = renderHook(() => useLocalAgent())

    await flushMicrotasks()

    expect(result.current.status).toBe('connected')
    expect(result.current.isConnected).toBe(true)
    expect(result.current.isDemoMode).toBe(false)
    expect(result.current.health).toMatchObject({
      status: 'ok',
      version: '1.2.3',
      clusters: 2,
    })
  })

  it('emits analytics events on first connection', async () => {
    mockFetchOk()
    renderHook(() => useLocalAgent())
    await flushMicrotasks()

    expect(mockEmitAgentConnected).toHaveBeenCalledWith('1.2.3', 2)
    expect(mockEmitAgentProvidersDetected).toHaveBeenCalledWith(healthData.availableProviders)
    // Conversion step 3 (agent) and 4 (clusters > 0)
    expect(mockEmitConversionStep).toHaveBeenCalledWith(3, 'agent', { agent_version: '1.2.3' })
    expect(mockEmitConversionStep).toHaveBeenCalledWith(4, 'clusters', { cluster_count: '2' })
  })

  it('transitions to auth_error when agent is reachable but auth fails', async () => {
    mockFetchAuthError()
    const { result } = renderHook(() => useLocalAgent())

    await flushMicrotasks()

    expect(result.current.status).toBe('auth_error')
    expect(result.current.isAuthError).toBe(true)
    expect(result.current.isConnected).toBe(false)
    expect(result.current.health).toMatchObject({
      status: 'ok',
      version: '1.2.3',
      clusters: 2,
    })
    expect(result.current.error).toContain(`HTTP ${UNAUTHORIZED_STATUS}`)
  })

  it('stamps first-ever agent connection in localStorage', async () => {
    mockSafeGetItem.mockReturnValue(null)
    mockFetchOk()
    renderHook(() => useLocalAgent())
    await flushMicrotasks()

    expect(mockSafeSetItem).toHaveBeenCalledWith(
      'kc-first-agent-connect',
      expect.stringMatching(/^\d+$/)
    )
  })

  it('does NOT stamp localStorage if first connection was already recorded', async () => {
    mockSafeGetItem.mockReturnValue('1700000000000')
    mockFetchOk()
    renderHook(() => useLocalAgent())
    await flushMicrotasks()

    expect(mockSafeSetItem).not.toHaveBeenCalled()
  })

  it('skips conversion step 4 when clusters is 0', async () => {
    mockFetchOk({ ...healthData, clusters: 0 })
    renderHook(() => useLocalAgent())
    await flushMicrotasks()

    expect(mockEmitConversionStep).toHaveBeenCalledWith(3, 'agent', expect.anything())
    expect(mockEmitConversionStep).not.toHaveBeenCalledWith(4, 'clusters', expect.anything())
  })

  // =========================================================================
  // 3. Failure threshold and disconnection
  // =========================================================================

  it('transitions to disconnected after 9 consecutive failures', async () => {
    mockFetchReject()
    const { result } = renderHook(() => useLocalAgent())

    await flushMicrotasks()
    for (let i = 1; i < FAILURE_THRESHOLD; i++) {
      await act(async () => { vi.advanceTimersByTime(POLL_INTERVAL) })
      await flushMicrotasks()
    }

    expect(result.current.status).toBe('disconnected')
    expect(result.current.isDemoMode).toBe(true)
    expect(result.current.isConnected).toBe(false)
    expect(result.current.error).toBe('Local agent not available')
    // Should fall back to demo health data
    expect(result.current.health?.status).toBe('demo')
  })

  it('does not disconnect before reaching the failure threshold', async () => {
    mockFetchReject()
    const { result } = renderHook(() => useLocalAgent())
    await flushMicrotasks()

    // After only the initial failure (1 < FAILURE_THRESHOLD=2), should NOT be disconnected
    expect(result.current.status).not.toBe('disconnected')
  })

  it('transitions to disconnected on non-ok HTTP status (e.g. 500)', async () => {
    mockFetchStatus(500)
    const { result } = renderHook(() => useLocalAgent())

    await flushMicrotasks()
    for (let i = 1; i < FAILURE_THRESHOLD; i++) {
      await act(async () => { vi.advanceTimersByTime(POLL_INTERVAL) })
      await flushMicrotasks()
    }

    expect(result.current.status).toBe('disconnected')
    expect(result.current.error).toBe('Local agent not available')
  })

  it('emits disconnect analytics when transitioning from connected to disconnected', async () => {
    // Connect first
    mockFetchOk()
    const { result } = renderHook(() => useLocalAgent())
    await flushMicrotasks()
    expect(result.current.status).toBe('connected')

    // Now fail enough times
    mockFetchReject()
    for (let i = 0; i < FAILURE_THRESHOLD; i++) {
      await act(async () => { vi.advanceTimersByTime(POLL_INTERVAL) })
      await flushMicrotasks()
    }

    expect(result.current.status).toBe('disconnected')
    expect(mockEmitAgentDisconnected).toHaveBeenCalled()
  })

  // =========================================================================
  // 4. Reconnection with hysteresis (SUCCESS_THRESHOLD)
  // =========================================================================

  it('requires 2 consecutive successes to reconnect from disconnected', async () => {
    mockFetchReject()
    const { result } = renderHook(() => useLocalAgent())
    await driveToDisconnected()
    expect(result.current.status).toBe('disconnected')

    // Switch to success -- first success should NOT reconnect yet
    mockFetchOk()
    await act(async () => { vi.advanceTimersByTime(DISCONNECTED_POLL_INTERVAL) })
    await flushMicrotasks()
    expect(result.current.status).toBe('disconnected')

    // Second success crosses the threshold
    await act(async () => { vi.advanceTimersByTime(DISCONNECTED_POLL_INTERVAL) })
    await flushMicrotasks()
    expect(result.current.status).toBe('connected')
    expect(result.current.isConnected).toBe(true)
  })

  it('triggers global refetches after reconnecting from disconnected', async () => {
    mockFetchOk()
    const { result } = renderHook(() => useLocalAgent())
    await flushMicrotasks()
    expect(result.current.status).toBe('connected')

    mockTriggerAllRefetches.mockClear()
    mockFetchReject()
    for (let i = 0; i < FAILURE_THRESHOLD; i++) {
      await act(async () => { vi.advanceTimersByTime(POLL_INTERVAL) })
      await flushMicrotasks()
    }
    expect(result.current.status).toBe('disconnected')

    mockFetchOk()
    await act(async () => { vi.advanceTimersByTime(DISCONNECTED_POLL_INTERVAL) })
    await flushMicrotasks()
    await act(async () => { vi.advanceTimersByTime(DISCONNECTED_POLL_INTERVAL) })
    await flushMicrotasks()

    expect(result.current.status).toBe('connected')
    expect(mockTriggerAllRefetches).toHaveBeenCalledTimes(1)
  })

  it('resets success counter when a failure occurs between successes', async () => {
    mockFetchReject()
    const { result } = renderHook(() => useLocalAgent())
    await driveToDisconnected()
    expect(result.current.status).toBe('disconnected')

    // One success, then a failure
    mockFetchOk()
    await act(async () => { vi.advanceTimersByTime(DISCONNECTED_POLL_INTERVAL) })
    await flushMicrotasks()

    mockFetchReject()
    await act(async () => { vi.advanceTimersByTime(DISCONNECTED_POLL_INTERVAL) })
    await flushMicrotasks()

    // One more success -- should NOT reconnect (count was reset)
    mockFetchOk()
    await act(async () => { vi.advanceTimersByTime(DISCONNECTED_POLL_INTERVAL) })
    await flushMicrotasks()
    expect(result.current.status).toBe('disconnected')
  })
})
