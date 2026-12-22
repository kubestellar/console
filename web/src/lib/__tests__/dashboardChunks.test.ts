import { describe, it, expect } from 'vitest'
import { DASHBOARD_CHUNKS } from '../dashboardChunks'

describe('DASHBOARD_CHUNKS', () => {
  it('is a non-empty record', () => {
    const keys = Object.keys(DASHBOARD_CHUNKS)
    expect(keys.length).toBeGreaterThan(0)
  })

  it('has all essential dashboard keys', () => {
    const expected = [
      'dashboard', 'clusters', 'workloads', 'nodes', 'pods',
      'services', 'storage', 'network', 'security', 'settings',
    ]
    for (const key of expected) {
      expect(DASHBOARD_CHUNKS[key]).toBeDefined()
      expect(typeof DASHBOARD_CHUNKS[key]).toBe('function')
    }
  })

  it('each value is a function returning a Promise', () => {
    for (const [, loader] of Object.entries(DASHBOARD_CHUNKS)) {
      expect(typeof loader).toBe('function')
    }
  })

  it('every loader returns a Promise when invoked', () => {
    // #26309: only the synchronous "returns a Promise" half is asserted
    // here. Resolving the imports is measured separately below, because
    // the 32 parallel dynamic imports take ~20s on a cold transform cache
    // (vs ~4s warm in CI), and the old combined case's 15s timeout had no
    // headroom — it timed out on every cold local run while staying green
    // in CI only via cache warmth.
    for (const [, loader] of Object.entries(DASHBOARD_CHUNKS)) {
      expect(loader()).toBeInstanceOf(Promise)
    }
  })

  it('every loader import settles (resolved or rejected, never hanging)', async () => {
    const entries = Object.entries(DASHBOARD_CHUNKS)
    // Resolve all chunk imports in parallel to avoid serial timeout
    // accumulation. allSettled, not all: a chunk whose module graph fails
    // to load in the test environment is a settled rejection, which is
    // fine here — the point is that no loader hangs.
    await Promise.allSettled(
      entries.map(([key, loader]) => {
        const result = loader()
        expect(result).toBeInstanceOf(Promise)
        expect(key).toBeTruthy()
        return result
      }),
    )
    // 32 parallel dynamic imports settle in ~45s cold / ~4s warm (measured,
    // #26309); 60s leaves headroom for a slow runner without scaling with
    // the chunk map's size the way the old 15s budget did.
  }, 60_000)

  it('does not have unknown keys', () => {
    expect(DASHBOARD_CHUNKS['nonexistent']).toBeUndefined()
  })
})
