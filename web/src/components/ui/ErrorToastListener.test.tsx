import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { ToastProvider } from './Toast'
import { ErrorToastListener } from './ErrorToastListener'

describe('ErrorToastListener', () => {
  it('shows a toast when a stellar-error event is dispatched (#23188)', async () => {
    render(
      <ToastProvider>
        <ErrorToastListener />
      </ToastProvider>
    )

    act(() => {
      window.dispatchEvent(new CustomEvent('stellar-error', {
        detail: { operation: 'getState', error: 'network unreachable', timestamp: Date.now() },
      }))
    })

    expect(await screen.findByText(/Stellar getState failed: network unreachable/i)).toBeInTheDocument()
  })

  it('shows a toast when a drilldown-ws-error event is dispatched (#25716)', async () => {
    render(
      <ToastProvider>
        <ErrorToastListener />
      </ToastProvider>
    )

    act(() => {
      window.dispatchEvent(new CustomEvent('drilldown-ws-error', {
        detail: { operation: 'open agent connection', error: 'token error' },
      }))
    })

    expect(await screen.findByText(/Drill-down failed to open agent connection: token error/i)).toBeInTheDocument()
  })
})
