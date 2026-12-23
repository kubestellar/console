import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'

vi.mock('../../../lib/demoMode', () => ({
  isDemoMode: () => true, getDemoMode: () => true, isNetlifyDeployment: false,
  isDemoModeForced: false, canToggleDemoMode: () => true, setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(), subscribeDemoMode: () => () => {},
  isDemoToken: () => true, hasRealToken: () => false, setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
}))

vi.mock('../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useDemoMode')>()),
  getDemoMode: () => true, default: () => true,
  useDemoMode: () => ({ isDemoMode: true, toggleDemoMode: vi.fn(), setDemoMode: vi.fn() }),
  hasRealToken: () => false, isDemoModeForced: false, isNetlifyDeployment: false,
  canToggleDemoMode: () => true, isDemoToken: () => true, setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn(),
}))

vi.mock('../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/analytics')>()),
  emitNavigate: vi.fn(), emitLogin: vi.fn(), emitEvent: vi.fn(), analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(), emitCardExpanded: vi.fn(), emitCardRefreshed: vi.fn(),
  emitTipShown: vi.fn(),
}
))

vi.mock('../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({ usage: { total: 0, remaining: 0, used: 0 }, isLoading: false }),
  tokenUsageTracker: { getUsage: () => ({ total: 0, remaining: 0, used: 0 }), trackRequest: vi.fn(), getSettings: () => ({ enabled: false }) },
}))

import { RotatingTip } from '../RotatingTip'

describe('RotatingTip', () => {
  it('renders without crashing', () => {
    const { container } = render(<RotatingTip page="clusters" />)
    expect(container).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// Storage-denied regression arm (#26390): sessionStorage throws in private /
// incognito mode, on quota exceeded, and in sandboxed iframes. pickTip runs in
// useState initialization — a throw there crashes the whole component tree,
// so the tip rotation must degrade to a random pick instead.
// ---------------------------------------------------------------------------
describe('RotatingTip under storage denial (#26390)', () => {
  it('renders without crashing when sessionStorage access throws', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
      .mockImplementation(function (this: Storage) {
        if (this === sessionStorage) throw new DOMException('SecurityError')
        return null
      })
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage) {
        if (this === sessionStorage) throw new DOMException('QuotaExceededError')
      })

    const { container } = render(<RotatingTip page="clusters" />)
    expect(container).toBeTruthy()

    getItem.mockRestore()
    setItem.mockRestore()
  })
})
