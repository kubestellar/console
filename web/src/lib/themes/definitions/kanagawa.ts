import type { Theme } from '../types'

export const kanagawa: Theme = {
  id: 'kanagawa',
  name: 'Kanagawa',
  description: 'Dark theme inspired by Katsushika Hokusai',
  author: 'rebelot',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: false,
  colors: {
    background: '225 20% 12%',
    foreground: '45 12% 80%',
    card: '225 20% 14%',
    cardForeground: '45 12% 80%',
    primary: '196 63% 60%',
    primaryForeground: '0 0% 0%',
    secondary: '225 20% 20%',
    secondaryForeground: '45 12% 80%',
    muted: '225 20% 20%',
    mutedForeground: '225 12% 50%',
    accent: '330 50% 70%',
    accentForeground: '0 0% 0%',
    destructive: '0 60% 55%',
    destructiveForeground: '0 0% 100%',
    border: '225 20% 25%',
    input: '225 20% 20%',
    ring: '196 63% 60%',
    brandPrimary: '#7e9cd8', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#7fb4ca', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#d27e99', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#98bb6c', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#e6c384', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#c34043', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#7fb4ca', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(31, 31, 40)',
    glassBorder: 'rgba(126, 156, 216, 0.15)',
    glassShadow: 'rgba(126, 156, 216, 0.2)',
    scrollbarThumb: 'rgba(126, 156, 216, 0.3)',
    scrollbarThumbHover: 'rgba(126, 156, 216, 0.5)',
    chartColors: ['#7e9cd8', '#7fb4ca', '#d27e99', '#98bb6c', '#e6c384', '#c34043', '#a3d4d5', '#ff5d62'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Noto Sans JP', -apple-system, sans-serif",
    monoFamily: "'JetBrains Mono', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
