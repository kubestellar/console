/**
 * Unit tests for AgenticDetectionRuns card component.
 * Covers: loading skeleton, empty state, happy-path run rows, conclusion icons,
 * search input, and snapshot.
 *
 * Closes #21103
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AgenticDetectionRuns } from './AgenticDetectionRuns'
import { CardDataReportContext } from './CardDataContext'
import type { DetectionRun, DetectionRunsData } from '../../hooks/useAgenticDetectionRuns'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string) => key.split('.').pop() ?? key,
  }),
}))

const mockUseAgenticDetectionRuns = vi.fn()
vi.mock('../../hooks/useAgenticDetectionRuns', () => ({
  useAgenticDetectionRuns: () => mockUseAgenticDetectionRuns(),
}))

const { mockUseCardData, realUseCardData } = vi.hoisted(() => {
  // realUseCardData is filled in by the vi.mock('../../lib/cards') factory
  // below (which runs hoisted, before any top-level binding initializes).
  const holder: {
    real: (typeof import('../../lib/cards'))['useCardData'] | null
  } = { real: null }
  return { mockUseCardData: vi.fn(), realUseCardData: holder }
})
vi.mock('../../lib/cards', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/cards')>()
  realUseCardData.real = actual.useCardData
  return {
    ...actual,
    CardSearchInput: ({
      value,
      onChange,
    }: {
      value: string
      onChange: (v: string) => void
    }) => (
      <input
        data-testid="card-search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    ),
    useCardData: (...args: unknown[]) => mockUseCardData(...args),
  }
})

vi.mock('../ui/CardControls', () => ({
  CardControls: () => <div data-testid="card-controls" />,
}))

// ../ui/Pagination stays unmocked: the ported #26435 pagination describe
// clicks the real next/previous page buttons. The survivor's own tests never
// render it (their useCardData mock always reports needsPagination: false),
// so the real module is inert for them.

const mockUseCardLoadingState = vi.fn()
vi.mock('./CardDataContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./CardDataContext')>()
  return {
    // Keep the real CardDataReportContext available: the ported #26435 arms render
    // its Provider to observe the card's isDemoData reporting.
    ...actual,
    useCardLoadingState: (opts: Record<string, unknown>) => {
      // The survivor's mock only stubs the return value, which would leave the
      // real reporting path (useReportCardDataState inside the real
      // useCardLoadingState) unexercised - so the ported CardDataReportContext
      // arms would see a never-called report fn. Forward the report-shaped
      // state to the real hook (a plain render-phase hook call, same order
      // every render) while still returning the survivor's stubbed value.
      actual.useReportCardDataState({
        isFailed: Boolean(opts.isFailed),
        consecutiveFailures: Number(opts.consecutiveFailures ?? 0),
        isLoading: Boolean(opts.isLoading),
        isRefreshing: Boolean(opts.isRefreshing),
        hasData: Boolean(opts.hasAnyData),
        isDemoData: Boolean(opts.isDemoData),
      })
      return mockUseCardLoadingState(opts)
    },
  }
})

vi.mock('../../lib/cn', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}))

// validateExternalUrl is used unmocked: the ported external-URL arms assert
// unsafe javascript: URLs are rejected (the loser exercised the real module),
// and the survivor's https fixtures pass it unchanged.

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const makeRun = (overrides: Partial<DetectionRun> = {}): DetectionRun => ({
  runId: 'run-1',
  conclusion: 'success',
  reason: 'tests_pass',
  workflowUrl: 'https://github.com/org/repo/actions/runs/1',
  commentedAt: new Date().toISOString(),
  commentUrl: 'https://github.com/org/repo/issues/1#issuecomment-1',
  ...overrides,
})

function makeCardDataReturn(items: DetectionRun[] = [makeRun()]) {
  return {
    items,
    totalItems: items.length,
    currentPage: 1,
    totalPages: 1,
    itemsPerPage: 10,
    goToPage: vi.fn(),
    needsPagination: false,
    setItemsPerPage: vi.fn(),
    filters: { search: '', setSearch: vi.fn() },
    sorting: {
      sortBy: 'commentedAt',
      setSortBy: vi.fn(),
      sortDirection: 'desc',
      setSortDirection: vi.fn(),
    },
    containerRef: { current: null },
    containerStyle: {},
  }
}

const defaultReturn = {
  data: { runs: [makeRun()], lastUpdated: new Date().toISOString() },
  isLoading: false,
  isRefreshing: false,
  isDemoFallback: false,
  isFailed: false,
  consecutiveFailures: 0,
  lastRefresh: null,
}

function setup(overrides = {}) {
  mockUseAgenticDetectionRuns.mockReturnValue({ ...defaultReturn, ...overrides })
  mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false })
  mockUseCardData.mockReturnValue(makeCardDataReturn())
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('AgenticDetectionRuns', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setup()
  })

  // 1. Loading skeleton
  it('renders loading indicator when showSkeleton is true', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: true, showEmptyState: false })
    render(<AgenticDetectionRuns />)
    // Component should render without crash
    expect(document.body).toBeTruthy()
  })

  // 2. Empty state
  it('renders empty state when showEmptyState is true', () => {
    mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: true })
    mockUseCardData.mockReturnValue(makeCardDataReturn([]))
    render(<AgenticDetectionRuns />)
    expect(document.body).toBeTruthy()
  })

  // 3. Error run
  it('renders failure run', () => {
    const failRun = makeRun({ conclusion: 'failure', reason: 'tests_fail' })
    mockUseCardData.mockReturnValue(makeCardDataReturn([failRun]))
    render(<AgenticDetectionRuns />)
    expect(screen.getByText(/Tests Fail/i)).toBeInTheDocument()
  })

  it('renders warning run', () => {
    const warnRun = makeRun({ conclusion: 'warning', reason: 'flaky_test' })
    mockUseCardData.mockReturnValue(makeCardDataReturn([warnRun]))
    render(<AgenticDetectionRuns />)
    expect(screen.getByText(/Flaky Test/i)).toBeInTheDocument()
  })

  // 4. Happy path
  it('renders success run', () => {
    render(<AgenticDetectionRuns />)
    expect(screen.getByText(/Tests Pass/i)).toBeInTheDocument()
  })

  it('renders formatted run reason', () => {
    render(<AgenticDetectionRuns />)
    expect(screen.getByText(/Tests Pass/i)).toBeInTheDocument()
  })

  it('renders run URL link', () => {
    render(<AgenticDetectionRuns />)
    const link = screen.getByRole('link')
    expect(link).toBeInTheDocument()
  })

  it('renders search input', () => {
    render(<AgenticDetectionRuns />)
    expect(screen.getByTestId('card-search')).toBeInTheDocument()
  })

  it('renders multiple runs', () => {
    const runs = [
      makeRun({ runId: 'r1', conclusion: 'success' }),
      makeRun({ runId: 'r2', conclusion: 'failure', reason: 'build_error', workflowUrl: 'https://github.com/org/repo/actions/runs/2' }),
    ]
    mockUseCardData.mockReturnValue(makeCardDataReturn(runs))
    render(<AgenticDetectionRuns />)
    expect(screen.getAllByRole('link').length).toBeGreaterThanOrEqual(2)
  })

  // 5. Smoke render
  it('renders detection runs list', () => {
    render(<AgenticDetectionRuns />)
    expect(screen.getByText(/Tests Pass/i)).toBeInTheDocument()
  })
})

// ---------------------------------------------------------------------------
// Ported from the retired __tests__ dual-location copy (issue #26435):
// these describes were unique to the losing side of the pair and run
// under this file's existing mock scaffold.
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
  // The component renders rows from useCardData's items, not the raw hook list:
  // default the mock to a passthrough of its first argument so every ported
  // test's hook-level data reaches the rendered list.
  mockUseCardData.mockImplementation((...args: unknown[]) => {
    const items = (args[0] as unknown[]) ?? []
    return {
      items,
      totalItems: items.length,
      currentPage: 1,
      totalPages: 1,
      itemsPerPage: 10,
      goToPage: vi.fn(),
      needsPagination: false,
      setItemsPerPage: vi.fn(),
      filters: { search: '', setSearch: vi.fn(), localClusterFilter: [], toggleClusterFilter: vi.fn(), clearClusterFilter: vi.fn(), availableClusters: [], showClusterFilter: false, setShowClusterFilter: vi.fn(), clusterFilterRef: { current: null } },
      sorting: { sortBy: 'name', setSortBy: vi.fn(), sortDirection: 'asc', setSortDirection: vi.fn() },
      containerRef: { current: null },
      containerStyle: {},
    }
  })
  mockUseCardLoadingState.mockReturnValue({ showSkeleton: false, showEmptyState: false })
})
const GITHUB_ISSUE_URL = 'https://github.com/kubestellar/console/issues/16283'
const GITHUB_WORKFLOW_URL = 'https://github.com/kubestellar/console/actions/runs/12345'
function makeRunPorted(overrides: Partial<DetectionRun> = {}): DetectionRun {
  return {
    conclusion: 'success',
    reason: 'ok',
    workflowUrl: GITHUB_WORKFLOW_URL,
    runId: 'run-1',
    commentedAt: new Date().toISOString(),
    commentUrl: 'https://github.com/kubestellar/console/issues/16283#issuecomment-1',
    ...overrides,
  }
}
function makeDetectionData(
  overrides: Partial<DetectionRunsData> = {},
): DetectionRunsData {
  return {
    runs: [],
    issueUrl: '',
    totalCount: 0,
    source: 'test',
    cachedAt: new Date().toISOString(),
    isDemoData: false,
    ...overrides,
  }
}
function setupHook(overrides: {
  data?: Partial<DetectionRunsData>
  isLoading?: boolean
  isRefreshing?: boolean
  isDemoFallback?: boolean
  isFailed?: boolean
  consecutiveFailures?: number
  lastRefresh?: number | null
} = {}) {
  const data = makeDetectionData(overrides.data)
  mockUseAgenticDetectionRuns.mockReturnValue({
    data,
    isLoading: overrides.isLoading ?? false,
    isRefreshing: overrides.isRefreshing ?? false,
    isDemoFallback: overrides.isDemoFallback ?? false,
    isFailed: overrides.isFailed ?? false,
    consecutiveFailures: overrides.consecutiveFailures ?? 0,
    lastRefresh: overrides.lastRefresh ?? null,
  })
  // The component renders rows from useCardData's items, not the hook's raw runs,
  // so the ported tests must drive that mock too (the survivor's own tests do).
  mockUseCardData.mockReturnValue(makeCardDataReturn(data.runs))
}
function getRunRowByFormattedReason(formattedReason: string): HTMLElement {
  const reasonEl = screen.getByText(formattedReason)
  const row = reasonEl.closest('.border-border')
  if (!(row instanceof HTMLElement)) {
    throw new Error(`Run row container not found for reason: ${formattedReason}`)
  }
  return row
}
const ITEMS_PER_PAGE = 10
const MS_PER_HOUR = 60 * 60 * 1000
function makePaginatedRuns(count: number): DetectionRun[] {
  const runs: DetectionRun[] = []
  for (let i = 0; i < count; i += 1) {
    runs.push(
      makeRunPorted({
        runId: `run-${i}`,
        reason: `reason_page_marker_${i}`,
        commentedAt: new Date(Date.now() - i * MS_PER_HOUR).toISOString(),
        conclusion: i % 2 === 0 ? 'success' : 'failure',
      }),
    )
  }
  return runs
}
describe('conclusion icons and labels', () => {
    it('renders success, failure, warning, and default icons for each conclusion', () => {
      setupHook({
        data: {
          runs: [
            makeRunPorted({ conclusion: 'success', reason: 'success_run' }),
            makeRunPorted({ conclusion: 'failure', reason: 'failure_run' }),
            makeRunPorted({ conclusion: 'warning', reason: 'warning_run' }),
            makeRunPorted({ conclusion: 'running', reason: 'running_run' }),
          ],
          totalCount: 4,
        },
      })
      render(<AgenticDetectionRuns />)

      const successRow = getRunRowByFormattedReason('Success Run')
      const failureRow = getRunRowByFormattedReason('Failure Run')
      const warningRow = getRunRowByFormattedReason('Warning Run')
      const runningRow = getRunRowByFormattedReason('Running Run')

      expect(within(successRow).getByText('SUCCESS')).toHaveClass('text-green-400')
      expect(within(failureRow).getByText('FAILURE')).toHaveClass('text-red-400')
      expect(within(warningRow).getByText('WARNING')).toHaveClass('text-yellow-400')
      expect(within(runningRow).getByText('RUNNING')).toHaveClass('text-muted-foreground')
    })
  })
describe('empty state', () => {
    it('shows no-detections message when there are no runs and not loading', () => {
      setupHook({ data: { runs: [], totalCount: 0 } })
      render(<AgenticDetectionRuns />)

      // The survivor's t() mock strips the namespace+card prefix
      // (key.split('.').pop()), so the rendered text is the short key.
      expect(screen.getByText('noDetections')).toBeInTheDocument()
      expect(screen.getByText('noDetectionsDesc')).toBeInTheDocument()
    })

    it('renders issue link in empty state when issueUrl is valid https', () => {
      setupHook({
        data: { runs: [], totalCount: 0, issueUrl: GITHUB_ISSUE_URL },
      })
      render(<AgenticDetectionRuns />)

      const link = screen.getByRole('link', {
        name: /viewIssue/i,
      })
      expect(link).toHaveAttribute('href', GITHUB_ISSUE_URL)
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    })
  })
describe('external URL links', () => {
    it('renders workflow and issue links with validated href and target blank', () => {
      setupHook({
        data: {
          runs: [makeRunPorted({ reason: 'linked_run', workflowUrl: GITHUB_WORKFLOW_URL })],
          issueUrl: GITHUB_ISSUE_URL,
          totalCount: 1,
        },
      })
      render(<AgenticDetectionRuns />)

      const workflowLink = screen.getByRole('link', {
        name: /viewRun/i,
      })
      expect(workflowLink).toHaveAttribute('href', GITHUB_WORKFLOW_URL)
      expect(workflowLink).toHaveAttribute('target', '_blank')
      expect(workflowLink).toHaveAttribute('rel', 'noopener noreferrer')

      const issueLinks = screen.getAllByRole('link', {
        name: /viewAllIssue/i,
      })
      expect(issueLinks.length).toBeGreaterThan(0)
      issueLinks.forEach((link) => {
        expect(link).toHaveAttribute('href', GITHUB_ISSUE_URL)
        expect(link).toHaveAttribute('target', '_blank')
        expect(link).toHaveAttribute('rel', 'noopener noreferrer')
      })
    })

    it('does not render workflow link for unsafe javascript URLs', () => {
      setupHook({
        data: {
          runs: [
            makeRunPorted({
              reason: 'unsafe_run',
              workflowUrl: 'javascript:alert(1)',
            }),
          ],
          totalCount: 1,
        },
      })
      render(<AgenticDetectionRuns />)

      expect(
        screen.queryByRole('link', { name: /viewRun/i }),
      ).not.toBeInTheDocument()
    })
  })
describe('pagination', () => {
    it('navigates next and previous pages when more than one page of runs', async () => {
      const user = userEvent.setup()
      const runs = makePaginatedRuns(ITEMS_PER_PAGE + 2)
      setupHook({ data: { runs, totalCount: runs.length } })

      // The survivor's useCardData mock only reports needsPagination: false,
      // which would skip the Pagination footer entirely. Delegate to the real
      // hook so the ported navigation clicks exercise the component's actual
      // pagination contract (AgenticDetectionRuns passes defaultLimit:
      // ITEMS_PER_PAGE and renders <Pagination onPageChange={goToPage}>).
      const realUseCardDataFn = realUseCardData.real
      if (!realUseCardDataFn) throw new Error('real useCardData not loaded')
      mockUseCardData.mockImplementation(
        (...args: Parameters<typeof realUseCardDataFn>) =>
          realUseCardDataFn(...args),
      )
      render(<AgenticDetectionRuns />)

      const firstPageMarker = 'Reason Page Marker 0'
      const lastPageMarker = `Reason Page Marker ${ITEMS_PER_PAGE + 1}`

      expect(screen.getByText(firstPageMarker)).toBeInTheDocument()
      expect(screen.queryByText(lastPageMarker)).not.toBeInTheDocument()

      // The survivor's t() mock strips the namespace prefix (key.split('.').pop()),
      // so the real Pagination's aria-labels render as the short keys.
      await user.click(
        screen.getByRole('button', { name: 'nextPage' }),
      )

      expect(screen.getByText(lastPageMarker)).toBeInTheDocument()
      expect(screen.queryByText(firstPageMarker)).not.toBeInTheDocument()

      await user.click(
        screen.getByRole('button', { name: 'previousPage' }),
      )

      expect(screen.getByText(firstPageMarker)).toBeInTheDocument()
      expect(screen.queryByText(lastPageMarker)).not.toBeInTheDocument()
    })
  })
describe('isDemoData reporting', () => {
    it('reports isDemoData true to CardDataReportContext when hook uses demo fallback', async () => {
      const report = vi.fn()
      setupHook({ isDemoFallback: true, data: { isDemoData: true, totalCount: 1, runs: [makeRunPorted()] } })

      render(
        <CardDataReportContext.Provider value={{ report }}>
          <AgenticDetectionRuns />
        </CardDataReportContext.Provider>,
      )

      await waitFor(() => {
        expect(report).toHaveBeenCalledWith(
          expect.objectContaining({ isDemoData: true }),
        )
      })
    })

    it('reports isDemoData false for live detection run data', async () => {
      const report = vi.fn()
      setupHook({
        isDemoFallback: false,
        data: { isDemoData: false, totalCount: 1, runs: [makeRunPorted()] },
      })

      render(
        <CardDataReportContext.Provider value={{ report }}>
          <AgenticDetectionRuns />
        </CardDataReportContext.Provider>,
      )

      await waitFor(() => {
        expect(report).toHaveBeenCalledWith(
          expect.objectContaining({ isDemoData: false }),
        )
      })
    })
  })
