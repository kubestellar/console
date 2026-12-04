import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SetupInstructionsDialog } from './SetupInstructionsDialog'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key }),
}))

// BaseModal uses createPortal — render children inline for tests (established pattern)
vi.mock('../../lib/modals', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/modals')>()
  const BaseModalMock = (props: { isOpen?: boolean; children?: React.ReactNode }) => {
    if (!props.isOpen) return null
    return <div data-testid="base-modal">{props.children}</div>
  }
  // Sub-shells receive varied props (title, icon, footer flags) that this stub ignores.
  const SectionStub = (props: { children?: React.ReactNode }) => <div>{props.children}</div>
  BaseModalMock.Header = SectionStub
  BaseModalMock.Content = SectionStub
  BaseModalMock.Footer = SectionStub
  return { ...actual, BaseModal: BaseModalMock }
})

describe('SetupInstructionsDialog Component', () => {
  it('exports SetupInstructionsDialog component', () => {
    expect(SetupInstructionsDialog).toBeDefined()
    expect(typeof SetupInstructionsDialog).toBe('function')
  })

  it('toggles each collapsible guide independently through the shared modal-state hook', async () => {
    const user = userEvent.setup()
    render(<SetupInstructionsDialog isOpen onClose={vi.fn()} />)

    const devToggle = screen.getByRole('button', { name: /run from source/i })
    const k8sToggle = screen.getByRole('button', { name: /deploy to a Kubernetes cluster/i })
    const securityToggle = screen.getByRole('button', { name: /Security posture/i })
    const oauthToggle = screen.getByRole('button', { name: /Enable GitHub OAuth login/i })

    // All four guides start collapsed
    expect(devToggle).toHaveAttribute('aria-expanded', 'false')
    expect(k8sToggle).toHaveAttribute('aria-expanded', 'false')
    expect(securityToggle).toHaveAttribute('aria-expanded', 'false')
    expect(oauthToggle).toHaveAttribute('aria-expanded', 'false')

    await user.click(devToggle)
    expect(devToggle).toHaveAttribute('aria-expanded', 'true')
    // Sibling guides stay collapsed
    expect(k8sToggle).toHaveAttribute('aria-expanded', 'false')
    expect(securityToggle).toHaveAttribute('aria-expanded', 'false')
    expect(oauthToggle).toHaveAttribute('aria-expanded', 'false')

    await user.click(devToggle)
    expect(devToggle).toHaveAttribute('aria-expanded', 'false')

    await user.click(oauthToggle)
    expect(oauthToggle).toHaveAttribute('aria-expanded', 'true')
  })
})
