import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'

vi.mock('../../../../lib/demoMode', () => ({
  isDemoMode: () => true, getDemoMode: () => true, isNetlifyDeployment: false,
  isDemoModeForced: false, canToggleDemoMode: () => true, setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(), subscribeDemoMode: () => () => {},
  isDemoToken: () => true, hasRealToken: () => false, setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
}))

vi.mock('../../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/useDemoMode')>()),
  getDemoMode: () => true, default: () => true,
  useDemoMode: () => ({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }),
  hasRealToken: () => false, isDemoModeForced: false, isNetlifyDeployment: false,
  canToggleDemoMode: () => true, isDemoToken: true, setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn(),
}))

vi.mock('../../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/analytics')>()),
  emitNavigate: vi.fn(), emitLogin: vi.fn(), emitEvent: vi.fn(), analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(), emitCardExpanded: vi.fn(), emitCardRefreshed: vi.fn(),
}
))

vi.mock('../../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({ usage: { total: 0, remaining: 0, used: 0 }, isLoading: false }),
  tokenUsageTracker: { getUsage: () => ({ total: 0, remaining: 0, used: 0 }), trackRequest: vi.fn(), getSettings: () => ({ enabled: false }) },
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

import type { KagentiAgent, KagentiBuild } from '../../../../hooks/mcp/kagenti'

// Four agents across the card's whole agent-state vocabulary: 1 Deploying,
// 2 Ready, 1 failed, plus one unmatched phase ("Running") and one missing
// status, which the card folds into Unknown (5 agents total).
const demoAgents: KagentiAgent[] = [
  { name: 'alpha', namespace: 'kagenti-system', status: 'Deploying', replicas: 1, readyReplicas: 0, framework: 'langgraph', protocol: 'a2a', image: 'img/alpha:v1', cluster: 'prod-east', createdAt: '2026-01-05T10:00:00Z' },
  { name: 'beta', namespace: 'kagenti-system', status: 'Ready', replicas: 1, readyReplicas: 1, framework: 'crewai', protocol: 'a2a', image: 'img/beta:v1', cluster: 'prod-east', createdAt: '2026-01-05T09:00:00Z' },
  { name: 'gamma', namespace: 'kagenti-system', status: 'Ready', replicas: 2, readyReplicas: 2, framework: 'ag2', protocol: 'mcp', image: 'img/gamma:v1', cluster: 'prod-west', createdAt: '2026-01-05T08:00:00Z' },
  { name: 'delta', namespace: 'kagenti-system', status: 'Failed', replicas: 1, readyReplicas: 0, framework: 'langgraph', protocol: 'a2a', image: 'img/delta:v1', cluster: 'staging', createdAt: '2026-01-04T07:00:00Z' },
  { name: 'epsilon', namespace: 'kagenti-system', status: 'Running', replicas: 1, readyReplicas: 1, framework: 'crewai', protocol: 'a2a', image: 'img/epsilon:v1', cluster: 'staging', createdAt: '2026-01-05T12:00:00Z' },
]

// Three builds: Succeeded, Building, and one with an empty status, which
// the card counts as Pending (the card's default for a missing build phase).
const demoBuilds: KagentiBuild[] = [
  { name: 'build-a', namespace: 'kagenti-system', status: 'Succeeded', source: 'github.com/org/a', pipeline: 'kaniko', mode: 'dockerfile', cluster: 'prod-east', startTime: '2026-01-05T11:00:00Z', completionTime: '2026-01-05T11:05:00Z' },
  { name: 'build-b', namespace: 'kagenti-system', status: 'Building', source: 'github.com/org/b', pipeline: 'buildpacks', mode: 'source', cluster: 'prod-west', startTime: '2026-01-05T06:00:00Z', completionTime: '' },
  { name: 'build-c', namespace: 'kagenti-system', status: '', source: 'github.com/org/c', pipeline: 'kaniko', mode: 'dockerfile', cluster: 'staging', startTime: '2026-01-03T06:00:00Z', completionTime: '' },
]

let mockAgents: KagentiAgent[] = demoAgents
let mockBuilds: KagentiBuild[] = demoBuilds

vi.mock('../../../../hooks/useMCP', () => ({
  useKagentiAgents: () => ({
    data: mockAgents,
    isLoading: false,
    isRefreshing: false,
    isDemoFallback: null,
    consecutiveFailures: 0,
  }),
  useKagentiBuilds: () => ({
    data: mockBuilds,
    isLoading: false,
    isRefreshing: false,
    isDemoFallback: null,
    consecutiveFailures: 0,
  }),
}))

vi.mock('../../CardDataContext', () => ({
  useCardLoadingState: (opts: { hasAnyData: boolean }) => ({
    showSkeleton: false,
    showEmptyState: !opts.hasAnyData,
    hasData: opts.hasAnyData,
    isRefreshing: false,
  }),
}))

import { KagentiLifecycleManager } from '../KagentiLifecycleManager'

describe('KagentiLifecycleManager', () => {
  it('renders without crashing', () => {
    const { container } = render(<KagentiLifecycleManager />)
    expect(container).toBeTruthy()
  })

  it('counts agents into the card state vocabulary, folding unmatched and missing phases into Unknown', () => {
    render(<KagentiLifecycleManager />)
    expect(screen.getByRole('status', { name: 'Deploying: 1' })).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Ready: 2' })).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Failed: 1' })).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Unknown: 1' })).toBeTruthy()
  })

  it('counts builds per state and counts an empty build status as Pending', () => {
    render(<KagentiLifecycleManager />)
    expect(screen.getByRole('status', { name: 'Pending: 1' })).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Building: 1' })).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Succeeded: 1' })).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Failed: 0' })).toBeTruthy()
  })

  it('renders the metrics row: agent and build totals plus the rounded Ready percentage', () => {
    render(<KagentiLifecycleManager />)
    // 5 agents, 3 builds, 2 of 5 agents Ready -> 40%
    expect(screen.getByText('5')).toBeTruthy()
    expect(screen.getByText('3')).toBeTruthy()
    expect(screen.getByText('40%')).toBeTruthy()
  })

  it('merges agents and builds into one newest-first recent-activity timeline', () => {
    render(<KagentiLifecycleManager />)
    expect(screen.getByText('Recent Activity')).toBeTruthy()
    // 5 agents + 3 builds = 8 events, under the cap of 10, all rendered
    for (const name of ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'build-a', 'build-b', 'build-c']) {
      expect(screen.getByText(name)).toBeTruthy()
    }
    // The newest event (epsilon, 12:00) appears before the oldest (build-c, Jan 3)
    const rows = screen.getAllByText(/^(alpha|beta|gamma|delta|epsilon|build-a|build-b|build-c)$/)
    const order = rows.map((el) => el.textContent)
    expect(order.indexOf('epsilon')).toBeLessThan(order.indexOf('build-c'))
    // Every row carries a relative timestamp from formatTimeAgo
    const epsilonRow = screen.getByText('epsilon').closest('div.flex.items-center')
    expect(epsilonRow).toBeTruthy()
    expect(within(epsilonRow as HTMLElement).getAllByText(/ago|just now|^now$/).length).toBeGreaterThan(0)
  })

  it('shows the empty state when both hooks return no data', () => {
    mockAgents = []
    mockBuilds = []
    try {
      render(<KagentiLifecycleManager />)
      expect(screen.getByText('No Kagenti Resources')).toBeTruthy()
      expect(screen.getByText('Deploy kagenti agents and builds to track lifecycle')).toBeTruthy()
    } finally {
      mockAgents = demoAgents
      mockBuilds = demoBuilds
    }
  })
})
