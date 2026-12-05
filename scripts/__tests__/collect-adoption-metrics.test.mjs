// @vitest-environment node
/**
 * Unit tests for scripts/collect-adoption-metrics.mjs
 *
 * Issue #25217: the collector must write exactly the 15 automatable
 * adoption-metrics fields and leave every other `_TBD_` untouched, fail
 * hard on a source error instead of writing partial data, and derive its
 * counts (registry presets, install missions, adopter integrations) from
 * the public catalogs the same way the cross-repo validator reads them.
 *
 * These tests cover the pure functions against synthetic documents and
 * catalog payloads; no network access. The collectors that hit public
 * APIs are exercised by the script's own --dry-run run in CI.
 */
import { describe, expect, it } from 'vitest'
import {
  countAdopterIntegrations,
  applySnapshot,
  replaceTableRowValue,
  setLastUpdated,
  medianHours,
  formatHours,
} from '../collect-adoption-metrics.mjs'

// ── medianHours / formatHours ───────────────────────────────────────────────

describe('medianHours', () => {
  it('returns null for an empty list', () => {
    expect(medianHours([])).toBeNull()
  })

  it('returns the middle element for odd counts', () => {
    expect(medianHours([1, 5, 3])).toBe(3)
  })

  it('returns the mean of the middle pair for even counts', () => {
    expect(medianHours([1, 2, 3, 4])).toBe(2.5)
  })
})

describe('formatHours', () => {
  it('renders n/a for null', () => {
    expect(formatHours(null)).toBe('n/a')
  })

  it('renders hours under two days with one decimal', () => {
    expect(formatHours(5.25)).toBe('5.3h')
  })

  it('renders two days or more in days', () => {
    expect(formatHours(72)).toBe('3d')
  })
})

// ── countAdopterIntegrations ────────────────────────────────────────────────

describe('countAdopterIntegrations', () => {
  const adopters = [
    '# Adopters',
    '',
    '## Adopters List',
    '',
    '| Organization | Description | Maturity Level | Further Information |',
    '| --- | --- | --- | --- |',
    '| KubeStellar | Multi-cluster management | — | link |',
    '| Open Cluster Management | mission | Sandbox | link |',
    '| Notary Project | mission | Incubating | link |',
    '| Cadence | mission | N/A | link |',
    '| kcp | mission | Sandbox | link |',
    '',
    '## Adopter Tiers',
    '',
    '| Organization | Tier |',
    '| --- | --- |',
    '| Someone | Production |',
  ].join('\n')

  it('counts CNCF-maturity rows as CNCF integrations', () => {
    const result = countAdopterIntegrations(adopters)
    expect(result.cncfIntegrations).toBe(3)
  })

  it('counts em-dash and N/A maturity rows as non-CNCF', () => {
    const result = countAdopterIntegrations(adopters)
    expect(result.nonCncfIntegrations).toBe(2)
  })

  it('ignores rows outside the Adopters List section', () => {
    // The Adopter Tiers table below must not be counted.
    const result = countAdopterIntegrations(adopters)
    expect(result.cncfIntegrations + result.nonCncfIntegrations).toBe(5)
  })

  it('handles a missing Adopters List section without throwing', () => {
    expect(countAdopterIntegrations('# nothing here')).toEqual({
      cncfIntegrations: 0,
      nonCncfIntegrations: 0,
    })
  })
})

// ── replaceTableRowValue ────────────────────────────────────────────────────

describe('replaceTableRowValue', () => {
  const doc = [
    '| Metric | Period | Value |',
    '|--------|--------|-------|',
    '| Stars | — | _TBD_ |',
    '| Forks | — | 42 |',
  ].join('\n')

  it('replaces a placeholder value cell in the named column', () => {
    // This doc is the three-column shape (`| Metric | Period | Value |`);
    // the value sits in split index 3.
    const { text, changed } = replaceTableRowValue(doc, 'Stars', '156', { valueColumn: 3 })
    expect(changed).toBe(true)
    expect(text).toContain('| Stars | — | 156 |')
  })

  it('replaces the second column of a two-column table by default', () => {
    const twoCol = ['| Metric | Value |', '|--------|-------|', '| Stars | _TBD_ |'].join('\n')
    const { text, changed } = replaceTableRowValue(twoCol, 'Stars', '156')
    expect(changed).toBe(true)
    expect(text).toContain('| Stars | 156 |')
  })

  it('never clobbers a hand-entered value', () => {
    const { text, changed } = replaceTableRowValue(doc, 'Forks', '999')
    expect(changed).toBe(false)
    expect(text).toBe(doc)
  })

  it('leaves the document unchanged when the label is absent', () => {
    const { changed } = replaceTableRowValue(doc, 'Nonexistent', '1')
    expect(changed).toBe(false)
  })
})

// ── setLastUpdated ──────────────────────────────────────────────────────────

describe('setLastUpdated', () => {
  it('sets the Last updated line to the snapshot date with the method', () => {
    const doc = '**Last updated:** _TBD_\n'
    const out = setLastUpdated(doc, '2026-12-05')
    expect(out).toBe(
      '**Last updated:** 2026-12-05 (automatable subset via `scripts/collect-adoption-metrics.mjs`)\n',
    )
  })
})

// ── applySnapshot ───────────────────────────────────────────────────────────

describe('applySnapshot', () => {
  /** A minimal but structurally faithful slice of docs/ADOPTION-METRICS.md:
   *  one row from every automatable group, plus one owner-only row that
   *  must survive untouched. */
  const doc = [
    '# Adoption Metrics',
    '',
    '**Last updated:** _TBD_',
    '',
    '## 4. Community Engagement',
    '',
    '### GitHub Metrics',
    '',
    '| Metric | Value |',
    '|--------|-------|',
    '| Stars | _TBD_ |',
    '| Forks | _TBD_ |',
    '| Watchers | _TBD_ |',
    '| Total contributors | _TBD_ |',
    '| New contributors (last 90 days) | _TBD_ |',
    '',
    '### Issue Velocity',
    '',
    '| Metric | Period | Value |',
    '|--------|--------|-------|',
    '| Issues opened | Last 30 days | _TBD_ |',
    '| Issues closed | Last 30 days | _TBD_ |',
    '| Median time to first response | Last 30 days | _TBD_ |',
    '| Median time to close | Last 30 days | _TBD_ |',
    '',
    '### Pull Request Activity',
    '',
    '| Metric | Period | Value |',
    '|--------|--------|-------|',
    '| PRs opened | Last 30 days | _TBD_ |',
    '| PRs merged | Last 30 days | _TBD_ |',
    '| Median time to merge | Last 30 days | _TBD_ |',
    '| External contributor PRs (%) | Last 30 days | _TBD_ |',
    '',
    '### Community Channels',
    '',
    '| Channel | Members/Subscribers |',
    '|---------|-------------------|',
    '| CNCF Slack `#kubestellar-dev` | _TBD_ |',
    '',
    '## 5. Marketplace Activity',
    '',
    '### Preset & Mission Catalog',
    '',
    '| Metric | Value | GA4 event |',
    '|--------|-------|-----------|',
    '| Total marketplace presets | _TBD_ | - (count from `registry.json`) |',
    '| Total install missions | _TBD_ | - (count from console-kb `fixes/index.json`) |',
    '| CNCF project integrations | _TBD_ | - (count from ADOPTERS.md) |',
    '| Non-CNCF project integrations | _TBD_ | - (count from ADOPTERS.md) |',
  ].join('\n')

  const snapshot = {
    snapshotDate: '2026-12-05',
    github: { stars: 156, forks: 138, watchers: 0, totalContributors: 92, newContributors: 4 },
    issueVelocity: {
      issuesOpened: 185,
      issuesClosed: 196,
      medianTimeToFirstResponse: null,
      medianTimeToClose: 24,
    },
    pullRequestActivity: {
      prsOpened: 269,
      prsMerged: 256,
      medianTimeToMerge: 8,
      externalContributorPct: 12.5,
    },
    dockerHub: { totalPulls: null, note: 'registry-not-found' },
    marketplace: {
      totalMarketplacePresets: 72,
      totalInstallMissions: 276,
      cncfIntegrations: 11,
      nonCncfIntegrations: 2,
    },
  }

  it('writes every automatable field', () => {
    const { text, changes } = applySnapshot(doc, snapshot)
    expect(changes).toEqual([
      'Stars',
      'Forks',
      'Watchers',
      'Total contributors',
      'New contributors (last 90 days)',
      'Issues opened',
      'Issues closed',
      'Median time to close',
      'PRs opened',
      'PRs merged',
      'Median time to merge',
      'External contributor PRs (%)',
      'Total marketplace presets',
      'Total install missions',
      'CNCF project integrations',
      'Non-CNCF project integrations',
    ])
    expect(text).toContain('| Stars | 156 |')
    expect(text).toContain('| Total contributors | 92 |')
    expect(text).toContain('| Issues opened | Last 30 days | 185 |')
    expect(text).toContain('| Median time to close | Last 30 days | 24h |')
    expect(text).toContain('| External contributor PRs (%) | Last 30 days | 12.5% |')
    expect(text).toContain('| Total marketplace presets | 72 |')
    expect(text).toContain('| Total install missions | 276 |')
  })

  it('leaves owner-only fields untouched', () => {
    const { text } = applySnapshot(doc, snapshot)
    expect(text).toContain('| Median time to first response | Last 30 days | _TBD_ |')
    expect(text).toContain('| CNCF Slack `#kubestellar-dev` | _TBD_ |')
  })

  it('sets the snapshot date on the Last updated line', () => {
    const { text } = applySnapshot(doc, snapshot)
    expect(text).toContain('**Last updated:** 2026-12-05 (automatable subset via')
  })

  it('does not write a Docker Hub pull count when the registry is absent', () => {
    // dockerHub.totalPulls is null with note registry-not-found: the row
    // must keep its placeholder rather than recording a fabricated zero.
    const { text, changes } = applySnapshot(doc, snapshot)
    expect(changes).not.toContain('`kubestellar/console` (Docker Hub total pulls)')
    expect(text).not.toContain('| `kubestellar/console` |')
  })

  it('writes the Docker Hub total when the registry returns one', () => {
    const withHub = [
      '| Image | Registry | Total Pulls | Last 30 Days |',
      '|-------|----------|-------------|--------------|',
      '| `kubestellar/console` | Docker Hub | _TBD_ | _TBD_ |',
    ].join('\n')
    const snap = { ...snapshot, dockerHub: { totalPulls: 3414, note: null } }
    const { changes } = applySnapshot(withHub, snap)
    expect(changes).toContain('`kubestellar/console` (Docker Hub total pulls)')
  })

  it('skips fields the snapshot did not collect rather than writing n/a', () => {
    const partial = {
      ...snapshot,
      issueVelocity: { ...snapshot.issueVelocity, medianTimeToClose: null },
      pullRequestActivity: { ...snapshot.pullRequestActivity, medianTimeToMerge: null, externalContributorPct: null },
    }
    const { text, changes } = applySnapshot(doc, partial)
    expect(changes).not.toContain('Median time to close')
    expect(changes).not.toContain('Median time to merge')
    expect(changes).not.toContain('External contributor PRs (%)')
    expect(text).toContain('| Median time to close | Last 30 days | _TBD_ |')
    expect(text).toContain('| Median time to merge | Last 30 days | _TBD_ |')
    expect(text).toContain('| External contributor PRs (%) | Last 30 days | _TBD_ |')
    // ... while the collected fields still land.
    expect(text).toContain('| Stars | 156 |')
  })

  it('is idempotent: applying the same snapshot twice changes nothing the second time', () => {
    const first = applySnapshot(doc, snapshot)
    const second = applySnapshot(first.text, snapshot)
    expect(second.changes).toEqual([])
    expect(second.text).toBe(first.text)
  })
})
