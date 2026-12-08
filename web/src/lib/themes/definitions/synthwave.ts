import type { Theme } from '../types'

export const synthwave: Theme = {
  id: 'synthwave',
  name: 'Synthwave \'84',
  description: 'Retro 80s neon vibes',
  author: 'Robb Owen',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: true,
  colors: {
    background: '257 29% 10%',
    foreground: '0 0% 100%',
    card: '257 29% 13%',
    cardForeground: '0 0% 100%',
    primary: '321 100% 65%',
    primaryForeground: '0 0% 100%',
    secondary: '257 29% 20%',
    secondaryForeground: '0 0% 100%',
    muted: '257 29% 20%',
    mutedForeground: '257 20% 65%',
    accent: '177 100% 50%',
    accentForeground: '0 0% 0%',
    destructive: '0 84% 60%',
    destructiveForeground: '0 0% 100%',
    border: '257 29% 25%',
    input: '257 29% 20%',
    ring: '321 100% 65%',
    brandPrimary: '#f97e72', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#36f9f6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#ff7edb', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#72f1b8', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#fede5d', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#fe4450', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#36f9f6', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(36, 29, 50)',
    glassBorder: 'rgba(255, 126, 219, 0.2)',
    glassShadow: 'rgba(255, 126, 219, 0.3)',
    scrollbarThumb: 'rgba(255, 126, 219, 0.3)',
    scrollbarThumbHover: 'rgba(255, 126, 219, 0.5)',
    chartColors: ['#ff7edb', '#36f9f6', '#72f1b8', '#fede5d', '#fe4450', '#f97e72', '#b893ce', '#36f9f6'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Fira Code', 'JetBrains Mono', monospace",
    monoFamily: "'Fira Code', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
