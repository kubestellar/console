/**
 * Keyboard-safety regression tests for the Solitaire card surfaces
 * (issue #26499, the double-fire and identity-leak findings the
 * outreach lane verified on main).
 *
 * Two behaviors are pinned:
 *
 *   1. One keypress on the inner face-down stock card draws exactly
 *      once. The nonempty StockPile wrapper historically handled
 *      keydown WITHOUT the e.target === e.currentTarget guard, so a
 *      keydown on the nested focusable SolitaireCard both clicked it
 *      (bubbling to the wrapper's onClick) and fired the wrapper's
 *      own keydown handler - draw #2, move counter +2 per keypress.
 *   2. The face-down card's accessible name carries no card identity
 *      (no rank, no suit): a screen reader announcing "King of
 *      Spades, face down" leaks the hidden card to the player.
 *
 * Runner: vitest (web/vite.config.ts include covers src/).
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { SolitaireCard, StockPile } from '../SolitaireCard'
import type { PlayingCard } from '../solitaire.constants'

const FACE_DOWN_STOCK: PlayingCard = {
  id: 'stock-top',
  suit: 'pods',
  value: 'K',
  faceUp: false,
}

function renderNonemptyStock(onClick: () => void) {
  return render(
    <StockPile cards={[FACE_DOWN_STOCK]} onClick={onClick} size="medium" />,
  )
}

describe('StockPile keyboard behavior', () => {
  it('draws exactly once for one Enter press on the inner face-down card', () => {
    // The inner card is focusable, so focus (and the keydown's target)
    // legitimately lands on it. One keypress must produce one draw:
    // the inner card's click handler bubbles to the wrapper's onClick,
    // and the wrapper's keydown must NOT also fire (the guard).
    const onClick = vi.fn()
    renderNonemptyStock(onClick)
    const innerCard = screen.getByRole('button', { name: /face down/i })
    fireEvent.keyDown(innerCard, { key: 'Enter' })
    expect(onClick, 'one Enter on the inner card draws exactly once').toHaveBeenCalledTimes(1)
  })

  it('draws exactly once for one Space press on the inner face-down card', () => {
    const onClick = vi.fn()
    renderNonemptyStock(onClick)
    const innerCard = screen.getByRole('button', { name: /face down/i })
    fireEvent.keyDown(innerCard, { key: ' ' })
    expect(onClick, 'one Space on the inner card draws exactly once').toHaveBeenCalledTimes(1)
  })

  it('still draws when the keydown lands on the wrapper itself', () => {
    // The outer control stays keyboard-operable: a keypress whose
    // target IS the wrapper fires its own handler once.
    const onClick = vi.fn()
    const { container } = renderNonemptyStock(onClick)
    // The wrapper is the outer role=button ("Click to draw").
    const wrapper = screen.getByRole('button', { name: /click to draw/i })
    expect(wrapper).toBeInTheDocument()
    fireEvent.keyDown(wrapper, { key: 'Enter' })
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(container).toBeTruthy()
  })
})

describe('face-down card accessible name', () => {
  it('does not announce rank or suit for a face-down card', () => {
    render(<SolitaireCard card={FACE_DOWN_STOCK} size="medium" />)
    const faceDown = screen.getByRole('button', { name: /face down/i })
    expect(faceDown.getAttribute('aria-label')).toBe('Playing card, face down')
    expect(faceDown.getAttribute('aria-label')).not.toMatch(/king|pods|containers|clusters|nodes/i)
  })

  it('still announces the identity of a face-up card', () => {
    const faceUp: PlayingCard = { ...FACE_DOWN_STOCK, faceUp: true }
    render(<SolitaireCard card={faceUp} size="medium" />)
    expect(screen.getByRole('button', { name: /Playing card K of pods/i })).toBeInTheDocument()
  })
})
