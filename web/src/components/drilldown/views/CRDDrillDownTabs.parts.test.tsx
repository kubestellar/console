import React from 'react'
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CRDInstancesTab } from './CRDDrillDownTabs.parts'

describe('CRDInstancesTab keyboard navigation', () => {
  it('activates namespaced instances with Enter and Space only', () => {
    const onInstanceClick = vi.fn()
    render(
      <CRDInstancesTab
        instances={[{ name: 'inst-a', namespace: 'ns-a' }, { name: 'inst-b' }]}
        isLoading={false}
        error={null}
        onInstanceClick={onInstanceClick}
      />,
    )
    const row = screen.getByRole('button', { name: /inst-a/ })
    expect(row).toHaveAttribute('tabindex', '0')
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.keyDown(row, { key: 'Enter' })
    fireEvent.keyDown(row, { key: ' ' })
    expect(onInstanceClick).toHaveBeenCalledTimes(2)
    expect(onInstanceClick).toHaveBeenCalledWith('ns-a')
  })
})
