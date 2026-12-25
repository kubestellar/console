/**
 * Retry, unmount, export/import, error-handling, and storage-denial tests
 * for usePersistedSettings.ts (split from usePersistedSettings.test.ts, #26492).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// ---------------------------------------------------------------------------
// Mocks — must be declared before any import that transitively loads them
// ---------------------------------------------------------------------------

const mockIsAuthenticated = vi.fn(() => true)
vi.mock('../mcp/shared', () => ({
  agentFetch: (...args: unknown[]) => globalThis.fetch(...(args as [RequestInfo, RequestInit?])),
  clusterCacheRef: { clusters: [] },
  REFRESH_INTERVAL_MS: 120_000,
  CLUSTER_POLL_INTERVAL_MS: 60_000,
}))

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ isAuthenticated: mockIsAuthenticated() }),
}))

const mockCollectFromLocalStorage = vi.fn(() => ({ theme: 'dark' }))
const mockRestoreToLocalStorage = vi.fn()
const mockIsLocalStorageEmpty = vi.fn(() => false)
const mockHasNotificationConfig = vi.fn((notifications?: { slackWebhookConfigured?: boolean }) => Boolean(notifications && Object.keys(notifications).length > 0))
vi.mock('../../lib/settingsSync', () => ({
  collectFromLocalStorage: (...args: unknown[]) => mockCollectFromLocalStorage(...args),
  restoreToLocalStorage: (...args: unknown[]) => mockRestoreToLocalStorage(...args),
  isLocalStorageEmpty: (...args: unknown[]) => mockIsLocalStorageEmpty(...args),
  hasNotificationConfig: (...args: unknown[]) => mockHasNotificationConfig(...args),
  SETTINGS_CHANGED_EVENT: 'kubestellar-settings-changed',
}))

let mockIsNetlifyDeployment = false
vi.mock('../../lib/demoMode', () => ({
  get isNetlifyDeployment() { return mockIsNetlifyDeployment },
}))

vi.mock('../../lib/constants', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>
  return {
    ...actual,
    LOCAL_AGENT_HTTP_URL: 'http://127.0.0.1:8585',
  }
})

let mockIsLocalAgentSuppressed = false
vi.mock('../../lib/constants/network', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>
  return {
    ...actual,
    isLocalAgentSuppressed: () => mockIsLocalAgentSuppressed,
    FETCH_DEFAULT_TIMEOUT_MS: 10_000,
  }
})

// ---------------------------------------------------------------------------
// Global fetch mock
// ---------------------------------------------------------------------------

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

// ---------------------------------------------------------------------------
// Import the hook under test AFTER mocks are in place
// ---------------------------------------------------------------------------

import { usePersistedSettings } from '../usePersistedSettings'
import { STORAGE_KEY_PENDING_SETTINGS_SYNC } from '../../lib/constants/storage'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Resolve fetch with a JSON response */
function jsonResponse(data: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(data),
    blob: () => Promise.resolve(new Blob([JSON.stringify(data)])),
  })
}

/** Use with mockImplementation: `mockFetch.mockImplementation(rejectingFetch('msg'))` */
function rejectingFetch(message = 'Network error') {
  return () => Promise.reject(new Error(message))
}

/** Flush all pending microtasks (resolved promises) */
async function flushMicrotasks() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}

/** Advance fake timers and flush promise queue */
async function advanceAndFlush(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function resetTestState() {
  vi.useFakeTimers()
  mockFetch.mockReset()
  mockCollectFromLocalStorage.mockReturnValue({ theme: 'dark' })
  mockRestoreToLocalStorage.mockReset()
  mockIsLocalStorageEmpty.mockReturnValue(false)
  mockHasNotificationConfig.mockImplementation((notifications?: { slackWebhookConfigured?: boolean }) => Boolean(notifications && Object.keys(notifications).length > 0))
  mockIsAuthenticated.mockReturnValue(true)
  mockIsNetlifyDeployment = false
  mockIsLocalAgentSuppressed = false
  localStorage.clear()
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('usePersistedSettings sync, export/import, and errors', () => {
  beforeEach(resetTestState)

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  // ── Retry on transient failure ──────────────────────────────────────────

  it('retries once after a transient save failure then sets error', async () => {
    // Initial load succeeds
    mockFetch.mockReturnValueOnce(jsonResponse({}))
    renderHook(() => usePersistedSettings())

    await flushMicrotasks()

    // Make PUT fail both attempts
    mockFetch.mockReset()
    mockFetch.mockImplementation(rejectingFetch('network error'))

    act(() => {
      window.dispatchEvent(new Event('kubestellar-settings-changed'))
    })

    // Advance past initial debounce (1s)
    await advanceAndFlush(1100)

    // Advance past retry delay (3s)
    await advanceAndFlush(3100)

    // Two fetch attempts (initial + retry)
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('sets syncStatus to "error" after both retry attempts fail', async () => {
    mockFetch.mockReturnValueOnce(jsonResponse({}))
    const { result } = renderHook(() => usePersistedSettings())

    await flushMicrotasks()

    mockFetch.mockReset()
    mockFetch.mockImplementation(rejectingFetch('network error'))

    act(() => {
      window.dispatchEvent(new Event('kubestellar-settings-changed'))
    })

    // Advance past debounce + retry
    await advanceAndFlush(1100)
    await advanceAndFlush(3100)

    expect(result.current.syncStatus).toBe('error')
  })

  it('succeeds on first attempt without retry', async () => {
    mockFetch.mockReturnValue(jsonResponse({}))
    const { result } = renderHook(() => usePersistedSettings())

    await flushMicrotasks()

    mockFetch.mockClear()
    mockFetch.mockReturnValue(jsonResponse({}))

    act(() => {
      window.dispatchEvent(new Event('kubestellar-settings-changed'))
    })

    await advanceAndFlush(1100)

    expect(result.current.syncStatus).toBe('saved')
    // Only one fetch call (no retry needed)
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  // ── Save success updates lastSaved ──────────────────────────────────────

  it('updates lastSaved after successful save', async () => {
    mockFetch.mockReturnValue(jsonResponse({}))
    const { result } = renderHook(() => usePersistedSettings())

    await flushMicrotasks()

    mockFetch.mockClear()
    mockFetch.mockReturnValue(jsonResponse({}))

    act(() => {
      window.dispatchEvent(new Event('kubestellar-settings-changed'))
    })

    await advanceAndFlush(1100)

    expect(result.current.syncStatus).toBe('saved')
    expect(result.current.lastSaved).toBeInstanceOf(Date)
  })

  // ── Cleanup on unmount ──────────────────────────────────────────────────

  it('keeps pending sync state on unmount before debounce completes', async () => {
    mockFetch.mockReturnValue(jsonResponse({}))
    const { unmount } = renderHook(() => usePersistedSettings())

    await flushMicrotasks()

    act(() => {
      window.dispatchEvent(new Event('kubestellar-settings-changed'))
    })
    expect(localStorage.getItem(STORAGE_KEY_PENDING_SETTINGS_SYNC)).toBe('true')

    unmount()

    mockFetch.mockClear()

    await advanceAndFlush(2000)

    const putCalls = mockFetch.mock.calls.filter(
      (c) => c[1]?.method === 'PUT',
    )
    expect(putCalls).toHaveLength(0)
    expect(localStorage.getItem(STORAGE_KEY_PENDING_SETTINGS_SYNC)).toBe('true')
  })

  // ── localStorage empty but agent has no data ────────────────────────────

  it('does not restore when localStorage is empty and agent returns empty data', async () => {
    mockIsLocalStorageEmpty.mockReturnValue(true)
    mockFetch.mockReturnValue(jsonResponse({}))

    const { result } = renderHook(() => usePersistedSettings())

    await flushMicrotasks()

    expect(result.current.loaded).toBe(true)
    expect(mockRestoreToLocalStorage).not.toHaveBeenCalled()
    expect(result.current.restoredFromFile).toBe(false)
  })

  it('does not restore when localStorage is empty and agent returns null-ish fields', async () => {
    mockIsLocalStorageEmpty.mockReturnValue(true)
    mockFetch.mockReturnValue(jsonResponse({ theme: '', aiMode: '' }))

    const { result } = renderHook(() => usePersistedSettings())

    await flushMicrotasks()

    expect(mockRestoreToLocalStorage).not.toHaveBeenCalled()
    expect(result.current.restoredFromFile).toBe(false)
  })

  // ── Export settings ─────────────────────────────────────────────────────

  it('exports settings by downloading a blob', async () => {
    const mockBlob = new Blob(['{}'], { type: 'application/json' })
    mockFetch.mockReturnValue(jsonResponse({})) // initial load

    const { result } = renderHook(() => usePersistedSettings())
    await flushMicrotasks()

    // Mock the export endpoint
    mockFetch.mockReturnValueOnce(Promise.resolve({
      ok: true,
      blob: () => Promise.resolve(mockBlob),
    }))

    // Mock DOM operations
    const mockClick = vi.fn()
    const mockAppendChild = vi.spyOn(document.body, 'appendChild').mockImplementation(() => null as unknown as HTMLElement)
    const mockRemoveChild = vi.spyOn(document.body, 'removeChild').mockImplementation(() => null as unknown as HTMLElement)
    const mockCreateObjectURL = vi.fn(() => 'blob:http://test/123')
    const mockRevokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL: mockCreateObjectURL, revokeObjectURL: mockRevokeObjectURL })

    const origCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = origCreateElement(tag)
      if (tag === 'a') {
        el.click = mockClick
      }
      return el
    })

    await act(async () => {
      await result.current.exportSettings()
    })

    expect(mockFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:8585/settings/export',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(mockClick).toHaveBeenCalled()
    // safeRevokeObjectURL defers via setTimeout — advance timers to trigger it
    await vi.advanceTimersByTimeAsync(200)
    expect(mockRevokeObjectURL).toHaveBeenCalled()

    mockAppendChild.mockRestore()
    mockRemoveChild.mockRestore()
  })

  it('throws when export fails', async () => {
    mockFetch.mockReturnValue(jsonResponse({})) // initial load
    const { result } = renderHook(() => usePersistedSettings())
    await flushMicrotasks()

    mockFetch.mockReturnValueOnce(Promise.resolve({ ok: false, status: 500 }))

    await expect(
      act(async () => {
        await result.current.exportSettings()
      }),
    ).rejects.toThrow('Export failed')
  })

  // ── Import settings ─────────────────────────────────────────────────────

  it('imports settings from a file and refreshes from backend', async () => {
    mockFetch.mockReturnValue(jsonResponse({})) // initial load
    const { result } = renderHook(() => usePersistedSettings())
    await flushMicrotasks()

    // Mock import PUT then GET
    mockFetch.mockReset()
    mockFetch
      .mockReturnValueOnce(jsonResponse({})) // PUT /settings/import
      .mockReturnValueOnce(jsonResponse({ theme: 'light', aiMode: 'low' })) // GET /settings

    const file = new File(['{"theme":"light"}'], 'backup.json', { type: 'application/json' })

    await act(async () => {
      await result.current.importSettings(file)
    })

    expect(mockRestoreToLocalStorage).toHaveBeenCalledWith(
      expect.objectContaining({ theme: 'light', aiMode: 'low' }),
    )
    expect(result.current.syncStatus).toBe('saved')
    expect(result.current.lastSaved).toBeInstanceOf(Date)
  })

  it('throws when import fails on PUT', async () => {
    mockFetch.mockReturnValue(jsonResponse({})) // initial load
    const { result } = renderHook(() => usePersistedSettings())
    await flushMicrotasks()

    // Make the import PUT return non-ok (via an HTTP error response in settingsFetch)
    mockFetch.mockReset()
    mockFetch.mockReturnValueOnce(Promise.resolve({
      ok: false,
      status: 500,
      json: () => Promise.resolve({}),
    }))

    const file = new File(['bad'], 'backup.json')

    await expect(
      act(async () => {
        await result.current.importSettings(file)
      }),
    ).rejects.toThrow()
  })
})

// ---------------------------------------------------------------------------
// Storage-denied regression arm (#26389): localStorage throws in private /
// incognito mode, on quota exceeded, and in sandboxed iframes. The pending-sync
// marker (mark/clear/has) is best-effort bookkeeping; a denied storage must
// not crash the hook's load or save paths.
//
// NOTE on the technique: src/test/setup.ts REPLACES window.localStorage with
// a plain-object mock (own-property methods, no Storage.prototype in its
// chain), so a Storage.prototype.getItem spy never intercepts it. This arm
// swaps window.localStorage itself for a throwing stand-in for the duration
// of the hook's load cycle, restoring the setup.ts mock afterwards.
// ---------------------------------------------------------------------------

/** A Storage stand-in where EVERY operation throws (fully denied storage). */
function deniedLocalStorage(): {
  storage: Record<string, unknown>
  accessAttempts: () => number
} {
  let attempts = 0
  const deny = (): never => {
    attempts++
    throw new DOMException('SecurityError')
  }
  return {
    storage: {
      getItem: deny,
      setItem: deny,
      removeItem: deny,
      clear: () => {},
      key: () => null,
      get length() { return 0 },
    },
    accessAttempts: () => attempts,
  }
}

describe('usePersistedSettings under storage denial (#26389)', () => {
  beforeEach(resetTestState)

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('loads without throwing when localStorage access is denied', async () => {
    const denial = deniedLocalStorage()
    const real = window.localStorage
    try {
      Object.defineProperty(window, 'localStorage', {
        value: denial.storage,
        configurable: true,
      })
    } catch {
      Object.defineProperty(window, 'localStorage', { value: denial.storage })
    }

    // A successful agent response drives the load path past the fetch into
    // the pending-sync bookkeeping, where the denied localStorage is read
    // (hasPendingSettingsSync) and written (markPendingSettingsSync) — both
    // through the safe wrappers, so both denials must be swallowed.
    mockFetch.mockReturnValue(jsonResponse({}))

    try {
      // renderHook mounts the hook; its effect fires synchronously inside
      // act, so an unguarded localStorage access would throw here.
      const { result } = renderHook(() => usePersistedSettings())

      // The load is async (agentFetch microtasks) — flush it like every
      // other load-path test in this file does, so `loaded` is asserted
      // after the load cycle settles rather than before it starts.
      await flushMicrotasks()
      // Assert inside the try, while the denial window is still open, so
      // the read cannot race the storage restore in finally.
      expect(result.current.loaded).toBe(true)
      // The denied storage really was consulted by the load path.
      expect(denial.accessAttempts()).toBeGreaterThan(0)
    } finally {
      Object.defineProperty(window, 'localStorage', {
        value: real,
        configurable: true,
        writable: true,
      })
    }
  })
})
