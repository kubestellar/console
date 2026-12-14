/**
 * Trino Gateway pod discovery (#25828, split from #25816's footnote).
 *
 * The card's contract is "pods across all connected clusters". The old
 * implementation called the agent's /pods once with a labelSelector and no
 * cluster parameter; the agent requires `cluster` and ignores
 * `labelSelector`, so it answered 200 with {pods: [], error: "cluster
 * parameter required"} and the card read that empty list as "not detected"
 * forever, even on clusters where Trino runs.
 *
 * The fix routes pod discovery through fetchFromAllClusters, which queries
 * each cluster with both the label selector and the cluster name. The
 * agent's handler still ignores the selector, so the results are filtered
 * against it client-side (the karmada/cubefs isPod pattern); without that
 * filter any pod in any cluster would read as a Trino coordinator, worker
 * or gateway. These tests pin the fan-out shape, the client-side filter,
 * and that pods passing both make the card report detected: true.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFetchFromAllClusters = vi.fn()

vi.mock('../../../../lib/cache', () => ({
  useCache: (args: Record<string, unknown>) => args,
}))

vi.mock('../../../../lib/cache/fetcherUtils', () => ({
  fetchFromAllClusters: vi.fn((...args: unknown[]) => mockFetchFromAllClusters(...(args as [string, string, Record<string, string>]))),
}))

vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (_args: Record<string, unknown>) => ({ showSkeleton: false, showEmptyState: false }),
}))

import { __testables } from '../useTrinoGateway'

const trinoCoordinatorPod = {
  name: 'trino-coordinator-0',
  namespace: 'trino',
  status: 'Running',
  ready: '1/1',
  cluster: 'prod',
  labels: { app: 'trino', component: 'coordinator' },
}

// A pod the agent returns for every /pods list (its handler ignores the
// selector); it must never count toward Trino detection.
const unrelatedPod = {
  name: 'nginx-7d9f8b6c5-abcde',
  namespace: 'default',
  status: 'Running',
  ready: '1/1',
  cluster: 'prod',
  labels: { app: 'nginx' },
}

describe('useTrinoGateway pod fan-out (#25828)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('queries every connected cluster with the label selector, not a single cluster-less call', async () => {
    mockFetchFromAllClusters.mockResolvedValue([])

    await __testables.fetchPodsByLabel('app=trino,component=coordinator')

    expect(mockFetchFromAllClusters).toHaveBeenCalledTimes(1)
    expect(mockFetchFromAllClusters).toHaveBeenCalledWith('pods', 'pods', {
      labelSelector: 'app=trino,component=coordinator',
    })
  })

  it('pods matching the label on a connected cluster read as detected, not "not detected"', async () => {
    mockFetchFromAllClusters.mockImplementation(
      async (_endpoint: string, _resultKey: string, params: Record<string, string>) => {
        // The agent ignores the selector server-side, so the fan-out returns
        // every pod in the cluster; only pods whose labels satisfy the
        // selector count, exactly as the karmada/cubefs cards filter theirs.
        if (params.labelSelector === 'app=trino,component=coordinator') {
          return [trinoCoordinatorPod, unrelatedPod]
        }
        return []
      },
    )

    const data = await __testables.fetchTrinoGatewayData()

    expect(data.detected).toBe(true)
    expect(data.trinoClusters).toHaveLength(1)
    expect(data.trinoClusters[0].cluster).toBe('prod')
    expect(data.trinoClusters[0].coordinatorReady).toBe(true)
    // The unrelated pod must not have been counted as a coordinator.
    expect(data.trinoClusters[0].workerCount).toBe(0)
  })

  it('pods that fail the selector are filtered out, so an unrelated-only cluster reads as not detected', async () => {
    // The agent's handler ignores labelSelector entirely (it lists with
    // empty ListOptions), so the fan-out can return every pod in the
    // cluster. Without the client-side filter, any pod anywhere would read
    // as a Trino coordinator/worker/gateway - the false-detection bug.
    mockFetchFromAllClusters.mockResolvedValue([unrelatedPod])

    const data = await __testables.fetchTrinoGatewayData()

    expect(data.detected).toBe(false)
    expect(data.trinoClusters).toHaveLength(0)
    expect(data.gateways).toHaveLength(0)
  })

  it('an all-cluster failure resolves empty and reads as not detected, not a card error', async () => {
    mockFetchFromAllClusters.mockRejectedValue(new Error('All cluster fetches failed'))

    const data = await __testables.fetchTrinoGatewayData()

    expect(data.detected).toBe(false)
  })
})
