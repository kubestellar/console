# Session: readiness-refresh-25388 (issue trackers #25288, #25280)

Per-repo session notes for this PR only; do not append to shared notes files.

## Rebase-resolves (FIX-BEFORE-NEW, both green paths)
- PR 25370 (Track 2 CRD + contract): rebased onto e63c148; allowlist conflict resolved keeping main's lib_md_escape entry + this PR's consoleconfiguration entry; RFC status line kept PR wording. 9/9 contract tests pass. Mergeable, checks rerunning.
- PR 25321 (Marketplace v2 ROADMAP pointer): rebased onto e63c148, 3 commits carried; kept main's honesty-updated E2E line + PR's Marketplace v2 line. Mergeable.

## Prow false-close repairs (the pattern this pass found three times)
- 25288 (GA4 metrics): prow closed on #25356 (emitters only). Reopened: no monthly workflow on main, 71 TBD, 13 GA4 rows. Workflows-lane spec is folded in the issue.
- 25280 (adopter depth): prow closed on #25285 (template only). Reopened: tier tables empty, 11 threads unposted, readiness doc cites it for two required rows.
- 25365 (issue-labels gate): prow closed on #25368 whose commit dd711fc28 STRIPPED the workflows pre-merge. Reopened: gate is dark, suite unwired (breaks the wiring ratchet on clean main), red-first test 1 still red.
Pattern: prow closes on any ConnectedEvent + merge, including PRs whose bodies say "wiring tracked in-issue". The relay's task-list sweep carries remainders back but does not reopen. Worth a hive-side fix: a PR that names a remainder in its body should not close its issue.

## New trackers filed
- 25377: Track 2 Phase 2 (ConsoleConfiguration reconciler + read API), gated on #25370.
- 25379: Track 3 (Mission Control deep links, ApplicationSet grouped rollouts, guided GitOps missions), gated on #25377.

## PR opened
- 25380: readiness checklist refresh - metrics row records collector+emitters landed but unrun; adopter-depth critical path records template-landed/threads-unposted split. Refs 25288, 25280 (non-closing).

## Observation (priority 3 bead)
- check-script-suite-wiring.sh fails on clean main (issue-labels.test.sh unwired) but the ratchet itself is wired into no workflow, so nothing gates on it. Advisory only today.
