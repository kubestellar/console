import type { Theme } from '../types'

export const ocean: Theme = {
  id: 'ocean',
  name: 'Ocean',
  description: 'Deep blue sea inspired',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: true,
  colors: {
    background: '210 50% 8%',
    foreground: '200 30% 90%',
    card: '210 50% 12%',
    cardForeground: '200 30% 90%',
    primary: '199 89% 48%',
    primaryForeground: '210 50% 8%',
    secondary: '210 50% 18%',
    secondaryForeground: '200 30% 90%',
    muted: '210 50% 18%',
    mutedForeground: '200 20% 55%',
    accent: '172 66% 50%',
    accentForeground: '210 50% 8%',
    destructive: '354 70% 54%',
    destructiveForeground: '0 0% 100%',
    border: '210 50% 22%',
    input: '210 50% 18%',
    ring: '199 89% 48%',
    brandPrimary: '#0ea5e9', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#22d3ee', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#14b8a6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#10b981', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#fbbf24', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ef4444', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#0ea5e9', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(10, 30, 50)',
    glassBorder: 'rgba(14, 165, 233, 0.2)',
    glassShadow: 'rgba(14, 165, 233, 0.15)',
    scrollbarThumb: 'rgba(14, 165, 233, 0.3)',
    scrollbarThumbHover: 'rgba(14, 165, 233, 0.5)',
    chartColors: ['#0ea5e9', '#22d3ee', '#14b8a6', '#06b6d4', '#0891b2', '#0284c7', '#38bdf8', '#67e8f9'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Nunito', -apple-system, sans-serif",
    monoFamily: "'Fira Code', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
