import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StatusBadge } from './StatusBadge'

describe('StatusBadge Component', () => {
  it('renders with text content', () => {
    render(<StatusBadge color="green">Active</StatusBadge>)
    expect(screen.getByText('Active')).toBeInTheDocument()
  })

  it('applies green color styles with high-contrast badge token', () => {
    const { container } = render(<StatusBadge color="green">OK</StatusBadge>)
    const badge = container.firstChild as HTMLElement
    expect(badge.className).toContain('bg-green-500/20')
    expect(badge.className).toContain('text-badge-success')
  })

  it('applies red color styles with high-contrast badge token', () => {
    const { container } = render(<StatusBadge color="red">Error</StatusBadge>)
    const badge = container.firstChild as HTMLElement
    expect(badge.className).toContain('bg-red-500/20')
    expect(badge.className).toContain('text-badge-error')
  })

  it('applies outline-solid variant with border', () => {
    const { container } = render(
      <StatusBadge color="blue" variant="outline">Info</StatusBadge>
    )
    const badge = container.firstChild as HTMLElement
    expect(badge.className).toContain('border')
    expect(badge.className).toContain('border-blue-500/30')
  })

  it('applies solid variant with WCAG AA contrast background', () => {
    const { container } = render(
      <StatusBadge color="green" variant="solid">Solid</StatusBadge>
    )
    const badge = container.firstChild as HTMLElement
    expect(badge.className).toContain('bg-green-700')
    expect(badge.className).toContain('text-white')
  })

  it('uses foreground text on gray badge instead of muted-foreground', () => {
    const { container } = render(<StatusBadge color="gray">Neutral</StatusBadge>)
    const badge = container.firstChild as HTMLElement
    expect(badge.className).toContain('bg-secondary')
    expect(badge.className).toContain('text-foreground')
    expect(badge.className).not.toContain('text-muted-foreground')
  })

  it('applies full rounding', () => {
    const { container } = render(
      <StatusBadge color="gray" rounded="full">Pill</StatusBadge>
    )
    const badge = container.firstChild as HTMLElement
    expect(badge.className).toContain('rounded-full')
  })

  it('applies default rounding', () => {
    const { container } = render(<StatusBadge color="gray">Tag</StatusBadge>)
    const badge = container.firstChild as HTMLElement
    expect(badge.className).toContain('rounded')
    expect(badge.className).not.toContain('rounded-full')
  })

  it('renders an icon when provided', () => {
    render(
      <StatusBadge color="yellow" icon={<span data-testid="badge-icon">!</span>}>
        Warning
      </StatusBadge>
    )
    expect(screen.getByTestId('badge-icon')).toBeInTheDocument()
  })

  it('applies xs size', () => {
    const { container } = render(
      <StatusBadge color="cyan" size="xs">Tiny</StatusBadge>
    )
    const badge = container.firstChild as HTMLElement
    expect(badge.className).toContain('text-2xs')
  })
})
