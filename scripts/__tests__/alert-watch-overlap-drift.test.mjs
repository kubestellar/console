/**
 * Alert watch-overlap drift tests (issue #26511).
 *
 * One failed run of a workflow watched by BOTH the catch-all
 * (Open Issue on Workflow Failure, workflow-failure-issue.yml) and an
 * evidence-classified alert (console-live-promote-failure-issue.yml)
 * files two trackers one second apart: the evidence-free catch-all
 * copy lands beside the classified one (#26505 beside #26506, run
 * 51873535056; the same double-file as #25151 and #26330 before it).
 * The classified alert has covered "Console Live macOS Canary" since
 * #20251 (2026-07-07); the catch-all entry was added by #23524
 * (2026-09-17) without checking for the overlap, and every macOS
 * canary failure since has been eligible for both.
 *
 * This suite pins the exclusion both directions, so the fix cannot
 * rot silently in either:
 *
 *   1. A workflow the classified alert watches must NOT be on the
 *      catch-all's watch list (the double-file class).
 *   2. A workflow dropped from the catch-all must keep an exclusion
 *      NOTE naming why, so the next editor cannot "clean up" the
 *      missing entry as an accident and re-add it.
 *   3. The classified alert must keep watching every workflow this
 *      suite records as excluded from the catch-all - a workflow that
 *      loses BOTH alerts loses alerting entirely (the reverse
 *      direction: a workflow with no classified alert losing
 *      catch-all coverage).
 *
 * Pure filesystem reads: no network, no GitHub API, no workflow runs.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/alert-watch-overlap-drift.test.mjs
 * (the root scripts/ tree is outside web/vite.config.ts's vitest
 * include, the same constraint the neighboring node --test suites
 * document.)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(__dirname, '..', '..')
const CATCH_ALL = join(REPO_ROOT, '.github', 'workflows', 'workflow-failure-issue.yml')
const CLASSIFIED = join(REPO_ROOT, '.github', 'workflows', 'console-live-promote-failure-issue.yml')

/** The workflows the classified alert owns (its workflow_run list). */
function classifiedWorkflows() {
  const text = readFileSync(CLASSIFIED, 'utf-8')
  const match = text.match(/workflows:\n((?:\s+-\s+.+\n)+)/)
  assert.ok(match, 'console-live-promote-failure-issue.yml must carry a workflow_run workflows: list')
  return match[1]
    .split('\n')
    .map(line => (line.match(/^\s+-\s+(?:["']?)([^"'\n]+?)(?:["']?)\s*$/) || [])[1])
    .filter(name => Boolean(name))
}

/** The workflows the catch-all watch list names as active entries. */
function catchAllEntries() {
  const text = readFileSync(CATCH_ALL, 'utf-8')
  const match = text.match(/workflows:\n([\s\S]*?)\n\s+types:/)
  assert.ok(match, 'workflow-failure-issue.yml must carry a workflow_run workflows: list followed by types:')
  return {
    text,
    names: match[1]
      .split('\n')
      .map(line => (line.match(/^\s+-\s+["'](.+)["']\s*$/) || [])[1])
      .filter(name => Boolean(name)),
  }
}

test('every workflow the classified alert watches is excluded from the catch-all (no double-file pairs)', () => {
  const classified = classifiedWorkflows()
  assert.ok(classified.length > 0, 'the classified alert watch list must not be empty')
  const { names, text } = catchAllEntries()
  for (const workflow of classified) {
    assert.ok(
      !names.includes(workflow),
      `"${workflow}" is watched by console-live-promote-failure-issue.yml (the evidence-classified alert) ` +
      `and must not also be on workflow-failure-issue.yml's catch-all list: one failed run files two ` +
      `trackers (#26505 beside #26506, the #26511 double-file class). Remove the catch-all entry and ` +
      `add an exclusion NOTE naming the classified alert.`,
    )
  }
  // The NOTE itself must exist for the exclusion, not just the missing
  // entry: a reader diffing the list against the classified alert needs
  // the reason inline or the entry comes back as a "fix".
  assert.ok(
    /# NOTE: "Console Live macOS Canary" excluded/.test(text),
    'workflow-failure-issue.yml must carry the exclusion NOTE for "Console Live macOS Canary" naming the classified alert',
  )
})

test('the classified alert still watches every workflow excluded from the catch-all (no alerting hole)', () => {
  // The reverse direction: the exclusion is only sound while the
  // classified alert keeps the workflow. If the classified alert drops
  // "Console Live macOS Canary", the catch-all exclusion note below
  // becomes a hole - a failed canary files nothing at all.
  const classified = classifiedWorkflows()
  const excluded = ['Console Live macOS Canary']
  for (const workflow of excluded) {
    assert.ok(
      classified.includes(workflow),
      `"${workflow}" is excluded from workflow-failure-issue.yml's catch-all; ` +
      `console-live-promote-failure-issue.yml must keep watching it or the workflow has NO alert layer ` +
      `(update this suite's excluded list when the classified alert legitimately changes scope)`,
    )
  }
})

test('the exclusion NOTE names the double-file class and the classified alert', () => {
  const { text } = catchAllEntries()
  assert.match(text, /classified with evidence by console-live-promote-failure-issue\.yml/)
  assert.match(text, /#26506\/#26505 double-file class/)
})
