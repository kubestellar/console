import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ArgoAiTab } from './ArgoAiTab'
import type { ArgoAiTabProps } from './types'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const baseProps: ArgoAiTabProps = {
  isAgentConnected: true,
  aiAnalysisLoading: false,
  aiAnalysis: null,
  onDiagnose: vi.fn(),
}

describe('ArgoAiTab', () => {
  it('renders analyze Button with explicit type and invokes onDiagnose when connected', async () => {
    const onDiagnose = vi.fn()
    render(<ArgoAiTab {...baseProps} onDiagnose={onDiagnose} />)

    const analyzeButton = screen.getByRole('button', { name: 'Analyze Application' })
    expect(analyzeButton).toHaveAttribute('type', 'button')
    expect(analyzeButton).not.toBeDisabled()

    await userEvent.click(analyzeButton)
    expect(onDiagnose).toHaveBeenCalledTimes(1)
  })

  it('disables analyze Button when agent is disconnected', () => {
    render(<ArgoAiTab {...baseProps} isAgentConnected={false} />)
    expect(screen.getByRole('button', { name: 'Analyze Application' })).toBeDisabled()
  })

  it('renders AI analysis output when available', () => {
    render(<ArgoAiTab {...baseProps} aiAnalysis="Application is synced and healthy." />)
    expect(screen.getByText('Application is synced and healthy.')).toBeInTheDocument()
  })
})
