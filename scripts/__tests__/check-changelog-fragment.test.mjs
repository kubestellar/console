/**
 * Unit tests for scripts/check-changelog-fragment.mjs (issue #25772).
 *
 * Runner: node --test scripts/__tests__/check-changelog-fragment.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkChangedFiles } from '../check-changelog-fragment.mjs'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const SCRIPT_PATH = join(SCRIPT_DIR, '..', 'check-changelog-fragment.mjs')

test('fails when docs/integrations/ is modified without a fragment (#25760 shape)', () => {
  const res = checkChangedFiles(['docs/integrations/kyverno.md'])
  assert.equal(res.ok, false)
  assert.deepEqual(res.matchedUserFacing, ['docs/integrations/kyverno.md'])
})

test('fails when web/src/, pkg/, cmd/, or docs/components/ is modified without a fragment', () => {
  for (const file of [
    'web/src/components/cards/GPUInventory.tsx',
    'pkg/api/handlers/pods.go',
    'cmd/kc-agent/main.go',
    'docs/components/GPUInventory.md',
  ]) {
    const res = checkChangedFiles([file])
    assert.equal(res.ok, false, `expected failure for ${file}`)
  }
})

test('passes when a valid changelog.d/<category>-<slug>.md fragment accompanies user-facing changes', () => {
  const res = checkChangedFiles([
    'docs/integrations/kyverno.md',
    'changelog.d/added-kyverno-guide.md',
  ])
  assert.equal(res.ok, true)
  assert.deepEqual(res.fragments, ['changelog.d/added-kyverno-guide.md'])
})

test('changelog.d/README.md alone does not satisfy the fragment requirement', () => {
  const res = checkChangedFiles([
    'web/src/App.tsx',
    'changelog.d/README.md',
  ])
  assert.equal(res.ok, false)
})

test('unknown changelog.d prefix does not satisfy the fragment requirement', () => {
  const res = checkChangedFiles([
    'web/src/App.tsx',
    'changelog.d/misc-x.md',
  ])
  assert.equal(res.ok, false)
})

test('passes without a fragment for exempt chore and workflow-only changes', () => {
  assert.equal(checkChangedFiles(['.github/auto-qa-tuning.json']).ok, true)
  assert.equal(checkChangedFiles(['.github/workflows/pre-merge-gate.yml']).ok, true)
  assert.equal(checkChangedFiles(['scripts/assemble-changelog.mjs']).ok, true)
})

test('passes when web/src snapshot baselines are the only user-facing touch (#25847 shape)', () => {
  const res = checkChangedFiles([
    'web/package.json',
    'web/package-lock.json',
    'web/src/components/cards/__snapshots__/DrasiTopology.test.tsx.snap',
    'web/src/components/cards/__snapshots__/EPPHealth.test.tsx.snap',
    'web/src/components/cards/__snapshots__/Kubectl.test.tsx.snap',
  ])
  assert.equal(res.ok, true)
  assert.deepEqual(res.matchedUserFacing, [])
})

test('snapshot refresh alone under web/src does not satisfy a fragment owed by other user-facing files', () => {
  const res = checkChangedFiles([
    'web/src/components/cards/GPUNamespaceAllocations.tsx',
    'web/src/components/cards/__snapshots__/Kubectl.test.tsx.snap',
  ])
  assert.equal(res.ok, false)
  assert.deepEqual(res.matchedUserFacing, ['web/src/components/cards/GPUNamespaceAllocations.tsx'])
})

test('CLI exits 1 on stdin without fragment and 0 with fragment', () => {
  let code = 0
  let stderr = ''
  try {
    execFileSync('node', [SCRIPT_PATH], {
      input: 'docs/integrations/kyverno.md\n',
      encoding: 'utf8',
      stdio: 'pipe',
    })
  } catch (err) {
    code = err.status
    stderr = err.stderr
  }
  assert.equal(code, 1)
  assert.match(stderr, /docs\/integrations\/kyverno\.md/)

  execFileSync('node', [SCRIPT_PATH], {
    input: 'docs/integrations/kyverno.md\nchangelog.d/added-kyverno.md\n',
    encoding: 'utf8',
    stdio: 'pipe',
  })
})
