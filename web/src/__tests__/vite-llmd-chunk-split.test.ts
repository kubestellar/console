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
 * The first attempt at that split (the family rules alone) had no effect:
 * under the deprecated manualChunks function rolldown migrates the function
 * into a single chunking group with includeDependenciesRecursively defaulting
 * to true, which captures every named module's dependency closure into that
 * module's chunk regardless of the other names the function returns. The
 * catch-all llmd barrel therefore kept swallowing both families plus all 263
 * motion modules (396KB at run 49717127223), and the codemirror vendors were
 * swallowed into cards-drasi-editor the same way. The config now names the
 * family barrels in their family rules and uses output.codeSplitting.groups
 * with includeDependenciesRecursively: false so every returned name is
 * honored.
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
    // Any future file that matches neither family falls to the cards-aiml-llmd
    // catch-all; pin that it still exists and comes last. (The former barrel
    // index.ts was deleted once the registries moved to the family barrels:
    // the knip dead-file ratchet correctly flagged it as unreferenced.)
    const monitorIdx = viteConfig.indexOf("['cards-aiml-llmd-monitor'")
    const benchIdx = viteConfig.indexOf("['cards-aiml-llmd-bench'")
    const catchAllIdx = viteConfig.indexOf("['cards-aiml-llmd', [")
    expect(catchAllIdx).toBeGreaterThan(monitorIdx)
    expect(catchAllIdx).toBeGreaterThan(benchIdx)
  })

  it('names each family barrel with its family rule (the split only takes effect when the barrels are not in the catch-all)', () => {
    // Under the manualChunks migration rolldown captured a named module's whole
    // dependency closure into its chunk, so the catch-all barrel swallowed both
    // families (issue #25883). The family barrels must therefore be named by
    // their family rules, not left to the catch-all.
    expect(monitor.some((n) => n === '/src/components/cards/llmd/monitor.ts')).toBe(true)
    expect(bench.some((n) => n === '/src/components/cards/llmd/bench.ts')).toBe(true)
  })

  it('uses codeSplitting.groups with includeDependenciesRecursively disabled, not the manualChunks function', () => {
    // The deprecated manualChunks function is migrated by rolldown into a single
    // group with includeDependenciesRecursively defaulting to true, which
    // silently overrides the chunk names of captured dependencies: the llmd
    // barrel swallowed both families plus all framer-motion modules and the
    // codemirror vendors were swallowed into cards-drasi-editor, no matter what
    // the rules named (issue #25883). The config must use codeSplitting.groups
    // with includeDependenciesRecursively: false so every name is honored.
    expect(viteConfig).not.toContain('manualChunks:')
    expect(viteConfig).toContain('includeDependenciesRecursively: false')
    expect(viteConfig).toContain('preserveEntrySignatures')
  })
})
