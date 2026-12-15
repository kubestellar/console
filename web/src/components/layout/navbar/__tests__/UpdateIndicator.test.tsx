import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { readFileSync } from 'fs'
import { resolve } from 'path'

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

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock('../../../../hooks/useVersionCheck', () => ({
  // Real hook computes hasUpdate as a boolean via useMemo; mock must match
  // that shape or `if (!hasUpdate)` short-circuits on type coercion instead
  // of on the intended boolean value.
  useVersionCheck: () => ({ hasUpdate: false, latestRelease: null, channel: null, autoUpdateStatus: null, latestMainSHA: null, skipVersion: null }),
}))

vi.mock('../../../../hooks/useFeatureHints', () => ({
  useFeatureHints: () => ({ data: [], isLoading: false, error: null }),
}))

import { UpdateIndicator } from '../UpdateIndicator'
import { ToastProvider } from '../../../ui/Toast'

describe('UpdateIndicator', () => {
  it('renders nothing when there is no update available', () => {
    // useVersionCheck is mocked to return hasUpdate=false + no release, so the
    // component should early-return null. Assert on the DOM, not on whether
    // render() succeeded — `container` is always truthy if render didn't throw.
    const { container } = render(
      <MemoryRouter>
        <ToastProvider>
          <UpdateIndicator />
        </ToastProvider>
      </MemoryRouter>
    )
    expect(container.firstChild).toBeNull()
  })

  it('does not statically import WhatsNewModal so the markdown plugins stay out of the entry chunk', () => {
    // Regression pin for issue #25883: WhatsNewModal statically imports the
    // remark/rehype markdown plugins, so it must be lazy here: the navbar is
    // part of the eager app shell. The lazy seam is safeLazy(import(...)),
    // never a top-level static import.
    const source = readFileSync(
      resolve(__dirname, '../UpdateIndicator.tsx'),
      'utf-8',
    )
    // Match the exact import binding, not substrings: the analytics helper
    // emitWhatsNewModalOpened legitimately contains "WhatsNewModal" and would
    // false-positive a loose \{[^}]*WhatsNewModal[^}]*\} pattern.
    expect(source).not.toMatch(/import\s*\{[^}]*\bWhatsNewModal\b[^}]*\}\s*from/)
    expect(source).toContain("import('../../updates/WhatsNewModal')")
  })
})
