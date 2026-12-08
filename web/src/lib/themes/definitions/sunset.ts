import type { Theme } from '../types'

export const sunset: Theme = {
  id: 'sunset',
  name: 'Sunset',
  description: 'Warm orange evening glow',
  dark: true,
  starField: true,
  glowEffects: true,
  gradientAccents: true,
  colors: {
    background: '20 30% 8%',
    foreground: '30 80% 90%',
    card: '20 30% 12%',
    cardForeground: '30 80% 90%',
    primary: '24 95% 53%',
    primaryForeground: '20 30% 8%',
    secondary: '20 30% 18%',
    secondaryForeground: '30 80% 90%',
    muted: '20 30% 18%',
    mutedForeground: '25 30% 55%',
    accent: '38 92% 50%',
    accentForeground: '20 30% 8%',
    destructive: '0 84% 60%',
    destructiveForeground: '0 0% 100%',
    border: '20 30% 22%',
    input: '20 30% 18%',
    ring: '24 95% 53%',
    brandPrimary: '#f97316', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#eab308', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#ef4444', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#22c55e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#eab308', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ef4444', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#f97316', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(30, 20, 15)',
    glassBorder: 'rgba(249, 115, 22, 0.2)',
    glassShadow: 'rgba(249, 115, 22, 0.15)',
    scrollbarThumb: 'rgba(249, 115, 22, 0.3)',
    scrollbarThumbHover: 'rgba(249, 115, 22, 0.5)',
    chartColors: ['#f97316', '#eab308', '#ef4444', '#fb923c', '#fbbf24', '#f59e0b', '#fcd34d', '#fdba74'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Poppins', -apple-system, sans-serif",
    monoFamily: "'JetBrains Mono', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
