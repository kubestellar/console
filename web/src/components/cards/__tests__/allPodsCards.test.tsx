import type { ComponentType } from 'react'
import { useEffect, useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

/**
 * A fleet where 600 restarting application pods in one cluster outnumber the
 * healthy system pods of another. Cards that look for specific pods, or count
 * them, must not read a list cut to the pods with the most restarts.
 */
const { pods, nodes } = vi.hoisted(() => {
  const app = Array.from({ length: 600 }, (_, i) => ({
    name: `app-${i}`, namespace: 'app', cluster: 'busy', status: 'Running', restarts: 1, labels: {},
  }))
  const system = [
    ['kube-apiserver-1', 'component', 'kube-apiserver'],
    ['kube-scheduler-1', 'component', 'kube-scheduler'],
    ['kube-controller-manager-1', 'component', 'kube-controller-manager'],
    ['etcd-1', 'component', 'etcd'],
    ['coredns-1', 'k8s-app', 'kube-dns'],
  ].map(([name, key, value]) => ({
    name, namespace: 'kube-system', cluster: 'prod', status: 'Running', restarts: 0, labels: { [key]: value },
  }))
  const nodes = Array.from({ length: 6 }, (_, i) => ({ name: `n${i}`, cluster: 'busy', conditions: [] }))
  return { pods: [...app, ...system], nodes }
})

vi.mock('../../../lib/cache/fetcherUtils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/cache/fetcherUtils')>()),
  fetchFromAllClusters: async (endpoint: string) => ({ pods: [...pods], nodes }[endpoint] ?? []),
}))
// Runs the real fetcher of each hook, without storage or refresh timers
vi.mock('../../../lib/cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/cache')>()),
  useCache: ({ key, initialData, fetcher }: { key: string; initialData: unknown; fetcher: () => Promise<unknown> }) => {
    const [data, setData] = useState<unknown>(null)
    useEffect(() => { void fetcher().then(setData, () => setData(initialData)) }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
    return {
      data: data ?? initialData, isLoading: data === null, isRefreshing: false, isDemoFallback: false, error: null,
      isFailed: false, consecutiveFailures: 0, lastRefresh: null, refetch: vi.fn(), retryFetch: vi.fn(),
    }
  },
}))
vi.mock('../../../hooks/useMCP', () => ({
  useClusters: () => ({ deduplicatedClusters: [{ name: 'busy', reachable: true }, { name: 'prod', reachable: true }] }),
}))
vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({ filterByCluster: <T,>(items: T[]) => items, selectedClusters: [], isAllClustersSelected: true }),
}))
vi.mock('../CardDataContext', () => ({
  useCardLoadingState: () => ({ showSkeleton: false, showEmptyState: false }),
}))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string, options?: object) => `${key}${options ? JSON.stringify(options) : ''}` }),
}))

import { ControlPlaneHealth } from '../ControlPlaneHealth'
import { DNSHealth } from '../DNSHealth'
import { EtcdStatus } from '../EtcdStatus'
import { NetworkPolicyCoverage } from '../NetworkPolicyCoverage'
import { PredictiveHealth } from '../PredictiveHealth'
import { QuotaHeatmap } from '../QuotaHeatmap'

describe('cards that need every pod in a large fleet', () => {
  it.each<[string, ComponentType, RegExp, number?]>([
    ['ControlPlaneHealth finds healthy control-plane pods', ControlPlaneHealth, /^1\/1$/, 5],
    ['DNSHealth finds healthy DNS pods', DNSHealth, /dnsHealth\.podsSummary\{"pods":1,"clusters":1\}/],
    ['EtcdStatus finds healthy etcd members', EtcdStatus, /etcdStatus\.membersSummary\{"members":1,"clusters":1\}/],
    ['NetworkPolicyCoverage lists namespaces without restarts', NetworkPolicyCoverage, /^kube-system$/],
    ['PredictiveHealth measures the real pod density', PredictiveHealth, /Pod density is 100 pods\/node/],
    ['QuotaHeatmap counts every pod', QuotaHeatmap, /quotaHeatmap\.podsCount\{"count":600\}/],
  ])('%s', async (_name, Card, expected, count = 1) => {
    render(<Card />)
    expect(await screen.findAllByText(expected)).toHaveLength(count)
  })
})
