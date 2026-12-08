/**
 * UI constants for charts, thresholds, and shared visual styles.
 *
 * Centralises magic numbers used across dashboard cards and chart
 * components so they can be tuned from a single location.
 */

import type React from 'react'

// ── Chart dimensions ────────────────────────────────────────────────────
export const CHART_HEIGHT_STANDARD = 160
export const CHART_HEIGHT_COMPACT = 100
export const CHART_HEIGHT_SM = 128
export const CHART_HEIGHT_LG = 192
export const CHART_MIN_HEIGHT_PX = 200
export const CHART_MIN_HEIGHT_TALL_PX = 250

// ── Chart Theme (ECharts-compatible) ────────────────────────────────────
/**
 * Chart color theme organized as a structured object.
 * 
 * IMPORTANT: ECharts uses canvas-based rendering and does NOT support CSS variables.
 * These values MUST remain as raw hex/rgb strings for ECharts compatibility.
 * 
 * Values are read from CSS custom properties defined in index.css as --chart-*
 * at runtime. This allows theme switching while maintaining ECharts compatibility.
 * 
 * To swap themes: update the CSS variables in index.css.
 */

/**
 * Helper to read CSS custom property value from :root.
 * Returns the raw computed value (hex/rgba string) for ECharts canvas rendering.
 */
const getCSSVar = (name: string): string => {
  if (typeof window === 'undefined') return '' // SSR fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

export const CHART_THEME = {
  tooltip: {
    bg: getCSSVar('--chart-tooltip-bg') || '#1a1a2e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    border: getCSSVar('--chart-tooltip-border') || '#333',
    text: getCSSVar('--chart-tooltip-text') || '#e0e0e0', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    label: getCSSVar('--chart-tooltip-label') || '#ccc', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    fontSize: '12px',
    fontSizeCompact: '11px',
  },
  tooltipGray: {
    bg: getCSSVar('--chart-tooltip-gray-bg') || '#1f2937', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    border: getCSSVar('--chart-tooltip-gray-border') || '#374151',
    radius: '0.375rem',
  },
  grid: {
    stroke: getCSSVar('--chart-grid-stroke') || '#333',
  },
  axis: {
    stroke: getCSSVar('--chart-axis-stroke') || '#333',
    tick: getCSSVar('--chart-axis-tick') || '#888',
  },
  dataZoom: {
    border: getCSSVar('--chart-datazoom-border') || '#444',
    bg: getCSSVar('--chart-datazoom-bg') || 'rgba(50,50,50,0.3)',
    filler: getCSSVar('--chart-datazoom-filler') || 'rgba(68,114,196,0.15)',
    handle: getCSSVar('--chart-datazoom-handle') || '#666',
    text: getCSSVar('--chart-datazoom-text') || '#888',
    dataLine: getCSSVar('--chart-datazoom-data-line') || '#555',
    dataArea: getCSSVar('--chart-datazoom-data-area') || 'rgba(100,100,100,0.2)',
  },
  markLine: {
    label: getCSSVar('--chart-mark-line-label') || '#888',
    stroke: getCSSVar('--chart-mark-line-stroke') || '#666',
  },
  text: {
    white: getCSSVar('--chart-text-white') || '#fff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    muted: getCSSVar('--chart-text-muted') || '#aaa', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  emphasis: {
    shadow: getCSSVar('--chart-emphasis-shadow') || 'rgba(0,0,0,0.5)',
  },
  /**
   * Series palette — mirrors the `--chart-color-1..8` design tokens in
   * index.css (also overridden per-theme by ThemeContext).
   *
   * Prefer `getChartColor(n)` from `lib/chartColors` inside component render
   * paths: it re-reads the CSS variable on each call so a theme switch is
   * picked up, whereas this array is resolved once at module load.
   */
  series: [
    getCSSVar('--chart-color-1') || '#9333ea',
    getCSSVar('--chart-color-2') || '#3b82f6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    getCSSVar('--chart-color-3') || '#10b981', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    getCSSVar('--chart-color-4') || '#f59e0b', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    getCSSVar('--chart-color-5') || '#ef4444', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    getCSSVar('--chart-color-6') || '#06b6d4', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    getCSSVar('--chart-color-7') || '#8b5cf6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    getCSSVar('--chart-color-8') || '#14b8a6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  ],
} as const

/** Default ECharts series palette, sourced from the `--chart-color-*` tokens */
export const CHART_SERIES_COLORS = CHART_THEME.series

// ── Legacy exports (backward compatibility) ─────────────────────────────
export const CHART_TOOLTIP_BG = CHART_THEME.tooltip.bg
export const CHART_TOOLTIP_BORDER = CHART_THEME.tooltip.border
/** Standard font size for chart tooltip text */
export const CHART_TOOLTIP_FONT_SIZE = CHART_THEME.tooltip.fontSize
/** Compact font size for insight-card tooltips */
export const CHART_TOOLTIP_FONT_SIZE_COMPACT = CHART_THEME.tooltip.fontSizeCompact
/** Shared tooltip content style — used to extract bg/border for echarts tooltip config */
export const CHART_TOOLTIP_CONTENT_STYLE: React.CSSProperties = {
  backgroundColor: CHART_THEME.tooltip.bg,
  border: `1px solid ${CHART_THEME.tooltip.border}`,
  borderRadius: '8px',
  fontSize: CHART_THEME.tooltip.fontSize,
}
/** Tailwind-gray tooltip style for unified card system charts */
export const CHART_TOOLTIP_CONTENT_STYLE_GRAY: React.CSSProperties = {
  backgroundColor: CHART_THEME.tooltipGray.bg,
  border: `1px solid ${CHART_THEME.tooltipGray.border}`,
  borderRadius: CHART_THEME.tooltipGray.radius,
}
/** Semi-transparent black used for chart emphasis shadows */
export const EMPHASIS_SHADOW_COLOR = CHART_THEME.emphasis.shadow
export const CHART_GRID_STROKE = CHART_THEME.grid.stroke
export const CHART_AXIS_STROKE = CHART_THEME.axis.stroke
export const CHART_TICK_COLOR = CHART_THEME.axis.tick
/** DataZoom slider border color */
export const CHART_DATAZOOM_BORDER = CHART_THEME.dataZoom.border
/** DataZoom slider background overlay */
export const CHART_DATAZOOM_BG = CHART_THEME.dataZoom.bg
/** DataZoom slider selected-range filler */
export const CHART_DATAZOOM_FILLER = CHART_THEME.dataZoom.filler
/** DataZoom slider handle color */
export const CHART_DATAZOOM_HANDLE = CHART_THEME.dataZoom.handle
/** DataZoom label text color */
export const CHART_DATAZOOM_TEXT = CHART_THEME.dataZoom.text
/** DataZoom data-background line color */
export const CHART_DATAZOOM_DATA_LINE = CHART_THEME.dataZoom.dataLine
/** DataZoom data-background area color */
export const CHART_DATAZOOM_DATA_AREA = CHART_THEME.dataZoom.dataArea
/** Chart mark-line label color (secondary text on dark background) */
export const CHART_MARK_LINE_LABEL = CHART_THEME.markLine.label
/** Chart mark-line stroke color (dashed guide lines) */
export const CHART_MARK_LINE_STROKE = CHART_THEME.markLine.stroke
/** Tooltip item/content text — verified 13:1 contrast on CHART_TOOLTIP_BG (#1a1a2e) */ // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
export const CHART_TOOLTIP_TEXT_COLOR = CHART_THEME.tooltip.text
/** Tooltip label text — verified 11:1 contrast on CHART_TOOLTIP_BG (#1a1a2e) */ // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
export const CHART_TOOLTIP_LABEL_COLOR = CHART_THEME.tooltip.label
/** White text for high-contrast labels on dark chart elements (treemap tiles, legends) */
export const CHART_TEXT_WHITE = CHART_THEME.text.white
/** Muted secondary text for chart labels and axis names */
export const CHART_TEXT_MUTED = CHART_THEME.text.muted

// ── ECharts numeric font sizes (number, not string — ECharts API) ──────
/** Axis tick label font size (ECharts numeric) */
export const CHART_AXIS_FONT_SIZE = 10
/** Small axis label font size for dense charts (ECharts numeric) */
export const CHART_AXIS_FONT_SIZE_SM = 9
/** Standard tooltip / legend font size (ECharts numeric) */
export const CHART_BODY_FONT_SIZE = 12
/** Legend text font size for chart legends (ECharts numeric) */
export const CHART_LEGEND_FONT_SIZE = 11
/** Tiny marker label font size for map cluster markers (DOM px) */
export const CLUSTER_MARKER_FONT_SIZE = 8

// ── Kubectl proxy thresholds ────────────────────────────────────────────
export const MAX_CONCURRENT_KUBECTL_REQUESTS = 4
/** Hard cap on queued kubectl requests; prevents unbounded memory growth when WS is disconnected */
export const MAX_PENDING_KUBECTL_REQUESTS = 64
export const POD_RESTART_ISSUE_THRESHOLD = 5

// ── Clipboard feedback ───────────────────────────────────────────────
/** Duration (ms) to show "copied" feedback before resetting the icon */
export const COPY_FEEDBACK_TIMEOUT_MS = 2000

// ── Pagination ──────────────────────────────────────────────────────────
export const DEFAULT_PAGE_SIZE = 5

// ── Spacing (4px grid system — Tailwind p-1, p-2, gap-1, gap-2, etc.) ────
export const SPACING_XS = '2px'
export const SPACING_SM = '4px'
export const SPACING_MD = '8px'
export const SPACING_LG = '12px'
export const SPACING_XL = '16px'
export const SPACING_2XL = '20px'
export const SPACING_3XL = '24px'
export const SPACING_BORDER = '1px'

// ── Layout dimensions ──────────────────────────────────────────────────
/** Height of the top navbar in pixels (h-16 = 64px) */
export const NAVBAR_HEIGHT_PX = 64
/** Height of each status banner (network, demo, offline) in pixels — matches min-h-11 (44px) dismiss buttons */
export const BANNER_HEIGHT_PX = 44
/** Collapse mobile banner stacks into a summary row once this many alerts are active. */
export const MOBILE_BANNER_COLLAPSE_THRESHOLD = 2
/** Root CSS variable used to push non-dashboard content below the open filter panel. */
export const NAVBAR_FILTER_PANEL_OFFSET_CSS_VAR = '--navbar-filter-panel-offset'
/** Gap between the navbar and the expanded filter panel (mt-2 = 8px). */
export const NAVBAR_FILTER_PANEL_GAP_PX = 8
/**
 * Horizontal offset (in pixels) from the sidebar's right edge at which the
 * floating collapse + pin control container is anchored (see Sidebar.tsx).
 *
 * The value is negative so the container visually overlaps the sidebar's
 * `border-r` line by 1px. Without this overlap the sidebar border bleeds
 * through behind the control container (Issue 8843) — the sidebar uses a
 * translucent `glass` background and sits at `z-modal` while the control
 * container sits at `z-sticky`, so any gap between them lets the vertical
 * border line render beside/behind the icons.
 */
export const SIDEBAR_CONTROLS_LEFT_OFFSET_PX = -1

/**
 * Width reserved in the main content margin for the sidebar's floating
 * collapse + pin controls (see Sidebar.tsx). The control container is
 * anchored at `left: sidebarWidth + SIDEBAR_CONTROLS_LEFT_OFFSET_PX` with
 * `p-1` (4px padding) wrapping a `w-8` (32px) button, so the right edge
 * lands near `sidebarWidth + 39`. Main content must clear that end plus a
 * small breathing gap so page headers (e.g. the Dashboard title) are not
 * obscured by the button — issue 8891 reported the "D" in "Dashboard"
 * being visually clipped when this value was only 14px.
 *   button right edge (~39) + breathing gap (~9) = 48
 */
export const SIDEBAR_CONTROLS_OFFSET_PX = 48

/** Minimum 44×44px touch target size recommended by WCAG 2.5.5. */
export const TOUCH_TARGET_SIZE_CLASS = 'min-h-11 min-w-11'

/** Minimum 44px touch target height for text buttons and form controls. */
export const TOUCH_TARGET_HEIGHT_CLASS = 'min-h-11'
