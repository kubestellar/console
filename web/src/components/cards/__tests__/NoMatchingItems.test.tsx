import type { ComponentType, ReactNode } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { VClusterStatus } from '../VClusterStatus'
import { OperatorSubscriptions } from '../OperatorSubscriptions'
import { ISO27001Audit } from '../ISO27001Audit'
import { ClusterCosts } from '../ClusterCosts'
import { OpenCostOverview } from '../OpenCostOverview'
import { ServiceExports } from '../ServiceExports'
import { ServiceImports } from '../ServiceImports'
import { DrasiPipelines } from '../DrasiPipelines'
import { MLJobs } from '../workload-detection/MLJobs'
import { MLNotebooks } from '../workload-detection/MLNotebooks'
import { ProwJobs } from '../workload-detection/ProwJobs'
import { ProwHistory } from '../workload-detection/ProwHistory'
import { KagentiAgentDiscovery } from '../kagenti/KagentiAgentDiscovery'
import { KagentiAgentFleet } from '../kagenti/KagentiAgentFleet'
import { KagentiBuildPipeline } from '../kagenti/KagentiBuildPipeline'
import { KagentiToolRegistry } from '../kagenti/KagentiToolRegistry'

// Demo mode gives most cards their items, and the mocks below cover the rest. The real useCardData filters them.
vi.hoisted(() => localStorage.setItem('kc-demo-mode', 'true'))

const loaded = {
  isLoading: false, isRefreshing: false, isFailed: false, isDemoFallback: false, isDemoData: false,
  consecutiveFailures: 0, lastRefresh: null, error: null, refetch: vi.fn(), retryFetch: vi.fn(),
}
const clusters = [{ name: 'c1', context: 'c1', healthy: true, reachable: true, nodeCount: 3, cpuCores: 8, memoryGB: 32 }]
const prowJobs = [{
  id: 'p1', name: 'e2e', type: 'periodic', state: 'success', cluster: 'prow',
  startTime: '2026-01-01T00:00:00Z', duration: '5m',
}]

vi.mock('../../../hooks/mcp/clusters', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/mcp/clusters')>()),
  useClusters: () => ({ ...loaded, clusters, deduplicatedClusters: clusters }),
}))
vi.mock('../../../hooks/useCachedData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useCachedData')>()),
  useCachedOperatorSubscriptions: () => ({
    ...loaded,
    subscriptions: [{
      name: 'prometheus', namespace: 'operators', cluster: 'c1', channel: 'stable',
      source: 'operatorhub', currentCSV: 'prometheus.v1', installPlanApproval: 'Automatic',
    }],
  }),
  useCachedISO27001Audit: () => ({
    ...loaded,
    findings: [{ checkId: 'net-1', category: 'Network Policies', label: 'Default deny', status: 'fail', cluster: 'c1', severity: 'high', details: '' }],
  }),
  useCachedProwJobs: () => ({ ...loaded, jobs: prowJobs, formatTimeAgo: () => '1m ago' }),
}))
vi.mock('../../../hooks/useCachedDrasiPipelines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useCachedDrasiPipelines')>()),
  useCachedDrasiPipelines: () => ({
    ...loaded,
    data: [{ id: 'd1', name: 'orders', namespace: 'drasi', cluster: 'c1', status: 'running', sources: [], queries: [], reactions: [] }],
  }),
}))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  Trans: ({ children }: { children: ReactNode }) => children,
}))

const NO_MATCH = 'common.noMatchingItems'
const LOAD_TIMEOUT_MS = 2000

const cards: Record<string, ComponentType<Record<string, never>>> = {
  VClusterStatus, OperatorSubscriptions, ISO27001Audit, ClusterCosts, OpenCostOverview,
  ServiceExports, ServiceImports, DrasiPipelines, MLJobs, MLNotebooks, ProwJobs, ProwHistory,
  KagentiAgentDiscovery, KagentiAgentFleet, KagentiBuildPipeline, KagentiToolRegistry,
}

describe('cards whose search matches nothing', () => {
  it.each(Object.entries(cards))('%s says so instead of leaving the list blank', async (_name, Card) => {
    render(<MemoryRouter><Card /></MemoryRouter>)
    const search = await screen.findByRole('textbox', {}, { timeout: LOAD_TIMEOUT_MS })
    expect(screen.queryByText(NO_MATCH)).not.toBeInTheDocument()

    fireEvent.change(search, { target: { value: 'zzz-no-such-item' } })

    expect(await screen.findByText(NO_MATCH, {}, { timeout: LOAD_TIMEOUT_MS })).toBeInTheDocument()
  })
})
