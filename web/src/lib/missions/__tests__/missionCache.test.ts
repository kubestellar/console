import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  computeClusterFingerprint,
  getCachedRecommendations,
  setCachedRecommendations,
  resetRecommendationCache,
  resetMissionCache,
  missionCache,
  MISSION_CACHE_STORAGE_KEY,
  isQuotaExceededError,
  getMissionCacheKey,
  recordMissionAccess,
  persistCacheToStorage,
  restoreCacheFromStorage,
  fetchMissionContent,
  lastPersistError,
} from '../missionCache'
import { logger } from '../../logger'
import type { ClusterContext } from '../clusterContext'
import type { MissionExport, MissionMatch } from '../types'

describe('computeClusterFingerprint', () => {
  it('returns stable sentinel for null context', () => {
    const result = computeClusterFingerprint(null)
    expect(result).toBe('__no_cluster__')
  })

  it('produces deterministic output for same input', () => {
    const ctx: ClusterContext = {
      name: 'prod-1',
      provider: 'eks',
      version: '1.28',
      resources: ['pods', 'deployments'],
      issues: ['high-cpu'],
      labels: { env: 'prod', region: 'us-east-1' },
    }
    const a = computeClusterFingerprint(ctx)
    const b = computeClusterFingerprint(ctx)
    expect(a).toBe(b)
  })

  it('is stable regardless of array order', () => {
    const ctx1: ClusterContext = {
      name: 'test',
      resources: ['b', 'a', 'c'],
      issues: ['z', 'a'],
      labels: { x: '1', a: '2' },
    }
    const ctx2: ClusterContext = {
      name: 'test',
      resources: ['c', 'a', 'b'],
      issues: ['a', 'z'],
      labels: { a: '2', x: '1' },
    }
    expect(computeClusterFingerprint(ctx1)).toBe(computeClusterFingerprint(ctx2))
  })

  it('produces different fingerprints for different clusters', () => {
    const ctx1: ClusterContext = { name: 'a', resources: [], issues: [], labels: {} }
    const ctx2: ClusterContext = { name: 'b', resources: [], issues: [], labels: {} }
    expect(computeClusterFingerprint(ctx1)).not.toBe(computeClusterFingerprint(ctx2))
  })

  it('includes provider and version in fingerprint', () => {
    const base: ClusterContext = { name: 'x', resources: [], issues: [], labels: {} }
    const withProvider: ClusterContext = { ...base, provider: 'gke' }
    const withVersion: ClusterContext = { ...base, version: '1.29' }
    expect(computeClusterFingerprint(base)).not.toBe(computeClusterFingerprint(withProvider))
    expect(computeClusterFingerprint(base)).not.toBe(computeClusterFingerprint(withVersion))
  })
})

describe('recommendation cache', () => {
  const mockCtx: ClusterContext = {
    name: 'test-cluster',
    resources: ['pods'],
    issues: [],
    labels: {},
  }

  const mockRecommendations: MissionMatch[] = [
    { mission: { name: 'test-mission' } as MissionMatch['mission'], score: 0.9, matchPercent: 90, matchReasons: ['match'] },
  ]

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'))
    resetRecommendationCache()
    resetMissionCache()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns null when no cache exists', () => {
    expect(getCachedRecommendations(mockCtx)).toBeNull()
  })

  it('returns cached recommendations on valid hit', () => {
    setCachedRecommendations(mockRecommendations, mockCtx)
    const result = getCachedRecommendations(mockCtx)
    expect(result).toEqual(mockRecommendations)
  })

  it('invalidates cache after TTL expires', () => {
    setCachedRecommendations(mockRecommendations, mockCtx)
    // Advance past 10-minute TTL
    vi.advanceTimersByTime(10 * 60 * 1000 + 1)
    expect(getCachedRecommendations(mockCtx)).toBeNull()
  })

  it('invalidates cache when cluster context changes', () => {
    setCachedRecommendations(mockRecommendations, mockCtx)
    const differentCtx: ClusterContext = { ...mockCtx, name: 'other-cluster' }
    expect(getCachedRecommendations(differentCtx)).toBeNull()
  })

  it('invalidates cache when fixes count changes', () => {
    setCachedRecommendations(mockRecommendations, mockCtx)
    // Simulate new fixes arriving
    missionCache.fixes.push({ name: 'new-fix' } as MissionMatch['mission'])
    expect(getCachedRecommendations(mockCtx)).toBeNull()
  })

  it('resetRecommendationCache clears the cache', () => {
    setCachedRecommendations(mockRecommendations, mockCtx)
    resetRecommendationCache()
    expect(getCachedRecommendations(mockCtx)).toBeNull()
  })
})

const LEGACY_QUOTA_CODE = 22
const FIREFOX_QUOTA_CODE = 1014
const TEN_ENTRIES_HALF = 5
const THREE_ENTRIES_COUNT = 3
const SINGLE_QUOTA_FAIL_COUNT = 1
const DOUBLE_QUOTA_FAIL_COUNT = 2
const EXPECTED_AFTER_20_PERCENT_PRUNE_OF_10 = 8
const EXPECTED_AFTER_TWO_PRUNES_OF_10 = 6
const EXPECTED_AFTER_MIN_PRUNE_OF_3 = 2
const EXPECTED_SINGLE_RETRY_CALLS = 2
const EXPECTED_TWO_RETRY_CALLS = 3
const EXPECTED_PERSISTENT_QUOTA_CALLS = 6
const EXPECTED_QUOTA_THEN_SUCCESS_CALLS = 2
const PRIVATE_BROWSING_QUOTA_MSG = 'private browsing'
const PRIVATE_BROWSING_QUOTA_NAME = 'QuotaExceededError'

function createMission(
  name: string,
  missionClass: 'install' | 'fixer',
  updatedAt?: string,
): MissionExport {
  return {
    version: 'kc-mission-v1',
    name,
    title: `Title ${name}`,
    description: `Description for ${name}`,
    type: 'custom',
    tags: [],
    missionClass,
    steps: [],
    metadata: {
      source: `fixes/${missionClass}/${name}.json`,
      updatedAt,
    },
  }
}

function resetCacheStateOnly(): void {
  missionCache.installers = []
  missionCache.fixes = []
  missionCache.installersDone = false
  missionCache.fixesDone = false
  missionCache.installersFetching = false
  missionCache.fixesFetching = false
  missionCache.fetchedAt = Date.now()
  missionCache.fetchError = null
  lastPersistError.reset()
  localStorage.clear()
}

describe('isQuotaExceededError', () => {
  it('detects DOMException with QuotaExceededError name', () => {
    expect(isQuotaExceededError(new DOMException('quota exceeded', 'QuotaExceededError'))).toBe(true)
  })

  it('detects DOMException with NS_ERROR_DOM_QUOTA_REACHED name', () => {
    expect(isQuotaExceededError(new DOMException('quota reached', 'NS_ERROR_DOM_QUOTA_REACHED'))).toBe(true)
  })

  it('detects legacy quota error codes 22 and 1014', () => {
    expect(isQuotaExceededError({ name: 'LegacyError', code: LEGACY_QUOTA_CODE })).toBe(true)
    expect(isQuotaExceededError({ name: 'LegacyFirefoxError', code: FIREFOX_QUOTA_CODE })).toBe(true)
  })

  it('detects generic Error instances named QuotaExceededError', () => {
    const err = new Error('Storage full')
    err.name = 'QuotaExceededError'
    expect(isQuotaExceededError(err)).toBe(true)
  })

  it('returns false for non-quota errors and non-objects', () => {
    expect(isQuotaExceededError(new DOMException('denied', 'SecurityError'))).toBe(false)
    expect(isQuotaExceededError(new Error('network failure'))).toBe(false)
    expect(isQuotaExceededError(null)).toBe(false)
    expect(isQuotaExceededError('QuotaExceededError')).toBe(false)
  })
})

describe('persistCacheToStorage quota-exceeded LRU eviction', () => {
  beforeEach(() => {
    resetCacheStateOnly()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('prunes the oldest 20% cached entries on QuotaExceededError and succeeds on retry', () => {
    const installers: MissionExport[] = []
    const fixes: MissionExport[] = []
    for (let i = 0; i < TEN_ENTRIES_HALF; i++) {
      const installerDay = String(i * 2 + 1).padStart(2, '0')
      const fixDay = String(i * 2 + 2).padStart(2, '0')
      installers.push(createMission(`installer-${i}`, 'install', `2026-01-${installerDay}T00:00:00Z`))
      fixes.push(createMission(`fix-${i}`, 'fixer', `2026-01-${fixDay}T00:00:00Z`))
    }
    missionCache.installers = installers
    missionCache.fixes = fixes
    missionCache.fetchedAt = Date.now()

    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const originalSetItem = localStorage.setItem.bind(localStorage)
    let failRemaining = SINGLE_QUOTA_FAIL_COUNT
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === MISSION_CACHE_STORAGE_KEY && failRemaining > 0) {
        failRemaining--
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      return originalSetItem(key, value)
    })

    const persisted = persistCacheToStorage()

    expect(persisted).toBe(true)
    expect(setItemSpy).toHaveBeenCalledTimes(EXPECTED_SINGLE_RETRY_CALLS)
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('pruned 2 oldest cached mission entries'))

    const stored = JSON.parse(localStorage.getItem(MISSION_CACHE_STORAGE_KEY) || '{}') as {
      installers: MissionExport[]
      fixes: MissionExport[]
    }
    expect(stored.installers.length + stored.fixes.length).toBe(EXPECTED_AFTER_20_PERCENT_PRUNE_OF_10)
    // Oldest two entries (Jan 01 installer-0 and Jan 02 fix-0) were evicted
    expect(stored.installers.map(m => m.name)).not.toContain('installer-0')
    expect(stored.fixes.map(m => m.name)).not.toContain('fix-0')
    // Newest entries remain intact
    expect(stored.installers.map(m => m.name)).toContain('installer-4')
    expect(stored.fixes.map(m => m.name)).toContain('fix-4')

    // Verify restored cache matches persisted subset cleanly
    missionCache.installers = []
    missionCache.fixes = []
    expect(restoreCacheFromStorage()).toBe(true)
    expect(missionCache.installers.length + missionCache.fixes.length).toBe(EXPECTED_AFTER_20_PERCENT_PRUNE_OF_10)
  })

  it('prunes at least 1 entry when 20% of cached entries is less than 1', () => {
    missionCache.fixes = Array.from({ length: THREE_ENTRIES_COUNT }, (_, idx) =>
      createMission(`fix-${idx}`, 'fixer', `2026-01-0${idx + 1}T00:00:00Z`),
    )
    missionCache.fetchedAt = Date.now()

    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const originalSetItem = localStorage.setItem.bind(localStorage)
    let failRemaining = SINGLE_QUOTA_FAIL_COUNT
    vi.spyOn(localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === MISSION_CACHE_STORAGE_KEY && failRemaining > 0) {
        failRemaining--
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      return originalSetItem(key, value)
    })

    expect(persistCacheToStorage()).toBe(true)
    const stored = JSON.parse(localStorage.getItem(MISSION_CACHE_STORAGE_KEY) || '{}') as {
      fixes: MissionExport[]
    }
    expect(stored.fixes).toHaveLength(EXPECTED_AFTER_MIN_PRUNE_OF_3)
    expect(stored.fixes.map(m => m.name)).toEqual(['fix-1', 'fix-2'])
  })

  it('preserves recently accessed (LRU) entries and the newly saved protected entry while evicting oldest', async () => {
    const oldestButRecentlyUsed = createMission('fix-oldest-used', 'fixer', '2026-01-01T00:00:00Z')
    const secondOldestUnused = createMission('fix-second-oldest', 'fixer', '2026-01-02T00:00:00Z')
    const midEntry = createMission('fix-mid', 'fixer', '2026-01-03T00:00:00Z')
    const newestEntry = createMission('fix-newest', 'fixer', '2026-01-04T00:00:00Z')
    const newlySavedNoTimestamp = createMission('fix-just-saved', 'fixer')

    missionCache.fixes = [
      oldestButRecentlyUsed,
      secondOldestUnused,
      midEntry,
      newestEntry,
      newlySavedNoTimestamp,
    ]
    missionCache.fetchedAt = Date.now()

    // Touch oldest entry via fetchMissionContent (fallback to index data with mocked fetch)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }))
    await fetchMissionContent(oldestButRecentlyUsed)
    recordMissionAccess(oldestButRecentlyUsed, Date.parse('2026-02-01T00:00:00Z'))
    recordMissionAccess(secondOldestUnused, Date.parse('2026-01-02T00:00:00Z'))

    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const originalSetItem = localStorage.setItem.bind(localStorage)
    let failRemaining = SINGLE_QUOTA_FAIL_COUNT
    vi.spyOn(localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === MISSION_CACHE_STORAGE_KEY && failRemaining > 0) {
        failRemaining--
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      return originalSetItem(key, value)
    })

    const protectedKey = getMissionCacheKey(newlySavedNoTimestamp)
    expect(persistCacheToStorage(protectedKey)).toBe(true)

    const stored = JSON.parse(localStorage.getItem(MISSION_CACHE_STORAGE_KEY) || '{}') as {
      fixes: MissionExport[]
      accessTimestamps?: Record<string, number>
    }
    const storedNames = stored.fixes.map(m => m.name)
    // Protected newly saved entry and recently accessed entry are preserved
    expect(storedNames).toContain('fix-just-saved')
    expect(storedNames).toContain('fix-oldest-used')
    expect(storedNames).toContain('fix-newest')
    // Unprotected oldest entry (secondOldestUnused) is evicted
    expect(storedNames).not.toContain('fix-second-oldest')
    // Persisted accessTimestamps drops evicted key while keeping surviving key
    expect(stored.accessTimestamps?.[getMissionCacheKey(oldestButRecentlyUsed)]).toBe(Date.parse('2026-02-01T00:00:00Z'))
    expect(stored.accessTimestamps?.[getMissionCacheKey(secondOldestUnused)]).toBeUndefined()
  })

  it('retries multiple eviction passes when quota remains exceeded across retries', () => {
    missionCache.fixes = Array.from({ length: TEN_ENTRIES_HALF * 2 }, (_, idx) => {
      const day = String(idx + 1).padStart(2, '0')
      return createMission(`fix-${idx}`, 'fixer', `2026-01-${day}T00:00:00Z`)
    })
    missionCache.fetchedAt = Date.now()

    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const originalSetItem = localStorage.setItem.bind(localStorage)
    let failRemaining = DOUBLE_QUOTA_FAIL_COUNT
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === MISSION_CACHE_STORAGE_KEY && failRemaining > 0) {
        failRemaining--
        throw new DOMException('Quota exceeded', 'NS_ERROR_DOM_QUOTA_REACHED')
      }
      return originalSetItem(key, value)
    })

    expect(persistCacheToStorage()).toBe(true)
    expect(setItemSpy).toHaveBeenCalledTimes(EXPECTED_TWO_RETRY_CALLS)

    const stored = JSON.parse(localStorage.getItem(MISSION_CACHE_STORAGE_KEY) || '{}') as {
      fixes: MissionExport[]
    }
    expect(stored.fixes).toHaveLength(EXPECTED_AFTER_TWO_PRUNES_OF_10)
    expect(stored.fixes.map(m => m.name)).toEqual(['fix-4', 'fix-5', 'fix-6', 'fix-7', 'fix-8', 'fix-9'])
  })

  it('clears stale persisted cache and logs cleanly when quota remains exceeded after all retries', () => {
    localStorage.setItem(MISSION_CACHE_STORAGE_KEY, JSON.stringify({ stale: true }))
    missionCache.fixes = Array.from({ length: TEN_ENTRIES_HALF * 2 }, (_, idx) => {
      const day = String(idx + 1).padStart(2, '0')
      return createMission(`fix-${idx}`, 'fixer', `2026-01-${day}T00:00:00Z`)
    })
    missionCache.fetchedAt = Date.now()

    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota permanently full', 'QuotaExceededError')
    })

    expect(() => persistCacheToStorage()).not.toThrow()
    expect(persistCacheToStorage()).toBe(false)
    // 1 initial attempt + 5 retries = 6 calls per persistCacheToStorage invocation
    expect(setItemSpy).toHaveBeenCalledTimes(EXPECTED_PERSISTENT_QUOTA_CALLS * 2)
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('localStorage quota still exceeded'))
    expect(localStorage.getItem(MISSION_CACHE_STORAGE_KEY)).toBeNull()
  })

  it('does not evict or throw on non-quota storage errors and logs an error', () => {
    missionCache.fixes = [createMission('fix-1', 'fixer', '2026-01-01T00:00:00Z')]
    missionCache.fetchedAt = Date.now()

    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Access denied', 'SecurityError')
    })

    const result = persistCacheToStorage()
    expect(result).toBe(false)
    expect(setItemSpy).toHaveBeenCalledTimes(SINGLE_QUOTA_FAIL_COUNT)
    expect(errorSpy).toHaveBeenCalledWith(
      '[MissionBrowser] Failed to persist mission cache to localStorage:',
      expect.any(DOMException),
    )
  })
})

describe('persistCacheToStorage lastPersistError tracking', () => {
  beforeEach(() => {
    resetCacheStateOnly()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('sets lastPersistError on quota-exceeded initial write', () => {
    // Need multiple entries so pruning doesn't empty the cache
    missionCache.fixes = Array.from({ length: 10 }, (_, idx) =>
      createMission(`fix-${idx}`, 'fixer', `2026-01-${String(idx + 1).padStart(2, '0')}T00:00:00Z`),
    )
    missionCache.fetchedAt = Date.now()

    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const originalSetItem = localStorage.setItem.bind(localStorage)
    let failRemaining = SINGLE_QUOTA_FAIL_COUNT
    vi.spyOn(localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === MISSION_CACHE_STORAGE_KEY && failRemaining > 0) {
        failRemaining--
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      return originalSetItem(key, value)
    })

    expect(lastPersistError.value).toBeNull()
    expect(persistCacheToStorage()).toBe(true)
    // After successful retry, lastPersistError should be cleared (set to null at start of new attempt)
    expect(lastPersistError.value).toBeNull()
  })

  it('sets lastPersistError on non-quota storage error', () => {
    missionCache.fixes = [createMission('fix-1', 'fixer', '2026-01-01T00:00:00Z')]
    missionCache.fetchedAt = Date.now()

    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Access denied', 'SecurityError')
    })

    expect(lastPersistError.value).toBeNull()
    expect(persistCacheToStorage()).toBe(false)
    expect(lastPersistError.value).toBeInstanceOf(DOMException)
    expect((lastPersistError.value as DOMException).name).toBe('SecurityError')
    expect(setItemSpy).toHaveBeenCalledTimes(SINGLE_QUOTA_FAIL_COUNT)
    expect(errorSpy).toHaveBeenCalled()
  })

  it('sets lastPersistError on quota-exceeded after all retries exhausted', () => {
    localStorage.setItem(MISSION_CACHE_STORAGE_KEY, JSON.stringify({ stale: true }))
    missionCache.fixes = Array.from({ length: TEN_ENTRIES_HALF * 2 }, (_, idx) => {
      const day = String(idx + 1).padStart(2, '0')
      return createMission(`fix-${idx}`, 'fixer', `2026-01-${day}T00:00:00Z`)
    })
    missionCache.fetchedAt = Date.now()

    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota permanently full', 'QuotaExceededError')
    })

    expect(lastPersistError.value).toBeNull()
    expect(persistCacheToStorage()).toBe(false)
    expect(lastPersistError.value).toBeInstanceOf(DOMException)
    expect((lastPersistError.value as DOMException).name).toBe('QuotaExceededError')
    expect(setItemSpy).toHaveBeenCalledTimes(EXPECTED_PERSISTENT_QUOTA_CALLS)
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('localStorage quota still exceeded'))
    expect(localStorage.getItem(MISSION_CACHE_STORAGE_KEY)).toBeNull()
  })

  it('clears lastPersistError on successful persist without quota issues', () => {
    missionCache.fixes = [createMission('fix-1', 'fixer', '2026-01-01T00:00:00Z')]
    missionCache.fetchedAt = Date.now()

    // Pre-set an error to verify it gets cleared
    lastPersistError.value = new Error('previous error')

    expect(persistCacheToStorage()).toBe(true)
    expect(lastPersistError.value).toBeNull()
    expect(localStorage.getItem(MISSION_CACHE_STORAGE_KEY)).not.toBeNull()
  })

  it('handles private-browsing/Safari quota mode throwing synchronously on setItem', () => {
    // Use multiple entries so pruning doesn't immediately empty the cache
    missionCache.fixes = Array.from({ length: 10 }, (_, idx) =>
      createMission(`fix-${idx}`, 'fixer', `2026-01-${String(idx + 1).padStart(2, '0')}T00:00:00Z`),
    )
    missionCache.fetchedAt = Date.now()

    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      // Simulate private browsing mode where quota is exceeded immediately
      // DOMException code must be set via constructor options
      throw new DOMException('Quota exceeded in private browsing', PRIVATE_BROWSING_QUOTA_NAME, { code: LEGACY_QUOTA_CODE })
    })

    expect(lastPersistError.value).toBeNull()
    const result = persistCacheToStorage()
    expect(result).toBe(false)
    expect(lastPersistError.value).toBeInstanceOf(DOMException)
    expect((lastPersistError.value as DOMException).name).toBe(PRIVATE_BROWSING_QUOTA_NAME)
    // Initial attempt + 5 retries = 6 calls
    expect(setItemSpy).toHaveBeenCalledTimes(EXPECTED_PERSISTENT_QUOTA_CALLS)
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('localStorage quota still exceeded'),
    )
  })

  it('handles JSON.stringify throwing (circular reference or other serialization error)', () => {
    missionCache.fixes = [createMission('fix-1', 'fixer', '2026-01-01T00:00:00Z')]
    missionCache.fetchedAt = Date.now()

    // Create a circular reference in the mission metadata to force JSON.stringify to throw
    const circularMission = createMission('fix-circular', 'fixer', '2026-01-01T00:00:00Z')
    ;(circularMission.metadata as Record<string, unknown>).circularRef = circularMission
    missionCache.fixes = [circularMission]

    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {})

    expect(lastPersistError.value).toBeNull()
    const result = persistCacheToStorage()
    expect(result).toBe(false)
    expect(lastPersistError.value).toBeInstanceOf(Error)
    // JSON.stringify throws before setItem is called, so setItem is not invoked
    expect(setItemSpy).toHaveBeenCalledTimes(0)
    expect(errorSpy).toHaveBeenCalledWith(
      '[MissionBrowser] Failed to persist mission cache to localStorage:',
      expect.any(Error),
    )
  })
})
