import type { Theme } from '../types'

export const forest: Theme = {
  id: 'forest',
  name: 'Forest',
  description: 'Natural green woodland',
  dark: true,
  starField: false,
  glowEffects: false,
  gradientAccents: true,
  colors: {
    background: '150 30% 6%',
    foreground: '80 20% 85%',
    card: '150 30% 10%',
    cardForeground: '80 20% 85%',
    primary: '142 71% 45%',
    primaryForeground: '150 30% 6%',
    secondary: '150 30% 16%',
    secondaryForeground: '80 20% 85%',
    muted: '150 30% 16%',
    mutedForeground: '100 15% 50%',
    accent: '84 78% 40%',
    accentForeground: '150 30% 6%',
    destructive: '0 72% 51%',
    destructiveForeground: '0 0% 100%',
    border: '150 30% 20%',
    input: '150 30% 16%',
    ring: '142 71% 45%',
    brandPrimary: '#22c55e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#84cc16', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#10b981', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#22c55e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#eab308', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ef4444', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#06b6d4', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(10, 25, 15)',
    glassBorder: 'rgba(34, 197, 94, 0.2)',
    glassShadow: 'rgba(34, 197, 94, 0.1)',
    scrollbarThumb: 'rgba(34, 197, 94, 0.3)',
    scrollbarThumbHover: 'rgba(34, 197, 94, 0.5)',
    chartColors: ['#22c55e', '#84cc16', '#10b981', '#16a34a', '#15803d', '#4ade80', '#a3e635', '#34d399'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Lato', -apple-system, sans-serif",
    monoFamily: "'Inconsolata', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
