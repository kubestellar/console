/**
 * Shared scaffold for the startup-failure-patrol suite parts.
 *
 * The suite was one 2185-line file until console#25704 split it into
 * four parts (this repo's file-split rule: a split part of
 * name.test.mjs is name.<part>.test.mjs, so the .test. suffix stays
 * last). Everything two or more parts consume lives here, exactly as
 * it stood in the single file: the pinned clock, the repo paths, the
 * CLI spawn helper, and the range-keyed fake gh.
 *
 * This is NOT a suite: no test( blocks, and the name carries no
 * .test. segment, so neither node --test nor the wiring ratchet
 * collects it. Part files import it; nothing else does.
 */
import { spawnSync } from 'node:child_process'
import { writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = join(__dirname, '..', '..')
export const CLI = join(REPO_ROOT, 'scripts', 'startup-failure-patrol.mjs')

// The fixed clock every CLI case runs against (list-runs sections use
// 2026-12-08, the policy-cutoff sections pin their own 2026-12-10).
export const NOW = new Date('2026-12-08T12:00:00Z')

export function runCli(args, env, stdin = '') {
  const res = spawnSync('node', [CLI, ...args], {
    encoding: 'utf8',
    input: stdin,
    env: { ...process.env, ...env },
  })
  return { code: res.status, out: (res.stdout || '') + (res.stderr || '') }
}

/**
 * The fake gh: one scripted page per call, keyed by the URL's own
 * `&page=N` parameter AND (when an entry pins one) its `created=`
 * range (each execFileSync call is a fresh process, so an in-script
 * counter cannot persist across calls).
 *
 * Why key on the created range as well as the page number: the slice
 * walk issues the SAME page numbers against DIFFERENT created ranges
 * (every slice has a page 1), so a page-number-only key cannot give
 * two slices different fixtures, and a regression in the slice ranges
 * themselves (overlapping or dropped seconds, a slice count that no
 * longer covers the window) still passes - the fixture cannot
 * falsify the walk's slicing. Keying on both makes a wrong range an
 * unserved request (a failed query), which the CLI turns into a red
 * test instead of a silent pass.
 *
 * `pages` entries are either a string (served at the NEXT page
 * number - 1, 2, 3, ... in list order, any range: the whole-window
 * probe and the page-walk cases, whose ranges the test does not need
 * to distinguish) or a `{page, range, body}` object pinning its own
 * page number and a `range` substring the requested URL must carry
 * (the created=A..B slice bounds). The list is scanned in order and
 * the first entry whose page number matches AND whose pinned range
 * (when set) matches serves the request.
 *
 * A request beyond the scripted pages fails so a query-shape change
 * in the CLI is caught as a failed query, not silently satisfied.
 * The Actions-policy endpoints (`.../actions/policies` and
 * `.../actions/policies/<id>`) are served from `policy` so every
 * list-runs case exercises the real cutoff lookup rather than a
 * fallback: the default policy allows pull_request_target from
 * 2026-01-01, older than every run fixture, so untouched cases keep
 * their full windows. A case that pins an activation instant passes its
 * own `policy`; `policy: null` makes the lookup fail so the
 * POLICY_CUTOFF / default fallback is exercised.
 * @param {string} dir
 * @param {Array<string|{page: number, range: string, body: string}>} pages
 * @param {{created_at?: string, allow?: boolean, enforcement?: string}|null} [policy]
 */
export function makeFakeGh(dir, pages, policy = undefined) {
  const gh = join(dir, 'gh')
  // Normalize to {page, range, body}: a bare string takes the next
  // sequential page number (the pre-range fixture's shape).
  let seq = 0
  const entries = pages.map((entry) => {
    if (typeof entry === 'string') {
      seq += 1
      return { page: seq, range: null, body: entry }
    }
    return entry
  })
  for (let i = 0; i < entries.length; i++) {
    writeFileSync(join(dir, 'page-' + i), entries[i].body)
  }
  // A flat if-chain, scanned in order: the first entry whose page
  // number matches AND whose pinned created range (when set) is a
  // substring of the requested URL serves the request. bash's `case`
  // cannot sit inside `[ ... ]`, so both the page comparison and the
  // range glob run inside one [[ ... ]] compound. Range-pinned arms are
  // emitted FIRST: the whole-window probe and the slice walk both
  // request page 1, and an unpinned page-1 arm would otherwise shadow
  // every slice's own page 1.
  const ordered = [
    ...entries.filter((entry) => entry.range !== null),
    ...entries.filter((entry) => entry.range === null),
  ]
  const arms = ordered
    .map((entry) => {
      const file = join(dir, 'page-' + entries.indexOf(entry))
      const rangeGuard = entry.range === null ? '' : ` && "$arg" == *"${entry.range}"*`
      return `      if [[ "$page" -eq ${entry.page}${rangeGuard} ]]; then cat "${file}"; exit 0; fi`
    })
    .join('\n')
  // The policy fixtures: a list response pointing at policy id 28092
  // and that policy's detail. `policy` null = the lookup must fail
  // (the fake gh exits 1 on the policies path) so the fallback arms are
  // reachable.
  const policyFixture =
    policy === null
      ? null
      : {
          created_at: (policy && policy.created_at) || '2026-01-01T00:00:00Z',
          allow: policy === undefined || policy.allow !== false,
          enforcement: (policy && policy.enforcement) || 'active',
        }
  const policyArms = policyFixture
    ? [
        '    repos/*/actions/policies/*)',
        `      cat "${join(dir, 'policy-detail')}"; exit 0 ;;`,
        '    repos/*/actions/policies)',
        `      cat "${join(dir, 'policy-list')}"; exit 0 ;;`,
      ]
    : [
        '    repos/*/actions/policies*)',
        '      echo "fake gh: policy lookup unavailable" >&2',
        '      exit 1 ;;',
      ]
  if (policyFixture) {
    writeFileSync(
      join(dir, 'policy-list'),
      JSON.stringify({
        total_count: 1,
        policies: [{ id: 28092, created_at: policyFixture.created_at, enforcement: policyFixture.enforcement }],
      }),
    )
    writeFileSync(
      join(dir, 'policy-detail'),
      JSON.stringify({
        id: 28092,
        created_at: policyFixture.created_at,
        enforcement: policyFixture.enforcement,
        rules: [
          {
            type: 'restrict_action_events',
            parameters: {
              allowed_events: policyFixture.allow
                ? ['issues', 'pull_request_target', 'workflow_dispatch']
                : ['issues', 'workflow_dispatch'],
            },
          },
        ],
      }),
    )
  }
  writeFileSync(
    gh,
    [
      '#!/bin/bash',
      'set -u',
      'for arg in "$@"; do',
      '  case "$arg" in',
      ...policyArms,
      '    repos/*/actions/runs*)',
      '      page=1',
      '      case "$arg" in',
      '        *"&page="*) page="${arg##*&page=}"; page="${page%%&*}";;',
      '      esac',
      arms,
      '      echo "fake gh: unexpected page request (page=$page arg=$arg)" >&2',
      '      exit 1',
      '      ;;',
      '  esac',
      'done',
      'echo "fake gh: unexpected invocation: $*" >&2',
      'exit 1',
      '',
    ].join('\n'),
  )
  chmodSync(gh, 0o755)
  return { gh }
}
