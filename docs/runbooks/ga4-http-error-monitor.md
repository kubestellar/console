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
- **Dimensions**: `dateHour` + `customEvent:error_page` for detection; a
  second query adds `customEvent:error_detail` per page to fill the issue
  body's "Top Error Messages" section (the same second query the `ksc_error`
  job runs). `error_page` is provably a registered custom dimension (both
  `ksc_error` monitors query it); `http_status` is **not** provably
  registered, so this monitor never queries it — the HTTP status reaches
  the issue body through `error_detail` strings the client recorded, not
  as a query dimension.
- **Dedup**: `[GA4-HttpError]`-prefixed issues labelled `ga4-http-error`
  (the job creates the label with color `b45309` if it does not exist, the
  same getLabel/createLabel fallback `ga4-mobile-monitor.yml` uses — the
  label must exist before it is used as both a query filter and an issue
  label, or the label-filtered dedup base stays empty. A `createLabel` 422
  `already_exists` is treated as success: the outer `getLabel` catch also
  fires on transient 5xx/secondary-rate-limit 403 while the label already
  exists, and failing that window's run after the GA4 query but before
  filing would be a silent missed-detection hour); repeat spikes of the
  same page within the open-plus-recently-closed window (3 days) are folded
  onto the existing tracker, never re-filed, whether or not the per-user
  density suffix (`[N/user]`) appears on either title.
- **Delegation**: aggregation, threshold, density, dedup matching and issue
  rendering live in `scripts/ga4-http-error-monitor.mjs` as pure functions
  (the `aggregate` CLI mode reads one JSON document from stdin and prints the
  decision — created, duplicate-skipped and cap-suppressed counts are
  separate fields so a postmortem can tell a repeat spike from a suppressed
  one). The workflow job runs only the GA4 queries (which need
  credentials) and the issue-filing loop. The suite
  `scripts/__tests__/ga4-http-error-monitor.test.mjs` (run in
  `pre-merge-gate.yml`'s repo-script suites step) is the review-time runner
  for the decision logic.

## Detection commands (manual fallback)

The monitor files issues automatically; to check whether it missed a real
burst, reproduce its decision offline, then probe GA4 directly:

```bash
# 1. Render the exact GA4 query body the monitor sends (no credentials
#    needed — the query-body builder is a pure export of the tested script):
node -e "import('./scripts/ga4-http-error-monitor.mjs').then(m => console.log(JSON.stringify(m.httpErrorReportBody(), null, 2)))"

# 2. Run that body against the GA4 Data API (needs a service account with
#    analytics.readonly; PROPERTY_ID is secrets.GA4_PROPERTY_ID's value):
curl -s -X POST \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "Content-Type: application/json" \
  -d @query-body.json \
  "https://analyticsdata.googleapis.com/v1beta/properties/PROPERTY_ID:runReport"

# 3. Feed the response through the monitor's own decision logic
#    (aggregation, threshold, density heuristic) and read the verdict:
echo '{"response": <paste the runReport data object>, "existingTitles": [], "options": {"threshold": 20, "lookbackHours": 2, "maxIssues": 3}}' \
  | node scripts/ga4-http-error-monitor.mjs aggregate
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
