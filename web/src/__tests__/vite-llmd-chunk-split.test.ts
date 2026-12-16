/**
 * LLM-d card chunk split (issue #25883).
 *
 * The cards-aiml-llmd chunk grew past the 300KB Auto-QA threshold (407KB at
 * run 49661930105) because its cards' framer-motion imports had no second
 * output chunk to share the motion modules with, so rolldown inlined all 263
 * motion modules into the card chunk. vite.config.ts now splits the folder
 * into its two independent card families (monitoring and benchmark); both
 * import framer-motion, so the motion modules materialize as motion-vendor
 * and each family chunk stays under the threshold.
 *
 * This suite pins the split configuration so it cannot silently regress:
 * the two rules must exist, must not both match any file in the folder
 * (the first match wins, so an overlap would silently re-merge families),
 * and every non-test file must be claimed by one of the three llmd rules.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import { resolve, join } from 'path'

const webRoot = resolve(__dirname, '..')
const viteConfig = readFileSync(resolve(__dirname, '../../vite.config.ts'), 'utf-8')

function ruleNeedles(chunkName: string): string[] {
  const m = viteConfig.match(new RegExp(`\\['${chunkName}', \\[([^\\]]*)\\]\\]`))
  expect(m, `manualChunks rule '${chunkName}' must exist in vite.config.ts`).toBeTruthy()
  return [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1])
}

/** Collect every non-test source file under components/cards/llmd. */
function llmdFiles(): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) {
        if (entry !== '__tests__') walk(full)
        continue
      }
      if (/\.(ts|tsx)$/.test(entry) && !/\.test\./.test(entry)) {
        out.push('/src/' + full.slice(webRoot.length + 1).replace(/\\/g, '/'))
      }
    }
  }
  walk(join(webRoot, 'components', 'cards', 'llmd'))
  return out
}

describe('llmd chunk split', () => {
  const monitor = ruleNeedles('cards-aiml-llmd-monitor')
  const bench = ruleNeedles('cards-aiml-llmd-bench')

  it('splits the folder into a monitoring family and a benchmark family', () => {
    expect(monitor.length).toBeGreaterThan(0)
    expect(bench.length).toBeGreaterThan(0)
    // The monitoring rule must own the flow/KV-cache/EPP files, the benchmark
    // rule the nightly/benchmark dashboard files.
    expect(monitor.some((n) => n.includes('LLMdFlow'))).toBe(true)
    expect(monitor.some((n) => n.includes('KVCacheMonitor'))).toBe(true)
    expect(monitor.some((n) => n.includes('epp-routing/'))).toBe(true)
    expect(bench.some((n) => n.includes('Benchmark'))).toBe(true)
    expect(bench.some((n) => n.includes('NightlyE2E'))).toBe(true)
    expect(bench.some((n) => n.includes('ParetoFrontier'))).toBe(true)
  })

  it('has no file matched by both rules (first match wins, overlap would re-merge)', () => {
    const overlaps = llmdFiles().filter(
      (f) => monitor.some((n) => f.startsWith(n)) && bench.some((n) => f.startsWith(n)),
    )
    expect(overlaps, `files matched by both llmd rules: ${overlaps.join(', ')}`).toEqual([])
  })

  it('claims every llmd source file by exactly one of the three rules', () => {
    const catchAll = '/src/components/cards/llmd/'
    const uncovered = llmdFiles().filter(
      (f) => !monitor.some((n) => f.startsWith(n)) && !bench.some((n) => f.startsWith(n)) && !f.startsWith(catchAll),
    )
    // Everything is under the folder, so this can only fail if a needle points
    // outside it; kept as a guard for future rule edits.
    expect(uncovered).toEqual([])
    // The barrel and any future files that match neither family fall to the
    // cards-aiml-llmd catch-all; pin that it still exists and comes last.
    const monitorIdx = viteConfig.indexOf("['cards-aiml-llmd-monitor'")
    const benchIdx = viteConfig.indexOf("['cards-aiml-llmd-bench'")
    const catchAllIdx = viteConfig.indexOf("['cards-aiml-llmd', [")
    expect(catchAllIdx).toBeGreaterThan(monitorIdx)
    expect(catchAllIdx).toBeGreaterThan(benchIdx)
  })
})
