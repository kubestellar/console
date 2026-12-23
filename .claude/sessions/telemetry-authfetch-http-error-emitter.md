# telemetry session 2026-12-23: console #26412 emitter half (authFetch -> ksc_http_error)

Repo rotation: console (this lane's least recently covered repo -
tap #1184/#1185, mcp #1804 and marketplace #1500 all landed Dec 23,
kb #4386/#4430 Dec 22, docs #8189/#8190 Dec 22; console's own last
telemetry merge was #26081 Dec 18 with #26170 Dec 20). Lease bead
telemetry:kubestellar/console#0:1.

## The finding (the deferred emitter half of this lane's own #26412)

#26412's third bullet ("the authFetch half widens it") named the gap
and explicitly did not track it: ~130 consumer files (157 call sites
outside lib/api/) call authFetch, the raw-Response fetch wrapper in
web/src/lib/api/client.ts. The wrapper marks backend health and
handles 401 but never called emitHttpError, so every failure on
those sites was invisible to the GA4 ksc_http_error surface - the
same surface #26412's monitor half (PR #26420, scanner) re-armed.
An endpoint serving 500s to authFetch consumers reads as zero in
every GA4 surface while the hourly ksc_error monitor stays green.

Verified before editing on main @ 9905d221: emitHttpError has 15
call sites in client.ts, all inside ApiClient.get/post/patch/put/
delete; authFetch had none. No other open tracker covers it
(searched authFetch, ksc_http_error; #8125 closed 2026-04-15 is the
deliberately-deferred handle401-on-401 question, different change;
#26416 dedupe does not list it).

## What shipped (branch telemetry/authfetch-http-error-emitter)

- web/src/lib/api/client.ts: emitAuthFetchHttpError(httpStatus,
  input) helper + three emission arms in authFetch - non-ok
  responses (status), AbortError/TimeoutError rejections
  ('timeout'), network TypeErrors ('network'). The detail is
  `authFetch <extractRequestPath(input)>` capped at 120 chars
  (named constants), never the response body: authFetch callers
  stream the body themselves (kagentBackend.ts:151 and
  kagentiProviderBackend.ts:256 call resp.body.getReader() after
  it resolves), so the wrapper must not consume it. TimeoutError
  is matched in addition to isAbortError because authFetch's own
  AbortSignal.timeout() rejects with a TimeoutError DOMException,
  which isAbortError (AbortError only) misses - the ApiClient
  methods use manual controllers so they never hit this.
  No filtering is done caller-side: emitHttpError already drops
  auth statuses (401/403), timeouts and demo mode, and applies
  the per-page 5-minute throttle; the wrapper passes 401 through
  and the sink classifies (a test pins this).
- web/src/lib/api/__tests__/client.test.ts: 8 new arms in the
  authFetch describe block (55 -> 56 tests in the file): non-ok
  500 emission, normalized-path detail via the extractor mock
  (mockImplementation, not mockReturnValueOnce - the wrapper calls
  the extractor twice per request and a Once value only covers the
  handle401 call), no emission on ok, 401 pass-through, network
  TypeError emission, AbortError timeout emission, TimeoutError
  timeout emission, and body-preservation (returned Response is
  the same object and still text()-readable after a 500 emission).
- changelog.d/fixed-authfetch-http-error-emission.md: fragment
  (web/src/ is a REQUIRED_PREFIX for the gate).
- This session note.

## Verification

- client.test.ts 56/56 (48 baseline + 8 new; red-first: the 7
  emission arms fail without the client.ts change - verified by
  running them before the implementation was written, first run
  1 failed on the mock-shape question, then all failed pre-fix).
- Sibling suites re-run green: api-methods 24/24, backend 61/61,
  api.test 15/15, analytics-http-error 9/9, analytics-errors +
  errors-coverage 107 total, crdFetchers404 (the #25828
  authFetch-consuming fetchers) green, no-magic-numbers 7/7.
- npx eslint on both changed files: clean. npx tsc --noEmit -p .:
  clean. scripts/check-changelog-fragment.mjs on the exact PR file
  set: exit 0.

## Boundaries kept

- No file under .github/workflows/ is touched (nothing here needs
  one; the monitor half is #26420's).
- No credentials, endpoints or literal GA4 values in the diff; the
  emission only names the event through the existing sink.
- #26412 stays open until its workflow half merges; this PR is the
  emitter half and cites it, does not close it (the monitor PR
  carries the closure).
- PR 26420 (scanner's monitor half, awaiting owner approval) was
  not touched, not rebased, not commented on beyond what the issue
  thread already records.
