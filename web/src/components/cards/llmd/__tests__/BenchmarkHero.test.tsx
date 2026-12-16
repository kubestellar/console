import React from 'react'
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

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

vi.mock('../../CardDataContext', () => ({
  useReportCardDataState: vi.fn(),
  useCardLoadingState: vi.fn(),
}))

const mockReports = vi.hoisted(() => ({ current: [] as unknown[] }))

vi.mock('../../../../hooks/useBenchmarkData', () => ({
  useCachedBenchmarkReports: () => ({ data: mockReports.current, isDemoFallback: null, isFailed: false, consecutiveFailures: 0, isLoading: false, isRefreshing: false, currentSince: null }),
  resetBenchmarkStream: vi.fn(),
}))

import BenchmarkHero from '../BenchmarkHero'
import { generateBenchmarkReports, type BenchmarkReport } from '../../../../lib/llmd/benchmarkMockData'

const engineOf = (report: BenchmarkReport) =>
  report.scenario.stack.find(c => c.standardized.kind === 'inference_engine')!.standardized

/** A disaggregated run and a vLLM run on the same model and hardware, with known metrics. */
function makeRuns() {
  const reports = structuredClone(generateBenchmarkReports())
  const run = reports.find(r => r.scenario.stack.some(c => c.standardized.role === 'prefill'))!
  const baseline = reports.find(r => engineOf(r).tool === 'vllm')!
  engineOf(baseline).model = engineOf(run).model
  engineOf(baseline).accelerator = engineOf(run).accelerator

  const setMetrics = (report: BenchmarkReport, tokensPerSecond: number, latencySeconds: number) => {
    const { throughput, latency } = report.results.request_performance.aggregate
    throughput.output_token_rate!.mean = tokensPerSecond
    latency.time_to_first_token!.p50 = latencySeconds
    latency.time_per_output_token!.p50 = latencySeconds
    latency.request_latency!.p50 = latencySeconds
  }
  setMetrics(run, 200, 0.1)
  setMetrics(baseline, 100, 0.4)
  return { run, baseline }
}

/** Text of the change figures, such as "100.0%". The GPU utilization has no decimals. */
const changeFigures = () => screen.queryAllByText(/^\d+\.\d%$/).map(el => el.textContent)

describe('BenchmarkHero', () => {
  beforeEach(() => {
    mockReports.current = []
  })

  it('renders without crashing', () => {
    const { container } = render(<BenchmarkHero />)
    expect(container).toBeTruthy()
  })

  it('shows the change from the baseline run for every metric', () => {
    const { run, baseline } = makeRuns()
    mockReports.current = [run, baseline]
    render(<BenchmarkHero />)
    expect(changeFigures()).toEqual(['100.0%', '75.0%', '75.0%', '75.0%'])
  })

  it('hides the change figures when there is no baseline run', () => {
    const { run } = makeRuns()
    mockReports.current = [run]
    render(<BenchmarkHero />)
    expect(screen.getByText('Output Throughput')).toBeInTheDocument()
    expect(changeFigures()).toEqual([])
  })

  it('does not compare a run with itself', () => {
    const { baseline } = makeRuns()
    mockReports.current = [baseline]
    render(<BenchmarkHero />)
    expect(screen.getByText('Output Throughput')).toBeInTheDocument()
    expect(changeFigures()).toEqual([])
  })

  it.each(['run', 'baseline'] as const)('hides only the TTFT change when the %s has no TTFT', missing => {
    const runs = makeRuns()
    delete runs[missing].results.request_performance.aggregate.latency.time_to_first_token
    mockReports.current = [runs.run, runs.baseline]
    render(<BenchmarkHero />)
    expect(changeFigures()).toEqual(['100.0%', '75.0%', '75.0%'])
  })
})
