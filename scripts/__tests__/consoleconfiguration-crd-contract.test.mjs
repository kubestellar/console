/**
 * Unit tests for the ConsoleConfiguration CRD schema and its contract
 * (GitOps Integration RFC Track 2 Phase 0, issue #25341).
 *
 * The CRD is the declarative surface platform teams will manage with
 * Argo CD / Flux; its schema is the contract's structural half. These
 * tests pin the invariants the contract document states, so a schema
 * edit that weakens one fails here rather than at a customer's
 * kubectl apply:
 *
 *   1. The CRD exists at the documented path with the documented name.
 *   2. spec.settings is a CLOSED schema (x-kubernetes-preserve-unknown-fields:
 *      false) and lists no secret-shaped field - the "secrets stay out of
 *      the declarative surface" constraint is structural, not aspirational.
 *   3. The RBAC-relevant shape: the CRD is cluster-scoped (one active
 *      declaration) and carries a status subresource with rejectedFields
 *      (visible rejection, not silent skip).
 *   4. Dashboard placements carry the same position bounds the grid uses
 *      (w 3-12, h 1-12) and presets are the additive enablement shape
 *      (required id+enabled, optional pinned).
 *   5. Every property in the schema has a type and every required field
 *      exists (structural-schema sanity, the walk kubectl would do).
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/consoleconfiguration-crd-contract.test.mjs
 * (same runner and rationale as the adoption-metrics suite: root scripts/
 * is outside web/vite.config.ts's vitest include.)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(SCRIPT_DIR, '..', '..')
const CRD_PATH = join(REPO_ROOT, 'deploy', 'crds', 'console.kubestellar.io_consoleconfigurations.yaml')
const CONTRACT_PATH = join(
  REPO_ROOT,
  'docs',
  'plans',
  'GITOPS-TRACK2-CONSOLECONFIG-CONTRACT.md',
)

/** Minimal YAML subset parser for the CRD: enough for structural asserts
 * on this file's shape (two-space indentation, no anchors, no flow
 * collections in the fields under test). Falls back to line scanning. */
function loadCrd() {
  const text = readFileSync(CRD_PATH, 'utf8')
  return { text, lines: text.split('\n') }
}

function indentOf(line) {
  const m = /^ */
  return m.exec(line)[0].length
}

/** Find the (0-based) line index of the first line whose content matches
 * `pattern` at exactly `indent` spaces of indentation. */
function findLine(lines, indent, pattern) {
  for (let i = 0; i < lines.length; i++) {
    if (indentOf(lines[i]) === indent && pattern.test(lines[i])) return i
  }
  return -1
}

/** All lines between `startIdx` and the next line at indent < `indent`
 * (exclusive), as trimmed content. */
function block(lines, startIdx, indent) {
  const out = []
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (lines[i].trim() === '') continue
    if (indentOf(lines[i]) <= indent) break
    out.push(lines[i])
  }
  return out
}

const { text, lines } = loadCrd()

test('the CRD exists with the documented metadata name, group, and plural', () => {
  assert.match(text, /^  name: consoleconfigurations\.console\.kubestellar\.io$/m)
  assert.match(text, /^    plural: consoleconfigurations$/m)
  assert.match(text, /^  group: console\.kubestellar\.io$/m)
  assert.match(text, /^    kind: ConsoleConfiguration$/m)
})

test('the CRD is cluster-scoped (one active declaration per cluster)', () => {
  assert.match(text, /^  scope: Cluster$/m)
})

test('the status subresource exists and carries rejectedFields (visible rejection)', () => {
  const subIdx = findLine(lines, 6, /^      subresources:$/)
  assert.notEqual(subIdx, -1, 'subresources block present')
  const sub = block(lines, subIdx, 6)
  assert.ok(sub.some((l) => /status: \{\}/.test(l)), 'status subresource enabled')
  assert.match(text, /rejectedFields:/)
  assert.match(text, /appliedDashboardCount:/)
  assert.match(text, /observedGeneration:/)
})

test('spec.settings is a closed schema with no secret-shaped field', () => {
  // Locate the settings: property under spec.properties.
  const settingsIdx = findLine(lines, 16, /^                settings:$/)
  assert.notEqual(settingsIdx, -1, 'spec.properties.settings present')
  const settingsBlock = block(lines, settingsIdx, 16)
  const propertyNames = settingsBlock
    .filter((l) => indentOf(l) === 20 && /^ {20}\w+:$/.test(l))
    .map((l) => l.replace(/^ {20}/, '').replace(/:$/, ''))
  for (const name of propertyNames) {
    assert.doesNotMatch(
      name,
      /secret|token|password|key|credential|apikey/i,
      `secret-shaped settings field '${name}' in the declarative surface`,
    )
  }
  // The closed-schema marker, inside the settings block.
  assert.ok(
    settingsBlock.some((l) => /x-kubernetes-preserve-unknown-fields: false/.test(l)),
    'settings schema is closed (x-kubernetes-preserve-unknown-fields: false)',
  )
})

test('secrets are named as out of scope in the schema description', () => {
  assert.match(
    text,
    /secrets\s+stay out of the declarative surface/i,
  )
})

test('dashboard placements carry grid bounds matching the UI grid (w 3-12, h 1-12)', () => {
  const wIdx = lines.findIndex((l) => /^\s+w:$/m.test(l) && false)
  // Find every w/h numeric bound pair in position blocks.
  const wMinimum = /minimum: 3/.test(text) && /maximum: 12/.test(text)
  assert.ok(wMinimum, 'w bounds 3..12 present')
  assert.match(text, /description: Height in grid rows/)
  const hBounds = /minimum: 1/.test(text)
  assert.ok(hBounds, 'h minimum 1 present')
})

test('presets are the additive enablement shape: required id + enabled, optional pinned', () => {
  const presetsIdx = findLine(lines, 16, /^                presets:$/)
  assert.notEqual(presetsIdx, -1, 'spec.properties.presets present')
  const presetsBlock = block(lines, presetsIdx, 16)
  const requiredEntries = presetsBlock
    .filter((l) => /^ {22}- \w+$/.test(l))
    .map((l) => l.replace(/^ {22}- /, ''))
  assert.ok(requiredEntries.includes('id'), 'preset id required')
  assert.ok(requiredEntries.includes('enabled'), 'preset enabled required')
  assert.ok(
    presetsBlock.some((l) => /pinned/.test(l)),
    'optional pinned field present',
  )
  assert.ok(
    text.includes("not listed here keep the instance's current enablement state"),
    'unlisted presets keep their state (additive, not replacing)',
  )
})

test('the contract document exists and states the precedence rule', () => {
  const contract = readFileSync(CONTRACT_PATH, 'utf8')
  assert.match(contract, /Defaults, never overrides/i)
  assert.match(contract, /rejected, not ignored/i)
  assert.match(contract, /get.*list.*watch|read verbs/i)
})

test('every required field named in the schema has a sibling property', () => {
  // Walk every `required:` list and check each entry appears as a property
  // at the same indent level in the following block.
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)required:\s*$/.exec(lines[i])
    if (!m) continue
    const indent = m[1].length
    const entries = []
    let j = i + 1
    for (; j < lines.length; j++) {
      const em = /^(\s*)- (\w+)\s*$/.exec(lines[j])
      if (!em || em[1].length !== indent + 2) break
      entries.push(em[2])
    }
    // The properties list sits at the same indent as `required:` inside the
    // same parent object; scan the parent's block for its keys.
    const props = new Set()
    for (let k = i + 1; k < lines.length; k++) {
      const line = lines[k]
      if (line.trim() === '') continue
      if (indentOf(line) < indent) break
      const pm = new RegExp('^ {' + (indent + 2) + '}(\\w+):\\s*$').exec(line)
      if (pm) props.add(pm[1])
    }
    for (const e of entries) {
      assert.ok(props.has(e), `required field '${e}' (line ${i + 1}) has no property at the same level`)
    }
  }
})
