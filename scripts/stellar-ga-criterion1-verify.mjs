#!/usr/bin/env node
/**
 * GA criterion 1 deployed-environment verification driver (issue #25533,
 * the Stellar GA gate's criterion 1 of 4: "both event-ingress paths
 * verifiably delivering events in a deployed environment",
 * docs/plans/STELLAR-ARCHITECTURE-REVIEW.md §4).
 *
 * The dev-mode equivalent is web/e2e/stellar-solve-flow.spec.ts (landed
 * #25527, run in CI by fullstack-e2e.yml); what criterion 1 adds is the
 * same flow against the deployed live release at
 * console-live.kubestellar.io. This script is the driver
 * .github/workflows/stellar-ga-criterion1-verify.yml runs there.
 *
 * Trust path: the signed-session arm the macOS canary and the promote
 * workflow's signed-session smoke already use — a CI-minted admin JWT
 * (CONSOLE_LIVE_JWT_SECRET, the same secret those workflows use), sent
 * as the kc_auth cookie. The route under test (POST /api/stellar/
 * events) is admitted through requireEditorOrAdmin's admin arm. The
 * agent-token Bearer arm (#25490) cannot run on the live release until
 * the owner provisions CONSOLE_LIVE_AGENT_TOKEN (the Option A half of
 * the #25533 decision record); the stored row and the SSE broadcast
 * are identical either way because ProcessEvent stores every ingested
 * event under the "system" user and broadcasts to admin SSE clients
 * regardless of which credential admitted the POST. This script
 * records which credential it used, so the evidence is honest about
 * the trust path it proves.
 *
 * What it verifies, in order:
 *   1. /api/stellar/health answers 200 for the minted admin session
 *      (the route exists and the pipeline reports state on the deployed
 *      release).
 *   2. Path (a) — HTTP ingress: POST /api/stellar/events with the CSRF
 *      header and the signed cookie answers 202 {"status":"accepted"},
 *      and a notification frame carrying this run's unique dedupe key
 *      (userId "system", severity from the rule-based evaluator)
 *      arrives on the /api/stellar/stream SSE feed the admin session
 *      subscribes to BEFORE the POST fires (no race).
 *   3. Path (b) — timeline collector fan-out: when GA_CRITERION1_
 *      FIXTURE_KUBECONFIG is set, the workflow applies the live fixture
 *      manifest (web/harness/groundtruth/liveFixtureManager.ts's
 *      crash-loop pod) to the fixtures namespace, and this script waits
 *      for a notification whose namespace and reason match the fixture
 *      on the same SSE feed — the 60-second collector → SetStellarEvent
 *      sink → ProcessEvent → broadcastToClients chain delivering a REAL
 *      cluster event on the deployed release. Skipped (recorded as
 *      skipped, not failed) when the fixture kubeconfig is absent: the
 *      collector arm needs cluster access this run does not hold.
 *
 * Output: a single STELLAR_GA_C1_SUMMARY: {json} line on stdout plus a
 * human-readable table when GITHUB_STEP_SUMMARY is set, and a JSON
 * evidence file at $GA_CRITERION1_EVIDENCE_FILE (default
 * stellar-ga-criterion1-evidence.json) holding the raw HTTP statuses,
 * the SSE frames observed, and per-path verdicts. Exit 0 only when
 * every attempted path verified; a skipped path (b) does not fail the
 * run — it is recorded so the GA decision sees exactly what was
 * proven on the live deployment.
 *
 * Required env:
 *   GA_CRITERION1_BASE_URL     - e.g. https://console-live.kubestellar.io
 *   GA_CRITERION1_SESSION_JWT  - the minted admin session token
 *   GA_CRITERION1_FIXTURE_*    - optional path-(b) inputs: NAMESPACE
 *                                (default ks-live-ui-fixtures), CLUSTER
 *                                (empty = match any), REASON (default
 *                                BackOff), TIMEOUT_MS (default 300000 —
 *                                the collector polls every 60s)
 *
 * No exporter, metrics backend, or off-box data flow: stdout, the
 * evidence file, and $GITHUB_STEP_SUMMARY only.
 */
import { appendFileSync, writeFileSync } from 'node:fs'

const DEFAULT_FIXTURE_NAMESPACE = 'ks-live-ui-fixtures'
const DEFAULT_FIXTURE_REASON = 'BackOff'
const DEFAULT_FIXTURE_TIMEOUT_MS = 300_000
const SSE_CONNECT_TIMEOUT_MS = 30_000
const PATH_A_TIMEOUT_MS = 60_000
const POLL_INTERVAL_MS = 2_000

function required(name) {
  const value = process.env[name]
  if (!value) {
    process.stderr.write(`stellar-ga-criterion1-verify: missing required env var ${name}\n`)
    process.exit(1)
  }
  return value
}

function optional(name, fallback) {
  const value = process.env[name]
  return value === undefined || value === '' ? fallback : value
}

const RUN_SUFFIX = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const EVENT_RESOURCE = `ga-c1-${RUN_SUFFIX}`
const EVENT = {
  cluster: 'ga-criterion1-verify',
  namespace: 'default',
  name: EVENT_RESOURCE,
  kind: 'Pod',
  reason: 'CrashLoopBackOff',
  message: `GA criterion 1 deployed-environment verification event ${RUN_SUFFIX}`,
  type: 'Warning',
  count: 1,
}
const EXPECTED_DEDUPE_KEY = `ev:${EVENT.cluster}:${EVENT.namespace}:${EVENT.name}:${EVENT.reason}`

/** One SSE frame parsed off /api/stellar/stream. */
function parseSSEChunk(chunk, carry) {
  const frames = []
  const text = carry + chunk
  const parts = text.split('\n\n')
  const rest = parts.pop() ?? ''
  for (const part of parts) {
    let type = ''
    let data = ''
    for (const line of part.split('\n')) {
      if (line.startsWith('event:')) type = line.slice(6).trim()
      else if (line.startsWith('data:')) data += line.slice(5).trim()
    }
    if (type && data) {
      try {
        frames.push({ type, payload: JSON.parse(data) })
      } catch {
        frames.push({ type, payload: { raw: data } })
      }
    }
  }
  return { frames, rest }
}

/**
 * Opens the SSE stream with the session cookie and collects frames until
 * stop() is called. Node fetch (not Playwright): the stream is infinite.
 */
function openSSE(baseUrl, cookie) {
  const controller = new AbortController()
  const frames = []
  const waiting = []
  let stopped = false
  let markConnected
  // Resolves once the stream's HTTP response arrived with 200: the
  // subscription is live from that point, and a non-200 rejects it.
  const connected = new Promise((resolve, reject) => {
    markConnected = resolve
  })
  const done = (async () => {
    const res = await fetch(`${baseUrl}/api/stellar/stream`, {
      headers: { cookie, accept: 'text/event-stream' },
      signal: controller.signal,
    })
    if (res.status !== 200) {
      markConnected(new Error(`SSE stream opened ${res.status}, expected 200`))
      throw new Error(`SSE stream opened ${res.status}, expected 200`)
    }
    markConnected()
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let rest = ''
    for (;;) {
      const { value, done: streamDone } = await reader.read()
      if (streamDone || stopped) break
      const parsed = parseSSEChunk(decoder.decode(value, { stream: true }), rest)
      rest = parsed.rest
      for (const frame of parsed.frames) {
        frames.push(frame)
        for (const waiter of waiting.splice(0)) {
          waiter(frame)
        }
      }
    }
  })().catch((err) => {
    if (!stopped) throw err
  })
  return {
    frames,
    done,
    connected,
    /** Resolves with the first frame matching pred, or rejects on timeout. */
    waitFor(pred, timeoutMs, what) {
      const existing = frames.find(pred)
      if (existing) return Promise.resolve(existing)
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiting.indexOf(waiter)
          if (idx >= 0) waiting.splice(idx, 1)
          reject(new Error(`timed out after ${timeoutMs}ms waiting for ${what}`))
        }, timeoutMs)
        const waiter = (frame) => {
          if (pred(frame)) {
            clearTimeout(timer)
            resolve(frame)
          } else {
            waiting.push(waiter)
          }
        }
        waiting.push(waiter)
      })
    },
    stop() {
      stopped = true
      controller.abort()
    },
  }
}

async function main() {
  const baseUrl = required('GA_CRITERION1_BASE_URL').replace(/\/$/, '')
  const jwt = required('GA_CRITERION1_SESSION_JWT')
  const cookie = `kc_auth=${jwt}`
  const evidence = {
    run: RUN_SUFFIX,
    baseUrl,
    trustPath: 'signed-admin-session (CI-minted CONSOLE_LIVE_JWT_SECRET JWT)',
    startedAt: new Date().toISOString(),
    paths: {},
  }
  const summaryRows = []

  const record = (path, verdict, detail) => {
    evidence.paths[path] = { verdict, ...detail }
    summaryRows.push({ path, verdict, detail: detail.note || '' })
  }

  // 0. Health: the route exists and the pipeline reports state on the
  // deployed release.
  let sse
  try {
    const health = await fetch(`${baseUrl}/api/stellar/health`, { headers: { cookie } })
    evidence.healthStatus = health.status
    if (health.status !== 200) {
      throw new Error(`/api/stellar/health answered ${health.status}, expected 200`)
    }
    evidence.health = await health.json().catch(() => ({}))
    record('health', 'verified', {
      note: `GET /api/stellar/health 200 (sseClientsConnected=${evidence.health.sseClientsConnected ?? 'n/a'})`,
    })

    // Subscribe BEFORE the POST so the live broadcast cannot race the
    // subscription (the same discipline the dev-mode spec uses).
    sse = openSSE(baseUrl, cookie)
    await Promise.race([
      sse.connected,
      new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error('SSE stream did not connect within 30s')),
          SSE_CONNECT_TIMEOUT_MS,
        ),
      ),
    ])
    record('sse-subscribe', 'verified', { note: 'admin SSE stream connected on /api/stellar/stream' })

    // 1. Path (a): HTTP event ingress.
    const ingest = await fetch(`${baseUrl}/api/stellar/events`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-requested-with': 'XMLHttpRequest',
        cookie,
      },
      body: JSON.stringify(EVENT),
    })
    evidence.ingestStatus = ingest.status
    evidence.ingestBody = await ingest.text().catch(() => '')
    if (ingest.status !== 202) {
      throw new Error(`POST /api/stellar/events answered ${ingest.status}, expected 202`)
    }
    const frame = await sse.waitFor(
      (f) =>
        f.type === 'notification' &&
        f.payload &&
        f.payload.dedupeKey === EXPECTED_DEDUPE_KEY,
      PATH_A_TIMEOUT_MS,
      `SSE notification with dedupe key ${EXPECTED_DEDUPE_KEY}`,
    )
    evidence.pathAFrames = [frame]
    const notification = frame.payload
    record('a-http-ingress', 'verified', {
      note: `POST 202; notification dedupeKey=${EXPECTED_DEDUPE_KEY} userId=${notification.userId} severity=${notification.severity} title=${JSON.stringify(notification.title)}`,
      notification: {
        id: notification.id,
        userId: notification.userId,
        severity: notification.severity,
        title: notification.title,
        dedupeKey: notification.dedupeKey,
      },
    })
    if (notification.userId !== 'system') {
      throw new Error(
        `notification stored under userId=${JSON.stringify(notification.userId)}, expected "system"`,
      )
    }

    // 2. Path (b): timeline collector fan-out of a REAL cluster event.
    const fixtureNamespace = optional('GA_CRITERION1_FIXTURE_NAMESPACE', DEFAULT_FIXTURE_NAMESPACE)
    const fixtureReason = optional('GA_CRITERION1_FIXTURE_REASON', DEFAULT_FIXTURE_REASON)
    const fixtureCluster = optional('GA_CRITERION1_FIXTURE_CLUSTER', '')
    const fixtureTimeout = Number(optional('GA_CRITERION1_FIXTURE_TIMEOUT_MS', String(DEFAULT_FIXTURE_TIMEOUT_MS)))
    const fixtureKubeconfig = process.env.GA_CRITERION1_FIXTURE_KUBECONFIG
    if (!fixtureKubeconfig) {
      record('b-collector-fanout', 'skipped', {
        note: 'no fixture kubeconfig in this run (GA_CRITERION1_FIXTURE_KUBECONFIG unset): the collector arm needs cluster access to seed a real Warning event',
      })
    } else {
      // The workflow applied the fixture manifest before invoking this
      // script; the crash-loop pod's BackOff events (type Warning) are
      // the real cluster events the 60-second collector should pick up,
      // fan through the Stellar sink, and broadcast. The collector runs
      // on its own clock, so wait up to the fixture timeout (default
      // five minutes = several collector cycles).
      const pred = (f) =>
        f.type === 'notification' &&
        f.payload &&
        f.payload.namespace === fixtureNamespace &&
        typeof f.payload.title === 'string' &&
        f.payload.title.includes(fixtureReason) &&
        (!fixtureCluster || f.payload.cluster === fixtureCluster)
      try {
        const bFrame = await sse.waitFor(pred, fixtureTimeout, `collector notification from ${fixtureNamespace} carrying ${fixtureReason}`)
        evidence.pathBFrames = [bFrame]
        record('b-collector-fanout', 'verified', {
          note: `real cluster event delivered: cluster=${bFrame.payload.cluster} namespace=${fixtureNamespace} title=${JSON.stringify(bFrame.payload.title)} userId=${bFrame.payload.userId}`,
          notification: {
            id: bFrame.payload.id,
            userId: bFrame.payload.userId,
            severity: bFrame.payload.severity,
            title: bFrame.payload.title,
            cluster: bFrame.payload.cluster,
            namespace: bFrame.payload.namespace,
          },
        })
      } catch (err) {
        record('b-collector-fanout', 'failed', { note: err.message })
        throw err
      }
    }
  } catch (err) {
    evidence.error = err.message
    evidence.completedAt = new Date().toISOString()
    writeEvidence(evidence)
    emitSummary(summaryRows, false)
    process.stderr.write(`stellar-ga-criterion1-verify: ${err.message}\n`)
    process.exit(1)
  } finally {
    if (sse) sse.stop()
  }

  evidence.completedAt = new Date().toISOString()
  writeEvidence(evidence)
  const failed = Object.values(evidence.paths).some((p) => p.verdict === 'failed')
  emitSummary(summaryRows, failed)
  return failed ? 1 : 0
}

function writeEvidence(evidence) {
  const file = process.env.GA_CRITERION1_EVIDENCE_FILE || 'stellar-ga-criterion1-evidence.json'
  writeFileSync(file, JSON.stringify(evidence, null, 2) + '\n')
  process.stdout.write(`evidence written to ${file}\n`)
}

function emitSummary(rows, failed) {
  const record = {
    level: failed ? 'error' : 'info',
    status: failed ? 'fail' : 'pass',
    paths_attempted: String(rows.length),
    verified: String(rows.filter((r) => r.verdict === 'verified').length),
    skipped: String(rows.filter((r) => r.verdict === 'skipped').length),
  }
  process.stdout.write(`STELLAR_GA_C1_SUMMARY: ${JSON.stringify(record)}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) {
    const table = rows.map((r) => `| ${r.path} | ${r.verdict} | ${r.detail} |`).join('\n')
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Stellar GA criterion 1 — deployed-environment verification\n\n| Path | Verdict | Evidence |\n|------|---------|----------|\n${table}\n\n`,
    )
  }
}

const exitCode = await main()
process.exit(exitCode)
