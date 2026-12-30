# Runbook: `kubestellar-console-bot` Roundtrip Failures

This runbook covers triage of the nightly `Console App Roundtrip`
workflow (`.github/workflows/console-app-roundtrip.yml`). The workflow
creates a throwaway issue via the `kubestellar-console-bot` GitHub App
and verifies GitHub attributes the result to the App so the rewards
classifier can distinguish console-submitted issues from ones opened
directly on github.com.

When the workflow fails it opens a tracking issue labelled
`console-app-roundtrip-failure` / `priority/critical`. That issue is
the entry point for this runbook. (The workflow applied a third label,
`ai-needs-human`, until 2026-04-25 (`9ed489583`) removed it from every
automated failure issue; a live roundtrip tracker that carries it
today got it from a human or another workflow, not from this one.)

**How the tracking issue stays current
([#25253](https://github.com/kubestellar/console/issues/25253)):** when
the failure step finds an already-open tracking issue, it appends one
dated `**Still failing** (roundtrip-failed YYYY-MM-DD)` comment per
calendar day (deduped against the issue's 20 most recent comments, so a
manual same-day re-run does not double-comment) and links the failing
run for triage. The reuse branch is an append, not a skip, since the
workflow-file half of #25253 landed. The run history command remains
the cross-check that the append actually happened on a given day:

```bash
gh run list --repo kubestellar/console \
  --workflow=console-app-roundtrip.yml --limit 5 \
  --json conclusion,createdAt,url
```

**Historical gap (fixed):** the append was not always there. The check
failed 51 consecutive daily runs (2026-10-15 through 2026-12-04; last
success 2026-10-14T06:22:39Z) while the then-open tracking issue
#24337 received zero failure comments after 2026-10-24, despite the
owner's instruction that "subsequent failures append here" - the reuse
branch logged `Issue already open: #<N>` and returned without
commenting, an append mechanism the workflow never had until #25253.

## What the workflow checks

Two independent signals, in order of authority:

1. **Primary — `issue.user.login` equals `kubestellar-console-bot[bot]`.**
   GitHub stamps `.user` from the auth token that made the POST. A
   regular user cannot forge the `[bot]` suffix. If this check fails,
   the App itself is broken or misconfigured.
2. **Secondary — `issue.performed_via_github_app.slug` equals
   `kubestellar-console-bot`.** This is the older field the rewards
   classifier historically read. It is now emitted as a **warning
   only** — GitHub has a long-standing quirk of returning `null` for
   this field on bot-authored issues even when `.user` is correct
   (see issue #9875).

A missing `performed_via_github_app` does NOT fail the roundtrip.
Only a mismatched `.user.login` does.

## Failure phases and what to do

### Phase 1 — Label bootstrap failed

Symptom in the run log:

```
::error::Failed to create label 'test/auto-delete' — HTTP <code>
```

Expected HTTP codes:

- `201` — label created by this run.
- `422` — another run created the label between our GET and POST; the
  workflow treats this as success (idempotent).
- Anything else — real failure.

Triage:

1. Visit `https://github.com/kubestellar/console/labels` and confirm
   `test/auto-delete` exists.
2. If it does not exist, create it manually with color `ededed` and
   description
   `Ephemeral label for console-app-roundtrip; tagged issues auto-close and auto-lock.`
3. Re-run the workflow.

### Phase 2 — Credential exchange failed

Symptom:

```
::error::Failed to obtain installation token
```

Triage:

1. Check the three secrets on `kubestellar/console`:
   - `KUBESTELLAR_CONSOLE_APP_ID`
   - `KUBESTELLAR_CONSOLE_APP_INSTALLATION_ID`
   - `KUBESTELLAR_CONSOLE_APP_PRIVATE_KEY`

   Run:
   ```bash
   unset GITHUB_TOKEN && gh secret list --repo kubestellar/console \
     | grep KUBESTELLAR_CONSOLE_APP
   ```

2. In GitHub → `kubestellar` org → Settings → GitHub Apps, open the
   `kubestellar-console-bot` App:
   - Confirm the App is not suspended.
   - Confirm the private key has not expired or been revoked.
   - Confirm the installation on `kubestellar/console` is still
     active with `Issues: Read & write`.

3. If the private key was rotated, update the
   `KUBESTELLAR_CONSOLE_APP_PRIVATE_KEY` repo secret. Re-run the
   workflow.

### Phase 3 — Issue creation failed

Symptom:

```
::error::Issue creation failed — HTTP <code>
```

Common codes:

- `403` — App lacks `issues: write` on the target repo, or the App
  was uninstalled. Re-install the App on the repo and re-run.
- `404` — target repo does not exist or is private and the App has
  no access. Confirm `TEST_REPO_OWNER` and `TEST_REPO_NAME` in the
  workflow env.
- `422` — label the workflow asked to apply (`test/auto-delete`) does
  not exist, or body/title is malformed. Fall back to Phase 1.

### Phase 4 — Primary attribution check failed

Symptom:

```
::error::Attribution contract violated — issue.user.login mismatch
  expected: 'kubestellar-console-bot[bot]'
  got:      '<something-else>'
```

This means the App did successfully create the issue but GitHub
attributed it to a different user. Either:

- The App was renamed. Update `EXPECTED_USER_LOGIN` and
  `EXPECTED_SLUG` env in `.github/workflows/console-app-roundtrip.yml`
  to the new slug (and open a follow-up PR to align
  `DefaultConsoleAppSlug` in `pkg/api/handlers/feedback/github_app_auth.go`).
- The installation token credential does not belong to the expected
  App. Re-check the three `KUBESTELLAR_CONSOLE_APP_*` secrets; they
  may point at a different App now.
- `EXPECTED_USER_LOGIN` is out of sync with `EXPECTED_SLUG`. The
  convention is `<slug>[bot]`; update both together.

### Phase 4.5 — Secondary check warning

Symptom (non-fatal, workflow still succeeds):

```
::warning::performed_via_github_app is null on issue #<N>
```

This is a known GitHub API quirk and is not actionable by itself. If
the warning persists for more than two weeks across multiple App
installations, open an upstream ticket with GitHub Support referencing:

- Issue number created by the workflow run (the run log has it).
- The response body from the `GET /repos/.../issues/<N>` call made by
  the workflow with `GITHUB_TOKEN` — showing `.user.login` is a bot
  but `.performed_via_github_app` is null.

The rewards classifier (`pkg/api/handlers/rewards/handler.go`
`isConsoleAppSubmitted`) currently reads `performed_via_github_app`.
If GitHub permanently drops that field, switch the classifier to read
`.user.login` as its primary signal as a follow-up PR; the attribution
enforcement gate in production is a Phase 2 rollout and is currently
disabled (no `CONSOLE_APP_ATTRIBUTION_CUTOFF` env var set), so a
missing field does not currently affect points.

## Re-running the workflow

```bash
unset GITHUB_TOKEN && gh workflow run console-app-roundtrip.yml \
  --repo kubestellar/console
```

Then watch:

```bash
unset GITHUB_TOKEN && gh run list --repo kubestellar/console \
  --workflow=console-app-roundtrip.yml --limit 3
```

## Closing the failure issue

Once the workflow passes one full run, close the
`console-app-roundtrip-failure` issue manually. The workflow does not
auto-close it because a single green run is not enough evidence to
retire a known-broken signal — wait for two consecutive greens in a row.

## Incident record: 51-day silent streak (2026-10-15 onward)

The reuse-branch gap above has one confirmed incident on record,
filed as [#25253](https://github.com/kubestellar/console/issues/25253):

- **Streak**: every daily run failed from 2026-10-15 through at least
  2026-12-04 (last success 2026-10-14T06:22:39Z; 50/50 `failure` in the
  50-run window checked on 2026-12-04, including that morning's run
  47279816553).
- **Silence**: the open tracking issue of the period (#24337,
  hold-labeled and owner-parked on the secrets fix) received its last
  comment on 2026-10-24T14:24:48Z and its last event (an unrelated
  label sweep) on 2026-11-07. Forty-one consecutive daily failures
  after the owner's "subsequent failures append here" instruction
  produced zero appends, because the reuse branch had no append path.
- **Run-log proof**: run 47279816553 logged `Issue already open:
  #24337` at 2026-12-04T06:15:04Z and wrote nothing to the issue.
- **What was actually broken**: per the owner's parked diagnosis on
  #24337, the `KUBESTELLAR_CONSOLE_APP_*` repo secrets point at the
  `hivecommons-hive` App instead of `kubestellar-console-bot`
  (Phase 4 attribution mismatch). That fix is owner-side; this runbook
  does not retry it.

The workflow-file half of #25253 closed the reporting gap: the reuse
branch now appends one dated comment per calendar day, so this streak
cannot silently recur. A quiet tracking issue again means what it
should - no failure that day. The underlying secrets fix remains
owner-side and parked.
