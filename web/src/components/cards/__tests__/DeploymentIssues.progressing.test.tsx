import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DeploymentIssues } from '../DeploymentIssues'

vi.mock('../CardDataContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../CardDataContext')>()),
  useCardLoadingState: () => ({ showSkeleton: false, showEmptyState: false }),
}))
vi.mock('../../../hooks/useDrillDown', () => ({ useDrillDownActions: () => ({ drillToDeployment: vi.fn() }) }))
vi.mock('../../../hooks/useMissions', () => ({ useMissions: () => ({ missions: [], startMission: vi.fn() }) }))
vi.mock('../../../hooks/mcp/clusters', () => ({ useClusters: () => ({ deduplicatedClusters: [], clusters: [] }) }))
vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({
    selectedClusters: [], isAllClustersSelected: true, customFilter: '',
    filterByCluster: <T,>(items: T[]) => items, filterByStatus: <T,>(items: T[]) => items,
  }),
}))
vi.mock('../../../hooks/useCachedData', () => ({
  useCachedDeploymentIssues: () => ({
    issues: [
      { name: 'rolling', namespace: 'default', cluster: 'c1', replicas: 3, readyReplicas: 2, reason: 'Progressing' },
      { name: 'broken', namespace: 'default', cluster: 'c1', replicas: 3, readyReplicas: 0, reason: 'ReplicaFailure' },
    ],
    isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, error: null, lastRefresh: null,
  }),
}))

describe('DeploymentIssues row colors', () => {
  beforeEach(() => { localStorage.clear() })

  it.each([
    ['rolling', 'Progressing', 'blue', 'red'],
    ['broken', 'ReplicaFailure', 'red', 'blue'],
  ])('shows the %s deployment (%s) in %s', (name, reason, color, otherColor) => {
    render(<DeploymentIssues />, { wrapper: MemoryRouter })
    expect(screen.getByText(reason).className).toContain(`text-${color}-400`)
    const row = screen.getByText(name).closest(`[class*="bg-${color}-500/10"]`)
    expect(row).not.toBeNull()
    expect(row!.innerHTML).not.toContain(`${otherColor}-`)
  })
})
