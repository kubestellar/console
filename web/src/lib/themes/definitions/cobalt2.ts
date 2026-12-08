import type { Theme } from '../types'

export const cobalt2: Theme = {
  id: 'cobalt2',
  name: 'Cobalt2',
  description: 'Deep blue developer theme',
  author: 'Wes Bos',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: false,
  colors: {
    background: '214 100% 12%',
    foreground: '0 0% 100%',
    card: '214 100% 14%',
    cardForeground: '0 0% 100%',
    primary: '48 100% 50%',
    primaryForeground: '0 0% 0%',
    secondary: '214 100% 20%',
    secondaryForeground: '0 0% 100%',
    muted: '214 100% 20%',
    mutedForeground: '214 50% 60%',
    accent: '48 100% 50%',
    accentForeground: '0 0% 0%',
    destructive: '0 84% 60%',
    destructiveForeground: '0 0% 100%',
    border: '214 100% 25%',
    input: '214 100% 20%',
    ring: '48 100% 50%',
    brandPrimary: '#ffc600', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#0088ff',
    brandTertiary: '#fb94ff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#3ad900', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#ffc600', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ff628c', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#0088ff',
    glassBackground: 'rgb(25, 60, 97)',
    glassBorder: 'rgba(255, 198, 0, 0.2)',
    glassShadow: 'rgba(255, 198, 0, 0.2)',
    scrollbarThumb: 'rgba(255, 198, 0, 0.3)',
    scrollbarThumbHover: 'rgba(255, 198, 0, 0.5)',
    chartColors: ['#ffc600', '#0088ff', '#fb94ff', '#3ad900', '#ff628c', '#80fcff', '#9effff', '#ff9d00'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Operator Mono', 'Dank Mono', monospace",
    monoFamily: "'Operator Mono', 'Dank Mono', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
