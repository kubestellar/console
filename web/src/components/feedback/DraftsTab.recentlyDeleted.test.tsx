import React from 'react'
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DraftsTab } from './DraftsTab'
import type { FeedbackDraft } from './FeatureRequestTypes'

const deletedDraft: FeedbackDraft = {
  id: 'draft-deleted',
  requestType: 'bug',
  targetRepo: 'console',
  description: 'Deleted draft body',
  savedAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  deletedAt: '2025-01-02T00:00:00.000Z',
}

function renderDraftsTab(overrides: Record<string, unknown> = {}) {
  const props = {
    drafts: [],
    draftCount: 0,
    recentlyDeletedDrafts: [deletedDraft],
    recentlyDeletedCount: 1,
    editingDraftId: null,
    confirmDeleteDraft: null,
    showClearAllDrafts: false,
    onSetActiveTab: vi.fn(),
    onRestoreDraft: vi.fn(),
    onDeleteDraft: vi.fn(),
    onPermanentlyDeleteDraft: vi.fn(),
    onRestoreDeletedDraft: vi.fn(),
    onEmptyRecentlyDeleted: vi.fn(),
    onSetConfirmDeleteDraft: vi.fn(),
    onSetShowClearAllDrafts: vi.fn(),
    onClearAllDrafts: vi.fn(),
    showToast: vi.fn(),
    ...overrides,
  }
  const utils = render(<DraftsTab {...props} />)
  return { ...utils, props }
}

describe('DraftsTab recently deleted section', () => {
  it('does not nest action buttons inside another button element', () => {
    const { container } = renderDraftsTab()

    // The disclosure header is a div with role="button"; the Confirm/Cancel/
    // Empty All buttons must not be DOM descendants of a <button> (React
    // DOM nesting violation).
    expect(container.querySelectorAll('button button')).toHaveLength(0)
    expect(
      container.querySelector('div[role="button"][aria-expanded]')
    ).toBeInTheDocument()
  })

  it('toggles the recently deleted section open via click', async () => {
    const user = userEvent.setup()
    renderDraftsTab()

    const toggle = screen.getByRole('button', { name: /recently deleted/i })
    await user.click(toggle)

    expect(screen.getByText(/Deleted draft body/)).toBeInTheDocument()
  })

  it('toggles the recently deleted section via keyboard', async () => {
    const user = userEvent.setup()
    renderDraftsTab()

    const toggle = screen.getByRole('button', { name: /recently deleted/i })
    toggle.focus()
    await user.keyboard('{Enter}')

    expect(screen.getByText(/Deleted draft body/)).toBeInTheDocument()
  })

  it('exposes the Empty All button once the section is open', async () => {
    const user = userEvent.setup()
    renderDraftsTab()

    await user.click(screen.getByRole('button', { name: /recently deleted/i }))

    expect(screen.getByRole('button', { name: /empty all/i })).toBeInTheDocument()
  })
})
