import type { Theme } from '../types'

export const solarizedDark: Theme = {
  id: 'solarized-dark',
  name: 'Solarized Dark',
  description: 'Precision colors for machines and people',
  author: 'Ethan Schoonover',
  dark: true,
  starField: false,
  glowEffects: false,
  gradientAccents: false,
  colors: {
    background: '192 100% 5%',
    foreground: '186 13% 59%',
    card: '192 81% 9%',
    cardForeground: '186 13% 59%',
    primary: '205 69% 49%',
    primaryForeground: '192 100% 5%',
    secondary: '192 44% 14%',
    secondaryForeground: '186 13% 59%',
    muted: '192 44% 14%',
    mutedForeground: '194 14% 40%',
    accent: '175 59% 40%',
    accentForeground: '192 100% 5%',
    destructive: '1 71% 52%',
    destructiveForeground: '192 100% 5%',
    border: '192 44% 18%',
    input: '192 44% 14%',
    ring: '205 69% 49%',
    brandPrimary: '#268bd2', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#2aa198', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#859900',
    success: '#859900',
    warning: '#b58900', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#dc322f', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#268bd2', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(0, 43, 54)',
    glassBorder: 'rgba(38, 139, 210, 0.2)',
    glassShadow: 'rgba(38, 139, 210, 0.1)',
    scrollbarThumb: 'rgba(38, 139, 210, 0.3)',
    scrollbarThumbHover: 'rgba(38, 139, 210, 0.5)',
    chartColors: ['#268bd2', '#2aa198', '#859900', '#b58900', '#dc322f', '#d33682', '#6c71c4', '#cb4b16'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Source Sans Pro', -apple-system, sans-serif",
    monoFamily: "'Source Code Pro', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
