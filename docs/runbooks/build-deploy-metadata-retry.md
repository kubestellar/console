# Build and Deploy KC — Metadata Extraction Retry Runbook

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/build-deploy.yml`
(steps `Extract metadata` in the `build` and `merge` jobs)

---

## Current Status

**Fixed for the failure class (2026-12-10, issues #25658 / #25659):**
both metadata steps run the pinned `docker/metadata-action` once with
`continue-on-error`, back off 30s on failure, re-run it once, and fail
the job for real only when both attempts fail. The build steps' label
inputs read the first successful attempt through a fallback chain, so
a green first attempt changes nothing about the built image.

---

## What This Runbook Covers

The `build` (per-arch) and `merge` (manifest) jobs of
`Build and Deploy KC` call `docker/metadata-action` before any image
work. That action resolves image tags and labels through the GitHub
API, and on a transient GitHub 5xx it fails with a bare
`##[error]Server Error` and no underlying cause.

## The Incident

Main push run
[#48496228666](https://github.com/kubestellar/console/actions/runs/48496228666)
(2026-12-10, head `ca37b46`) failed the
`build (linux/arm64, ubuntu-24.04-arm, arm64)` leg 25 seconds in, at
the `Extract metadata` step, with exactly that signature:

- the `build (linux/amd64)` twin on the **same commit, same
  Dockerfile** succeeded (4m47s), so the commit was not the cause;
- the source PR #25651 touched a GA4 metrics query; it did not touch
  the Docker build context, the workflow file, or anything the
  metadata step reads;
- no other check on that head was red.

The merge job and deploy never ran, so the main deploy was lost to one
transient API error on one matrix leg. The workflow already carried a
retry ladder for its build steps (public.ecr.aws 429s); the metadata
steps had none.

## The Fix

Both `Extract metadata` steps now use the same retry shape the build
steps established:

1. first attempt `id: meta1` with `continue-on-error: true`;
2. a `Back off before metadata retry` step, gated on
   `steps.meta1.outcome == 'failure'`, sleeping 30s with a `::warning::`;
3. a second attempt `id: meta`, gated on the same condition, using the
   **same pinned action SHA** as the first attempt;
4. a `Fail on metadata extraction failure` step that exits 1 only when
   **both** attempts failed, so a persistent outage still fails the job
   attributably instead of building unlabelled images;
5. the three build steps' `labels:` inputs read
   `${{ steps.meta1.outputs.labels || steps.meta.outputs.labels }}`
   (the same fallback-chain shape the digest export uses), because when
   the first attempt succeeds the `id: meta` retry is skipped and a
   bare `steps.meta.outputs.labels` reference would resolve empty.

The drift suite
`scripts/__tests__/build-deploy-metadata-retry-drift.test.sh` (wired in
`.github/workflows/build-deploy-metadata-retry-drift.yml`) pins all
five properties red-first: removing the `continue-on-error`, the
backoff gate, the retry step, the pinned SHA on the retry, the
hard-fail step, or the label fallback chain fails CI with this
runbook's link.

## Recovery (reading a still-red run)

- **One leg red at `Extract metadata`, `Server Error`, the twin green**
  — that is the pre-fix signature; the retry should have absorbed it.
  If it recurs on the fixed workflow, both attempts hit the 5xx window:
  check <https://www.githubstatus.com/> before touching anything; a
  green re-run or the next push settles it.
- **Both legs red at `Extract metadata`** — not this failure class;
  suspect the workflow file or the action pin (a bad pin fails
  startup, a changed API fails uniformly). Compare against the last
  green main run before the change.
- **The hard-fail step red (`Metadata extraction failed twice`)** — the
  retry ladder worked as designed: the API was down through both
  attempts. Re-run once GitHub status is green; do not revert the
  ladder.
- **PR builds** never push images, but the same metadata step runs, so
  a PR red at `Extract metadata` with the same `Server Error` signature
  is the same transient class — re-run, do not chase the diff.

---

*Drift guard: `scripts/__tests__/build-deploy-metadata-retry-drift.test.sh`
(wired by `.github/workflows/build-deploy-metadata-retry-drift.yml`).*
