import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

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
  canToggleDemoMode: () => true, isDemoToken: () => true, setDemoToken: vi.fn(),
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

const useModalStateMock = vi.hoisted(() => vi.fn())
vi.mock('../../../../lib/modals', () => ({
  useModalState: useModalStateMock,
}))

vi.mock('../../../../hooks/useTour', () => ({
  useTour: () => ({ startTour: null, hasCompletedTour: null }),
}))

vi.mock('../../../../lib/cn', () => ({
  cn: vi.fn(),
}))

import { LearnDropdown } from '../LearnDropdown'

describe('LearnDropdown', () => {
  it('renders without crashing', () => {
    useModalStateMock.mockReturnValue({ isOpen: false, close: vi.fn(), toggle: vi.fn() })
    const { container } = render(<MemoryRouter><LearnDropdown /></MemoryRouter>)
    expect(container).toBeTruthy()
  })

  it('gives the portaled dropdown a role="menu" container (#25907)', () => {
    useModalStateMock.mockReturnValue({ isOpen: true, close: vi.fn(), toggle: vi.fn() })
    render(<MemoryRouter><LearnDropdown /></MemoryRouter>)
    // The menu container portals to document.body, not the render container.
    const menu = document.querySelector('[role="menu"]')
    expect(menu).not.toBeNull()
    expect(menu).toHaveAttribute('aria-label')
  })
})
