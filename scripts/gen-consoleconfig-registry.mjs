#!/usr/bin/env node
/**
 * Generate pkg/consoleconfig/registry.json — the dashboard-id and card-type
 * registry the ConsoleConfiguration reconciler validates declarations
 * against (GitOps RFC Track 2, issue #25377, contract rule 3: unknown
 * dashboard ids and card types fail visibly).
 *
 * The frontend registry under web/src/config/dashboards/ is the single
 * source of truth for which dashboard ids and card types exist; the Go
 * reconciler cannot import TypeScript, so this script extracts both sets
 * into a JSON file the reconciler embeds. scripts/__tests__/
 * consoleconfiguration-crd-contract.test.mjs regenerates the output and
 * compares, so a dashboard or card added to the frontend without
 * regenerating fails the contract suite (drift gate, same shape as
 * dashboardCardCounts' keep-in-sync test).
 *
 * Usage:
 *   node scripts/gen-consoleconfig-registry.mjs            # write registry.json
 *   node scripts/gen-consoleconfig-registry.mjs --check    # exit 1 on drift
 */

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(SCRIPT_DIR, '..')
const DASHBOARDS_DIR = join(REPO_ROOT, 'web', 'src', 'config', 'dashboards')
const REGISTRY_PATH = join(REPO_ROOT, 'pkg', 'consoleconfig', 'registry.json')

/** Dashboard config id: `  id: 'gitops'` at two-space indent (the config's
 * own id, not a card/stats id — those sit at deeper indentation). */
const DASHBOARD_ID_PATTERN = /^ {2}id: '([a-z0-9-]+)'/m

/** Card type literal: `cardType: 'flux_status'` anywhere in a config. */
const CARD_TYPE_PATTERN = /cardType: '([a-z0-9_]+)'/g

/** Per-browser storage key: `  storageKey: 'kubestellar-unified-gitops-dashboard-v2'`
 * at two-space indent (the key the browser persists its layout under). */
const STORAGE_KEY_PATTERN = /^ {2}storageKey: '([a-zA-Z0-9:_-]+)'/m

/**
 * Extract the registry sets from the dashboard config sources.
 * Exported for the contract-suite drift test.
 *
 * @param {string} dashboardsDir directory containing the dashboard configs
 * @returns {{dashboardIds: string[], cardTypes: string[], dashboardStorageKeys: Record<string, string>}}
 */
export function extractRegistry(dashboardsDir) {
  const dashboardIds = new Set()
  const cardTypes = new Set()
  const dashboardStorageKeys = {}

  for (const entry of readdirSync(dashboardsDir, { withFileTypes: true })) {
    if (entry.isDirectory()) continue
    if (!entry.name.endsWith('.ts')) continue
    const text = readFileSync(join(dashboardsDir, entry.name), 'utf8')

    const idMatch = DASHBOARD_ID_PATTERN.exec(text)
    if (idMatch) dashboardIds.add(idMatch[1])

    const storageKeyMatch = STORAGE_KEY_PATTERN.exec(text)
    if (idMatch && storageKeyMatch) dashboardStorageKeys[idMatch[1]] = storageKeyMatch[1]

    for (const m of text.matchAll(CARD_TYPE_PATTERN)) cardTypes.add(m[1])
  }

  return {
    dashboardIds: [...dashboardIds].sort(),
    cardTypes: [...cardTypes].sort(),
    dashboardStorageKeys: Object.fromEntries(
      Object.entries(dashboardStorageKeys).sort(([a], [b]) => a.localeCompare(b)),
    ),
  }
}

/** Render the registry JSON exactly as it is committed (stable formatting). */
export function renderRegistry(dashboardsDir) {
  const registry = extractRegistry(dashboardsDir)
  return `${JSON.stringify(registry, null, 2)}\n`
}

function main() {
  if (!existsSync(DASHBOARDS_DIR)) {
    console.error(`dashboard config dir not found: ${DASHBOARDS_DIR}`)
    process.exit(2)
  }
  const output = renderRegistry(DASHBOARDS_DIR)
  if (process.argv.includes('--check')) {
    const committed = existsSync(REGISTRY_PATH) ? readFileSync(REGISTRY_PATH, 'utf8') : ''
    if (committed !== output) {
      console.error(
        'pkg/consoleconfig/registry.json is stale — regenerate with: node scripts/gen-consoleconfig-registry.mjs',
      )
      process.exit(1)
    }
    console.log('registry.json is up to date')
    return
  }
  writeFileSync(REGISTRY_PATH, output)
  console.log(`wrote ${REGISTRY_PATH}`)
}

// Run main only when invoked as a script (not imported by the drift test).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
}
