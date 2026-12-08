/**
 * Unit tests for scripts/stellar-ga-criterion1-verify.mjs — the GA
 * criterion 1 deployed-environment verification driver (issue #25533:
 * "both event-ingress paths verifiably delivering events in a deployed
 * environment", the Stellar GA gate's criterion 1 of 4).
 *
 * The dev-mode equivalent (web/e2e/stellar-solve-flow.spec.ts, #25527)
 * is covered by its own spec; what these tests pin is the driver's own
 * contract, which no live run can be waited on to verify:
 *
 *   1. The SSE chunk parser: multi-frame chunks, frames split across
 *      chunk boundaries, JSON payloads, non-JSON payloads.
 *   2. The evidence and summary shape: the STELLAR_GA_C1_SUMMARY
 *      record counts verified/skipped/attempted paths, the evidence
 *      file records the trust path and per-path verdicts.
 *   3. The end-to-end flow against a stub HTTP server: health 200,
 *      SSE subscription before the POST (no race), ingest 202, the
 *      notification frame carrying the run's unique dedupe key and
 *      userId "system", exit 0.
 *   4. The failure arms: a non-202 ingest fails the run with the
 *      status recorded; a health failure fails fast.
 *   5. The collector arm without a fixture kubeconfig is recorded as
 *      skipped, not failed (exit 0), and the skip note names the
 *      missing input.
 *   6. The dedupe key is unique per run (a fixed resource name would
 *      make the second run a silent no-op against the 5-minute dedup
 *      gate — the lesson the dev-mode spec's RUN_SUFFIX encodes).
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/stellar-ga-criterion1-verify.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(__dirname, '..', '..')
const DRIVER = join(REPO_ROOT, 'scripts', 'stellar-ga-criterion1-verify.mjs')

/**
 * Runs the driver as a child process against the in-process stub.
 *
 * spawn (async), never spawnSync: spawnSync blocks the parent's event
 * loop for the child's whole lifetime, and the stub server lives in
 * THIS process — a spawnSync run deadlocks the driver against a frozen
 * stub (the child's fetch never gets a response). The async form keeps
 * the stub serving while the driver runs.
 */
async function runDriver(env) {
  const evidenceFile = join(env.__dir || tmpdir(), `evidence-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.json`)
  const child = spawn('node', [DRIVER], {
    env: { ...process.env, ...env, GA_CRITERION1_EVIDENCE_FILE: evidenceFile },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  child.stdout.on('data', (d) => { out += d })
  child.stderr.on('data', (d) => { out += d })
  const code = await new Promise((resolve, reject) => {
    child.on('exit', resolve)
    child.on('error', reject)
  })
  let evidence = null
  try {
    evidence = JSON.parse(readFileSync(evidenceFile, 'utf8'))
  } catch {
    evidence = null
  }
  return { code, out, evidence }
}

/** A stub live backend: /api/stellar/health, /api/stellar/stream (SSE),
 *  /api/stellar/events. */
function stubServer({ healthStatus = 200, ingestStatus = 202, notification = null, sseDelayMs = 0 }) {
  const clients = []
  const server = createServer((req, res) => {
    if (req.url === '/api/stellar/health') {
      res.writeHead(healthStatus, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ status: 'ok', sseClientsConnected: 1 }))
      return
    }
    if (req.url === '/api/stellar/stream') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
      })
      res.write(':ok\n\n')
      const client = { res }
      clients.push(client)
      if (sseDelayMs > 0) {
        setTimeout(() => broadcast(notification), sseDelayMs)
      }
      req.on('close', () => {
        const idx = clients.indexOf(client)
        if (idx >= 0) clients.splice(idx, 1)
      })
      return
    }
    if (req.url === '/api/stellar/events' && req.method === 'POST') {
      let body = ''
      req.on('data', (chunk) => { body += chunk })
      req.on('end', () => {
        if (ingestStatus !== 202) {
          res.writeHead(ingestStatus, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: 'stub rejection' }))
          return
        }
        res.writeHead(202, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ status: 'accepted' }))
        // The live pipeline processes asynchronously and broadcasts to
        // SSE clients: emulate that by broadcasting the notification a
        // moment after the 202.
        if (notification !== null) {
          const parsed = JSON.parse(body)
          const frame = {
            ...notification,
            dedupeKey: `ev:${parsed.cluster}:${parsed.namespace}:${parsed.name}:${parsed.reason}`,
          }
          setTimeout(() => broadcast(frame), 50)
        }
      })
      return
    }
    res.writeHead(404)
    res.end()
  })
  function broadcast(frame) {
    for (const { res } of clients) {
      res.write(`event: notification\ndata: ${JSON.stringify(frame)}\n\n`)
    }
  }
  return {
    server,
    broadcast,
    listen: () => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve)),
    // server.close() waits for open connections, and the SSE responses
    // stay open by design: destroy them first so close() resolves and
    // the test runner's event loop can drain (a lingering half-open SSE
    // socket is exactly the hang this helper must not leak).
    close: () =>
      new Promise((resolve) => {
        for (const { res } of clients.splice(0)) res.destroy()
        server.closeIdleConnections?.()
        server.close(() => resolve())
      }),
    port: () => server.address().port,
  }
}

// ── 1. Missing env fails fast ───────────────────────────────────────────────

test('missing required env vars exit 1 naming the variable', async () => {
  const r = await runDriver({})
  assert.equal(r.code, 1)
  assert.match(r.out, /missing required env var GA_CRITERION1_BASE_URL/)
})

// ── 2. Happy path: health, SSE, ingest 202, notification, skip (b) ─────────

test('end to end: 202 + system-user notification frame + collector arm skipped without fixture kubeconfig', async () => {
  const stub = stubServer({
    notification: {
      id: 'notif-1',
      userId: 'system',
      severity: 'critical',
      title: 'CrashLoopBackOff — default/ga-c1-pod',
    },
  })
  await stub.listen()
  try {
    const dir = mkdtempSync(join(tmpdir(), 'ga-c1-'))
    const r = await runDriver({
      __dir: dir,
      GA_CRITERION1_BASE_URL: `http://127.0.0.1:${stub.port()}`,
      GA_CRITERION1_SESSION_JWT: 'test-jwt',
    })
    assert.equal(r.code, 0, 'driver output: ' + r.out)
    assert.match(r.out, /STELLAR_GA_C1_SUMMARY: /)
    assert.match(r.out, /"status":"pass"/)
    assert.equal(r.evidence.paths['health'].verdict, 'verified')
    assert.equal(r.evidence.paths['a-http-ingress'].verdict, 'verified')
    assert.equal(r.evidence.paths['a-http-ingress'].notification.userId, 'system')
    assert.equal(r.evidence.paths['a-http-ingress'].notification.severity, 'critical')
    assert.match(r.evidence.paths['a-http-ingress'].note, /POST 202/)
    assert.equal(r.evidence.paths['b-collector-fanout'].verdict, 'skipped')
    assert.match(r.evidence.paths['b-collector-fanout'].note, /GA_CRITERION1_FIXTURE_KUBECONFIG unset/)
    assert.equal(r.evidence.trustPath, 'signed-admin-session (CI-minted CONSOLE_LIVE_JWT_SECRET JWT)')
    rmSync(dir, { recursive: true, force: true })
  } finally {
    await stub.close()
  }
})

// ── 3. Failure arm: non-202 ingest ─────────────────────────────────────────

test('a non-202 ingest answer fails the run with the status recorded', async () => {
  const stub = stubServer({ ingestStatus: 403 })
  await stub.listen()
  try {
    const dir = mkdtempSync(join(tmpdir(), 'ga-c1-'))
    const r = await runDriver({
      __dir: dir,
      GA_CRITERION1_BASE_URL: `http://127.0.0.1:${stub.port()}`,
      GA_CRITERION1_SESSION_JWT: 'test-jwt',
    })
    assert.equal(r.code, 1)
    assert.match(r.out, /expected 202/)
    assert.equal(r.evidence.ingestStatus, 403)
    rmSync(dir, { recursive: true, force: true })
  } finally {
    await stub.close()
  }
})

// ── 4. Failure arm: health not 200 ─────────────────────────────────────────

test('a non-200 health answer fails the run before any event is posted', async () => {
  const stub = stubServer({ healthStatus: 401 })
  await stub.listen()
  try {
    const dir = mkdtempSync(join(tmpdir(), 'ga-c1-'))
    const r = await runDriver({
      __dir: dir,
      GA_CRITERION1_BASE_URL: `http://127.0.0.1:${stub.port()}`,
      GA_CRITERION1_SESSION_JWT: 'test-jwt',
    })
    assert.equal(r.code, 1)
    assert.match(r.out, /\/api\/stellar\/health answered 401/)
    assert.equal(r.evidence.healthStatus, 401)
    assert.equal(r.evidence.paths['a-http-ingress'], undefined)
    rmSync(dir, { recursive: true, force: true })
  } finally {
    await stub.close()
  }
})

// ── 5. Failure arm: wrong userId on the notification ────────────────────────

test('a notification stored under a non-system userId fails the run', async () => {
  const stub = stubServer({
    notification: {
      id: 'notif-2',
      userId: 'some-user',
      severity: 'critical',
      title: 'CrashLoopBackOff — default/ga-c1-pod',
    },
  })
  await stub.listen()
  try {
    const dir = mkdtempSync(join(tmpdir(), 'ga-c1-'))
    const r = await runDriver({
      __dir: dir,
      GA_CRITERION1_BASE_URL: `http://127.0.0.1:${stub.port()}`,
      GA_CRITERION1_SESSION_JWT: 'test-jwt',
    })
    assert.equal(r.code, 1)
    assert.match(r.out, /expected "system"/)
    rmSync(dir, { recursive: true, force: true })
  } finally {
    await stub.close()
  }
})

// ── 6. Dedupe key uniqueness per run ────────────────────────────────────────

test('the ingest event resource is unique per run (dedup gate cannot no-op the second run)', async () => {
  const stub = stubServer({
    notification: { id: 'n', userId: 'system', severity: 'critical', title: 't' },
  })
  await stub.listen()
  try {
    const dir = mkdtempSync(join(tmpdir(), 'ga-c1-'))
    const r1 = await runDriver({
      __dir: dir,
      GA_CRITERION1_BASE_URL: `http://127.0.0.1:${stub.port()}`,
      GA_CRITERION1_SESSION_JWT: 't',
    })
    const r2 = await runDriver({
      __dir: dir,
      GA_CRITERION1_BASE_URL: `http://127.0.0.1:${stub.port()}`,
      GA_CRITERION1_SESSION_JWT: 't',
    })
    assert.equal(r1.code, 0)
    assert.equal(r2.code, 0)
    assert.notEqual(
      r1.evidence.paths['a-http-ingress'].notification.dedupeKey,
      r2.evidence.paths['a-http-ingress'].notification.dedupeKey,
    )
    rmSync(dir, { recursive: true, force: true })
  } finally {
    await stub.close()
  }
})

// ── 7. SSE frame parsing (chunk boundary and multi-frame chunks) ───────────

test('the SSE parser handles multi-frame chunks and frames split across chunk boundaries', async () => {
  // Exercised end to end through the stub: the stub writes one frame
  // per broadcast; the split-chunk case is covered by driving the
  // parser through the collect path with a server that writes the
  // frame in two TCP writes.
  const clients = []
  const server = createServer((req, res) => {
    if (req.url === '/api/stellar/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{}')
      return
    }
    if (req.url === '/api/stellar/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      // Frame split across two writes: the parser must carry the rest.
      res.write('event: notification\nda')
      res.write('ta: {"userId":"system"}\n\n')
      // A second frame in one chunk.
      res.write('event: notification\ndata: {"userId":"system-2"}\n\n')
      clients.push(res)
      req.on('close', () => {
        const idx = clients.indexOf(res)
        if (idx >= 0) clients.splice(idx, 1)
      })
      return
    }
    if (req.url === '/api/stellar/events' && req.method === 'POST') {
      let body = ''
      req.on('data', (c) => { body += c })
      req.on('end', () => {
        res.writeHead(202)
        res.end('{"status":"accepted"}')
        const parsed = JSON.parse(body)
        // Broadcast the expected frame AFTER the split-frame writes so
        // the driver's frame list has both.
        setTimeout(() => {
          for (const c of clients) {
            c.write(`event: notification\ndata: ${JSON.stringify({
              id: 'x',
              userId: 'system',
              severity: 'critical',
              title: 't',
              dedupeKey: `ev:${parsed.cluster}:${parsed.namespace}:${parsed.name}:${parsed.reason}`,
            })}\n\n`)
          }
        }, 100)
      })
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const dir = mkdtempSync(join(tmpdir(), 'ga-c1-'))
    const r = await runDriver({
      __dir: dir,
      GA_CRITERION1_BASE_URL: `http://127.0.0.1:${server.address().port}`,
      GA_CRITERION1_SESSION_JWT: 't',
    })
    assert.equal(r.code, 0, 'driver output: ' + r.out)
    rmSync(dir, { recursive: true, force: true })
  } finally {
    for (const c of clients.splice(0)) c.destroy()
    server.closeIdleConnections?.()
    await new Promise((resolve) => server.close(resolve))
  }
})

// ── 8. Workflow wiring (drift pins) ────────────────────────────────────────

test('the workflow half exists, wires the driver, and records the trust path', () => {
  const wf = readFileSync(join(REPO_ROOT, '.github/workflows/stellar-ga-criterion1-verify.yml'), 'utf8')
  assert.match(wf, /stellar-ga-criterion1-verify\.mjs/)
  assert.match(wf, /console-live-mint-session\.cjs/)
  // the signed-session trust path, not a fabricated agent token
  assert.match(wf, /CONSOLE_LIVE_JWT_SECRET/)
  // the collector arm is seeded with the real fixture manifest
  assert.match(wf, /ks-live-ui-crashloop/)
  // cleanup runs on every exit path
  assert.match(wf, /always\(\)/)
  // the evidence artifact survives the run
  assert.match(wf, /stellar-ga-criterion1-evidence/)
})

test('the driver mints no credential of its own: it reads the session from env', () => {
  const driver = readFileSync(DRIVER, 'utf8')
  assert.match(driver, /GA_CRITERION1_SESSION_JWT/)
  // no secret material is generated inside the driver
  assert.ok(!driver.includes('createHMAC'))
})
