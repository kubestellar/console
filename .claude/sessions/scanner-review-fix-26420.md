# Session: kubestellar/console #26420 — review fix, ga4-http-error monitor

Date: 2026-12-23. Branch `scanner/fix-ga4-http-error-monitor-26412`, PR
console#26420 (feat: monitor the ksc_http_error client-side HTTP error
surface in GA4, issue #26412). Auto-fix attempt 1/6 on the review's six
findings, pushed as one follow-up commit on the PR branch.

## The findings and what landed

1. **[high] the `ga4-http-error` label never existed** — the job both
   filtered `listForRepo` by it and passed it to `issues.create` without
   ever creating it (verified against the live repo: 404). Either GitHub
   rejects the unknown name (monitor dead on the first spike) or drops it
   silently (dedup base empty forever → the same page re-files 3
   issues/hour for the 3-day window). Fix: getLabel / catch-createLabel
   (`color: b45309`, per #26412's own spec) before the dedup listing —
   the same fallback `ga4-mobile-monitor.yml` runs.
2. **[low] "Top Error Messages" was permanently the not-captured
   fallback** — the workflow never passed `details`, and a Map cannot
   survive the CLI's JSON round-trip anyway. Fix (option b): added the
   second detail query (mirroring the ksc_error job's, keyed by
   `error_page`), passed it as a plain object, and made
   `renderDetailLines` accept both the object shape and a Map
   (`lookupDetails`). Reworded the how-to-fix bullet to match.
3. **[low] cap-skips counted as duplicates** — `evaluateHttpErrors`
   broke out of the loop adding `candidates.length - spikes.length` to
   `skippedDuplicates`. Fix: new `skippedByCap` field; also reordered to
   dedup-before-cap so each candidate lands in exactly one bucket (the
   old break-shape double-counted a deduped candidate as a cap-skip when
   the cap was reached after dedup hits).
4. **[low] density-suffix transitions broke dedup** — `normalizeTitle`
   folded digits but not the `[N/user]` suffix's presence, so a page
   filed at high density re-filed once it dropped below the line. Fix:
   strip the trailing `\s*\[\d+/user\]$` in `normalizeTitle`; both
   directions now fold.
5. **[low] runbook's manual-fallback section was comments only** —
   filled it with the runnable node one-liner (httpErrorReportBody), a
   curl runReport template, and the offline-decision pipe through the
   aggregate CLI.
6. **[info] no CLI-contract test** — the suite only exercised the pure
   functions; `execFileSync`'s stdin/stdout/exit-code shape was
   untested. Added three spawnSync tests (happy path with details,
   dedup+counts across the JSON boundary, exit-2 matrix + --help).

Suite: 16 → 23 tests, all green; docs-index drift, script-suite wiring
ratchet and the changelog-fragment gate all still pass (scripts/,
docs/runbooks/ and .github/ are exempt paths — no fragment needed).

## The one semantic call worth recording

Dedup-before-cap (finding 3's rework) changes one observable: a
candidate past the cap that also matches an existing tracker now counts
as `skippedDuplicates`, not `skippedByCap`. Nothing was lost to the
flood guard in that case (the tracker already covers it), so the
cap count never overstates suppression. Pinned by the CLI test.
