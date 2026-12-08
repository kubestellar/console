import type { Theme } from '../types'

export const matrix: Theme = {
  id: 'matrix',
  name: 'Matrix',
  description: 'Green digital rain',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: false,
  colors: {
    background: '0 0% 0%',
    foreground: '120 100% 50%',
    card: '120 100% 3%',
    cardForeground: '120 100% 50%',
    primary: '120 100% 50%',
    primaryForeground: '0 0% 0%',
    secondary: '120 100% 8%',
    secondaryForeground: '120 100% 50%',
    muted: '120 100% 8%',
    mutedForeground: '120 50% 35%',
    accent: '120 100% 40%',
    accentForeground: '0 0% 0%',
    destructive: '0 100% 50%',
    destructiveForeground: '0 0% 0%',
    border: '120 100% 15%',
    input: '120 100% 8%',
    ring: '120 100% 50%',
    brandPrimary: '#00ff00', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#00cc00', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#009900',
    success: '#00ff00', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#ffff00', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ff0000', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#00ff00', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(0, 10, 0)',
    glassBorder: 'rgba(0, 255, 0, 0.2)',
    glassShadow: 'rgba(0, 255, 0, 0.15)',
    scrollbarThumb: 'rgba(0, 255, 0, 0.3)',
    scrollbarThumbHover: 'rgba(0, 255, 0, 0.5)',
    chartColors: ['#00ff00', '#00cc00', '#00ff66', '#66ff00', '#00ff99', '#33ff33', '#99ff00', '#00ffcc'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Share Tech Mono', 'Courier New', monospace",
    monoFamily: "'Share Tech Mono', monospace",
    weight: { normal: 400, medium: 400, semibold: 400, bold: 400 },
  },
}
