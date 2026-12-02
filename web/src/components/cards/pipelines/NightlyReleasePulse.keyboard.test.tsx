import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { RunDot } from './NightlyReleasePulse.parts'

const DOT = { conclusion: 'success' as const, htmlUrl: 'https://github.com/o/r/actions/runs/1', date: '2026-01-01' }

describe('RunDot keyboard support', () => {
  it('shows the details popup on focus and hides it with Escape', async () => {
    const user = userEvent.setup()
    render(<RunDot dot={DOT} />)
    await user.tab()
    expect(screen.getByText(/View on GitHub/)).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByText(/View on GitHub/)).not.toBeInTheDocument()
  })
})
