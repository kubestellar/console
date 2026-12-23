import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { DataResidencyContent as DataResidency } from './DataResidency'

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
// through fetchResidencyJson) end to end. The OIDCDashboard.test.tsx mock
// returns canned data; this one delegates, keeping the fetch-mock below as
// the single source of test data.
vi.mock('../../lib/cache', () => ({
  useCache: vi.fn((opts: {
    key: string
    initialData: unknown
    fetcher: () => Promise<unknown>
  }) => {
    const state = { data: opts.initialData, error: null as string | null, isLoading: true, isRefreshing: false }
    const pending = opts.fetcher().then(
      (data) => { state.data = data; state.isLoading = false },
      (err: unknown) => { state.error = err instanceof Error ? err.message : 'Failed to load data'; state.isLoading = false },
    )
    return {
      data: state.data,
      error: state.error,
      isLoading: state.isLoading,
      isRefreshing: state.isRefreshing,
      isFailed: state.error !== null,
      consecutiveFailures: 0,
      lastRefresh: null,
      refetch: () => pending,
      retryFetch: () => pending,
      clearAndRefetch: () => pending,
      isDemoFallback: false,
    }
  }),
}))

/* ─── Mock data ─── */

const mockSummary = {
  total_rules: 5,
  total_clusters: 6,
  total_violations: 3,
  compliant: 3,
  non_compliant: 3,
  by_severity: { critical: 2, high: 1 },
  by_region: { us: 1, eu: 1, apac: 1 },
}

const mockRules = [
  { id: 'r1', classification: 'eu-personal-data', allowed_regions: ['eu', 'uk'], description: 'EU personal data (GDPR)', enforcement: 'deny' },
  { id: 'r2', classification: 'pci-cardholder', allowed_regions: ['us', 'eu', 'uk'], description: 'PCI DSS cardholder data', enforcement: 'warn' },
]

const mockClusters = [
  { cluster: 'prod-us-east', region: 'us', jurisdiction: 'United States' },
  { cluster: 'prod-eu-west', region: 'eu', jurisdiction: 'European Union' },
  { cluster: 'prod-apac', region: 'apac', jurisdiction: 'APAC' },
]

const mockViolations = [
  {
    id: 'v1', cluster: 'prod-us-east', cluster_region: 'us', namespace: 'customer-data',
    workload_name: 'eu-customer-sync', workload_kind: 'Deployment', classification: 'eu-personal-data',
    allowed_regions: ['eu', 'uk'], severity: 'critical', detected_at: '2026-04-22T10:00:00Z',
    message: 'EU personal data workload running in US region',
  },
  {
    id: 'v2', cluster: 'prod-apac', cluster_region: 'apac', namespace: 'payments',
    workload_name: 'payment-processor', workload_kind: 'StatefulSet', classification: 'pci-cardholder',
    allowed_regions: ['us', 'eu', 'uk'], severity: 'high', detected_at: '2026-04-22T10:05:00Z',
    message: 'PCI cardholder data workload running in APAC region',
  },
]

/* ─── Helpers ─── */

function mockFetchSuccess() {
  vi.spyOn(globalThis, 'fetch').mockImplementation((url: RequestInfo | URL) => {
    const u = typeof url === 'string' ? url : url.toString()
    if (u.includes('/summary')) return Promise.resolve(new Response(JSON.stringify(mockSummary)))
    if (u.includes('/rules')) return Promise.resolve(new Response(JSON.stringify(mockRules)))
    if (u.includes('/clusters')) return Promise.resolve(new Response(JSON.stringify(mockClusters)))
    if (u.includes('/violations')) return Promise.resolve(new Response(JSON.stringify(mockViolations)))
    return Promise.resolve(new Response('{}'))
  })
}

function mockFetchFailure() {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network error'))
}

/* ─── Tests ─── */

describe('DataResidency', () => {
  beforeEach(() => { vi.restoreAllMocks() })

  it('shows loading state before residency endpoints resolve', () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}) as Promise<Response>)
    render(<DataResidency />)

    expect(document.querySelector('.animate-spin')).toBeTruthy()
  })

  it('renders summary cards with correct values', async () => {
    mockFetchSuccess()
    render(<DataResidency />)
    await waitFor(() => {
      expect(screen.getByText('Data Residency Enforcement')).toBeInTheDocument()
      expect(screen.getByText('Rules')).toBeInTheDocument()
      expect(screen.getByText('Clusters')).toBeInTheDocument()
      expect(screen.getByText('Violations (2)')).toBeInTheDocument()
    })
  })

  it('renders cluster region cards', async () => {
    mockFetchSuccess()
    render(<DataResidency />)
    await waitFor(() => {
      expect(screen.getByText('prod-us-east')).toBeInTheDocument()
      expect(screen.getByText('prod-eu-west')).toBeInTheDocument()
      expect(screen.getByText('prod-apac')).toBeInTheDocument()
    })
  })

  it('renders residency rules', async () => {
    mockFetchSuccess()
    render(<DataResidency />)
    await waitFor(() => {
      expect(screen.getByText('eu-personal-data')).toBeInTheDocument()
      expect(screen.getByText('pci-cardholder')).toBeInTheDocument()
    })
  })

  it('renders violations with severity badges', async () => {
    mockFetchSuccess()
    render(<DataResidency />)
    await waitFor(() => {
      expect(screen.getByText('Deployment/eu-customer-sync')).toBeInTheDocument()
      expect(screen.getByText('critical')).toBeInTheDocument()
      expect(screen.getByText('StatefulSet/payment-processor')).toBeInTheDocument()
      expect(screen.getByText('high')).toBeInTheDocument()
    })
  })

  it('shows error state on fetch failure', async () => {
    mockFetchFailure()
    render(<DataResidency />)
    await waitFor(() => {
      expect(screen.getByText('Network error')).toBeInTheDocument()
      expect(screen.getByText('Retry')).toBeInTheDocument()
    })
  })
})

// ---------------------------------------------------------------------------
// Cache-layer regression arms (#26391): the card now routes its four endpoints
// through the shared useCache layer. These pin the wiring: distinct per-endpoint
// cache keys, the 'rbac' refresh category, and fetchers that call the right
// endpoints through authFetch.
// ---------------------------------------------------------------------------
describe('DataResidency useCache wiring (#26391)', () => {
  beforeEach(() => { vi.restoreAllMocks() })

  it('creates one useCache entry per endpoint with distinct keys and the rbac category', async () => {
    mockFetchSuccess()
    render(<DataResidency />)

    const { useCache } = await import('../../lib/cache')
    const calls = vi.mocked(useCache).mock.calls
    const keys = calls.map(([opts]) => opts.key)
    expect(keys).toEqual([
      'compliance-residency-summary',
      'compliance-residency-rules',
      'compliance-residency-clusters',
      'compliance-residency-violations',
    ])
    expect(calls.every(([opts]) => opts.category === 'rbac')).toBe(true)
  })

  it('fetchers hit the residency endpoints through authFetch', async () => {
    mockFetchSuccess()
    render(<DataResidency />)

    const { authFetch } = await import('../../lib/api')
    await waitFor(() => expect(vi.mocked(authFetch)).toHaveBeenCalledTimes(4))
    const urls = vi.mocked(authFetch).mock.calls.map(([url]) => String(url))
    expect(urls).toEqual(expect.arrayContaining([
      '/api/compliance/residency/summary',
      '/api/compliance/residency/rules',
      '/api/compliance/residency/clusters',
      '/api/compliance/residency/violations',
    ]))
  })
})
