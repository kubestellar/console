import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ClusterDetailHeader } from './ClusterDetailHeader'
import type { ClusterInfo, ClusterHealth } from '../../hooks/useMCP'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, opts?: Record<string, unknown>) => {
    if (opts && typeof opts === 'object') {
      return Object.entries(opts).reduce((acc, [k, v]) => acc.replace(`{{${k}}}`, String(v)), key)
    }
    return key
  } }),
}))

const health = (overrides: Partial<ClusterHealth> = {}): ClusterHealth => ({
  cluster: 'prod-cluster',
  healthy: true,
  nodeCount: 3,
  readyNodes: 3,
  ...overrides,
})

const clusterInfo = (overrides: Partial<ClusterInfo> = {}): ClusterInfo => ({
  name: 'prod-cluster',
  context: 'prod-cluster',
  server: 'https://api.prod.example.com:6443',
  healthy: true,
  ...overrides,
})

function setup(overrides: Partial<Parameters<typeof ClusterDetailHeader>[0]> = {}) {
  const props = {
    clusterName: 'prod-cluster',
    clusterUser: 'admin',
    clusterInfo: clusterInfo(),
    health: health(),
    isUnreachable: false,
    isHealthy: true,
    aliasList: ['prod-cluster', 'prod-backup'],
    headerAliasSummary: 'prod-backup',
    serverAddress: 'https://api.prod.example.com:6443',
    onClose: vi.fn(),
    ...overrides,
  }
  render(<ClusterDetailHeader {...props} />)
  return { props }
}

describe('ClusterDetailHeader', () => {
  it('renders the short cluster name, aliases and server address', () => {
    setup({ clusterName: 'ctx/prod-cluster' })
    expect(screen.getByRole('heading', { name: 'prod-cluster' })).toBeInTheDocument()
    expect(screen.getByText(/clusterDetail.akaLabel/)).toHaveTextContent('prod-backup')
    expect(screen.getByTestId('cluster-detail-server-address')).toHaveTextContent('https://api.prod.example.com:6443')
  })

  it('hides the alias line and server address when absent', () => {
    setup({ aliasList: [], headerAliasSummary: '', serverAddress: undefined })
    expect(screen.queryByText(/clusterDetail.akaLabel/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('cluster-detail-server-address')).not.toBeInTheDocument()
  })

  it('invokes onClose from the close button', async () => {
    const user = userEvent.setup()
    const { props } = setup()
    await user.click(screen.getByRole('button', { name: 'actions.close' }))
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('shows the cloud provider console link when a console URL is derivable', () => {
    setup({ clusterInfo: clusterInfo({ distribution: 'gke' }) })
    const link = screen.getByRole('link', { name: /Google GKE/ })
    expect(link).toHaveAttribute('href', 'https://console.cloud.google.com/kubernetes/list/overview')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('falls back to a non-link provider chip when no console URL exists', () => {
    setup({ clusterInfo: clusterInfo({ distribution: 'kind' }) })
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByText('Kind')).toBeInTheDocument()
  })

  it('keeps the remove button hidden for reachable clusters and non-kubeconfig sources', () => {
    setup({ isUnreachable: false, onRemove: vi.fn() })
    expect(screen.queryByTestId('cluster-detail-remove-button')).not.toBeInTheDocument()

    setup({ isUnreachable: true, clusterInfo: clusterInfo({ source: 'hub' }), onRemove: vi.fn() })
    expect(screen.queryByTestId('cluster-detail-remove-button')).not.toBeInTheDocument()
  })

  it('shows remove and rename only for unreachable kubeconfig clusters / when provided', async () => {
    const user = userEvent.setup()
    const { props } = setup({
      isUnreachable: true,
      isHealthy: false,
      clusterInfo: clusterInfo({ source: 'kubeconfig' }),
      onRemove: vi.fn(),
      onRename: vi.fn(),
    })
    const remove = screen.getByTestId('cluster-detail-remove-button')
    await user.click(remove)
    expect(props.onRemove).toHaveBeenCalledWith('prod-cluster')

    await user.click(screen.getByRole('button', { name: 'clusterDetail.renameCluster' }))
    expect(props.onRename).toHaveBeenCalledWith('prod-cluster')
  })

  it('omits rename and remove buttons when handlers are not passed', () => {
    setup()
    expect(screen.queryByRole('button', { name: 'clusterDetail.renameCluster' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('cluster-detail-remove-button')).not.toBeInTheDocument()
  })
})
