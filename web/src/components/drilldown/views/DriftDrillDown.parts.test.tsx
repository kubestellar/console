import React from 'react'
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DriftChangesTab } from './DriftDrillDown.changes'
import type { DriftChange } from './drift-drilldown'

describe('DriftChangesTab keyboard navigation', () => {
  it('activates Pod and Deployment changes with Enter and Space only', () => {
    const onChangeClick = vi.fn()
    const podChange = { kind: 'Pod', name: 'pod-one', namespace: 'default', changeType: 'modified' } as DriftChange
    const cfgChange = { kind: 'ConfigMap', name: 'cfg-one', namespace: 'default', changeType: 'modified' } as DriftChange
    render(
      <DriftChangesTab
        changes={[podChange, cfgChange]}
        changesLoading={false}
        changesError={null}
        onChangeClick={onChangeClick}
        getChangeTypeStyle={() => ({ bg: 'bg-a', text: 'text-a', label: 'Modified' })}
      />,
    )
    const row = screen.getByRole('button', { name: /pod-one/ })
    expect(row).toHaveAttribute('tabindex', '0')
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.keyDown(row, { key: 'Enter' })
    fireEvent.keyDown(row, { key: ' ' })
    expect(onChangeClick).toHaveBeenCalledTimes(2)
    expect(onChangeClick).toHaveBeenCalledWith(podChange)
  })
})
