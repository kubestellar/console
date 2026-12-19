import type { ComponentType } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TopPods } from '../TopPods'
import { AppStatus } from '../AppStatus'
import { SecurityIssues } from '../SecurityIssues'
import { ISO27001Audit } from '../ISO27001Audit'
import { ServiceExports } from '../ServiceExports'
import { KagentiBuildPipeline } from '../kagenti/KagentiBuildPipeline'

// Every item is named row-<expected position>, and each list is given out of order.
// The real useCardData sorts them, so the tests cover the order a user sees first.
const loaded = {
  isLoading: false, isRefreshing: false, isFailed: false, isDemoFallback: false, isDemoData: false,
  consecutiveFailures: 0, lastRefresh: null, error: null, refetch: vi.fn(),
}
const base = { namespace: 'ns', cluster: 'c1' }

vi.mock('../CardDataContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../CardDataContext')>()),
  useCardLoadingState: () => ({ showSkeleton: false, showEmptyState: false }),
  useCardDemoState: () => ({ shouldUseDemoData: false }),
}))
vi.mock('../../../hooks/useCachedData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useCachedData')>()),
  useCachedPods: () => ({
    ...loaded,
    pods: [{ name: 'row-3', restarts: 0 }, { name: 'row-1', restarts: 40 }, { name: 'row-2', restarts: 5 }]
      .map(pod => ({ ...base, status: 'Running', ready: '1/1', age: '1d', ...pod })),
  }),
  useCachedDeployments: () => ({
    ...loaded,
    deployments: [
      { name: 'row-3', status: 'running', readyReplicas: 1 },
      { name: 'row-1', status: 'failed', readyReplicas: 1 },
      { name: 'row-2', status: 'deploying', readyReplicas: 0 },
    ].map(deployment => ({ ...base, replicas: 1, ...deployment })),
  }),
  useCachedSecurityIssues: () => ({
    ...loaded,
    issues: [
      { name: 'row-4', severity: 'low' }, { name: 'row-2', severity: 'high' },
      { name: 'row-1', severity: 'critical' }, { name: 'row-3', severity: 'medium' },
    ].map(issue => ({ ...base, issue: 'Privileged container', ...issue })),
  }),
  useCachedISO27001Audit: () => ({
    ...loaded,
    findings: [
      { label: 'row-3', severity: 'medium' }, { label: 'row-1', severity: 'critical' }, { label: 'row-2', severity: 'high' },
    ].map(finding => ({ ...base, checkId: finding.label, category: 'Network Policies', status: 'fail', details: '', ...finding })),
  }),
}))
vi.mock('../../../hooks/useServiceExports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useServiceExports')>()),
  useServiceExports: () => ({
    ...loaded,
    exports: [{ name: 'row-3', status: 'Ready' }, { name: 'row-1', status: 'Failed' }, { name: 'row-2', status: 'Pending' }]
      .map(item => ({ ...base, createdAt: '2026-01-01T00:00:00Z', ...item })),
  }),
}))
vi.mock('../../../hooks/useMCP', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useMCP')>()),
  useKagentiBuilds: () => ({
    ...loaded,
    data: [
      { name: 'row-3', status: 'Failed' }, { name: 'row-4', status: 'Succeeded' },
      { name: 'row-1', status: 'Building' }, { name: 'row-2', status: 'Pending' },
    ].map(build => ({ ...base, source: 'git', pipeline: 'p', mode: 'm', startTime: '', completionTime: '', ...build })),
  }),
}))

const cards: Record<string, ComponentType<Record<string, never>>> = {
  TopPods, AppStatus, SecurityIssues, ISO27001Audit, ServiceExports, KagentiBuildPipeline,
}

describe('default sort order', () => {
  it.each(Object.entries(cards))('%s lists the items that need attention first', (_name, Card) => {
    const { container } = render(<MemoryRouter><Card /></MemoryRouter>)
    const rows = [...new Set((container.textContent || '').match(/row-\d/g))]

    expect(rows.length).toBeGreaterThanOrEqual(3)
    expect(rows).toEqual([...rows].sort())
  })
})
