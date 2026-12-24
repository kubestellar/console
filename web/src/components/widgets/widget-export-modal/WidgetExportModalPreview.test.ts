import { describe, it, expect, vi } from 'vitest'
import { getWidgetPreviewDimensions, getWidgetPreviewScale } from './WidgetExportModalPreview'
import type { WidgetConfig } from '../../../../lib/widgets/codeGenerator'

// Mock the widget registries with known dimensions (ported from the
// retired __tests__/ twin, issue #26436: getWidgetPreviewDimensions had
// no coverage in this suite).
vi.mock('../../../../lib/widgets/widgetRegistry', () => ({
  WIDGET_CARDS: {
    'cluster-health': { cardType: 'cluster-health', defaultSize: { width: 300, height: 200 } },
    'gpu-monitor': { cardType: 'gpu-monitor', defaultSize: { width: 400, height: 300 } },
  },
  WIDGET_STATS: {
    'cpu-usage': { statId: 'cpu-usage', size: { width: 120, height: 80 } },
    'memory-usage': { statId: 'memory-usage', size: { width: 140, height: 80 } },
    'pod-count': { statId: 'pod-count', size: { width: 100, height: 60 } },
  },
  WIDGET_TEMPLATES: {
    'cluster_overview': { templateId: 'cluster_overview', size: { width: 500, height: 400 } },
    'compact_stats': { templateId: 'compact_stats', size: { width: 200, height: 100 } },
  },
}))

// ---------------------------------------------------------------------------
// getWidgetPreviewScale — pure scaling helper
// Bounds: max 260 × 220 px (WIDGET_EXPORT_MODAL_PREVIEW_MAX_WIDTH/HEIGHT_PX)
// ---------------------------------------------------------------------------

describe('getWidgetPreviewScale', () => {
  it('returns 1 for null dimensions', () => {
    expect(getWidgetPreviewScale(null)).toBe(1)
  })

  it('returns 1 when the widget fits within both bounds', () => {
    // 200 × 180 is within 260 × 220
    expect(getWidgetPreviewScale({ width: 200, height: 180 })).toBe(1)
  })

  it('returns 1 when dimensions exactly match the bounds', () => {
    expect(getWidgetPreviewScale({ width: 260, height: 220 })).toBe(1)
  })

  it('scales down a widget that exceeds the max width', () => {
    // width=520 is 2× max (260) → scale = 260/520 = 0.5
    expect(getWidgetPreviewScale({ width: 520, height: 100 })).toBeCloseTo(0.5)
  })

  it('scales down a widget that exceeds the max height', () => {
    // height=440 is 2× max (220) → scale = 220/440 = 0.5
    expect(getWidgetPreviewScale({ width: 100, height: 440 })).toBeCloseTo(0.5)
  })

  it('uses the more constrained axis when both exceed bounds', () => {
    // width=520 → 260/520=0.5; height=550 → 220/550≈0.4 → use 0.4
    const expected = 220 / 550
    expect(getWidgetPreviewScale({ width: 520, height: 550 })).toBeCloseTo(expected)
  })

  it('never returns a scale greater than 1', () => {
    // Very small widget — should not magnify
    expect(getWidgetPreviewScale({ width: 50, height: 50 })).toBeLessThanOrEqual(1)
  })

  it('handles 1×1 dimensions without error', () => {
    expect(getWidgetPreviewScale({ width: 1, height: 1 })).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// getWidgetPreviewDimensions — ported from the retired __tests__/ twin
// (issue #26436): resolves a widget config's rendered dimensions from the
// registries, with stat-type combination semantics.
// ---------------------------------------------------------------------------

describe('getWidgetPreviewDimensions', () => {
  it('returns null when config is null', () => {
    expect(getWidgetPreviewDimensions(null)).toBeNull()
  })

  it('returns card defaultSize for card type config', () => {
    const config: WidgetConfig = {
      type: 'card',
      cardType: 'cluster-health',
      apiEndpoint: 'http://localhost:3000',
      refreshInterval: 30000,
      theme: 'dark',
    }
    expect(getWidgetPreviewDimensions(config)).toEqual({ width: 300, height: 200 })
  })

  it('returns null for unknown card type', () => {
    const config: WidgetConfig = {
      type: 'card',
      cardType: 'non-existent-card',
      apiEndpoint: 'http://localhost:3000',
      refreshInterval: 30000,
      theme: 'dark',
    }
    expect(getWidgetPreviewDimensions(config)).toBeNull()
  })

  it('returns combined dimensions for stat type (sum width, max height)', () => {
    const config: WidgetConfig = {
      type: 'stat',
      statIds: ['cpu-usage', 'memory-usage'],
      apiEndpoint: 'http://localhost:3000',
      refreshInterval: 30000,
      theme: 'dark',
    }
    const dims = getWidgetPreviewDimensions(config)
    expect(dims).toEqual({ width: 260, height: 80 }) // 120+140, max(80,80)
  })

  it('returns null for stat type with empty statIds', () => {
    const config: WidgetConfig = {
      type: 'stat',
      statIds: [],
      apiEndpoint: 'http://localhost:3000',
      refreshInterval: 30000,
      theme: 'dark',
    }
    expect(getWidgetPreviewDimensions(config)).toBeNull()
  })

  it('returns null for stat type with all unknown stat ids', () => {
    const config: WidgetConfig = {
      type: 'stat',
      statIds: ['unknown-stat-1', 'unknown-stat-2'],
      apiEndpoint: 'http://localhost:3000',
      refreshInterval: 30000,
      theme: 'dark',
    }
    expect(getWidgetPreviewDimensions(config)).toBeNull()
  })

  it('filters out unknown stat ids and computes from known ones', () => {
    const config: WidgetConfig = {
      type: 'stat',
      statIds: ['cpu-usage', 'unknown-stat'],
      apiEndpoint: 'http://localhost:3000',
      refreshInterval: 30000,
      theme: 'dark',
    }
    const dims = getWidgetPreviewDimensions(config)
    expect(dims).toEqual({ width: 120, height: 80 })
  })

  it('returns template size for template type config', () => {
    const config: WidgetConfig = {
      type: 'template',
      templateId: 'cluster_overview',
      apiEndpoint: 'http://localhost:3000',
      refreshInterval: 30000,
      theme: 'dark',
    }
    expect(getWidgetPreviewDimensions(config)).toEqual({ width: 500, height: 400 })
  })

  it('returns null for unknown template id', () => {
    const config: WidgetConfig = {
      type: 'template',
      templateId: 'non-existent-template',
      apiEndpoint: 'http://localhost:3000',
      refreshInterval: 30000,
      theme: 'dark',
    }
    expect(getWidgetPreviewDimensions(config)).toBeNull()
  })
})
