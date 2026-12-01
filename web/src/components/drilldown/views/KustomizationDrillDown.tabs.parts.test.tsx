import React from 'react'
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { KustomizationResourcesTab } from './KustomizationDrillDown.tabs.parts'

describe('KustomizationResourcesTab keyboard navigation', () => {
  it('activates Pod and Deployment rows with Enter and Space only', () => {
    const onResourceClick = vi.fn()
    const deploy = { kind: 'Deployment', name: 'web-deploy', namespace: 'default' }
    render(
      <KustomizationResourcesTab
        appliedResources={[deploy, { kind: 'ConfigMap', name: 'cfg-map', namespace: 'default' }]}
        resourcesLoading={false}
        onResourceClick={onResourceClick}
      />,
    )
    const row = screen.getByRole('button', { name: /web-deploy/ })
    expect(row).toHaveAttribute('tabindex', '0')
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.keyDown(row, { key: 'Enter' })
    fireEvent.keyDown(row, { key: ' ' })
    expect(onResourceClick).toHaveBeenCalledTimes(2)
    expect(onResourceClick).toHaveBeenCalledWith(deploy)
  })
})
