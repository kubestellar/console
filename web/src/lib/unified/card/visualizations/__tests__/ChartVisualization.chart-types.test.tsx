import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ChartVisualization } from '../ChartVisualization'
import type { CardContentChart } from '../../../types'

/**
 * Tests for ChartVisualization — Part 1 of the split.
 *
 * Covers the cartesian-style chart types: line, area, bar and donut
 * (series derivation from yAxis, line styles, legend toggling, custom
 * colors, axis mapping and bar/donut item shapes).
 *
 * Gauge/sparkline renderers live in useDataSource-unrelated part 2
 * (ChartVisualization.gauge-sparkline.test.tsx) and the composition-root
 * concerns (unknown type fallback, height, tooltip, CHART_THEME_COLORS
 * semantic tokens) live in ChartVisualization.test.tsx.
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

const DONUT_DATA = [
  { name: 'Running', value: 12 },
  { name: 'Pending', value: 3 },
  { name: 'Failed', value: 1 },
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
  // Line chart
  // -------------------------------------------------------------------------
  describe('line chart', () => {
    it('renders a line chart with series config', async () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu', label: 'CPU' }],
        xAxis: 'time',
      })

      // LazyEChart uses React.lazy + Suspense, so the first render shows
      // a skeleton fallback. Wait for the lazy module to resolve.
      expect(await screen.findByTestId('echarts-mock')).toBeInTheDocument()
      expect(lastOption).not.toBeNull()

      // Series should be type 'line'
      const series = lastOption!.series as Array<Record<string, unknown>>
      expect(series).toHaveLength(1)
      expect(series[0].type).toBe('line')
      expect(series[0].name).toBe('CPU')
    })

    it('derives series from yAxis string when series is absent', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        xAxis: 'time',
        yAxis: 'cpu',
      })

      const series = lastOption!.series as Array<Record<string, unknown>>
      expect(series).toHaveLength(1)
      expect(series[0].name).toBe('cpu')
    })

    it('derives series from yAxis array', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        xAxis: 'time',
        yAxis: ['cpu', 'memory'],
      })

      const series = lastOption!.series as Array<Record<string, unknown>>
      expect(series).toHaveLength(2)
      expect(series[0].name).toBe('cpu')
      expect(series[1].name).toBe('memory')
    })

    it('applies dashed line style', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu', style: 'dashed' }],
        xAxis: 'time',
      })

      const series = lastOption!.series as Array<Record<string, unknown>>
      const lineStyle = series[0].lineStyle as Record<string, unknown>
      expect(lineStyle.type).toBe('dashed')
    })

    it('applies dotted line style', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu', style: 'dotted' }],
        xAxis: 'time',
      })

      const series = lastOption!.series as Array<Record<string, unknown>>
      const lineStyle = series[0].lineStyle as Record<string, unknown>
      expect(lineStyle.type).toBe('dotted')
    })

    it('hides legend when showLegend is false', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
        xAxis: 'time',
        showLegend: false,
      })

      expect(lastOption!.legend).toBeUndefined()
    })

    it('uses custom series color', () => {
      const CUSTOM_COLOR = '#ff0000'
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu', color: CUSTOM_COLOR }],
        xAxis: 'time',
      })

      const series = lastOption!.series as Array<Record<string, unknown>>
      const lineStyle = series[0].lineStyle as Record<string, unknown>
      expect(lineStyle.color).toBe(CUSTOM_COLOR)
    })

    it('maps x-axis data from xAxis field', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
        xAxis: 'time',
      })

      const xAxis = lastOption!.xAxis as Record<string, unknown>
      expect(xAxis.data).toEqual(['Jan', 'Feb', 'Mar'])
    })

    it('defaults x-axis field to "time" when not provided', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
      })

      const xAxis = lastOption!.xAxis as Record<string, unknown>
      // Should use 'time' field by default
      expect(xAxis.data).toEqual(['Jan', 'Feb', 'Mar'])
    })

    it('accepts full CardAxisConfig for xAxis', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
        xAxis: { field: 'time', label: 'Month' },
      })

      const xAxis = lastOption!.xAxis as Record<string, unknown>
      expect(xAxis.data).toEqual(['Jan', 'Feb', 'Mar'])
    })

    it('sets yAxis label from CardAxisConfig', () => {
      renderChart({
        type: 'chart',
        chartType: 'line',
        series: [{ field: 'cpu' }],
        xAxis: 'time',
        yAxis: { field: 'cpu', label: 'Percentage' },
      })

      const yAxis = lastOption!.yAxis as Record<string, unknown>
      expect(yAxis.name).toBe('Percentage')
    })
  })

  // -------------------------------------------------------------------------
  // Area chart
  // -------------------------------------------------------------------------
  describe('area chart', () => {
    it('renders an area chart with areaStyle', () => {
      renderChart({
        type: 'chart',
        chartType: 'area',
        series: [{ field: 'cpu', label: 'CPU' }],
        xAxis: 'time',
      })

      expect(screen.getByTestId('echarts-mock')).toBeInTheDocument()
      const series = lastOption!.series as Array<Record<string, unknown>>
      expect(series).toHaveLength(1)
      // Area charts use type 'line' with areaStyle
      expect(series[0].type).toBe('line')
      expect(series[0].areaStyle).toBeDefined()
      const areaStyle = series[0].areaStyle as Record<string, unknown>
      expect(areaStyle.opacity).toBe(0.3)
    })

    it('maps multiple series with colors', () => {
      renderChart({
        type: 'chart',
        chartType: 'area',
        series: [
          { field: 'cpu', color: '#ff0000' },
          { field: 'memory', color: '#00ff00' },
        ],
        xAxis: 'time',
      })

      const series = lastOption!.series as Array<Record<string, unknown>>
      expect(series).toHaveLength(2)
      const area0 = series[0].areaStyle as Record<string, unknown>
      const area1 = series[1].areaStyle as Record<string, unknown>
      expect(area0.color).toBe('#ff0000')
      expect(area1.color).toBe('#00ff00')
    })
  })
  // -------------------------------------------------------------------------
  // Bar chart
  // -------------------------------------------------------------------------
  describe('bar chart', () => {
    it('renders a bar chart', () => {
      const barData = [
        { name: 'A', count: 10 },
        { name: 'B', count: 20 },
      ]
      renderChart(
        {
          type: 'chart',
          chartType: 'bar',
          series: [{ field: 'count' }],
          xAxis: 'name',
        },
        barData,
      )

      expect(screen.getByTestId('echarts-mock')).toBeInTheDocument()
      const series = lastOption!.series as Array<Record<string, unknown>>
      expect(series[0].type).toBe('bar')
      expect(series[0].data).toEqual([10, 20])
    })

    it('defaults x-axis to "name" field for bar charts', () => {
      const barData = [
        { name: 'X', val: 5 },
        { name: 'Y', val: 8 },
      ]
      renderChart(
        {
          type: 'chart',
          chartType: 'bar',
          series: [{ field: 'val' }],
        },
        barData,
      )

      const xAxis = lastOption!.xAxis as Record<string, unknown>
      expect(xAxis.data).toEqual(['X', 'Y'])
    })

    it('applies rounded border radius to bar items', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'bar',
          series: [{ field: 'count' }],
        },
        [{ name: 'A', count: 10 }],
      )

      const series = lastOption!.series as Array<Record<string, unknown>>
      const itemStyle = series[0].itemStyle as Record<string, unknown>
      expect(itemStyle.borderRadius).toEqual([4, 4, 0, 0])
    })
  })
  // -------------------------------------------------------------------------
  // Donut chart
  // -------------------------------------------------------------------------
  describe('donut chart', () => {
    it('renders a donut chart from data with name/value fields', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'donut',
          series: [{ field: 'value', primary: true }],
        },
        DONUT_DATA,
      )

      expect(screen.getByTestId('echarts-mock')).toBeInTheDocument()
      const series = lastOption!.series as Array<Record<string, unknown>>
      expect(series).toHaveLength(1)
      expect(series[0].type).toBe('pie')

      const pieData = series[0].data as Array<{ name: string; value: number }>
      expect(pieData).toHaveLength(3)
      expect(pieData[0].name).toBe('Running')
      expect(pieData[0].value).toBe(12)
    })

    it('uses label field when name is absent', () => {
      const labelData = [
        { label: 'Active', value: 5 },
        { label: 'Idle', value: 3 },
      ]
      renderChart(
        {
          type: 'chart',
          chartType: 'donut',
          series: [{ field: 'value' }],
        },
        labelData,
      )

      const series = lastOption!.series as Array<Record<string, unknown>>
      const pieData = series[0].data as Array<{ name: string }>
      expect(pieData[0].name).toBe('Active')
      expect(pieData[1].name).toBe('Idle')
    })

    it('falls back to "Item N" when no name or label', () => {
      const noNameData = [{ value: 10 }, { value: 20 }]
      renderChart(
        {
          type: 'chart',
          chartType: 'donut',
          series: [{ field: 'value' }],
        },
        noNameData,
      )

      const series = lastOption!.series as Array<Record<string, unknown>>
      const pieData = series[0].data as Array<{ name: string }>
      expect(pieData[0].name).toBe('Item 1')
      expect(pieData[1].name).toBe('Item 2')
    })

    it('renders with empty series array', () => {
      renderChart(
        {
          type: 'chart',
          chartType: 'donut',
          series: [],
        },
        DONUT_DATA,
      )

      // Should still render (data passed through directly)
      expect(screen.getByTestId('echarts-mock')).toBeInTheDocument()
    })
  })
})
