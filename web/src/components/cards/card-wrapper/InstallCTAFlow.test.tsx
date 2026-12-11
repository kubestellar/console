import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { InstallCTAFlow } from './InstallCTAFlow'

/**
 * InstallCTAFlow — regression tests for the manual install-guide modal's
 * keyboard safety (#25718): the modal is a backdrop dialog rendered inline
 * (not BaseModal), so Escape-to-close must come from the shared
 * useModalNavigation hook rather than BaseModal's wiring.
 */

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, optsOrFallback?: unknown) => {
      if (typeof optsOrFallback === 'string') return optsOrFallback
      const opts = optsOrFallback as { defaultValue?: string; project?: string } | undefined
      if (opts?.defaultValue) return opts.defaultValue
      return key
    },
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}))

vi.mock('../../../hooks/useMissions', () => ({
  useMissions: () => ({ startMission: vi.fn(), openSidebar: vi.fn() }),
}))

vi.mock('../../../hooks/useLocalAgent', () => ({
  useLocalAgent: () => ({ status: 'disconnected' }),
}))

vi.mock('../../../hooks/useDemoMode', () => ({
  useDemoMode: () => ({ isDemoMode: true }),
}))

vi.mock('../multi-tenancy/missionLoader', () => ({
  loadMissionPrompt: vi.fn(async () => 'prompt'),
}))

// CARD_INSTALL_MAP entries drive the no-agent branch that fetches the
// install guide; the fetch mock below returns a guide payload.
vi.mock('../../../lib/cards/cardInstallMap', () => ({
  CARD_INSTALL_MAP: {
    'test-card': { project: 'TestProject', missionKey: 'test', kbPaths: ['guides/test.md'] },
  } as Record<string, { project: string; missionKey: string; kbPaths: string[] }>,
}))

const guidePayload = {
  mission: {
    title: 'Install TestProject',
    description: 'Steps',
    steps: [{ title: 'Step one', description: 'Do it' }],
  },
}

describe('InstallCTAFlow install-guide modal', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    global.fetch = vi.fn(async () =>
      new Response(JSON.stringify(guidePayload), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    ) as unknown as typeof fetch
  })

  it('closes the install-guide modal on Escape (#25718)', async () => {
    render(<InstallCTAFlow cardType="test-card" title="Test card" />)
    const cta = await screen.findByRole('button', { name: /install/i })
    fireEvent.click(cta)
    // The guide modal is open: its dialog role is present.
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  it('keeps the modal open on unrelated keys', async () => {
    render(<InstallCTAFlow cardType="test-card" title="Test card" />)
    const cta = await screen.findByRole('button', { name: /install/i })
    fireEvent.click(cta)
    await screen.findByRole('dialog')
    fireEvent.keyDown(window, { key: 'a' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('closes the modal via the backdrop click (existing behaviour retained)', async () => {
    render(<InstallCTAFlow cardType="test-card" title="Test card" />)
    const cta = await screen.findByRole('button', { name: /install/i })
    fireEvent.click(cta)
    const dialog = await screen.findByRole('dialog')
    const backdrop = dialog.parentElement as HTMLElement
    fireEvent.click(backdrop)
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  afterEach(() => {
    cleanup()
  })
})
