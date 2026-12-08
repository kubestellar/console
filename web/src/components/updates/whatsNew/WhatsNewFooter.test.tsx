import React from 'react'
/// <reference types="@testing-library/jest-dom/vitest" />
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WhatsNewFooter } from './WhatsNewFooter'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}))

const noop = () => {}

function renderFooter(overrides: Partial<React.ComponentProps<typeof WhatsNewFooter>> = {}) {
  return render(
    <WhatsNewFooter
      updating={false}
      onSnooze={vi.fn()}
      onSkip={noop}
      onUpdate={noop}
      onClose={noop}
      {...overrides}
    />,
  )
}

async function openSnoozeMenu() {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /remind me later/i }))
  const menu = await screen.findByRole('menu')
  return { user, menu }
}

describe('WhatsNewFooter snooze menu keyboard navigation', () => {
  it('exposes submenu expanded state on the toggle', async () => {
    renderFooter()
    const toggle = screen.getByRole('button', { name: /remind me later/i })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    const user = userEvent.setup()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
  })

  it('focuses the first snooze option when the menu opens', async () => {
    renderFooter()
    const { menu } = await openSnoozeMenu()
    const items = within(menu).getAllByRole('button')

    expect(items[0]).toHaveFocus()
  })

  it('moves focus through snooze options with ArrowDown and Home/End', async () => {
    renderFooter()
    const { user, menu } = await openSnoozeMenu()
    const items = within(menu).getAllByRole('button')
    expect(items.length).toBe(3)

    // Focus starts on the first option (focus-on-open effect)
    expect(items[0]).toHaveFocus()

    await user.keyboard('{ArrowDown}')
    expect(items[1]).toHaveFocus()

    await user.keyboard('{End}')
    expect(items[2]).toHaveFocus()

    await user.keyboard('{Home}')
    expect(items[0]).toHaveFocus()
  })

  it('closes the snooze menu on Escape', async () => {
    renderFooter()
    const { user } = await openSnoozeMenu()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})
