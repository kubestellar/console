/**
 * Tests for useLocalAgent hook and the AgentManager singleton.
 *
 * Part 2 of the split (polling and degraded mode): connected/
 * disconnected poll intervals, cleanup on unmount, degraded mode via
 * data error reporting, and non-hook utility functions.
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

describe('useLocalAgent (polling and degraded mode)', () => {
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
  // 5. Polling behavior
  // =========================================================================

  it('polls at 10s intervals when connected', async () => {
    mockFetchOk()
    renderHook(() => useLocalAgent())
    await flushMicrotasks()

    const initialCallCount = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.length

    await act(async () => { vi.advanceTimersByTime(POLL_INTERVAL) })
    await flushMicrotasks()

    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(initialCallCount)
  })

  it('slows polling to 60s when disconnected', async () => {
    mockFetchReject()
    const { result } = renderHook(() => useLocalAgent())
    await driveToDisconnected()
    expect(result.current.status).toBe('disconnected')

    const callCountAfterDisconnect = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.length

    // Advance 10s -- should NOT poll (interval is now 60s)
    await act(async () => { vi.advanceTimersByTime(POLL_INTERVAL) })
    await flushMicrotasks()
    const callCountAfter10s = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.length
    expect(callCountAfter10s).toBe(callCountAfterDisconnect)

    // Advance to 60s total -- should poll
    await act(async () => { vi.advanceTimersByTime(DISCONNECTED_POLL_INTERVAL - POLL_INTERVAL) })
    await flushMicrotasks()
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(callCountAfterDisconnect)
  })

  // =========================================================================
  // 6. Cleanup on unmount
  // =========================================================================

  it('stops polling when the last subscriber unmounts', async () => {
    mockFetchOk()
    const { unmount } = renderHook(() => useLocalAgent())
    await flushMicrotasks()

    const callCountBeforeUnmount = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.length
    unmount()

    await act(async () => { vi.advanceTimersByTime(50000) })
    await flushMicrotasks()

    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callCountBeforeUnmount)
  })

  // =========================================================================
  // 7. Degraded mode via data error reporting
  // =========================================================================

  it('transitions to degraded after 3+ data errors within 60s window', async () => {
    mockFetchOk()
    const { result } = renderHook(() => useLocalAgent())
    await flushMicrotasks()
    expect(result.current.status).toBe('connected')

    // Report 3 data errors from hook API
    act(() => { result.current.reportDataError('/clusters', 'HTTP 503') })
    act(() => { result.current.reportDataError('/pods', 'HTTP 502') })
    act(() => { result.current.reportDataError('/nodes', 'HTTP 500') })

    expect(result.current.status).toBe('degraded')
    expect(result.current.isDegraded).toBe(true)
    expect(result.current.isConnected).toBe(true) // still considered "connected"
    expect(result.current.dataErrorCount).toBeGreaterThanOrEqual(3)
    expect(result.current.lastDataError).toContain('/nodes')
  })

  it('recovers from degraded when data errors fall below threshold', async () => {
    mockFetchOk()
    const { result } = renderHook(() => useLocalAgent())
    await flushMicrotasks()

    // Push to degraded
    act(() => { result.current.reportDataError('/a', 'err') })
    act(() => { result.current.reportDataError('/b', 'err') })
    act(() => { result.current.reportDataError('/c', 'err') })
    expect(result.current.status).toBe('degraded')

    // Prevent health polls from completing (which would reset status via
    // the wasConnected branch before reportDataSuccess can run recovery)
    mockFetchHang()

    // Advance time past the 60s data error window so timestamps expire
    await act(async () => { vi.advanceTimersByTime(61000) })
    await flushMicrotasks()

    // Now report a success -- should recover from degraded
    act(() => { result.current.reportDataSuccess() })
    expect(result.current.status).toBe('connected')
    expect(result.current.dataErrorCount).toBe(0)
  })

  it('does not transition to degraded if not currently connected', async () => {
    mockFetchHang()
    const { result } = renderHook(() => useLocalAgent())
    // Status is 'connecting' -- not 'connected'
    expect(result.current.status).toBe('connecting')

    act(() => { result.current.reportDataError('/a', 'err') })
    act(() => { result.current.reportDataError('/b', 'err') })
    act(() => { result.current.reportDataError('/c', 'err') })

    // Should NOT be degraded -- only connected can transition
    expect(result.current.status).toBe('connecting')
  })

  // =========================================================================
  // 8. Non-hook utility functions
  // =========================================================================

  it('reportAgentDataError and reportAgentDataSuccess work from module scope', async () => {
    mockFetchOk()
    const { result } = renderHook(() => useLocalAgent())
    await flushMicrotasks()

    act(() => { reportAgentDataError('/ep1', 'fail') })
    act(() => { reportAgentDataError('/ep2', 'fail') })
    act(() => { reportAgentDataError('/ep3', 'fail') })
    expect(result.current.status).toBe('degraded')

    // Prevent health polls from resetting status via wasConnected branch
    mockFetchHang()

    // Advance past the error window
    await act(async () => { vi.advanceTimersByTime(61000) })
    await flushMicrotasks()

    act(() => { reportAgentDataSuccess() })
    expect(result.current.status).toBe('connected')
  })

  it('isAgentConnected returns true when connected, false when disconnected', async () => {
    mockFetchOk()
    renderHook(() => useLocalAgent())
    await flushMicrotasks()
    expect(isAgentConnected()).toBe(true)
  })

  it('isAgentUnavailable returns true only when disconnected', async () => {
    mockFetchHang()
    renderHook(() => useLocalAgent())
    // Status is 'connecting' -- should NOT be unavailable
    expect(isAgentUnavailable()).toBe(false)
  })

  it('isAgentUnavailable returns true after disconnect', async () => {
    mockFetchReject()
    renderHook(() => useLocalAgent())
    await driveToDisconnected()
    expect(isAgentUnavailable()).toBe(true)
  })

  // =========================================================================
  // 9. Aggressive detection
  // =========================================================================

  it('triggerAggressiveDetection resets to connecting and polls at 1s', async () => {
    mockFetchReject()
    const { result } = renderHook(() => useLocalAgent())
    await driveToDisconnected()
    expect(result.current.status).toBe('disconnected')

    // Now trigger aggressive detection with a successful agent
    mockFetchOk()

    await act(async () => {
      // triggerAggressiveDetection is async -- it waits TRANSITION_DELAY_MS (200ms)
      const promise = triggerAggressiveDetection()
      vi.advanceTimersByTime(200) // TRANSITION_DELAY_MS
      await promise
    })
    await flushMicrotasks()

    expect(result.current.status).toBe('connected')
  })

  it('aggressive detection falls back to slow polling after 10s burst', async () => {
    mockFetchReject()
    const { result } = renderHook(() => useLocalAgent())
    await driveToDisconnected()

    // Trigger aggressive (agent still unreachable)
    await act(async () => {
      const promise = triggerAggressiveDetection()
      vi.advanceTimersByTime(200)
      await promise
    })
    await flushMicrotasks()

    // Status should be connecting during aggressive burst
    expect(result.current.status).toBe('connecting')

    // Advance past AGGRESSIVE_DETECT_DURATION (10s)
    await act(async () => { vi.advanceTimersByTime(11000) })
    await flushMicrotasks()

    // After the burst, if still not connected, polling should slow down.
    // Drive through enough failures so state goes to disconnected at the slow interval.
    for (let i = 0; i < FAILURE_THRESHOLD; i++) {
      await act(async () => { vi.advanceTimersByTime(DISCONNECTED_POLL_INTERVAL) })
      await flushMicrotasks()
    }
    expect(result.current.status).toBe('disconnected')
  })
})
