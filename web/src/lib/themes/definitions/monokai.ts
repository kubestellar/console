import type { Theme } from '../types'

export const monokai: Theme = {
  id: 'monokai',
  name: 'Monokai',
  description: 'Vibrant colorful classic',
  author: 'Wimer Hazenberg',
  dark: true,
  starField: false,
  glowEffects: true,
  gradientAccents: false,
  colors: {
    background: '70 8% 15%',
    foreground: '60 30% 96%',
    card: '70 8% 18%',
    cardForeground: '60 30% 96%',
    primary: '326 100% 74%',
    primaryForeground: '70 8% 15%',
    secondary: '70 8% 22%',
    secondaryForeground: '60 30% 96%',
    muted: '70 8% 22%',
    mutedForeground: '60 10% 60%',
    accent: '80 76% 53%',
    accentForeground: '70 8% 15%',
    destructive: '6 78% 57%',
    destructiveForeground: '70 8% 15%',
    border: '70 8% 26%',
    input: '70 8% 22%',
    ring: '326 100% 74%',
    brandPrimary: '#f92672', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#a6e22e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#66d9ef', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#a6e22e', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#e6db74', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#f92672', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#66d9ef', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(39, 40, 34)',
    glassBorder: 'rgba(249, 38, 114, 0.2)',
    glassShadow: 'rgba(249, 38, 114, 0.15)',
    scrollbarThumb: 'rgba(249, 38, 114, 0.3)',
    scrollbarThumbHover: 'rgba(249, 38, 114, 0.5)',
    chartColors: ['#f92672', '#a6e22e', '#66d9ef', '#e6db74', '#ae81ff', '#fd971f', '#f8f8f2', '#75715e'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'SF Pro Display', -apple-system, sans-serif",
    monoFamily: "'SF Mono', 'Fira Code', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
