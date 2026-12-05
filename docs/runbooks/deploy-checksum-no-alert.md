# `deploy.sh.sha256` Checksum Update — No Failure Alert Runbook (RESOLVED, with one backfill repair)

**Repository:** `kubestellar/console`
**Applies to:** `.github/workflows/deploy-checksum.yml`

---

## Current Status

**Fixed, with one backfill repair (2026-12-05).** `deploy-checksum.yml`'s
`update-checksum` job now has a self-contained `if: failure()` step (the
same pattern used by `console-app-smoke.yml`) that opens/dedupes a
`priority/critical`, `deploy-checksum-failure`-labeled issue, and the job
was granted `issues: write` alongside the `contents: write` it already
had. Tracking issue
[#24053](https://github.com/kubestellar/console/issues/24053) is closed.
The "Why The Catch-All Doesn't Help As-Is" and "Detecting Drift Today"
sections below are kept for historical reference and as a manual fallback
if the failure-alert step itself is ever suspected of not firing.

**The blind spot the alert cannot cover (and the 84-day drift it left):**
the `if: failure()` step only fires on a run that fails AFTER it exists.
The one failure that had already happened stayed invisible: run
34622531462 (2026-09-11, the push that landed #23281's `deploy.sh` change)
failed with `! [rejected] main -> main (fetch first)` — a concurrent push
to `main` won the race — and the alert step did not land until 2026-10-07
(#24055), four weeks later. No `deploy-checksum-failure` issue was ever
filed for it. Because the workflow is path-filtered on `deploy.sh` and
`deploy.sh` did not change again, no subsequent run regenerated the
checksum, and `deploy.sh.sha256` stayed pinned to the pre-#23281 script
for 84 days (2026-09-11 to 2026-12-05) while the documented
`curl | sha256sum -c | bash` path returned `deploy.sh: FAILED` for every
user who tried it. Verified 2026-12-05 with the manual check in
"Detecting Drift Today": `main`'s `deploy.sh` hashed to
`dc7e9923...` while `deploy.sh.sha256` still recorded `5e021f2f...`.
The repair is the runbook's own manual fix — regenerate and push
(`sha256sum deploy.sh > deploy.sh.sha256`) — and is now guarded by
`scripts/__tests__/deploy-checksum-drift.test.sh`, which fails whenever
the committed `deploy.sh.sha256` stops matching the committed `deploy.sh`
so the drift class cannot outlive a single missed run again.

## Why This Matters

`deploy.sh` documents a security-conscious install path for users who don't
want to blindly pipe a downloaded script into `bash`:

```bash
curl -sSL https://raw.githubusercontent.com/kubestellar/console/main/deploy.sh -o deploy.sh
curl -sSL https://raw.githubusercontent.com/kubestellar/console/main/deploy.sh.sha256 -o deploy.sh.sha256
sha256sum -c deploy.sh.sha256
bash deploy.sh
```

`deploy-checksum.yml` is the only thing keeping `deploy.sh.sha256` in sync
with `deploy.sh`: it runs on every push to `main` that touches `deploy.sh`,
regenerates the checksum, and commits it back. If that commit/push step fails
silently (branch protection rejecting a direct push, a race with another
concurrent push to `main`, a transient permissions problem, etc.), the
checksum file goes stale and **every user who follows the documented
verification steps gets a `sha256sum: FAILED` mismatch** — or, worse, doesn't
check the exit code and proceeds anyway, defeating the purpose of the
checksum. There is currently no automated signal that this has happened; the
drift would only surface when a user reports it or a maintainer happens to
diff the two files.

## Why The Catch-All Doesn't Help As-Is

`.github/workflows/workflow-failure-issue.yml`'s `workflow_run` trigger only
opens an issue when:

```yaml
if: >-
  github.event.workflow_run.conclusion == 'failure' &&
  (github.event.workflow_run.event == 'schedule' ||
   github.event.workflow_run.event == 'workflow_dispatch' ||
   (github.event.workflow_run.name == 'Build and Deploy KC' &&
    github.event.workflow_run.head_branch == 'main'))
```

`deploy-checksum.yml` runs on `push`, not `schedule`/`workflow_dispatch`, and
it isn't `Build and Deploy KC`. Simply adding its `name:` to the catch-all's
`workflows:` list (the fix used for every other gap in this runbook
directory) would be a no-op here — the `if:` condition would still filter the
event out. This workflow needs either its own `if: failure()` alert step
(the pattern already used by `auth-login-smoke.yml` and
`console-app-smoke.yml`), or a dedicated `(name == '...' && event == 'push' &&
head_branch == 'main')` clause added to the catch-all's condition.

## Detecting Drift Today

The committed state is checked by
`scripts/__tests__/deploy-checksum-drift.test.sh` (fails when
`deploy.sh.sha256` does not match the committed `deploy.sh`), and the live
`main` state can be checked by hand:

```bash
curl -sSL https://raw.githubusercontent.com/kubestellar/console/main/deploy.sh | sha256sum
cat <(curl -sSL https://raw.githubusercontent.com/kubestellar/console/main/deploy.sh.sha256)
```

If the two hashes don't match, the checksum is stale. Also check for a recent
failed run:

```bash
gh run list --repo kubestellar/console --workflow=deploy-checksum.yml --limit 10
```

Remember the timing blind spot when reading a green Actions tab: the
`if: failure()` alert only covers failures from runs that started after
2026-10-07. A failure before that date (like run 34622531462) produced no
issue, and the drift it left persists until `deploy.sh` changes again or
someone runs the manual check above — the Actions tab alone shows nothing
red once the failed run scrolls out of view.

## Proposed Fix

~~Add a self-contained `if: failure()` step to `deploy-checksum.yml`'s
`update-checksum` job (same pattern as `console-app-smoke.yml`), and grant
the job `issues: write`. This workflow lives under `.github/workflows/`,
which this agent's token cannot push to — applying the diff requires a
maintainer or an `ISSUES_PRS_MERGE`-tier agent.~~ Applied — see "Current
Status" above.

~~A scheduled or push-triggered committed-state drift check, so a stale
checksum is caught even when no new `deploy-checksum.yml` run occurs to
fail.~~ Covered in-repo by
`scripts/__tests__/deploy-checksum-drift.test.sh` (see "Detecting Drift
Today"); wiring that suite into a CI workflow is a one-line step addition
for a workflows-permission lane, since it lives under
`.github/workflows/`.

## Escalation

Treat a confirmed stale `deploy.sh.sha256` as `priority/critical`: it breaks
a documented security verification step for every new cluster install via
the `curl | sha256sum -c | bash` path until fixed. Regenerate manually with
`sha256sum deploy.sh > deploy.sh.sha256` and push directly if the workflow
itself is broken.
