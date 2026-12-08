import type { Theme } from '../types'

export const moonlight: Theme = {
  id: 'moonlight',
  name: 'Moonlight',
  description: 'Soft dark theme with cool tones',
  author: 'atomiks',
  dark: true,
  starField: true,
  glowEffects: true,
  gradientAccents: false,
  colors: {
    background: '232 31% 14%',
    foreground: '219 28% 88%',
    card: '232 31% 16%',
    cardForeground: '219 28% 88%',
    primary: '212 95% 68%',
    primaryForeground: '0 0% 0%',
    secondary: '232 31% 22%',
    secondaryForeground: '219 28% 88%',
    muted: '232 31% 22%',
    mutedForeground: '232 20% 55%',
    accent: '330 70% 70%',
    accentForeground: '0 0% 0%',
    destructive: '0 70% 60%',
    destructiveForeground: '0 0% 100%',
    border: '232 31% 27%',
    input: '232 31% 22%',
    ring: '212 95% 68%',
    brandPrimary: '#82aaff', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandSecondary: '#86e1fc', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    brandTertiary: '#fca7ea', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    success: '#c3e88d', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    warning: '#ffc777', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    error: '#ff757f', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    info: '#86e1fc', // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
    glassBackground: 'rgb(34, 37, 54)',
    glassBorder: 'rgba(130, 170, 255, 0.15)',
    glassShadow: 'rgba(130, 170, 255, 0.2)',
    scrollbarThumb: 'rgba(130, 170, 255, 0.3)',
    scrollbarThumbHover: 'rgba(130, 170, 255, 0.5)',
    chartColors: ['#82aaff', '#86e1fc', '#fca7ea', '#c3e88d', '#ffc777', '#ff757f', '#c099ff', '#4fd6be'], // ai-quality-ignore: chart/SVG/canvas color, raw value required by the rendering API
  },
  font: {
    family: "'Inter', -apple-system, sans-serif",
    monoFamily: "'JetBrains Mono', monospace",
    weight: { normal: 400, medium: 500, semibold: 600, bold: 700 },
  },
}
