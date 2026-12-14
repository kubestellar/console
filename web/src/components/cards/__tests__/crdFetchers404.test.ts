/**
 * 404-differentiation rule for the eight /custom-resources card fetchers
 * (#25828, split from #25816 guardrail 2).
 *
 * A 404 from the kc-agent means "the deployed agent predates this route",
 * not "the CRD is not installed". Before #25828 every one of the eight
 * fetchers (karmada, failover_timeline, keda, knative, cubefs, fluid,
 * openfeature, openkruise) read a non-ok response as an empty list, so the
 * cache recorded a success and the card rendered its "not installed" empty
 * state forever on clusters where the software runs.
 *
 * The rule under test, shared with useNetworkStats.ts:
 *   401/403 -> empty list (auth fallback, useCache falls back to demo data)
 *   404/5xx -> throws (the card's 3-strike CardFailureBanner error path)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockAuthFetch = vi.fn()

// Mock only authFetch; the status classifier under test (isAuthFallbackStatus)
// is the shipped implementation from the real module, not a mock copy.
vi.mock('../../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api')>()
  return {
    ...actual,
    authFetch: (...args: unknown[]) => mockAuthFetch(...args),
  }
})

vi.mock('../../../lib/constants/network', async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>
  return {
    ...actual,
    LOCAL_AGENT_HTTP_URL: 'http://127.0.0.1:8585',
  }
})

vi.mock('../../../lib/cache', () => ({
  useCache: (args: Record<string, unknown>) => args,
  createCachedHook: (config: Record<string, unknown>) => () => config,
}))

vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (_args: Record<string, unknown>) => ({ showSkeleton: false, showEmptyState: false }),
  useCardDemoState: () => ({ shouldUseDemoData: false }),
}))

import { __testables as karmada } from '../karmada_status/useKarmadaStatus'
import { __testables as failover } from '../failover_timeline/useFailoverTimeline'
import { __testables as keda } from '../keda_status/useKedaStatus'
import { __testables as knative } from '../knative_status/useKnativeStatus'
import { __testables as cubefs } from '../cubefs_status/useCubefsStatus'
import { __testables as fluid } from '../fluid_status/useFluidStatus'
import { __testables as openfeature } from '../openfeature_status/useOpenFeatureStatus'
import { __testables as openkruise } from '../openkruise_status/useOpenKruiseStatus'

interface FetcherPair {
  name: string
  fetchCR: (group: string, version: string, resource: string) => Promise<unknown[]>
}

const CARD_FETCHERS: FetcherPair[] = [
  { name: 'karmada_status', fetchCR: karmada.fetchCR },
  { name: 'failover_timeline', fetchCR: failover.fetchCR },
  { name: 'keda_status', fetchCR: keda.fetchCR },
  { name: 'knative_status', fetchCR: knative.fetchCR },
  { name: 'cubefs_status', fetchCR: cubefs.fetchCR },
  { name: 'fluid_status', fetchCR: fluid.fetchCR },
  { name: 'openfeature_status', fetchCR: openfeature.fetchCR },
  { name: 'openkruise_status', fetchCR: openkruise.fetchCR },
]

function mockResponse(ok: boolean, status: number): void {
  mockAuthFetch.mockResolvedValue({
    ok,
    status,
    json: async () => ({ items: [] }),
  })
}

describe('card /custom-resources fetchers 404 rule (#25828)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('every card has its fetcher under test', () => {
    expect(CARD_FETCHERS).toHaveLength(8)
    for (const card of CARD_FETCHERS) {
      expect(typeof card.fetchCR).toBe('function')
    }
  })

  for (const card of CARD_FETCHERS) {
    describe(card.name, () => {
      it('throws on a 404 (agent predates the route), never an empty list', async () => {
        mockResponse(false, 404)

        await expect(
          card.fetchCR('example.io', 'v1', 'widgets'),
        ).rejects.toThrow(/HTTP 404/)
      })

      it('throws on a 500, never an empty list', async () => {
        mockResponse(false, 500)

        await expect(
          card.fetchCR('example.io', 'v1', 'widgets'),
        ).rejects.toThrow(/HTTP 500/)
      })

      it('returns an empty list on 401 (not authenticated, auth fallback)', async () => {
        mockResponse(false, 401)

        await expect(
          card.fetchCR('example.io', 'v1', 'widgets'),
        ).resolves.toEqual([])
      })

      it('returns an empty list on 403 (no permission, auth fallback)', async () => {
        mockResponse(false, 403)

        await expect(
          card.fetchCR('example.io', 'v1', 'widgets'),
        ).resolves.toEqual([])
      })

      it('returns items on success', async () => {
        mockAuthFetch.mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ items: [{ name: 'widget-a' }] }),
        })

        const items = await card.fetchCR('example.io', 'v1', 'widgets')
        expect(items).toEqual([{ name: 'widget-a' }])
      })
    })
  }
})

describe('karmada_status fetchPods 404 rule (#25828)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('throws on a 404, never an empty list', async () => {
    mockResponse(false, 404)

    await expect(
      karmada.fetchPods('http://127.0.0.1:8585/pods'),
    ).rejects.toThrow(/HTTP 404/)
  })

  it('returns an empty list on 401 (auth fallback)', async () => {
    mockResponse(false, 401)

    await expect(
      karmada.fetchPods('http://127.0.0.1:8585/pods'),
    ).resolves.toEqual([])
  })
})
