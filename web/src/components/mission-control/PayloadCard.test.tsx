import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { PayloadCard } from './PayloadCard'
import type { PayloadProject } from './types'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key }),
}))

const mockProject: PayloadProject = {
  name: 'prometheus',
  displayName: 'Prometheus',
  category: 'Observability',
  maturity: 'graduated',
  priority: 'required',
  reason: 'Metrics collection',
  dependencies: [],
}

describe('PayloadCard', () => {
  it('renders project name and reason', () => {
    const onRemove = vi.fn()
    const onUpdatePriority = vi.fn()

    render(
      <PayloadCard
        project={mockProject}
        onRemove={onRemove}
        onUpdatePriority={onUpdatePriority}
      />
    )

    expect(screen.getByText('Prometheus')).toBeInTheDocument()
    expect(screen.getByText('Metrics collection')).toBeInTheDocument()
  })

  it('calls onRemove when remove button clicked', () => {
    const onRemove = vi.fn()
    const onUpdatePriority = vi.fn()

    const { container } = render(
      <PayloadCard
        project={mockProject}
        onRemove={onRemove}
        onUpdatePriority={onUpdatePriority}
      />
    )

    const removeBtn = container.querySelector('[title="Remove"]')
    expect(removeBtn).toBeInTheDocument()
    fireEvent.click(removeBtn!)

    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it('displays category badge', () => {
    const onRemove = vi.fn()
    const onUpdatePriority = vi.fn()

    render(
      <PayloadCard
        project={mockProject}
        onRemove={onRemove}
        onUpdatePriority={onUpdatePriority}
      />
    )

    expect(screen.getByText('Observability')).toBeInTheDocument()
  })

  it('shows priority with correct styling', () => {
    const onRemove = vi.fn()
    const onUpdatePriority = vi.fn()

    render(
      <PayloadCard
        project={mockProject}
        onRemove={onRemove}
        onUpdatePriority={onUpdatePriority}
      />
    )

    expect(screen.getByText('required')).toBeInTheDocument()
  })

  it('displays dependencies count when present', () => {
    const onRemove = vi.fn()
    const onUpdatePriority = vi.fn()
    const projectWithDeps: PayloadProject = {
      ...mockProject,
      dependencies: ['etcd', 'coredns'],
    }

    render(
      <PayloadCard
        project={projectWithDeps}
        onRemove={onRemove}
        onUpdatePriority={onUpdatePriority}
      />
    )

    expect(screen.getByText(/\+2 deps/)).toBeInTheDocument()
  })

  it('shows installed badge when installed prop is true', () => {
    const onRemove = vi.fn()
    const onUpdatePriority = vi.fn()

    render(
      <PayloadCard
        project={mockProject}
        onRemove={onRemove}
        onUpdatePriority={onUpdatePriority}
        installed={true}
      />
    )

    expect(screen.getByText('Installed')).toBeInTheDocument()
  })

  it('shows needs deploy badge when installed prop is false', () => {
    const onRemove = vi.fn()
    const onUpdatePriority = vi.fn()

    render(
      <PayloadCard
        project={mockProject}
        onRemove={onRemove}
        onUpdatePriority={onUpdatePriority}
        installed={false}
      />
    )

    expect(screen.getByText('Needs deploy')).toBeInTheDocument()
  })

  it('renders the priority menu on the semantic z-critical layer, not an arbitrary z-index', () => {
    const onRemove = vi.fn()
    const onUpdatePriority = vi.fn()

    render(
      <PayloadCard
        project={mockProject}
        onRemove={onRemove}
        onUpdatePriority={onUpdatePriority}
      />
    )

    // The priority button's text is the current priority value.
    fireEvent.click(screen.getByRole('button', { name: /required/i }))

    const menu = screen.getByRole('menu', { name: 'Prometheus' })
    // The tailwind.config.js z-index scale says to use semantic layers instead
    // of arbitrary z-[N] values on fixed elements: this menu portalls above
    // the z-modal MissionControlDialog, so it must use z-critical (600).
    expect(menu.className).toContain('z-critical')
    expect(menu.className).not.toMatch(/z-\[\d+\]/)
  })
})
