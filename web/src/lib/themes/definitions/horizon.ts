import type { Theme } from '../types'

export const horizon: Theme = {
  id: 'horizon',
  name: 'Horizon',
  description: 'Warm dark theme',
  author: 'Jolaleye',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: true,
  colors: {
    background: '345 10% 10%',
    foreground: '18 9% 77%',
    card: '345 10% 12%',
    cardForeground: '18 9% 77%',
    primary: '353 85% 67%',
    primaryForeground: '0 0% 100%',
    secondary: '345 10% 17%',
    secondaryForeground: '18 9% 77%',
    muted: '345 10% 17%',
    mutedForeground: '345 8% 50%',
    accent: '27 89% 61%',
    accentForeground: '0 0% 0%',
    destructive: '353 85% 67%',
    destructiveForeground: '0 0% 100%',
    border: '345 10% 20%',
    input: '345 10% 17%',
    ring: '353 85% 67%',
    brandPrimary: '#e95678', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#fab795', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#b877db', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#09f7a0', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#fab795', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#e95678', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#25b0bc', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(28, 25, 27)',
    glassBorder: 'rgba(233, 86, 120, 0.15)',
    glassShadow: 'rgba(233, 86, 120, 0.2)',
    scrollbarThumb: 'rgba(233, 86, 120, 0.3)',
    scrollbarThumbHover: 'rgba(233, 86, 120, 0.5)',
    chartColors: ['#e95678', '#fab795', '#b877db', '#09f7a0', '#25b0bc', '#f09483', '#21bfc2', '#59e3e3'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Nunito', -apple-system, sans-serif",
    monoFamily: "'Fira Code', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
