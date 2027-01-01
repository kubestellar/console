import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import {
  useStellarSource,
  STELLAR_ACTIVITY_LIMIT,
  STELLAR_RECONNECT_BASE_MS,
  STELLAR_RECONNECT_MAX_MS,
  STELLAR_TOKEN_POLL_INTERVAL_MS,
  STELLAR_TOKEN_POLL_MAX_ATTEMPTS,
} from '../useStellarSource'
const { mockStellarApi } = vi.hoisted(() => ({
  mockStellarApi: {
    getState: vi.fn(),
    getNotifications: vi.fn(),
    getActions: vi.fn(),
    getTasks: vi.fn(),
    getWatches: vi.fn(),
    listSolves: vi.fn(),
    listActivity: vi.fn(),
    acknowledgeNotification: vi.fn(),
    investigateNotification: vi.fn(),
    resolveNotification: vi.fn(),
    dismissNotification: vi.fn(),
    approveAction: vi.fn(),
    rejectAction: vi.fn(),
    updateTaskStatus: vi.fn(),
    createTask: vi.fn(),
    resolveWatch: vi.fn(),
    dismissWatch: vi.fn(),
    snoozeWatch: vi.fn(),
    startSolve: vi.fn(),
  },
}))
vi.mock('../../services/stellar', () => ({
  stellarApi: mockStellarApi,
}))
const mockLocalStorage = {
  safeGetItem: vi.fn((key) => localStorage.getItem(key)),
  safeSetItem: vi.fn((key, value) => localStorage.setItem(key, value)),
}
vi.mock('../../lib/utils/localStorage', () => ({
  safeGetItem: (...args: unknown[]) => mockLocalStorage.safeGetItem(...args),
  safeSetItem: (...args: unknown[]) => mockLocalStorage.safeSetItem(...args),
}))
let eventSourceInstances: MockEventSource[] = []
class MockEventSource {
  url: string
  options: EventSourceInit | undefined
  onopen: ((e: Event) => void) | null = null
  onerror: ((e: Event) => void) | null = null
  readyState: number = 0
  close = vi.fn()
  _listeners: Record<string, EventListener[]> = {}
  constructor(url: string, options?: EventSourceInit) {
    this.url = url
    this.options = options
    eventSourceInstances.push(this)
  }
  addEventListener = vi.fn().mockImplementation((event: string, handler: EventListener) => {
    this._listeners[event] = this._listeners[event] || []
    this._listeners[event].push(handler)
  })
  removeEventListener = vi.fn()
  _triggerOpen() {
    this.readyState = 1
    if (this.onopen) this.onopen(new Event('open'))
  }
  _triggerError() {
    this.readyState = 2
    if (this.onerror) this.onerror(new Event('error'))
  }
  _triggerEvent(name: string, data: unknown) {
    const handlers = this._listeners[name] || []
    handlers.forEach((h) => h(new MessageEvent(name, { data: JSON.stringify(data) })))
  }
}
beforeEach(() => {
  eventSourceInstances = []
  vi.useRealTimers()
  vi.stubGlobal('EventSource', MockEventSource)
  vi.stubGlobal('crypto', {
    randomUUID: () => 'mock-random-uuid',
  })
  mockStellarApi.getState.mockResolvedValue({
    clustersWatching: [],
    unreadCount: 0,
    pendingActionCount: 0,
  })
  mockStellarApi.getNotifications.mockResolvedValue([])
  mockStellarApi.getActions.mockResolvedValue([])
  mockStellarApi.getTasks.mockResolvedValue([])
  mockStellarApi.getWatches.mockResolvedValue([])
  mockStellarApi.listSolves.mockResolvedValue([])
  mockStellarApi.listActivity.mockResolvedValue([])
  mockStellarApi.acknowledgeNotification.mockResolvedValue(undefined)
  mockStellarApi.investigateNotification.mockResolvedValue({ id: 'n1', status: 'investigating' })
  mockStellarApi.resolveNotification.mockResolvedValue({ id: 'n1', status: 'resolved' })
  mockStellarApi.dismissNotification.mockResolvedValue({ id: 'n1', status: 'dismissed' })
  mockStellarApi.startSolve.mockResolvedValue({ solveId: 's1', status: 'running' })
  // Reset to the default pass-through implementation before every test so that
  // a test which overrides safeGetItem (e.g. Token polling) cannot leak its
  // mocked return value into later tests in this file.
  mockLocalStorage.safeGetItem.mockImplementation((key) => localStorage.getItem(key))
  mockLocalStorage.safeSetItem.mockImplementation((key, value) => localStorage.setItem(key, value))
  localStorage.setItem('token', 'test-token')
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
  vi.restoreAllMocks()
})
describe('useStellarSource — EventSource lifecycle', () => {
  it('connects to EventSource on mount and sets up message handler', async () => {
    renderHook(() => useStellarSource())
    await waitFor(() => {
      expect(eventSourceInstances).toHaveLength(1)
    })
    expect(eventSourceInstances[0].url).toBe('/api/stellar/stream')
  })
  it('closes EventSource on unmount without leaving open handles', async () => {
    const { unmount } = renderHook(() => useStellarSource())
    await waitFor(() => {
      expect(eventSourceInstances).toHaveLength(1)
    })
    const es = eventSourceInstances[0]
    unmount()
    expect(es.close).toHaveBeenCalledTimes(1)
  })
  it('reconnects with exponential backoff after connection error', async () => {
    vi.useFakeTimers()
    renderHook(() => useStellarSource())
    await vi.runOnlyPendingTimersAsync()
    expect(eventSourceInstances).toHaveLength(1)
    const es1 = eventSourceInstances[0]
    await act(async () => {
      es1._triggerError()
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STELLAR_RECONNECT_BASE_MS)
    })
    expect(eventSourceInstances).toHaveLength(2)
  })
  it('reconnect delay doubles on repeated failures up to STELLAR_RECONNECT_MAX_MS cap', async () => {
    vi.useFakeTimers()
    renderHook(() => useStellarSource())
    await vi.runOnlyPendingTimersAsync()
    expect(eventSourceInstances).toHaveLength(1)
    await act(async () => { eventSourceInstances[0]._triggerError() })
    await act(async () => { await vi.advanceTimersByTimeAsync(STELLAR_RECONNECT_BASE_MS) })
    expect(eventSourceInstances).toHaveLength(2)
    await act(async () => { eventSourceInstances[1]._triggerError() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(eventSourceInstances).toHaveLength(2) // not reconnected yet
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(eventSourceInstances).toHaveLength(3) // reconnected at 2000ms total
    await act(async () => { eventSourceInstances[2]._triggerError() })
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(eventSourceInstances).toHaveLength(4)
    await act(async () => { eventSourceInstances[3]._triggerError() })
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
    expect(eventSourceInstances).toHaveLength(5)
    await act(async () => { eventSourceInstances[4]._triggerError() })
    await act(async () => { await vi.advanceTimersByTimeAsync(16000) })
    expect(eventSourceInstances).toHaveLength(6)
    await act(async () => { eventSourceInstances[5]._triggerError() })
    await act(async () => { await vi.advanceTimersByTimeAsync(STELLAR_RECONNECT_MAX_MS - 1000) })
    expect(eventSourceInstances).toHaveLength(6) // not reconnected yet
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(eventSourceInstances).toHaveLength(7) // capped reconnect happened at 30000ms
  })
  it('resets reconnect delay to base after successful open event', async () => {
    vi.useFakeTimers()
    renderHook(() => useStellarSource())
    await vi.runOnlyPendingTimersAsync()
    expect(eventSourceInstances).toHaveLength(1)
    await act(async () => { eventSourceInstances[0]._triggerError() })
    await act(async () => { await vi.advanceTimersByTimeAsync(STELLAR_RECONNECT_BASE_MS) })
    expect(eventSourceInstances).toHaveLength(2)
    await act(async () => {
      eventSourceInstances[1]._triggerOpen()
    })
    await act(async () => { eventSourceInstances[1]._triggerError() })
    await act(async () => { await vi.advanceTimersByTimeAsync(STELLAR_RECONNECT_BASE_MS) })
    expect(eventSourceInstances).toHaveLength(3)
  })
})
describe('useStellarSource — Token polling', () => {
  it('waits for auth token before opening EventSource connection', async () => {
    vi.useFakeTimers()
    localStorage.clear()
    let attempts = 0
    // hasStellarAuthCredentials() reads via safeGetItem (not localStorage.getItem
    // directly), so the poll-attempt counter must live in the safeGetItem mock
    // implementation itself to be advanced on every poll tick.
    mockLocalStorage.safeGetItem.mockImplementation((key) => {
      if (key === 'token') {
        attempts++
        if (attempts < STELLAR_TOKEN_POLL_MAX_ATTEMPTS) return null
        return 'valid-token'
      }
      return localStorage.getItem(key)
    })
    renderHook(() => useStellarSource())
    expect(eventSourceInstances).toHaveLength(0)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STELLAR_TOKEN_POLL_INTERVAL_MS * (STELLAR_TOKEN_POLL_MAX_ATTEMPTS - 2))
    })
    expect(eventSourceInstances).toHaveLength(0)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STELLAR_TOKEN_POLL_INTERVAL_MS * 2)
    })
    expect(eventSourceInstances).toHaveLength(1)
  })
  it('gives up polling after STELLAR_TOKEN_POLL_MAX_ATTEMPTS and does not open EventSource', async () => {
    vi.useFakeTimers()
    localStorage.clear()
    const getItemSpy = vi.spyOn(localStorage, 'getItem').mockReturnValue(null)
    mockLocalStorage.safeGetItem.mockReturnValue(null)
    renderHook(() => useStellarSource())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STELLAR_TOKEN_POLL_INTERVAL_MS * (STELLAR_TOKEN_POLL_MAX_ATTEMPTS + 5))
    })
    expect(eventSourceInstances).toHaveLength(0)
    getItemSpy.mockRestore()
  })
})
describe('useStellarSource — Initial state and SSE messages', () => {
  it('returns empty notifications, activities, solves array on initial render', () => {
    const { result } = renderHook(() => useStellarSource())
    expect(result.current.notifications).toEqual([])
    expect(result.current.activity).toEqual([])
    expect(result.current.solves).toEqual([])
  })
  it('stores an error message when the initial refresh fails', async () => {
    mockStellarApi.getState.mockRejectedValueOnce(new Error('Initial refresh failed'))
    const { result } = renderHook(() => useStellarSource())
    await waitFor(() => {
      expect(result.current.connectionError).toBe('Initial refresh failed')
    })
  })
  it('parses incoming SSE notification event and appends to state', async () => {
    const { result } = renderHook(() => useStellarSource())
    await waitFor(() => {
      expect(eventSourceInstances).toHaveLength(1)
    })
    const es = eventSourceInstances[0]
    const mockNotif = {
      id: 'n-123',
      type: 'event',
      severity: 'info',
      title: 'Alert!',
      body: 'Everything is fine',
      read: false,
      createdAt: new Date().toISOString(),
    }
    await act(async () => {
      es._triggerEvent('notification', mockNotif)
    })
    expect(result.current.notifications).toHaveLength(1)
    expect(result.current.notifications[0].id).toBe('n-123')
  })
  it('parses incoming SSE activity event and appends to state up to STELLAR_ACTIVITY_LIMIT', async () => {
    const { result } = renderHook(() => useStellarSource())
    await waitFor(() => {
      expect(eventSourceInstances).toHaveLength(1)
    })
    const es = eventSourceInstances[0]
    const act1 = { id: 'act-1', userId: 'user', ts: new Date().toISOString(), kind: 'test', title: 'Action 1', detail: '', severity: 'info' }
    const act2 = { id: 'act-2', userId: 'user', ts: new Date().toISOString(), kind: 'test', title: 'Action 2', detail: '', severity: 'info' }
    await act(async () => {
      es._triggerEvent('activity', act1)
      es._triggerEvent('activity', act2)
    })
    expect(result.current.activity).toHaveLength(2)
    expect(result.current.activity[0].id).toBe('act-2')
  })
  it('trims activity list to STELLAR_ACTIVITY_LIMIT when limit is exceeded', async () => {
    const { result } = renderHook(() => useStellarSource())
    await waitFor(() => {
      expect(eventSourceInstances).toHaveLength(1)
    })
    const es = eventSourceInstances[0]
    await act(async () => {
      for (let i = 0; i < STELLAR_ACTIVITY_LIMIT + 5; i++) {
        es._triggerEvent('activity', {
          id: `act-${i}`,
          userId: 'user',
          ts: new Date().toISOString(),
          kind: 'test',
          title: `Action ${i}`,
          detail: '',
          severity: 'info',
        })
      }
    })
    expect(result.current.activity).toHaveLength(STELLAR_ACTIVITY_LIMIT)
    expect(result.current.activity[0].id).toBe(`act-${STELLAR_ACTIVITY_LIMIT + 4}`)
  })
  it('does not open EventSource if unmounted while initial refreshState is pending', async () => {
    vi.useFakeTimers()
    // Clear token so waitForToken() polls asynchronously, letting us reach refreshState()
    localStorage.clear()
    // Use a mutable flag to control token availability synchronously
    // (safeGetItem is synchronous; returning a Promise breaks hasStellarAuthCredentials)
    let tokenAvailable = false
    mockLocalStorage.safeGetItem.mockImplementation((key) => {
      if (key === 'token') {
        return tokenAvailable ? 'test-token' : null
      }
      return localStorage.getItem(key)
    })

    let resolveState!: (value: {
      clustersWatching: string[]
      unreadCount: number
      pendingActionCount: number
    }) => void
    mockStellarApi.getState.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveState = resolve
        }),
    )

    const { unmount } = renderHook(() => useStellarSource())

    // Advance timers to let waitForToken() poll a few times
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STELLAR_TOKEN_POLL_INTERVAL_MS * 3)
    })
    // Now provide the token so waitForToken() resolves
    tokenAvailable = true
    // The token poll is a setInterval: it only re-checks on the next tick, so
    // advance one interval to let waitForToken() observe the token and resolve,
    // letting initialize() call refreshState() and hit the pending getState().
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STELLAR_TOKEN_POLL_INTERVAL_MS)
    })
    // At this point waitForToken() has resolved, refreshState() is pending on getState()
    // Unmount now - this should set cancelled = true before refreshState() completes
    unmount()

    // Resolve the getState promise
    await act(async () => {
      resolveState!({
        clustersWatching: [],
        unreadCount: 0,
        pendingActionCount: 0,
      })
      await Promise.resolve()
    })

    expect(eventSourceInstances).toHaveLength(0)
  })
})
