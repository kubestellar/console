/**
 * Tests for useLocalAgent hook and the AgentManager singleton.
 *
 * Part 3 of the split (refresh, events and singleton sharing):
 * immediate refresh checks, install instructions, connection event
 * tracking, health updates while connected, the isChecking overlap
 * guard, and multiple subscribers sharing the singleton.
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

const POLL_INTERVAL = 5_000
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

describe('useLocalAgent (refresh, events and singleton)', () => {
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
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })


  // =========================================================================
  // 10. refresh() triggers an immediate health check
  // =========================================================================

  it('refresh() triggers an immediate health check', async () => {
    mockFetchOk()
    const { result } = renderHook(() => useLocalAgent())
    await flushMicrotasks()

    const callsBefore = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.length

    await act(async () => { result.current.refresh() })
    await flushMicrotasks()

    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(callsBefore)
  })

  // =========================================================================
  // 11. Install instructions
  // =========================================================================

  it('provides install instructions with Homebrew, source, and Linuxbrew options', () => {
    mockFetchHang()
    const { result } = renderHook(() => useLocalAgent())

    const { installInstructions } = result.current
    expect(installInstructions.title).toBe('Install Local Agent')
    expect(installInstructions.steps).toHaveLength(3)
    expect(installInstructions.steps[0].title).toContain('Homebrew')
    expect(installInstructions.steps[1].title).toContain('source')
    expect(installInstructions.steps[2].title).toContain('Linuxbrew')
    expect(installInstructions.benefits).toHaveLength(3)
    expect(installInstructions.benefits[0]).toContain('kubeconfig')
  })

  // =========================================================================
  // 12. Connection events tracking
  // =========================================================================

  it('records connection events during lifecycle transitions', async () => {
    mockFetchOk()
    const { result } = renderHook(() => useLocalAgent())
    await flushMicrotasks()

    // Should have at least: 'connecting' event + 'connected' event
    expect(result.current.connectionEvents.length).toBeGreaterThanOrEqual(2)

    // Most recent event should be 'connected'
    const latest = result.current.connectionEvents[0]
    expect(latest.type).toBe('connected')
    expect(latest.message).toContain('Connected to local agent')
    expect(latest.timestamp).toBeInstanceOf(Date)
  })

  it('records error event when transitioning from connecting to disconnected', async () => {
    mockFetchReject()
    const { result } = renderHook(() => useLocalAgent())
    await driveToDisconnected()

    const errorEvent = result.current.connectionEvents.find(e => e.type === 'error')
    expect(errorEvent).toBeDefined()
    expect(errorEvent!.message).toContain('Failed to connect')
  })

  // =========================================================================
  // 13. Health data updates while connected
  // =========================================================================

  it('updates health data on subsequent successful polls without re-emitting connect analytics', async () => {
    mockFetchOk()
    const { result } = renderHook(() => useLocalAgent())
    await flushMicrotasks()
    expect(result.current.health?.clusters).toBe(2)

    mockEmitAgentConnected.mockClear()

    // Return updated health data
    const updatedHealth = { ...healthData, clusters: 5 }
    mockFetchOk(updatedHealth)
    await act(async () => { vi.advanceTimersByTime(POLL_INTERVAL) })
    await flushMicrotasks()

    expect(result.current.health?.clusters).toBe(5)
    // Should NOT emit connect analytics again (already connected)
    expect(mockEmitAgentConnected).not.toHaveBeenCalled()
  })

  // =========================================================================
  // 14. isChecking guard prevents overlapping requests
  // =========================================================================

  it('skips overlapping health checks (isChecking guard)', async () => {
    // Make fetch hang so the first check never completes
    mockFetchHang()
    renderHook(() => useLocalAgent())

    // The initial checkAgent is in progress (hung). Advance timer to trigger another poll.
    await act(async () => { vi.advanceTimersByTime(POLL_INTERVAL) })
    await flushMicrotasks()

    // Only one fetch call should have been made (second was skipped)
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1)
  })

  // =========================================================================
  // 15. Multiple subscribers share the singleton
  // =========================================================================

  it('shares state across multiple hook instances (singleton)', async () => {
    mockFetchOk()
    const { result: result1 } = renderHook(() => useLocalAgent())
    const { result: result2 } = renderHook(() => useLocalAgent())
    await flushMicrotasks()

    expect(result1.current.status).toBe('connected')
    expect(result2.current.status).toBe('connected')
    expect(result1.current.health).toEqual(result2.current.health)
  })
})
