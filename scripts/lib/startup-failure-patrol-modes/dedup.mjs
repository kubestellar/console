/**
 * startup-failure-patrol-modes/dedup.mjs
 *
 * The dedup family of the patrol CLI's modes (issue #25830, the
 * entry-script split): the `select-tracker` handler (issue #25598,
 * the accepted console-marketplace#1245 class, console instance) -
 * the extracted search-then-reduce block the five alerting workflow
 * sites each pasted inline, as one CLI mode. The handler carries the
 * exact body it had in the entry script's switch arm - moved
 * verbatim, no behaviour change.
 */

import { execFileSync } from 'node:child_process'
import {
  parseSelectResult,
  buildSelectArgv,
  MAX_BUFFER_BYTES,
  DEFAULT_TRACKER_LABEL,
} from '../startup-failure-patrol.mjs'
import { requireEnv } from './env.mjs'

/**
 * The `select-tracker` mode handler: the dedup-selection leg.
 * @param {string} mode
 * @param {object} env
 * @param {object} stdout
 * @returns {number}
 */
export function runSelectTracker(mode, env, stdout) {
  // The extracted dedup selection (issue #25598, the accepted
  // console-marketplace#1245 class, console instance): the five
  // alerting workflow sites each pasted the same search-then-select
  // block inline; this mode is that block, once. Number on stdout,
  // the multi-match warning on stderr, exit 1 on a dead query or
  // an unparseable result so a broken dedup never reads as
  // no-open-issue. The workflow sites collapse to one invocation
  // each plus their own exists/issue_number handling.
  const repository = requireEnv('REPOSITORY', env)
  const searchTitle = requireEnv('SEARCH_TITLE', env)
  const label = env.LABEL || DEFAULT_TRACKER_LABEL
  const ghBin = env.GH || 'gh'
  // DEDUP_RUNBOOK_URL rides the environment (not the jq string) so
  // the warning's runbook citation stays testable and the jq
  // program itself stays a constant; the workflows pass the
  // scheduled-workflow-alert-gap-remaining runbook (this repo's
  // flap-adjacent alert-gap home; the marketplace sibling cites
  // its own scheduled-scan-alert-gap.md).
  const argv = buildSelectArgv(repository, searchTitle, label)
  const envWithRunbook = {
    ...env,
    SEARCH_TITLE: searchTitle,
    DEDUP_RUNBOOK_URL:
      env.DEDUP_RUNBOOK_URL ||
      'docs/runbooks/scheduled-workflow-alert-gap-remaining.md',
}
let result
try {
  result = execFileSync(ghBin, argv, {
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER_BYTES,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: envWithRunbook,
  })
} catch (err) {
  process.stderr.write(
    `startup-failure-patrol.mjs: select-tracker: gh issue list failed for repo=${repository} title="${searchTitle}": ${err.message}\n`,
  )
  process.exit(1)
}
const { number, warning } = parseSelectResult(result)
if (number === null) {
  process.stderr.write(
    `startup-failure-patrol.mjs: select-tracker: unparseable gh issue list result for repo=${repository} title="${searchTitle}": ${JSON.stringify(result)}\n`,
  )
  process.exit(1)
}
if (warning !== null) {
  process.stderr.write(`${warning.replace(/^::warning::/, '')}\n`)
}
if (number !== '') {
  stdout.write(`${number}\n`)
}
return 0}
