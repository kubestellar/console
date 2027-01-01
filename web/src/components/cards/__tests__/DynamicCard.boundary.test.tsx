import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import type { DynamicCardDefinition } from '../../../lib/dynamic-cards/types'

const mockGetDynamicCard = vi.fn()
const mockCompileCardCode = vi.fn()
const mockCreateCardComponent = vi.fn()

vi.mock('../../../lib/dynamic-cards/dynamicCardRegistry', () => ({
  getDynamicCard: (...args: unknown[]) => mockGetDynamicCard(...args),
}))

vi.mock('../../../lib/dynamic-cards/compiler', () => ({
  compileCardCode: (...args: unknown[]) => mockCompileCardCode(...args),
  createCardComponent: (...args: unknown[]) => mockCreateCardComponent(...args),
}))

vi.mock('../../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/analytics')>()),
  emitError: vi.fn(),
  markErrorReported: vi.fn(),
}))

vi.mock('../../../lib/chunkErrors', () => ({
  isChunkLoadError: () => false,
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && 'count' in opts ? `${key}:${opts.count}` : key,
  }),
}))

vi.mock('../CardDataContext', () => ({
  useCardDemoState: () => ({ shouldUseDemoData: false }),
  useReportCardDataState: vi.fn(),
}))

import { DynamicCard } from '../DynamicCard'

const originalConsoleError = console.error

describe('DynamicCard error boundary isolation and recovery', () => {
  beforeEach(() => {
    console.error = vi.fn()
    vi.clearAllMocks()
  })

  afterAll(() => {
    console.error = originalConsoleError
  })

  it('catches corrupted lookup errors inside localized boundary and recovers on Reset Card', () => {
    let corrupted = true
    mockGetDynamicCard.mockImplementation(() => {
      if (corrupted) {
        throw new SyntaxError('Unexpected token in nested card payload')
      }
      return {
        id: 'market-card',
        title: 'Market Card',
        tier: 'tier1',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
        cardDefinition: {
          layout: 'list',
          dataSource: 'static',
          columns: [{ field: 'name', label: 'Name' }],
          staticData: [{ name: 'Recovered Row' }],
        },
      } satisfies DynamicCardDefinition
    })

    render(
      <div>
        <div data-testid="sibling-card">Sibling intact</div>
        <DynamicCard config={{ dynamicCardId: 'market-card' }} />
      </div>,
    )

    expect(screen.getByTestId('sibling-card')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('dynamicCard.renderErrorTitle')).toBeInTheDocument()
    expect(screen.getByText('dynamicCard.renderErrorMessage')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'dynamicCard.renderRetryLeft:3' })).toBeInTheDocument()

    corrupted = false
    fireEvent.click(screen.getByRole('button', { name: 'dynamicCard.resetCard' }))

    expect(screen.getByText('Recovered Row')).toBeInTheDocument()
  })

  it('isolates render errors from a crashing Tier 2 dynamic card and resets cleanly', async () => {
    let shouldCrash = true
    const FlakyTier2Component = () => {
      if (shouldCrash) {
        throw new Error('Malformed nested JSON access')
      }
      return <div data-testid="t2-recovered">Tier 2 recovered</div>
    }

    mockGetDynamicCard.mockReturnValue({
      id: 't2-card',
      title: 'T2 Card',
      tier: 'tier2',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
      sourceCode: 'export default function Card() { return null }',
    } satisfies DynamicCardDefinition)

    mockCompileCardCode.mockResolvedValue({ code: 'compiled', error: null })
    mockCreateCardComponent.mockResolvedValue({
      component: FlakyTier2Component,
      cleanup: vi.fn(),
      error: null,
    })

    await act(async () => {
      render(<DynamicCard config={{ dynamicCardId: 't2-card' }} />)
    })

    await waitFor(() => {
      expect(screen.getByText('dynamicCard.renderErrorTitle')).toBeInTheDocument()
    })

    shouldCrash = false
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'dynamicCard.resetCard' }))
    })

    await waitFor(() => {
      expect(screen.getByTestId('t2-recovered')).toBeInTheDocument()
    })
  })

  it('handles non-object config and malformed array cardDefinition without crashing', () => {
    // @ts-expect-error intentional corrupted config array
    const { rerender } = render(<DynamicCard config={['bad-config']} />)
    expect(screen.getByText('dynamicCard.missingConfig')).toBeInTheDocument()

    mockGetDynamicCard.mockReturnValue({
      id: 'bad-t1',
      tier: 'tier1',
      cardDefinition: ['not-an-object'],
    })

    rerender(<DynamicCard config={{ dynamicCardId: 'bad-t1' }} />)
    expect(screen.getByText('dynamicCard.invalidDefinition')).toBeInTheDocument()
  })
})
