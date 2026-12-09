import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { PredictionRow } from '../UnifiedPredictionRow'
import type { UnifiedItem } from '../offlineDataTransforms'

const item: UnifiedItem = {
  id: 'risk-1',
  category: 'prediction',
  name: 'api-pod',
  cluster: 'prod-cluster',
  severity: 'critical',
  reason: 'Restart loop detected',
  predictionData: {
    id: 'risk-1',
    type: 'pod-crash',
    severity: 'high',
    name: 'api-pod',
    cluster: 'prod-cluster',
    reason: 'Restart loop detected',
  },
} as UnifiedItem

describe('PredictionRow keyboard activation', () => {
  it('activates the drill affordance via Enter on the chevron button', () => {
    const drillToCluster = vi.fn()
    render(
      <PredictionRow
        item={item}
        drillToCluster={drillToCluster}
        getFeedback={() => null}
        submitFeedback={vi.fn()}
      />,
    )

    const chevron = screen.getByRole('button', { name: 'Drill to cluster' })
    expect(chevron.tabIndex).toBe(0)
    fireEvent.keyDown(chevron, { key: 'Enter' })
    expect(drillToCluster).toHaveBeenCalledWith('prod-cluster')
  })
})
