import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { themes } from '../../../lib/themes'
import { ClusterStatusBadge, type ClusterState } from '../../ui/ClusterStatusBadge'
import { StatusBadge, type BadgeColor } from '../../ui/StatusBadge'
import { FilterTabs } from '../components/FilterTabs'
import { ClusterAuthBadges } from '../components/ClusterAuthBadges'
import { ClusterHealthStatsGrid } from '../../cards/ClusterHealthStatsGrid'
import type { ClusterInfo } from '../../../hooks/useMCP'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key }),
}))

// ── WCAG 2.1 contrast calculation constants ────────────────────────────────────

const WCAG_AA_NORMAL_TEXT_RATIO = 4.5
const SRGB_CHANNEL_MAX = 255
const SRGB_LINEAR_THRESHOLD = 0.03928
const SRGB_LINEAR_DIVISOR = 12.92
const SRGB_GAMMA_OFFSET = 0.055
const SRGB_GAMMA_DIVISOR = 1.055
const SRGB_GAMMA_EXPONENT = 2.4
const LUMINANCE_WEIGHT_R = 0.2126
const LUMINANCE_WEIGHT_G = 0.7152
const LUMINANCE_WEIGHT_B = 0.0722
const CONTRAST_LUMINANCE_OFFSET = 0.05
const HSL_PERCENT_DIVISOR = 100
const HSL_SECTOR_DEGREES = 30
const HSL_SECTOR_COUNT = 12
const HEX_RADIX = 16
const HEX_R_START = 0
const HEX_G_START = 2
const HEX_B_START = 4
const HEX_CHANNEL_LEN = 2

const BADGE_BG_ALPHA_TENTH = 0.1
const BADGE_BG_ALPHA_FIFTEEN = 0.15
const BADGE_BG_ALPHA_TWENTY = 0.2
const SECONDARY_BADGE_ALPHA = 0.6

type RGB = readonly [number, number, number]

// Standard Tailwind CSS v4 sRGB equivalents for badge backgrounds used in cluster status badges
const TAILWIND_BG_RGB: Record<string, RGB> = {
  'green-500': [0, 201, 80],
  'yellow-500': [240, 177, 0],
  'red-500': [251, 44, 54],
  'blue-500': [43, 127, 255],
  'orange-500': [255, 105, 0],
  'purple-500': [173, 70, 255],
  'cyan-500': [0, 184, 219],
  'green-700': [0, 130, 54],
  'red-700': [193, 0, 7],
  'yellow-800': [137, 75, 0],
  'blue-700': [20, 71, 230],
  'purple-700': [130, 0, 219],
  'orange-700': [202, 53, 0],
  'cyan-700': [0, 117, 149],
  white: [255, 255, 255],
}

const BADGE_TOKEN_BG_MAP: Record<string, keyof typeof TAILWIND_BG_RGB> = {
  '--badge-success-text': 'green-500',
  '--badge-warning-text': 'yellow-500',
  '--badge-error-text': 'red-500',
  '--badge-info-text': 'blue-500',
  '--badge-orange-text': 'orange-500',
  '--badge-purple-text': 'purple-500',
  '--badge-cyan-text': 'cyan-500',
}

function parseHexColor(hex: string): RGB {
  const clean = hex.trim().replace(/^#/, '')
  return [
    parseInt(clean.slice(HEX_R_START, HEX_R_START + HEX_CHANNEL_LEN), HEX_RADIX),
    parseInt(clean.slice(HEX_G_START, HEX_G_START + HEX_CHANNEL_LEN), HEX_RADIX),
    parseInt(clean.slice(HEX_B_START, HEX_B_START + HEX_CHANNEL_LEN), HEX_RADIX),
  ]
}

function parseHslColor(hsl: string): RGB {
  const [h, sRaw, lRaw] = hsl.trim().split(/\s+/).map(parseFloat)
  const s = sRaw / HSL_PERCENT_DIVISOR
  const l = lRaw / HSL_PERCENT_DIVISOR
  const chroma = s * Math.min(l, 1 - l)
  const channel = (offset: number): number => {
    const k = (offset + h / HSL_SECTOR_DEGREES) % HSL_SECTOR_COUNT
    const val = l - chroma * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)))
    return Math.round(SRGB_CHANNEL_MAX * val)
  }
  return [channel(0), channel(8), channel(4)]
}

function parseCssColor(value: string): RGB {
  if (value.trim().startsWith('#')) {
    return parseHexColor(value)
  }
  const rgbMatch = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])]
  }
  return parseHslColor(value)
}

function compositeOver(foreground: RGB, background: RGB, alpha: number): RGB {
  return [
    Math.round(foreground[0] * alpha + background[0] * (1 - alpha)),
    Math.round(foreground[1] * alpha + background[1] * (1 - alpha)),
    Math.round(foreground[2] * alpha + background[2] * (1 - alpha)),
  ]
}

function relativeLuminance(rgb: RGB): number {
  const linearize = (channel: number): number => {
    const normalized = channel / SRGB_CHANNEL_MAX
    return normalized <= SRGB_LINEAR_THRESHOLD
      ? normalized / SRGB_LINEAR_DIVISOR
      : ((normalized + SRGB_GAMMA_OFFSET) / SRGB_GAMMA_DIVISOR) ** SRGB_GAMMA_EXPONENT
  }
  const [r, g, b] = rgb.map(linearize)
  return LUMINANCE_WEIGHT_R * r + LUMINANCE_WEIGHT_G * g + LUMINANCE_WEIGHT_B * b
}

function contrastRatio(first: RGB, second: RGB): number {
  const l1 = relativeLuminance(first)
  const l2 = relativeLuminance(second)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + CONTRAST_LUMINANCE_OFFSET) / (darker + CONTRAST_LUMINANCE_OFFSET)
}

function extractCssVarBlock(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const blockMatch = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\s*\\}`))
  if (!blockMatch) return {}
  const vars: Record<string, string> = {}
  for (const match of blockMatch[1].matchAll(/(--badge-[a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    vars[match[1]] = match[2]
  }
  return vars
}

const INDEX_CSS_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../../index.css')
const INDEX_CSS = readFileSync(INDEX_CSS_PATH, 'utf-8')
const DARK_BADGE_TOKENS = extractCssVarBlock(INDEX_CSS, ':root')
const LIGHT_BADGE_TOKENS = extractCssVarBlock(INDEX_CSS, '.light')

describe('Cluster Health Status Badge WCAG AA Contrast', () => {
  it('defines all semantic --badge-*-text tokens for both dark (:root) and light (.light) themes', () => {
    for (const tokenName of Object.keys(BADGE_TOKEN_BG_MAP)) {
      expect(DARK_BADGE_TOKENS[tokenName], `missing dark ${tokenName}`).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(LIGHT_BADGE_TOKENS[tokenName], `missing light ${tokenName}`).toMatch(/^#[0-9a-fA-F]{6}$/)
    }
  })

  it('meets WCAG AA >= 4.5:1 across all dark themes for every tinted status badge token', () => {
    const darkThemes = themes.filter((theme) => theme.dark)
    expect(darkThemes.length).toBeGreaterThan(0)

    const alphas = [BADGE_BG_ALPHA_TENTH, BADGE_BG_ALPHA_FIFTEEN, BADGE_BG_ALPHA_TWENTY]

    for (const [tokenName, bgKey] of Object.entries(BADGE_TOKEN_BG_MAP)) {
      const fgRgb = parseHexColor(DARK_BADGE_TOKENS[tokenName])
      const tintRgb = TAILWIND_BG_RGB[bgKey]

      for (const theme of darkThemes) {
        const surfaces: RGB[] = [
          parseCssColor(theme.colors.glassBackground),
          parseCssColor(theme.colors.card),
          parseCssColor(theme.colors.secondary),
        ]
        for (const surface of surfaces) {
          for (const alpha of alphas) {
            const effectiveBg = compositeOver(tintRgb, surface, alpha)
            const ratio = contrastRatio(fgRgb, effectiveBg)
            expect(
              ratio,
              `${tokenName} on ${bgKey}/${Math.round(alpha * HSL_PERCENT_DIVISOR)} in dark theme "${theme.id}"`,
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_RATIO)
          }
        }
      }
    }
  })

  it('meets WCAG AA >= 4.5:1 across all light themes for every tinted status badge token', () => {
    const lightThemes = themes.filter((theme) => !theme.dark)
    expect(lightThemes.length).toBeGreaterThan(0)

    const alphas = [BADGE_BG_ALPHA_TENTH, BADGE_BG_ALPHA_FIFTEEN, BADGE_BG_ALPHA_TWENTY]

    for (const [tokenName, bgKey] of Object.entries(BADGE_TOKEN_BG_MAP)) {
      const fgRgb = parseHexColor(LIGHT_BADGE_TOKENS[tokenName])
      const tintRgb = TAILWIND_BG_RGB[bgKey]

      for (const theme of lightThemes) {
        const surfaces: RGB[] = [
          parseCssColor(theme.colors.card),
          parseCssColor(theme.colors.background),
        ]
        for (const surface of surfaces) {
          for (const alpha of alphas) {
            const effectiveBg = compositeOver(tintRgb, surface, alpha)
            const ratio = contrastRatio(fgRgb, effectiveBg)
            expect(
              ratio,
              `${tokenName} on ${bgKey}/${Math.round(alpha * HSL_PERCENT_DIVISOR)} in light theme "${theme.id}"`,
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_RATIO)
          }
        }
      }
    }
  })

  it('meets WCAG AA >= 4.5:1 for neutral unknown/gray badges across all dark and light themes', () => {
    for (const theme of themes) {
      const fgRgb = parseCssColor(theme.colors.foreground)
      const secondaryRgb = parseCssColor(theme.colors.secondary)
      const surfaces: RGB[] = [
        parseCssColor(theme.colors.glassBackground),
        parseCssColor(theme.colors.card),
        secondaryRgb,
      ]

      for (const surface of surfaces) {
        const semiSecondaryBg = compositeOver(secondaryRgb, surface, SECONDARY_BADGE_ALPHA)
        expect(
          contrastRatio(fgRgb, semiSecondaryBg),
          `text-foreground on bg-secondary/60 in theme "${theme.id}"`,
        ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_RATIO)
      }

      expect(
        contrastRatio(fgRgb, secondaryRgb),
        `text-foreground on bg-secondary in theme "${theme.id}"`,
      ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_RATIO)
    }
  })

  it('meets WCAG AA >= 4.5:1 for solid status badges and active FilterTabs backgrounds', () => {
    const solidBackgrounds: Array<keyof typeof TAILWIND_BG_RGB> = [
      'green-700',
      'red-700',
      'yellow-800',
      'blue-700',
      'purple-700',
      'orange-700',
      'cyan-700',
    ]

    for (const bgKey of solidBackgrounds) {
      const ratio = contrastRatio(TAILWIND_BG_RGB.white, TAILWIND_BG_RGB[bgKey])
      expect(ratio, `text-white on bg-${bgKey}`).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_RATIO)
    }
  })

  it('renders cluster health badges without low-contrast muted-foreground or dark: prefixes', () => {
    const states: ClusterState[] = [
      'healthy',
      'degraded',
      'loading',
      'unknown',
      'unreachable-timeout',
      'unreachable-auth',
      'unreachable-network',
      'unreachable-cert',
      'unreachable-unknown',
    ]

    for (const state of states) {
      const { container } = render(<ClusterStatusBadge state={state} />)
      const badge = container.firstChild as HTMLElement
      expect(badge.className).not.toContain('text-muted-foreground')
      expect(badge.className).not.toContain('dark:')
    }

    const colors: BadgeColor[] = ['green', 'red', 'yellow', 'blue', 'purple', 'orange', 'cyan', 'gray']
    for (const color of colors) {
      const { container } = render(<StatusBadge color={color}>Label</StatusBadge>)
      const badge = container.firstChild as HTMLElement
      expect(badge.className).not.toContain('text-muted-foreground')
      expect(badge.className).not.toContain('dark:')
    }

    const { container: authContainer } = render(
      <ClusterAuthBadges
        cluster={{ authMethod: 'exec', name: 'prod', user: 'admin' } as ClusterInfo}
        className="text-xs px-1"
      />,
    )
    const authBadge = authContainer.firstChild as HTMLElement
    expect(authBadge.className).not.toContain('text-muted-foreground')
    expect(authBadge.className).not.toContain('dark:')

    const { container: statsContainer } = render(
      <ClusterHealthStatsGrid
        healthyClusters={3}
        unhealthyClusters={1}
        tokenExpiredClusters={1}
        networkOfflineClusters={1}
        federationHubs={[]}
        federationClusters={[]}
      />,
    )
    expect(statsContainer.innerHTML).not.toContain('text-status-error')
    expect(statsContainer.innerHTML).not.toContain('dark:')

    const { container: tabsContainer } = render(
      <FilterTabs
        stats={{
          total: 5,
          loading: 0,
          healthy: 2,
          unhealthy: 2,
          unreachable: 1,
          totalNodes: 10,
          totalCPUs: 40,
          totalMemoryGB: 128,
          totalStorageGB: 512,
          totalPods: 100,
          totalGPUs: 0,
          allocatedGPUs: 0,
        }}
        filter="unreachable"
        onFilterChange={vi.fn()}
        sortBy="name"
        onSortByChange={vi.fn()}
        sortAsc={true}
        onSortAscChange={vi.fn()}
      />,
    )
    expect(tabsContainer.innerHTML).not.toContain('bg-yellow-500 text-foreground')
    expect(tabsContainer.innerHTML).not.toContain('bg-green-500 text-foreground')
    expect(tabsContainer.innerHTML).not.toContain('bg-orange-500 text-foreground')
  })
})
