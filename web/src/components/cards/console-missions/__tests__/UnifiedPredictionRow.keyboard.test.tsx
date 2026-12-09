import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PredictionRow } from '../UnifiedPredictionRow'
import type { UnifiedItem } from '../offlineDataTransforms'

// CardAIActions pulls in useApiKeyCheck (useNavigate/useToast), which needs a
// Router and toast context the row itself does not own. The keyboard wiring
// under test lives on the row, so stub the AI actions the same way
// ConsoleOfflineDetectionCard.test.tsx stubs CardComponents.
vi.mock('../../../lib/cards/CardComponents', () => ({
  CardAIActions: () => null,
}))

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
      <MemoryRouter>
        <PredictionRow
          item={item}
          drillToCluster={drillToCluster}
          getFeedback={() => null}
          submitFeedback={vi.fn()}
        />
      </MemoryRouter>,
    )

    const chevron = screen.getByRole('button', { name: 'Drill to cluster' })
    expect(chevron.tabIndex).toBe(0)
    fireEvent.keyDown(chevron, { key: 'Enter' })
    expect(drillToCluster).toHaveBeenCalledWith('prod-cluster')
  })
})
