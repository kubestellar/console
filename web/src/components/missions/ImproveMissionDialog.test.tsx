import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ImproveMissionDialog } from './ImproveMissionDialog'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: '/', search: '' }),
}))

vi.mock('../../lib/api', () => ({
  api: {
    post: vi.fn(),
  },
}))

vi.mock('../ui/Toast', () => ({
  useToast: () => ({
    showToast: vi.fn(),
  }),
}))

describe('ImproveMissionDialog', () => {
  it('does not render when mission is null', () => {
    const { container } = render(
      <ImproveMissionDialog
        mission={null}
        isOpen={false}
        onClose={vi.fn()}
      />
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders dialog when mission is provided', () => {
    const mission = {
      title: 'Test Mission',
      description: 'Test description',
      type: 'install' as const,
      category: 'Testing',
      tags: ['test'],
      steps: [],
      version: '1.0.0',
    }
    render(
      <ImproveMissionDialog
        mission={mission}
        isOpen={true}
        onClose={vi.fn()}
      />
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('displays mission title in dialog', () => {
    const mission = {
      title: 'Install Prometheus',
      description: 'Test description',
      type: 'install' as const,
      category: 'Monitoring',
      tags: [],
      steps: [],
      version: '1.0.0',
    }
    render(
      <ImproveMissionDialog
        mission={mission}
        isOpen={true}
        onClose={vi.fn()}
      />
    )
    expect(screen.getByText(/Install Prometheus/)).toBeInTheDocument()
  })

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn()
    const mission = {
      title: 'Test',
      description: 'Test',
      type: 'install' as const,
      category: 'Test',
      tags: [],
      steps: [],
      version: '1.0.0',
    }
    render(
      <ImproveMissionDialog
        mission={mission}
        isOpen={true}
        onClose={onClose}
      />
    )
    const closeButtons = screen.getAllByRole('button')
    const closeButton = closeButtons.find(btn =>
      btn.querySelector('svg') || btn.getAttribute('aria-label')?.includes('close')
    )
    closeButton?.click()
    expect(onClose).toHaveBeenCalled()
  })

  it('opens the improve issue against kubestellar/console-kb with labels that exist there', () => {
    // Labels GitHub silently drops from a pre-filled issues/new URL never reach
    // the install-missions triage surface (#25322). The pinned set mirrors the
    // console-kb generator's CTA contract (console-kb#4033 item 1 / PR #4034).
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const mission = {
      title: 'Install Prometheus',
      description: 'Test description',
      type: 'install' as const,
      category: 'Monitoring',
      tags: [],
      steps: [],
      version: '1.0.0',
      cncfProject: 'prometheus',
    }
    render(
      <ImproveMissionDialog
        mission={mission}
        isOpen={true}
        onClose={vi.fn()}
      />
    )
    fireEvent.click(screen.getByText('missions.improve.openIssue'))
    expect(openSpy).toHaveBeenCalledTimes(1)
    const url = openSpy.mock.calls[0][0] as string
    expect(url).toContain('github.com/kubestellar/console-kb/issues/new')
    expect(url).toContain('labels=community%2Cinstall-missions')
    // The three dropped labels must not come back: none exists in console-kb.
    expect(url).not.toContain('ai-mission')
    expect(url).not.toContain('community-improvement')
    // The section stays machine-readable in the body, not as a dropped label.
    // buildGitHubIssueUrl uses URLSearchParams, which encodes spaces as '+'.
    expect(url).toContain('**Section%3A**+general')
    openSpy.mockRestore()
  })
})
