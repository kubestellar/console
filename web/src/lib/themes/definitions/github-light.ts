import type { Theme } from '../types'

export const githubLight: Theme = {
  id: 'github-light',
  name: 'GitHub Light',
  description: 'Clean and professional',
  dark: false,
  starField: false,
  glowEffects: false,
  gradientAccents: false,
  colors: {
    background: '0 0% 100%',
    foreground: '210 12% 16%',
    card: '210 20% 98%',
    cardForeground: '210 12% 16%',
    primary: '212 92% 45%',
    primaryForeground: '0 0% 100%',
    secondary: '210 14% 93%',
    secondaryForeground: '210 12% 16%',
    muted: '210 14% 93%',
    mutedForeground: '210 10% 45%',
    accent: '212 92% 45%',
    accentForeground: '0 0% 100%',
    destructive: '0 72% 51%',
    destructiveForeground: '0 0% 100%',
    border: '210 18% 87%',
    input: '210 14% 93%',
    ring: '212 92% 45%',
    brandPrimary: '#0969da',
    brandSecondary: '#1f883d', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#8250df',
    success: '#1f883d', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#9a6700', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#cf222e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#0969da',
    glassBackground: 'rgb(255, 255, 255)',
    glassBorder: 'rgba(0, 0, 0, 0.1)',
    glassShadow: 'rgba(9, 105, 218, 0.1)',
    scrollbarThumb: 'rgba(9, 105, 218, 0.2)',
    scrollbarThumbHover: 'rgba(9, 105, 218, 0.4)',
    chartColors: ['#0969da', '#1f883d', '#8250df', '#bf8700', '#cf222e', '#0550ae', '#1a7f37', '#6639ba'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'-apple-system', BlinkMacSystemFont, 'Segoe UI', sans-serif",
    monoFamily: "'SFMono-Regular', Consolas, monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
