import React from 'react'
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'

/**
 * Note: Back navigation for drill-down views is provided by DrillDownModal
 * and is tested in DrillDownModal.test.tsx (pop, goTo, close functions).
 */

vi.mock('../../../../lib/demoMode', () => ({
  isDemoMode: () => true,
  getDemoMode: () => true,
  isNetlifyDeployment: false,
  isDemoModeForced: false,
  canToggleDemoMode: () => true,
  setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(),
  subscribeDemoMode: () => () => {},
  isDemoToken: () => true,
  hasRealToken: () => false,
  setDemoToken: vi.fn(),
  isFeatureEnabled: () => true
}))

vi.mock('../../../../hooks/useDemoMode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/useDemoMode')>()),
  getDemoMode: () => true,
  default: () => true,
  useDemoMode: () => ({
    isDemoMode: true,
    toggleDemoMode: vi.fn(),
    setDemoMode: vi.fn()
  }),
  hasRealToken: () => false,
  isDemoModeForced: false,
  isNetlifyDeployment: false,
  canToggleDemoMode: () => true,
  isDemoToken: () => true,
  setDemoToken: vi.fn(),
  setGlobalDemoMode: vi.fn()
}))

vi.mock('../../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/analytics')>()),
  emitNavigate: vi.fn(),
  emitLogin: vi.fn(),
  emitEvent: vi.fn(),
  analyticsReady: Promise.resolve(),
  emitAddCardModalOpened: vi.fn(),
  emitCardExpanded: vi.fn(),
  emitCardRefreshed: vi.fn()
}))

vi.mock('../../../../hooks/useTokenUsage', () => ({
  useTokenUsage: () => ({
    usage: { total: 0, remaining: 0, used: 0 },
    isLoading: false
  }),
  tokenUsageTracker: {
    getUsage: () => ({ total: 0, remaining: 0, used: 0 }),
    trackRequest: vi.fn(),
    getSettings: () => ({ enabled: false })
  }
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: vi.fn() }
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children
}))

const resourcesData = vi.hoisted(() => ({
  clusters: [] as Array<Record<string, unknown>> | undefined,
  gpuNodes: [] as Array<Record<string, unknown>> | undefined
}))

vi.mock('../../../../hooks/useMCP', () => ({
  useClusters: () => ({
    deduplicatedClusters: resourcesData.clusters,
    isLoading: false
  }),
  useGPUNodes: () => ({ nodes: resourcesData.gpuNodes })
}))

vi.mock('../../../../hooks/useDrillDown', () => ({
  useDrillDown: () => ({
    state: { isOpen: true, stack: [], currentView: null },
    pop: vi.fn(),
    close: vi.fn()
  }),
  useDrillDownActions: () => ({ drillToCluster: vi.fn() })
}))

import { ResourcesDrillDown } from '../ResourcesDrillDown'

describe('ResourcesDrillDown', () => {
  beforeEach(() => {
    resourcesData.clusters = []
    resourcesData.gpuNodes = []
  })

  it('renders without crashing', () => {
    const { container } = render(<ResourcesDrillDown data={{}} />)
    expect(container).toBeTruthy()
  })

  it('sorts clusters by name and tolerates unavailable resource arrays', async () => {
    resourcesData.clusters = [
      { name: 'zeta', context: 'zeta', nodeCount: 1, podCount: 1 },
      { name: 'alpha', context: 'alpha', nodeCount: 1, podCount: 1 }
    ]

    const { container, findByText, rerender } = render(<ResourcesDrillDown data={{}} />)
    await findByText('alpha')
    const content = container.textContent || ''
    expect(content.indexOf('alpha')).toBeLessThan(content.indexOf('zeta'))

    resourcesData.clusters = undefined
    resourcesData.gpuNodes = undefined
    rerender(<ResourcesDrillDown data={{}} />)
    expect(container).toBeTruthy()
  })
})
