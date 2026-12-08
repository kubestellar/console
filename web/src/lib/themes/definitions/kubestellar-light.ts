import type { Theme } from '../types'

export const kubestellarLight: Theme = {
  id: 'kubestellar-light',
  name: 'KubeStellar Light',
  description: 'Clean light space theme',
  dark: false,
  starField: false,
  glowEffects: false,
  gradientAccents: true,
  colors: {
    background: '220 20% 97%',
    foreground: '224 71% 4%',
    card: '0 0% 100%',
    cardForeground: '224 71% 4%',
    primary: '252 73% 50%',
    primaryForeground: '0 0% 100%',
    secondary: '220 14% 92%',
    secondaryForeground: '224 71% 4%',
    muted: '220 14% 92%',
    mutedForeground: '220 9% 43%',
    accent: '220 14% 92%',
    accentForeground: '224 71% 4%',
    destructive: '0 84% 60%',
    destructiveForeground: '0 0% 100%',
    border: '220 13% 83%',
    input: '220 13% 87%',
    ring: '252 73% 50%',
    brandPrimary: '#9333ea',
    brandSecondary: '#3b82f6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#ec4899', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#10b981', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#f59e0b', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ef4444', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#06b6d4', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgba(255, 255, 255, 0.95)',
    glassBorder: 'rgba(0, 0, 0, 0.12)',
    glassShadow: 'rgba(0, 0, 0, 0.08)',
    scrollbarThumb: 'rgba(147, 51, 234, 0.25)',
    scrollbarThumbHover: 'rgba(147, 51, 234, 0.45)',
    chartColors: ['#9333ea', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6', '#14b8a6'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    monoFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
