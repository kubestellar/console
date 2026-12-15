import { test, expect } from '@playwright/test'

/**
 * Stellar solve-flow full-stack test — kubestellar/console#25524 (GA gate
 * criterion 4/4, folded finding)
 *
 * Exercises the Stellar event pipeline against the real Go backend binary
 * end to end, with no test-only injection: a Warning event enters through
 * the designed production ingress (POST /api/stellar/events authenticated
 * with the shared agent token), travels through ProcessEvent (dedup →
 * evaluator with rule-based fallback → notification row → SSE broadcast),
 * and the critical-event arm drives the autonomous solve narrative
 * (investigating → root_cause → solving → solve record).
 *
 * The unit suites cover each piece with injected events one layer below the
 * breaks this spec exists to catch: #25490 documented both designed ingress
 * paths shipping dead for seven months while every test stayed green,
 * because the tests injected events at the correct route while production
 * traffic 404'd on a different one. This spec drives the exact wire path
 * (route + agent-token auth + CSRF header) that production traffic uses.
 *
 * The LLM half is deliberately not stubbed: with no provider configured
 * (the backend runs without provider credentials in this suite), ProcessEvent
 * falls back to FallbackEvaluate, the deterministic rule classifier, which
 * classifies CrashLoopBackOff as critical with a RestartDeployment
 * recommendation. The GA gate asks for the pipeline, not the model.
 *
 * Run with the fullstack-smoke discipline:
 *   FULLSTACK_SMOKE=1 PLAYWRIGHT_BASE_URL=http://localhost:8080 \
 *     npx playwright test e2e/stellar-solve-flow.spec.ts --project=chromium
 * or via scripts/run-fullstack-e2e.sh, which builds the backend with
 * KC_AGENT_TOKEN pinned to the constant below so the agent identity can
 * authenticate.
 */

// The Go backend serves both API and built frontend on port 8080.
const FULLSTACK_BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8080'

// The shared agent token the backend was started with (KC_AGENT_TOKEN).
// scripts/run-fullstack-e2e.sh and the fullstack workflow pin it to this
// exact value; a backend started without it rejects the bearer credential
// and the negative-arm test fails, which is the correct signal.
const STELLAR_E2E_AGENT_TOKEN = 'stellar-e2e-agent-token'

// Only run against the real Go backend — skip in default Vite dev server mode.
test.skip(
  () => !process.env.FULLSTACK_SMOKE,
  'Set FULLSTACK_SMOKE=1 or use npm run test:e2e:fullstack (see scripts/run-fullstack-e2e.sh)'
)

/** CSRF header value the /api group requires on state-changing requests. */
const CSRF_HEADER_VALUE = 'XMLHttpRequest'

/** How long to poll for the async pipeline to finish (ms). */
const PIPELINE_TIMEOUT_MS = 20_000

/** Poll interval while waiting for the async pipeline (ms). */
const PIPELINE_POLL_INTERVAL_MS = 500

/** How long to listen on the SSE stream for the solve narrative (ms). */
const SSE_COLLECT_TIMEOUT_MS = 20_000

/**
 * A resource name unique per run. The notification dedup key is
 * cluster:namespace:name:reason (STEP 1 in watches_eventprocessing.go) and
 * persists for the lifetime of the database row, so a fixed name would make
 * the second run of this spec a silent no-op (the dedup gate drops the
 * event before the notification is created).
 */
const RUN_SUFFIX = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const EVENT_RESOURCE = `pod-crashloop-${RUN_SUFFIX}`
const EVENT_NAMESPACE = 'default'
const EVENT_CLUSTER = 'stellar-e2e-cluster'

/** The expected dedup key ProcessEvent derives from the event below. */
const EXPECTED_DEDUPE_KEY = `ev:${EVENT_CLUSTER}:${EVENT_NAMESPACE}:${EVENT_RESOURCE}:CrashLoopBackOff`

/** The Warning event the agent path forwards, matching IncomingEvent's shape. */
const WARNING_EVENT = {
  cluster: EVENT_CLUSTER,
  namespace: EVENT_NAMESPACE,
  name: EVENT_RESOURCE,
  kind: 'Pod',
  reason: 'CrashLoopBackOff',
  message: 'Back-off 5m0s restarting failed container=main app=test',
  type: 'Warning',
  count: 5,
}

/** The subset of the notification JSON the assertions read. */
type StellarNotification = {
  id: string
  userId: string
  type: string
  severity: string
  title: string
  dedupeKey: string
}

/** One parsed SSE frame from /api/stellar/stream. */
type StellarSSEEvent = {
  type: string
  payload: Record<string, unknown>
}

test.describe('Stellar solve flow (real backend, agent-token ingress)', () => {
  test('dev-mode login issues the session cookie, not a GitHub redirect', async ({ request }) => {
    // The auth prerequisite for the user-facing reads below: GET
    // /auth/github with no OAuth client configured falls through to
    // devModeLogin, which creates the admin dev user and sets the HttpOnly
    // kc_auth JWT cookie. A 307 to the frontend callback (not to
    // github.com) is the success shape; a redirect to github.com means the
    // backend was started with OAuth credentials, which this suite does not
    // exercise.
    const res = await request.get(`${FULLSTACK_BASE}/auth/github`, {
      maxRedirects: 0,
    })
    expect(res.status()).toBe(307)
    const location = res.headers()['location'] ?? ''
    expect(location, 'login redirected to GitHub OAuth; expected dev-mode login').not.toContain(
      'github.com/login'
    )
  })

  test('a wrong agent token is rejected on the event-ingress route', async ({ request }) => {
    // The negative arm of the #25490 auth story: the shared agent token is
    // the only bearer credential this POST route accepts (constant-time
    // compare against KC_AGENT_TOKEN). A wrong token must 401 — if this
    // ever returns 202, the route has become an unauthenticated write
    // surface into the event pipeline.
    const res = await request.post(`${FULLSTACK_BASE}/api/stellar/events`, {
      headers: {
        'X-Requested-With': CSRF_HEADER_VALUE,
        Authorization: 'Bearer wrong-agent-token',
      },
      data: WARNING_EVENT,
    })
    expect(res.status()).toBe(401)
  })

  test('an ingested Warning event becomes a notification and drives the solve narrative', async ({
    request,
  }) => {
    // 1. Authenticate as the admin dev user: the dev-mode login sets the
    //    HttpOnly kc_auth cookie on the response. The Playwright request
    //    fixture keeps it in its jar for the API reads below; the raw cookie
    //    value is also captured for the SSE reader, which uses Node fetch
    //    (APIRequestContext cannot stream an infinite SSE body).
    const login = await request.get(`${FULLSTACK_BASE}/auth/github`, {
      maxRedirects: 0,
    })
    expect(login.status()).toBe(307)
    const authCookie = (await login.headersArray()).find(
      (header) => header.name.toLowerCase() === 'set-cookie' && header.value.startsWith('kc_auth=')
    )
    expect(authCookie, 'dev-mode login did not set the kc_auth cookie').toBeDefined()
    const cookieValue = authCookie!.value.split(';')[0]

    // 2. Subscribe to the SSE stream the frontend opens, before the event
    //    is posted so the live broadcast cannot race the subscription.
    //    System-user events are admin-only audience and the dev user is
    //    admin, so the notification and solve-narrative broadcasts must
    //    arrive on this stream.
    const sse = new StellarSSECollector()
    await sse.start(cookieValue)

    // 3. Drive the production ingress: the exact request kc-agent's
    //    forwardEventToStellar sends (POST /api/stellar/events, bearer
    //    agent token, CSRF header the /api group requires).
    const ingest = await request.post(`${FULLSTACK_BASE}/api/stellar/events`, {
      headers: {
        'X-Requested-With': CSRF_HEADER_VALUE,
        Authorization: `Bearer ${STELLAR_E2E_AGENT_TOKEN}`,
      },
      data: WARNING_EVENT,
    })
    // 202 Accepted is the IngestEvent contract: validation passed and the
    // event is processed asynchronously by the stellar-process-event
    // goroutine.
    expect(ingest.status()).toBe(202)
    await expect(ingest.json()).resolves.toEqual({ status: 'accepted' })

    // 4. The notification row is stored under the system user, whose rows
    //    are admin-audience only: the per-user /api/stellar/notifications
    //    read (scoped to the requesting user) deliberately does not return
    //    them, and the SSE stream is the surface the admin actually sees
    //    them on. Wait for the live notification broadcast carrying this
    //    event's dedupe key — a frame produced by ProcessEvent's
    //    broadcastToClients, not written by this test.
    await sse.waitForEvent('notification', PIPELINE_TIMEOUT_MS)
    const notification = await pollFor(
      () =>
        Promise.resolve(
          sse
            .events('notification')
            .map((event) => event.payload as unknown as StellarNotification)
            .find((item) => item.dedupeKey === EXPECTED_DEDUPE_KEY) ?? null
        ),
      PIPELINE_TIMEOUT_MS,
      `SSE notification with dedupe key ${EXPECTED_DEDUPE_KEY}`
    )

    // The rule-based evaluator classifies CrashLoopBackOff as critical and
    // the notification is stored under the system user.
    expect(notification.severity).toBe('critical')
    expect(notification.type).toBe('event')
    expect(notification.userId).toBe('system')
    expect(notification.title).toContain('CrashLoopBackOff')
    expect(notification.title).toContain(EVENT_RESOURCE)

    // 5. Critical events trigger the autonomous solve narrative. The solve
    //    record is created up front (status running) and the phases are
    //    broadcast on the stream; without a live LLM provider or k8s client
    //    the deterministic-fix arm cannot complete, but investigating and
    //    root_cause must have run and the solve must be bound to this event.
    try {
      await sse.waitForEvent('solve_started', SSE_COLLECT_TIMEOUT_MS)
      const solveStarted = sse.event('solve_started')
      expect(solveStarted).toBeDefined()
      expect(solveStarted?.payload['eventId']).toBe(notification.id)
      expect(typeof solveStarted?.payload['solveId']).toBe('string')

      // The phases are separate SSE frames: the backend broadcasts
      // 'investigating', writes the activity row, then broadcasts
      // 'root_cause'. waitForEvent(solve_started) can return while those
      // later frames are still in flight, so poll for the root_cause step
      // rather than snapshotting the moment solve_started is seen.
      await pollFor(
        () =>
          Promise.resolve(
            sse
              .events('solve_progress')
              .some((event) => event.payload['step'] === 'root_cause')
              ? 'root_cause'
              : null
          ),
        PIPELINE_TIMEOUT_MS,
        "solve_progress step 'root_cause'"
      )
      const progressSteps = sse.events('solve_progress').map(
        (event) => event.payload['step']
      )
      expect(progressSteps).toContain('investigating')
      expect(progressSteps).toContain('root_cause')
    } finally {
      // Stop reading the stream whatever the assertions conclude, so a
      // stalled stream cannot hang the worker past the test.
      sse.stop()
    }
  })

  test('the event-ingress POST without the CSRF header is refused', async ({ request }) => {
    // The /api group's RequireCSRF guard runs on this POST route like any
    // other mutating route. kc-agent sends the header; a plain cross-site
    // form post must not be able to write into the event pipeline.
    const res = await request.post(`${FULLSTACK_BASE}/api/stellar/events`, {
      headers: { Authorization: `Bearer ${STELLAR_E2E_AGENT_TOKEN}` },
      data: WARNING_EVENT,
    })
    expect(res.status()).toBe(403)
  })
})

/** Poll `fn` until it returns non-null, failing the test with `what` on timeout. */
async function pollFor<T>(
  fn: () => Promise<T | null>,
  timeoutMs: number,
  what: string
): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await fn()
    if (value !== null) return value
    if (Date.now() > deadline) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for ${what}`)
    }
    await new Promise((resolve) => setTimeout(resolve, PIPELINE_POLL_INTERVAL_MS))
  }
}

/**
 * StellarSSECollector reads /api/stellar/stream with Node's fetch, carrying
 * the kc_auth cookie captured from the dev-mode login, and parses the SSE
 * frames into {type, payload} records the assertions can filter by event
 * name.
 *
 * Node fetch is used rather than Playwright's APIRequestContext because the
 * stream is an infinite SSE response: APIRequestContext buffers the body
 * and only exposes it once complete, which never happens here. Node's
 * fetch streams response bodies natively.
 *
 * The stream is read with a bounded lifetime: the test stops the collector
 * in a finally block, so a stalled stream cannot hang the worker.
 */
class StellarSSECollector {
  private collected: StellarSSEEvent[] = []
  private controller = new AbortController()
  private started = false

  /**
   * Begin reading the stream. Resolves once the first heartbeat arrives
   * (the stream's own liveness frame), so the caller knows the
   * subscription is live before posting the event.
   */
  async start(cookie: string): Promise<void> {
    const response = await fetch(`${FULLSTACK_BASE}/api/stellar/stream`, {
      headers: { Accept: 'text/event-stream', Cookie: cookie },
      signal: this.controller.signal,
    })
    if (!response.ok || !response.body) {
      throw new Error(`SSE stream returned ${response.status}`)
    }
    void this.readBody(response.body)
    this.started = true
    await this.waitForEvent('heartbeat', 10_000)
  }

  private async readBody(body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let separator = buffer.indexOf('\n\n')
        while (separator !== -1) {
          const frame = buffer.slice(0, separator)
          buffer = buffer.slice(separator + 2)
          this.parseFrame(frame)
          separator = buffer.indexOf('\n\n')
        }
      }
    } catch {
      // Stream ended or aborted; collected events remain readable.
    }
  }

  private parseFrame(frame: string): void {
    let type = ''
    let data = ''
    for (const line of frame.split('\n')) {
      if (line.startsWith('event: ')) type = line.slice(7).trim()
      else if (line.startsWith('data: ')) data += line.slice(6)
    }
    if (!type || !data) return
    try {
      this.collected.push({ type, payload: JSON.parse(data) as Record<string, unknown> })
    } catch {
      // Non-JSON payloads stay as raw strings rather than dropping the frame.
      this.collected.push({ type, payload: { raw: data } })
    }
  }

  /** All collected events of one type, in arrival order. */
  events(type: string): StellarSSEEvent[] {
    this.assertStarted()
    return this.collected.filter((event) => event.type === type)
  }

  /** The first collected event of one type, if any. */
  event(type: string): StellarSSEEvent | undefined {
    this.assertStarted()
    return this.collected.find((event) => event.type === type)
  }

  /** Wait until at least one event of `type` arrives, or time out. */
  async waitForEvent(type: string, timeoutMs: number): Promise<void> {
    this.assertStarted()
    const deadline = Date.now() + timeoutMs
    while (!this.collected.some((event) => event.type === type)) {
      if (Date.now() > deadline) {
        throw new Error(
          `Timed out after ${timeoutMs}ms waiting for SSE event '${type}'; got [${this.collected
            .map((event) => event.type)
            .join(', ')}]`
        )
      }
      await new Promise((resolve) => setTimeout(resolve, PIPELINE_POLL_INTERVAL_MS))
    }
  }

  /** Stop reading the stream. */
  stop(): void {
    this.controller.abort()
  }

  private assertStarted(): void {
    if (!this.started) {
      throw new Error('SSE collector used before start() resolved')
    }
  }
}
