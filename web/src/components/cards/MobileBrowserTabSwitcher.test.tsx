import React from 'react'
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MobileBrowserTabSwitcher } from './MobileBrowser.overlays'
import type { Tab } from './MobileBrowser.constants'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, optsOrFallback?: unknown) => {
      const fallback =
        typeof optsOrFallback === 'string'
          ? optsOrFallback
          : (optsOrFallback as { defaultValue?: string })?.defaultValue
      return fallback ?? key.split('.').pop() ?? key
    },
  }),
}))

const mockTabs: Tab[] = [
  { id: '1', url: 'https://example.com', title: 'Example' },
  { id: '2', url: '', title: '' },
]

function renderSwitcher(overrides: Partial<Parameters<typeof MobileBrowserTabSwitcher>[0]> = {}) {
  const props = {
    tabs: mockTabs,
    activeTabId: '1',
    onSelectTab: vi.fn(),
    onCloseTab: vi.fn(),
    onNewTab: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  }
  const utils = render(<MobileBrowserTabSwitcher {...props} />)
  return { ...utils, props }
}

describe('MobileBrowserTabSwitcher', () => {
  it('renders one tab card per tab, with its close button', () => {
    const { props } = renderSwitcher()

    expect(screen.getByRole('button', { name: 'Example' })).toBeInTheDocument()
    // The second tab has no title, so its card falls back to the New Tab label.
    const closeButtons = screen
      .getAllByRole('button')
      .filter(btn => btn.textContent === '' && btn.querySelector('svg'))
    expect(closeButtons.length).toBe(mockTabs.length)
    expect(props.onSelectTab).not.toHaveBeenCalled()
  })

  it('does not nest the close button inside another button element', () => {
    const { container } = renderSwitcher()

    // Tab cards are divs with role="button"; the close <button> must not be
    // a DOM descendant of another <button> (React DOM nesting violation).
    expect(container.querySelectorAll('button button')).toHaveLength(0)
    expect(container.querySelectorAll('div[role="button"]').length).toBe(mockTabs.length)
  })

  it('selects a tab via keyboard on the tab card', async () => {
    const user = userEvent.setup()
    const onSelectTab = vi.fn()
    renderSwitcher({ onSelectTab })

    const card = screen.getByRole('button', { name: 'Example' })
    card.focus()
    await user.keyboard('{Enter}')

    expect(onSelectTab).toHaveBeenCalledWith('1')
  })
})
