import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ChartVisualization } from '../ChartVisualization'
import type { CardContentChart } from '../../../types'

/**
 * Tests for ChartVisualization — composition-root concerns (Part 3 of the
 * split, kept in the original file path so existing references keep working).
 *
 * Covers the dispatch fallback for unknown chart types, container height
 * (custom and default), tooltip config and the CHART_THEME_COLORS semantic
 * colour tokens applied across chart types.
 *
 * The per-chart-type renderers live in ChartVisualization.chart-types.test.tsx
 * (line/area/bar/donut) and ChartVisualization.gauge-sparkline.test.tsx
 * (gauge/sparkline).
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

function renderChart(content: CardContentChart, data: unknown[] = TIME_SERIES_DATA) {
  lastOption = null
  return render(<ChartVisualization content={content} data={data} />)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ChartVisualization', () => {
  // -------------------------------------------------------------------------
  // Unknown chart type
  // -------------------------------------------------------------------------
  describe('unknown chart type', () => {
    it('renders an error message for unknown chart type', () => {
      renderChart({
        type: 'chart',
        chartType: 'radar' as CardContentChart['chartType'],
      })

      expect(screen.getByText(/Unknown chart type: radar/)).toBeInTheDocument()
    })
  })
  // -------------------------------------------------------------------------
  // Custom height
  // -------------------------------------------------------------------------
  describe('height', () => {
    it('applies custom height to the container', () => {
      const CUSTOM_HEIGHT = 400
      const { container } = renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
        height: CUSTOM_HEIGHT,
      })

      const wrapper = container.firstChild as HTMLElement
      expect(wrapper.style.height).toBe(`${CUSTOM_HEIGHT}px`)
    })

    it('uses default height of 200 when not specified', () => {
      const DEFAULT_HEIGHT = 200
      const { container } = renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
      })

      const wrapper = container.firstChild as HTMLElement
      expect(wrapper.style.height).toBe(`${DEFAULT_HEIGHT}px`)
    })
  })
  // -------------------------------------------------------------------------
  // Tooltip config
  // -------------------------------------------------------------------------
  describe('tooltip', () => {
    it('includes tooltip config from constants', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
      })

      const tooltip = lastOption!.tooltip as Record<string, unknown>
      expect(tooltip.backgroundColor).toBe('#1f2937')
      expect(tooltip.borderColor).toBe('#374151')
    })
  })
  // -------------------------------------------------------------------------
  // CHART_THEME_COLORS usage (WCAG AA contrast tokens)
  // -------------------------------------------------------------------------
  describe('CHART_THEME_COLORS semantic tokens', () => {
    it('uses centralized axis label color in line chart', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
        xAxis: 'time',
      })

      const xAxis = lastOption!.xAxis as Record<string, unknown>
      const yAxis = lastOption!.yAxis as Record<string, unknown>
      const xLabel = xAxis.axisLabel as Record<string, unknown>
      const yLabel = yAxis.axisLabel as Record<string, unknown>
      expect(xLabel.color).toBe('#9ca3af')
      expect(yLabel.color).toBe('#9ca3af')
    })

    it('uses centralized axis line color in line chart', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
        xAxis: 'time',
      })

      const xAxis = lastOption!.xAxis as Record<string, unknown>
      const xAxisLine = xAxis.axisLine as { lineStyle: { color: string } }
      expect(xAxisLine.lineStyle.color).toBe('#4b5563')
    })

    it('uses centralized grid line color for yAxis splitLine', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
        xAxis: 'time',
      })

      const yAxis = lastOption!.yAxis as Record<string, unknown>
      const splitLine = yAxis.splitLine as { lineStyle: { color: string } }
      expect(splitLine.lineStyle.color).toBe('#374151')
    })

    it('uses centralized tooltip text color', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
        xAxis: 'time',
      })

      const tooltip = lastOption!.tooltip as Record<string, unknown>
      const textStyle = tooltip.textStyle as { color: string }
      expect(textStyle.color).toBe('#e5e7eb')
    })

    it('uses centralized legend text color', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
        xAxis: 'time',
        showLegend: true,
      })

      const legend = lastOption!.legend as Record<string, unknown>
      const textStyle = legend.textStyle as { color: string }
      expect(textStyle.color).toBe('#e5e7eb')
    })

    it('uses centralized gaugeRemaining color for gauge background', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'gauge',
          series: [{ field: 'utilization' }],
        },
        [{ utilization: 60 }],
      )

      const series = lastOption!.series as Array<Record<string, unknown>>
      const pieData = series[0].data as Array<{ value: number; name: string; itemStyle: { color: string } }>
      const remaining = pieData.find(d => d.name === 'remaining')
      expect(remaining!.itemStyle.color).toBe('#374151')
    })

    it('uses same theme colors consistently across bar chart axes', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'bar',
          series: [{ field: 'count' }],
          xAxis: 'name',
        },
        [{ name: 'A', count: 10 }],
      )

      const xAxis = lastOption!.xAxis as Record<string, unknown>
      const yAxis = lastOption!.yAxis as Record<string, unknown>
      const xLabel = xAxis.axisLabel as { color: string }
      const yLabel = yAxis.axisLabel as { color: string }
      // All chart types should use the same centralized colors
      expect(xLabel.color).toBe('#9ca3af')
      expect(yLabel.color).toBe('#9ca3af')
    })

    it('uses same theme colors consistently across area chart axes', () => {
      renderChart({
        type: 'chart',
        chartType: 'area',
        series: [{ field: 'cpu' }],
        xAxis: 'time',
      })

      const xAxis = lastOption!.xAxis as Record<string, unknown>
      const yAxis = lastOption!.yAxis as Record<string, unknown>
      const xLabel = xAxis.axisLabel as { color: string }
      const yLabel = yAxis.axisLabel as { color: string }
      expect(xLabel.color).toBe('#9ca3af')
      expect(yLabel.color).toBe('#9ca3af')
    })
  })
})
