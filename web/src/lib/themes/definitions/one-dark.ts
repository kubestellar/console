import type { Theme } from '../types'

export const oneDark: Theme = {
  id: 'one-dark',
  name: 'One Dark',
  description: 'Atom\'s iconic dark theme',
  dark: true,
  starField: false,
  glowEffects: false,
  gradientAccents: false,
  colors: {
    background: '220 13% 18%',
    foreground: '220 14% 71%',
    card: '220 13% 21%',
    cardForeground: '220 14% 71%',
    primary: '207 82% 66%',
    primaryForeground: '220 13% 18%',
    secondary: '220 13% 25%',
    secondaryForeground: '220 14% 71%',
    muted: '220 13% 25%',
    mutedForeground: '220 10% 50%',
    accent: '95 38% 62%',
    accentForeground: '220 13% 18%',
    destructive: '355 65% 65%',
    destructiveForeground: '220 13% 18%',
    border: '220 13% 28%',
    input: '220 13% 25%',
    ring: '207 82% 66%',
    brandPrimary: '#61afef', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#98c379', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#c678dd', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#98c379', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#e5c07b', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#e06c75', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#61afef', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(40, 44, 52)',
    glassBorder: 'rgba(97, 175, 239, 0.15)',
    glassShadow: 'rgba(97, 175, 239, 0.1)',
    scrollbarThumb: 'rgba(97, 175, 239, 0.3)',
    scrollbarThumbHover: 'rgba(97, 175, 239, 0.5)',
    chartColors: ['#61afef', '#98c379', '#c678dd', '#e5c07b', '#e06c75', '#56b6c2', '#d19a66', '#abb2bf'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Inter', -apple-system, sans-serif",
    monoFamily: "'Fira Code', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
