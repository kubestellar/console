import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ScreenshotAttacher } from '../FeedbackModal.parts'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

describe('ScreenshotAttacher keyboard activation', () => {
  it('exposes the drop zone as a focusable button activated by Enter and Space', () => {
    render(
      <ScreenshotAttacher
        screenshots={[]}
        isDragOver={false}
        copiedIndex={null}
        onFiles={vi.fn()}
        onDragOver={vi.fn()}
        onDragLeave={vi.fn()}
        onDrop={vi.fn()}
        onCopy={vi.fn()}
        onRemove={vi.fn()}
      />,
    )

    // The hidden file input is the real target; the click spying is on the
    // HTMLInputElement click method, so assert the wiring instead: the drop
    // zone is a focusable button whose Enter/Space open the file dialog.
    const zone = screen.getByRole('button', { name: /Drop images or videos here/i })
    expect(zone.tabIndex).toBe(0)

    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.keyDown(zone, { key: 'Enter' })
    expect(clickSpy).toHaveBeenCalledOnce()
    fireEvent.keyDown(zone, { key: ' ' })
    expect(clickSpy).toHaveBeenCalledTimes(2)
    clickSpy.mockRestore()
  })
})
