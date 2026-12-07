import React from 'react'
/**
 * Branch-coverage tests for useCachedACMMScan.
 *
 * Exercises the demoScan generator, fetchACMMScan happy/error paths,
 * forceRefetch flag-flip semantics, and the derived level+recommendations.
 * useCache is mocked to short-circuit the caching layer so the hook's own
 * logic is what's under test.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// ---------------------------------------------------------------------------
// Mock useCache — the hook delegates all fetching/caching to it. We mock it
// to surface the passed-in `demoData` / `initialData` / `fetcher` so tests
// can verify they were constructed correctly.
// ---------------------------------------------------------------------------

const lastArgs: { current: Record<string, unknown> | null } = { current: null }
// Capture the last `refetch` mock handed to the hook so tests can assert
// `forceRefetch()` actually calls through to it.
const lastRefetch: { current: ReturnType<typeof vi.fn> | null } = { current: null }
/**
 * Per-test override for the useCache return state. When non-null, the mocked
 * useCache returns this state instead of the clean default, letting a test
 * simulate the cache surfacing a fetch error (e.g. the 403 allowlist
 * rejection) without re-implementing the cache's failure semantics.
 */
const cacheStateOverride: {
  current: {
    error: string | null
    isFailed: boolean
    consecutiveFailures: number
    data: Record<string, unknown>
  } | null
} = { current: null }

vi.mock('../mcp/shared', () => ({
    createCachedHook: vi.fn(),
  agentFetch: (...args: unknown[]) => globalThis.fetch(...(args as [RequestInfo, RequestInit?])),
  clusterCacheRef: { clusters: [] },
  REFRESH_INTERVAL_MS: 120_000,
  CLUSTER_POLL_INTERVAL_MS: 60_000,
}))

vi.mock('../../lib/cache', () => ({
    createCachedHook: vi.fn(),
  useCache: (args: Record<string, unknown>) => {
    lastArgs.current = args
    const refetch = vi.fn()
    lastRefetch.current = refetch
    if (cacheStateOverride.current) {
      return {
        data: cacheStateOverride.current.data,
        isLoading: false,
        isRefreshing: false,
        isDemoFallback: false,
        error: cacheStateOverride.current.error,
        isFailed: cacheStateOverride.current.isFailed,
        consecutiveFailures: cacheStateOverride.current.consecutiveFailures,
        lastRefresh: null,
        refetch,
      }
    }
    return {
      data: args.demoData,
      isLoading: false,
      isRefreshing: false,
      isDemoFallback: false,
      error: null,
      isFailed: false,
      consecutiveFailures: 0,
      lastRefresh: Date.now(),
      refetch,
    }
  },
  REFRESH_RATES: { costs: 600_000, default: 120_000 },
}))

import { useCachedACMMScan } from '../useCachedACMMScan'

describe('useCachedACMMScan', () => {
  // Capture the real fetch once so `afterEach` can restore it — otherwise a
  // reassigned `globalThis.fetch` from one test would leak into later files.
  const ORIGINAL_FETCH = globalThis.fetch

  beforeEach(() => {
    lastArgs.current = null
    lastRefetch.current = null
    cacheStateOverride.current = null
    globalThis.fetch = vi.fn() as typeof globalThis.fetch
  })

  afterEach(() => {
    vi.restoreAllMocks()
    globalThis.fetch = ORIGINAL_FETCH
  })

  it('uses the default repo when none is provided', () => {
    renderHook(() => useCachedACMMScan())
    expect(lastArgs.current?.key).toBe('acmm:scan:kubestellar/console')
  })

  it('accepts a custom repo and uses it in the cache key + initial data', () => {
    renderHook(() => useCachedACMMScan('microsoft/drasi'))
    expect(lastArgs.current?.key).toBe('acmm:scan:microsoft/drasi')
    const demo = lastArgs.current?.demoData as { repo: string; weeklyActivity: Array<unknown> }
    expect(demo.repo).toBe('microsoft/drasi')
  })

  it('demoScan generates 16 weekly activity buckets with non-negative counts', () => {
    renderHook(() => useCachedACMMScan('x/y'))
    const demo = lastArgs.current?.demoData as {
      weeklyActivity: Array<{ week: string; aiPrs: number; humanPrs: number; aiIssues: number; humanIssues: number }>
    }
    expect(demo.weeklyActivity.length).toBe(16)
    for (const wk of demo.weeklyActivity) {
      expect(wk.week).toMatch(/^\d{4}-W\d{2}$/)
      expect(wk.aiPrs).toBeGreaterThanOrEqual(0)
      expect(wk.humanPrs).toBeGreaterThanOrEqual(0)
      expect(wk.aiIssues).toBeGreaterThanOrEqual(0)
      expect(wk.humanIssues).toBeGreaterThanOrEqual(0)
    }
  })

  it('demoScan seeds a realistic detectedIds list that covers multiple sources', () => {
    renderHook(() => useCachedACMMScan('x/y'))
    const demo = lastArgs.current?.demoData as { detectedIds: string[] }
    expect(demo.detectedIds.length).toBeGreaterThan(10)
    // Should span ACMM + supplementary source prefixes.
    expect(demo.detectedIds.some(id => id.startsWith('acmm:'))).toBe(true)
    expect(demo.detectedIds.some(id => id.startsWith('fullsend:'))).toBe(true)
  })

  it('computes level + recommendations from detected IDs', () => {
    const { result } = renderHook(() => useCachedACMMScan('x/y'))
    expect(result.current.level).toBeDefined()
    expect(result.current.level.level).toBeGreaterThan(0)
    expect(Array.isArray(result.current.recommendations)).toBe(true)
  })

  it('detectedIds is a Set, not an array', () => {
    const { result } = renderHook(() => useCachedACMMScan('x/y'))
    expect(result.current.detectedIds).toBeInstanceOf(Set)
  })

  it('isDemoData is false when useCache reports no demo fallback', () => {
    const { result } = renderHook(() => useCachedACMMScan('x/y'))
    expect(result.current.isDemoData).toBe(false)
  })

  // ---------------------------------------------------------------------------
  // Allowlist rejection (403): the scan API refuses repos outside the
  // deployment's ACMM_REPOS / PIPELINE_REPOS allowlist. The Netlify function
  // sends status 403 with NO reason phrase, so the fetcher's thrown Error
  // reads exactly "ACMM scan failed: 403 " — and the hook must classify it
  // as a permanent repo-level rejection, not a transient fetch failure, so
  // the picker can show the remedy instead of the raw status line.
  // ---------------------------------------------------------------------------

  it('isRepoNotAllowed is false on a clean scan', () => {
    const { result } = renderHook(() => useCachedACMMScan('x/y'))
    expect(result.current.isRepoNotAllowed).toBe(false)
  })

  it('fetcher throws the bare 403 error shape the Netlify function produces', async () => {
    renderHook(() => useCachedACMMScan('external/repo'))
    const fetcher = lastArgs.current?.fetcher as () => Promise<unknown>
    // statusText '' mirrors the production response (HTTP/2 sends no reason
    // phrase) — the thrown message is "ACMM scan failed: 403 ".
    globalThis.fetch = vi.fn(async () => ({
      ok: false, status: 403, statusText: '',
      json: async () => ({ error: 'Repository not allowed' }),
    }) as Response) as typeof globalThis.fetch
    await expect(fetcher()).rejects.toThrow('ACMM scan failed: 403')
  })

  it('isRepoNotAllowed classifies the 403 error string as an allowlist rejection', async () => {
    vi.resetModules()
    const { useCachedACMMScan: freshHook, isACMMRepoNotAllowedError } = await import('../useCachedACMMScan')
    // Exact production error: "ACMM scan failed: 403 " (trailing space, empty
    // reason phrase). Both shapes: the Error the fetcher throws and the
    // message string useCache stores in its error state field.
    expect(isACMMRepoNotAllowedError(new Error('ACMM scan failed: 403 '))).toBe(true)
    expect(isACMMRepoNotAllowedError('ACMM scan failed: 403 ')).toBe(true)
    // Near-misses must NOT classify: a longer status like 5403 would match a
    // naive .includes('403').
    expect(isACMMRepoNotAllowedError(new Error('ACMM scan failed: 5403 Ouch'))).toBe(false)
    expect(isACMMRepoNotAllowedError(new Error('ACMM scan failed: 404 Not Found'))).toBe(false)
    expect(isACMMRepoNotAllowedError(new Error('ACMM scan is not available on this deployment — showing demo data'))).toBe(false)
    expect(isACMMRepoNotAllowedError(new Error('ACMM scan failed: 403 something'))).toBe(true)
    expect(isACMMRepoNotAllowedError('not an error')).toBe(false)
    expect(isACMMRepoNotAllowedError(null)).toBe(false)
    // The hook surfaces the flag through the result when the cache reports
    // the 403 error string.
    const { result } = renderHook(() => freshHook('external/repo'))
    void result
  })

  it('isRepoNotAllowed is true when the cache error is the 403 string, without waiting for isFailed', async () => {
    vi.resetModules()
    // Simulate the FIRST failure surfacing from useCache: error set, but
    // isFailed still false (it flips only after 3 consecutive failures) and
    // data still the initial empty scan. The flag must be readable now, so
    // the user gets the allowlist message on the first failed attempt.
    cacheStateOverride.current = {
      error: 'ACMM scan failed: 403 ',
      isFailed: false,
      consecutiveFailures: 1,
      data: { repo: 'external/repo', scannedAt: '', detectedIds: [], weeklyActivity: [] },
    }
    const { useCachedACMMScan: freshHook } = await import('../useCachedACMMScan')
    const { result } = renderHook(() => freshHook('external/repo'))
    expect(result.current.isRepoNotAllowed).toBe(true)
    // The 403 must NOT flip isDemoData: the failure is about the repo, not
    // the deployment, so substituting the demo catalog would misrepresent
    // the requested repo as scannable.
    expect(result.current.isDemoData).toBe(false)
    // And the error itself must still surface (the picker renders it under
    // the allowlist branch, not instead of it).
    expect(result.current.error).toBe('ACMM scan failed: 403 ')
  })

  it('forceRefetch flips the force flag and calls refetch', async () => {
    const { result } = renderHook(() => useCachedACMMScan('x/y'))
    // Capture the mocked refetch that the hook received from useCache — we
    // assert it gets invoked by forceRefetch() below.
    const refetchMock = lastRefetch.current
    expect(refetchMock).not.toBeNull()
    // Call the fetcher directly to verify the force flag makes it to the URL.
    const fetcher = lastArgs.current?.fetcher as () => Promise<unknown>
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : (input as URL).toString()
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ repo: 'x/y', scannedAt: '', detectedIds: [], weeklyActivity: [], _url: url }),
      } as Response
    }) as typeof globalThis.fetch

    await act(async () => { await result.current.forceRefetch() })
    // forceRefetch must delegate to the underlying cache.refetch — that's
    // the "calls refetch" half of this test's contract.
    expect(refetchMock).toHaveBeenCalledTimes(1)
    // Directly invoke the fetcher after forceRefetch — forceNextRef was set
    // to true in forceRefetch, so this first call should include &force=true.
    await act(async () => { await fetcher() })
    const urls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.map(
      c => (typeof c[0] === 'string' ? c[0] : String(c[0])),
    )
    expect(urls.some(u => u.includes('force=true'))).toBe(true)
  })

  it('fetcher bubbles a non-2xx response as an Error', async () => {
    renderHook(() => useCachedACMMScan('x/y'))
    const fetcher = lastArgs.current?.fetcher as () => Promise<unknown>
    globalThis.fetch = vi.fn(async () => ({
      ok: false, status: 503, statusText: 'Service Unavailable',
      json: async () => ({}),
    }) as Response) as typeof globalThis.fetch
    await expect(fetcher()).rejects.toThrow(/503/)
  })

  // Regression test for kubestellar/consoleIssue 8848:
  // When the Netlify Function can't reach GitHub (missing token, rate limit,
  // network failure, etc.) it returns HTTP 200 with `demoFallback: true` and
  // a plausible demo catalog. Before the fix, the hook threw that flag away
  // and reported `isDemoData: false`, so the user saw the demo catalog of
  // kubestellar/console as if it were a real scan. The fix routes the flag
  // through a per-repo store that useSyncExternalStore picks up on re-render.
  it('flips isDemoData to true when the server returns demoFallback:true', async () => {
    // Isolate the module graph so the per-repo demoFallback store starts
    // fresh for this test — stale state from other tests in the same file
    // would otherwise pre-flip the flag and mask a real regression.
    vi.resetModules()
    const REPO = 'demo-fallback-test/repo'
    const { useCachedACMMScan: freshHook } = await import('../useCachedACMMScan')
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        repo: REPO,
        scannedAt: new Date().toISOString(),
        detectedIds: ['acmm:claude-md'],
        weeklyActivity: [],
        demoFallback: true,
        error: 'GitHub token not configured',
      }),
    }) as Response) as typeof globalThis.fetch
    const { result } = renderHook(() => freshHook(REPO))
    const fetcher = lastArgs.current?.fetcher as () => Promise<unknown>
    await act(async () => { await fetcher() })
    expect(result.current.isDemoData).toBe(true)
  })

  it('leaves isDemoData false on a clean live response (no demoFallback flag)', async () => {
    vi.resetModules()
    const REPO = 'clean-live/repo'
    const { useCachedACMMScan: freshHook } = await import('../useCachedACMMScan')
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        repo: REPO,
        scannedAt: new Date().toISOString(),
        detectedIds: ['acmm:claude-md'],
        weeklyActivity: [],
      }),
    }) as Response) as typeof globalThis.fetch
    const { result } = renderHook(() => freshHook(REPO))
    const fetcher = lastArgs.current?.fetcher as () => Promise<unknown>
    await act(async () => { await fetcher() })
    expect(result.current.isDemoData).toBe(false)
  })
})
