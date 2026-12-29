import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ArgoDiffTab } from './ArgoDiffTab'
import type { ArgoDiffTabProps } from './types'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const baseProps: ArgoDiffTabProps = {
  diffOutput: 'apiVersion: argoproj.io/v1alpha1\nkind: Application',
  diffLoading: false,
  copiedField: null,
  onCopy: vi.fn(),
}

describe('ArgoDiffTab', () => {
  it('renders manifest output and triggers copy via design system Button', async () => {
    const onCopy = vi.fn()
    render(<ArgoDiffTab {...baseProps} onCopy={onCopy} />)

    expect(screen.getByText('drilldown.argoApp.applicationManifest')).toBeInTheDocument()
    const copyButton = screen.getByRole('button', { name: 'drilldown.argoApp.copyButton' })
    expect(copyButton).toHaveAttribute('type', 'button')

    await userEvent.click(copyButton)
    expect(onCopy).toHaveBeenCalledWith('diff', baseProps.diffOutput)
  })

  it('shows the check icon when diff was copied', () => {
    const { container } = render(<ArgoDiffTab {...baseProps} copiedField="diff" />)
    expect(container.querySelector('svg.lucide-check')).toBeInTheDocument()
  })

  it('renders empty state and hides copy button when no manifest is present', () => {
    render(<ArgoDiffTab {...baseProps} diffOutput={null} />)
    expect(screen.getByText('drilldown.argoApp.noManifest')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'drilldown.argoApp.copyButton' })).not.toBeInTheDocument()
  })

  it('renders loading indicator while diff is loading', () => {
    const { container } = render(<ArgoDiffTab {...baseProps} diffLoading={true} />)
    expect(container.querySelector('svg.lucide-loader-circle')).toBeInTheDocument()
  })
})
