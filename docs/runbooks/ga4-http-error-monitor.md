# GA4 HTTP Error Monitor (ksc_http_error) Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/ga4-error-monitor.yml` (the `http-monitor` job),
`scripts/ga4-http-error-monitor.mjs`, `scripts/__tests__/ga4-http-error-monitor.test.mjs`

---

## Why This Matters

The console emits two distinct production-error surfaces to GA4, and they fail
for different reasons:

- `ksc_error` — a JavaScript exception (card render crash, uncaught rejection,
  runtime error), emitted from `emitError` in `web/src/lib/analytics-errors.ts`.
  Watched hourly and daily by the `monitor` job of the same workflow since the
  monitor's first landing.
- `ksc_http_error` — an API request that returned an unexpected HTTP status,
  timed out, or failed on the network, emitted from `emitHttpError` with
  `http_status` / `error_detail` / `error_page` params and wired at every
  failure arm of the `ApiClient` (`web/src/lib/api/client.ts`: non-OK statuses,
  timeouts, network TypeErrors on GET/POST/PATCH/PUT/DELETE).

An HTTP 500 burst from one backend endpoint, a 429 storm, or a timeout cascade
produces `ksc_http_error` rows and **no** `ksc_error` rows unless the failure
also crashes React — the `ksc_error` queries cannot see this class by
construction. `ksc_http_error` lost its only watcher when the external GA4
anomaly scanner went quiet (June 2026); issue
[#26412](https://github.com/kubestellar/console/issues/26412) records the gap
and the re-adding of this monitor.

## The monitor's contract

- **Cadence**: the `http-monitor` job runs on the same schedule as the hourly
  `ksc_error` job (primary `42 * * * *`, backup `49 * * * *`), with a 2-hour
  lookback and `HTTP_ERROR_THRESHOLD: 20` absolute count per `error_page`
  (against 5/50 for `ksc_error`: HTTP failures arrive in smaller volume and
  are throttled per page).
- **Density heuristic**: ≥3 users at ≥20 errors/user trips the same
  broken-polling-loop heuristic the `ksc_error` monitor uses, even below the
  absolute threshold.
- **Hostname filter**: `console.kubestellar.io` only — dev/preview traffic
  never pages anyone, matching both surviving `ksc_error` monitors.
- **Dimensions**: `dateHour` + `customEvent:error_page`. `error_page` is
  provably a registered custom dimension (both `ksc_error` monitors query it);
  `http_status` is **not** provably registered, so this monitor never queries
  it — the HTTP status reaches the issue body through `error_detail` strings
  the client recorded, not as a query dimension.
- **Dedup**: `[GA4-HttpError]`-prefixed issues labelled `ga4-http-error`;
  repeat spikes of the same page within the open-plus-recently-closed window
  (3 days) are folded onto the existing tracker, never re-filed.
- **Delegation**: aggregation, threshold, density, dedup matching and issue
  rendering live in `scripts/ga4-http-error-monitor.mjs` as pure functions
  (the `aggregate` CLI mode reads one JSON document from stdin and prints the
  decision). The workflow job runs only the GA4 query (which needs
  credentials) and the issue-filing loop. The suite
  `scripts/__tests__/ga4-http-error-monitor.test.mjs` (run in
  `pre-merge-gate.yml`'s repo-script suites step) is the review-time runner
  for the decision logic.

## Detection commands (manual fallback)

The monitor files issues automatically; to inspect the same data by hand:

```bash
# From the GA4 Data API: event count and users by error_page for the window.
# Replace <PROPERTY_ID> with secrets.GA4_PROPERTY_ID's value.
# The query body is scripts/ga4-http-error-monitor.mjs's httpErrorReportBody().
```

## Triage guide

- A single page with many users at low density points at one backend endpoint
  failing for everyone — check the endpoint server-side
  (`console_http_requests_total{method,route,status}` on `/metrics` for a
  self-hosted deployment, or the Netlify function logs for the hosted
  console).
- High density per user points at a client retry/polling loop hammering a
  failing endpoint — find the polling hook on the named page.
- The `authFetch` half is a known emitter-side gap (~130 consumer files call
  `authFetch`, which never calls `emitHttpError`; only the 68 `api.*` call
  sites report). A hosted endpoint serving 500s to every `authFetch` consumer
  reads as zero here while it happens — tracked separately in #26412's issue
  body as the emitter-side half.

## Related

- The `ksc_error` monitors: the `monitor` job of
  `.github/workflows/ga4-error-monitor.yml`, `ga4-error-regression.yml`,
  `ga4-mobile-monitor.yml`
- `docs/runbooks/ga4-regression-no-alert.md` (the workflow-failure alert
  catch-all that covers this workflow's own failures)
- Issue [#26412](https://github.com/kubestellar/console/issues/26412) (the
  monitoring gap this monitor closes)
