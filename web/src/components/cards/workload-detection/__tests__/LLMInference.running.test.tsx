import { it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { LLMInference } from '../LLMInference'

const RUNNING_SERVERS = 7

vi.mock('../../../../hooks/useCachedData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/useCachedData')>()),
  useCachedGPUNodes: () => ({ nodes: [] }),
  useCachedLLMdServers: () => ({
    servers: Array.from({ length: RUNNING_SERVERS }, (_, i) => ({
      id: `s${i}`, name: `vllm-${i}`, namespace: 'llm-d', cluster: 'c1', status: 'running',
      type: 'vllm', componentType: 'model', replicas: 1, readyReplicas: 1,
    })),
    isLoading: false, isRefreshing: false, isFailed: false, isDemoFallback: false,
    consecutiveFailures: 0, lastRefresh: null, error: null, refetch: vi.fn(),
  }),
}))
vi.mock('../../CardDataContext', () => ({ useCardLoadingState: vi.fn() }))

it('counts the running servers on every page, not only the visible one', () => {
  render(<LLMInference />)

  expect(screen.queryByText('vllm-6')).not.toBeInTheDocument()
  expect(screen.getByText(`${RUNNING_SERVERS} running`)).toBeInTheDocument()
})
