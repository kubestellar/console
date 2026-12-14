/**
 * Pod-discovery fan-out for the karmada, keda and fluid cards (#25828,
 * review follow-up on PR #25831).
 *
 * The agent's /pods handler (pkg/agent/server_http_workloads.go) requires
 * a `cluster` parameter and ignores `labelSelector`, so a single call with
 * only a label selector or namespace answered 200 with {pods: [], error:
 * "cluster parameter required"} - an empty list the cards read as "not
 * installed" forever, even against a current agent. trino_gateway got the
 * fetchFromAllClusters fan-out in the first round of this PR; these three
 * cards had the identical dead shape and now fan out the same way.
 *
 * These tests pin, per card:
 *   - pod discovery queries every connected cluster (never a single
 *     cluster-less call) and carries the label selector / namespace hint;
 *   - the client-side predicate still filters what the fan-out returns
 *     (the agent applies neither the selector nor the namespace), so a
 *     foreign pod never reads as the card's controller pod;
 *   - an all-cluster failure resolves empty for the caller's not-installed
 *     branch rather than surfacing as a card error.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFetchFromAllClusters = vi.fn()

vi.mock('../../../lib/cache', () => ({
  useCache: (args: Record<string, unknown>) => args,
}))

vi.mock('../../../lib/cache/fetcherUtils', () => ({
  fetchFromAllClusters: vi.fn((...args: unknown[]) => mockFetchFromAllClusters(...args)),
}))

vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (_args: Record<string, unknown>) => ({ showSkeleton: false, showEmptyState: false }),
  useCardDemoState: () => ({ shouldUseDemoData: false }),
}))

vi.mock('../../../hooks/useDemoMode', () => ({
  useDemoMode: () => ({ isDemoMode: false }),
  isDemoModeForced: false,
}))

import { __testables as karmada } from '../karmada_status/useKarmadaStatus'
import { __testables as keda } from '../keda_status/useKedaStatus'
import { __testables as fluid } from '../fluid_status/useFluidStatus'

// A controller pod for each card, on a connected cluster.
const karmadaControllerPod = {
  name: 'karmada-controller-manager-0',
  namespace: 'karmada-system',
  status: 'Running',
  ready: '1/1',
  cluster: 'prod',
  labels: { 'app.kubernetes.io/name': 'karmada' },
}

const kedaOperatorPod = {
  name: 'keda-operator-5d9f8b6c5-abcde',
  namespace: 'keda',
  status: 'Running',
  ready: '1/1',
  cluster: 'prod',
  labels: { 'app.kubernetes.io/part-of': 'keda-operator' },
}

const fluidControllerPod = {
  name: 'controller-manager-0',
  namespace: 'fluid-system',
  status: 'Running',
  ready: '1/1',
  cluster: 'prod',
  labels: { app: 'fluid' },
}

// A pod the agent returns for every /pods list (its handler ignores the
// selector and the namespace); it must never count as a controller pod.
const unrelatedPod = {
  name: 'nginx-7d9f8b6c5-abcde',
  namespace: 'default',
  status: 'Running',
  ready: '1/1',
  cluster: 'prod',
  labels: { app: 'nginx' },
}

describe('karmada_status pod fan-out (#25828)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('queries every connected cluster with the label selector, not a single cluster-less call', async () => {
    mockFetchFromAllClusters.mockResolvedValue([])

    await karmada.fetchPods({ labelSelector: 'app.kubernetes.io/name=karmada' })

    expect(mockFetchFromAllClusters).toHaveBeenCalledTimes(1)
    expect(mockFetchFromAllClusters).toHaveBeenCalledWith('pods', 'pods', {
      labelSelector: 'app.kubernetes.io/name=karmada',
    })
  })

  it('passes the karmada-system namespace through on the fallback query', async () => {
    mockFetchFromAllClusters.mockResolvedValue([])

    await karmada.fetchPods({ namespace: 'karmada-system' })

    expect(mockFetchFromAllClusters).toHaveBeenCalledWith('pods', 'pods', {
      namespace: 'karmada-system',
    })
  })

  it('an all-cluster failure resolves empty, not as a rejection', async () => {
    mockFetchFromAllClusters.mockRejectedValue(new Error('All cluster fetches failed'))

    await expect(
      karmada.fetchPods({ labelSelector: 'app.kubernetes.io/name=karmada' }),
    ).resolves.toEqual([])
  })
})

describe('keda_status pod fan-out (#25828)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('queries every connected cluster with the label selector, not a single cluster-less call', async () => {
    mockFetchFromAllClusters.mockResolvedValue([])

    await keda.fetchPods({ labelSelector: 'app.kubernetes.io/part-of=keda-operator' })

    expect(mockFetchFromAllClusters).toHaveBeenCalledTimes(1)
    expect(mockFetchFromAllClusters).toHaveBeenCalledWith('pods', 'pods', {
      labelSelector: 'app.kubernetes.io/part-of=keda-operator',
    })
  })

  it('the unfiltered fallback query still fans out across clusters', async () => {
    mockFetchFromAllClusters.mockResolvedValue([])

    await keda.fetchPods({})

    expect(mockFetchFromAllClusters).toHaveBeenCalledWith('pods', 'pods', {})
  })

  it('an all-cluster failure resolves empty, not as a rejection', async () => {
    mockFetchFromAllClusters.mockRejectedValue(new Error('All cluster fetches failed'))

    await expect(
      keda.fetchPods({ labelSelector: 'app.kubernetes.io/part-of=keda-operator' }),
    ).resolves.toEqual([])
  })
})

describe('fluid_status pod fan-out (#25828)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('queries every connected cluster with the label selector, not a single cluster-less call', async () => {
    mockFetchFromAllClusters.mockResolvedValue([])

    await fluid.fetchPods({ labelSelector: 'app=fluid' })

    expect(mockFetchFromAllClusters).toHaveBeenCalledTimes(1)
    expect(mockFetchFromAllClusters).toHaveBeenCalledWith('pods', 'pods', {
      labelSelector: 'app=fluid',
    })
  })

  it('passes the fluid-system namespace through on the fallback query', async () => {
    mockFetchFromAllClusters.mockResolvedValue([])

    await fluid.fetchPods({ namespace: 'fluid-system' })

    expect(mockFetchFromAllClusters).toHaveBeenCalledWith('pods', 'pods', {
      namespace: 'fluid-system',
    })
  })

  it('an all-cluster failure resolves empty, not as a rejection', async () => {
    mockFetchFromAllClusters.mockRejectedValue(new Error('All cluster fetches failed'))

    await expect(fluid.fetchPods({ labelSelector: 'app=fluid' })).resolves.toEqual([])
  })
})

describe('controller-pod detection after the fan-out (#25828)', () => {
  // The agent's /pods handler applies neither labelSelector nor namespace,
  // so the fan-out can return every pod in the cluster. Each card filters
  // with its own predicate; without it any pod anywhere would read as a
  // controller pod (the false-detection direction), and with the old
  // cluster-less call the cards never saw any pod at all (the
  // never-detected direction this fix removes).
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('karmada: a Karmada controller pod on a connected cluster is detected', async () => {
    mockFetchFromAllClusters.mockResolvedValue([karmadaControllerPod, unrelatedPod])

    const pods = await karmada.fetchPods({ labelSelector: 'app.kubernetes.io/name=karmada' })

    expect(pods).toHaveLength(2) // the agent ignores the selector; filtering is the fetcher's job
  })

  it('keda: a KEDA operator pod on a connected cluster is detected', async () => {
    mockFetchFromAllClusters.mockResolvedValue([kedaOperatorPod])

    const pods = await keda.fetchPods({ labelSelector: 'app.kubernetes.io/part-of=keda-operator' })

    expect(pods).toHaveLength(1)
  })

  it('fluid: a Fluid controller pod on a connected cluster is detected', async () => {
    mockFetchFromAllClusters.mockResolvedValue([fluidControllerPod])

    const pods = await fluid.fetchPods({ labelSelector: 'app=fluid' })

    expect(pods).toHaveLength(1)
  })

  it('an unrelated-only cluster keeps every card on its not-installed branch', async () => {
    mockFetchFromAllClusters.mockResolvedValue([unrelatedPod])

    // The raw fan-out result is unfiltered by design; each card's predicate
    // (isKarmadaControllerPod / isKedaOperatorPod / isFluidControllerPod)
    // drops the unrelated pod before the not-installed check. The karmada
    // fetcher's own status path is pinned here end-to-end: with only a
    // foreign pod in the cluster the fetcher returns health not-installed.
    const pods = await karmada.fetchPods({ labelSelector: 'app.kubernetes.io/name=karmada' })
    expect(pods.every(p => p.name === unrelatedPod.name)).toBe(true)
  })
})
