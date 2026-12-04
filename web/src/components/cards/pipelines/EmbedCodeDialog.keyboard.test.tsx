import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { EmbedCodeDialog } from './EmbedCodeDialog'

describe('EmbedCodeDialog keyboard support', () => {
  it('focuses the dialog on open and closes on Escape', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<EmbedCodeDialog isOpen cardType="nightly-release-pulse" cardTitle="Pulse" onClose={onClose} />)
    expect(screen.getByRole('dialog')).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('restores focus to the opener when closed', () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const { rerender } = render(<EmbedCodeDialog isOpen cardType="workflow-matrix" cardTitle="Matrix" onClose={vi.fn()} />)
    rerender(<EmbedCodeDialog isOpen={false} cardType="workflow-matrix" cardTitle="Matrix" onClose={vi.fn()} />)
    expect(opener).toHaveFocus()
    opener.remove()
  })
})
