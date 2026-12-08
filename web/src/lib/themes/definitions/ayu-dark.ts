import type { Theme } from '../types'

export const ayuDark: Theme = {
  id: 'ayu-dark',
  name: 'Ayu Dark',
  description: 'Simple, bright colors on dark',
  author: 'Ike Ku',
  dark: true,
  starField: false,
  glowEffects: false,
  gradientAccents: false,
  colors: {
    background: '220 21% 11%',
    foreground: '40 14% 80%',
    card: '220 21% 13%',
    cardForeground: '40 14% 80%',
    primary: '35 100% 50%',
    primaryForeground: '0 0% 0%',
    secondary: '220 21% 18%',
    secondaryForeground: '40 14% 80%',
    muted: '220 21% 18%',
    mutedForeground: '220 10% 50%',
    accent: '35 100% 50%',
    accentForeground: '0 0% 0%',
    destructive: '0 70% 55%',
    destructiveForeground: '0 0% 100%',
    border: '220 21% 20%',
    input: '220 21% 18%',
    ring: '35 100% 50%',
    brandPrimary: '#ffb454', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#59c2ff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#d2a6ff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#7fd962', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#ffb454', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#f07178', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#59c2ff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(13, 16, 23)',
    glassBorder: 'rgba(255, 180, 84, 0.15)',
    glassShadow: 'rgba(255, 180, 84, 0.1)',
    scrollbarThumb: 'rgba(255, 180, 84, 0.2)',
    scrollbarThumbHover: 'rgba(255, 180, 84, 0.4)',
    chartColors: ['#ffb454', '#59c2ff', '#d2a6ff', '#7fd962', '#f07178', '#95e6cb', '#e6b673', '#39bae6'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Source Sans Pro', -apple-system, sans-serif",
    monoFamily: "'Source Code Pro', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
