import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { ClusterInfo } from '../../../../hooks/useMCP'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}))

const mockIsClusterHealthy = vi.fn(() => true)
const mockIsClusterLoading = vi.fn(() => false)
const mockIsClusterUnreachable = vi.fn(() => false)
vi.mock('../../utils', () => ({
  isClusterHealthy: (c: ClusterInfo) => mockIsClusterHealthy(c),
  isClusterLoading: (c: ClusterInfo) => mockIsClusterLoading(c),
  isClusterUnreachable: (c: ClusterInfo) => mockIsClusterUnreachable(c),
}))

vi.mock('../../../ui/CloudProviderIcon', () => ({
  CloudProviderIcon: () => <div data-testid="cloud-provider-icon" />,
  detectCloudProvider: () => 'kubernetes',
  getProviderColor: () => '#326ce5',
}))

vi.mock('../../../ui/FlashingValue', () => ({
  FlashingValue: ({ value }: { value: unknown }) => <span>{String(value ?? '')}</span>,
}))

vi.mock('../../../charts/StatusIndicator', () => ({
  StatusIndicator: () => <div data-testid="status-indicator" />,
}))

vi.mock('../../../ui/StatusBadge', () => ({
  // Children must render: the alias-badge test asserts the +N count
  // text StatusBadge carries (the retired twin, which had no mock
  // here, read it through the real component).
  StatusBadge: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="status-badge">{children}</div>
  ),
}))

const mockIsTokenExpired = vi.fn(() => false)
vi.mock('../ClusterTokenRefresh', () => ({
  isTokenExpired: (c: ClusterInfo) => mockIsTokenExpired(c),
  useClusterRefreshSpin: () => false,
}))

vi.mock('../ClusterAuthBadges', () => ({
  ClusterAuthBadges: () => <div data-testid="cluster-auth-badges" />,
  ClusterIAMRefreshHint: () => null,
}))

vi.mock('../LocalClusterControls', () => ({
  LocalClusterControls: () => <div data-testid="local-cluster-controls" />,
}))

vi.mock('../ClusterGrid.common', () => ({
  ActionTooltipWrapper: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  RemoveClusterButton: () => <button data-testid="remove-cluster-button">Remove</button>,
  handleCardKeyDown: (callback: () => void) => (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      callback()
    }
  },
}))

import { ClusterCardList } from '../ClusterCardList'

describe('ClusterCardList', () => {
  const mockCluster: ClusterInfo = {
    name: 'staging-cluster',
    context: 'staging-context',
    server: 'https://staging.example.com',
    healthy: true,
    nodeCount: 4,
    podCount: 20,
    namespaces: ['default'],
    aliases: [],
  }

  const defaultProps = {
    cluster: mockCluster,
    isConnected: true,
    permissionsLoading: false,
    isClusterAdmin: true,
    onSelectCluster: vi.fn(),
    onRefreshCluster: vi.fn(),
    onRemoveCluster: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockIsClusterHealthy.mockReturnValue(true)
    mockIsClusterLoading.mockReturnValue(false)
    mockIsClusterUnreachable.mockReturnValue(false)
    mockIsTokenExpired.mockReturnValue(false)
  })

  it('renders cluster card in list layout', () => {
    const { getByText } = render(<ClusterCardList {...defaultProps} />)
    expect(getByText('staging-context')).toBeTruthy()
  })

  it('calls onSelectCluster when clicked', () => {
    const onSelectCluster = vi.fn()
    const { container } = render(<ClusterCardList {...defaultProps} onSelectCluster={onSelectCluster} />)
    const card = container.querySelector('[role="button"]')
    fireEvent.click(card!)
    expect(onSelectCluster).toHaveBeenCalledTimes(1)
  })

  it('calls onRefreshCluster when refresh button is clicked', () => {
    const onRefreshCluster = vi.fn()
    const { getByLabelText } = render(<ClusterCardList {...defaultProps} onRefreshCluster={onRefreshCluster} />)
    const refreshButton = getByLabelText('common.refresh')
    fireEvent.click(refreshButton)
    expect(onRefreshCluster).toHaveBeenCalledTimes(1)
  })

  it('renders GPU info when provided', () => {
    const gpuInfo = { total: 6, allocated: 3 }
    const { container } = render(<ClusterCardList {...defaultProps} gpuInfo={gpuInfo} />)
    expect(container.textContent).toContain('6')
  })

  it('renders drag handle when provided', () => {
    const dragHandle = <div data-testid="drag-handle">Drag</div>
    const { getByTestId } = render(<ClusterCardList {...defaultProps} dragHandle={dragHandle} />)
    expect(getByTestId('drag-handle')).toBeTruthy()
  })

  it('displays node and pod counts', () => {
    const { container } = render(<ClusterCardList {...defaultProps} />)
    expect(container.textContent).toContain('4')
    expect(container.textContent).toContain('20')
  })

  it('renders local cluster controls for supported providers', () => {
    const clusterWithLocalProvider = {
      ...mockCluster,
      distribution: 'kind',
    }
    const { getByTestId } = render(
      <ClusterCardList {...defaultProps} cluster={clusterWithLocalProvider} />
    )
    expect(getByTestId('local-cluster-controls')).toBeTruthy()
  })

  it('does not render remove button when cluster is reachable', () => {
    // RemoveClusterButton only renders when isConnected && unreachable
    const { queryByTestId } = render(<ClusterCardList {...defaultProps} />)
    expect(queryByTestId('remove-cluster-button')).toBeNull()
  })

  it('has accessible button role and label', () => {
    const { container } = render(<ClusterCardList {...defaultProps} />)
    const button = container.querySelector('[role="button"]')
    expect(button).toBeTruthy()
    expect(button?.getAttribute('aria-label')).toBe('Select cluster staging-context')
    expect(button?.getAttribute('tabIndex')).toBe('0')
  })

  it('renders cloud provider icon', () => {
    const { getAllByTestId } = render(<ClusterCardList {...defaultProps} />)
    expect(getAllByTestId('cloud-provider-icon').length).toBeGreaterThan(0)
  })

  // ---- Status-icon, keyboard and badge coverage (ported from the
  // retired __tests__ twin, issue #26438 batch 4: the flat suite
  // never exercised the unreachable/token-expired status icons, the
  // Enter-key activation, the current-cluster star, the alias badge
  // or the initial-loading shape. Adapted to this suite's vi.fn
  // utils/ClusterTokenRefresh mocks, which drive those states) ----

  it('displays the offline icon for an unreachable cluster (ported from the twin, #26438)', () => {
    mockIsClusterUnreachable.mockReturnValue(true)
    const { container } = render(<ClusterCardList {...defaultProps} />)
    expect(container.querySelector('[class*="lucide-wifi-off"]')).toBeTruthy()
  })

  it('displays the token-expired icon when the token is expired (ported from the twin, #26438)', () => {
    mockIsTokenExpired.mockReturnValue(true)
    const { container } = render(<ClusterCardList {...defaultProps} />)
    expect(container.querySelector('[class*="lucide-key-round"]')).toBeTruthy()
  })

  it('disables the refresh button when the cluster is unreachable (ported from the twin, #26438)', () => {
    mockIsClusterUnreachable.mockReturnValue(true)
    const onRefreshCluster = vi.fn()
    const { container } = render(<ClusterCardList {...defaultProps} onRefreshCluster={onRefreshCluster} />)
    const refreshButton = Array.from(container.querySelectorAll('button')).find(
      (el) => el.getAttribute('aria-label') === 'cluster.controlsDisabledOffline',
    )
    expect(refreshButton).toBeDefined()
    expect(refreshButton).toBeDisabled()
  })

  it('displays the current-cluster star icon (ported from the twin, #26438)', () => {
    const currentCluster: ClusterInfo = { ...mockCluster, isCurrent: true }
    const { container } = render(<ClusterCardList {...defaultProps} cluster={currentCluster} />)
    expect(container.querySelector('[class*="lucide-star"]')).toBeTruthy()
  })

  it('displays the alias badge count when the cluster has aliases (ported from the twin, #26438)', () => {
    const aliasedCluster: ClusterInfo = { ...mockCluster, aliases: ['alias1', 'alias2'] }
    render(<ClusterCardList {...defaultProps} cluster={aliasedCluster} />)
    expect(screen.getByText('+2')).toBeTruthy()
  })

  it('calls onSelectCluster on Enter key press (ported from the twin, #26438)', () => {
    const onSelectCluster = vi.fn()
    const { container } = render(<ClusterCardList {...defaultProps} onSelectCluster={onSelectCluster} />)
    const card = container.querySelector('[role="button"]')
    fireEvent.keyDown(card!, { key: 'Enter' })
    expect(onSelectCluster).toHaveBeenCalledTimes(1)
  })

  it('displays the initial-loading shape with placeholder dashes (ported from the twin, #26438)', () => {
    mockIsClusterLoading.mockReturnValue(true)
    const loadingCluster: ClusterInfo = {
      ...mockCluster,
      nodeCount: undefined,
      podCount: undefined,
    }
    render(<ClusterCardList {...defaultProps} cluster={loadingCluster} />)
    expect(screen.getAllByText('-').length).toBeGreaterThanOrEqual(1)
  })
})
