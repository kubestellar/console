import type { Theme } from '../types'

export const rosePine: Theme = {
  id: 'rose-pine',
  name: 'Rosé Pine',
  description: 'Elegant soho vibes',
  author: 'Rosé Pine',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: true,
  colors: {
    background: '249 22% 12%',
    foreground: '245 50% 91%',
    card: '247 23% 15%',
    cardForeground: '245 50% 91%',
    primary: '2 55% 83%',
    primaryForeground: '249 22% 12%',
    secondary: '249 15% 20%',
    secondaryForeground: '245 50% 91%',
    muted: '249 15% 20%',
    mutedForeground: '249 12% 52%',
    accent: '189 43% 73%',
    accentForeground: '249 22% 12%',
    destructive: '343 76% 68%',
    destructiveForeground: '249 22% 12%',
    border: '249 15% 24%',
    input: '249 15% 20%',
    ring: '2 55% 83%',
    brandPrimary: '#ebbcba', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#9ccfd8', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#c4a7e7', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#9ccfd8', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#f6c177', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#eb6f92', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#31748f',
    glassBackground: 'rgb(35, 33, 54)',
    glassBorder: 'rgba(235, 188, 186, 0.15)',
    glassShadow: 'rgba(235, 188, 186, 0.1)',
    scrollbarThumb: 'rgba(235, 188, 186, 0.3)',
    scrollbarThumbHover: 'rgba(235, 188, 186, 0.5)',
    chartColors: ['#ebbcba', '#9ccfd8', '#c4a7e7', '#f6c177', '#eb6f92', '#31748f', '#e0def4', '#908caa'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Quicksand', -apple-system, sans-serif",
    monoFamily: "'Cascadia Code', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
