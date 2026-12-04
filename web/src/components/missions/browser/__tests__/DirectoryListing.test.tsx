import React from 'react'
/**
 * DirectoryListing unit tests
 *
 * Covers: list/grid view modes, file/directory rendering, and interaction callbacks.
 */

import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DirectoryListing } from '../DirectoryListing'
import type { BrowseEntry } from '../../../../lib/missions/types'

const mockEntries: BrowseEntry[] = [
  {
    name: 'configs',
    path: '/root/configs',
    type: 'directory',
  },
  {
    name: 'mission.yaml',
    path: '/root/mission.yaml',
    type: 'file',
    size: 1024,
  },
  {
    name: 'README.md',
    path: '/root/README.md',
    type: 'file',
    size: 512,
    description: 'Documentation file',
  },
]

describe('DirectoryListing', () => {
  it('renders entries in list view mode', () => {
    const onSelect = vi.fn()

    render(
      <DirectoryListing
        entries={mockEntries}
        viewMode="list"
        onSelect={onSelect}
      />
    )

    expect(screen.getByText('configs')).toBeInTheDocument()
    expect(screen.getByText('mission.yaml')).toBeInTheDocument()
    expect(screen.getByText('README.md')).toBeInTheDocument()
  })

  it('renders entries in grid view mode', () => {
    const onSelect = vi.fn()

    render(
      <DirectoryListing
        entries={mockEntries}
        viewMode="grid"
        onSelect={onSelect}
      />
    )

    expect(screen.getByText('configs')).toBeInTheDocument()
    expect(screen.getByText('mission.yaml')).toBeInTheDocument()
    expect(screen.getByText('README.md')).toBeInTheDocument()
  })

  it('calls onSelect when an entry is clicked', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()

    render(
      <DirectoryListing
        entries={mockEntries}
        viewMode="list"
        onSelect={onSelect}
      />
    )

    const entry = screen.getByText('mission.yaml')
    await user.click(entry)

    expect(onSelect).toHaveBeenCalledWith(mockEntries[1])
  })

  it('displays file sizes when provided', () => {
    const onSelect = vi.fn()

    render(
      <DirectoryListing
        entries={mockEntries}
        viewMode="list"
        onSelect={onSelect}
      />
    )

    expect(screen.getByText('1 KB')).toBeInTheDocument()
    expect(screen.getByText('512 B')).toBeInTheDocument()
  })

  it('displays file descriptions when provided', () => {
    const onSelect = vi.fn()

    render(
      <DirectoryListing
        entries={mockEntries}
        viewMode="list"
        onSelect={onSelect}
      />
    )

    expect(screen.getByText('Documentation file')).toBeInTheDocument()
  })

  it('renders import button for files when onImport is provided', () => {
    const onSelect = vi.fn()
    const onImport = vi.fn()

    render(
      <DirectoryListing
        entries={mockEntries}
        viewMode="list"
        onSelect={onSelect}
        onImport={onImport}
      />
    )

    const importButtons = screen.getAllByTitle('Import mission')
    expect(importButtons).toHaveLength(2) // Two files in mockEntries
  })

  it('calls onImport when import button is clicked', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const onImport = vi.fn()

    render(
      <DirectoryListing
        entries={mockEntries}
        viewMode="list"
        onSelect={onSelect}
        onImport={onImport}
      />
    )

    const importButtons = screen.getAllByTitle('Import mission')
    await user.click(importButtons[0])

    expect(onImport).toHaveBeenCalledWith(mockEntries[1])
    expect(onSelect).not.toHaveBeenCalled() // Stop propagation works
  })

  it('does not render import button for directories', () => {
    const onSelect = vi.fn()
    const onImport = vi.fn()

    render(
      <DirectoryListing
        entries={[mockEntries[0]]} // Only directory
        viewMode="list"
        onSelect={onSelect}
        onImport={onImport}
      />
    )

    expect(screen.queryByTitle('Import mission')).not.toBeInTheDocument()
  })

  it('does not nest the import button inside another button element', () => {
    const onSelect = vi.fn()
    const onImport = vi.fn()

    const { container } = render(
      <DirectoryListing
        entries={mockEntries}
        viewMode="list"
        onSelect={onSelect}
        onImport={onImport}
      />
    )

    // The row is a div with role="button" so the import <button> is not a
    // DOM descendant of another <button> (React DOM nesting violation).
    const rows = container.querySelectorAll('div[role="button"]')
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      const nestedButtons = row.querySelectorAll('button button')
      expect(nestedButtons).toHaveLength(0)
      expect(row.querySelectorAll('button').length).toBeLessThanOrEqual(2)
    }
  })

  it('calls onSelect via keyboard on the list row', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()

    render(
      <DirectoryListing
        entries={mockEntries}
        viewMode="list"
        onSelect={onSelect}
      />
    )

    const row = screen.getByRole('button', { name: 'mission.yaml' })
    row.focus()
    await user.keyboard('{Enter}')

    expect(onSelect).toHaveBeenCalledWith(mockEntries[1])
  })
})
