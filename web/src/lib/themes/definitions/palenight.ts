import type { Theme } from '../types'

export const palenight: Theme = {
  id: 'palenight',
  name: 'Palenight',
  description: 'Material palenight colors',
  author: 'Mattia Astorino',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: false,
  colors: {
    background: '229 27% 16%',
    foreground: '225 14% 77%',
    card: '229 27% 18%',
    cardForeground: '225 14% 77%',
    primary: '261 51% 71%',
    primaryForeground: '0 0% 100%',
    secondary: '229 27% 22%',
    secondaryForeground: '225 14% 77%',
    muted: '229 27% 22%',
    mutedForeground: '229 15% 55%',
    accent: '177 70% 57%',
    accentForeground: '0 0% 0%',
    destructive: '0 70% 64%',
    destructiveForeground: '0 0% 100%',
    border: '229 27% 25%',
    input: '229 27% 22%',
    ring: '261 51% 71%',
    brandPrimary: '#c792ea', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#82aaff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#89ddff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#c3e88d', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#ffcb6b', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#f07178', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#82aaff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(41, 45, 62)',
    glassBorder: 'rgba(199, 146, 234, 0.15)',
    glassShadow: 'rgba(199, 146, 234, 0.2)',
    scrollbarThumb: 'rgba(199, 146, 234, 0.3)',
    scrollbarThumbHover: 'rgba(199, 146, 234, 0.5)',
    chartColors: ['#c792ea', '#82aaff', '#89ddff', '#c3e88d', '#ffcb6b', '#f07178', '#f78c6c', '#ff5370'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Roboto', -apple-system, sans-serif",
    monoFamily: "'Fira Code', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
