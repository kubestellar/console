/**
 * Console-side invariants for card data-state wiring.
 *
 * Re-homes two checks retired from kubestellar/console-marketplace's
 * cross-repo validator (PR kubestellar/console-marketplace#1091, per the
 * maintainer decision on kubestellar/console-marketplace#1077): the
 * marketplace used to regex-parse this repository's cardRegistry.ts source
 * from another repository, which went silently stale (zero findings for two
 * months) after this repository deleted the parsed registry patterns. The
 * source of truth lives here, so the checks live here now.
 *
 * Invariant 1 (isDemoData wiring): every card component that calls
 *   `useCardLoadingState` or `useReportCardDataState` passes `isDemoData`
 *   through to it, so the demo-data indicator never silently disappears
 *   from a card that reports loading state. (The `useCardDemoAndLoadingState`
 *   wrapper and the `useOfflineCardLoadState` aggregator satisfy this by
 *   construction: both thread `isDemoData` into the underlying call.)
 *
 * Invariant 2 (consecutiveFailures forwarding): every card component that
 *   uses a `useCached*` hook references `consecutiveFailures`, forwarding
 *   the cached-hook failure count into its card-state report.
 *
 * The walk enumerates registered card types the same way
 * `cardRegistryManifest.ts` does (domain registries merged by
 * cardRegistry.index.ts, plus the quantum registry, descriptor cards, and
 * config-driven unified-entry cards), resolves each card type's component
 * source through the registries' own imports (safeLazy import paths,
 * shared-bundle constants, and direct imports), and applies the predicates
 * to the resolved non-test source files. A companion assertion pins the
 * walk's coverage against card-registry-manifest.json so a registry-shape
 * change cannot silently shrink it.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync, readdirSync, statSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join, resolve, normalize } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const CARDS_DIR = resolve(__dirname, '..')

/** The domain registry files merged by cardRegistry.index.ts. */
const DOMAIN_REGISTRY_FILES = [
  'cardRegistry.core.ts',
  'cardRegistry.compliance.ts',
  'cardRegistry.multiTenancy.ts',
  'cardRegistry.observability.ts',
  'cardRegistry.aiml.ts',
  'cardRegistry.gitops.ts',
  'cardRegistry.misc.ts',
] as const

/** The quantum bundle registry (cardRegistry.quantum.ts) merged after domains. */
const QUANTUM_REGISTRY_FILE = 'cardRegistry.quantum.ts'

/** Descriptor-registered cards (cardDescriptors.registry.ts), registered last. */
const DESCRIPTOR_REGISTRY_FILE = 'cardDescriptors.registry.ts'

/**
 * Card types registered through `makeUnifiedEntry` in cardRegistry.core.ts:
 * config-driven cards rendered by the unified card renderer
 * (web/src/lib/unified/card/UnifiedCard.tsx), which wires
 * `useReportCardDataState` with `isDemoData` and `consecutiveFailures` in one
 * place. Covered as a group: their shared renderer satisfies both
 * invariants by construction.
 */
const UNIFIED_RENDERER = '../../lib/unified/card/UnifiedCard'

function read(filePath: string): string {
  return readFileSync(filePath, 'utf8')
}

/**
 * Extract lazy-component name -> import-path pairs, covering both
 * `const X = safeLazy(() => import('./Y'), 'X')` and the shared-bundle form
 * `const _b = import('./Y').catch(...); const X = safeLazy(() => _b, 'X')`.
 */
function extractSafeLazyImports(text: string): Map<string, string> {
  const map = new Map<string, string>()
  const bundles = new Map<string, string>()
  for (const match of text.matchAll(/const\s+(_\w+)\s*=\s*import\('([^']+)'\)/g)) {
    bundles.set(match[1], match[2])
  }
  for (const match of text.matchAll(
    /const\s+([A-Za-z_]\w*)\s*=\s*safeLazy\(\(\)\s*=>\s*import\('([^']+)'\)/g
  )) {
    map.set(match[1], match[2])
  }
  for (const match of text.matchAll(
    /const\s+([A-Za-z_]\w*)\s*=\s*safeLazy\(\(\)\s*=>\s*(_\w+),/g
  )) {
    const bundlePath = bundles.get(match[2])
    if (bundlePath) map.set(match[1], bundlePath)
  }
  return map
}

/** Extract `import { X } from './Y'` name->path pairs. */
function extractDirectImports(text: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const match of text.matchAll(/import\s+\{([^}]+)\}\s+from\s+'([^']+)'/g)) {
    for (const raw of match[1].split(',')) {
      const name = raw.trim().split(' as ').pop()?.trim()
      if (name) map.set(name, match[2])
    }
  }
  return map
}

/** Extract the body of the `const components: Record<string, CardComponent> = {...}` map. */
function extractComponentsBody(text: string): string {
  const start = text.indexOf('const components: Record<string, CardComponent> = {')
  if (start === -1) return ''
  const rest = text.slice(start)
  let depth = 0
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '{') depth++
    else if (rest[i] === '}') {
      depth--
      if (depth === 0) return rest.slice(0, i)
    }
  }
  return rest
}

/**
 * Extract the balanced argument text of every `name(...)` call in content.
 * Handles multi-line object literals and nested parentheses (e.g.
 * `Math.max(a, b)` before the property under test).
 */
function extractCallArguments(content: string, funcName: string): string[] {
  const args: string[] = []
  const pattern = new RegExp(`${funcName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(`, 'g')
  for (const match of content.matchAll(pattern)) {
    const chunk = content.slice(match.index, match.index + 2500)
    let depth = 0
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i]
      if (ch === '(' || ch === '{' || ch === '[') depth++
      else if (ch === ')' || ch === '}' || ch === ']') {
        depth--
        if (depth === 0) {
          args.push(chunk.slice(0, i))
          break
        }
      }
    }
  }
  return args
}

/** True if an argument object passes the property, including shorthand (`isDemoData,`). */
function argumentHasProperty(arg: string, prop: string): boolean {
  return (
    new RegExp(`\\b${prop}\\s*:`).test(arg) ||
    new RegExp(`[{,\\s]${prop}\\s*[,}\\n]`).test(arg)
  )
}

/** Resolve a card registry entry to its non-test source files. */
function resolveCardSourceFiles(registryFile: string, importPath: string): string[] {
  const base = normalize(join(dirname(registryFile), importPath))
  if (existsSync(base) && statSync(base).isDirectory()) {
    return readdirSync(base)
      .filter(
        (name) =>
          /\.(ts|tsx)$/.test(name) &&
          !/\.test\.(ts|tsx)$/.test(name) &&
          !name.includes('demoData')
      )
      .map((name) => join(base, name))
      .sort()
  }
  for (const ext of ['.tsx', '.ts']) {
    const file = base + ext
    if (existsSync(file)) return [file]
  }
  return []
}

interface CardSource {
  cardType: string
  registryFile: string
  files: string[]
}

/** Walk the domain registries and resolve every registered card's source files. */
function collectCardSources(): CardSource[] {
  const sources: CardSource[] = []
  const seen = new Set<string>()

  const addSource = (cardType: string, registryFile: string, files: string[]) => {
    if (seen.has(cardType) || files.length === 0) return
    seen.add(cardType)
    sources.push({ cardType, registryFile, files })
  }

  for (const domainFile of DOMAIN_REGISTRY_FILES) {
    const registryFile = join(CARDS_DIR, domainFile)
    const text = read(registryFile)
    const lazyImports = extractSafeLazyImports(text)
    const directImports = extractDirectImports(text)
    const body = extractComponentsBody(text)

    for (const line of body.split('\n')) {
      const trimmed = line.trim().replace(/,$/, '')
      const entry = trimmed.match(/^([a-zA-Z0-9_]+):\s*(.+)$/)
      if (!entry || entry[2].startsWith('//')) continue
      const [cardType, value] = [entry[1], entry[2].trim()]
      if (seen.has(cardType)) continue

      let importPath: string | undefined
      if (/^[A-Za-z_]\w*$/.test(value)) {
        importPath = lazyImports.get(value) ?? directImports.get(value)
      } else {
        // The inline form may carry a displayName second argument
        // (`safeLazy(() => import('../X'), 'XContent')`); the import path is
        // the first argument either way.
        importPath =
          value.match(/safeLazy\(\(\)\s*=>\s*import\('([^']+)'\),/)?.[1] ??
          value.match(/safeLazy\(\(\)\s*=>\s*import\('([^']+)'\)\)/)?.[1]
      }
      if (!importPath) continue

      addSource(cardType, registryFile, resolveCardSourceFiles(registryFile, importPath))
    }
  }

  // Quantum registry: every entry resolves to the shared ./quantum bundle.
  const quantumRegistryFile = join(CARDS_DIR, QUANTUM_REGISTRY_FILE)
  const quantumText = read(quantumRegistryFile)
  const quantumBundle = quantumText.match(/import\('\.\/quantum'\)/)
  if (quantumBundle) {
    const quantumFiles = resolveCardSourceFiles(quantumRegistryFile, './quantum')
    for (const match of quantumText.matchAll(/^\s{4}([a-zA-Z0-9_]+):/gm)) {
      addSource(match[1], QUANTUM_REGISTRY_FILE, quantumFiles)
    }
  }

  // Descriptor registry: each descriptor carries its own component import.
  const descriptorRegistryFile = join(CARDS_DIR, DESCRIPTOR_REGISTRY_FILE)
  const descriptorText = read(descriptorRegistryFile)
  for (const match of descriptorText.matchAll(
    /id: '([^']+)'[\s\S]*?component: \(\) => import\('([^']+)'\)/g
  )) {
    addSource(
      match[1],
      DESCRIPTOR_REGISTRY_FILE,
      resolveCardSourceFiles(descriptorRegistryFile, match[2])
    )
  }

  // Unified-entry cards (makeUnifiedEntry in any domain registry): one
  // shared renderer, checked once for the whole group.
  const unifiedRendererFiles = resolveCardSourceFiles(
    join(CARDS_DIR, 'cardRegistry.core.ts'),
    UNIFIED_RENDERER
  )
  for (const domainFile of DOMAIN_REGISTRY_FILES) {
    const domainText = read(join(CARDS_DIR, domainFile))
    for (const match of domainText.matchAll(
      /const\s+([a-zA-Z0-9_]+)Component\s*=\s*makeUnifiedEntry\('([a-zA-Z0-9_]+)'\)/g
    )) {
      addSource(match[2], domainFile, unifiedRendererFiles)
    }
  }

  return sources
}

describe('card data-state wiring invariants', () => {
  const cardSources = collectCardSources()

  it('covers every card type in card-registry-manifest.json', () => {
    // Guard against the walk silently going empty or partial (the exact
    // failure mode that blinded the retired cross-repo checks for two
    // months): the walk must resolve the same card-type inventory the
    // checked-in manifest publishes.
    const manifestPath = join(CARDS_DIR, 'card-registry-manifest.json')
    const manifest = JSON.parse(read(manifestPath)) as { cardTypes: string[] }
    const walked = new Set(cardSources.map((source) => source.cardType))
    const missing = manifest.cardTypes.filter((cardType) => !walked.has(cardType))
    expect(
      missing,
      `card types the walk failed to resolve (registry shape changed?):\n  ${missing.join('\n  ')}`
    ).toEqual([])
    expect(cardSources.length).toBe(manifest.cardTypes.length)
  })

  it('every card calling useCardLoadingState/useReportCardDataState passes isDemoData', () => {
    const violations: string[] = []

    for (const { cardType, registryFile, files } of cardSources) {
      const contents = files.map((file) => read(file))
      const combined = contents.join('\n')
      const callsLoadingState =
        /useCardLoadingState\s*\(/.test(combined) ||
        /useReportCardDataState\s*\(/.test(combined)
      if (!callsLoadingState) continue

      let satisfied = false
      for (const content of contents) {
        // The combined wrapper threads isDemoData by construction.
        if (content.includes('useCardDemoAndLoadingState')) {
          satisfied = true
          break
        }
        for (const hook of ['useCardLoadingState', 'useReportCardDataState']) {
          if (
            extractCallArguments(content, hook).some((arg) =>
              argumentHasProperty(arg, 'isDemoData')
            )
          ) {
            satisfied = true
            break
          }
        }
        if (satisfied) break

        // A call that passes a variable (e.g. `useCardLoadingState(cardLoadState)`)
        // is satisfied when the variable is built by a local aggregator that
        // threads isDemoData (useOfflineCardLoadState does), or constructed in
        // the card's own module tree with isDemoData present.
        const variableCall =
          content.match(/use(?:CardLoadingState|ReportCardDataState)\s*\(\s*([A-Za-z_]\w*)\s*\)/)
        if (variableCall) {
          const variableName = variableCall[1]
          if (content.includes('useOfflineCardLoadState')) {
            satisfied = true
            break
          }
          const dir = dirname(files[contents.indexOf(content)])
          for (const file of files) {
            if (dirname(file) !== dir) continue
            const sibling = read(file)
            if (
              new RegExp(`\\b${variableName}\\b`).test(sibling) &&
              sibling.includes('isDemoData')
            ) {
              satisfied = true
              break
            }
          }
          if (satisfied) break
        }
      }

      if (!satisfied) {
        violations.push(
          `${cardType} (${registryFile}): calls useCardLoadingState/useReportCardDataState without passing isDemoData`
        )
      }
    }

    expect(
      violations,
      `cards missing isDemoData wiring:\n  ${violations.join('\n  ')}`
    ).toEqual([])
  })

  it('every card using a useCached* hook references consecutiveFailures', () => {
    const violations: string[] = []

    for (const { cardType, registryFile, files } of cardSources) {
      const combined = files.map((file) => read(file)).join('\n')
      if (/useCached\w+/.test(combined) && !combined.includes('consecutiveFailures')) {
        violations.push(
          `${cardType} (${registryFile}): uses a useCached* hook but never references consecutiveFailures`
        )
      }
    }

    expect(
      violations,
      `cards missing consecutiveFailures forwarding:\n  ${violations.join('\n  ')}`
    ).toEqual([])
  })
})
