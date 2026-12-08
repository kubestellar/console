import type { Theme } from '../types'

export const gruvbox: Theme = {
  id: 'gruvbox',
  name: 'Gruvbox',
  description: 'Retro groove warm colors',
  dark: true,
  starField: false,
  glowEffects: false,
  gradientAccents: false,
  colors: {
    background: '0 0% 16%',
    foreground: '43 59% 81%',
    card: '20 5% 20%',
    cardForeground: '43 59% 81%',
    primary: '27 99% 55%',
    primaryForeground: '0 0% 16%',
    secondary: '20 5% 24%',
    secondaryForeground: '43 59% 81%',
    muted: '20 5% 24%',
    mutedForeground: '40 20% 55%',
    accent: '61 66% 44%',
    accentForeground: '0 0% 16%',
    destructive: '6 96% 59%',
    destructiveForeground: '0 0% 16%',
    border: '20 5% 28%',
    input: '20 5% 24%',
    ring: '27 99% 55%',
    brandPrimary: '#fe8019', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#b8bb26', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#83a598', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#b8bb26', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#fabd2f', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#fb4934', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#83a598', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(40, 40, 40)',
    glassBorder: 'rgba(254, 128, 25, 0.2)',
    glassShadow: 'rgba(254, 128, 25, 0.1)',
    scrollbarThumb: 'rgba(254, 128, 25, 0.3)',
    scrollbarThumbHover: 'rgba(254, 128, 25, 0.5)',
    chartColors: ['#fe8019', '#b8bb26', '#83a598', '#fabd2f', '#fb4934', '#d3869b', '#8ec07c', '#ebdbb2'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'IBM Plex Sans', -apple-system, sans-serif",
    monoFamily: "'IBM Plex Mono', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
