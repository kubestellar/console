import type { Theme } from '../types'

export const kubestellar: Theme = {
  id: 'kubestellar',
  name: 'KubeStellar',
  description: 'Clean professional dark theme',
  dark: true,
  starField: false,
  glowEffects: false,
  gradientAccents: false,
  colors: {
    background: '0 0% 4%',
    foreground: '0 0% 100%',
    card: '222 47% 8%',
    cardForeground: '0 0% 100%',
    primary: '252 73% 56%',
    primaryForeground: '0 0% 100%',
    secondary: '217 33% 17%',
    secondaryForeground: '0 0% 100%',
    muted: '217 33% 17%',
    mutedForeground: '215 20% 65%',
    accent: '252 73% 56%',
    accentForeground: '0 0% 100%',
    destructive: '0 84% 60%',
    destructiveForeground: '0 0% 100%',
    border: '217 33% 17%',
    input: '217 33% 17%',
    ring: '252 73% 56%',
    brandPrimary: '#9333ea',
    brandSecondary: '#3b82f6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#ec4899', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#10b981', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#f59e0b', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ef4444', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#06b6d4', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(17, 24, 39)',
    glassBorder: 'rgba(255, 255, 255, 0.1)',
    glassShadow: 'rgba(0, 0, 0, 0.3)',
    scrollbarThumb: 'rgba(255, 255, 255, 0.15)',
    scrollbarThumbHover: 'rgba(255, 255, 255, 0.25)',
    chartColors: ['#9333ea', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6', '#14b8a6'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    monoFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
