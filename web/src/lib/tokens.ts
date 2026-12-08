/**
 * Design Tokens — single source of truth for design values used in JS/TS code.
 *
 * CSS variables (index.css) remain the canonical source for Tailwind classes.
 * This file provides the same values for:
 * - Chart libraries (Recharts, D3) that need hex values
 * - Canvas rendering (games, animations)
 * - Dynamic style calculations
 *
 * IMPORTANT: Keep these in sync with CSS variables in index.css.
 * When adding a new color, add it to index.css first, then reference it here.
 */

// ============================================================================
// Stat Block Colors — color name → hex mapping for StatsOverview charts
// ============================================================================

export const STAT_BLOCK_COLORS: Record<string, string> = {
  purple: '#9333ea',
  green: '#10b981',   // Matches --color-success // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  orange: '#f97316', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  yellow: '#eab308', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  cyan: '#06b6d4', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  blue: '#3b82f6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  red: '#ef4444',     // Matches --color-error // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  gray: '#6b7280', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
}
