// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../helpers', async () => {
  const actual = await vi.importActual<typeof import('../helpers')>('../helpers')
  return {
    ...actual,
    GITHUB_API: 'https://api.github.com',
    API_TIMEOUT_MS: 15000,
    // Pin the project-start clock so daysSinceProjectStart is deterministic
    // and the runs URL's since parameter is stable across test runs.
    daysSinceProjectStart: () => 1,
  }
})

import { findWorkflowByName, fetchWorkflowRuns } from '../fetchers'

// ---------------------------------------------------------------------------
// Fixtures — the #25343 shape: a >100-workflow repo where both tracked
// workflow names sit beyond page 1 of the actions/workflows listing.
// ---------------------------------------------------------------------------

/** A list page of `count` filler workflows; page 2 carries the CI names. */
function makeWorkflowsPage(count: number, extra: Array<{ id: number; name: string }> = []) {
  const filler = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Filler Workflow ${i + 1}`,
  }))
  return { workflows: [...filler, ...extra] }
}

const PER_PAGE = 100

const COVERAGE_WORKFLOW = { id: 900, name: 'Coverage Suite' }
const NIGHTLY_WORKFLOW = { id: 901, name: 'Nightly Compliance & Perf' }

describe('findWorkflowByName', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('finds a name on page 2 of a >100-workflow list (the #25343 regression)', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify(makeWorkflowsPage(PER_PAGE)), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify(makeWorkflowsPage(50, [COVERAGE_WORKFLOW, NIGHTLY_WORKFLOW])),
          { status: 200 },
        ),
      )

    const workflow = await findWorkflowByName('Coverage Suite', 'token123')
    expect(workflow).toEqual(COVERAGE_WORKFLOW)

    // The list requests must be explicit per_page/page, not the default
    // unpaged first-30 call that never matched in production.
    const first = vi.mocked(fetch).mock.calls[0]
    expect(String(first[0])).toContain('per_page=100')
    expect(String(first[0])).toContain('page=1')
    const second = vi.mocked(fetch).mock.calls[1]
    expect(String(second[0])).toContain('page=2')
  })

  it('matches case-insensitively', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response(JSON.stringify(makeWorkflowsPage(30, [COVERAGE_WORKFLOW])), { status: 200 }),
      )

    const workflow = await findWorkflowByName('coverage suite', 'token123')
    expect(workflow).toEqual(COVERAGE_WORKFLOW)
  })

  it('stops at the first short page instead of paging forever', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify(makeWorkflowsPage(PER_PAGE)), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(makeWorkflowsPage(37)), { status: 200 }))

    const workflow = await findWorkflowByName('Coverage Suite', 'token123')
    expect(workflow).toBeNull()
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2)
  })

  it('returns null when the name is on no page, not an empty array', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify(makeWorkflowsPage(30)), { status: 200 }))

    const workflow = await findWorkflowByName('No Such Workflow', 'token123')
    expect(workflow).toBeNull()
  })
})

describe('fetchWorkflowRuns', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns [] when the workflow name is on no page of the list', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify(makeWorkflowsPage(30)), { status: 200 }))

    const runs = await fetchWorkflowRuns('No Such Workflow', 'token123')
    expect(runs).toEqual([])
  })

  it('fetches runs by the resolved workflow id across pages', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response(JSON.stringify(makeWorkflowsPage(30, [NIGHTLY_WORKFLOW])), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            workflow_runs: [
              { created_at: '2026-06-15T10:00:00Z', conclusion: 'success', status: 'completed' },
            ],
          }),
          { status: 200 },
        ),
      )

    const runs = await fetchWorkflowRuns('Nightly Compliance & Perf', 'token123')
    expect(runs).toHaveLength(1)
    expect(runs[0].conclusion).toBe('success')

    const runsCall = vi.mocked(fetch).mock.calls[1]
    expect(String(runsCall[0])).toContain(`/actions/workflows/${NIGHTLY_WORKFLOW.id}/runs`)
  })
})
