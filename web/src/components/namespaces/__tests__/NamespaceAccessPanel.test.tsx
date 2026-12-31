import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NamespaceAccessPanel } from '../NamespaceAccessPanel'
import { api, authFetch } from '../../../lib/api'
import type { NamespaceDetails, NamespaceAccessEntry } from '../types'

/**
 * NamespaceAccessPanel Component Tests
 * 
 * Tests rendering of access entries, revocation callback, admin-only
 * behavior, loading states, error handling, and "Grant Access" button.
 */

// ── Mocks ──────────────────────────────────────────────────────────────────

vi.mock('../../../lib/api', () => ({
  api: {
    get: vi.fn(),
  },
  authFetch: vi.fn(),
}))

vi.mock('../../ui/ClusterBadge', () => ({
  ClusterBadge: ({ cluster }: { cluster: string }) => <div data-testid="cluster-badge">{cluster}</div>,
}))

const mockShowToast = vi.fn()
vi.mock('../../ui/Toast', () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}))

vi.mock('../../../lib/modals/ConfirmDialog', () => ({
  ConfirmDialog: ({
    isOpen,
    onClose,
    onConfirm,
    title,
    confirmLabel,
    cancelLabel,
  }: {
    isOpen: boolean
    onClose: () => void
    onConfirm: () => void
    title: string
    confirmLabel?: string
    cancelLabel?: string
  }) =>
    isOpen ? (
      <div data-testid="confirm-dialog">
        <span>{title}</span>
        <button onClick={onConfirm}>{confirmLabel || 'Confirm'}</button>
        <button onClick={onClose}>{cancelLabel || 'Cancel'}</button>
      </div>
    ) : null,
}))

vi.mock('react-i18next', () => {
  // Stable reference: a new arrow function on every useTranslation() call has a
  // different identity, which causes useCallback (depending on `t`) to recreate
  // fetchAccess on every render, re-triggering useEffect and making extra api.get
  // calls. Defining `t` once inside the factory closure gives a single stable
  // reference across all useTranslation() invocations.
  const translations: Record<string, string> = {
    'namespaces.confirmRevokeAccess': 'Revoke access for {{subject}}?',
    'namespaces.revokeAccessFailed': 'Failed to revoke access',
  }
  const t = (
    key: string,
    optsOrDefault?: string | Record<string, unknown>,
    maybeOpts?: Record<string, unknown>
  ): string => {
    const opts = typeof optsOrDefault === 'object' && optsOrDefault !== null ? optsOrDefault : maybeOpts
    const template = translations[key] ?? (typeof optsOrDefault === 'string' ? optsOrDefault : key)
    if (!opts) return template
    return template.replace(/\{\{(\w+)\}\}/g, (_, name) => String(opts[name] ?? `{{${name}}}`))
  }
  return {
    initReactI18next: { type: '3rdParty', init: () => {} },
    useTranslation: () => ({ t }),
  }
})

// ── Test Data ──────────────────────────────────────────────────────────────

const mockNamespace: NamespaceDetails = {
  name: 'test-namespace',
  cluster: 'cluster-1',
  status: 'Active',
  createdAt: '2024-01-01T00:00:00Z',
}

const mockAccessEntries: NamespaceAccessEntry[] = [
  {
    bindingName: 'binding-1',
    roleName: 'admin',
    subjectName: 'alice',
    subjectKind: 'User',
  },
  {
    bindingName: 'binding-2',
    roleName: 'edit',
    subjectName: 'bob',
    subjectKind: 'ServiceAccount',
  },
]

// ── Tests ──────────────────────────────────────────────────────────────────

describe('NamespaceAccessPanel', () => {
  const mockOnGrantAccess = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(window, { partial: true }).confirm = vi.fn(() => true)
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('renders nothing when namespace is null', () => {
    const { container } = render(
      <NamespaceAccessPanel
        namespace={null}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    expect(container).toBeEmptyDOMElement()
  })

  it('renders namespace name and cluster badge', () => {
    vi.mocked(api.get).mockResolvedValue({ data: { bindings: [] } })

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    expect(screen.getByText('test-namespace')).toBeInTheDocument()
    expect(screen.getByTestId('cluster-badge')).toHaveTextContent('cluster-1')
  })

  it('shows admin-required message for non-admin users', () => {
    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={false}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    expect(screen.getByText(/Admin access required to view role bindings/i)).toBeInTheDocument()
  })

  it('fetches and displays access entries for admin users', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { bindings: mockAccessEntries } })

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('alice')).toBeInTheDocument()
    })

    expect(screen.getByText('bob')).toBeInTheDocument()
    expect(screen.getByText('Role: admin')).toBeInTheDocument()
    expect(screen.getByText('Role: edit')).toBeInTheDocument()
  })

  it('shows loading spinner while fetching access', async () => {
    let timeoutId: NodeJS.Timeout | undefined
    vi.mocked(api.get).mockImplementation(
      () => new Promise(resolve => {
        timeoutId = setTimeout(() => resolve({ data: { bindings: [] } }), 100)
      })
    )

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    expect(document.querySelector('.spinner')).toBeTruthy()

    await waitFor(() => {
      expect(document.querySelector('.spinner')).toBeNull()
    })

    if (timeoutId) clearTimeout(timeoutId)
  })

  it('shows "no role bindings" message when entries are empty', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { bindings: [] } })

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByText(/No role bindings found/i)).toBeInTheDocument()
    })
  })

  it('displays subject kind badges', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { bindings: mockAccessEntries } })

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('User')).toBeInTheDocument()
    })

    expect(screen.getByText('ServiceAccount')).toBeInTheDocument()
  })

  it('calls onGrantAccess when "Grant Access" button is clicked', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { bindings: [] } })

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    const grantButton = await screen.findByRole('button', { name: /Grant Access/i })
    await userEvent.click(grantButton)

    expect(mockOnGrantAccess).toHaveBeenCalledTimes(1)
  })

  it('handles revoke access click with confirmation', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { bindings: mockAccessEntries } })
    vi.mocked(authFetch).mockResolvedValue({ ok: true } as Response)

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('alice')).toBeInTheDocument()
    })

    const revokeButtons = screen.getAllByTitle(/Revoke access/i)
    await userEvent.click(revokeButtons[0])

    const confirmBtn = screen.getByRole('button', { name: /^Revoke$/i })
    await userEvent.click(confirmBtn)

    expect(authFetch).toHaveBeenCalledWith(
      expect.stringContaining('/rolebindings'),
      expect.objectContaining({ method: 'DELETE' })
    )
  })

  it('does not revoke if user cancels confirmation', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { bindings: mockAccessEntries } })

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('alice')).toBeInTheDocument()
    })

    const revokeButtons = screen.getAllByTitle(/Revoke access/i)
    await userEvent.click(revokeButtons[0])

    const cancelBtn = screen.getByRole('button', { name: /Cancel/i })
    await userEvent.click(cancelBtn)

    expect(authFetch).not.toHaveBeenCalled()
  })

  it('displays an inline alert banner with retry when fetching access fails with 403', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(api.get).mockRejectedValue(new Error('403 Forbidden'))

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Admin access required to view namespace details/i)
    })
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument()
    expect(screen.queryByText(/No role bindings found/i)).not.toBeInTheDocument()
    expect(mockShowToast).toHaveBeenCalledWith('Admin access required to view namespace details', 'error')
  })

  it('retries fetching namespace access when the Retry button is clicked', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(api.get)
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce({ data: { bindings: mockAccessEntries } })

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Failed to fetch namespace access/i)
    })

    await userEvent.click(screen.getByRole('button', { name: /Retry/i }))

    await waitFor(() => {
      expect(screen.getByText('alice')).toBeInTheDocument()
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('displays a translated inline alert when revoking access fails without leaking raw server error text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(api.get).mockResolvedValue({ data: { bindings: mockAccessEntries } })
    vi.mocked(authFetch).mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'RBAC delete denied' }),
    } as Response)

    render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('alice')).toBeInTheDocument()
    })

    const revokeButtons = screen.getAllByTitle(/Revoke access/i)
    await userEvent.click(revokeButtons[0])
    await userEvent.click(screen.getByRole('button', { name: /^Revoke$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to revoke access')
    })
    expect(screen.getByRole('alert')).not.toHaveTextContent('RBAC delete denied')
    expect(mockShowToast).toHaveBeenCalledWith('Failed to revoke access', 'error')
  })

  it('does not render overlapping alert banners when a fetch error occurs after a revoke error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: { bindings: mockAccessEntries } })
      .mockRejectedValueOnce(new Error('Network unavailable'))
    vi.mocked(authFetch).mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'RBAC delete denied' }),
    } as Response)

    const { rerender } = render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('alice')).toBeInTheDocument()
    })

    const revokeButtons = screen.getAllByTitle(/Revoke access/i)
    await userEvent.click(revokeButtons[0])
    await userEvent.click(screen.getByRole('button', { name: /^Revoke$/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to revoke access')
    })

    rerender(
      <NamespaceAccessPanel
        namespace={{ ...mockNamespace }}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      const alerts = screen.getAllByRole('alert')
      expect(alerts).toHaveLength(1)
      expect(alerts[0]).toHaveTextContent(/Failed to fetch namespace access/i)
    })
    expect(screen.queryByText('Failed to revoke access')).not.toBeInTheDocument()
  })

  it('refetches access entries after namespace changes', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { bindings: mockAccessEntries } })

    const { rerender } = render(
      <NamespaceAccessPanel
        namespace={mockNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByText('alice')).toBeInTheDocument()
    })

    // Verify first call with original namespace. api.get also receives an
    // AbortSignal options object, so assert against the URL argument directly.
    expect(vi.mocked(api.get).mock.calls[0]?.[0]).toContain('test-namespace')

    const newNamespace: NamespaceDetails = {
      ...mockNamespace,
      name: 'another-namespace',
    }

    rerender(
      <NamespaceAccessPanel
        namespace={newNamespace}
        isAdmin={true}
        onGrantAccess={mockOnGrantAccess}
      />
    )

    // Wait for the component to refetch for the new namespace. We check the
    // URL argument directly rather than an exact call count because:
    // 1. Vitest retries (CI retry:2) accumulate mock call counts across attempts
    //    since vi.clearAllMocks() only runs in beforeEach (between test cases).
    // 2. Extra renders caused by async state updates can result in >2 calls.
    // Asserting the URL was fetched is sufficient and retry-safe.
    await waitFor(() => {
      const urls = vi.mocked(api.get).mock.calls.map(call => String(call[0]))
      expect(urls.some(url => url.includes('another-namespace'))).toBe(true)
    })
  })
})
