import type { Theme } from '../types'

export const shadesOfPurple: Theme = {
  id: 'shades-of-purple',
  name: 'Shades of Purple',
  description: 'Bold purple developer theme',
  author: 'Ahmad Awais',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: true,
  colors: {
    background: '261 45% 15%',
    foreground: '0 0% 100%',
    card: '261 45% 17%',
    cardForeground: '0 0% 100%',
    primary: '269 97% 67%',
    primaryForeground: '0 0% 100%',
    secondary: '261 45% 22%',
    secondaryForeground: '0 0% 100%',
    muted: '261 45% 22%',
    mutedForeground: '261 30% 65%',
    accent: '48 100% 50%',
    accentForeground: '0 0% 0%',
    destructive: '0 84% 60%',
    destructiveForeground: '0 0% 100%',
    border: '261 45% 28%',
    input: '261 45% 22%',
    ring: '269 97% 67%',
    brandPrimary: '#a599e9', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#fad000', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#ff628c', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#3ad900', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#fad000', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ff628c', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#9effff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(30, 20, 52)',
    glassBorder: 'rgba(165, 153, 233, 0.2)',
    glassShadow: 'rgba(165, 153, 233, 0.3)',
    scrollbarThumb: 'rgba(165, 153, 233, 0.3)',
    scrollbarThumbHover: 'rgba(165, 153, 233, 0.5)',
    chartColors: ['#a599e9', '#fad000', '#ff628c', '#3ad900', '#9effff', '#ff9d00', '#e1efff', '#b362ff'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Operator Mono', 'Fira Code', monospace",
    monoFamily: "'Operator Mono', 'Fira Code', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
