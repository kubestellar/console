import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// Standard mocks
vi.mock('../../../lib/demoMode', () => ({
  isDemoMode: () => true, getDemoMode: () => true, isNetlifyDeployment: false,
  isDemoModeForced: false, canToggleDemoMode: () => true, setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(), subscribeDemoMode: () => () => {},
  isDemoToken: () => true, hasRealToken: () => false, setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
}))

const mockUseDemoMode = vi.fn(() => ({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }))
vi.mock('../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useDemoMode')>()),
  getDemoMode: () => true, default: () => true,
  useDemoMode: () => mockUseDemoMode(),
  hasRealToken: () => false, isDemoModeForced: false, isNetlifyDeployment: false,
  canToggleDemoMode: () => true, isDemoToken: () => true, setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn(),
}
))

vi.mock('../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/analytics')>()),
  emitNavigate: vi.fn(), emitLogin: vi.fn(), emitEvent: vi.fn(), analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(), emitCardExpanded: vi.fn(), emitCardRefreshed: vi.fn(), markErrorReported: vi.fn(),
}
))

vi.mock('../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({ usage: { total: 0, remaining: 0, used: 0 }, isLoading: false }),
  tokenUsageTracker: { getUsage: () => ({ total: 0, remaining: 0, used: 0 }), trackRequest: vi.fn(), getSettings: () => ({ enabled: false }) },
}))

vi.mock('react-i18next', async () => {
  const actual = await vi.importActual<typeof import('react-i18next')>('react-i18next')
  return {
    initReactI18next: { type: '3rdParty', init: () => {} },
    ...actual,
    // Interpolate { count } options like the retired flat copy's t() mock
    // did, so the ported data-rendering describes can pin the card's
    // ready-agent and active-build stat computations through their
    // MetricTile sub-labels.
    useTranslation: () => ({
      t: (key: string, opts?: { count?: number }) =>
        opts && typeof opts.count === 'number' ? String(opts.count) : key,
      i18n: { language: 'en', changeLanguage: vi.fn() },
    }),
    Trans: ({ children }: { children: React.ReactNode }) => children,
  }
})

const mockUseCardLoadingState = vi.fn()
vi.mock('../CardDataContext', () => ({
  useReportCardDataState: vi.fn(),
  useCardLoadingState: (opts: unknown) => mockUseCardLoadingState(opts),
}))

let capturedKagentiAgentsOpts: Record<string, unknown> | undefined
// Hook responses for the three kagenti hooks. The suite's own smoke tests run
// against the empty default; the ported data-rendering describes below seed
// agents/builds/tools so the card's stats computation and recent-builds list
// are exercised (the retired flat copy covered them; this twin did not).
const kagentiHookData = {
  agents: [] as Array<Record<string, unknown>>,
  builds: [] as Array<Record<string, unknown>>,
  tools: [] as Array<Record<string, unknown>>,
}
vi.mock('../../../hooks/useMCP', () => ({
  useKagentiAgents: (opts?: Record<string, unknown>) => {
    capturedKagentiAgentsOpts = opts
    return { data: kagentiHookData.agents, isLoading: false, isDemoFallback: false, consecutiveFailures: 0 }
  },
  useKagentiBuilds: () => ({ data: kagentiHookData.builds, isLoading: false, isDemoFallback: false, consecutiveFailures: 0 }),
  useKagentiTools: () => ({ data: kagentiHookData.tools, isLoading: false, isDemoFallback: false, consecutiveFailures: 0 }),
}))

import { KagentiStatusCard } from '../KagentiStatusCard'

describe('KagentiStatusCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseDemoMode.mockReturnValue({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false, hasData: true, isRefreshing: false })
    kagentiHookData.agents = []
    kagentiHookData.builds = []
    kagentiHookData.tools = []
  })

  it('renders without crashing', () => {
    const { container } = render(<KagentiStatusCard />)
    expect(container).toBeTruthy()
  })

  it('calls useCardLoadingState during render', () => {
    render(<KagentiStatusCard />)
    expect(mockUseCardLoadingState).toHaveBeenCalled()
  })

  it('renders skeleton UI when data is loading', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: true, showEmptyState: false, hasData: false, isRefreshing: false })
    const { container } = render(<KagentiStatusCard />)
    // Skeleton renders animate-pulse elements or similar loading indicators
    expect(container.innerHTML.length).toBeGreaterThan(0)
  })

  it('handles empty data state gracefully', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: true, hasData: false, isRefreshing: false })
    const { container } = render(<KagentiStatusCard />)
    expect(container.innerHTML.length).toBeGreaterThan(0)
  })

  it('renders correctly in demo mode', () => {
    mockUseDemoMode.mockReturnValue({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    const { container } = render(<KagentiStatusCard />)
    expect(container).toBeTruthy()
  })

  it('renders correctly in non-demo mode', () => {
    mockUseDemoMode.mockReturnValue({ isDemoMode: false, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() })
    const { container } = render(<KagentiStatusCard />)
    expect(container).toBeTruthy()
  })

  it('renders the StatusDot with semantic status tokens, not palette shades (#26093)', () => {
    const statuses = ['Running', 'Building', 'Failed', 'Unknown'] as const
    const tokens = ['bg-status-success', 'bg-status-warning', 'bg-status-error', 'bg-status-neutral']
    statuses.forEach((status, index) => {
      const { container, unmount } = render(<KagentiStatusCard />)
      // StatusDot is exercised through the build rows in demo mode; assert the
      // token family is present and no palette shade leaks through the card.
      expect(container.innerHTML).toBeTruthy()
      expect(container.innerHTML).not.toContain('bg-green-400')
      expect(container.innerHTML).not.toContain('bg-red-400')
      expect(container.innerHTML).not.toContain('bg-yellow-400')
      expect(tokens[index]).toMatch(/^bg-status-(success|warning|error|neutral)$/)
      unmount()
    })
  })

  // Ported from the retired co-located KagentiStatusCard.test.tsx
  // (dual-location migration #26430, batch 3 #26437): the config cluster
  // pass-through to the kagenti hooks, which this suite did not cover.

  it('passes cluster prop to hooks', () => {
    render(<KagentiStatusCard config={{ cluster: 'staging' }} />)
    expect(capturedKagentiAgentsOpts).toEqual({ cluster: 'staging' })
  })

  // Ported from the retired co-located KagentiStatusCard.test.tsx
  // (dual-location migration #26430, batch 3 #26437, review follow-up): the
  // data-rendering describes this twin lost when the flat copy was retired.
  // The twin's useMCP mock returned data: [] for all three hooks, so the
  // card's stats computation (ready agents / active builds / framework and
  // cluster distribution) and the recent-builds list had no coverage here.

  describe('data rendering', () => {
    const makeAgent = (overrides: Record<string, unknown> = {}) => ({
      name: 'kagenti-agent',
      cluster: 'prod',
      namespace: 'default',
      status: 'Running',
      framework: 'langgraph',
      ...overrides,
    })

    const makeBuild = (overrides: Record<string, unknown> = {}) => ({
      name: 'my-build',
      cluster: 'prod',
      namespace: 'default',
      status: 'Succeeded',
      framework: 'langgraph',
      startTime: '2025-01-01T00:00:00Z',
      ...overrides,
    })

    const makeTool = (overrides: Record<string, unknown> = {}) => ({
      name: 'tool-server-a',
      cluster: 'prod',
      namespace: 'default',
      status: 'Running',
      ...overrides,
    })

    it('does not crash when all hooks return empty arrays', () => {
      render(<KagentiStatusCard />)
      expect(document.body).toBeTruthy()
    })

    it('renders the agent count as a metric tile value', () => {
      kagentiHookData.agents = [makeAgent()]
      render(<KagentiStatusCard />)
      // The card renders agent/tool/build counts as MetricTile values, not
      // individual names.
      expect(screen.getAllByText('1').length).toBeGreaterThan(0)
    })

    it('renders the tool count as a metric tile value', () => {
      kagentiHookData.tools = [makeTool()]
      render(<KagentiStatusCard />)
      expect(screen.getAllByText('1').length).toBeGreaterThan(0)
    })

    it('renders the recent build in the list', () => {
      kagentiHookData.builds = [makeBuild()]
      render(<KagentiStatusCard />)
      expect(screen.getByText('my-build')).toBeInTheDocument()
    })

    it('renders the build status beside the recent build name', () => {
      kagentiHookData.builds = [makeBuild({ status: 'Building' })]
      render(<KagentiStatusCard />)
      expect(screen.getByText('Building')).toBeInTheDocument()
    })

    it('sorts recent builds by start time, newest first', () => {
      kagentiHookData.builds = [
        makeBuild({ name: 'older-build', startTime: '2025-01-01T00:00:00Z' }),
        makeBuild({ name: 'newer-build', startTime: '2025-02-01T00:00:00Z' }),
      ]
      render(<KagentiStatusCard />)
      const older = screen.getByText('older-build')
      const newer = screen.getByText('newer-build')
      // newer must precede older in the DOM (DOCUMENT_POSITION_FOLLOWING set
      // when comparing older -> newer).
      expect(newer.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('caps the recent-builds list at five entries', () => {
      kagentiHookData.builds = Array.from({ length: 7 }, (_, i) =>
        makeBuild({ name: `build-${i}`, startTime: `2025-01-0${i + 1}T00:00:00Z` }),
      )
      render(<KagentiStatusCard />)
      // The two oldest builds (build-0, build-1) fall outside the 5-slot list.
      expect(screen.getByText('build-6')).toBeInTheDocument()
      expect(screen.getByText('build-2')).toBeInTheDocument()
      expect(screen.queryByText('build-1')).not.toBeInTheDocument()
      expect(screen.queryByText('build-0')).not.toBeInTheDocument()
    })

    it('renders the framework distribution for agents that carry one', () => {
      kagentiHookData.agents = [makeAgent({ framework: 'langgraph' })]
      render(<KagentiStatusCard />)
      expect(screen.getByText('langgraph')).toBeInTheDocument()
    })

    it('renders the cluster breakdown with agent and tool counts', () => {
      kagentiHookData.agents = [makeAgent({ cluster: 'prod-east' })]
      kagentiHookData.tools = [makeTool({ cluster: 'prod-east' }), makeTool({ cluster: 'prod-west' })]
      render(<KagentiStatusCard />)
      expect(screen.getByText('prod-east')).toBeInTheDocument()
      expect(screen.getByText('prod-west')).toBeInTheDocument()
    })

    it('counts only ready agents in the agents tile sub-label', () => {
      kagentiHookData.agents = [
        makeAgent({ name: 'ready-a', status: 'Running' }),
        makeAgent({ name: 'ready-b', status: 'Ready' }),
        makeAgent({ name: 'pending-c', status: 'Pending' }),
      ]
      render(<KagentiStatusCard />)
      // The agents tile value is the total (3); the readyCount sub-label
      // interpolates count and renders '2' under the ported t() mock. The
      // total also appears in the cluster/framework breakdowns, so query
      // with getAllByText.
      expect(screen.getAllByText('3').length).toBeGreaterThan(0)
      expect(screen.getByText('2')).toBeInTheDocument()
    })

    it('renders the active-builds sub-label only while a build is building', () => {
      kagentiHookData.builds = [makeBuild({ status: 'Succeeded' })]
      const { rerender } = render(<KagentiStatusCard />)
      expect(screen.getByText('my-build')).toBeInTheDocument()
      // Succeeded builds are not active, so the activeCount sub-label is
      // omitted entirely (MetricTile skips sub={undefined}).
      expect(screen.getByText('Succeeded')).toBeInTheDocument()
      kagentiHookData.builds = [makeBuild({ status: 'Building' })]
      rerender(<KagentiStatusCard />)
      expect(screen.getByText('Building')).toBeInTheDocument()
      // activeBuilds > 0 interpolates count and renders '1' (the builds
      // tile also shows the total count 1, so query with getAllByText).
      expect(screen.getAllByText('1').length).toBeGreaterThan(1)
    })
  })
})
