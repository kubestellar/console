import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  getKindIcon,
  NamespaceLoadingView,
  NamespaceTimedOutView,
  NamespaceEmptyState,
  ResourceViewToolbar,
  ListResourceRow,
  DeploymentTreeRow,
} from './NamespaceResources.parts'
import type { PodInfo, Deployment } from '../../../hooks/useMCP'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key }),
}))

describe('NamespaceResources view states', () => {
  it('getKindIcon returns an icon per resource kind and undefined for unknown kinds', () => {
    const kinds = ['Pod', 'Deployment', 'Service', 'Job', 'HPA', 'ConfigMap', 'Secret', 'ServiceAccount', 'PVC'] as const
    for (const kind of kinds) {
      const { container } = render(<>{getKindIcon(kind)}</>)
      expect(container.querySelector('svg')).toBeInTheDocument()
    }
    // The exhaustive switch has no default: unknown kinds yield nothing
    const { container } = render(<>{getKindIcon('Unknown' as never)}</>)
    expect(container.textContent).toBe('')
  })

  it('renders the loading, timed-out and empty states', () => {
    const { rerender } = render(<NamespaceLoadingView />)
    expect(screen.getByText('Loading namespace resources...')).toBeInTheDocument()
    rerender(<NamespaceTimedOutView />)
    expect(screen.getByText(/Loading timed out/)).toBeInTheDocument()
    rerender(<NamespaceEmptyState />)
    expect(screen.getByText(/No resources found/)).toBeInTheDocument()
  })
})

describe('ResourceViewToolbar', () => {
  it('switches between list and tree view modes', async () => {
    const user = userEvent.setup()
    const setViewMode = vi.fn()
    render(<ResourceViewToolbar viewMode="list" setViewMode={setViewMode} isPartiallyLoading={false} isRefreshing={false} lastUpdated={null} />)
    await user.click(screen.getByRole('button', { name: 'Tree view' }))
    expect(setViewMode).toHaveBeenCalledWith('tree')
    await user.click(screen.getByRole('button', { name: 'List view' }))
    expect(setViewMode).toHaveBeenCalledWith('list')
  })

  it('shows the loading-more indicator while partially loading', () => {
    render(<ResourceViewToolbar viewMode="tree" setViewMode={vi.fn()} isPartiallyLoading isRefreshing={false} lastUpdated={null} />)
    expect(screen.getByText('common.loadingMore')).toBeInTheDocument()
  })
})

describe('ListResourceRow', () => {
  it('renders name, detail and colored status and fires onClick', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(
      <ListResourceRow
        resource={{ kind: 'Pod', name: 'web-abc', status: 'Running', statusColor: 'green', detail: '2m' }}
        onClick={onClick}
      />,
    )
    expect(screen.getByText('web-abc')).toBeInTheDocument()
    expect(screen.getByText('2m')).toBeInTheDocument()
    expect(screen.getByText('Running')).toBeInTheDocument()
    await user.click(screen.getByRole('button'))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('omits the status chip and detail when not provided', () => {
    render(<ListResourceRow resource={{ kind: 'Secret', name: 'tls-cert', statusColor: 'gray' }} onClick={vi.fn()} />)
    expect(screen.getByText('tls-cert')).toBeInTheDocument()
    expect(screen.queryByText('2m')).not.toBeInTheDocument()
  })
})

const pod = (overrides: Partial<PodInfo>): PodInfo => ({
  name: 'web-0',
  namespace: 'default',
  status: 'Running',
  ready: '1/1',
  restarts: 0,
  age: '2m',
  ...overrides,
})

const dep = (overrides: Partial<Deployment>): Deployment => ({
  name: 'web',
  namespace: 'default',
  status: 'running',
  replicas: 3,
  readyReplicas: 3,
  updatedReplicas: 3,
  availableReplicas: 3,
  progress: 100,
  ...overrides,
})

describe('DeploymentTreeRow', () => {
  it('expands to list pods and reports readiness coloring', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    const onPodClick = vi.fn()
    const pods = [pod({ name: 'web-0' }), pod({ name: 'web-1' })]
    const { rerender } = render(
      <DeploymentTreeRow dep={dep()} depPods={pods} isExpanded onToggle={onToggle} onDeploymentClick={vi.fn()} onPodClick={onPodClick} />,
    )
    expect(screen.getByText('web-0')).toBeInTheDocument()
    expect(screen.getByText('(2 pods)')).toBeInTheDocument()
    expect(screen.getByText('3/3')).toBeInTheDocument()
    const depButton = screen.getByText('web').closest('button') as HTMLElement
    await user.click(depButton)
    await user.click(screen.getByText('web-1'))
    expect(onPodClick).toHaveBeenCalledWith(expect.objectContaining({ name: 'web-1' }))

    rerender(
      <DeploymentTreeRow dep={dep({ readyReplicas: 1 })} depPods={pods} isExpanded={false} onToggle={onToggle} onDeploymentClick={vi.fn()} onPodClick={vi.fn()} />,
    )
    expect(screen.queryByText('web-0')).not.toBeInTheDocument()
    // Ready-replica mismatch turns the count orange instead of green
    const mismatch = screen.getByText('1/3')
    expect(mismatch.className).toContain('text-orange-400')
  })

  it('caps the pod list and renders a spacer instead of a chevron when a deployment has no pods', async () => {
    const user = userEvent.setup()
    const many = Array.from({ length: 12 }, (_, i) => pod({ name: `p-${i}` }))
    const view = render(
      <DeploymentTreeRow dep={dep()} depPods={many} isExpanded onToggle={vi.fn()} onDeploymentClick={vi.fn()} onPodClick={vi.fn()} />,
    )
    expect(screen.getByText('+2 more')).toBeInTheDocument()
    expect(screen.queryByText('p-11')).not.toBeInTheDocument()
    view.unmount()

    const onToggle = vi.fn()
    const { container } = render(<DeploymentTreeRow dep={dep()} depPods={[]} isExpanded={false} onToggle={onToggle} onDeploymentClick={vi.fn()} onPodClick={vi.fn()} />)
    expect(screen.queryByText(/pods/)).not.toBeInTheDocument()
    // No pods: the toggle button stays mounted but swaps its chevron for an empty spacer
    const buttons = container.querySelectorAll('button')
    expect(buttons).toHaveLength(2)
    expect(buttons[0].querySelector('svg')).toBeNull() // spacer, not a chevron
    await user.click(buttons[0])
    expect(onToggle).not.toHaveBeenCalled()
  })
})
