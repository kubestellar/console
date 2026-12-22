import type { ComponentType } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { GPUUsageTrend } from '../GPUUsageTrend'
import { GPUUtilization } from '../GPUUtilization'
import { ResourceTrend } from '../ResourceTrend'
import { appendTrendPoint, trendPointTime, trendPointsInRange } from '../trendHistory'

const MINUTE = 60_000
const NOW = new Date('2026-01-15T12:00:00Z').getTime()
const point = (minutesAgo: number, value: number) => ({ ...trendPointTime(NOW - minutesAgo * MINUTE), value })

describe('trendPointsInRange', () => {
  const history = [point(300, 1), point(40, 2), point(5, 3)]
  const summary = (range: '15m' | '1h' | '6h' | '24h') =>
    trendPointsInRange(history, range, NOW).map(p => [(NOW - p.timestamp) / MINUTE, p.value])

  it('keeps the points of the range and fills in both ends', () => {
    expect(summary('15m')).toEqual([[15, 2], [5, 3], [0, 3]])
    expect(summary('1h')).toEqual([[60, 1], [40, 2], [5, 3], [0, 3]])
    expect(summary('6h')).toEqual([[300, 1], [40, 2], [5, 3], [0, 3]])
  })

  it('draws a flat line when nothing changed inside the range', () => {
    expect(trendPointsInRange([point(120, 7)], '15m', NOW).map(p => p.value)).toEqual([7, 7])
  })

  it('returns nothing without history', () => {
    expect(trendPointsInRange([], '1h', NOW)).toEqual([])
  })
})

it('drops points older than a day when adding one', () => {
  expect(appendTrendPoint([point(25 * 60, 1), point(23 * 60, 2)], point(0, 3)).map(p => p.value)).toEqual([2, 3])
})

const usage = vi.hoisted(() => ({ value: 1 }))
vi.mock('../../charts/LazyEChart', () => ({
  LazyEChart: ({ option }: { option: { xAxis?: unknown; series: Array<{ data: number[] }> } }) =>
    option.xAxis ? <div data-testid="trend">{option.series[0].data.join(',')}</div> : null,
}))
vi.mock('../../../hooks/useMCP', () => ({
  useClusters: () => {
    const clusters = [{ name: 'c1', reachable: true, healthy: true, nodeCount: 1, podCount: 1, memoryGB: 1, cpuCores: usage.value }]
    return { deduplicatedClusters: clusters, clusters, isLoading: false, isRefreshing: false, isFailed: false, consecutiveFailures: 0 }
  },
}))
vi.mock('../../../hooks/useCachedData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useCachedData')>()),
  useCachedGPUNodes: () => ({
    nodes: [{ name: 'n1', cluster: 'c1', gpuType: 'A100', gpuCount: 8, gpuAllocated: usage.value }],
    isLoading: false, isRefreshing: false, isDemoFallback: false, isFailed: false, consecutiveFailures: 0, lastRefresh: null,
  }),
}))
vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => ({ selectedClusters: [], isAllClustersSelected: true }),
}))
vi.mock('../CardDataContext', () => ({
  useCardLoadingState: () => ({ showSkeleton: false, showEmptyState: false }),
  useCardDemoState: () => ({ shouldUseDemoData: false }),
}))

const cards: Record<string, ComponentType> = { GPUUsageTrend, GPUUtilization, ResourceTrend }

describe('time range selector', () => {
  beforeEach(() => {
    localStorage.clear()
    usage.value = 1
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => { vi.useRealTimers() })

  it.each(Object.entries(cards))('changes the data that %s plots', (_name, Card) => {
    // The changing prop makes the memoized card render again with the new usage
    const { rerender } = render(<Card />)
    const at = (minutes: number, value: number) => act(() => {
      vi.setSystemTime(NOW + minutes * MINUTE)
      usage.value = value
      rerender(<Card {...{ tick: minutes }} />)
    })
    at(100, 2)
    at(200, 3)

    const select = screen.getAllByRole('combobox').find(el => el.textContent?.includes('15 min')) as HTMLSelectElement
    fireEvent.change(select, { target: { value: '15m' } })
    expect(screen.getByTestId('trend').textContent).toBe('2,3')

    fireEvent.change(select, { target: { value: '6h' } })
    expect(screen.getByTestId('trend').textContent).toBe('1,2,3')
  })

  it('keeps the GPUUsageTrend history when a change arrives while a short range is selected', () => {
    const { rerender } = render(<GPUUsageTrend />)
    const at = (minutes: number, value: number) => act(() => {
      vi.setSystemTime(NOW + minutes * MINUTE)
      usage.value = value
      rerender(<GPUUsageTrend {...{ tick: minutes }} />)
    })
    for (let i = 1; i <= 18; i++) at(i * 10, (i % 8) + 1)
    const plotted = () => (screen.getByTestId('trend').textContent ?? '').split(',').length

    const select = screen.getAllByRole('combobox').find(el => el.textContent?.includes('15 min')) as HTMLSelectElement
    fireEvent.change(select, { target: { value: '15m' } })
    at(190, 8)
    fireEvent.change(select, { target: { value: '6h' } })
    expect(plotted()).toBe(20)
  })

  it('drops saved GPUUsageTrend points that have no timestamp', () => {
    localStorage.setItem('gpu-usage-trend-history', JSON.stringify({
      data: [{ time: '11:50', available: 8, allocated: 5, free: 3 }],
      timestamp: NOW,
    }))
    render(<GPUUsageTrend />)
    expect(screen.getByTestId('trend').textContent).toBe('1')
  })
})
