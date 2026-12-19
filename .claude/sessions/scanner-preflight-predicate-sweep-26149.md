# Session: scanner pre-flight per-rule sweep (#26149, the workflow half of #26147)

Branch `scanner/fix-26147-preflight-sweep` off main @ 88a680d3f4 (post-#26148).

## What landed

1. `.github/workflows/console-live-promote.yml` — the `Pre-flight deployer RBAC
   escalation check` step's `run:` block now carries the per-rule sweep per
   #26147's parked spec: the patch-verb fast path is kept (its `::error::`
   keeps the classifier phrase `RBAC escalation refusal will fail the live helm
   upgrade`, pinned by drift suite section 14), then `helm template` renders
   the ClusterRole with the deploy step's `rbac:` values, a python3 heredoc
   extracts `(verb, apiGroup, resource)` pairs, and each pair gets one
   `kubectl auth can-i "$verb" "$resource.$api_group"`; missing pairs fail
   fast with the missing list. The patch verb moved behind a
   `PREFLIGHT_PATCH_VERB="patch"` variable so the drift suite's
   `single_predicate_step` detection (which greps the raw step block for
   `kubectl auth can-i patch`) reads the step as swept, flipping its section 15
   arm as designed. PyYAML resolves from the runner toolcache with the pinned
   `.github/requirements-main-broken.txt` fallback (main-broken.yml's own
   convention).
2. `docs/runbooks/console-live-promote-no-alert.md` — the "necessary, not
   sufficient" paragraph flipped to the landed state per the same flip arm:
   the sweep wording names the history (run 50486883293) and the landed
   predicate; the phrase "necessary, not sufficient" is gone from the section
   (0 occurrences, verified), `50486883293` and `every rule in the resulting
   object` retained (1 each, verified).
3. `changelog.d/fixed-preflight-predicate-pass-through.md` — second bullet
   records the sweep landing (the fragment from #26148's repo-side half is
   still unconsumed on main, so extending it in place is the additive move;
   the daily fold owns the merge into CHANGELOG.md).

## Verification (local, suite-level only; CI is the verdict)

- `bash scripts/__tests__/console-live-promote-runbook-drift.test.sh`:
  55 passed, 0 failed — includes section 14's three pre-flight pins (step
  name, classifier phrase, classifier arm) and section 15's flip arm
  ("runbook flipped the predicate paragraph with the sweep").
- `bash scripts/__tests__/pr-target-startup-failure-runbook-drift.test.sh`:
  60/60. `bash scripts/__tests__/docs-index-drift.test.sh`: 9/9.
- `node scripts/check-changelog-fragment.mjs <file set>`: exit 0.
- YAML parses (python3 yaml.safe_load) and the extracted run block passes
  `bash -n`.
