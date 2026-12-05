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
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/collect-adoption-metrics.test.mjs
 * The root scripts/ tree is outside web/vite.config.ts's vitest include,
 * so vitest cannot collect it (see pre-merge-gate.yml "Repo scripts unit
 * tests"); node --test needs no web/ install, matching how auto-qa.yml
 * runs the other repo-script suites.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  countAdopterIntegrations,
  applySnapshot,
  replaceTableRowValue,
  setLastUpdated,
  medianHours,
  formatHours,
} from '../collect-adoption-metrics.mjs'

// ── medianHours / formatHours ───────────────────────────────────────────────

test('medianHours returns null for an empty list', () => {
  assert.equal(medianHours([]), null)
})

test('medianHours returns the middle element for odd counts', () => {
  assert.equal(medianHours([1, 5, 3]), 3)
})

test('medianHours returns the mean of the middle pair for even counts', () => {
  assert.equal(medianHours([1, 2, 3, 4]), 2.5)
})

test('formatHours renders n/a for null', () => {
  assert.equal(formatHours(null), 'n/a')
})

test('formatHours renders hours under two days with one decimal', () => {
  assert.equal(formatHours(5.25), '5.3h')
})

test('formatHours renders two days or more in days', () => {
  assert.equal(formatHours(72), '3d')
})

// ── countAdopterIntegrations ────────────────────────────────────────────────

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

test('countAdopterIntegrations counts CNCF-maturity rows as CNCF integrations', () => {
  const result = countAdopterIntegrations(adopters)
  assert.equal(result.cncfIntegrations, 3)
})

test('countAdopterIntegrations counts em-dash and N/A maturity rows as non-CNCF', () => {
  const result = countAdopterIntegrations(adopters)
  assert.equal(result.nonCncfIntegrations, 2)
})

test('countAdopterIntegrations ignores rows outside the Adopters List section', () => {
  // The Adopter Tiers table below must not be counted.
  const result = countAdopterIntegrations(adopters)
  assert.equal(result.cncfIntegrations + result.nonCncfIntegrations, 5)
})

test('countAdopterIntegrations handles a missing Adopters List section without throwing', () => {
  assert.deepEqual(countAdopterIntegrations('# nothing here'), {
    cncfIntegrations: 0,
    nonCncfIntegrations: 0,
  })
})

// ── replaceTableRowValue ────────────────────────────────────────────────────

const twoColumnDoc = [
  '| Metric | Value |',
  '|--------|-------|',
  '| Stars | _TBD_ |',
].join('\n')

test('replaceTableRowValue replaces a placeholder value cell in the named column', () => {
  const doc = [
    '| Metric | Period | Value |',
    '|--------|--------|-------|',
    '| Stars | — | _TBD_ |',
    '| Forks | — | 42 |',
  ].join('\n')
  // This doc is the three-column shape (`| Metric | Period | Value |`);
  // the value sits in split index 3.
  const { text, changed } = replaceTableRowValue(doc, 'Stars', '156', { valueColumn: 3 })
  assert.equal(changed, true)
  assert.ok(text.includes('| Stars | — | 156 |'))
})

test('replaceTableRowValue replaces the second column of a two-column table by default', () => {
  const { text, changed } = replaceTableRowValue(twoColumnDoc, 'Stars', '156')
  assert.equal(changed, true)
  assert.ok(text.includes('| Stars | 156 |'))
})

test('replaceTableRowValue never clobbers a hand-entered value', () => {
  const doc = [
    '| Metric | Period | Value |',
    '|--------|--------|-------|',
    '| Stars | — | _TBD_ |',
    '| Forks | — | 42 |',
  ].join('\n')
  const { text, changed } = replaceTableRowValue(doc, 'Forks', '999')
  assert.equal(changed, false)
  assert.equal(text, doc)
})

test('replaceTableRowValue leaves the document unchanged when the label is absent', () => {
  const { changed } = replaceTableRowValue(twoColumnDoc, 'Nonexistent', '1')
  assert.equal(changed, false)
})

// ── setLastUpdated ──────────────────────────────────────────────────────────

test('setLastUpdated sets the Last updated line to the snapshot date with the method', () => {
  const doc = '**Last updated:** _TBD_\n'
  const out = setLastUpdated(doc, '2026-12-05')
  assert.equal(
    out,
    '**Last updated:** 2026-12-05 (automatable subset via `scripts/collect-adoption-metrics.mjs`)\n',
  )
})

// ── applySnapshot ───────────────────────────────────────────────────────────

/** A minimal but structurally faithful slice of docs/ADOPTION-METRICS.md:
 *  one row from every automatable group, plus one owner-only row that
 *  must survive untouched. */
const metricsDoc = [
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

test('applySnapshot writes every automatable field', () => {
  const { text, changes } = applySnapshot(metricsDoc, snapshot)
  assert.deepEqual(changes, [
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
  assert.ok(text.includes('| Stars | 156 |'))
  assert.ok(text.includes('| Total contributors | 92 |'))
  assert.ok(text.includes('| Issues opened | Last 30 days | 185 |'))
  assert.ok(text.includes('| Median time to close | Last 30 days | 24h |'))
  assert.ok(text.includes('| External contributor PRs (%) | Last 30 days | 12.5% |'))
  assert.ok(text.includes('| Total marketplace presets | 72 |'))
  assert.ok(text.includes('| Total install missions | 276 |'))
})

test('applySnapshot leaves owner-only fields untouched', () => {
  const { text } = applySnapshot(metricsDoc, snapshot)
  assert.ok(text.includes('| Median time to first response | Last 30 days | _TBD_ |'))
  assert.ok(text.includes('| CNCF Slack `#kubestellar-dev` | _TBD_ |'))
})

test('applySnapshot sets the snapshot date on the Last updated line', () => {
  const { text } = applySnapshot(metricsDoc, snapshot)
  assert.ok(text.includes('**Last updated:** 2026-12-05 (automatable subset via'))
})

test('applySnapshot does not write a Docker Hub pull count when the registry is absent', () => {
  // dockerHub.totalPulls is null with note registry-not-found: the row
  // must keep its placeholder rather than recording a fabricated zero.
  const { text, changes } = applySnapshot(metricsDoc, snapshot)
  assert.ok(!changes.includes('`kubestellar/console` (Docker Hub total pulls)'))
  assert.ok(!text.includes('| `kubestellar/console` |'))
})

test('applySnapshot writes the Docker Hub total when the registry returns one', () => {
  const withHub = [
    '| Image | Registry | Total Pulls | Last 30 Days |',
    '|-------|----------|-------------|--------------|',
    '| `kubestellar/console` | Docker Hub | _TBD_ | _TBD_ |',
  ].join('\n')
  const snap = { ...snapshot, dockerHub: { totalPulls: 3414, note: null } }
  const { changes } = applySnapshot(withHub, snap)
  assert.ok(changes.includes('`kubestellar/console` (Docker Hub total pulls)'))
})

test('applySnapshot skips fields the snapshot did not collect rather than writing n/a', () => {
  const partial = {
    ...snapshot,
    issueVelocity: { ...snapshot.issueVelocity, medianTimeToClose: null },
    pullRequestActivity: { ...snapshot.pullRequestActivity, medianTimeToMerge: null, externalContributorPct: null },
  }
  const { text, changes } = applySnapshot(metricsDoc, partial)
  assert.ok(!changes.includes('Median time to close'))
  assert.ok(!changes.includes('Median time to merge'))
  assert.ok(!changes.includes('External contributor PRs (%)'))
  assert.ok(text.includes('| Median time to close | Last 30 days | _TBD_ |'))
  assert.ok(text.includes('| Median time to merge | Last 30 days | _TBD_ |'))
  assert.ok(text.includes('| External contributor PRs (%) | Last 30 days | _TBD_ |'))
  // ... while the collected fields still land.
  assert.ok(text.includes('| Stars | 156 |'))
})

test('applySnapshot is idempotent: applying the same snapshot twice changes nothing the second time', () => {
  const first = applySnapshot(metricsDoc, snapshot)
  const second = applySnapshot(first.text, snapshot)
  assert.deepEqual(second.changes, [])
  assert.equal(second.text, first.text)
})
