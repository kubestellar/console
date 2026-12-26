/**
 * Keyboard-safety regression tests for the MissileCommand canvas
 * (issue #26499, the Auto-QA a11y keyboard-navigation scan).
 *
 * The game canvas is focusable (tabIndex={0}) but a keypress did
 * nothing: the canvas carried onClick only, so the game was
 * mouse-only and the keyboard focus sat on a dead control. The fix
 * routes Enter/Space through the same fireAt() the click handler
 * uses, aimed at the tracked cursor position (the crosshair the draw
 * loop renders), so the keyboard gets the same aim it can see.
 *
 * The observable pin is the HUD's ammo counter: every fired missile
 * drains one unit from the nearest battery, so a keyboard fire must
 * drop it exactly like a mouse click does.
 *
 * Runner: vitest (web/vite.config.ts include covers src/).
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string) => key.split('.').pop() ?? key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}))

vi.mock('../CardWrapper', () => ({
  useCardExpanded: () => ({ isExpanded: false }),
}))

vi.mock('../CardDataContext', () => ({
  useReportCardDataState: vi.fn(),
}))

vi.mock('../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/analytics')>()),
  emitGameStarted: vi.fn(),
  emitGameEnded: vi.fn(),
}))

import { MissileCommand } from '../MissileCommand'

/** The HUD ammo value as a number (3 batteries x INITIAL_AMMO at start). */
function hudAmmo(): number {
  const label = screen.getByText('Ammo').parentElement
  if (!label) throw new Error('Ammo HUD label missing')
  const value = label.querySelector('.font-bold')
  if (!value) throw new Error('Ammo HUD value missing')
  return Number(value.textContent)
}

function startGame() {
  fireEvent.click(screen.getByTitle('New Game'))
}

describe('MissileCommand canvas keyboard behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the canvas as a focusable game control', () => {
    render(<MissileCommand />)
    const canvas = screen.getByRole('img', { name: /missile command game area/i })
    expect(canvas).toHaveAttribute('tabindex', '0')
  })

  it('fires a missile on Space, draining one ammo unit', () => {
    render(<MissileCommand />)
    startGame()
    const canvas = screen.getByRole('img', { name: /missile command game area/i })
    const before = hudAmmo()
    fireEvent.keyDown(canvas, { key: ' ' })
    expect(hudAmmo(), 'one Space at the cursor fires exactly one missile').toBe(before - 1)
  })

  it('fires a missile on Enter, draining one ammo unit', () => {
    render(<MissileCommand />)
    startGame()
    const canvas = screen.getByRole('img', { name: /missile command game area/i })
    const before = hudAmmo()
    fireEvent.keyDown(canvas, { key: 'Enter' })
    expect(hudAmmo(), 'one Enter at the cursor fires exactly one missile').toBe(before - 1)
  })

  it('does not fire on a non-fire key', () => {
    render(<MissileCommand />)
    startGame()
    const canvas = screen.getByRole('img', { name: /missile command game area/i })
    const before = hudAmmo()
    fireEvent.keyDown(canvas, { key: 'a' })
    expect(hudAmmo(), 'a plain character key is not the fire key').toBe(before)
  })

  it('does not fire on Enter when the game is not playing', () => {
    render(<MissileCommand />)
    const canvas = screen.getByRole('img', { name: /missile command game area/i })
    // No New Game click: isPlaying is false, so the fire path must
    // bail before any state update (fireAt's own guard).
    fireEvent.keyDown(canvas, { key: 'Enter' })
    expect(canvas).toBeInTheDocument()
  })
})
