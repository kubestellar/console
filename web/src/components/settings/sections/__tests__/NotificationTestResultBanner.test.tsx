import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { NotificationTestResultBanner } from '../NotificationTestResultBanner'

// #25715: the four notification settings sections rendered the test-result
// banner inline with copy-pasted class strings that had drifted apart (Slack
// and Email carried a duplicated `border border-green-500/20` pair). These
// tests pin the shared banner's color contract and the single-border fix so
// the quartet cannot drift again.
describe('NotificationTestResultBanner', () => {
  it('renders a success banner with the design-system green classes', () => {
    const { container } = render(
      <NotificationTestResultBanner testResult={{ type: 'slack', success: true, message: 'sent' }} />
    )
    const banner = container.querySelector('[role="status"]')
    expect(banner).not.toBeNull()
    // The container carries the background/border pair; the text-status-*
    // token lives on the message (and icon), matching the inline copies it
    // replaces.
    expect(banner!.className).toContain('bg-green-500/10')
    expect(banner!.className).toContain('border-green-500/20')
    expect(banner!.className).not.toContain('red')
    const message = screen.getByText('sent')
    expect(message.className).toContain('text-status-success')
    const icon = banner!.querySelector('svg')
    expect(icon!.className.baseVal ?? icon!.className).toContain('text-status-success')
  })

  it('renders a failure banner with the design-system red classes', () => {
    const { container } = render(
      <NotificationTestResultBanner testResult={{ type: 'email', success: false, message: 'failed' }} />
    )
    const banner = container.querySelector('[role="status"]')
    expect(banner).not.toBeNull()
    expect(banner!.className).toContain('bg-red-500/10')
    expect(banner!.className).toContain('border-red-500/20')
    expect(banner!.className).not.toContain('green')
    const message = screen.getByText('failed')
    expect(message.className).toContain('text-status-error')
    const icon = banner!.querySelector('svg')
    expect(icon!.className.baseVal ?? icon!.className).toContain('text-status-error')
  })

  it('carries the border utility exactly once (no duplicated border pair)', () => {
    const { container } = render(
      <NotificationTestResultBanner testResult={{ type: 'pagerduty', success: true, message: 'ok' }} />
    )
    const banner = container.querySelector('[role="status"]')!
    // The pre-shared Slack/Email copies rendered `border border-green-500/20`
    // because the template string already ended in `border` when the variant
    // class was appended. The shared banner composes classes through cn(), so
    // the bare border utility must appear exactly once.
    const bareBorderCount = banner.className.split(/\s+/).filter(c => c === 'border').length
    expect(bareBorderCount).toBe(1)
  })

  it('does not mix the success and failure palettes', () => {
    const { container } = render(
      <NotificationTestResultBanner testResult={{ type: 'opsgenie', success: true, message: 'ok' }} />
    )
    const banner = container.querySelector('[role="status"]')!
    expect(banner.className).not.toContain('red')
    expect(banner.querySelector('svg')!.className.baseVal ?? '').not.toContain('error')
    const { container: failContainer } = render(
      <NotificationTestResultBanner testResult={{ type: 'opsgenie', success: false, message: 'no' }} />
    )
    const failBanner = failContainer.querySelector('[role="status"]')!
    expect(failBanner.className).not.toContain('green')
  })
})
