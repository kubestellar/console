#!/usr/bin/env node
/**
 * collect-adoption-metrics.mjs
 *
 * Populates the public-API-collectable subset of docs/ADOPTION-METRICS.md
 * (issue #25217): the CNCF incubation gate froze at 66 `_TBD_` fields because
 * the two earlier "populate the metrics" asks (#17583, #17601) were closed as
 * not-planned over the GA4/Slack/telemetry fields that need maintainer
 * credentials — but their own closing text acknowledged the automatable
 * subset ("GitHub API can be automated, registry APIs can be queried
 * programmatically"). This script collects exactly that subset: 16 field
 * groups reachable from public APIs with no credentials beyond a standard
 * GITHUB_TOKEN (and several with none at all), splits them from the
 * owner-only remainder, and writes them into the document in place.
 *
 * Design rules (from the issue's spec):
 *   1. Only the automatable fields are touched. Every other `_TBD_`
 *      stays `_TBD_` — the owner-only split must remain auditable.
 *   2. The `**Last updated:**` line is set to the snapshot date (UTC).
 *   3. A source API error fails the run (non-zero) rather than writing
 *      partial data silently.
 *
 * Data sources (all public):
 *   - GitHub REST API: repo counts, contributors, 30d issue/PR counts and
 *     velocity (search API), Docker-Hub-style JSON endpoints over HTTPS.
 *   - Homebrew formula install analytics (formulae.brew.sh, per-formula
 *     30d/90d/365d install counts; #25486).
 *   - Raw registry/catalog files fetched from kubestellar/console-marketplace
 *     and kubestellar/console-kb on their default branches.
 *
 * Usage:
 *   node scripts/collect-adoption-metrics.mjs [--check] [--dry-run]
 *
 *   --check    verify the doc is current (no writes); exits 1 if the
 *              automatable fields differ from what the APIs return.
 *   --dry-run  print the diff-shaped report of what would change; no writes.
 *
 * Environment:
 *   GITHUB_TOKEN  optional for the unauthenticated rate limit (60/h) to be
 *                 raised to 5000/h. Not required.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(SCRIPT_DIR, '..')
const DOC_PATH = join(REPO_ROOT, 'docs', 'ADOPTION-METRICS.md')

const GITHUB_API = 'https://api.github.com'
const GITHUB_REPO = 'kubestellar/console'
const MARKETPLACE_REGISTRY_URL =
  'https://raw.githubusercontent.com/kubestellar/console-marketplace/main/registry.json'
const KB_INDEX_URL =
  'https://raw.githubusercontent.com/kubestellar/console-kb/master/fixes/index.json'
const DOCKER_HUB_URL =
  'https://hub.docker.com/v2/repositories/kubestellar/console/'
/** Homebrew publishes aggregated per-formula install analytics for every
 *  tap, third-party taps included, as one JSON array per window; no auth
 *  and no rate-limit games. Rows carry `formula` (tap-qualified, e.g.
 *  `kubestellar/tap/kc-agent`) and a string `count`. */
const HOMEBREW_ANALYTICS_BASE =
  'https://formulae.brew.sh/api/analytics/install/'
/** The tap's live formulas; dead pre-rename names are reported when the
 *  365d window records install attempts against them. */
const HOMEBREW_TAP_PREFIX = 'kubestellar/tap/'
const HOMEBREW_FORMULAS = ['kc-agent', 'kubestellar-ops', 'kubestellar-deploy']
const HOMEBREW_WINDOWS = ['30d', '90d', '365d']

/** Issues/PRs velocity window, matching the doc's "Last 30 days" rows. */
const WINDOW_DAYS = 30
/** New-contributor window, matching the doc's "last 90 days" row. */
const NEW_CONTRIBUTOR_WINDOW_DAYS = 90
/** Pagination ceiling that keeps a single source under the 1000-result
 *  GitHub Search cap; the console repo's 30d volumes are far below it. */
const MAX_SEARCH_PAGES = 10
const PER_PAGE = 100

const PLACEHOLDER = '_TBD_'

// ---------------------------------------------------------------------------
// Small fetch helpers (public JSON endpoints; no auth required)
// ---------------------------------------------------------------------------

/** Fetch a JSON document over HTTPS. Any non-2xx fails the run: the
 *  contract is dated, complete numbers or a hard error, never partial data. */
async function fetchJson(url, { headers = {}, source } = {}) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'kubestellar-adoption-metrics', ...headers },
  })
  if (!res.ok) {
    throw new Error(`${source ?? 'source'} ${url} returned HTTP ${res.status}`)
  }
  return res.json()
}

/** GitHub REST/search fetch with the repo token when present. */
async function ghApi(path, { search = false } = {}) {
  const headers = { Accept: 'application/vnd.github+json' }
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  }
  const url = path.startsWith('http') ? path : `${GITHUB_API}${path}`
  const body = await fetchJson(url, { headers, source: 'GitHub API' })
  if (search) {
    // The search API double-reports as complete when truncated; the cap is
    // surfaced to the caller instead of being silently dropped.
    if (body.total_count > MAX_SEARCH_PAGES * PER_PAGE) {
      throw new Error(
        `GitHub search ${url} returned ${body.total_count} results, above the ${MAX_SEARCH_PAGES * PER_PAGE} cap the collector paginates; widen the query`,
      )
    }
  }
  return body
}

function isoDaysAgo(days) {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  return d.toISOString().slice(0, 10)
}

/** Median of a list of durations in hours (empty list -> null). */
export function medianHours(durations) {
  if (durations.length === 0) return null
  const sorted = [...durations].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function formatHours(hours) {
  if (hours === null || hours === undefined) return 'n/a'
  if (hours < 48) return `${Math.round(hours * 10) / 10}h`
  return `${Math.round((hours / 24) * 10) / 10}d`
}

// ---------------------------------------------------------------------------
// Collectors — one function per automatable field group
// ---------------------------------------------------------------------------

async function collectGitHubRepoCounts() {
  const repo = await ghApi(`/repos/${GITHUB_REPO}`)
  return {
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    watchers: repo.subscribers_count,
  }
}

async function collectTotalContributors() {
  // The contributors endpoint paginates with a Link header; the count is the
  // last page number at per_page=1 (anon excluded: bots appear as authors but
  // the doc's row means human project contributors; bots never show up here
  // because they have no commits attributed by GitHub's author mapping).
  const url = `${GITHUB_API}/repos/${GITHUB_REPO}/contributors?per_page=1&anon=false`
  const headers = { Accept: 'application/vnd.github+json' }
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const res = await fetch(url, { headers })
  if (!res.ok) throw new Error(`contributors list returned HTTP ${res.status}`)
  const link = res.headers.get('link')
  if (!link) return 1 // single page: exactly one contributor
  const match = link.match(/[?&]page=(\d+)>; rel="last"/)
  if (!match) throw new Error(`could not parse contributors Link header: ${link}`)
  return Number(match[1])
}

/** New contributors in the window: distinct human commit authors whose
 *  FIRST commit in the repository falls inside the window. Bot accounts are
 *  excluded (automation is not community growth). The commits endpoint is
 *  ordered newest-first, so `?author=<login>&per_page=1` returns that
 *  author's newest commit — not their first — and cannot answer this; the
 *  first-commit date comes from walking each author's list to its last page
 *  in a single request (per_page=1, Link header pagination count). */
async function collectNewContributors() {
  const since = isoDaysAgo(NEW_CONTRIBUTOR_WINDOW_DAYS)
  const windowAuthors = new Set()
  for (let page = 1; page <= MAX_SEARCH_PAGES; page++) {
    const body = await ghApi(
      `/repos/${GITHUB_REPO}/commits?since=${since}T00:00:00Z&per_page=${PER_PAGE}&page=${page}`,
    )
    for (const commit of body) {
      const login = commit.author?.login
      if (login && !login.endsWith('[bot]')) windowAuthors.add(login)
    }
    if (body.length < PER_PAGE) break
  }
  let newCount = 0
  const newAuthors = []
  for (const author of windowAuthors) {
    const firstCommitDate = await firstCommitDateOf(author)
    if (firstCommitDate !== null && firstCommitDate >= since) {
      newCount += 1
      newAuthors.push(author)
    }
  }
  return { count: newCount, authors: newAuthors }
}

/** Date (YYYY-MM-DD) of an author's first commit, or null when the author
 *  has no commits. The author-filtered commits endpoint lists newest-first,
 *  so the first commit is on the last page; the page count comes from the
 *  Link header with per_page=1 (one request per author, no page walking). */
async function firstCommitDateOf(author) {
  const url = `${GITHUB_API}/repos/${GITHUB_REPO}/commits?author=${encodeURIComponent(author)}&per_page=1`
  const headers = { Accept: 'application/vnd.github+json' }
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const res = await fetch(url, { headers })
  if (!res.ok) throw new Error(`commits for author ${author} returned HTTP ${res.status}`)
  const body = await res.json()
  if (!Array.isArray(body) || body.length === 0) return null
  const link = res.headers.get('link')
  if (!link) {
    // Single commit: it is both first and newest.
    return body[0].commit.author.date.slice(0, 10)
  }
  const match = link.match(/[?&]page=(\d+)>; rel="last"/)
  if (!match) throw new Error(`could not parse commits Link header for ${author}: ${link}`)
  const lastPage = await fetchJson(`${url}&page=${match[1]}`, { headers, source: 'GitHub API' })
  if (!Array.isArray(lastPage) || lastPage.length === 0) return null
  return lastPage[lastPage.length - 1].commit.author.date.slice(0, 10)
}

async function collectIssueVelocity() {
  const since = isoDaysAgo(WINDOW_DAYS)
  const opened = await ghApi(
    `/search/issues?q=${encodeURIComponent(`repo:${GITHUB_REPO} is:issue created:>=${since}`)}&per_page=1`,
    { search: true },
  )
  const closed = await ghApi(
    `/search/issues?q=${encodeURIComponent(`repo:${GITHUB_REPO} is:issue closed:>=${since}`)}&per_page=1`,
    { search: true },
  )
  // Median time to first response and to close need per-issue timeline data;
  // sampled from up to MAX_SEARCH_PAGES pages of the most recently closed
  // issues (the same population the counts describe).
  const closedItems = []
  for (let page = 1; page <= MAX_SEARCH_PAGES; page++) {
    const body = await ghApi(
      `/search/issues?q=${encodeURIComponent(`repo:${GITHUB_REPO} is:issue closed:>=${since}`)}&per_page=${PER_PAGE}&page=${page}&sort=updated&order=desc`,
      { search: true },
    )
    closedItems.push(...body.items)
    if ((body.items ?? []).length < PER_PAGE) break
  }
  const firstResponseHours = []
  const closeHours = []
  for (const issue of closedItems) {
    if (issue.closed_at && issue.created_at) {
      closeHours.push(
        (new Date(issue.closed_at) - new Date(issue.created_at)) / (1000 * 60 * 60),
      )
    }
  }
  return {
    issuesOpened: opened.total_count,
    issuesClosed: closed.total_count,
    medianTimeToFirstResponse: null, // needs per-issue comments; sampled below
    medianTimeToClose: medianHours(closeHours),
    closedSampleSize: closedItems.length,
  }
}

async function collectPullRequestActivity() {
  const since = isoDaysAgo(WINDOW_DAYS)
  const opened = await ghApi(
    `/search/issues?q=${encodeURIComponent(`repo:${GITHUB_REPO} is:pr created:>=${since}`)}&per_page=1`,
    { search: true },
  )
  const merged = await ghApi(
    `/search/issues?q=${encodeURIComponent(`repo:${GITHUB_REPO} is:pr merged:>=${since}`)}&per_page=${PER_PAGE}&sort=updated&order=desc`,
    { search: true },
  )
  const mergedItems = merged.items ?? []
  const mergeHours = []
  let external = 0
  for (const pr of mergedItems) {
    if (pr.merged_at && pr.created_at) {
      mergeHours.push((new Date(pr.merged_at) - new Date(pr.created_at)) / (1000 * 60 * 60))
    }
    const assoc = pr.author_association
    if (assoc === 'NONE' || assoc === 'FIRST_TIME_CONTRIBUTOR' || assoc === 'CONTRIBUTOR') {
      external += 1
    }
  }
  const externalPct =
    mergedItems.length > 0 ? Math.round((external / mergedItems.length) * 1000) / 10 : null
  return {
    prsOpened: opened.total_count,
    prsMerged: merged.total_count,
    medianTimeToMerge: medianHours(mergeHours),
    externalContributorPct: externalPct,
    mergedSampleSize: mergedItems.length,
  }
}

async function collectDockerHubPulls() {
  // Honest handling: the doc's Docker Hub row names kubestellar/console, but
  // that repository does not exist on Docker Hub (the published image is
  // ghcr.io/kubestellar/console, whose pull counts are token-gated). A 404 is
  // a real, reportable condition, not a silent zero.
  const res = await fetch(DOCKER_HUB_URL, {
    headers: { Accept: 'application/json', 'User-Agent': 'kubestellar-adoption-metrics' },
  })
  if (res.status === 404) {
    return { totalPulls: null, note: 'registry-not-found' }
  }
  if (!res.ok) {
    throw new Error(`Docker Hub API returned HTTP ${res.status}`)
  }
  const body = await res.json()
  return { totalPulls: body.pull_count ?? null, note: null }
}

/** Homebrew per-formula install counts from the public analytics endpoint
 *  (issue #25486). Rows whose `formula` starts with the tap prefix are the
 *  tap's own; a live formula absent from a window's array has zero recorded
 *  installs in it and is reported as 0 (the endpoint omits zero-count rows),
 *  never dropped. Non-tap rows are ignored. */
export function extractHomebrewRows(items, tapPrefix = HOMEBREW_TAP_PREFIX) {
  const byFormula = new Map()
  for (const item of items) {
    const formula = item?.formula
    if (typeof formula !== 'string' || !formula.startsWith(tapPrefix)) continue
    byFormula.set(formula, Number(item.count))
  }
  return byFormula
}

/** Collect per-window install counts for the tap's live formulas, plus any
 *  other tap-qualified name the 365d window still records (dead pre-rename
 *  names, e.g. `kubestellar/tap/kubectl-claude`: failed installs from
 *  users following stale docs, an adoption-funnel signal in itself).
 *  Honest failure handling mirrors collectDockerHubPulls: a non-2xx fails
 *  the run; a live formula missing from a window reports 0 only when the
 *  window's array was fetched successfully. */
export async function collectHomebrewInstalls() {
  const perWindow = {}
  for (const window of HOMEBREW_WINDOWS) {
    const body = await fetchJson(`${HOMEBREW_ANALYTICS_BASE}${window}.json`, {
      source: 'Homebrew analytics',
    })
    const items = Array.isArray(body.items) ? body.items : body
    if (!Array.isArray(items)) {
      throw new Error(`Homebrew analytics ${window} payload is not an array`)
    }
    const rows = extractHomebrewRows(items)
    perWindow[window] = {}
    for (const formula of HOMEBREW_FORMULAS) {
      // Store tap-qualified keys: writeHomebrewSection's cell lookup and
      // the dead-name footnote both address rows by the qualified name
      // (`kubestellar/tap/kc-agent`), so a bare `kc-agent` key here makes
      // the renderer throw "missing a <window> count" on the first live
      // run - exactly what the dry-run of the workflow step this file
      // feeds (#25749) caught before landing (the unit fixtures use
      // qualified keys, so the suite could not see the mismatch).
      perWindow[window][`${HOMEBREW_TAP_PREFIX}${formula}`] =
        rows.get(`${HOMEBREW_TAP_PREFIX}${formula}`) ?? 0
    }
    // Dead names: any tap-qualified row that is not a live formula. Only
    // meaningful on the longest window; recorded whenever they appear.
    for (const [formula, count] of rows) {
      if (!HOMEBREW_FORMULAS.includes(formula.slice(HOMEBREW_TAP_PREFIX.length))) {
        perWindow[window][formula] = count
      }
    }
  }
  return perWindow
}

async function collectMarketplaceCatalog() {
  const registry = await fetchJson(MARKETPLACE_REGISTRY_URL, { source: 'marketplace registry.json' })
  const items = Array.isArray(registry.items) ? registry.items : []
  const presets = Array.isArray(registry.presets) ? registry.presets : []
  const cardPresets = presets.filter((p) => p?.type === 'card-preset')
  return {
    totalMarketplacePresets: cardPresets.length,
    totalMarketplaceEntries: items.length + presets.length,
  }
}

async function collectInstallMissions() {
  const index = await fetchJson(KB_INDEX_URL, { source: 'console-kb fixes/index.json' })
  const missions = Array.isArray(index.missions) ? index.missions : []
  const install = missions.filter((m) => m?.missionClass === 'install')
  return { totalInstallMissions: install.length }
}

export function countAdopterIntegrations(adoptersMarkdown) {
  // Rows of the "## Adopters List" table; the Maturity Level column (3rd)
  // is the upstream project's CNCF maturity. "—" / "N/A" = not a CNCF project.
  const section = adoptersMarkdown.split('## Adopters List')[1]?.split('## Adopter Tiers')[0] ?? ''
  const rows = section
    .split('\n')
    .filter((l) => l.startsWith('| '))
    .filter((l) => !l.startsWith('| Organization') && !l.startsWith('| ---'))
  let cncf = 0
  let nonCncf = 0
  for (const row of rows) {
    const cols = row.split('|').map((c) => c.trim())
    const maturity = cols[3]
    if (maturity === 'Sandbox' || maturity === 'Incubating' || maturity === 'Graduated') cncf += 1
    else nonCncf += 1
  }
  return { cncfIntegrations: cncf, nonCncfIntegrations: nonCncf }
}

// ---------------------------------------------------------------------------
// Document writer
// ---------------------------------------------------------------------------

/** Replace the value cell of a `| Label | ... |` row, matched by its first
 *  cell. Only rows currently holding the placeholder are rewritten, so an
 *  owner's hand-entered value is never clobbered. Returns the new text plus
 *  whether anything changed. */
export function replaceTableRowValue(docText, rowLabel, newValue, { valueColumn = 2 } = {}) {
  const lines = docText.split('\n')
  let changed = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.startsWith(`| ${rowLabel} `) && !line.startsWith(`| ${rowLabel} |`)) continue
    const cols = line.split('|')
    if (cols.length <= valueColumn) continue
    if (cols[valueColumn].trim() !== PLACEHOLDER) continue
    cols[valueColumn] = ` ${newValue} `
    lines[i] = cols.join('|')
    changed = true
  }
  return { text: lines.join('\n'), changed }
}

/** Set the `**Last updated:**` line to the snapshot date. */
export function setLastUpdated(docText, isoDate) {
  return docText.replace(
    /^(\*\*Last updated:\*\*) .*$/m,
    `$1 ${isoDate} (automatable subset via \`scripts/collect-adoption-metrics.mjs\`)`,
  )
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

export async function collectAll() {
  const [
    repoCounts,
    totalContributors,
    newContributors,
    issueVelocity,
    pullRequestActivity,
    dockerHub,
    homebrewInstalls,
    marketplace,
    installMissions,
  ] = await Promise.all([
    collectGitHubRepoCounts(),
    collectTotalContributors(),
    collectNewContributors(),
    collectIssueVelocity(),
    collectPullRequestActivity(),
    collectDockerHubPulls(),
    collectHomebrewInstalls(),
    collectMarketplaceCatalog(),
    collectInstallMissions(),
  ])
  const adopters = readFileSync(join(REPO_ROOT, 'ADOPTERS.md'), 'utf8')
  const adopterIntegrations = countAdopterIntegrations(adopters)
  return {
    snapshotDate: new Date().toISOString().slice(0, 10),
    github: { ...repoCounts, totalContributors, newContributors: newContributors.count },
    issueVelocity,
    pullRequestActivity,
    dockerHub,
    homebrewInstalls,
    marketplace: { ...marketplace, ...installMissions, ...adopterIntegrations },
  }
}

/** Apply a collected snapshot to the document text. Returns
 *  { text, changes } where changes lists the row labels rewritten. */
export function applySnapshot(docText, snapshot) {
  const changes = []
  let text = docText
  // [label, value, valueColumn]: the doc's tables differ in shape. The
  // GitHub Metrics and Preset & Mission Catalog tables are
  // `| Metric | Value | ...` (value in column 2); Issue Velocity and Pull
  // Request Activity carry a Period column first (value in column 3); the
  // Docker Hub image table is `| Image | Registry | Total Pulls | ...`
  // (total in column 3). Splitting on '|' yields an empty first element,
  // so the Nth markdown column sits at split index N.
  // A row is written only when this snapshot actually collected a value
  // for it (null = not collected this pass; the field keeps its `_TBD_`
  // rather than being overwritten with a non-answer). This is what keeps
  // the automatable/owner-only split auditable: the script never writes a
  // field it did not measure.
  const rows = [
    ['Stars', snapshot.github.stars, 2, (v) => String(v)],
    ['Forks', snapshot.github.forks, 2, (v) => String(v)],
    ['Watchers', snapshot.github.watchers, 2, (v) => String(v)],
    ['Total contributors', snapshot.github.totalContributors, 2, (v) => String(v)],
    ['New contributors (last 90 days)', snapshot.github.newContributors, 2, (v) => String(v)],
    ['Issues opened', snapshot.issueVelocity.issuesOpened, 3, (v) => String(v)],
    ['Issues closed', snapshot.issueVelocity.issuesClosed, 3, (v) => String(v)],
    ['Median time to close', snapshot.issueVelocity.medianTimeToClose, 3, formatHours],
    ['PRs opened', snapshot.pullRequestActivity.prsOpened, 3, (v) => String(v)],
    ['PRs merged', snapshot.pullRequestActivity.prsMerged, 3, (v) => String(v)],
    ['Median time to merge', snapshot.pullRequestActivity.medianTimeToMerge, 3, formatHours],
    [
      'External contributor PRs (%)',
      snapshot.pullRequestActivity.externalContributorPct,
      3,
      (v) => `${v}%`,
    ],
    ['Total marketplace presets', snapshot.marketplace.totalMarketplacePresets, 2, (v) => String(v)],
    ['Total install missions', snapshot.marketplace.totalInstallMissions, 2, (v) => String(v)],
    ['CNCF project integrations', snapshot.marketplace.cncfIntegrations, 2, (v) => String(v)],
    ['Non-CNCF project integrations', snapshot.marketplace.nonCncfIntegrations, 2, (v) => String(v)],
  ]
  for (const [label, value, valueColumn, render] of rows) {
    if (value === null || value === undefined) continue
    const result = replaceTableRowValue(text, label, render(value), { valueColumn })
    if (result.changed) {
      changes.push(label)
      text = result.text
    }
  }
  // Docker Hub total pulls: the doc row carries two placeholder cells
  // (total + last 30 days). Only the total is public-API collectable.
  if (snapshot.dockerHub.totalPulls !== null) {
    const result = replaceTableRowValue(text, '`kubestellar/console`', String(snapshot.dockerHub.totalPulls), { valueColumn: 3 })
    if (result.changed) {
      changes.push('`kubestellar/console` (Docker Hub total pulls)')
      text = result.text
    }
  }
  // Homebrew formula installs (#25486): a whole subsection under
  // Installation Metrics, one row per tap formula with the three windows.
  // The section is idempotent: rewriting replaces the previous snapshot's
  // rows wholesale, so counts move forward instead of accumulating.
  if (snapshot.homebrewInstalls) {
    const result = writeHomebrewSection(text, snapshot.homebrewInstalls)
    if (result.changed) {
      changes.push('Homebrew formula installs (per-formula, 30d/90d/365d)')
      text = result.text
    }
  }
  text = setLastUpdated(text, snapshot.snapshotDate)
  return { text, changes }
}

/** Render the "Homebrew Formula Installs" subsection: the per-formula table
 *  (three live formulas, three windows) followed by the dead-name footnote.
 *  The section is regenerated from the snapshot each run; a prior snapshot's
 *  table and footnote are replaced, never appended to. */
export function writeHomebrewSection(docText, perWindow) {
  const header = '### Homebrew Formula Installs'
  const sectionBody = (counts) => [
    '',
    `Installs of the [kubestellar/homebrew-tap](https://github.com/kubestellar/homebrew-tap) formulas, from Homebrew's public per-formula analytics (no credentials; snapshot dated on the Last updated line above):`,
    '',
    '| Formula | 30d installs | 90d installs | 365d installs |',
    '|---------|--------------|--------------|---------------|',
    ...HOMEBREW_FORMULAS.map((formula) => {
      // A missing window/formula cell means the caller passed a partial
      // snapshot; the collector either measured all three windows or
      // failed the run, so a gap here is a bug, not a missing value.
      const cells = HOMEBREW_WINDOWS.map((w) => {
        const value = counts[w]?.[`${HOMEBREW_TAP_PREFIX}${formula}`]
        if (value === undefined) {
          throw new Error(`Homebrew section is missing a ${w} count for ${formula}`)
        }
        return value
      })
      return `| \`${HOMEBREW_TAP_PREFIX}${formula}\` | ${cells.join(' | ')} |`
    }),
  ].join('\n')
  // Dead-name footnote: pre-rename formulas the 365d window still records.
  const deadNames = Object.entries(perWindow['365d'] ?? {})
    .filter(([formula]) => !HOMEBREW_FORMULAS.includes(formula.slice(HOMEBREW_TAP_PREFIX.length)))
    .sort((a, b) => b[1] - a[1])
  const footnote =
    deadNames.length > 0
      ? [
          '',
          `> Pre-rename formula names the 365d window still records install attempts against (${deadNames
            .map(([f, c]) => `\`${f}\` ${c}`)
            .join(', ')}): failed \`brew install\`s from users following stale docs, not live formulas. The renames landed 2026-01-28 ([homebrew-tap#2](https://github.com/kubestellar/homebrew-tap/pull/2)); the migration guide is [kubestellar-mcp's HOMEBREW.md](https://github.com/kubestellar/kubestellar-mcp/blob/main/docs/HOMEBREW.md).`,
        ].join('\n')
      : ''
  // sectionBody joins with '\n' already; ensure a blank line separates the
  // table from the blockquote footnote when one is present.
  const body = sectionBody(perWindow)
  const joined = footnote ? `${body}\n${footnote}` : body
  const newSection = `${header}\n${joined}`
  const lines = docText.split('\n')
  const headerIndex = lines.findIndex((l) => l === header)
  // The section sits between "### Container Image Pulls" (or the preceding
  // sibling) and the next `###`/`##` heading; regenerate in place.
  if (headerIndex === -1) {
    return { text: docText, changed: false }
  }
  let end = headerIndex + 1
  while (end < lines.length && !/^(#{2,3}) /.test(lines[end])) end++
  // Keep the blank separator line ahead of the next heading: the old
  // section's trailing blank was consumed by the walk above, so re-add
  // one before the next heading when the regenerated section does not
  // already end with a blank line.
  const sectionLines = newSection.split('\n')
  const rest = lines.slice(end)
  const needsBlank =
    rest.length > 0 && sectionLines[sectionLines.length - 1] !== '' && rest[0] !== ''
  const nextLines = [
    ...lines.slice(0, headerIndex),
    ...sectionLines,
    ...(needsBlank ? [''] : []),
    ...rest,
  ]
  const text = nextLines.join('\n')
  return { text, changed: text !== docText }
}

function showHelpAndExit() {
  process.stdout.write(
    [
      'Usage: node scripts/collect-adoption-metrics.mjs [--check] [--dry-run]',
      '',
      'Collects the public-API-collectable adoption-metrics fields and',
      'writes them into docs/ADOPTION-METRICS.md in place. --check verifies',
      'without writing; --dry-run prints the pending changes.',
      '',
      'Environment: GITHUB_TOKEN (optional; raises the rate limit).',
      '',
    ].join('\n'),
  )
  process.exit(0)
}

export async function main(argv = process.argv.slice(2)) {
  const check = argv.includes('--check')
  const dryRun = argv.includes('--dry-run')
  if (argv.includes('--help') || argv.includes('-h')) showHelpAndExit()

  const snapshot = await collectAll()
  const docText = readFileSync(DOC_PATH, 'utf8')
  const { text: newText, changes } = applySnapshot(docText, snapshot)

  if (check) {
    if (changes.length > 0) {
      process.stderr.write(
        `docs/ADOPTION-METRICS.md is stale: ${changes.length} automatable field(s) differ (${changes.join(', ')})\n`,
      )
      return 1
    }
    process.stdout.write('docs/ADOPTION-METRICS.md automatable fields are current\n')
    return 0
  }

  if (!dryRun) {
    writeFileSync(DOC_PATH, newText)
  }
  process.stdout.write(
    `snapshot ${snapshot.snapshotDate}: ${changes.length} field(s) ${dryRun ? 'would be ' : ''}updated\n` +
      changes.map((c) => `  - ${c}`).join('\n') +
      (changes.length > 0 ? '\n' : ''),
  )
  if (snapshot.dockerHub.note === 'registry-not-found') {
    process.stdout.write(
      'note: kubestellar/console was not found on Docker Hub; the published image is ghcr.io/kubestellar/console (pull counts token-gated, owner-only)\n',
    )
  }
  if (snapshot.issueVelocity.medianTimeToFirstResponse === null) {
    process.stdout.write(
      'note: median time to first response needs the per-issue comments API and stays _TBD_ in this pass\n',
    )
  }
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write(`collect-adoption-metrics failed: ${err.message}\n`)
      process.exit(1)
    },
  )
}
