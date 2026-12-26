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
  // Availability recurrences get their own tracker (not #20594), so the
  // label set must stay identical to the default set: no auth-boundary
  // association and no browser-matrix association.
  assert.deepEqual(_test.labelsForFailureType('live-site-unavailable'), [
    'console-live',
    'live-canary',
    'test-failure',
    'needs-fix',
  ])
})

test('hasLiveSiteUnavailableFailure matches 5xx poll shapes only', () => {
  assert.equal(_test.hasLiveSiteUnavailableFailure([
    'Error: signed live canary cookie must validate against /api/me before dashboard navigation',
    'Expected: 200',
    'Received: 503',
  ].join('\n')), true)
  assert.equal(_test.hasLiveSiteUnavailableFailure([
    'Error: signed live canary cookie must validate against /api/me before dashboard navigation',
    'Expected: 200',
    'Received: 401',
  ].join('\n')), false)
  // A 5xx that is not an authenticated poll expectation (e.g. an optional
  // integration probe) is left to the existing buckets.
  assert.equal(_test.hasLiveSiteUnavailableFailure('GET /api/agent/auto-update/status 502'), false)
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

// The deployer RBAC escalation pre-flight (#26085) fails before any Helm
// command runs, so its log carries none of the upgrade/timeout symptom words
// the rollout arms above key on: one ::error:: line saying "RBAC escalation
// refusal will fail the live helm upgrade". Without the dedicated arm it fell
// through to the canary-setup fallback, whose different title and signature
// filed a NEW "private canary setup failed" tracker instead of appending to
// the existing deployment-rollout tracker (#21087) - splitting the
// recurrence history of one owner-parked cause across two issues (#26108).
// These use the same fallback-failure-object shape the workflow builds when
// no results.json artifacts exist (the deploy step never ran).
test('classifies the deployer RBAC escalation pre-flight failure as production rollout', () => {
  const logText = [
    '2026-12-19T12:25:30.0000000Z ##[group]Run set -euo pipefail',
    '2026-12-19T12:25:30.0000000Z target=clusterrole.rbac.authorization.k8s.io/kc-live-kubestellar-console',
    '2026-12-19T12:25:31.0000000Z ##[error]Deploy kubeconfig identity (system:serviceaccount:kubestellar-console-live:console-live-deployer) cannot patch clusterrole.rbac.authorization.k8s.io/kc-live-kubestellar-console: RBAC escalation refusal will fail the live helm upgrade (issue #26085). Grant the deployer SA every permission the chart ClusterRole grants on the live cluster.',
    '2026-12-19T12:25:31.0000000Z ##[error]Process completed with exit code 1.',
  ].join('\n')
  assert.equal(_test.classifyFailure({
    failures: [{
      sourceFile: 'workflow logs',
      specPath: 'not parsed',
      title: 'Console Live Promote failed',
      project: 'not parsed',
      status: 'failed',
      retry: 0,
      // logExcerpt filters the ::error:: line itself (isSensitiveLogLine
      // drops any line containing "kubeconfig"), so the fallback failure
      // object's error carries only the bare exit-code line. The logText is
      // what must carry the classification.
      error: '2026-12-19T12:25:31.0000000Z ##[error]Process completed with exit code 1.',
      attachments: [],
    }],
    evidenceItems: [],
    liveUiFailures: {
      forbiddenMatches: [], warningBadges: [], textCollisions: [],
      unexpectedNetworkResponses: [], unexpectedRequestFailures: [],
      dashboardMismatches: [], routeFailures: [], apiUiMismatches: [],
      interactiveFailures: [], fixtureMismatches: [],
      browserMatrixFailures: [], networkClassifications: [],
    },
    logText,
  }), 'deployment-rollout')
})

test('classifies the deployer RBAC escalation pre-flight failure from log text alone', () => {
  assert.equal(classify({}, [
    '2026-12-19T12:25:31.0000000Z ##[error]Deploy kubeconfig identity (deployer) cannot patch clusterrole.rbac.authorization.k8s.io/kc-live-kubestellar-console: RBAC escalation refusal will fail the live helm upgrade (issue #26085). Grant the deployer SA every permission the chart ClusterRole grants on the live cluster.',
    '2026-12-19T12:25:31.0000000Z ##[error]Process completed with exit code 1.',
  ].join('\n')), 'deployment-rollout')
})

// The pre-flight's per-rule sweep shape (#26172): PR #26150 replaced the
// single can-i patch predicate with a sweep over every rendered ClusterRole
// rule, so while #26085's owner grant is pending the sweep fails fast with
// "holds the patch verb ... but NOT every rule the chart's ClusterRole
// grants". That wording matches neither the original pre-flight phrase nor
// the "upgrade failed" symptom arm, so without this arm it fell through to
// the canary-setup fallback and filed a new tracker instead of appending
// to the deployment-rollout history (the #26110 split-history class).
test('classifies the per-rule sweep pre-flight failure from log text alone', () => {
  assert.equal(classify({}, [
    '2026-12-20T12:24:00.0000000Z ##[error]Deploy kubeconfig identity (system:serviceaccount:kubestellar-console-live:console-live-deployer) holds the patch verb on clusterrole.rbac.authorization.k8s.io/kc-live-kubestellar-console but NOT every rule the chart\'s ClusterRole grants; the RBAC escalation guard will refuse the upgrade (run 50486883293 shape, #26147). Missing permissions:',
    '2026-12-20T12:24:00.0000000Z get limitranges.core',
    '2026-12-20T12:24:00.0500000Z Grant the deployer SA every permission the chart ClusterRole grants on the live cluster (issue #26085 Option A).',
    '2026-12-20T12:24:00.1000000Z ##[error]Process completed with exit code 1.',
  ].join('\n')), 'deployment-rollout')
})

// The sweep's ::error:: line names "Deploy kubeconfig identity", which the
// excerpt's sensitive-word filter (KUBECONFIG) drops, so the cause must be
// pinned in through the guidance line the sweep prints after the missing
// set ("Grant the deployer SA every permission ..."), which survives the
// filter and carries the fix pointer. The browser-matrix line at the top
// matters: without the pinned cause arm, the primary patterns match it and
// the excerpt for this job shows only its window, losing the sweep lines
// entirely (the fallback never runs once primary matched).
test('log excerpt carries the per-rule sweep cause through the grant line', () => {
  const lines = [
    '2026-12-20T12:20:00.0000000Z browser matrix data {"first": "value"}',
  ]
  for (let index = 0; index < 30; index += 1) {
    lines.push(`2026-12-20T12:23:00.0000000Z earlier step output line ${index}`)
  }
  lines.push('2026-12-20T12:24:00.0000000Z ##[error]Deploy kubeconfig identity (system:serviceaccount:kubestellar-console-live:console-live-deployer) holds the patch verb on clusterrole.rbac.authorization.k8s.io/kc-live-kubestellar-console but NOT every rule the chart\'s ClusterRole grants; the RBAC escalation guard will refuse the upgrade (run 50486883293 shape, #26147). Missing permissions:')
  lines.push('2026-12-20T12:24:00.0000000Z get limitranges.core')
  lines.push('2026-12-20T12:24:00.0500000Z Grant the deployer SA every permission the chart ClusterRole grants on the live cluster (issue #26085 Option A).')
  lines.push('2026-12-20T12:24:00.1000000Z ##[error]Process completed with exit code 1.')
  const excerpt = _test.logExcerpt([{ job: 'Deploy Console Live Then Test', text: lines.join('\n') }])
  assert.ok(
    excerpt.includes('Grant the deployer SA every permission the chart ClusterRole grants'),
    'the excerpt must carry the sweep cause line (the guidance line), not only the browser-matrix window'
  )
  assert.ok(excerpt.includes('get limitranges.core'), 'the excerpt must carry the missing-permissions set')
})

test('does not let the escalation pre-flight arm fire for private-canary-only logs', () => {
  // A log that mentions the escalation phrase nowhere must keep classifying
  // by its own content: a private canary crash loop stays canary-setup even
  // with production env echoes present, as before.
  assert.equal(classify({}, [
    'Deploy candidate to private canary',
    'Deployment kc-live-canary not ready. Available: 0/1',
    'pod/kc-live-canary-abc123 CrashLoopBackOff',
  ].join('\n')), 'canary-setup')
})

// The escalation refusal's mid-upgrade shape (issue #21087's Dec 19 2026
// recurrence, run 50486883293): the pre-flight PASSES (the deployer can
// patch the ClusterRole object) but the chart's new rules still grant
// permissions the deployer does not hold, so the API server refuses the
// patch mid-upgrade. Classification is already correct via the
// "upgrade failed" symptom arm; what was missing is the log excerpt -
// the refusal WARN and "Error: UPGRADE FAILED" lines match neither the
// primary nor the fallback excerpt patterns, and both sit far earlier in
// the step than the "Process completed with exit code 1" line the
// fallback keys on, so the tracker body carried only the rollback tail
// and never the cause a responder needs.
test('classifies the mid-upgrade escalation refusal as production rollout', () => {
  const logText = [
    '2026-12-19T12:24:07.8900585Z level=WARN msg="upgrade failed" name=kc-live error="cannot patch \\"kc-live-kubestellar-console\\" with kind ClusterRole: clusterroles.rbac.authorization.k8s.io \\"kc-live-kubestellar-console\\" is forbidden: user \\"system:serviceaccount:kubestellar-console-live:console-live-deployer\\" (groups=[\\"system:serviceaccounts\\"]) is attempting to grant RBAC permissions not currently held:{APIGroups:[\\"\\"], Resources:[\\"limitranges\\"], Verbs:[\\"get\\" \\"list\\" \\"watch\\"]}"',
    '2026-12-19T12:24:27.6536313Z Error: UPGRADE FAILED: release kc-live failed, and has been rolled back due to rollback-on-failure being set: cannot patch "kc-live-kubestellar-console" with kind ClusterRole',
    '2026-12-19T12:24:28.1824007Z ##[error]Process completed with exit code 1.',
  ].join('\n')
  assert.equal(classify({}, logText), 'deployment-rollout')
})

test('log excerpt carries the mid-upgrade escalation refusal cause', () => {
  const logText = [
    '2026-12-19T12:23:59.7000000Z ##[endgroup]',
    '2026-12-19T12:24:07.8900585Z level=WARN msg="upgrade failed" name=kc-live error="cannot patch \\"kc-live-kubestellar-console\\" with kind ClusterRole: ... user \\"system:serviceaccount:kubestellar-console-live:console-live-deployer\\" is attempting to grant RBAC permissions not currently held:{APIGroups:[\\"\\"], Resources:[\\"limitranges\\"]}"',
    '2026-12-19T12:24:27.6536313Z Error: UPGRADE FAILED: release kc-live failed, and has been rolled back due to rollback-on-failure being set',
    '2026-12-19T12:24:27.6560405Z ##[warning]helm upgrade for kc-live failed; capturing pvc-migration hook diagnostics',
    '2026-12-19T12:24:28.0409997Z error: error from server (NotFound): jobs.batch "kc-live-kubestellar-console-pvc-migration" not found in namespace "kubestellar-console-live"',
    '2026-12-19T12:24:28.1824007Z ##[error]Process completed with exit code 1.',
    '2026-12-19T12:24:28.1895473Z helm rollback "$LIVE_RELEASE" "1294" -n "$LIVE_NAMESPACE" --wait --timeout 5m',
  ].join('\n')
  const excerpt = _test.logExcerpt([{ job: 'Deploy Console Live Then Test', text: logText }])
  assert.ok(
    excerpt.includes('attempting to grant RBAC permissions not currently held'),
    'the excerpt must carry the RBAC escalation refusal line, not only the rollback tail'
  )
  assert.ok(excerpt.includes('Error: UPGRADE FAILED'), 'the excerpt must carry the UPGRADE FAILED line')
})

test('log excerpt stays unchanged for logs without the escalation refusal', () => {
  const logText = [
    '2026-12-19T12:24:27.6560405Z ##[warning]helm upgrade for kc-live failed; capturing pvc-migration hook diagnostics',
    '2026-12-19T12:24:28.1824007Z ##[error]Process completed with exit code 1.',
  ].join('\n')
  const excerpt = _test.logExcerpt([{ job: 'Deploy Console Live Then Test', text: logText }])
  assert.ok(excerpt.includes('exit code 1'), 'the plain fallback excerpt is unchanged')
  assert.ok(!excerpt.includes('RBAC'), 'no RBAC cause line is invented where none exists')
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

// The Dec 22 12:48 UTC macOS canary run (51061487593) shape: the
// signed-cookie validation poll expected 200 and the live site answered
// 503. That is an availability blip on the deployment, not an auth
// regression, so it must NOT land in the auth-boundary tracker (#20594).
test('classifies signed-session /api/me 5xx as live-site-unavailable, not auth boundary', () => {
  const dec22Run503Log = [
    '1) [webkit] › e2e/visual-login/macos-popup/live-popup-canary.spec.ts:24:7 › live popups stay top-layer on macOS WebKit @live-site @macos-popup @invariant:macos-popup-top-layer-stable',
    '',
    '    Error: signed live canary cookie must validate against /api/me before dashboard navigation',
    '',
    '    Call Log:',
    '      - Expected: 200',
    '      - Received: 503',
    '',
    '      at helpers/liveSession.ts:249',
  ].join('\n')
  assert.equal(classify({}, dec22Run503Log), 'live-site-unavailable')
  // Retry attempt with the status order flipped, the other way Playwright
  // renders expect.poll failures.
  assert.equal(classify({}, [
    'Error: live canary dev session must validate against /api/me before dashboard navigation',
    'Received: 503',
    'Expected: 200',
  ].join('\n')), 'live-site-unavailable')
})

// The dev-session poll shape (unauthenticated /api/me boundary check)
// returning 5xx must also be availability, not auth.
test('classifies a bare /api/me 503 mention as live-site-unavailable', () => {
  assert.equal(classify({}, [
    'Error: Unauthenticated /api/me returned HTTP 503, expected 200',
    'signed live canary cookie must validate against /api/me',
  ].join('\n')), 'live-site-unavailable')
})

// 401 shapes must keep classifying as auth-boundary after the 5xx arm is
// added: the boundary test's own failure line stays an auth regression.
test('still classifies /api/me 401 shapes as auth-boundary when 5xx arm exists', () => {
  assert.equal(classify({}, [
    'Error: signed live canary cookie must validate against /api/me before dashboard navigation',
    'Expected: 200',
    'Received: 401',
  ].join('\n')), 'auth-boundary')
  assert.equal(classify({}, [
    'Error: Unauthenticated /api/me returned HTTP 200, expected 401',
  ].join('\n')), 'auth-boundary')
})

// The mixed shape (run 51873535056, 2026-12-26 00:51Z): the macOS popup
// invariant failed on attempt 1 (one macos-top-layer-hidden difference on
// the ai-missions-panel control) and only the retry's session poll hit a
// transient 503. The availability arm alone would have filed this as
// live-site-unavailable with its "nothing in this repository can fix it"
// note - a note that does not hold for the fixable popup finding the same
// body carries. Structured product evidence classifies the run; the 5xx
// window rides along in the body instead of deciding the type.
test('classifies the mixed shape on its structured product evidence, not the 5xx poll', () => {
  const mixedLog = [
    '1) [macos-webkit] › e2e/visual-login/macos-popup/live-popup-canary.spec.ts:161:3 › macOS WebKit live popup canary',
    'Error: macOS WebKit popups must be visible, unclipped, and top-layer dominant',
    'Retry #1',
    'Error: signed live canary cookie must validate against /api/me before dashboard navigation',
    'Expected: 200',
    'Received: 503',
    'at helpers/liveSession.ts:249',
  ].join('\n')
  assert.equal(classify({
    browserMatrixFailures: [{
      classification: 'macos-top-layer-hidden',
      browser: 'webkit',
      route: '/',
      control: 'ai-missions-panel',
      reason: 'popup did not become visible after the trigger was clicked',
    }],
  }, mixedLog), 'macos-top-layer-hidden')
  // The same structured evidence WITHOUT the 5xx poll must classify the
  // same way, so the poll is not what decides the mixed shape either.
  assert.equal(classify({
    browserMatrixFailures: [{
      classification: 'macos-top-layer-hidden',
      browser: 'webkit',
      route: '/',
      control: 'ai-missions-panel',
      reason: 'popup did not become visible after the trigger was clicked',
    }],
  }, 'Error: macOS WebKit popups must be visible, unclipped, and top-layer dominant'), 'macos-top-layer-hidden')
})

// The poll-only 5xx shape stays availability when OTHER structured
// evidence exists that is NOT a product surface: an unexpected network
// response array alone must not push a poll-only outage out of its
// availability class (network responses are route-adjacent evidence the
// availability class can coexist with).
test('keeps a poll-only 5xx outage as availability beside non-product network evidence', () => {
  assert.equal(classify({
    unexpectedNetworkResponses: ['GET /api/agent/auto-update/status 502'],
  }, [
    'Error: signed live canary cookie must validate against /api/me before dashboard navigation',
    'Expected: 200',
    'Received: 503',
  ].join('\n')), 'live-site-unavailable')
})

// A 5xx poll must not fall through to auth-boundary when product evidence
// displaces it from the availability arm: without the guard the mixed
// shape classified as auth-boundary (the exact absorption #26343 closed,
// one arm later), reopening #20594 for a UI bug that does not exist.
test('a 5xx poll displaced by product evidence does not fall into auth-boundary', () => {
  assert.equal(classify({
    dashboardMismatches: [{
      field: 'dashboard-namespaces-total',
      expected: 16,
      actual: 0,
      route: '/',
    }],
  }, [
    'Error: signed live canary cookie must validate against /api/me before dashboard navigation',
    'Expected: 200',
    'Received: 503',
  ].join('\n')), 'dashboard-groundtruth-mismatch')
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

test('merges tracker labels with labels an existing issue already carries', () => {
  const merged = _test.mergePreservingLabels({
    labels: [{ name: 'stage/045-needs-decision' }, 'help wanted', 'console-live'],
  }, _test.labelsForFailureType('deployment-rollout'))

  assert.deepEqual(merged.sort(), [
    'console-live',
    'help wanted',
    'live-canary',
    'needs-fix',
    'stage/045-needs-decision',
    'test-failure',
  ])
})

test('returns the required labels when the existing issue carries none', () => {
  const merged = _test.mergePreservingLabels({ labels: [] }, _test.labelsForFailureType('deployment-rollout'))

  assert.deepEqual(merged, [
    'console-live',
    'live-canary',
    'test-failure',
    'needs-fix',
  ])
})

test('tolerates a missing label list on the existing issue', () => {
  const merged = _test.mergePreservingLabels({}, _test.labelsForFailureType('deployment-rollout'))

  assert.deepEqual(merged, [
    'console-live',
    'live-canary',
    'test-failure',
    'needs-fix',
  ])
})

test('a recurrence on an open issue preserves its park and triage labels', async () => {
  process.env.SOURCE_RUN_ID = '123456'
  process.env.ARTIFACT_ROOT = '/tmp/console-live-promote-test-artifacts-does-not-exist'
  const openIssue = {
    number: 21087,
    state: 'open',
    title: '[console-live][canary-blocked][canary-setup] private canary setup failed',
    body: 'current tracker body',
    labels: [{ name: 'stage/045-needs-decision' }, 'help wanted', 'console-live', 'live-canary', 'test-failure', 'needs-fix'],
  }
  const { github, calls } = buildMockGithub([openIssue])
  const context = { repo: { owner: 'kubestellar', repo: 'console' }, serverUrl: 'https://github.com' }
  const core = { warning: () => {}, info: () => {} }

  await run({ github, context, core })

  assert.equal(calls.created.length, 0, 'should reuse the existing issue instead of creating a new one')
  const update = calls.updates.find((entry) => entry.issue_number === openIssue.number)
  assert.ok(update, 'expected an issues.update call for the open matching issue')
  assert.equal(update.state, undefined, 'an open issue needs no reopen state change')
  assert.ok(update.labels.includes('stage/045-needs-decision'), 'the park label a recurrence strips today must survive the update')
  assert.ok(update.labels.includes('help wanted'), 'the help wanted triage label must survive the update')
  for (const label of ['console-live', 'live-canary', 'test-failure', 'needs-fix']) {
    assert.ok(update.labels.includes(label), `the tracker's required label ${label} must stay applied`)
  }
})

test('a reopen preserves labels the closed tracker carried', async () => {
  process.env.SOURCE_RUN_ID = '123456'
  process.env.ARTIFACT_ROOT = '/tmp/console-live-promote-test-artifacts-does-not-exist'
  const closedIssue = {
    number: 20594,
    state: 'closed',
    title: '[console-live][canary-blocked][canary-setup] private canary setup failed',
    body: 'historical closed issue',
    labels: [{ name: 'stage/045-needs-decision' }, 'help wanted'],
  }
  const { github, calls } = buildMockGithub([closedIssue])
  const context = { repo: { owner: 'kubestellar', repo: 'console' }, serverUrl: 'https://github.com' }
  const core = { warning: () => {}, info: () => {} }

  await run({ github, context, core })

  assert.equal(calls.created.length, 0, 'should reuse the existing issue instead of creating a new one')
  const reopenUpdate = calls.updates.find((update) => update.issue_number === closedIssue.number)
  assert.ok(reopenUpdate, 'expected an issues.update call for the closed matching issue')
  assert.equal(reopenUpdate.state, 'open', 'a recurring failure must reopen the closed issue, not leave it closed')
  assert.ok(reopenUpdate.labels.includes('stage/045-needs-decision'), 'a park label on the closed tracker must survive the reopen')
  assert.ok(reopenUpdate.labels.includes('help wanted'), 'a triage label on the closed tracker must survive the reopen')
})

test('a newly created tracker still receives exactly the required labels', async () => {
  process.env.SOURCE_RUN_ID = '123456'
  process.env.ARTIFACT_ROOT = '/tmp/console-live-promote-test-artifacts-does-not-exist'
  const { github, calls } = buildMockGithub([])
  const context = { repo: { owner: 'kubestellar', repo: 'console' }, serverUrl: 'https://github.com' }
  const core = { warning: () => {}, info: () => {} }

  await run({ github, context, core })

  assert.equal(calls.updates.length, 0, 'no existing issue means no update call')
  assert.equal(calls.created.length, 1, 'a first failure must create the tracker')
  assert.deepEqual(calls.created[0].labels, [
    'console-live',
    'live-canary',
    'test-failure',
    'needs-fix',
  ])
})
