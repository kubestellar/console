import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { waitFor } from '@testing-library/react'

// Mock StorageEvent for cross-tab sync tests
if (typeof global.StorageEvent === 'undefined') {
  global.StorageEvent = class StorageEvent extends Event {
    key: string | null
    newValue: string | null
    oldValue: string | null
    url: string
    storageArea: Storage | null
    
    constructor(type: string, init?: StorageEventInit) {
      super(type, init)
      this.key = init?.key ?? null
      this.newValue = init?.newValue ?? null
      this.oldValue = init?.oldValue ?? null
      this.url = init?.url ?? ''
      this.storageArea = init?.storageArea ?? null
    }
  } as unknown as typeof StorageEvent
}

// Unmock demoMode to test the REAL implementation (setup.ts globally mocks it)
vi.unmock('../demoMode')

import {
  isDemoMode,
  isDemoToken,
  hasRealToken,
  canToggleDemoMode,
  setDemoMode,
  toggleDemoMode,
  subscribeDemoMode,
  setDemoToken,
  activatePublicDemoMode,
  getDemoMode,
  setGlobalDemoMode,
  setQuantumWorkloadAvailable,
  isQuantumForcedToDemo,
} from '../demoMode'
import { getStoredAuthToken } from '../authToken'

describe('isDemoMode', () => {
  it('returns a boolean', () => {
    expect(typeof isDemoMode()).toBe('boolean')
  })
})

describe('isDemoToken', () => {
  beforeEach(() => { localStorage.clear() })

  it('returns true when no token', async () => {
    await expect(isDemoToken()).resolves.toBe(true)
  })

  it('returns true for demo-token', async () => {
    localStorage.setItem('token', 'demo-token')
    await expect(isDemoToken()).resolves.toBe(true)
  })

  it('returns false for real token', async () => {
    localStorage.setItem('token', 'real-jwt-token')
    await expect(isDemoToken()).resolves.toBe(false)
  })

  it('returns false for a cookie-backed OAuth session with no stored token (#26028)', async () => {
    // Production OAuth keeps an HttpOnly kc_auth cookie and stores no
    // bearer token; AuthCallback.tsx marks the session with
    // STORAGE_KEY_HAS_SESSION. That session is backend-authenticated
    // (hasBackendSession accepts it), so it must not read as demo -
    // the health-check and namespace-distribution gates keyed on
    // isDemoToken() otherwise no-op on live.
    localStorage.setItem('kc-has-session', 'true')
    await expect(isDemoToken()).resolves.toBe(false)
  })

  it('returns true for the demo token even when a session marker is present', async () => {
    localStorage.setItem('kc-has-session', 'true')
    localStorage.setItem('token', 'demo-token')
    await expect(isDemoToken()).resolves.toBe(true)
  })
})

describe('hasRealToken', () => {
  beforeEach(() => { localStorage.clear() })

  it('returns false when no token', async () => {
    await expect(hasRealToken()).resolves.toBe(false)
  })

  it('returns false for demo token', async () => {
    localStorage.setItem('token', 'demo-token')
    await expect(hasRealToken()).resolves.toBe(false)
  })

  it('returns true for real token', async () => {
    localStorage.setItem('token', 'real-jwt-token')
    await expect(hasRealToken()).resolves.toBe(true)
  })
})

describe('canToggleDemoMode', () => {
  it('returns a boolean', () => {
    expect(typeof canToggleDemoMode()).toBe('boolean')
  })
})

describe('setDemoMode', () => {
  beforeEach(() => { localStorage.clear() })

  it('changes demo mode state', () => {
    const initial = isDemoMode()
    setDemoMode(!initial, true)
    expect(isDemoMode()).toBe(!initial)
    // Reset
    setDemoMode(initial, true)
  })

  it('persists to localStorage', () => {
    setDemoMode(true, true)
    expect(localStorage.getItem('kc-demo-mode')).toBe('true')
    setDemoMode(false, true)
    expect(localStorage.getItem('kc-demo-mode')).toBe('false')
  })

  it('does not change if value is same as current', () => {
    const listener = vi.fn()
    const unsub = subscribeDemoMode(listener)
    const current = isDemoMode()
    setDemoMode(current, true)
    expect(listener).not.toHaveBeenCalled()
    unsub()
  })
})

describe('toggleDemoMode', () => {
  beforeEach(() => { localStorage.clear() })

  it('flips demo mode', () => {
    const before = isDemoMode()
    toggleDemoMode()
    expect(isDemoMode()).toBe(!before)
    // Toggle back
    toggleDemoMode()
    expect(isDemoMode()).toBe(before)
  })
})

describe('subscribeDemoMode', () => {
  beforeEach(() => { localStorage.clear() })
  afterEach(() => { vi.restoreAllMocks() })

  it('calls callback when demo mode changes', () => {
    const cb = vi.fn()
    const unsub = subscribeDemoMode(cb)
    const before = isDemoMode()
    setDemoMode(!before, true)
    expect(cb).toHaveBeenCalledWith(!before)
    // Reset
    setDemoMode(before, true)
    unsub()
  })

  it('does not call callback after unsubscribe', () => {
    const cb = vi.fn()
    const unsub = subscribeDemoMode(cb)
    unsub()
    const before = isDemoMode()
    setDemoMode(!before, true)
    expect(cb).not.toHaveBeenCalled()
    // Reset
    setDemoMode(before, true)
  })

  it('supports multiple subscribers', () => {
    const cb1 = vi.fn()
    const cb2 = vi.fn()
    const unsub1 = subscribeDemoMode(cb1)
    const unsub2 = subscribeDemoMode(cb2)
    const before = isDemoMode()
    setDemoMode(!before, true)
    expect(cb1).toHaveBeenCalled()
    expect(cb2).toHaveBeenCalled()
    setDemoMode(before, true)
    unsub1()
    unsub2()
  })
})

describe('setDemoToken', () => {
  beforeEach(() => { localStorage.clear() })

  it('stores demo-token in auth storage', async () => {
    setDemoToken()
    await waitFor(async () => expect(await getStoredAuthToken()).toBe('demo-token'))
  })
})

describe('activatePublicDemoMode', () => {
  beforeEach(() => {
    localStorage.clear()
    setDemoMode(false, true)
  })

  it('seeds anonymous visitors with demo auth state', async () => {
    localStorage.setItem('kc-user-cache', JSON.stringify({ id: 'cached-user' }))
    localStorage.setItem('kc-has-session', 'true')

    activatePublicDemoMode()

    expect(localStorage.getItem('kc-demo-mode')).toBe('true')
    expect(localStorage.getItem('demo-user-onboarded')).toBe('true')
    await waitFor(async () => expect(await getStoredAuthToken()).toBe('demo-token'))
    expect(localStorage.getItem('kc-user-cache')).toBeNull()
    expect(localStorage.getItem('kc-has-session')).toBeNull()
  })

  it('preserves real auth tokens while enabling demo mode', async () => {
    localStorage.setItem('token', 'real-jwt-token')
    localStorage.setItem('kc-user-cache', JSON.stringify({ id: 'real-user' }))

    activatePublicDemoMode()

    expect(localStorage.getItem('kc-demo-mode')).toBe('true')
    expect(localStorage.getItem('demo-user-onboarded')).toBe('true')
    expect(await getStoredAuthToken()).toBe('real-jwt-token')
    expect(localStorage.getItem('kc-user-cache')).toBe(JSON.stringify({ id: 'real-user' }))
  })
})

describe('legacy exports', () => {
  it('getDemoMode is same as isDemoMode', () => {
    expect(getDemoMode).toBe(isDemoMode)
  })

  it('setGlobalDemoMode is same as setDemoMode', () => {
    expect(setGlobalDemoMode).toBe(setDemoMode)
  })
})

// ── GPU cache cleanup on init (lines 82-92 in source) ──

describe('GPU cache cleanup on init', () => {
  // These paths run at module-load time, so we must reset modules and re-import
  const GPU_CACHE_KEY = 'kubestellar-gpu-cache'
  const DEMO_MODE_KEY = 'kc-demo-mode'

  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  it('removes GPU cache when demo mode is off and cache contains demo cluster names', async () => {
    // Set up: demo mode off, GPU cache containing demo data
    localStorage.setItem(DEMO_MODE_KEY, 'false')
    localStorage.setItem(GPU_CACHE_KEY, JSON.stringify({
      nodes: [
        { cluster: 'vllm-gpu-cluster', gpu: 'A100', count: 2 },
        { cluster: 'gke-staging', gpu: 'V100', count: 1 },
      ],
    }))

    // Re-import so module init re-runs
    await import('../demoMode?fresh=gpu-cleanup-demo')

    // GPU cache should be removed
    expect(localStorage.getItem(GPU_CACHE_KEY)).toBeNull()
  })

  it('does not remove GPU cache when cache contains only real cluster names', async () => {
    localStorage.setItem(DEMO_MODE_KEY, 'false')
    const realData = JSON.stringify({
      nodes: [{ cluster: 'my-prod-cluster', gpu: 'A100', count: 4 }],
    })
    localStorage.setItem(GPU_CACHE_KEY, realData)

    await import('../demoMode?fresh=gpu-cleanup-real')

    // GPU cache should still be there
    expect(localStorage.getItem(GPU_CACHE_KEY)).toBe(realData)
  })

  it('does not remove GPU cache when demo mode is on', async () => {
    localStorage.setItem(DEMO_MODE_KEY, 'true')
    const demoData = JSON.stringify({
      nodes: [{ cluster: 'vllm-gpu-cluster', gpu: 'A100', count: 2 }],
    })
    localStorage.setItem(GPU_CACHE_KEY, demoData)

    await import('../demoMode?fresh=gpu-cleanup-on')

    // GPU cache should remain since demo mode is on
    expect(localStorage.getItem(GPU_CACHE_KEY)).toBe(demoData)
  })

  it('handles corrupt GPU cache JSON without throwing', async () => {
    localStorage.setItem(DEMO_MODE_KEY, 'false')
    localStorage.setItem(GPU_CACHE_KEY, 'invalid-json{{{')

    // Should not throw
    await expect(import('../demoMode?fresh=gpu-cleanup-corrupt')).resolves.toBeDefined()
  })

  it('module init does not throw when localStorage.getItem is denied (#25968)', async () => {
    // Private browsing / sandboxed iframe / strict site-data settings make
    // localStorage.getItem throw. The module-scope init read used to be
    // unguarded, so the import itself (and therefore the whole pre-render
    // bootstrap chain: main.tsx → lib/analytics → demoMode) crashed and
    // left the app on the permanent BootstrapLoadingScreen.
    const originalGetItem = Storage.prototype.getItem
    Storage.prototype.getItem = vi.fn(() => { throw new Error('SecurityError') })
    try {
      // Fresh module re-evaluation runs the init block with storage denied.
      await expect(import('../demoMode?fresh=storage-denied')).resolves.toBeDefined()
    } finally {
      Storage.prototype.getItem = originalGetItem
    }
  })
})

// ── Cross-tab storage event handler (lines 99-107 in source) ──

describe('cross-tab storage event sync', () => {
  const DEMO_MODE_KEY = 'kc-demo-mode'

  beforeEach(() => {
    localStorage.clear()
    setDemoMode(false, true)
  })

  afterEach(() => {
    setDemoMode(false, true)
    vi.restoreAllMocks()
  })

  it('updates globalDemoMode when storage event fires with new demo mode value', () => {
    // subscribeDemoMode lets us observe globalDemoMode changes
    let capturedValue: boolean | null = null
    const unsub = subscribeDemoMode((val) => { capturedValue = val })

    // Simulate another tab setting demo mode to true via storage event
    window.dispatchEvent(new StorageEvent('storage', {
      key: DEMO_MODE_KEY,
      newValue: 'true',
    }))
    expect(capturedValue).toBe(true)
    unsub()
  })

  it('does not re-notify when storage event value matches current globalDemoMode', () => {
    // Set globalDemoMode to true first
    setDemoMode(true, true)

    let callCount = 0
    const unsub = subscribeDemoMode(() => { callCount++ })

    // Fire storage event with same value
    window.dispatchEvent(new StorageEvent('storage', {
      key: DEMO_MODE_KEY,
      newValue: 'true',
    }))
    expect(callCount).toBe(0)
    unsub()
  })

  it('ignores storage events for unrelated keys', () => {
    let capturedValue: boolean | null = null
    const unsub = subscribeDemoMode((val) => { capturedValue = val })

    window.dispatchEvent(new StorageEvent('storage', {
      key: 'some-other-key',
      newValue: 'true',
    }))

    expect(capturedValue).toBeNull()
    unsub()
  })
})

// ── setQuantumWorkloadAvailable must NOT touch global demo mode ──

describe('setQuantumWorkloadAvailable', () => {
  beforeEach(() => {
    localStorage.clear()
    setDemoMode(false, true)
    setQuantumWorkloadAvailable(true)
  })

  it('setting available=false does not enable global demo mode', () => {
    setQuantumWorkloadAvailable(false)
    expect(isDemoMode()).toBe(false)
  })

  it('setting available=true does not disable global demo mode', () => {
    setDemoMode(true, true)
    setQuantumWorkloadAvailable(true)
    expect(isDemoMode()).toBe(true)
  })

  it('isQuantumForcedToDemo returns true when workload unavailable', () => {
    setQuantumWorkloadAvailable(false)
    expect(isQuantumForcedToDemo()).toBe(true)
  })

  it('isQuantumForcedToDemo returns false when workload available', () => {
    setQuantumWorkloadAvailable(true)
    expect(isQuantumForcedToDemo()).toBe(false)
  })

  it('global demo mode and quantum demo mode are independent', () => {
    setQuantumWorkloadAvailable(false)
    expect(isDemoMode()).toBe(false)
    expect(isQuantumForcedToDemo()).toBe(true)

    setDemoMode(true, true)
    setQuantumWorkloadAvailable(true)
    expect(isDemoMode()).toBe(true)
    expect(isQuantumForcedToDemo()).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Storage-denied regression arms (#26387): localStorage throws in private /
// incognito mode, on quota exceeded, and in sandboxed iframes. setDemoMode and
// activatePublicDemoMode sit on the session/bootstrap chain and must degrade
// (skip the manual-toggle check, drop the write, keep the in-memory state)
// instead of crashing the caller.
// ---------------------------------------------------------------------------
describe('storage-denied behaviour (#26387)', () => {
  beforeEach(() => { localStorage.clear() })

  afterEach(() => { vi.restoreAllMocks() })

  it('setDemoMode does not throw when localStorage is denied', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => { throw new DOMException('SecurityError') })
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => { throw new DOMException('QuotaExceededError') })

    expect(() => setDemoMode(true, true)).not.toThrow()
    expect(getDemoMode()).toBe(true)

    getItem.mockRestore()
    setItem.mockRestore()
  })

  it('activatePublicDemoMode does not throw when localStorage is denied', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => { throw new DOMException('QuotaExceededError') })
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem')
      .mockImplementation(() => { throw new DOMException('SecurityError') })

    expect(() => activatePublicDemoMode()).not.toThrow()
    // The in-memory demo mode still flipped on for this session.
    expect(getDemoMode()).toBe(true)

    setItem.mockRestore()
    removeItem.mockRestore()
  })
})
