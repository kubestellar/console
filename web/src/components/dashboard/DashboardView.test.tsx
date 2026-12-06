import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/analytics')>()),
  emitDashboardLoaded: vi.fn(),
}))

// Mutable so tests can simulate the fresh-browser load sequence: rendered
// with the locally seeded/default card set, then the API load flipping
// isLoading true → false and replacing the set.
const mockDashboardState = {
  isLoading: false,
  hasLoadedOnce: false,
  localCards: [{ id: '1' }, { id: '2' }, { id: '3' }],
  activeNudge: null,
  autoRefresh: false,
  clusters: [],
  clustersError: null,
  currentCardTypes: [],
  dismissNudge: vi.fn(),
  getStatValue: vi.fn(() => ({ value: 0 })),
  handleAddRecommendedCard: vi.fn(),
  handleNudgeAction: vi.fn(),
  handleOpenDashboardCatalog: vi.fn(),
  handleRunHealthCheck: vi.fn(),
  isClustersLoading: false,
  isFetching: false,
  lastUpdated: null,
  navigate: vi.fn(),
  openAddCardModal: vi.fn(),
  openMissionSidebar: vi.fn(),
  setAutoRefresh: vi.fn(),
  triggerRefresh: vi.fn(),
  activeDragData: null,
  activeId: null,
  collisionDetection: vi.fn(),
  dashboard: null,
  dashboards: [],
  handleAddSingleCard: vi.fn(),
  handleConfigureCard: vi.fn(),
  handleCreateDashboard: vi.fn(),
  handleDragCancel: vi.fn(),
  handleDragEnd: vi.fn(),
  handleDragOver: vi.fn(),
  handleDragStart: vi.fn(),
  handleGridKeyDown: vi.fn(),
  handleHeightChange: vi.fn(),
  handleInsertAfter: vi.fn(),
  handleRegisterExpandTrigger: vi.fn(),
  handleRemoveCard: vi.fn(),
  handleWidthChange: vi.fn(),
  isCustomized: false,
  isDragging: false,
  isRefreshing: false,
  registerCardRef: vi.fn(),
  sensors: [],
  showDragHint: false,
}

vi.mock('./DashboardState', () => ({
  useDashboardState: () => mockDashboardState,
}))

import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DashboardView } from './DashboardView'
import { emitDashboardLoaded } from '../../lib/analytics'
import { runInteractionListeners, setUserHasInteracted } from '../../lib/analytics-core-state'

describe('DashboardView Component', () => {
  beforeEach(() => {
    vi.mocked(emitDashboardLoaded).mockClear()
    setUserHasInteracted(false)
    mockDashboardState.isLoading = false
    mockDashboardState.hasLoadedOnce = false
    mockDashboardState.localCards = [{ id: '1' }, { id: '2' }, { id: '3' }]
  })

  it('exports DashboardView component', () => {
    expect(DashboardView).toBeDefined()
    expect(typeof DashboardView).toBe('function')
  })

  it('emits ksc_dashboard_loaded once per settled dashboard render, after the interaction gate opens', () => {
    mockDashboardState.hasLoadedOnce = true
    render(
      <MemoryRouter initialEntries={['/']}>
        <DashboardView />
      </MemoryRouter>,
    )
    // The dashboard has settled, but the analytics interaction gate is
    // still closed (a direct landing): nothing is emitted yet, and the
    // event is held rather than dropped.
    expect(emitDashboardLoaded).not.toHaveBeenCalled()

    // The first interaction opens the gate and releases the held event:
    // dashboard_id main (pathToDashboardId of '/'), the settled card
    // count, not custom.
    setUserHasInteracted(true)
    runInteractionListeners()
    expect(emitDashboardLoaded).toHaveBeenCalledTimes(1)
    expect(emitDashboardLoaded).toHaveBeenCalledWith('main', 3, false)
  })

  it('emits immediately once the gate is already open', () => {
    setUserHasInteracted(true)
    mockDashboardState.hasLoadedOnce = true
    render(
      <MemoryRouter initialEntries={['/']}>
        <DashboardView />
      </MemoryRouter>,
    )
    expect(emitDashboardLoaded).toHaveBeenCalledTimes(1)
    expect(emitDashboardLoaded).toHaveBeenCalledWith('main', 3, false)
  })

  it('does not re-emit on re-renders of the same dashboard', () => {
    setUserHasInteracted(true)
    mockDashboardState.hasLoadedOnce = true
    const { rerender } = render(
      <MemoryRouter initialEntries={['/']}>
        <DashboardView />
      </MemoryRouter>,
    )
    rerender(
      <MemoryRouter initialEntries={['/']}>
        <DashboardView />
      </MemoryRouter>,
    )
    expect(emitDashboardLoaded).toHaveBeenCalledTimes(1)
  })

  it('drops the held event when the component unmounts before the gate opens', () => {
    mockDashboardState.hasLoadedOnce = true
    const { unmount } = render(
      <MemoryRouter initialEntries={['/']}>
        <DashboardView />
      </MemoryRouter>,
    )
    // Held (settled, gate still closed) ...
    expect(emitDashboardLoaded).not.toHaveBeenCalled()
    // ... but the user navigates away before interacting: unmount must
    // unsubscribe so the stale dashboard load is not counted.
    unmount()
    setUserHasInteracted(true)
    runInteractionListeners()
    expect(emitDashboardLoaded).not.toHaveBeenCalled()
  })

  it('counts the API-settled cards, not the pre-API seed set', () => {
    // A fresh browser renders the dashboard immediately with the locally
    // seeded default set (non-empty, so no skeleton) while the initial
    // load is still in flight: hasLoadedOnce false.
    setUserHasInteracted(true)
    mockDashboardState.hasLoadedOnce = false
    mockDashboardState.localCards = [
      { id: 'seed-1' }, { id: 'seed-2' }, { id: 'seed-3' }, { id: 'seed-4' },
      { id: 'seed-5' }, { id: 'seed-6' }, { id: 'seed-7' }, { id: 'seed-8' },
      { id: 'seed-9' }, { id: 'seed-10' },
    ]
    const { rerender } = render(
      <MemoryRouter initialEntries={['/']}>
        <DashboardView />
      </MemoryRouter>,
    )
    // Settled-looking but pre-load: the event must not fire on the seed set.
    expect(emitDashboardLoaded).not.toHaveBeenCalled()

    // The initial load completes (a warm refresh, so the UI stayed
    // rendered) and the API's two cards replace the seed set.
    mockDashboardState.hasLoadedOnce = true
    mockDashboardState.localCards = [{ id: 'api-1' }, { id: 'api-2' }]
    rerender(
      <MemoryRouter initialEntries={['/']}>
        <DashboardView />
      </MemoryRouter>,
    )

    expect(emitDashboardLoaded).toHaveBeenCalledTimes(1)
    expect(emitDashboardLoaded).toHaveBeenCalledWith('main', 2, false)
  })
})
