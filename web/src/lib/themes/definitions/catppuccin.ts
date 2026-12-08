import type { Theme } from '../types'

export const catppuccin: Theme = {
  id: 'catppuccin',
  name: 'Catppuccin',
  description: 'Soothing pastel cozy theme',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: true,
  colors: {
    background: '240 21% 12%',
    foreground: '226 64% 88%',
    card: '240 21% 15%',
    cardForeground: '226 64% 88%',
    primary: '267 84% 81%',
    primaryForeground: '240 21% 12%',
    secondary: '240 21% 19%',
    secondaryForeground: '226 64% 88%',
    muted: '240 21% 19%',
    mutedForeground: '228 24% 60%',
    accent: '316 72% 86%',
    accentForeground: '240 21% 12%',
    destructive: '343 81% 75%',
    destructiveForeground: '240 21% 12%',
    border: '240 21% 23%',
    input: '240 21% 19%',
    ring: '267 84% 81%',
    brandPrimary: '#cba6f7', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#f5c2e7', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#89b4fa', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#a6e3a1', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#f9e2af', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#f38ba8', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#89dceb', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(30, 30, 46)',
    glassBorder: 'rgba(203, 166, 247, 0.15)',
    glassShadow: 'rgba(203, 166, 247, 0.1)',
    scrollbarThumb: 'rgba(203, 166, 247, 0.3)',
    scrollbarThumbHover: 'rgba(203, 166, 247, 0.5)',
    chartColors: ['#cba6f7', '#f5c2e7', '#89b4fa', '#a6e3a1', '#f9e2af', '#fab387', '#f38ba8', '#89dceb'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Lexend', 'Inter', sans-serif",
    monoFamily: "'JetBrains Mono', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
