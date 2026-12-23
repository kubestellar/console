import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { SegregationOfDutiesContent as SegregationOfDuties } from './SegregationOfDuties'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', changeLanguage: vi.fn() } }),
}))

vi.mock('../../lib/api', () => ({
  authFetch: vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(url, init)),
  safeJson: async <T,>(response: Response): Promise<T> => (await response.json()) as T,
}))

// A stateful useCache stand-in that runs the component's real fetcher, so
// the tests exercise the converted data path (per-endpoint useCache calls
// through fetchSoDJson) end to end — the fetch-mock below stays the single
// source of test data.
//
// The stand-in must be a real hook: it holds its state in React useState and
// settles it from the fetcher promise, so the component re-renders when the
// data lands (the snapshot-object variant could never trigger a re-render,
// leaving the card on the loading spinner forever). Same shape as the
// useMarketplace tests' '@/lib/cache' mock.
vi.mock('../../lib/cache', async () => {
  const React = await import('react')
  return {
    useCache: vi.fn(<T,>(opts: {
      key: string
      initialData: T
      fetcher: () => Promise<T>
    }) => {
      const [state, setState] = React.useState<{
        data: T
        isLoading: boolean
        error: string | null
      }>({ data: opts.initialData, isLoading: true, error: null })

      const run = React.useCallback(async () => {
        try {
          const data = await opts.fetcher()
          setState({ data, isLoading: false, error: null })
        } catch (err: unknown) {
          setState({
            data: opts.initialData,
            isLoading: false,
            error: err instanceof Error ? err.message : 'Failed to load data',
          })
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [])

      React.useEffect(() => { void run() }, [run])

      return {
        data: state.data,
        isLoading: state.isLoading,
        isRefreshing: false,
        error: state.error,
        isFailed: state.error !== null,
        consecutiveFailures: 0,
        lastRefresh: null,
        refetch: run,
        retryFetch: run,
        clearAndRefetch: run,
        isDemoFallback: false,
      }
    }),
  }
})

const mockSummary = {
  total_rules: 5, total_principals: 10, total_violations: 5,
  by_severity: { critical: 2, high: 2, medium: 1 },
  by_conflict_type: { 'deployer-approver': 1 },
  compliance_score: 60, clean_principals: 6, conflicted_principals: 4,
}
const mockRules = [
  { id: 'sod-deployer-approver', name: 'Deployer ≠ Approver', description: 'Deploy and approve must differ', role_a: 'deployer', role_b: 'approver', conflict_type: 'deployer-approver', severity: 'critical', regulation: 'SOX ITGC' },
]
const mockPrincipals = [
  { name: 'bob@acme.com', type: 'user', roles: ['deployer', 'approver'], clusters: ['prod-us-east'] },
  { name: 'eve@acme.com', type: 'user', roles: ['auditor', 'viewer'], clusters: ['prod-us-east'] },
]
const mockViolations = [
  { id: 'sod-001', rule_id: 'sod-deployer-approver', principal: 'bob@acme.com', principal_type: 'user', role_a: 'deployer', role_b: 'approver', clusters: ['prod-us-east'], severity: 'critical', description: 'bob has deployer + approver' },
]

function mockFetchSuccess() {
  vi.spyOn(globalThis, 'fetch').mockImplementation((url: RequestInfo | URL) => {
    const u = typeof url === 'string' ? url : url.toString()
    if (u.includes('/summary')) return Promise.resolve(new Response(JSON.stringify(mockSummary)))
    if (u.includes('/rules')) return Promise.resolve(new Response(JSON.stringify(mockRules)))
    if (u.includes('/principals')) return Promise.resolve(new Response(JSON.stringify(mockPrincipals)))
    if (u.includes('/violations')) return Promise.resolve(new Response(JSON.stringify(mockViolations)))
    return Promise.resolve(new Response('{}'))
  })
}

describe('SegregationOfDuties', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows loading state before SoD endpoints resolve', () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}) as Promise<Response>)
    render(<SegregationOfDuties />)

    expect(document.querySelector('.animate-spin')).toBeTruthy()
  })

  it('renders header and compliance score', async () => {
    mockFetchSuccess()
    render(<SegregationOfDuties />)
    await waitFor(() => {
      expect(screen.getByText('Segregation of Duties')).toBeInTheDocument()
      expect(screen.getByText('Compliance Score')).toBeInTheDocument()
      expect(screen.getByText('60%')).toBeInTheDocument()
    })
  })

  it('renders violations', async () => {
    mockFetchSuccess()
    render(<SegregationOfDuties />)
    await waitFor(() => {
      expect(screen.getByText(/bob@acme\.com/)).toBeInTheDocument()
      expect(screen.getByText('bob has deployer + approver')).toBeInTheDocument()
    })
  })

  it('shows error on failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network error'))
    render(<SegregationOfDuties />)
    await waitFor(() => {
      expect(screen.getByText('Network error')).toBeInTheDocument()
    })
  })
})

// ---------------------------------------------------------------------------
// Cache-layer regression arms (#26391): the card now routes its four endpoints
// through the shared useCache layer. These pin the wiring: distinct
// per-endpoint cache keys, the 'rbac' refresh category, and fetchers that
// call the right endpoints through authFetch.
// ---------------------------------------------------------------------------
describe('SegregationOfDuties useCache wiring (#26391)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('creates one useCache entry per endpoint with distinct keys and the rbac category', async () => {
    mockFetchSuccess()
    // Import BEFORE render and read the call log synchronously right after
    // it: awaiting between render and the assertion would let the stand-in's
    // fetch settlement re-render the card (re-invoking useCache with the same
    // keys) before the initial wiring is captured.
    const { useCache } = await import('../../lib/cache')
    const calls = vi.mocked(useCache).mock.calls

    render(<SegregationOfDuties />)

    const keys = calls.map(([opts]) => opts.key)
    expect(keys).toEqual([
      'compliance-sod-summary',
      'compliance-sod-rules',
      'compliance-sod-principals',
      'compliance-sod-violations',
    ])
    expect(calls.every(([opts]) => opts.category === 'rbac')).toBe(true)
  })

  it('fetchers hit the SoD endpoints through authFetch', async () => {
    mockFetchSuccess()
    render(<SegregationOfDuties />)

    const { authFetch } = await import('../../lib/api')
    await waitFor(() => expect(vi.mocked(authFetch)).toHaveBeenCalledTimes(4))
    const urls = vi.mocked(authFetch).mock.calls.map(([url]) => String(url))
    expect(urls).toEqual(expect.arrayContaining([
      '/api/compliance/sod/summary',
      '/api/compliance/sod/rules',
      '/api/compliance/sod/principals',
      '/api/compliance/sod/violations',
    ]))
  })
})
