import type { Theme } from '../types'

export const nord: Theme = {
  id: 'nord',
  name: 'Nord',
  description: 'Arctic north-bluish clean theme',
  author: 'Arctic Ice Studio',
  dark: true,
  starField: false,
  glowEffects: false,
  gradientAccents: false,
  colors: {
    background: '220 16% 16%',
    foreground: '218 27% 88%',
    card: '220 16% 20%',
    cardForeground: '218 27% 88%',
    primary: '213 32% 52%',
    primaryForeground: '220 16% 16%',
    secondary: '220 16% 24%',
    secondaryForeground: '218 27% 88%',
    muted: '220 16% 24%',
    mutedForeground: '219 20% 60%',
    accent: '179 25% 65%',
    accentForeground: '220 16% 16%',
    destructive: '354 42% 56%',
    destructiveForeground: '220 16% 16%',
    border: '220 16% 28%',
    input: '220 16% 24%',
    ring: '213 32% 52%',
    brandPrimary: '#5e81ac', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#88c0d0', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#81a1c1', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#a3be8c', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#ebcb8b', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#bf616a', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#88c0d0', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(46, 52, 64)',
    glassBorder: 'rgba(136, 192, 208, 0.15)',
    glassShadow: 'rgba(94, 129, 172, 0.1)',
    scrollbarThumb: 'rgba(94, 129, 172, 0.3)',
    scrollbarThumbHover: 'rgba(94, 129, 172, 0.5)',
    chartColors: ['#5e81ac', '#88c0d0', '#a3be8c', '#ebcb8b', '#bf616a', '#b48ead', '#81a1c1', '#8fbcbb'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'IBM Plex Sans', -apple-system, sans-serif",
    monoFamily: "'IBM Plex Mono', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
