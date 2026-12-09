import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { DeploymentIssueRow, PodRow } from '../NamespaceDrillDown.parts'
import type { DeploymentIssue, Pod } from '../useNamespaceDrillDown'

const deploymentIssue: DeploymentIssue = {
  name: 'web-frontend', namespace: 'production', replicas: 3, readyReplicas: 1,
}

const pod: Pod = {
  name: 'web-frontend-7d9c', status: 'Running',
}

describe('DeploymentIssueRow keyboard activation', () => {
  it('exposes the row as a focusable button activated by Enter and Space', () => {
    const onClick = vi.fn()
    render(<DeploymentIssueRow issue={deploymentIssue} onClick={onClick} />)

    const row = screen.getByRole('button', { name: /web-frontend/ })
    expect(row.hasAttribute('tabIndex') && row.tabIndex).toBe(0)

    fireEvent.keyDown(row, { key: 'Enter' })
    expect(onClick).toHaveBeenCalledOnce()

    fireEvent.keyDown(row, { key: ' ' })
    expect(onClick).toHaveBeenCalledTimes(2)

    // A non-activation key must not trigger the drilldown.
    fireEvent.keyDown(row, { key: 'ArrowRight' })
    expect(onClick).toHaveBeenCalledTimes(2)
  })
})

describe('PodRow keyboard activation', () => {
  it('exposes the row as a focusable button activated by Enter and Space', () => {
    const onClick = vi.fn()
    render(<PodRow pod={pod} onClick={onClick} />)

    const row = screen.getByRole('button', { name: /web-frontend-7d9c/ })
    expect(row.tabIndex).toBe(0)

    fireEvent.keyDown(row, { key: 'Enter' })
    expect(onClick).toHaveBeenCalledOnce()

    fireEvent.keyDown(row, { key: ' ' })
    expect(onClick).toHaveBeenCalledTimes(2)
  })
})
