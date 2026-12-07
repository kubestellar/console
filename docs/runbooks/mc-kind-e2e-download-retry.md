# Mission Control Kind E2E — Tool Download Retry Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/mission-control-kind-e2e.yml`
(steps `Install kind CLI`, `Install kubectl`)

---

## Current Status

**Fixed for the failure class (2026-12-07, issue #25414):** both tool
download steps run `curl` inside a `for attempt in 1 2 3` loop, with
`--connect-timeout 15 --retry 3 --retry-all-errors` on the curl itself.
The SHA256 pins still run after the download and remain the verdict that
the right bytes arrived. See "Recovery" below for reading a run that
still fails.

---

## What This Runbook Covers

The nightly Mission Control Kind E2E job downloads two binaries before
the test runs: `kind` from `github.com/kubernetes-sigs/kind/releases`
and `kubectl` from `dl.k8s.io`. Both are SHA256-pinned (issue #20490).
Until this fix, both steps were a bare `curl -sSL` with no retry, so a
single dropped TLS connection failed the whole nightly job.

## The Incident

Run [#47753462263](https://github.com/kubestellar/console/actions/runs/47753462263)
(2026-12-07 05:03 UTC, nightly `cron: '0 5 * * *'` on `main`) failed the
`Install kubectl` step after the job had already built the frontend and
both Go binaries:

```
curl -sSL "https://dl.k8s.io/release/v1.31.4/bin/linux/amd64/kubectl" \
  -o /tmp/kubectl
echo "${KUBECTL_SHA256}  /tmp/kubectl" | sha256sum --check
sudo install /tmp/kubectl /usr/local/bin/kubectl
kubectl version --client
##[error]curl: (35) TLS connect error: error:0A000126:SSL routines::unexpected eof while reading
##[error]Process completed with exit code 35.
```

curl exit 35 (`CURLE_SSL_CONNECT_ERROR`, "TLS connect error … unexpected
eof while reading") means the TLS handshake to `dl.k8s.io` was severed
mid-handshake by the network path — a transient infrastructure failure,
not a bad URL, not a bad SHA256 pin, and not a code defect. The run
before it (2026-12-06) and the ten runs before that were green. No
merge could have caused it; there is nothing to revert.

The cost of the single connection: a ~40-minute job slot (frontend
build, two Go builds, Playwright install) that had already spent its
budget, plus the workflow-failure monitor filing issue #25414 and
paging the on-call path for a network blip.

## What the Fix Pins

Both install steps now use the same shape:

```bash
for attempt in 1 2 3; do
  if curl -sSL --connect-timeout 15 --retry 3 --retry-all-errors \
    "<release URL>" -o /tmp/<tool>; then
    break
  fi
  echo "::warning::<tool> download failed on attempt ${attempt}/3, retrying in 10s..."
  [ "$attempt" -lt 3 ] || exit 1
  sleep 10
done
echo "${SHA256}  /tmp/<tool>" | sha256sum --check
```

Why each flag:

- **`for attempt in 1 2 3`** — a fresh TCP+TLS connection each attempt;
  a blip on one connection path rarely repeats three times.
- **`--retry 3 --retry-all-errors`** — curl re-attempts transient
  transport errors *inside* one attempt (default `--retry` covers only
  a subset and would not re-attempt exit 35).
- **`--connect-timeout 15`** — a connection that hangs without erroring
  cannot burn the 60-minute job budget before the loop gets its turn.
- **`sha256sum --check` after the loop** — the supply-chain pin
  (#20490) still runs regardless of which attempt produced the file;
  retrying the download cannot weaken it.

The retry loop's failure mode is deliberately loud (`exit 1` after the
third attempt) rather than soft: a download that fails three times on
fresh connections is a real outage worth a red run, not a blip.

## Detecting a Recurrence

- The step log shows `::warning::<tool> download failed on attempt
  N/3, retrying in 10s...` for each failed attempt. One warning line
  followed by success means the retry absorbed the blip — no action
  needed.
- The step fails with the curl error after the third attempt and the
  `::warning::` lines show `3/3` — treat as a real download-endpoint
  outage: check the `dl.k8s.io` / GitHub release status pages before
  touching the workflow.
- `sha256sum --check` failing after a successful download means the
  endpoint served the wrong bytes — do NOT retry; that is a
  supply-chain event, not a transient failure.

## Do Not Revert

Run #47753462263 failed on the first TLS connection with no retry, and
the ten prior nightlies were green — the failure is intermittent by
nature, so "it passes most nights" is not evidence the retry is
unnecessary. The retry costs at most 30 seconds of sleep on the rare
failed attempt. Removing the loop re-opens the single-connection
failure mode this runbook documents.

## Drift Guard

This runbook and the workflow's retry loops are pinned by
`scripts/__tests__/mc-kind-e2e-download-retry-drift.test.sh`
(wired in `.github/workflows/mc-kind-e2e-download-retry-drift.yml`),
which fails if the retry loops, the `--retry`/`--connect-timeout`
flags, or the SHA256 verification are removed from either install
step.
