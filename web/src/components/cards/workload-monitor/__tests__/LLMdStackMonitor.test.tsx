import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LLMdStackMonitor } from '../LLMdStackMonitor'
import { DEFAULT_COMPONENTS_PER_PAGE } from '../LLMdStackMonitor.constants'

const server = (name: string, status: string, cluster = 'c1') => ({
  id: name, name, status, cluster, namespace: 'llm-d', type: 'vllm', componentType: 'model',
  model: 'llama', replicas: 1, readyReplicas: 1,
})
let servers = [server('broken', 'error'), server('steady', 'running')]

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
const clusters = [{ name: 'c1', reachable: true }, { name: 'c2', reachable: true }]
vi.mock('../../../../hooks/useMCP', () => ({
  useClusters: () => ({ deduplicatedClusters: clusters }),
}))
vi.mock('../../../../hooks/useCachedData', () => ({
  useCachedGPUNodes: () => ({ nodes: [] }),
  useCachedLLMdServers: () => ({
    servers, isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false,
    consecutiveFailures: 0, refetch: vi.fn(), lastRefresh: null,
  }),
}))
vi.mock('../../../../hooks/useWorkloadMonitor', () => ({
  useWorkloadMonitor: () => ({
    issues: [], overallStatus: 'unknown', isLoading: false, isRefreshing: false, refetch: vi.fn(),
  }),
}))
vi.mock('../../../../hooks/useDiagnoseRepairLoop', () => ({
  useDiagnoseRepairLoop: () => ({ startDiagnose: vi.fn() }),
}))
vi.mock('../../CardDataContext', () => ({ useCardLoadingState: vi.fn() }))
vi.mock('../../../../lib/cards/CardComponents', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/cards/CardComponents')>()),
  CardAIActions: () => null,
}))

const search = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } })
const stackHealth = () => screen.getByText('llm-d Stack').parentElement as HTMLElement

describe('LLMdStackMonitor', () => {
  beforeEach(() => {
    servers = [server('broken', 'error'), server('steady', 'running')]
  })

  it('stays unhealthy when the search hides the failing component', () => {
    render(<LLMdStackMonitor />, { wrapper: MemoryRouter })
    expect(stackHealth()).toHaveTextContent('unhealthy')

    search('steady')

    expect(screen.queryByText('broken')).not.toBeInTheDocument()
    expect(stackHealth()).toHaveTextContent('unhealthy')
  })

  it('stays unhealthy when the failing component is on another page', () => {
    const healthy = Array.from({ length: DEFAULT_COMPONENTS_PER_PAGE }, (_, i) => server(`ok-${i}`, 'running'))
    servers = [...healthy, server('broken', 'error')]
    render(<LLMdStackMonitor />, { wrapper: MemoryRouter })

    fireEvent.click(screen.getByTitle('Ascending'))

    expect(screen.queryByText('broken')).not.toBeInTheDocument()
    expect(stackHealth()).toHaveTextContent('unhealthy')
  })

  it('says so when no component matches the search', () => {
    render(<LLMdStackMonitor />, { wrapper: MemoryRouter })
    search('zzz')

    expect(screen.getByText('common.noMatchingItems')).toBeInTheDocument()
    expect(stackHealth()).toHaveTextContent('unhealthy')
  })

  it('does not claim that all components are healthy when the severity filter hides the issues', () => {
    render(<LLMdStackMonitor />, { wrapper: MemoryRouter })
    fireEvent.click(screen.getByText(/issues/i))
    expect(screen.getByText('model broken is error')).toBeInTheDocument()

    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'info' } })

    expect(screen.getByText('No issues match the current filters')).toBeInTheDocument()
    expect(screen.queryByText('All components are healthy')).not.toBeInTheDocument()
  })
})
