import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { GPUOverview } from '../GPUOverview'
import { AlertRulesCard } from '../AlertRules'
import { ChartVersions } from '../ChartVersions'
import { RecentEvents } from '../RecentEvents'
import { LLMModels } from '../workload-detection/LLMModels'
import { LLMInference } from '../workload-detection/LLMInference'

// The real useCardData runs here, so the tests cover what a search does to each card.
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key.replace(/^\w+:/, ''), i18n: { language: 'en' } }),
}))

const idle = {
  isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false,
  consecutiveFailures: 0, lastRefresh: null, error: null, refetch: vi.fn(),
}
const clusters = [{ name: 'c1', reachable: true, healthy: true, nodeCount: 1 }]

vi.mock('../../../hooks/useMCP', () => ({
  useClusters: () => ({ deduplicatedClusters: clusters, clusters, isLoading: false }),
}))
vi.mock('../../../hooks/mcp/clusters', () => ({
  useClusters: () => ({ deduplicatedClusters: clusters }),
}))
vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({
    selectedClusters: [], isAllClustersSelected: true, customFilter: '',
    filterByCluster: <T,>(items: T[]) => items, filterItems: <T,>(items: T[]) => items,
  }),
}))
vi.mock('../../../hooks/useDrillDown', () => ({
  useDrillDownActions: () => ({ drillToResources: vi.fn(), drillToHelm: vi.fn() }),
}))
vi.mock('../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useDemoMode')>()),
  useDemoMode: () => ({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }),
}))
vi.mock('../CardDataContext', () => ({
  useCardLoadingState: () => ({ showSkeleton: false, showEmptyState: false }),
}))
vi.mock('../workload-detection/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../workload-detection/shared')>()),
  useLLMdClusters: () => ['c1'],
}))
vi.mock('../../../hooks/useAlerts', () => ({
  useAlertRules: () => ({
    rules: [{ id: 'r1', name: 'gpu-hot', severity: 'critical', enabled: true, condition: { type: 'custom' }, channels: [] }],
    createRule: vi.fn(), updateRule: vi.fn(), toggleRule: vi.fn(), deleteRule: vi.fn(),
  }),
}))
vi.mock('../../../hooks/useCachedData', () => ({
  useCachedGPUNodes: () => ({ ...idle, nodes: [{ name: 'n1', cluster: 'c1', gpuType: 'A100', gpuCount: 4, gpuAllocated: 2 }] }),
  useCachedHelmReleases: () => ({ ...idle, releases: [{ name: 'api', namespace: 'prod', cluster: 'c1', chart: 'api-1.2.3', app_version: '1', status: 'deployed', revision: '1', updated: '' }] }),
  useCachedEvents: () => ({ ...idle, events: [{ type: 'Warning', reason: 'BackOff', message: 'restarting', object: 'Pod/web', namespace: 'prod', cluster: 'c1', count: 1, lastSeen: new Date().toISOString() }] }),
  useCachedLLMdModels: () => ({ ...idle, models: [{ id: 'm1', name: 'llama', namespace: 'llm', cluster: 'c1', status: 'loaded' }] }),
  useCachedLLMdServers: () => ({ ...idle, servers: [{ id: 's1', name: 'vllm-0', namespace: 'llm', cluster: 'c1', status: 'running', type: 'vllm', componentType: 'model', replicas: 1, readyReplicas: 1 }] }),
}))

const cards = [
  { name: 'GPUOverview', Card: GPUOverview, noMatch: 'gpuOverview.noMatchingGPUs', emptyClaim: 'gpuOverview.noGPUData' },
  { name: 'AlertRules', Card: AlertRulesCard, noMatch: 'alertRules.noMatchingRules', emptyClaim: 'alertRules.noRulesConfigured' },
  { name: 'ChartVersions', Card: ChartVersions, noMatch: 'chartVersions.noMatchingReleases', emptyClaim: 'No Helm releases found' },
  { name: 'RecentEvents', Card: RecentEvents, noMatch: 'recentEvents.noMatchingEvents', emptyClaim: 'No events in the last hour' },
  { name: 'LLMModels', Card: LLMModels, noMatch: 'llmModels.noMatchingModels', emptyClaim: 'llmModels.noInferencePools' },
  { name: 'LLMInference', Card: LLMInference, noMatch: 'llmInference.noMatchingServers', emptyClaim: 'No inference servers found' },
]

describe('cards whose search matches nothing', () => {
  beforeEach(() => localStorage.clear())

  it.each(cards)('$name says that nothing matches and keeps the search box', async ({ Card, noMatch, emptyClaim }) => {
    render(<Card />)
    expect(screen.queryByText(noMatch)).not.toBeInTheDocument()

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'zzz' } })

    await waitFor(() => expect(screen.getByText(noMatch)).toBeInTheDocument())
    expect(screen.queryByText(emptyClaim)).not.toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveValue('zzz')
  })
})
