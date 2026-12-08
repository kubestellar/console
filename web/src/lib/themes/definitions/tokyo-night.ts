import type { Theme } from '../types'

export const tokyoNight: Theme = {
  id: 'tokyo-night',
  name: 'Tokyo Night',
  description: 'Japanese neon cityscape',
  dark: true,
  starField: true,
  glowEffects: true,
  gradientAccents: true,
  colors: {
    background: '235 18% 11%',
    foreground: '224 20% 80%',
    card: '235 18% 14%',
    cardForeground: '224 20% 80%',
    primary: '217 92% 76%',
    primaryForeground: '235 18% 11%',
    secondary: '235 18% 18%',
    secondaryForeground: '224 20% 80%',
    muted: '235 18% 18%',
    mutedForeground: '224 15% 55%',
    accent: '328 100% 76%',
    accentForeground: '235 18% 11%',
    destructive: '353 90% 65%',
    destructiveForeground: '235 18% 11%',
    border: '235 18% 22%',
    input: '235 18% 18%',
    ring: '217 92% 76%',
    brandPrimary: '#7aa2f7', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#bb9af7', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#f7768e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#9ece6a', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#e0af68', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#f7768e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#7dcfff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(26, 27, 38)',
    glassBorder: 'rgba(122, 162, 247, 0.15)',
    glassShadow: 'rgba(122, 162, 247, 0.15)',
    scrollbarThumb: 'rgba(122, 162, 247, 0.3)',
    scrollbarThumbHover: 'rgba(122, 162, 247, 0.5)',
    chartColors: ['#7aa2f7', '#bb9af7', '#9ece6a', '#e0af68', '#f7768e', '#7dcfff', '#73daca', '#ff9e64'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Noto Sans JP', 'Inter', sans-serif",
    monoFamily: "'JetBrains Mono', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
