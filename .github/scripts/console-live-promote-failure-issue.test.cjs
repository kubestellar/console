const test = require('node:test')
const assert = require('node:assert/strict')
const run = require('./console-live-promote-failure-issue.cjs')
const { _test } = run

function classify(liveUiFailures, logText = '') {
  return _test.classifyFailure({
    failures: [],
    evidenceItems: [],
    liveUiFailures,
    logText,
  })
}

test('classifies dashboard mismatches before generic network failures', () => {
  assert.equal(classify({
    dashboardMismatches: [{
      field: 'dashboard-namespaces-total',
      expected: 16,
      actual: 0,
      route: '/',
    }],
    unexpectedNetworkResponses: ['GET /api/agent/auto-update/status 502'],
  }), 'dashboard-groundtruth-mismatch')
})

test('classifies API/UI mismatches as UI/API evidence', () => {
  assert.equal(classify({
    apiUiMismatches: [{
      route: '/deployments',
      field: 'deployments-total',
      expected: 4,
      actual: 0,
      reason: 'mismatch',
    }],
  }), 'ui-api-mismatch')
})

test('classifies route groundtruth field mismatches as UI/API evidence', () => {
  const failures = _test.liveFailuresFromRouteReports([{
    route: '/deployments',
    kind: 'groundtruth-fields',
    expected: {
      'deployments-total': 12,
      'deployments-available': 12,
    },
    actual: {
      'deployments-total': 0,
      'deployments-available': 0,
    },
    mismatches: [{
      route: '/deployments',
      field: 'deployments-total',
      expected: 12,
      actual: 0,
      reason: 'mismatch',
    }, {
      route: '/deployments',
      field: 'deployments-available',
      expected: 12,
      actual: 0,
      reason: 'mismatch',
    }],
  }])

  assert.equal(failures.dashboardMismatches.length, 0)
  assert.deepEqual(failures.apiUiMismatches.map((mismatch) => ({
    route: mismatch.route,
    field: mismatch.field,
    expected: mismatch.expected,
    actual: mismatch.actual,
    source: mismatch.source,
  })), [{
    route: '/deployments',
    field: 'deployments-total',
    expected: 12,
    actual: 0,
    source: 'kubernetes-groundtruth',
  }, {
    route: '/deployments',
    field: 'deployments-available',
    expected: 12,
    actual: 0,
    source: 'kubernetes-groundtruth',
  }])
  assert.equal(_test.classifyFailure({
    failures: [],
    evidenceItems: [],
    liveUiFailures: failures,
    logText: 'Error: live /deployments stats must match Kubernetes ground truth',
  }), 'ui-api-mismatch')
})

test('infers route stat mismatches without generic route-failure noise', () => {
  const failures = _test.inferLiveUiFailuresFromText([
    'Error: live /deployments stats must match Kubernetes ground truth',
    '@invariant:live-core-pages-render-real-data',
  ].join('\n'))

  assert.equal(failures.routeFailures.length, 0)
  assert.deepEqual(failures.apiUiMismatches, [{
    route: '/deployments',
    field: 'not parsed from log',
    expected: 'see evidence artifact',
    actual: 'see evidence artifact',
    source: 'log',
  }])
  assert.equal(_test.classifyFailure({
    failures: [],
    evidenceItems: [],
    liveUiFailures: failures,
    logText: '',
  }), 'ui-api-mismatch')
})

test('only browser failures receive the browser-matrix label', () => {
  assert.deepEqual(_test.labelsForFailureType('ui-api-mismatch'), [
    'console-live',
    'live-canary',
    'test-failure',
    'needs-fix',
  ])
  assert.deepEqual(_test.labelsForFailureType('safari-z-index'), [
    'console-live',
    'live-canary',
    'test-failure',
    'needs-fix',
    'browser-matrix',
  ])
  assert.deepEqual(_test.labelsForFailureType('auth-boundary'), [
    'console-live',
    'live-canary',
    'test-failure',
    'needs-fix',
  ])
})

test('classifies rate limits as live data loss', () => {
  assert.equal(classify({
    networkClassifications: [{
      classification: 'live-rate-limit-data-loss',
      status: 429,
      url: '/api/namespaces?cluster=live-cluster-1',
    }],
  }), 'live-rate-limit-data-loss')
})

test('classifies raw GET 429 API responses as live data loss', () => {
  assert.equal(classify({
    unexpectedNetworkResponses: [
      'GET 429 http://127.0.0.1:18080/api/mcp/clusters',
      'GET 401 http://127.0.0.1:18080/api/mcp/gpu-nodes/stream',
    ],
  }), 'live-rate-limit-data-loss')
})

test('does not let optional 429 responses mask dashboard mismatches', () => {
  assert.equal(classify({
    dashboardMismatches: [{
      field: 'dashboard-namespaces-total',
      expected: 16,
      actual: 0,
      route: '/',
    }],
    unexpectedNetworkResponses: [
      'GET 429 https://console-live.kubestellar.io/api/stellar/stream',
      'GET 429 https://console-live.kubestellar.io/api/agent/token',
    ],
  }), 'dashboard-groundtruth-mismatch')
})

test('classifies only optional 429 responses separately from core resource data loss', () => {
  assert.equal(classify({
    unexpectedNetworkResponses: [
      'GET 429 https://console-live.kubestellar.io/api/gitops/helm-releases',
      'GET 429 https://console-live.kubestellar.io/api/public/nightly-e2e/runs',
    ],
  }), 'optional-live-integration-unreachable')
})

test('does not merge websocket 429 text with later core API log lines', () => {
  assert.equal(classify({}, [
    "WebSocket connection to 'wss://console-live.kubestellar.io/ws' failed: Error during WebSocket handshake: Unexpected response code: 429",
    'Error: live /namespaces must render fully loaded live data state',
    'live-core-pages-render-real-data',
    'at helpers/liveSiteAssertions.ts:963',
    'const relatedEndpoint = "/api/mcp/nodes"',
  ].join('\n')), 'core-page-live-data-missing')
})

test('classifies structured rate limit evidence as live data loss', () => {
  assert.equal(_test.classifyFailure({
    failures: [],
    evidenceItems: [{
      network: {
        rateLimitEvents: [{
          method: 'GET',
          status: 429,
          url: 'http://127.0.0.1:18080/api/mcp/pods',
          retryAfter: '60',
        }],
      },
    }],
    liveUiFailures: {},
    logText: '',
  }), 'live-rate-limit-data-loss')
})

test('prioritizes rate-limit data loss over secondary text-collision evidence', () => {
  assert.equal(classify({
    textCollisions: [{
      first: 'Press Ctrl+K to search dashboards, cards, clusters, and more',
      second: 'This project is fully autonomous — maintained by AI agents.',
      ratio: 0.9,
    }],
    unexpectedNetworkResponses: [
      'GET 429 http://127.0.0.1:18080/api/mcp/clusters',
    ],
  }, 'Error: live UI visible text must not severely overlap'), 'live-rate-limit-data-loss')
})

test('does not let log-only rate-limit helper text mask UI overlap evidence', () => {
  assert.equal(classify({
    textCollisions: [{
      first: 'Unhealthy (',
      second: 'Backend unavailable',
      ratio: 0.59,
    }],
    networkClassifications: [],
  }, [
    'Error: live UI visible text must not severely overlap',
    'const rateLimitDataLoss = networkClassifications.filter(item => item.classification === "live-rate-limit-data-loss")',
    'if (response.status === 429) await retry("/api/mcp/nodes")',
  ].join('\n')), 'live-ui-overlap')
})

test('prioritizes dashboard mismatches over secondary text-collision evidence', () => {
  assert.equal(classify({
    textCollisions: [{
      first: 'An update is available - click here to see what is new',
      second: 'This project is fully autonomous - maintained by AI agents.',
      ratio: 0.9,
    }],
    dashboardMismatches: [{
      field: 'dashboard-namespaces-total',
      expected: 16,
      actual: null,
      route: '/',
    }],
  }, 'Error: live UI visible text must not severely overlap'), 'dashboard-groundtruth-mismatch')
})

test('classifies browser semantic field mismatches distinctly', () => {
  assert.equal(classify({
    browserMatrixFailures: [{
      classification: 'browser-semantic-field-mismatch',
      route: '/nodes',
      reason: 'route semantic fields do not match expected live data',
    }],
  }), 'browser-semantic-field-mismatch')
})

test('classifies macOS popup clipping distinctly', () => {
  assert.equal(classify({
    browserMatrixFailures: [{
      classification: 'macos-popup-clipped',
      browser: 'webkit',
      route: '/',
      control: 'user-menu',
      reason: 'popup extends outside viewport edges: right',
    }],
  }), 'macos-popup-clipped')
})

test('classifies macOS top-layer hiding distinctly', () => {
  assert.equal(classify({
    browserMatrixFailures: [{
      classification: 'macos-top-layer-hidden',
      browser: 'webkit',
      route: '/',
      control: 'alerts-popover',
      reason: 'popup did not become visible after the trigger was clicked',
    }],
  }), 'macos-top-layer-hidden')
})

test('classifies structured browser matrix canary setup failures', () => {
  assert.equal(classify({
    browserMatrixFailures: [{
      classification: 'canary-setup',
      route: '/namespaces',
      reason: 'canary route could not be reached through the private port-forward',
      error: 'page.goto: Could not connect to 127.0.0.1: Connection refused',
    }],
  }), 'canary-setup')
})

test('keeps canary setup as fallback when no parsed product evidence exists', () => {
  assert.equal(classify({}, 'canary browser matrix port-forward did not become healthy'), 'canary-setup')
})

test('classifies private canary CrashLoop rollout failures as setup failures', () => {
  assert.equal(classify({}, [
    'Deploy candidate to private canary',
    'Error: UPGRADE FAILED: context deadline exceeded',
    'Deployment kc-live-canary not ready. Available: 0/1',
    'pod/kc-live-canary-abc123 CrashLoopBackOff',
    'failed to prepare watcher runtime',
    'create watcher runtime info temp file: open data/kc-watcher-runtime-123: read-only file system',
    'cluster-dashboard-groundtruth-match',
  ].join('\n')), 'canary-setup')
})

test('classifies production rollout failures separately from setup and groundtruth', () => {
  assert.equal(classify({}, [
    'Deploy candidate to console-live',
    'helm upgrade --install kc-live ./deploy/helm/kubestellar-console --atomic --wait',
    'Error: UPGRADE FAILED: timed out waiting for the condition',
    'deployment kc-live not ready',
    'groundtruth mismatch summary was not produced because deployment failed',
  ].join('\n')), 'deployment-rollout')
})

test('classifies live PVC migration failures as production rollout even with canary diagnostics present', () => {
  assert.equal(classify({}, [
    'CANARY_RELEASE=kc-live-canary',
    'Private canary diagnostics were captured earlier in the run',
    'Deploy candidate to console-live',
    'Release "kc-live" failed: resource PersistentVolumeClaim/kubestellar-console-live/kc-live-kubestellar-console not ready',
    'status: Terminating, message: Resource scheduled for deletion',
    'context deadline exceeded',
    'job/kc-live-kubestellar-console-pvc-migration BackoffLimitExceeded',
  ].join('\n')), 'deployment-rollout')
})

// --- The #26085 pre-flight classification (issue #26110) -------------------
//
// The pre-flight step (PR #26090) fails fast BEFORE the helm upgrade with
// "RBAC escalation refusal will fail the live helm upgrade" - a phrase none
// of rolloutFailureType's symptom words matched ("will fail", not "upgrade
// failed"), so a pre-flight failure fell through the whole chain to the
// canary-setup fallback: a NEW tracker titled
// "[console-live][canary-blocked][canary-setup] private canary setup failed"
// instead of an append to the escalation tracker #21087
// ("[console-live][canary-blocked][deployment-rollout] console-live
// deployment rollout failed"), splitting one owner-parked cause across two
// issues and mislabeling a production RBAC escalation refusal as a
// private-canary setup problem.

test('classifies the #26085 pre-flight RBAC refusal as deployment-rollout (issue #26110)', () => {
  // The full workflow shape: the fallback failure object carries only the
  // exit-code line (logExcerpt drops the ::error:: line - it contains
  // "kubeconfig", which isSensitiveLogLine filters), so the classification
  // must come from logText.
  assert.equal(classify({}, [
    '##[error]Deploy kubeconfig identity (deployer) cannot patch clusterrole.rbac.authorization.k8s.io/kc-live-kubestellar-console: RBAC escalation refusal will fail the live helm upgrade (issue #26085). Grant the deployer SA every permission the chart ClusterRole grants on the live cluster.',
    '##[error]Process completed with exit code 1.',
  ].join('\n')), 'deployment-rollout')
})

test('classifies the pre-flight refusal from the log-text-only form (no structured failure object)', () => {
  // The shape the failure-issue script actually sees when no job-level
  // failure object parses: raw log text with the pre-flight error line.
  assert.equal(classify({}, [
    '2026-12-19T12:17:00.0000000Z ##[group]Run Pre-flight deployer RBAC escalation check',
    '2026-12-19T12:17:01.0000000Z ##[error]Deploy kubeconfig identity (live-deployer) cannot patch clusterrole.rbac.authorization.k8s.io/kc-live-kubestellar-console: RBAC escalation refusal will fail the live helm upgrade (issue #26085). Grant the deployer SA every permission the chart ClusterRole grants on the live cluster.',
    '2026-12-19T12:17:01.0000000Z ##[error]Process completed with exit code 1.',
  ].join('\n')), 'deployment-rollout')
})

test('does not fire the pre-flight arm for a private-canary-only log (issue #26110)', () => {
  // The scope discriminator: the chart's canary release renders no
  // ClusterRole, so the phrase cannot honestly appear in a canary-only
  // log - but a log that mentions the escalation phrase only as echoed
  // prose (a runbook quote, a passing reference) alongside real canary
  // setup symptoms must still classify by its symptoms. The arm keys on
  // the exact refusal phrase, not on "RBAC" or "escalation" alone.
  assert.equal(classify({}, [
    'Deploy candidate to private canary',
    'Error: UPGRADE FAILED: context deadline exceeded',
    'private canary port-forward did not become healthy',
    'note: the live pre-flight checks RBAC escalation separately',
  ].join('\n')), 'canary-setup')
})

test('keeps the mid-deploy WARN symptom classification working alongside the pre-flight arm (issue #26110)', () => {
  // The Dec 18 run (50294768415) classified as deployment-rollout only
  // because the failure happened mid-Helm-upgrade with the deploy step
  // name in the excerpt; that path must keep working with the new arm in
  // place (the arm runs ahead of the generic markers, not instead of them).
  assert.equal(classify({}, [
    'Deploy candidate to console-live',
    'level=WARN msg="upgrade failed" error="timed out waiting for the condition"',
  ].join('\n')), 'deployment-rollout')
})

test('classifies signed-session /api/me 401 as auth boundary before browser layout', () => {
  assert.equal(classify({
    browserMatrixFailures: [{
      classification: 'macos-popup-clipped',
      browser: 'webkit',
      route: '/',
      control: 'user-menu',
      reason: 'not reached because session setup failed',
    }],
  }, [
    'signed live canary cookie must validate against /api/me',
    'Expected: 200',
    'Received: 401',
  ].join('\n')), 'auth-boundary')
})

const AUTH_BOUNDARY_STEP_SCRIPT_LOG = [
  '2026-11-08T12:23:37.2740217Z ##[group]Run set -euo pipefail',
  '2026-11-08T12:23:37.2757344Z   api_code="$(curl -sS -o /dev/null -w \'%{http_code}\' "$LIVE_URL/api/me" || true)"',
  '2026-11-08T12:23:37.2759122Z   echo "Waiting for unauthenticated /api/me boundary; attempt $attempt got HTTP $api_code"',
  '2026-11-08T12:23:37.2760871Z   echo "::error::Unauthenticated /api/me returned HTTP $api_code, expected 401"',
  '2026-11-08T12:23:37.2761000Z env:',
  '2026-11-08T12:23:37.2761100Z   LIVE_URL: https://console-live.kubestellar.io',
  '2026-11-08T12:23:37.2761200Z ##[endgroup]',
]

test('ignores echoed step scripts and passing auth smoke titles when classifying core-page failures', () => {
  assert.equal(classify({}, [
    ...AUTH_BOUNDARY_STEP_SCRIPT_LOG,
    '2026-11-08T12:25:05.8311328Z   ✓  1 [semantic-groundtruth] › e2e/visual-login/semantic/live-production-smoke.spec.ts:20:1 › production live site keeps OAuth boundary intact @intensive @live-site @invariant:live-production-auth-boundary (1.8s)',
    '2026-11-08T12:25:10.0945161Z   ✓  2 [semantic-groundtruth] › e2e/visual-login/semantic/live-production-smoke.spec.ts:52:1 › production live signed session reaches dashboard @intensive @live-site @auth-session @invariant:live-production-auth-session (4.3s)',
    '2026-11-08T12:27:11.3293562Z   ✘   4 [semantic-groundtruth] › e2e/visual-login/semantic/live-core-pages.spec.ts:142:3 › live core page renders real data: pods @intensive @live-site @core-page @invariant:live-core-pages-render-real-data (37.9s)',
    '2026-11-08T12:27:11.3343466Z     Error: recognizable demo/dashboard content must be visible',
  ].join('\n')), 'core-page-live-data-missing')
})

test('still classifies an executed /api/me boundary failure as auth boundary', () => {
  assert.equal(classify({}, [
    ...AUTH_BOUNDARY_STEP_SCRIPT_LOG,
    '2026-11-08T12:23:38.0000000Z ##[error]Unauthenticated /api/me returned HTTP 200, expected 401',
  ].join('\n')), 'auth-boundary')
  assert.equal(classify({}, [
    '2026-11-08T12:25:05.8311328Z   ✘  1 [semantic-groundtruth] › e2e/visual-login/semantic/live-production-smoke.spec.ts:20:1 › production live site keeps OAuth boundary intact @intensive @live-site @invariant:live-production-auth-boundary (1.8s)',
  ].join('\n')), 'auth-boundary')
})

test('prioritizes canary setup over product-looking log noise', () => {
  assert.equal(classify({}, 'Candidate image is not available in GHCR: ghcr.io/kubestellar/console:missing\nGET 429 /api/mcp/pods'), 'canary-setup')
})

test('parses resolved candidate image before falling back to run SHA', () => {
  const imageState = _test.parseImageState('Resolved candidate image ghcr.io/kubestellar/console:main', {
    head_sha: 'abc123',
  })
  assert.equal(imageState.candidate, 'ghcr.io/kubestellar/console:main')
})

test('does not let unexecuted canary setup command text override parsed network evidence', () => {
  assert.equal(classify({
    unexpectedNetworkResponses: [
      'GET 401 http://127.0.0.1:18080/api/mcp/gpu-nodes/stream',
    ],
  }, [
    'echo "::error::Canary browser matrix port-forward did not become healthy"',
    'echo "::error::Candidate image is not available in GHCR: $candidate_image"',
  ].join('\n')), 'live-network-error')
})

test('selects an open matching issue before closed historical matches', () => {
  const marker = '<!-- console-live-promote-signature:abc123 -->'
  const title = '[console-live][canary-blocked][live-rate-limit-data-loss] route rate limited'
  const selected = _test.selectExistingIssue([
    { number: 10, state: 'closed', title, body: marker },
    { number: 11, state: 'open', title, body: 'same title, current issue' },
  ], marker, title)

  assert.equal(selected.existing.number, 11)
  assert.deepEqual(selected.openMatchingIssues.map((issue) => issue.number), [11])
})

test('selects a closed matching issue when no open issue exists', () => {
  const marker = '<!-- console-live-promote-signature:def456 -->'
  const title = '[console-live][browser-matrix][macos-popup-clipped] popup clipped'
  const selected = _test.selectExistingIssue([
    { number: 62, state: 'closed', title, body: marker },
  ], marker, title)

  assert.equal(selected.existing.number, 62)
  assert.equal(selected.existing.state, 'closed')
  assert.deepEqual(selected.openMatchingIssues, [])
})

function buildMockGithub(existingIssues) {
  const calls = { updates: [], comments: [], created: [] }
  const listJobsForWorkflowRun = async () => []
  const listWorkflowRunArtifacts = async () => []
  const listForRepo = async () => existingIssues
  const github = {
    request: async () => ({ data: '' }),
    paginate: async (method) => {
      if (method === listJobsForWorkflowRun) return []
      if (method === listWorkflowRunArtifacts) return []
      if (method === listForRepo) return existingIssues
      return []
    },
    rest: {
      repos: { get: async () => ({ data: { has_issues: true } }) },
      actions: {
        getWorkflowRun: async () => ({
          data: { name: 'Console Live Promote', conclusion: 'failure', html_url: 'https://example.invalid/run', head_sha: 'a'.repeat(40) },
        }),
        listJobsForWorkflowRun,
        listWorkflowRunArtifacts,
      },
      issues: {
        getLabel: async () => ({}),
        createLabel: async () => ({}),
        listForRepo,
        update: async (params) => { calls.updates.push(params) },
        createComment: async (params) => { calls.comments.push(params) },
        create: async (params) => { calls.created.push(params); return { data: { number: 999 } } },
      },
    },
  }
  return { github, calls }
}

test('reopens a closed matching issue instead of only commenting on recurrence', async () => {
  process.env.SOURCE_RUN_ID = '123456'
  process.env.ARTIFACT_ROOT = '/tmp/console-live-promote-test-artifacts-does-not-exist'
  const closedIssue = {
    number: 20594,
    state: 'closed',
    title: '[console-live][canary-blocked][canary-setup] private canary setup failed',
    body: 'historical closed issue',
  }
  const { github, calls } = buildMockGithub([closedIssue])
  const context = { repo: { owner: 'kubestellar', repo: 'console' }, serverUrl: 'https://github.com' }
  const core = { warning: () => {}, info: () => {} }

  await run({ github, context, core })

  assert.equal(calls.created.length, 0, 'should reuse the existing issue instead of creating a new one')
  const reopenUpdate = calls.updates.find((update) => update.issue_number === closedIssue.number)
  assert.ok(reopenUpdate, 'expected an issues.update call for the closed matching issue')
  assert.equal(reopenUpdate.state, 'open', 'a recurring failure must reopen the closed issue, not leave it closed')
  const recurrenceComment = calls.comments.find((comment) => comment.issue_number === closedIssue.number)
  assert.ok(recurrenceComment, 'expected a recurrence comment on the reopened issue')
})
