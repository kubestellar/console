import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ChartVisualization } from '../ChartVisualization'
import type { CardContentChart } from '../../../types'

/**
 * Tests for ChartVisualization — Part 2 of the split.
 *
 * Covers the gauge and sparkline renderers: value clamping, colour
 * thresholds (green/amber/red), empty data/series handling, hidden axes and
 * the "No series configured" message.
 *
 * Cartesian chart types (line/area/bar/donut) live in
 * ChartVisualization.chart-types.test.tsx; the composition-root concerns
 * (unknown type fallback, height, tooltip, CHART_THEME_COLORS semantic
 * tokens) live in ChartVisualization.test.tsx.
 */

// ---------------------------------------------------------------------------
// Mock echarts-for-react — capture the option prop for assertion
// ---------------------------------------------------------------------------

let lastOption: Record<string, unknown> | null = null

vi.mock('echarts-for-react', () => ({
  __esModule: true,
  default: (props: { option: Record<string, unknown>; style?: React.CSSProperties }) => {
    lastOption = props.option
    return <div data-testid="echarts-mock" style={props.style} />
  },
}))

vi.mock('../../../../constants', () => ({
  CHART_TOOLTIP_CONTENT_STYLE_GRAY: {
    backgroundColor: '#1f2937',
    borderColor: '#374151',
    borderRadius: '6px',
  },
  EMPHASIS_SHADOW_COLOR: 'rgba(0,0,0,0.5)',
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TIME_SERIES_DATA = [
  { time: 'Jan', cpu: 40, memory: 60 },
  { time: 'Feb', cpu: 55, memory: 70 },
  { time: 'Mar', cpu: 30, memory: 50 },
]

const GAUGE_DATA = [{ utilization: 75 }]

function renderChart(content: CardContentChart, data: unknown[] = TIME_SERIES_DATA) {
  lastOption = null
  return render(<ChartVisualization content={content} data={data} />)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ChartVisualization', () => {
  // -------------------------------------------------------------------------
  // Gauge chart
  // -------------------------------------------------------------------------
  describe('gauge chart', () => {
    it('renders a gauge with value percentage', async () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'gauge',
          series: [{ field: 'utilization' }],
        },
        GAUGE_DATA,
      )

      // LazyEChart resolves echarts-for-react asynchronously: await it rather
      // than asserting against the Suspense skeleton
      expect(await screen.findByTestId('echarts-mock')).toBeInTheDocument()
      // The gauge displays the percentage as text
      expect(screen.getByText('75%')).toBeInTheDocument()
    })

    it('clamps value above 100 to 100', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'gauge',
          series: [{ field: 'utilization' }],
        },
        [{ utilization: 150 }],
      )

      // The displayed text shows the raw value rounded, but the chart data is clamped
      expect(screen.getByText('150%')).toBeInTheDocument()
      const series = lastOption!.series as Array<Record<string, unknown>>
      const pieData = series[0].data as Array<{ value: number }>
      // Clamped: value portion should be 100
      expect(pieData[0].value).toBe(100)
    })

    it('clamps value below 0 to 0', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'gauge',
          series: [{ field: 'utilization' }],
        },
        [{ utilization: -10 }],
      )

      const series = lastOption!.series as Array<Record<string, unknown>>
      const pieData = series[0].data as Array<{ value: number }>
      expect(pieData[0].value).toBe(0)
    })

    it('uses green color for low values', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'gauge',
          series: [{ field: 'utilization' }],
        },
        [{ utilization: 50 }],
      )

      const series = lastOption!.series as Array<Record<string, unknown>>
      const pieData = series[0].data as Array<{ value: number; itemStyle: { color: string } }>
      expect(pieData[0].itemStyle.color).toBe('#22c55e')
    })

    it('uses amber color for medium values (70-89)', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'gauge',
          series: [{ field: 'utilization' }],
        },
        [{ utilization: 80 }],
      )

      const series = lastOption!.series as Array<Record<string, unknown>>
      const pieData = series[0].data as Array<{ value: number; itemStyle: { color: string } }>
      expect(pieData[0].itemStyle.color).toBe('#f59e0b')
    })

    it('uses red color for high values (>=90)', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'gauge',
          series: [{ field: 'utilization' }],
        },
        [{ utilization: 95 }],
      )

      const series = lastOption!.series as Array<Record<string, unknown>>
      const pieData = series[0].data as Array<{ value: number; itemStyle: { color: string } }>
      expect(pieData[0].itemStyle.color).toBe('#ef4444')
    })

    it('handles empty data gracefully', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'gauge',
          series: [{ field: 'utilization' }],
        },
        [],
      )

      expect(screen.getByText('0%')).toBeInTheDocument()
    })

    it('handles empty series gracefully', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'gauge',
          series: [],
        },
        GAUGE_DATA,
      )

      expect(screen.getByText('0%')).toBeInTheDocument()
    })
  })
  // -------------------------------------------------------------------------
  // Sparkline
  // -------------------------------------------------------------------------
  describe('sparkline', () => {
    it('renders a minimal sparkline chart', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'sparkline',
          series: [{ field: 'cpu' }],
        },
        TIME_SERIES_DATA,
      )

      expect(screen.getByTestId('echarts-mock')).toBeInTheDocument()
      const series = lastOption!.series as Array<Record<string, unknown>>
      expect(series).toHaveLength(1)
      expect(series[0].type).toBe('line')
      expect(series[0].data).toEqual([40, 55, 30])
    })

    it('hides axes in sparkline', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'sparkline',
          series: [{ field: 'cpu' }],
        },
        TIME_SERIES_DATA,
      )

      const yAxis = lastOption!.yAxis as Record<string, unknown>
      expect(yAxis.show).toBe(false)

      const xAxis = lastOption!.xAxis as Record<string, unknown>
      expect(xAxis.show).toBe(false)
    })

    it('shows message when no series configured', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'sparkline',
          series: [],
        },
        TIME_SERIES_DATA,
      )

      expect(screen.getByText('No series configured')).toBeInTheDocument()
    })

    it('uses custom color for sparkline', () => {
      const SPARK_COLOR = '#abcdef'
      renderChart(
        {
          type: 'chart',
          chartType: 'sparkline',
          series: [{ field: 'cpu', color: SPARK_COLOR }],
        },
        TIME_SERIES_DATA,
      )

      const series = lastOption!.series as Array<Record<string, unknown>>
      const lineStyle = series[0].lineStyle as Record<string, unknown>
      expect(lineStyle.color).toBe(SPARK_COLOR)
    })
  })
})
