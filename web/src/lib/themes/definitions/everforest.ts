import type { Theme } from '../types'

export const everforest: Theme = {
  id: 'everforest',
  name: 'Everforest',
  description: 'Comfortable green forest theme',
  author: 'sainnhe',
  dark: true,
  starField: false,
  glowEffects: false,
  gradientAccents: false,
  colors: {
    background: '150 9% 17%',
    foreground: '44 24% 78%',
    card: '150 9% 19%',
    cardForeground: '44 24% 78%',
    primary: '142 40% 55%',
    primaryForeground: '0 0% 0%',
    secondary: '150 9% 24%',
    secondaryForeground: '44 24% 78%',
    muted: '150 9% 24%',
    mutedForeground: '150 8% 50%',
    accent: '142 40% 55%',
    accentForeground: '0 0% 0%',
    destructive: '0 43% 62%',
    destructiveForeground: '0 0% 100%',
    border: '150 9% 27%',
    input: '150 9% 24%',
    ring: '142 40% 55%',
    brandPrimary: '#a7c080', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#7fbbb3', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#d699b6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#a7c080', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#dbbc7f', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#e67e80', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#7fbbb3', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(45, 51, 48)',
    glassBorder: 'rgba(167, 192, 128, 0.15)',
    glassShadow: 'rgba(167, 192, 128, 0.1)',
    scrollbarThumb: 'rgba(167, 192, 128, 0.2)',
    scrollbarThumbHover: 'rgba(167, 192, 128, 0.4)',
    chartColors: ['#a7c080', '#7fbbb3', '#d699b6', '#dbbc7f', '#e67e80', '#83c092', '#e69875', '#7fbbb3'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'JetBrains Mono', -apple-system, monospace",
    monoFamily: "'JetBrains Mono', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
