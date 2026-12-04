import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthTypeSelector, CloudIAMSection, AdvancedOptionsSection } from './ConnectTab.parts'
import { CLOUD_IAM_COMMANDS } from './ConnectTab.constants'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, opts?: Record<string, unknown>) => {
    if (opts && typeof opts === 'object') {
      return Object.entries(opts).reduce((acc, [k, v]) => acc.replace(`{{${k}}}`, String(v)), key)
    }
    return key
  } }),
}))

describe('AuthTypeSelector', () => {
  it('renders three auth-method cards and switches the selection', async () => {
    const user = userEvent.setup()
    const setAuthType = vi.fn()
    const { rerender } = render(<AuthTypeSelector authType="token" setAuthType={setAuthType} />)
    const cards = screen.getAllByRole('button')
    expect(cards).toHaveLength(3)
    expect(cards[0].className).toContain('border-purple-500')
    expect(cards[1].className).not.toContain('border-purple-500')

    await user.click(cards[1])
    expect(setAuthType).toHaveBeenCalledWith('certificate')

    rerender(<AuthTypeSelector authType="cloud-iam" setAuthType={setAuthType} />)
    expect(screen.getAllByRole('button')[2].className).toContain('border-purple-500')
  })
})

describe('CloudIAMSection', () => {
  it('offers four providers and shows auth/register commands for the selection', async () => {
    const user = userEvent.setup()
    const setSelectedCloudProvider = vi.fn()
    render(<CloudIAMSection selectedCloudProvider="eks" setSelectedCloudProvider={setSelectedCloudProvider} />)

    // 4 provider buttons plus 2 CopyButton elements (auth + register commands)
    const allButtons = screen.getAllByRole('button')
    expect(allButtons).toHaveLength(6)
    const providerButtons = allButtons.slice(0, 4)
    await user.click(providerButtons[1])
    expect(setSelectedCloudProvider).toHaveBeenCalledWith('gke')

    expect(screen.getByText(CLOUD_IAM_COMMANDS.eks.auth)).toBeInTheDocument()
    expect(screen.getByText(CLOUD_IAM_COMMANDS.eks.register)).toBeInTheDocument()
  })

  it('hides the register step for OpenShift because oc login registers too', () => {
    render(<CloudIAMSection selectedCloudProvider="openshift" setSelectedCloudProvider={vi.fn()} />)
    expect(screen.getByText(CLOUD_IAM_COMMANDS.openshift.auth)).toBeInTheDocument()
    expect(screen.queryByText(CLOUD_IAM_COMMANDS.eks.register)).not.toBeInTheDocument()
    expect(screen.queryByText('cluster.cloudIAMStepRegister')).not.toBeInTheDocument()
  })
})

describe('AdvancedOptionsSection', () => {
  it('expands to reveal CA input and skip-TLS checkbox wired to the setters', async () => {
    const user = userEvent.setup()
    const setShowAdvanced = vi.fn()
    const setCaData = vi.fn()
    const setSkipTls = vi.fn()
    const { rerender } = render(
      <AdvancedOptionsSection
        showAdvanced={false}
        setShowAdvanced={setShowAdvanced}
        caData=""
        setCaData={setCaData}
        skipTls={false}
        setSkipTls={setSkipTls}
      />,
    )
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /cluster.connectAdvanced/ }))
    expect(setShowAdvanced).toHaveBeenCalledWith(true)

    rerender(
      <AdvancedOptionsSection
        showAdvanced
        setShowAdvanced={setShowAdvanced}
        caData="---cert---"
        setCaData={setCaData}
        skipTls
        setSkipTls={setSkipTls}
      />,
    )
    const textarea = screen.getByPlaceholderText('-----BEGIN CERTIFICATE-----') as HTMLTextAreaElement
    expect(textarea.value).toBe('---cert---')
    await user.type(textarea, 'x')
    expect(setCaData).toHaveBeenCalledWith('---cert---x')

    const checkbox = screen.getByRole('checkbox') as HTMLInputElement
    expect(checkbox.checked).toBe(true)
    await user.click(checkbox)
    expect(setSkipTls).toHaveBeenCalledWith(false)
  })
})
