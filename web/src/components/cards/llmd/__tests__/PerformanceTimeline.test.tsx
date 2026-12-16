import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../../../../lib/demoMode', () => ({
  isDemoMode: () => true, getDemoMode: () => true, isNetlifyDeployment: false,
  isDemoModeForced: false, canToggleDemoMode: () => true, setDemoMode: vi.fn(),
  toggleDemoMode: vi.fn(), subscribeDemoMode: () => () => {},
  isDemoToken: () => true, hasRealToken: () => false, setDemoToken: vi.fn(),
  isFeatureEnabled: () => true,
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

// Three reports with different sequence lengths, so three cells. Every metric is 1x, 2x, 3x a base
// value, which puts one cell at each end of the color scale.
vi.mock('../../../../hooks/useBenchmarkData', async () => {
  const { generateBenchmarkReports } = await import('../../../../lib/llmd/benchmarkMockData')
  const reports = generateBenchmarkReports().slice(0, 3)
  reports.forEach((report, index) => {
    const { throughput, latency } = report.results.request_performance.aggregate
    const scale = index + 1
    throughput.output_token_rate!.mean = 100 * scale
    latency.time_to_first_token!.p50 = 0.1 * scale
    latency.time_per_output_token!.p50 = 0.01 * scale
    latency.request_latency!.p99 = 0.5 * scale
  })
  return {
    useCachedBenchmarkReports: () => ({
      data: reports, isDemoFallback: false, isFailed: false, consecutiveFailures: 0,
      isLoading: false, isRefreshing: false, lastRefresh: null,
    }),
  }
})

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  LineChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Line: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}))

import PerformanceTimeline from '../PerformanceTimeline'

/** Legend labels on the red (left) and green (right) ends of the color bar. */
function legendEnds(container: HTMLElement) {
  const bar = container.querySelector('.bg-red-500\\/50')?.parentElement
  expect(bar?.firstElementChild?.className).toContain('bg-red')
  expect(bar?.lastElementChild?.className).toContain('bg-green')
  return { red: bar?.previousElementSibling?.textContent, green: bar?.nextElementSibling?.textContent }
}

/** Heatmap cells as [value, background color], lowest value first. */
function cellsByValue(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>('[style*="background-color"]')]
    .map(cell => {
      const text = cell.firstElementChild?.textContent ?? ''
      return [parseFloat(text) * (text.endsWith('k') ? 1000 : 1), cell.style.backgroundColor] as const
    })
    .sort((a, b) => a[0] - b[0])
}

const GREEN_CELL = /^rgba\(34, 197, 94/
const RED_CELL = /^rgba\(239, 68, 68/

describe('PerformanceTimeline', () => {
  it('renders without crashing', () => {
    const { container } = render(<PerformanceTimeline />)
    expect(container).toBeTruthy()
  })

  it('labels the green end High when higher values are better', () => {
    const { container } = render(<PerformanceTimeline />)
    const cells = cellsByValue(container)
    expect(cells).toHaveLength(3)
    expect(cells[0][1]).toMatch(RED_CELL)
    expect(cells[cells.length - 1][1]).toMatch(GREEN_CELL)
    expect(legendEnds(container)).toEqual({ red: 'Low', green: 'High' })
  })

  it.each(['TTFT p50', 'TPOT p50', 'p99 Latency'])('labels the green end Best on the %s tab, where lower is better', tab => {
    const { container } = render(<PerformanceTimeline />)
    fireEvent.click(screen.getByRole('button', { name: tab }))
    const cells = cellsByValue(container)
    expect(cells).toHaveLength(3)
    expect(cells[0][1]).toMatch(GREEN_CELL)
    expect(cells[cells.length - 1][1]).toMatch(RED_CELL)
    expect(legendEnds(container)).toEqual({ red: 'Worst', green: 'Best' })
  })
})
