import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))

import { EmbedButton } from '../EmbedButton'

const openDialog = () => fireEvent.click(screen.getByRole('button', { name: 'embed.getEmbedCode' }))

describe('EmbedButton', () => {
  it('opens with the repo that is selected now, not the one from when the card loaded', () => {
    const { rerender } = render(<EmbedButton cardType="workflow-matrix" cardTitle="Workflow Matrix" currentRepo={null} />)
    rerender(<EmbedButton cardType="workflow-matrix" cardTitle="Workflow Matrix" currentRepo="org/second" />)

    openDialog()

    expect(screen.getByDisplayValue('org/second')).toBeInTheDocument()
  })

  it('closes on Escape and opens again', () => {
    render(<EmbedButton cardType="workflow-matrix" cardTitle="Workflow Matrix" currentRepo="org/first" />)

    openDialog()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    openDialog()
    expect(screen.getByDisplayValue('org/first')).toBeInTheDocument()
  })
})
