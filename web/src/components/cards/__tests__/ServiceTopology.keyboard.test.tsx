import React from 'react'
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock('../CardDataContext', () => ({
  useReportCardDataState: vi.fn(),
}))

vi.mock('../../../hooks/useTopology', () => ({
  useTopology: () => ({
    graph: {
      nodes: [
        { id: 'cluster:c1', type: 'cluster', label: 'cluster-one', cluster: 'c1', health: 'healthy' },
      ],
      edges: [],
    },
    stats: null,
    isLoading: false,
    isRefreshing: false,
    isFailed: false,
    consecutiveFailures: 0,
    isDemoData: false,
  }),
}))

import { ServiceTopology } from '../ServiceTopology'

describe('ServiceTopology node keyboard navigation', () => {
  it('toggles node selection with Enter and Space', () => {
    render(<ServiceTopology />)
    const node = screen.getByRole('button', { name: 'cluster-one' })
    expect(node).toHaveAttribute('tabindex', '0')
    expect(node).toHaveAttribute('aria-pressed', 'false')
    fireEvent.keyDown(node, { key: 'Enter' })
    expect(screen.getByRole('button', { name: 'cluster-one' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(screen.getByRole('button', { name: 'cluster-one' }), { key: ' ' })
    expect(screen.getByRole('button', { name: 'cluster-one' })).toHaveAttribute('aria-pressed', 'false')
  })
})
