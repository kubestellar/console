import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ClusterHealthStatsGrid } from '../ClusterHealthStatsGrid'
import type { FederatedCluster, ProviderHubStatus } from '../../../hooks/useFederation'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
  }),
}))

describe('ClusterHealthStatsGrid', () => {
  const baseProps = {
    healthyClusters: 4,
    unhealthyClusters: 2,
    tokenExpiredClusters: 1,
    networkOfflineClusters: 3,
    federationHubs: [] as ProviderHubStatus[],
    federationClusters: [] as FederatedCluster[],
  }

  it('renders all health status tiles with high-contrast badge text tokens', () => {
    render(<ClusterHealthStatsGrid {...baseProps} />)

    const healthyLabel = screen.getByText('common:common.healthy')
    const unhealthyLabel = screen.getByText('common:common.unhealthy')
    const authErrorLabel = screen.getByText('clusterHealth.authErrorLabel')
    const offlineLabel = screen.getByText('common:common.offline')

    expect(healthyLabel.className).toContain('text-badge-success')
    expect(unhealthyLabel.className).toContain('text-badge-error')
    expect(authErrorLabel.className).toContain('text-badge-error')
    expect(offlineLabel.className).toContain('text-badge-warning')

    expect(screen.getByText('4')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('renders detected federation hub tiles with info badge contrast token', () => {
    const federationHubs: ProviderHubStatus[] = [
      { provider: 'ocm', hubContext: 'hub-prod', detected: true, version: 'v1' },
      { provider: 'karmada', hubContext: 'karmada-ctl', detected: false },
    ]
    const federationClusters: FederatedCluster[] = [
      { provider: 'ocm', hubContext: 'hub-prod', name: 'c1', state: 'joined', available: 'True' },
      { provider: 'ocm', hubContext: 'hub-prod', name: 'c2', state: 'pending', available: 'Unknown' },
    ]

    render(
      <ClusterHealthStatsGrid
        {...baseProps}
        federationHubs={federationHubs}
        federationClusters={federationClusters}
        isDemoData={true}
      />,
    )

    const hubLabel = screen.getByText('OCM')
    expect(hubLabel.className).toContain('text-badge-info')
    expect(screen.queryByText('Karmada')).not.toBeInTheDocument()
  })
})
