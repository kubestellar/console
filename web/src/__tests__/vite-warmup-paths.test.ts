/**
 * Dev-server warmup dead-entry gate (issue #25974).
 *
 * vite.config.ts's server.warmup.clientFiles lists ~40 literal module
 * paths by hand so the dev server pre-transforms route and card-registry
 * modules before first navigation (PR #930, cold-start navigation lag).
 * The list is a maintained inventory of repo paths with no comparator:
 * when PR #25947 deleted the llmd barrel
 * (web/src/components/cards/llmd/index.ts) the warmup entry naming it
 * survived, and every vitest run since has printed, once per run,
 *
 *   [vite] (client) Pre-transform error: Failed to load url
 *   /src/components/cards/llmd/index.ts ... Does the file exist?
 *
 * That error is warning-level (runs stay green), so no failure routing
 * fired for seven hours while all 12 hourly Coverage Suite shards
 * carried it - the same drifted-inventory class as the deploy.sh.sha256
 * drift (#25284) and the INVENTORY.md count drift (#25685), at a third
 * site. Auto-QA's inventory consistency focus greps INVENTORY.md paths
 * only; knip flags unreferenced files, not entries naming missing
 * files; nothing reads vite.config.ts.
 *
 * This suite is that comparator: every literal entry in clientFiles
 * must resolve to an existing file relative to web/. Entries carrying
 * glob metacharacters (* ? [ ]) are skipped - vite allows globs there,
 * and the list today is all literals, so the skip cannot mask a dead
 * literal. A deleted module whose warmup entry survives now fails the
 * gate in the same PR that deletes it, in the pre-merge gate's
 * "Frontend test (gate subset)" and in the Coverage Suite, instead of
 * printing noise in every shard until someone reads a log. The change
 * that lands alongside this suite repoints the dead llmd barrel entry
 * at the two family entry modules (llmd/monitor.ts, llmd/bench.ts) the
 * registries dynamic-import since #25947, which together statically
 * cover all 16 cards the barrel re-exported - the bench family alone
 * would have silently dropped the monitoring cards' warmup.
 */
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'

const webRoot = resolve(__dirname, '../..')
const viteConfig = readFileSync(resolve(__dirname, '../../vite.config.ts'), 'utf-8')

/** The clientFiles array of server.warmup, as its literal string entries. */
function warmupEntries(): string[] {
  const m = viteConfig.match(/warmup:\s*\{\s*[\s\S]*?clientFiles:\s*\[([\s\S]*?)\]/)
  expect(m, 'server.warmup.clientFiles array must exist in vite.config.ts').toBeTruthy()
  return [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1])
}

describe('vite dev-server warmup entries all resolve', () => {
  const entries = warmupEntries()

  it('finds the warmup list and it is not empty', () => {
    // A vacuous pass (empty or unparsed list) must not look like green.
    expect(entries.length).toBeGreaterThan(0)
  })

  it.each(entries)('%s names a file that exists', (entry) => {
    // Glob entries are legal in clientFiles; only literals can be
    // checked for existence. The collector above only reads literal
    // single-quoted strings, so a glob entry cannot reach this
    // assertion; the expect guards that invariant explicitly.
    expect(/[*?[\]]/.test(entry), 'glob entries are skipped by the suite, not asserted').toBe(false)
    const abs = resolve(webRoot, entry.replace(/^\.\//, ''))
    expect(
      existsSync(abs),
      `vite.config.ts server.warmup.clientFiles lists '${entry}' but ${entry} does not exist; ` +
        'vite prints a pre-transform error for it on every dev-server start and vitest run. ' +
        'Update or remove the entry in the same PR that moves or deletes the file.',
    ).toBe(true)
  })
})
