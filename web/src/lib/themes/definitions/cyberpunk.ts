import type { Theme } from '../types'

export const cyberpunk: Theme = {
  id: 'cyberpunk',
  name: 'Cyberpunk',
  description: 'Neon pink and cyan future',
  dark: true,
  starField: true,
  glowEffects: true,
  gradientAccents: true,
  colors: {
    background: '270 50% 5%',
    foreground: '180 100% 80%',
    card: '270 50% 8%',
    cardForeground: '180 100% 80%',
    primary: '328 100% 54%',
    primaryForeground: '0 0% 100%',
    secondary: '270 50% 15%',
    secondaryForeground: '180 100% 80%',
    muted: '270 50% 15%',
    mutedForeground: '270 30% 50%',
    accent: '180 100% 50%',
    accentForeground: '270 50% 5%',
    destructive: '0 100% 60%',
    destructiveForeground: '0 0% 100%',
    border: '270 50% 20%',
    input: '270 50% 15%',
    ring: '328 100% 54%',
    brandPrimary: '#ff2a6d', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#00ffff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#d300c5', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#39ff14', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#ffff00', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ff2a6d', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#00ffff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(20, 5, 30)',
    glassBorder: 'rgba(255, 42, 109, 0.3)',
    glassShadow: 'rgba(255, 42, 109, 0.2)',
    scrollbarThumb: 'rgba(255, 42, 109, 0.4)',
    scrollbarThumbHover: 'rgba(255, 42, 109, 0.6)',
    chartColors: ['#ff2a6d', '#00ffff', '#d300c5', '#39ff14', '#ffff00', '#ff6b35', '#05d9e8', '#f706cf'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Orbitron', 'Rajdhani', sans-serif",
    monoFamily: "'Share Tech Mono', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
