import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const deployment = (cluster: string, status: string, readyReplicas: number) => ({
  name: 'web', namespace: 'default', cluster, status, replicas: 2, readyReplicas, image: 'web:1' })

const deployments = [deployment('prod', 'running', 2), deployment('prod-2', 'failed', 2)]
const clusters = [{ name: 'prod', reachable: true }, { name: 'prod-2', reachable: true }]
const globalFilter = vi.hoisted(() => ({ selected: [] as string[] }))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('../../../hooks/useCachedData', () => ({
  useCachedDeployments: () => ({
    deployments, isLoading: false, isRefreshing: false, isDemoFallback: false,
    isFailed: false, consecutiveFailures: 0, lastRefresh: null }),
}))
vi.mock('../../../hooks/useDrillDown', () => ({ useDrillDownActions: () => ({ drillToDeployment: vi.fn() }) }))
vi.mock('../../../hooks/mcp/clusters', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/mcp/clusters')>()),
  useClusters: () => ({ deduplicatedClusters: clusters, clusters }),
}))
vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({
    selectedClusters: globalFilter.selected,
    isAllClustersSelected: globalFilter.selected.length === 0,
    filterByCluster: <T extends { cluster?: string }>(items: T[]) =>
      globalFilter.selected.length === 0 ? items : items.filter(i => globalFilter.selected.includes(i.cluster ?? '')),
    filterByStatus: <T,>(items: T[]) => items,
    customFilter: '', selectedSeverities: [], isAllSeveritiesSelected: true,
    selectedStatuses: [], isAllStatusesSelected: true }),
}))
vi.mock('../CardDataContext', () => ({
  useCardLoadingState: () => ({ showSkeleton: false, showEmptyState: false }),
}))
vi.mock('../../../lib/cards/CardAIActions', () => ({ CardAIActions: () => null }))

import { AppStatus } from '../AppStatus'

const expectOnlyProd = () => {
  expect(screen.getByTitle('1 healthy instance')).toBeInTheDocument()
  expect(screen.queryByTitle('1 instance with warnings')).not.toBeInTheDocument()
  expect(screen.getByTitle('Deployed to 1 cluster')).toBeInTheDocument()
}

describe('AppStatus cluster filters', () => {
  beforeEach(() => {
    localStorage.clear()
    globalFilter.selected = []
  })

  it('counts every cluster without a selection', () => {
    render(<AppStatus />)
    expect(screen.getByTitle('1 healthy instance')).toBeInTheDocument()
    expect(screen.getByTitle('1 instance with warnings')).toBeInTheDocument()
  })

  it('counts only the globally selected cluster, not one with a longer name', () => {
    globalFilter.selected = ['prod']
    render(<AppStatus />)
    expectOnlyProd()
  })

  it('counts only the cluster selected in the card', () => {
    render(<AppStatus />)
    fireEvent.click(screen.getByRole('button', { name: /filter by cluster/i }))
    fireEvent.click(screen.getByRole('button', { name: /^prod( \(.*)?$/ }))
    expectOnlyProd()
  })
})
