import type { Theme } from '../types'

export const batman: Theme = {
  id: 'batman',
  name: 'Batman',
  description: 'Dark Knight - black and yellow',
  author: 'Gotham',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: false,
  colors: {
    background: '0 0% 2%',
    foreground: '48 96% 53%',
    card: '0 0% 6%',
    cardForeground: '48 96% 53%',
    primary: '48 96% 53%',
    primaryForeground: '0 0% 0%',
    secondary: '0 0% 12%',
    secondaryForeground: '48 96% 53%',
    muted: '0 0% 15%',
    mutedForeground: '48 30% 50%',
    accent: '48 96% 53%',
    accentForeground: '0 0% 0%',
    destructive: '0 84% 50%',
    destructiveForeground: '0 0% 100%',
    border: '0 0% 18%',
    input: '0 0% 12%',
    ring: '48 96% 53%',
    brandPrimary: '#fbbf24', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#1a1a1a', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#4a4a4a', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#22c55e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#fbbf24', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#dc2626', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#fbbf24', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(0, 0, 0)',
    glassBorder: 'rgba(251, 191, 36, 0.2)',
    glassShadow: 'rgba(251, 191, 36, 0.15)',
    scrollbarThumb: 'rgba(251, 191, 36, 0.3)',
    scrollbarThumbHover: 'rgba(251, 191, 36, 0.5)',
    chartColors: ['#fbbf24', '#fcd34d', '#fef08a', '#ca8a04', '#a16207', '#854d0e', '#78716c', '#525252'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Roboto Condensed', 'Impact', sans-serif",
    monoFamily: "'Source Code Pro', monospace",
    weight: { normal: 400, medium: 500, semibold: 700, bold: 900 },
  },
}
