// Regression suite for the throughput unit label on the PDDisaggregation card
// (issue #26682): every throughput stat on the card and its server tiles renders
// values sourced from Prometheus `throughputTps` (generation tokens per second,
// `rate(vllm:generation_tokens_total[1m])`), so the label must read tokens/s -
// not `rps`, which overstates request throughput by roughly an order of
// magnitude on a decode replica.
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
  // The label under test is t('llmd.tokensPerSecond').toLowerCase() in the
  // component; resolve the key the way the real en/cards.json does so the
  // assertion pins the shipped string, not the mock.
  useTranslation: () => ({
    t: (key: string) => ({ 'llmd.tokensPerSecond': 'Tokens/s' }[key] ?? key),
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock('../../CardDataContext', () => ({
  // shouldUseDemoData must be truthy: PDDisaggregation only renders the
  // disaggregated split view (and its metric summary grid) when demo data is
  // in play; with a falsy value the "select a stack" empty state mounts and
  // the grid under test never exists.
  useCardDemoState: () => ({ shouldUseDemoData: true, showDemoBadge: true }),
  // The real hook returns void (it only reports state upward via context);
  // the no-op mock is the correct shape. The historical `{ data: ... }`
  // entry copied from the sibling suites was dead code silently overwritten
  // by this one.
  useReportCardDataState: () => {},
}))

vi.mock('../../../../hooks/usePrometheusMetrics', () => ({
  usePrometheusMetrics: () => ({ metrics: [] }),
}))

import PDDisaggregation from '../PDDisaggregation'
import { ServerCard } from '../PDDisaggregation.ServerCard'
import type { ServerStats } from '../PDDisaggregation.data'

describe('PDDisaggregation throughput unit label', () => {
  it('labels the per-replica tile throughput as tokens/s, not rps', () => {
    const server: ServerStats = {
      id: 'srv-1', name: 'decode-1', type: 'decode', load: 40, queueDepth: 0,
      throughput: 180, latencyMs: 42, gpuMemory: 55,
    }
    render(<ServerCard server={server} />)
    // The tile renders the value and the unit as separate JSX children
    // (`{server.throughput} {t('llmd.tokensPerSecond').toLowerCase()}`), so no
    // single text node holds the whole "180 tokens/s" string — match on the
    // container's normalized textContent instead of getByText('180').
    const tile = screen.getByText((_, el) =>
      el !== null && el.classList.contains('font-mono') && el.textContent === '180 tokens/s')
    expect(tile).toBeTruthy()
    expect(screen.queryAllByText(/^rps$/i)).toHaveLength(0)
  })

  it('labels the summary-grid throughput stats as tokens/s, not rps', () => {
    // Demo mode forces the disaggregation view with the metric summary grid.
    render(<PDDisaggregation />)
    // SVG elements expose className as an SVGAnimatedString, not a string, so
    // read the attribute rather than the property. Query the summary grid by
    // its class, then assert on the units inside it.
    const rendered = screen.getByText((_, el) =>
      el !== null && (el.getAttribute('class') ?? '').includes('grid-cols-5')
      && el.querySelectorAll('.text-xs.text-muted-foreground').length > 0)
    const units = within(rendered).getAllByText(/tokens\/s/i)
    expect(units.length).toBeGreaterThanOrEqual(2)
    expect(within(rendered).queryAllByText(/^rps$/i)).toHaveLength(0)
  })
})
