import type { Theme } from '../types'

export const nightOwl: Theme = {
  id: 'night-owl',
  name: 'Night Owl',
  description: 'A theme for night owls',
  author: 'Sarah Drasner',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: false,
  colors: {
    background: '207 56% 10%',
    foreground: '208 24% 84%',
    card: '207 56% 12%',
    cardForeground: '208 24% 84%',
    primary: '171 100% 41%',
    primaryForeground: '0 0% 0%',
    secondary: '207 56% 18%',
    secondaryForeground: '208 24% 84%',
    muted: '207 56% 18%',
    mutedForeground: '207 20% 55%',
    accent: '286 60% 67%',
    accentForeground: '0 0% 100%',
    destructive: '0 84% 60%',
    destructiveForeground: '0 0% 100%',
    border: '207 56% 20%',
    input: '207 56% 18%',
    ring: '171 100% 41%',
    brandPrimary: '#7fdbca', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#82aaff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#c792ea', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#22da6e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#ffcb8b', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ef5350', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#82aaff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(1, 22, 39)',
    glassBorder: 'rgba(127, 219, 202, 0.15)',
    glassShadow: 'rgba(127, 219, 202, 0.2)',
    scrollbarThumb: 'rgba(127, 219, 202, 0.3)',
    scrollbarThumbHover: 'rgba(127, 219, 202, 0.5)',
    chartColors: ['#7fdbca', '#82aaff', '#c792ea', '#ffcb8b', '#ef5350', '#22da6e', '#addb67', '#ecc48d'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Operator Mono', 'Fira Code', monospace",
    monoFamily: "'Operator Mono', 'Fira Code', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
