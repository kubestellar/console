import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type {
  KnativeEventingBroker,
  KnativeServingService,
  KnativeTrafficTarget,
} from '../demoData'
import { BrokerRow, ServiceRow, TabButton } from '../KnativeStatus.rows'

// Return the key so assertions do not depend on the English copy
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key }),
}))

function makeTarget(overrides: Partial<KnativeTrafficTarget> = {}): KnativeTrafficTarget {
  return {
    revisionName: 'api-00002',
    percent: 100,
    latestRevision: true,
    tag: '',
    ...overrides,
  }
}

function makeService(overrides: Partial<KnativeServingService> = {}): KnativeServingService {
  return {
    name: 'api',
    namespace: 'production',
    status: 'ready',
    url: 'https://api.production.example.com',
    latestCreatedRevision: 'api-00002',
    latestReadyRevision: 'api-00002',
    generation: 7,
    traffic: [makeTarget()],
    ...overrides,
  }
}

function makeBroker(overrides: Partial<KnativeEventingBroker> = {}): KnativeEventingBroker {
  return {
    name: 'default',
    namespace: 'staging',
    status: 'ready',
    triggerCount: 3,
    hasDeadLetterSink: false,
    brokerClass: 'Kafka',
    ...overrides,
  }
}

const STATUS_CASES = [
  ['ready', 'Ready', 'text-green-400'],
  ['not-ready', 'Not Ready', 'text-red-400'],
  ['unknown', 'Unknown', 'text-yellow-400'],
] as const

describe('ServiceRow', () => {
  it('renders name, namespace, generation and latest ready revision', () => {
    render(<ServiceRow svc={makeService({ traffic: [] })} />)

    expect(screen.getByText('api')).toBeInTheDocument()
    expect(screen.getByText('production')).toBeInTheDocument()
    expect(screen.getByText('gen 7')).toBeInTheDocument()
    expect(screen.getByText('api-00002')).toBeInTheDocument()
  })

  it.each(STATUS_CASES)('labels and colors the %s status', (status, label, color) => {
    render(<ServiceRow svc={makeService({ status })} />)

    expect(screen.getByText(label)).toHaveClass(color)
  })

  it('falls back when there is no ready revision', () => {
    render(<ServiceRow svc={makeService({ latestReadyRevision: '' })} />)

    expect(screen.getByText('knative.noRevision')).toBeInTheDocument()
  })

  it.each([
    ['empty', []],
    ['undefined', undefined],
  ])('renders no traffic bar when traffic is %s', (_case, traffic) => {
    render(
      <ServiceRow
        svc={makeService({ traffic: traffic as unknown as KnativeTrafficTarget[] })}
      />,
    )

    expect(screen.queryByTitle(/%/)).not.toBeInTheDocument()
  })

  it('hides the legend when one target takes all traffic', () => {
    render(<ServiceRow svc={makeService()} />)

    const segment = screen.getByTitle('api-00002: 100%')
    expect(segment).toHaveStyle({ width: '100%' })
    expect(segment).toHaveClass('rounded-l-full', 'rounded-r-full')
    expect(screen.queryByText(/: 100%/)).not.toBeInTheDocument()
  })

  it('shows the legend when a single target takes only part of the traffic', () => {
    render(<ServiceRow svc={makeService({ traffic: [makeTarget({ percent: 40 })] })} />)

    expect(screen.getByText('00002: 40%')).toBeInTheDocument()
  })

  it('sizes, colors and labels each segment of a split', () => {
    const traffic = [
      makeTarget({ revisionName: 'api-00003', percent: 80, tag: 'stable' }),
      makeTarget({ revisionName: 'api-00002', percent: 15, latestRevision: false }),
      makeTarget({ revisionName: 'api-00001', percent: 5, latestRevision: false, tag: 'canary' }),
    ]
    render(<ServiceRow svc={makeService({ traffic })} />)

    const first = screen.getByTitle('api-00003: 80% (stable)')
    const middle = screen.getByTitle('api-00002: 15%')
    const last = screen.getByTitle('api-00001: 5% (canary)')

    expect(first).toHaveStyle({ width: '80%' })
    expect(first).toHaveClass('bg-green-500', 'rounded-l-full')
    expect(middle).toHaveClass('bg-blue-500')
    expect(middle).not.toHaveClass('rounded-l-full', 'rounded-r-full')
    expect(last).toHaveClass('bg-yellow-500', 'rounded-r-full')

    // Legend prefers the tag, otherwise the revision suffix
    expect(screen.getByText('stable: 80%')).toBeInTheDocument()
    expect(screen.getByText('00002: 15%')).toBeInTheDocument()
    expect(screen.getByText('canary: 5%')).toBeInTheDocument()
  })

  it('labels a target without a revision name as @latest', () => {
    const traffic = [makeTarget({ revisionName: '', percent: 50 })]
    render(<ServiceRow svc={makeService({ traffic })} />)

    expect(screen.getByTitle('@latest: 50%')).toBeInTheDocument()
    expect(screen.getByText('@latest: 50%')).toBeInTheDocument()
  })
})

describe('BrokerRow', () => {
  it('renders name, namespace, class and trigger count', () => {
    render(<BrokerRow broker={makeBroker()} />)

    expect(screen.getByText('default')).toBeInTheDocument()
    expect(screen.getByText('staging › Kafka')).toBeInTheDocument()
    expect(screen.getByText('3 knative.triggers')).toBeInTheDocument()
  })

  it.each(STATUS_CASES)('labels and colors the %s status', (status, label, color) => {
    render(<BrokerRow broker={makeBroker({ status })} />)

    expect(screen.getByText(label)).toHaveClass(color)
  })

  it('shows the dead letter sink marker only when one is configured', () => {
    const { rerender } = render(<BrokerRow broker={makeBroker()} />)
    expect(screen.queryByText('knative.deadLetterSink')).not.toBeInTheDocument()

    rerender(<BrokerRow broker={makeBroker({ hasDeadLetterSink: true })} />)
    expect(screen.getByText('knative.deadLetterSink')).toBeInTheDocument()
  })
})

describe('TabButton', () => {
  const props = {
    onClick: () => {},
    icon: <span data-testid="tab-icon" />,
    label: 'Serving',
    count: 0,
  }

  it('renders the icon, label and a zero count', () => {
    render(<TabButton {...props} active={false} />)

    expect(screen.getByTestId('tab-icon')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Serving\s*0/ })).toBeInTheDocument()
  })

  it('calls onClick when clicked', () => {
    const onClick = vi.fn()
    render(<TabButton {...props} active={false} onClick={onClick} />)

    fireEvent.click(screen.getByRole('button'))

    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('styles the active tab differently from an inactive one', () => {
    const { rerender } = render(<TabButton {...props} active />)
    expect(screen.getByRole('button')).toHaveClass('text-primary')

    rerender(<TabButton {...props} active={false} />)
    expect(screen.getByRole('button')).toHaveClass('text-muted-foreground')
    expect(screen.getByRole('button')).not.toHaveClass('text-primary')
  })
})
