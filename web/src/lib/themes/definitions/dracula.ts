import type { Theme } from '../types'

export const dracula: Theme = {
  id: 'dracula',
  name: 'Dracula',
  description: 'Dark purple vampire theme',
  author: 'Zeno Rocha',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: true,
  colors: {
    background: '231 15% 18%',
    foreground: '60 30% 96%',
    card: '232 14% 21%',
    cardForeground: '60 30% 96%',
    primary: '265 89% 78%',
    primaryForeground: '231 15% 18%',
    secondary: '232 14% 25%',
    secondaryForeground: '60 30% 96%',
    muted: '232 14% 25%',
    mutedForeground: '228 8% 60%',
    accent: '135 94% 65%',
    accentForeground: '231 15% 18%',
    destructive: '0 100% 67%',
    destructiveForeground: '231 15% 18%',
    border: '232 14% 28%',
    input: '232 14% 25%',
    ring: '265 89% 78%',
    brandPrimary: '#bd93f9', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#50fa7b', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#ff79c6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#50fa7b', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#f1fa8c', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ff5555', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#8be9fd', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(40, 42, 54)',
    glassBorder: 'rgba(189, 147, 249, 0.2)',
    glassShadow: 'rgba(189, 147, 249, 0.15)',
    scrollbarThumb: 'rgba(189, 147, 249, 0.3)',
    scrollbarThumbHover: 'rgba(189, 147, 249, 0.5)',
    chartColors: ['#bd93f9', '#50fa7b', '#ff79c6', '#8be9fd', '#f1fa8c', '#ffb86c', '#ff5555', '#6272a4'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Fira Sans', -apple-system, sans-serif",
    monoFamily: "'Fira Code', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
